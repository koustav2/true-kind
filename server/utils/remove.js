/* Taking a member, or a cash donation typed in by hand, out of the records.
   Administrators only (routes/admin.js). Neither can be undone.

   A donation the gateway confirmed is never deleted: it has to match the bank.
   A member's donations stay for the same reason. They become visitor donations
   that carry the name and contact the member had, so receipts still open. */
'use strict';
const fs = require('fs'), path = require('path');
const m = require('../models');
const { UPLOAD_DIR } = require('./media');

const all = fn => m.sequelize.transaction(fn);

/* Certificates given for a donation stop being valid when the donation goes. */
async function withdraw(code, by, t) {
  await m.Revocation.findOrCreate({ where: { code }, defaults: { kind: 'certificate', reason: 'The donation it was given for was removed', revokedBy: by }, transaction: t });
}

/* Returns null when done, or why not: 'missing' | 'notcash' | 'taxsent'. */
function donation(id, by) {
  return all(async t => {
    const o = { transaction: t }, d = await m.Donation.findByPk(id, o);
    if (!d) return 'missing';
    const where = { donationId: d.id }, off = await m.OfflineDonation.findOne({ where, ...o });
    if (!off || off.mode !== 'cash') return 'notcash';
    const tax = await m.DonationTax.findOne({ where, ...o });
    if (tax && tax.sentAt) return 'taxsent';                     // the donor holds a tax certificate for it
    for (const c of await m.CertificateIssue.findAll({ where, ...o })) { await withdraw(c.serial, by, t); await c.update({ donationId: null }, o); }
    const meta = await m.DonationMeta.findOne({ where, ...o });
    const made = meta && meta.certificateId && await m.VisitorCertificate.findByPk(meta.certificateId, o);
    if (made) await withdraw(made.serial, by, t);
    for (const M of [m.DonationMeta, m.DonationTax, m.OfflineDonation]) await M.destroy({ where, ...o });
    await d.destroy(o);
    console.log(`Cash donation ${d.receiptNo} deleted by user ${by}`);
    return null;
  });
}

async function member(user, by) {
  const card = await m.IdCardProfile.findOne({ where: { userId: user.id } });
  await all(async t => {
    const o = { transaction: t }, where = { userId: user.id };
    for (const d of await m.Donation.findAll({ where, ...o })) {
      const was = Object.fromEntries(Object.entries(d.guest || {}).filter(([, v]) => v));
      await d.update({ userId: null, kind: 'guest', guest: { name: user.name, email: user.email, phone: user.phone, address: user.address, city: user.city, pan: user.pan, ...was } }, o);
    }
    const issues = (await m.CertificateIssue.findAll({ where, ...o })).map(i => i.id);
    if (issues.length) await m.CertificateDetail.destroy({ where: { issueId: issues }, ...o });
    await m.AppointmentLetter.update({ userId: null }, { where, ...o });      // the letter keeps its own copy of the name
    for (const M of [m.CertificateIssue, m.MembershipPayment, m.IdCardProfile, m.UserAccess, m.VolunteerLogin, m.ManagerAccess, m.MemberDetail]) await M.destroy({ where, ...o });
    await user.destroy(o);
  });
  if (card && card.photoFile) fs.unlink(path.join(UPLOAD_DIR, path.basename(card.photoFile)), () => {});
  console.log(`Member ${user.memberId || user.id} deleted by user ${by}`);
}
module.exports = { donation, member };

/* Every donation that belongs to one account: the ones made while signed in, and
   the ones made on the public form, or entered by the office, with the same email
   AND the same mobile number. Both must match, so one shared family number or a
   mistyped address never shows somebody else's gifts.

   They are matched when they are read. The donation itself is never rewritten:
   its receipt keeps the name and details the donor gave that day. */
'use strict';
const { Donation } = require('../models');

const mail = v => String(v || '').trim().toLowerCase();
const tel = v => String(v || '').replace(/\D/g, '').slice(-10);
const theirs = (d, user) => {
  if (d.userId) return d.userId === user.id;
  const g = d.guest || {}, t = tel(user.phone);
  return !!mail(user.email) && t.length === 10 && mail(g.email) === mail(user.email) && tel(g.phone) === t;
};
const when = d => new Date(d.paidAt || d.createdAt).getTime();

async function donationsOf(user, { paidOnly = false } = {}) {
  const paid = paidOnly ? { status: 'paid' } : {};
  const [own, open] = await Promise.all([
    Donation.findAll({ where: { userId: user.id, ...paid } }),
    // A visitor who left before paying is not a donation of theirs yet.
    Donation.findAll({ where: { userId: null, status: 'paid' } })
  ]);
  return own.concat(open.filter(d => theirs(d, user))).sort((a, b) => when(b) - when(a));
}
/* One paid donation, or null when it is not this person's. */
async function donationOf(user, id) {
  const d = await Donation.findOne({ where: { id: parseInt(id, 10) || 0, status: 'paid' } });
  return d && theirs(d, user) ? d : null;
}
module.exports = { donationsOf, donationOf };

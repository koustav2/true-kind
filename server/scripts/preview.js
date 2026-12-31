/* ==========================================================================
   Local preview.     Run:  npm run preview

   Starts the whole site and portal on this machine with a throwaway in-memory
   database, and creates one admin in the SAME process so you can sign in.

   Why this exists: `npm run seed` cannot help you here. With DB_DIALECT=sqlite
   the database is `:memory:` (see server/db.js), so a seed run writes its admin
   into a database that disappears when that command exits — you would start the
   server and have no account. Doing both in one process is the only way to get
   a working portal without installing Postgres or MySQL first.

   NOTHING IS KEPT. It starts with the two accounts below and a few made-up
   records, and every restart puts them back. The signature last uploaded on
   this computer is used again, because its picture outlives the database. It is for looking at the screens, not for real
   content.
   ========================================================================== */
process.env.DB_DIALECT = 'sqlite';
process.env.PORT = process.env.PORT || '3000';
process.env.APP_BASE_URL = `http://localhost:${process.env.PORT}`;
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'local-preview-only';

const EMAIL = 'preview@local';
const PASSWORD = 'preview123';
const MEMBER = 'member@local', MEMBER_PASSWORD = 'member123';

require('../server');

/* Made-up people and payments, so every member page and admin list has something on it. */
async function samples(bcrypt) {
  const m = require('../models'), membership = require('../utils/membership'), { serial } = require('../utils/codes');
  const passwordHash = await bcrypt.hash(MEMBER_PASSWORD, 10), ago = n => new Date(Date.now() - n * 864e5);
  const add = (name, email, phone) => m.User.create({ name, email, phone, city: 'Bhubaneswar', role: 'member', status: 'guest', passwordHash });
  const demo = await add('Demo Member', MEMBER, '9000000001'), spare = await add('Delete Me Demo', 'delete@local', '9000000002');
  await add('New Member Demo', 'new@local', '9000000003');        // has not signed in yet: is asked for details, then the fee
  for (const [u, address, district] of [[demo, 'Plot 12, Station Road, 756100', 'Bhadrak'], [spare, 'House 4, Main Road, 751001', 'Khordha']]) { await u.update({ address }); await m.MemberDetail.create({ userId: u.id, state: 'Odisha', district }); }
  await membership.activate({ user: demo, MembershipPayment: m.MembershipPayment, plan: 'annual', mode: 'online', reference: 'pay_DEMO1' });
  await membership.activate({ user: spare, MembershipPayment: m.MembershipPayment, plan: 'monthly', mode: 'cash' });
  const gift = (category, rupees, days, more) => m.Donation.create({ kind: 'guest', category, amount: rupees * 100, status: 'paid', txnId: 'DEMO' + category.slice(0, 3) + days, receiptNo: serial('TKF-R'), paidAt: ago(days), ...more });
  const own = await gift('Skill Development', 501, 2, { kind: 'member', userId: demo.id, gatewayRef: 'pay_DEMO2' });
  await gift('Environment', 251, 9, { guest: { name: 'Demo Member', email: MEMBER, phone: '9000000001' }, gatewayRef: 'pay_DEMO3' });      // given without signing in
  const cash = await gift('Women Empowerment', 1100, 5, { guest: { name: 'Cash Donor Demo', phone: '9000000004' } });
  await m.OfflineDonation.create({ donationId: cash.id, mode: 'cash', note: 'Demo entry' });
  await gift('Environment', 750, 1, { status: 'failed', receiptNo: null, paidAt: null, guest: { name: 'Failed Payment Demo', email: 'failed@local', phone: '9000000005' }, extra: { failure: { description: 'Card declined by the bank' } } });
  const type = await m.Certificate.create({ title: 'Certificate of Appreciation', description: 'For kind support to our work' });
  await m.CertificateIssue.create({ certificateId: type.id, userId: demo.id, donationId: own.id, serial: serial('TKF-C'), issuedAt: ago(1) });
  const form = (name, email, phone, more) => m.Volunteer.create({ name, email, phone, city: 'Bhadrak', type: 'Student', availability: 'Weekends', ...more });
  await form('Volunteer Demo', 'volunteer@local', '9000000006', { interests: 'Environment, Health & Safety', message: 'I can help at the health camps.' });
  await form('Demo Member', MEMBER, '9000000001', { interests: 'Skill Development', status: 'active' });          // a member who also volunteers
  await m.Notice.create({ title: 'Tree planting on Sunday', body: 'Please meet at the office at 8 am.', audience: 'all' });
  await lists(m, serial);
}
/* A few of everything else, so every admin list can be looked at as a list and as cards. */
async function lists(m, serial) {
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), pic = n => '/assets/img/banner-' + n + '.jpg';
  const lead = (name, end, source, status, more) => m.Lead.create({ name, phone: '90000001' + end, phoneKey: '90000001' + end, source, status, ...more });
  await lead('Lead One Demo', '01', 'facebook', 'new', { campaign: 'Education for all', email: 'lead1@local' });
  await lead('Lead Two Demo', '02', 'website', 'new');
  await lead('Lead Three Demo', '03', 'instagram', 'interested', { campaign: 'Green Odisha', nextCallOn: day(0), calls: 1 });
  await lead('Lead Four Demo', '04', 'whatsapp', 'promised', { nextCallOn: day(3), calls: 2, promised: 50000 });
  for (const [code, title, amount, category] of [['demo-blankets', 'Blankets for winter', 50000, null], ['demo-trees', 'Plant a tree', null, 'Environment'], ['demo-skills', 'Tailoring class', 100000, 'Skill Development']]) await m.DonationLink.create({ code, title, amount, category });
  await m.Enquiry.create({ name: 'Enquiry Demo', email: 'enquiry@local', subject: 'Health camp', message: 'When is the next health camp in Bhadrak?' });
  await m.Enquiry.create({ name: 'School Demo', email: 'school@local', subject: 'Visit', message: 'Can our students visit your centre?' });
  for (const [name, programme] of [['Visitor One Demo', 'Tree planting'], ['Visitor Two Demo', 'Health camp']]) await m.VisitorCertificate.create({ serial: serial('TKF-V'), name, programme, email: 'visitor@local', issuedOn: day(0) });
  await m.AppointmentLetter.create({ serial: serial('TKF-A'), name: 'Staff Demo', designation: 'Field Officer', department: 'Programmes', location: 'Bhadrak', joiningDate: day(7), letterDate: day(0), email: 'staff@local' });
  const scans = [['TKF-C-2026-DEMO01', 'certificate', 'valid', 'ok'], ['TKF-M-2026-DEMO02', 'member', 'expired', 'ok'], ['TKF-R-2026-DEMO03', 'receipt', 'valid', 'missing'], ['TKF-C-2026-DEMO04', 'certificate', 'revoked', 'ok'], ['TKF-C-2026-ZZZZZZ', null, 'not_found', 'missing']];
  for (const [code, kind, result, signature] of scans) await m.VerificationScan.create({ code, kind, result, signature, ipHash: 'demo' + code.slice(-4), userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile' });
  await m.Revocation.create({ code: 'TKF-C-2026-DEMO04', kind: 'certificate', reason: 'Name was wrong', revokedAt: new Date() });
  const boss = await m.User.create({ name: 'Manager Demo', email: 'manager@local', phone: '9000000007', role: 'member', status: 'guest', passwordHash: await require('bcryptjs').hash(MEMBER_PASSWORD, 10) });
  await m.ManagerAccess.create({ userId: boss.id, sections: ['leads', 'donations'], active: true });
  for (const name of ['Partner One Demo', 'Partner Two Demo', 'Partner Three Demo']) await m.Partner.create({ name });
  for (const [name, designation] of [['Chairperson Demo', 'Chairperson'], ['Treasurer Demo', 'Treasurer'], ['Secretary Demo', 'Secretary']]) await m.BoardMember.create({ name, designation });
  for (const [title, n] of [['Tree planting', 'environment'], ['Skill training', 'skilling'], ['Women’s group', 'women']]) {
    await m.GalleryItem.create({ title, photoUrl: pic(n) });
    await m.PressItem.create({ title: title + ' in the news', source: 'Demo Daily', photoUrl: pic(n), date: day(-9) });
    await m.MediaAsset.create({ kind: 'image', filename: 'demo-' + n + '.jpg', original: n + '.jpg', url: pic(n), mimetype: 'image/jpeg', bytes: 90000 });
  }
}
async function lastSignature() {
  const fs = require('fs'), dir = require('path').join(__dirname, '..', '..', 'uploads'), settings = require('../utils/settings'), found = {};
  for (const f of fs.readdirSync(dir).sort()) { const hit = f.match(/^brand-(signature|signaturelight)-\d+\.png$/); if (hit) found[hit[1]] = f; }
  if (found.signature) await settings.set('brand', { ...settings.get('brand'), ...found });
}

(async () => {
  await new Promise(r => setTimeout(r, 1800));      // let sync() finish
  const bcrypt = require('bcryptjs');
  const { User } = require('../models');
  try {
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    await User.create({
      name: 'Preview admin', email: EMAIL, phone: '0',
      role: 'admin', status: 'active',
      passwordHash
    });
    await samples(bcrypt);
    await lastSignature();
  } catch (e) {
    console.error('Could not set up the preview:', e);
    return;
  }

  const url = `http://localhost:${process.env.PORT}`;
  console.log(`
  ────────────────────────────────────────────────────────────
   Public site      ${url}/
   Gallery          ${url}/gallery.html
   Admin sign-in    ${url}/portal/signin

   Email            ${EMAIL}
   Password         ${PASSWORD}

   Member sign-in   ${url}/portal/signin
   Email            ${MEMBER}
   Password         ${MEMBER_PASSWORD}

   Website content  ${url}/portal/admin/cms
   Gallery photos   ${url}/portal/admin/gallery

   In-memory database — everything resets when you stop this.
   Stop with Ctrl+C.
  ────────────────────────────────────────────────────────────
`);
})();

/* ==========================================================================
   Demo records for `npm run preview`: a few rows on every admin page, so each
   screen, receipt, card, certificate and letter can be opened and checked.

   PREVIEW ONLY. It refuses to run on anything but the throwaway in-memory
   database, because invented donations and receipts must never land in the real
   accounts. Everybody here is made up, and every address is @example.org.

   Pictures point at files already in /assets, with no upload filename recorded,
   so deleting a demo row can never delete a real upload.
   ========================================================================== */
'use strict';

const { serial } = require('../utils/codes');
const membership = require('../utils/membership');

const DAY = 86400000;
const ago = days => new Date(Date.now() - days * DAY);
const date = days => ago(days).toISOString().slice(0, 10);   // negative = in the future

module.exports = async function demoData({ admin, passwordHash }) {
  const m = require('../models');
  if (m.sequelize.getDialect() !== 'sqlite') {
    throw new Error('Demo data is for the in-memory preview only.');
  }
  const by = admin.id;

  /* ---- people ---------------------------------------------------------- */
  let phone = 9000000100;
  const person = (name, email, city, days) => m.User.create({
    name, email, city, phone: String(++phone), address: '12 Demo Street, ' + city,
    role: 'member', status: 'guest', passwordHash, createdAt: ago(days)
  });
  const pay = (user, plan, mode, days, reference) => membership.activate({
    user, MembershipPayment: m.MembershipPayment, plan, mode, reference,
    paidAt: ago(days), recordedBy: mode === 'online' ? null : by
  });

  const asha   = await person('Asha Mohanty',  'member@local',           'Bhubaneswar', 95);
  const rakesh = await person('Rakesh Sahoo',  'rakesh@example.org',     'Cuttack',     80);
  const meena  = await person('Meena Das',     'meena@example.org',      'Bhadrak',     60);
  const imran  = await person('Imran Khan',    'imran@example.org',      'Balasore',    45);
  const lata   = await person('Lata Behera',   'manager@local',          'Puri',        120);
  const suresh = await person('Suresh Nayak',  'suresh@example.org',     'Rourkela',    430);
  const former = await person('Kiran Patra',   'kiran@example.org',      'Sambalpur',   200);
  await person('Pooja Rout',   'pooja@example.org',  'Bhadrak', 4);
  await person('Vikas Jena',   'vikas@example.org',  'Cuttack', 2);
  await person('Farida Begum', 'farida@example.org', 'Puri',    1);

  await pay(asha,   'annual',  'online', 90,  'pay_DEMO0001');
  await pay(rakesh, 'annual',  'upi',    75,  'UPI-DEMO-4410');
  await pay(meena,  'annual',  'cash',   55);
  await pay(imran,  'monthly', 'bank',   10,  'NEFT-DEMO-2207');
  await pay(lata,   'annual',  'cheque', 110, 'CHQ-DEMO-118');
  await pay(suresh, 'annual',  'cash',   420);                    // expired
  await pay(former, 'annual',  'cash',   190);

  await m.UserAccess.create({ userId: former.id, blocked: true, blockedAt: ago(20), blockedBy: by,
    note: 'Demo: asked for the account to be closed' });
  await m.ManagerAccess.create({ userId: lata.id, grantedBy: by, note: 'Demo: office assistant',
    sections: ['memberships', 'members', 'donations', 'volunteers', 'enquiries'] });

  /* ---- ID cards: one of each type --------------------------------------- */
  const card = (user, cardType, employeeCode, designation, department, bloodGroup) =>
    m.IdCardProfile.create({ userId: user.id, cardType, employeeCode, designation, department, bloodGroup,
      joinedOn: date(90), issuedOn: date(30), validUntil: date(-335), updatedBy: by });
  await card(asha,   'member',    null,          'Member',                 'General',           'O+');
  await card(rakesh, 'staff',     'DEMO-ST-01',  'Programme Coordinator',  'Skill Development', 'B+');
  await card(meena,  'volunteer', 'DEMO-VOL-01', 'Field Volunteer',        'Health & Safety',   'A+');
  await card(imran,  'volunteer', 'DEMO-VOL-02', 'Digital Class Volunteer', 'Digital Education', 'AB+');

  /* ---- certificates ----------------------------------------------------- */
  const { CERT_PRESETS } = require('../utils/pdf');
  const types = [];
  for (const { title, description, template } of CERT_PRESETS) {
    const cert = await m.Certificate.create({ title, description });
    await m.CertificateStyle.create({ certificateId: cert.id, template });
    types.push(cert);
  }
  const award = (user, cert, days) => m.CertificateIssue.create({
    userId: user.id, certificateId: cert.id, serial: serial('TKF-C'), issuedAt: ago(days) });
  await award(asha, types[0], 40);
  const field = await award(meena, types[1], 25);
  await m.CertificateDetail.create({ issueId: field.id, designation: 'Field Volunteer', department: 'Health & Safety', startOn: '2026-10-01', endOn: '2026-11-30', duration: '2 months' });
  await award(imran, types[1], 8);
  await award(rakesh, types[2], 15);
  const withdrawnCert = await award(suresh, types[0], 300);

  const visitor = (name, fatherName, programme, template, days) => m.VisitorCertificate.create({
    serial: serial('TKF-VC'), name, fatherName, programme, template, mobile: String(++phone),
    email: name.split(' ')[0].toLowerCase() + '@example.org', issuedOn: date(days), issuedBy: by });
  await visitor('Priya Nayak', 'Ramesh Nayak', 'Digital Education', 'navy', 12);
  await visitor('Arjun Swain', 'Bijay Swain', 'Skill Development', 'green', 6);
  await visitor('Sabita Pradhan', 'Hari Pradhan', "Women's Empowerment", 'purple', 3);
  await visitor('Kunal Das', 'Mohan Das', 'Health & Safety', 'maroon', 9);
  await visitor('Nita Behera', 'Gopal Behera', 'Environment', 'teal', 5);
  await visitor('Rohit Jena', 'Sanjay Jena', 'Career Guidance Day', 'slate', 2);

  /* ---- appointment letters: one of each kind ---------------------------- */
  const letter = async (user, kind, { subject, ...terms }) => {
    const row = await m.AppointmentLetter.create({
    serial: serial('TKF-AL'), userId: user.id, kind, name: user.name, address: user.address,
    phone: user.phone, email: user.email, location: user.city, joiningDate: date(-7),
    letterDate: date(3), signatoryName: 'Demo Signatory', signatoryRole: 'Authorised Signatory',
    issuedBy: by, ...terms });
    await m.AppointmentSubject.create({ letterId: row.id, subject: subject || 'Appointment as ' + terms.designation });
    return row;
  };
  await letter(rakesh, 'staff', { designation: 'Programme Coordinator', department: 'Skill Development',
    reportsTo: 'Demo Secretary', hours: '10 am to 6 pm, Monday to Saturday', notice: '30 days' });
  await letter(meena, 'volunteer', { designation: 'Field Volunteer', department: 'Health & Safety',
    reportsTo: 'Rakesh Sahoo', hours: 'Weekends', notice: '7 days' });
  await letter(asha, 'board', { designation: 'Trustee', department: 'Board' });
  await letter(imran, 'other', { designation: 'Digital Class Lead', subject: 'Appointment as Digital Class Lead',
    reportsTo: 'Rakesh Sahoo', hours: 'Weekends' });
  const withdrawnLetter = await letter(suresh, 'volunteer', { designation: 'Event Volunteer' });

  for (const [code, kind, reason] of [
    [withdrawnCert.serial, 'certificate', 'Demo: name was printed wrongly'],
    [withdrawnLetter.serial, 'appointment', 'Demo: did not join']
  ]) await m.Revocation.create({ code, kind, reason, revokedBy: by, revokedAt: ago(1) });

  /* ---- donations and the payment log ------------------------------------ */
  let n = 0;
  const donate = async (who, category, rupees, days, status = 'paid', offline) => {
    n++;
    const member = who instanceof m.User;
    const txnId = (offline ? 'OFFLINE-DEMO-' : 'DEMO-TXN-') + n;
    const when = ago(days);
    const d = await m.Donation.create({
      kind: member ? 'member' : 'guest', userId: member ? who.id : null,
      guest: member ? null : { name: who, email: `donor${n}@example.org`, phone: String(++phone), city: 'Bhubaneswar' },
      category, amount: rupees * 100, status, txnId, createdAt: when,
      gatewayRef: status === 'paid' && !offline ? 'pay_DEMO1' + n : null,
      receiptNo: status === 'paid' ? serial('TKF-R') : null, paidAt: status === 'paid' ? when : null
    });
    if (offline) {
      await m.OfflineDonation.create({ donationId: d.id, mode: offline, recordedBy: by,
        reference: 'DEMO-REF-' + n, note: 'Demo entry' });
    } else if (status !== 'initiated') {
      const ok = status === 'paid';
      await m.PaymentEvent.create({ event: ok ? 'payment.captured' : 'payment.failed', mode: 'test', txnId,
        orderId: 'order_DEMO' + n, paymentId: 'pay_DEMO1' + n, amount: rupees * 100,
        status: ok ? 'captured' : 'failed', receivedAt: when,
        errorCode: ok ? null : 'BAD_REQUEST_ERROR',
        errorDescription: ok ? null : 'Demo: payment was cancelled by the donor' });
    }
  };
  await donate(asha,   'Skill Development',   2500, 30);
  await donate(rakesh, 'Digital Education',   1000, 21);
  await donate(meena,  'Environment',          500, 9);
  await donate('Nitin Agarwal', 'Health & Safety',          5000, 18);
  await donate('Ritu Sharma',   "Women's Empowerment",      1500, 7);
  await donate('Harish Panda',  'Where it is needed most', 10000, 14, 'paid', 'cash');
  await donate('Demo Traders',  'Skill Development',       25000, 5, 'paid', 'cheque');
  /* the year before, for the yearly tax statement: with PAN, without, and wrong */
  const lastYear = month => Math.round((Date.now() - Date.UTC(new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1, month - 1, 15)) / DAY);
  const old = async (who, rupees, month, offline, more) => {
    await donate(who, 'Health & Safety', rupees, lastYear(month), 'paid', offline);
    const d = await m.Donation.findOne({ order: [['id', 'DESC']] });
    if (d.guest) await d.update({ guest: { ...d.guest, ...more } });
  };
  await old('Anita Rao', 5000, -6, null, { email: 'anita@example.org', pan: 'AAAPR1234A', city: 'Cuttack', address: '4 Demo Road' });
  await old('Anita Rao', 3000, -2, null, { email: 'anita@example.org', pan: 'AAAPR1234A', city: 'Cuttack', address: '4 Demo Road' });
  await old('Demo Industries', 50000, -4, 'bank', { pan: 'AAACD5678B', address: '9 Demo Estate, Bhubaneswar' });
  await old('Prakash Sethi', 4000, -3, 'cash', { pan: 'AAAPS4321C' });
  await old('Leela Jena', 2000, -1, null, { pan: '' });
  await old('Mohan Lal', 1500, 1, 'upi', { pan: 'ABC123' });
  await donate('Gita Mishra',   'Environment',               750, 2, 'failed');

  /* ---- donation leads and links ------------------------------------------ */
  const L = require('../utils/leads');
  for (const [name, phone, city, source, campaign, status, next, promised, log] of [
    ['Kiran Mohapatra', '9000000201', 'Cuttack', 'facebook', 'Demo: Skill training ad', 'new'],
    ['Priya Nanda', '9000000202', 'Bhubaneswar', 'instagram', 'Demo: Skill training ad', 'new'],
    ['Suresh Pati', '9000000203', 'Balasore', 'facebook', 'Demo: Winter drive ad', 'callback', 0, null, 'No answer. Status: Call again.'],
    ['Lipika Dash', '9000000204', 'Bhadrak', 'instagram', 'Demo: Winter drive ad', 'promised', 0, 200000, 'Spoke. Status: Promised to donate. Will pay after salary.'],
    ['Arun Biswal', '9000000205', 'Rourkela', 'facebook', 'Demo: Skill training ad', 'interested', 3, null, 'Spoke. Status: Interested. Wants to know about the women’s groups.'],
    ['Sanjay Barik', '9000000207', 'Bhadrak', 'website', 'Contact form', 'new'],
    ['Mitali Swain', '9000000208', 'Jajpur', 'whatsapp', null, 'new'],
    ['Deepak Lenka', '9000000206', 'Puri', 'import', null, 'notinterested', null, null, 'Spoke. Status: Not interested.']
  ]) {
    const l = await m.Lead.create({ name, phone, phoneKey: phone, city, source, campaign, status, promised: promised || null,
      nextCallOn: next == null ? null : L.today(next), calls: log ? 1 : 0, lastCallAt: log ? ago(1) : null, assignedTo: log ? by : null });
    await m.LeadActivity.create({ leadId: l.id, kind: 'added', text: `Added from ${L.SOURCES[source]}.`, createdAt: ago(2) });
    if (log) await m.LeadActivity.create({ leadId: l.id, userId: by, kind: 'call', text: log, createdAt: ago(1) });
  }
  const mitali = await m.Lead.findOne({ where: { phone: '9000000208' } });
  for (const [direction, text, hours, status] of [['in', 'Namaste, I saw your blanket drive. How can I help?', 3], ['out', 'Namaste Mitali! You can give any amount, or join us on Sunday.', 2, 'read'], ['in', 'I would like to give ₹1,000.', 1]])
    await m.WhatsAppMessage.create({ leadId: mitali.id, direction, text, status: status || null, waId: 'demo-' + hours, userId: direction === 'out' ? by : null, sentAt: new Date(Date.now() - hours * 36e5) });
  await m.DonationLink.create({ code: 'demolink', title: 'Demo: Winter blanket drive', message: 'One blanket costs about ₹500.', amount: 50000, createdBy: by });

  /* ---- requests --------------------------------------------------------- */
  const applied = (name, email, city, type, interests, status, days) => m.Volunteer.create({
    name, email, city, type, interests, status, phone: String(++phone), availability: 'Weekends',
    message: 'Demo: I would like to help with your programmes.', createdAt: ago(days) });
  const vols = [
    await applied('Meena Das', meena.email, 'Bhadrak', 'Student', 'Health & Safety', 'active', 65),
    await applied('Imran Khan', imran.email, 'Balasore', 'Professional', 'Digital Education', 'active', 50)
  ];
  await applied('Deepak Lenka', 'deepak@example.org', 'Cuttack', 'Student', 'Environment', 'contacted', 9);
  await applied('Sunita Barik', 'sunita@example.org', 'Puri', 'Homemaker', "Women's Empowerment", 'new', 2);
  await applied('Rohit Mallick', 'rohit@example.org', 'Bhubaneswar', 'Professional', 'Skill Development', 'new', 1);
  await m.VolunteerLogin.create({ volunteerId: vols[0].id, userId: meena.id, issuedAt: ago(60) });
  await m.VolunteerLogin.create({ volunteerId: vols[1].id, userId: imran.id, issuedAt: ago(45) });

  for (const [name, subject, message, status, days] of [
    ['Anil Kumar', 'Donation receipt', 'Demo: how do I get a copy of my receipt?', 'new', 1],
    ['Smita Roy', 'School partnership', 'Demo: can you run a digital class at our school?', 'new', 3],
    ['Joseph Minz', 'Training dates', 'Demo: when does the next training batch start?', 'replied', 8],
    ['Neha Sethi', 'Office address', 'Demo: where is your office?', 'closed', 20]
  ]) await m.Enquiry.create({ name, subject, message, status, createdAt: ago(days),
    email: name.split(' ')[0].toLowerCase() + '@example.org' });

  /* ---- notices ---------------------------------------------------------- */
  await m.Notice.bulkCreate([
    { title: 'Demo: annual meeting', body: 'The annual meeting is on Saturday at 10 am.', audience: 'members', pinned: true, createdBy: by },
    { title: 'Demo: health camp volunteers needed', body: 'Please contact the office if you can help.', audience: 'all', createdBy: by },
    { title: 'Demo: complete your membership', body: 'Your membership fee has not reached us yet.', audience: 'guests', createdBy: by },
    { title: 'Demo: old notice', body: 'This notice has been switched off.', audience: 'all', active: false, createdBy: by }
  ]);

  /* ---- website ---------------------------------------------------------- */
  const pics = ['banner-skilling.jpg', 'banner-women.jpg', 'banner-environment.jpg', 'banner-brand.jpg'];
  const titles = ['Demo: skill training', "Demo: women's group", 'Demo: tree planting', 'Demo: community event'];
  for (let i = 0; i < pics.length; i++) {
    const url = '/assets/img/' + pics[i];
    await m.GalleryItem.create({ title: titles[i], photoUrl: url, sortOrder: (i + 1) * 10 });
    await m.MediaAsset.create({ kind: 'image', filename: 'demo-' + pics[i], original: pics[i], url,
      mimetype: 'image/jpeg', alt: titles[i], uploadedBy: by });
  }
  /* Sample photographs for the website, only on a computer that has the mockup
     folder. They are free pictures from Wikimedia, not the Foundation's own
     (see mockup/credits.html), and the folder is not part of the website. */
  const shots = require('path').join(__dirname, '../../mockup/img');
  if (require('fs').existsSync(shots)) {
    const pic = (name, alt) => ({ src: '/mockup/img/' + name + '.jpg', alt });
    const five = page => ({
      [page + '.photo.skilling']: pic('skilling', 'Sample: skill training'), [page + '.photo.livelihoods']: pic('women', 'Sample: women at work'),
      [page + '.photo.education']: pic('education', 'Sample: digital learning'), [page + '.photo.health']: pic('health', 'Sample: health camp'),
      [page + '.photo.environment']: pic('environment', 'Sample: tree planting') });
    const pages = {
      index: { ...five('index'), 'index.slide.1.image': pic('classroom', 'Sample: a classroom'), 'index.slide.2.image': pic('women', 'Sample: women at work'),
        'index.slide.3.image': pic('environment', 'Sample: tree planting'), 'index.photo.round': pic('skilling', 'Sample: skill training') },
      work: five('work'),
      about: { 'about.photo.hero': pic('women', 'Sample: women at work'), 'about.photo.story': pic('classroom', 'Sample: a classroom') },
      volunteer: { 'volunteer.photo.hero': pic('environment', 'Sample: tree planting') },
      donate: { 'donate.photo.hero': pic('classroom', 'Sample: a classroom'), 'donate.photo.tier1': pic('skilling', 'Sample: skill training'),
        'donate.photo.tier2': pic('health', 'Sample: health camp'), 'donate.photo.tier3': pic('women', 'Sample: women at work') }
    };
    for (const page of Object.keys(pages)) await m.SiteContent.create({ key: 'cms:' + page, data: pages[page] });
  }

  await m.BoardMember.bulkCreate(['Chairperson', 'Vice Chairperson', 'Secretary', 'Treasurer'].map((designation, i) => ({
    name: 'Demo ' + designation, designation, sortOrder: (i + 1) * 10,
    email: designation.toLowerCase().replace(' ', '.') + '@example.org', bio: 'Sample text for checking the layout.' })));
  await m.Partner.bulkCreate(['Demo Industries', 'Demo Foundation', 'Demo Bank', 'Demo Health Trust', 'Demo Steel', 'Demo Women Collective', 'Demo College'].map((name, i) => ({
    name, kind: i % 2 ? 'partner' : 'csr', sortOrder: (i + 1) * 10 })));
  await m.PressItem.bulkCreate([0, 1, 2].map(i => ({
    title: ['Demo: training batch completes', 'Demo: health camp in Bhadrak', 'Demo: tree planting drive'][i],
    source: 'Demo Newspaper', url: 'https://example.org/', date: date(10 + i * 20),
    excerpt: 'Sample text for checking the layout.', photoUrl: '/assets/img/' + pics[i], sortOrder: (i + 1) * 10 })));
  const [form] = await m.FormConfig.findOrCreate({ where: { formKey: 'donation' }, defaults: { fields: [] } });
  await form.update({ fields: [
    { name: 'occasion', label: 'Occasion (demo field)', type: 'text', required: false, options: [] }] });

  /* ---- verification log ------------------------------------------------- */
  await m.VerificationScan.bulkCreate([
    { code: asha.memberId, kind: 'member', result: 'valid', signature: 'ok' },
    { code: suresh.memberId, kind: 'member', result: 'expired', signature: 'ok' },
    { code: withdrawnCert.serial, kind: 'certificate', result: 'revoked', signature: 'ok' },
    { code: 'TKF-C-0000-DEMO', result: 'not_found', signature: 'missing' }
  ].map(s => ({ ...s, ipHash: 'demo', userAgent: 'Demo phone' })));
};

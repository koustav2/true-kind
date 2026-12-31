const path = require('path');
const router = require('express').Router();
const bcrypt = require('bcryptjs');
const config = require('../config');
const { requireLogin } = require('../middleware/auth');
const { User, DonationMeta, VisitorCertificate, Certificate, CertificateIssue, UserAccess,
        MembershipPayment, Notice, IdCardProfile } = require('../models');
const { Op } = require('sequelize');
const { qrDataUrl } = require('../utils/codes');
const verify = require('../utils/verify');
const { receiptPdf, membershipReceiptPdf, visitorCertificatePdf } = require('../utils/pdf');
const certificates = require('../utils/certificates');
const { idCardPdf, cardContext } = require('../utils/idcard');
const brand = require('../utils/brand');
const { donationsOf, donationOf } = require('../utils/my-donations');
const { UPLOAD_DIR } = require('../utils/media');
const { donateForm } = require('../utils/donate-form');
const details = require('../utils/member-details');

router.use(requireLogin);
router.use(async (req, res, next) => {
  /* An administrator looking at a member's pages (POST /portal/admin/members/:id/open).
     Look only: nothing can be saved or paid from here, because the session still
     belongs to the administrator. The role is the one just read from the database. */
  if (req.session.viewAs && req.path === '/close-view') {
    const id = req.session.viewAs;
    delete req.session.viewAs;
    return res.redirect('/portal/admin/members/' + id);
  }
  if (req.session.viewAs && req.path !== '/password' && req.account.role === 'admin') {
    const seen = await User.findByPk(req.session.viewAs);
    if (seen && seen.role === 'member') {
      if (req.method !== 'GET') return res.status(403).render('error', { title: 'View only', message: 'You are looking at this profile as an administrator, so nothing can be changed from here.' });
      if (req.path === '/donate') return res.redirect('/portal/member');
      req.user = res.locals.user = res.locals.viewAs = seen;
      return next();
    }
    delete req.session.viewAs;
  }
  req.user = await User.findByPk(req.session.userId);
  if (!req.user) return req.session.destroy(() => res.redirect('/portal/signin'));
  res.locals.user = req.user;
  next();
});

/* The person's photograph, or null. It is the one on their ID card. */
const at = file => file ? '/uploads/' + encodeURIComponent(path.basename(file)) : null;
const photoOf = async user => at((await cardContext(IdCardProfile, user)).photoPath);

/* A new photo in place of the old one, or none. */
async function keepPhoto(user, name) {
  const [card] = await IdCardProfile.findOrCreate({ where: { userId: user.id }, defaults: { userId: user.id } });
  const old = card.photoFile;
  await card.update({ photoFile: name, photoUrl: name ? '/uploads/' + name : null });
  if (old) require('fs').promises.unlink(path.join(UPLOAD_DIR, path.basename(old))).catch(() => {});
}

/* After a new account: 1. state, district, address and photo, 2. the fee.
   The first page, and the payment itself, wait for step 1. */
const welcome = async (req, res, more) => res.render('member/welcome', {
  title: 'Your details', step: 1, error: null, areas: details.NAMES, at: await details.of(req.user), photo: await photoOf(req.user), plans: config.plans, ...more
});
router.get('/welcome', async (req, res) => {
  if (res.locals.viewAs || !await details.mustFill(req.user)) return res.redirect('/portal/member');
  await welcome(req, res);
});
router.post('/welcome', async (req, res) => {
  if (!await details.mustFill(req.user)) return res.redirect('/portal/member');
  const address = String(req.body.address || '').trim(), area = details.area(req.body);
  const name = req.body.photo ? await brand.saveJpeg('member', req.body.photo) : null;
  if (name) await keepPhoto(req.user, name);                 // kept even when something else is missing
  const now = await details.of(req.user);
  const error = req.body.photo && !name ? 'That photo could not be used. Please choose a JPG or PNG.' : !now.photo ? 'Please add your photo.'
    : !area ? 'Please choose your state and district.' : address.length < 5 || address.length > 200 ? 'Please write your address.' : null;
  if (error) return welcome(req, res, { error, at: { ...now, ...area, address } });
  await details.saveArea(req.user, area);
  await req.user.update({ address });
  res.redirect('/portal/member/fee');
});
router.get('/fee', async (req, res) => {
  if (!res.locals.viewAs && await details.mustFill(req.user)) return res.redirect('/portal/member/welcome');
  if (req.user.membershipValid || res.locals.viewAs) return res.redirect('/portal/member');
  await welcome(req, res, { step: 2, title: 'Membership fee' });
});

// 1. Profile / dashboard
router.get('/', async (req, res) => {
  if (!res.locals.viewAs && await details.mustFill(req.user)) return res.redirect('/portal/member/welcome');
  /* Notices the admin has posted for this person. `audience` is 'all', or
     'members'/'guests' matching their membership state — so an unpaid
     registration does not see a notice written for paid members. */
  const today = new Date().toISOString().slice(0, 10);
  const [donations, payments, notices] = await Promise.all([
    donationsOf(req.user, { paidOnly: true }),
    // Membership fees now leave a receipt of their own, including the ones an
    // admin recorded from cash or a bank transfer — so the member can see and
    // download proof of a payment they made in person.
    MembershipPayment.findAll({ where: { userId: req.user.id }, order: [['paidAt', 'DESC']] }),
    Notice.findAll({
      where: {
        active: true,
        audience: { [Op.in]: ['all', req.user.status === 'active' ? 'members' : 'guests'] },
        [Op.or]: [{ expiresOn: null }, { expiresOn: { [Op.gte]: today } }]
      },
      order: [['pinned', 'DESC'], ['createdAt', 'DESC']],
      limit: 10
    })
  ]);
  res.render('member/dashboard', {
    title: 'My profile', plans: config.plans, photo: await photoOf(req.user), whole: details.whole(await details.of(req.user)),
    given: donations.reduce((n, d) => n + d.amount, 0), gifts: donations.length, donations: donations.slice(0, 5), payments, notices
  });
});

/* A member's own membership receipt. Scoped by userId in the WHERE clause, not
   checked after the fetch: an id from someone else's account simply does not
   match, so there is no way to read another member's receipt by guessing. */
router.get('/membership-receipt/:id/pdf', async (req, res) => {
  const payment = await MembershipPayment.findOne({
    where: { id: req.params.id, userId: req.user.id }
  });
  if (!payment) return res.status(404).render('error',
    { title: 'Not found', message: 'Receipt not found.' });
  await membershipReceiptPdf(res, payment, req.user);
});

// Membership card
router.get('/card', async (req, res) => {
  if (!req.user.membershipValid) return res.redirect('/portal/member');
  const { profile, photoPath, code } = await cardContext(IdCardProfile, req.user);
  res.render('member/card', {
    title: 'Membership card', plans: config.plans, profile, code,
    photo: at(photoPath), sign: at(brand.own('signature')), checkAt: verify.siteName() + '/verify',
    qr: await qrDataUrl(verify.printUrl(code))
  });
});
/* The member downloading their own card gets THE SAME DOCUMENT the office
   prints. This route used to call a second, older generator, so the card a
   member had on their phone did not match the card in their wallet — different
   size, different layout, no photograph. Same helper as the admin route now. */
router.get('/card/pdf', async (req, res) => {
  if (!req.user.membershipValid) return res.redirect('/portal/member');
  const { profile, photoPath, code } = await cardContext(IdCardProfile, req.user);
  // membershipValid already implies a Member ID, so `code` cannot realistically
  // be empty here — but guard rather than print a card with a dead QR on it.
  if (!code) return res.redirect('/portal/member/card');
  await idCardPdf(res, req.user, profile, { photoPath, code });
});

// 2. Add donation
router.get('/donate', async (req, res) => {
  res.render('member/donate', {
    ...await donateForm(req.query), title: 'Add donation',
    error: req.query.error === 'invalid' ? 'Please choose an amount of at least ₹1.' : null
  });
});

// 3. Donation list → certificate per donation
router.get('/donations', async (req, res) => {
  const donations = await donationsOf(req.user);
  const issues = await CertificateIssue.findAll({
    where: { userId: req.user.id },
    include: [{ model: Certificate, as: 'certificate' }]
  });
  const certByDonation = {};
  issues.forEach(i => { if (i.donationId) certByDonation[String(i.donationId)] = { cert: i.certificate, issuance: i }; });
  // The donor certificate that was made for a gift, when there is one.
  const metas = donations.length ? await DonationMeta.findAll({ where: { donationId: donations.map(d => d.id), certificateId: { [Op.ne]: null } } }) : [];
  res.render('member/donations', { title: 'Your donations', donations, certByDonation, donorCert: new Set(metas.map(m => m.donationId)) });
});
router.get('/donor-certificate/:id/pdf', async (req, res) => {
  const d = await donationOf(req.user, req.params.id);
  const meta = d && await DonationMeta.findOne({ where: { donationId: d.id } });
  const vc = meta && meta.certificateId && await VisitorCertificate.findByPk(meta.certificateId);
  if (!vc) return res.status(404).render('error', { title: 'Not found', message: 'Certificate not found.' });
  await visitorCertificatePdf(res, vc);
});

async function findIssue(req) {
  return CertificateIssue.findOne({
    where: { serial: req.params.serial, userId: req.user.id, certificateId: req.params.certId },
    include: [{ model: Certificate, as: 'certificate' }]
  });
}
router.get('/certificate/:certId/:serial', async (req, res) => {
  const issuance = await findIssue(req);
  if (!issuance) return res.status(404).render('error', { title: 'Not found', message: 'Certificate not found.' });
  res.render('member/certificate', {
    title: issuance.certificate.title, cert: issuance.certificate, issuance,
    qr: await qrDataUrl(verify.printUrl(issuance.serial))
  });
});
router.get('/certificate/:certId/:serial/pdf', async (req, res) => {
  const issuance = await findIssue(req);
  if (!issuance) return res.status(404).send('Not found');
  // Same design and details the admin sees — a member downloading their own
  // certificate must not get a different document from the one the office printed.
  await certificates.print(res, issuance, req.user);
});

// 4. Receipts
router.get('/receipt/:id', async (req, res) => {
  const d = await donationOf(req.user, req.params.id);
  if (!d) return res.status(404).render('error', { title: 'Not found', message: 'Receipt not found.' });
  res.render('member/receipt', {
    title: 'Donation receipt', d,
    qr: await qrDataUrl(verify.printUrl(d.receiptNo))
  });
});
router.get('/receipt/:id/pdf', async (req, res) => {
  const d = await donationOf(req.user, req.params.id);
  if (!d) return res.status(404).send('Not found');
  await receiptPdf(res, d, d.userId ? req.user : null);     // a gift made on the public form keeps the details given then
});

// 5. Edit profile
const PHOTO_SAYS = { saved: 'Your photo is saved. It is on your ID card too.', removed: 'Your photo is removed.', bad: 'That photo could not be used, so nothing changed. Please choose a JPG or PNG.' };
const profilePage = async (req, res, saved) => res.render('member/profile', {
  title: 'Edit profile', saved, areas: details.NAMES, at: await details.of(req.user), photo: await photoOf(req.user),
  photoSays: PHOTO_SAYS[req.query.photo] || null, photoBad: req.query.photo === 'bad'
});
router.get('/profile', (req, res) => profilePage(req, res, false));

/* The browser has already made the photograph small (assets/js/member-photo.js);
   it is checked again here before it is kept. */
router.post('/photo', async (req, res) => {
  const remove = req.body.remove === '1';
  const name = remove ? null : await brand.saveJpeg('member', req.body.photo);
  if (!remove && !name) return res.redirect('/portal/member/profile?photo=bad');
  await keepPhoto(req.user, name);
  res.redirect('/portal/member/profile?photo=' + (remove ? 'removed' : 'saved'));
});

router.post('/profile', async (req, res) => {
  const { name, phone, address, city, pan, password } = req.body;
  if (name) req.user.name = name;
  if (phone) req.user.phone = phone;
  req.user.address = address; req.user.city = city; req.user.pan = pan;
  if (password && password.length >= 6) req.user.passwordHash = await bcrypt.hash(password, 10);
  await req.user.save();
  const area = details.area(req.body);
  if (area) await details.saveArea(req.user, area);
  await profilePage(req, res, true);
});

/* ==========================================================================
   Change password

   Reachable — and, while a temporary password is outstanding, the ONLY thing
   reachable (see middleware/auth.js). An admin-issued password is meant to be
   used once and replaced, not to become the account's standing credential.
   ========================================================================== */
router.get('/password', async (req, res) => {
  const access = await UserAccess.findOne({ where: { userId: req.session.userId } });
  res.render('member/password', {
    title: 'Change password',
    forced: !!(access && access.mustChangePassword),
    error: null, saved: false
  });
});

router.post('/password', async (req, res) => {
  const access = await UserAccess.findOne({ where: { userId: req.session.userId } });
  const forced = !!(access && access.mustChangePassword);
  const view = (error, saved) => res.render('member/password',
    { title: 'Change password', forced, error, saved });

  const user = await User.findByPk(req.session.userId);
  const current = String(req.body.current || '');
  const next = String(req.body.next || '');

  if (!(await bcrypt.compare(current, user.passwordHash)))
    return view('That current password is not right.', false);
  if (next.length < 8)
    return view('Choose a new password of at least 8 characters.', false);
  if (next === current)
    return view('The new password has to be different from the current one.', false);

  user.passwordHash = await bcrypt.hash(next, 10);
  await user.save();

  if (access) { access.mustChangePassword = false; await access.save(); }
  view(null, true);
});

module.exports = router;

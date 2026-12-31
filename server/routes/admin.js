const router = require('express').Router();
const { fn, col, Op, where: sqlWhere } = require('sequelize');
const { requireAdmin, adminOnly } = require('../middleware/auth');
const { SECTIONS: STAFF_SECTIONS, cleanSections } = require('../middleware/staff');
const { User, Donation, Certificate, CertificateIssue, SiteContent, FormConfig, Volunteer, Enquiry,
        UserAccess, VolunteerLogin, CertificateFile, BoardMember,
        MembershipPayment, IdCardProfile, MemberDetail, Revocation, VerificationScan,
        CertificateStyle, VisitorCertificate, OfflineDonation, Notice,
        ManagerAccess, AppointmentLetter, AppointmentSubject, PressItem, GalleryItem, PaymentEvent,
        DonationLink, Lead, MailLog
} = require('../models');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const config = require('../config');
const membership = require('../utils/membership');
const people = require('../utils/people');
const org = require('../utils/org');
const brand = require('../utils/brand');
const { donationReport, isoDay } = require('../utils/donation-report');
const seen = require('../utils/seen');
const reportFilter = require('../utils/report-filter');
const { adminNav, navNumbers } = require('../utils/admin-nav');
const { serial } = require('../utils/codes');
const leads = require('../utils/leads');
const after = require('../utils/after-payment');
const { certificatePdf, visitorCertificatePdf, membershipReceiptPdf,
        samplePdf, MODE_LABEL, CERT_TEMPLATES, CERT_TEMPLATE_KEYS,
        VISITOR_TEMPLATES, VISITOR_TEMPLATE_KEYS, CERT_PRESETS } = require('../utils/pdf');
const certificates = require('../utils/certificates');
const mailer = require('../utils/mailer');
const settings = require('../utils/settings');
const bulkMail = require('../utils/bulk-mail');
const { postNotice } = require('../utils/notices');
const { idCardPdf, cardContext } = require('../utils/idcard');
const { appointmentLetterPdf, SUBJECTS } = require('../utils/letter');

/* The eight real blood groups. A free-text blood group on a card that may be
   read in an emergency is worse than a blank one. */
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

// Uploads moved to utils/media.js, which adds the extension+mimetype allowlist
// this instance never had (an uploaded .html or .svg executed as first-party
// script on the portal origin) and splits image/video size limits.
const tax = require('../utils/tax');
const { uploadImage, uploadDoc, uploadErrorMessage, UPLOAD_DIR } = require('../utils/media');

router.use(requireAdmin);
router.use(async (req, res, next) => {
  res.locals.user = await User.findByPk(req.session.userId);
  next();
});

/* Nav badge counts.

   One middleware, one Promise.all, for every admin page — the alternative is
   each route remembering to pass them, which it will not.

   Wrapped in try/catch and defaulting to {}: the navigation is chrome, and a
   failed count query must never be able to 500 the page it decorates. The view
   guards every reference for the same reason. */
router.use(async (req, res, next) => {
  res.locals.navCounts = {};
  try {
    const looked = req.method === 'GET' ? seen.shownBy(req.path, req.query) : [];
    if (looked.length) await seen.mark(req.session.userId, looked);
    const [active, guests, certs, visitorCerts, donations, receipts,
           newVolunteers, newEnquiries, notices, users, blocked, managers, paymentEvents, links, allLeads, leadsDue, mailMissed, unread] = await Promise.all([
      User.count({ where: { role: 'member', status: 'active' } }),
      User.count({ where: { role: 'member', status: 'guest' } }),
      CertificateIssue.count(),
      VisitorCertificate.count(),
      Donation.count({ where: { status: 'paid' } }),
      MembershipPayment.count(),
      Volunteer.count({ where: { status: 'new' } }),
      Enquiry.count({ where: { status: 'new' } }),
      Notice.count({ where: { active: true } }),
      User.count(),
      UserAccess.count({ where: { blocked: true } }),
      ManagerAccess.count({ where: { active: true } }),
      PaymentEvent.count(),
      DonationLink.count({ where: { active: true } }),
      Lead.count(),
      Lead.count({ where: leads.dueWhere() }),
      MailLog.count({ where: { status: ['failed', 'notset'], kind: ['donation', 'welcome'] } }),
      seen.unread(req.session.userId)
    ]);
    res.locals.navCounts = {
      active, guests,
      certificates: certs + visitorCerts,
      donations, fees: receipts, receipts: receipts + donations,
      newVolunteers, newEnquiries, notices, users, blocked, managers, paymentEvents,
      links, leads: allLeads, leadsDue, mailMissed, unread
    };
  } catch (e) { /* chrome only — leave the counts empty */ }
  next();
});

/* What is waiting for somebody: only the queues this person may open. */
async function waitingFor(res, limit) {
  const may = key => res.locals.isAdmin || (res.locals.managerSections || []).includes(key);
  const newest = { order: [['createdAt', 'DESC']], limit };
  const [callNow, guests, volunteers, enquiries] = await Promise.all([
    may('leads') ? Lead.findAll({ where: leads.dueWhere(), ...newest }) : [],
    may('memberships') ? User.findAll({ where: { status: 'guest', role: 'member' }, ...newest }) : [],
    may('volunteers') ? Volunteer.findAll({ where: { status: 'new' }, ...newest }) : [],
    may('enquiries') ? Enquiry.findAll({ where: { status: 'new' }, ...newest }) : []
  ]);
  const c = res.locals.navCounts;
  return [
    { key: 'leads', one: 'donation lead to call', many: 'donation leads to call', href: '/portal/admin/leads', rows: callNow, n: c.leadsDue },
    { key: 'guests', one: 'new membership', many: 'new memberships', href: '/portal/admin/members?status=guest', rows: guests, n: c.guests },
    { key: 'volunteers', one: 'volunteer sign-up', many: 'volunteer sign-ups', href: '/portal/admin/volunteers', list: '?status=new', rows: volunteers, n: c.newVolunteers },
    { key: 'enquiries', one: 'enquiry', many: 'enquiries', href: '/portal/admin/enquiries', list: '?status=new', rows: enquiries, n: c.newEnquiries }
  ].filter(q => q.rows.length).map(q => ({ ...q, n: q.n || q.rows.length }));
}

router.get('/', async (req, res) => {
  const isAdmin = res.locals.isAdmin;
  const money = isAdmin || (res.locals.managerSections || []).includes('donations');
  // Six months of money, this one last: donations and membership fees together.
  const now = new Date(), start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const since = { paidAt: { [Op.gte]: start } };
  const [waiting, gifts, fees, report, latest] = await Promise.all([
    waitingFor(res, 3),
    money ? Donation.findAll({ where: { status: 'paid', ...since }, attributes: ['amount', 'kind', 'paidAt'], raw: true }) : [],
    money ? MembershipPayment.findAll({ where: since, attributes: ['amount', 'paidAt'], raw: true }) : [],
    reportFor(res),
    money ? Donation.findAll({ where: { status: 'paid' }, order: [['paidAt', 'DESC']], limit: 5 }) : []
  ]);
  const months = [0, 1, 2, 3, 4, 5].map(i => {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    return { short: d.toLocaleDateString('en-IN', { month: 'short' }), full: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), member: 0, guest: 0, fee: 0 };
  });
  gifts.concat(fees.map(f => ({ ...f, kind: 'fee' }))).forEach(r => {
    const d = new Date(r.paidAt), m = months[(d.getFullYear() - start.getFullYear()) * 12 + d.getMonth() - start.getMonth()];
    if (m) m[r.kind] += r.amount;
  });
  months.forEach(m => { m.total = m.member + m.guest + m.fee; });
  const ids = latest.map(d => d.userId).filter(Boolean);
  const givers = ids.length ? await User.findAll({ where: { id: ids }, attributes: ['id', 'name'] }) : [];
  const nameOf = d => (givers.find(u => u.id === d.userId) || d.guest || {}).name || 'Name not given';
  res.render('admin/dashboard', {
    title: 'Dashboard', waiting, report, unsigned: isAdmin && !brand.own('signature'),
    latest: latest.map(d => ({ name: nameOf(d), kind: d.kind === 'member' ? 'Member' : 'Visitor', amount: d.amount, paidAt: d.paidAt, txnId: d.txnId })),
    today: now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    months: money ? months : null
  });
});

/* The dashboard's short report: a few figures from every part of the portal,
   and only the parts this person may open. */
async function reportFor(res) {
  const may = key => res.locals.isAdmin || (res.locals.managerSections || []).includes(key);
  const c = res.locals.navCounts, A = '/portal/admin', soon = new Date(Date.now() + 30 * 864e5);
  const paid = { status: 'paid' };
  const part = async (ok, title, href, rows) => ok
    ? { title, href, rows: await Promise.all(rows.map(async ([label, value, money]) => [label, (await value) || 0, money])) } : null;
  const parts = await Promise.all([
    part(may('members') || may('memberships'), 'Members', A + '/members', [
      ['Active members', User.count({ where: { role: 'member', status: 'active' } })],
      ['Waiting to pay', User.count({ where: { role: 'member', status: 'guest' } })],
      ['Ending in 30 days', User.count({ where: { role: 'member', status: 'active', membershipValidTill: { [Op.between]: [new Date(), soon] } } })],
      ['Already ended', User.count({ where: { role: 'member', status: 'active', membershipValidTill: { [Op.lt]: new Date() } } })]]),
    part(may('donations'), 'Donations', A + '/donations', [
      ['Total received', Donation.sum('amount', { where: paid }), true],
      ['From members', Donation.count({ where: { ...paid, kind: 'member' } })],
      ['From visitors', Donation.count({ where: { ...paid, kind: 'guest' } })],
      ['Cash and offline', OfflineDonation.count()]]),
    part(may('leads'), 'Donation leads', A + '/leads', [
      ['To call now', c.leadsDue],
      ['Promised to donate', Lead.count({ where: { status: 'promised' } })],
      ['Donated', Lead.count({ where: { status: 'donated' } })],
      ['All leads', c.leads]]),
    part(may('memberships'), 'Membership fees', A + '/membership-receipts', [
      ['Total received', MembershipPayment.sum('amount'), true],
      ['Receipts given', MembershipPayment.count()]]),
    part(may('certificates'), 'Certificates', A + '/certificates', [
      ['Certificate types', Certificate.count()],
      ['Given to members', CertificateIssue.count()],
      ['Given to visitors', VisitorCertificate.count()],
      ['Withdrawn', Revocation.count({ where: { kind: 'certificate' } })]]),
    part(may('letters'), 'Appointment letters', A + '/appointments', [
      ['Letters issued', AppointmentLetter.count()],
      ['Withdrawn', Revocation.count({ where: { kind: 'appointment' } })]]),
    part(may('volunteers'), 'Volunteers', A + '/volunteers', [
      ['New', Volunteer.count({ where: { status: 'new' } })],
      ['Active', Volunteer.count({ where: { status: 'active' } })],
      ['All sign-ups', Volunteer.count()]]),
    part(may('enquiries'), 'Enquiries', A + '/enquiries', [
      ['New', Enquiry.count({ where: { status: 'new' } })],
      ['Replied', Enquiry.count({ where: { status: 'replied' } })],
      ['All messages', Enquiry.count()]]),
    part(res.locals.isAdmin, 'Website', A + '/cms', [
      ['Gallery photos', GalleryItem.count()],
      ['Press items', PressItem.count()],
      ['Board members', BoardMember.count()]]),
    part(res.locals.isAdmin, 'Emails', A + '/mail/sent', [
      ['Sent', MailLog.count({ where: { status: 'sent' } })],
      ['Not sent', c.mailMissed]]),
    part(may('notices'), 'Notices', A + '/notices', [['Showing now', Notice.count({ where: { active: true } })]]),
    part(may('verification'), 'Document checks', A + '/verification-log', [
      ['Last 30 days', VerificationScan.count({ where: { createdAt: { [Op.gte]: new Date(Date.now() - 30 * 864e5) } } })],
      ['All checks', VerificationScan.count()]]),
    part(res.locals.isAdmin, 'Accounts', A + '/users', [
      ['All users', c.users], ['Managers', c.managers], ['Blocked', c.blocked]])
  ]);
  return parts.filter(Boolean);
}

/* Every open request in one list. Donation leads have a list of their own, so
   the page only says how many there are: its number is the one on the badge. */
router.get('/requests', async (req, res) => {
  const all = await waitingFor(res, 100), calls = all.find(q => q.key === 'leads');
  res.render('admin/requests', { title: 'Waiting for you', waiting: all.filter(q => q !== calls), calls, saved: req.query.saved });
});

/* "Mark all as read" on the bell. */
router.post('/seen', async (req, res) => { await seen.mark(req.session.userId, seen.QUEUES); res.json({ ok: true }); });

/* The menu and the bell of a page that stays open ask for this. */
router.get('/counts', (req, res) => {
  res.set('Cache-Control', 'no-store').json(navNumbers(adminNav({ admin: res.locals.isAdmin, managerSections: res.locals.managerSections, counts: res.locals.navCounts, here: '' })));
});

/* The search box in the top bar: members by name, ID, phone or email. */
router.get('/find', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 60);
  if (q.length < 2) return res.json([]);
  const like = { [Op.like]: `%${q}%` };
  const rows = await User.findAll({
    where: { role: 'member', [Op.or]: [{ name: like }, { memberId: like }, { email: like }, { phone: like }] },
    attributes: ['id', 'name', 'memberId'], order: [['name', 'ASC']], limit: 6
  });
  res.json(rows.map(u => ({ id: u.id, name: u.name, memberId: u.memberId })));
});

/* Foundation details, printed on every document. */
router.get('/foundation', adminOnly, (req, res) => {
  res.render('admin/foundation', { title: 'Foundation details', fields: org.FIELDS, values: config.org,
    saved: req.query.saved, error: null });
});
router.post('/foundation', adminOnly, async (req, res) => {
  const bad = await org.save(SiteContent, req.body || {});
  if (!bad) return res.redirect('/portal/admin/foundation?saved=1');
  res.status(400).render('admin/foundation', { title: 'Foundation details', fields: org.FIELDS, values: req.body, saved: null, error: bad });
});

/* The logo, in its three shapes (utils/brand.js). */
router.get('/logo', adminOnly, (req, res) => {
  const changed = {};
  Object.keys(brand.SHAPES).forEach(k => { changed[k] = !!brand.own(k); });
  res.render('admin/logo', { title: 'Logo', shapes: brand.SHAPES, changed, version: Date.now(), saved: req.query.saved, error: req.query.error });
});
router.post('/logo', adminOnly, async (req, res, next) => {
  try {
    const shape = Object.prototype.hasOwnProperty.call(brand.SHAPES, req.body.shape) && req.body.shape;
    let ok = !!shape;
    if (shape && req.body.do === 'reset') await brand.reset(shape);
    else if (shape) ok = await brand.save(shape, req.body.data);
    res.redirect('/portal/admin/logo?' + (ok ? 'saved=1' : 'error=1'));
  } catch (e) { next(e); }
});

/* Donation links and gateway, donation leads, emails. */
router.use(require('./giving').router);
router.use(require('./leads'));
router.use(require('./mail'));
router.use(require('./places'));
router.use(require('./partners'));
router.use(require('./social'));
router.use(require('./tax'));

// 1. Member list — Active / Guest
//
// "Guest" is a registration whose membership fee has not been received. The tab
// is labelled New Memberships for that reason, and every row on it carries an
// Unpaid pill and the action that turns it into a paid, active member.
/* view: 'all' the whole list, 'guest' only fees not received, 'volunteers' only
   the forms. A manager sees the kinds of people their sections allow. The list
   itself, one page at a time, is utils/people.js. */
async function showPeople(req, res, view) {
  const may = key => res.locals.isAdmin || (res.locals.managerSections || []).includes(key);
  const pick = (v, list, or) => list.includes(v) ? v : or, said = req.query, was = req.session.people || {};
  /* Cards or list, how many on a page and the order stay chosen while signed in. */
  const keep = { look: pick(said.look, ['list', 'cards'], was.look || 'list'), per: pick(Number(said.per), people.PER, was.per || 25), sort: pick(said.sort, ['new', 'old', 'name'], was.sort || 'new') };
  if (['look', 'per', 'sort'].some(k => keep[k] !== was[k])) req.session.people = keep;
  const q = String(said.q || '').trim().slice(0, 80);
  const show = view === 'volunteers' ? pick(said.status, VOL_STATUSES, 'all') : view === 'all' ? pick(said.show, ['member', 'volunteer', 'unpaid', 'soon', 'over', 'out'], 'all') : 'all';
  const list = await people.page(view, { forms: may('volunteers'), q, show, sort: keep.sort, per: keep.per, at: parseInt(said.page, 10) || 1 });
  res.render('admin/members', {
    title: { guest: 'New memberships', volunteers: 'Volunteers' }[view] || 'Members and volunteers',
    list, view, q, show, ...keep, pers: people.PER, statuses: VOL_STATUSES, seesForms: may('volunteers'),
    plans: config.plans, modes: membership.OFFLINE_MODES,
    saved: said.saved, error: said.error
  });
}
/* Back to the same page of the list after a button on it, with the choices made there. */
function listBack(req, or, saved) {
  try {
    const u = new URL(req.get('referer'));
    if (u.host === req.get('host') && /^\/portal\/admin\/(members|volunteers)$/.test(u.pathname)) {
      u.searchParams.delete('saved'); u.searchParams.delete('error'); if (saved) u.searchParams.set('saved', saved);
      return u.pathname + u.search;
    }
  } catch (e) { /* no address was sent along */ }
  return or;
}
/* One page of any other long list: ?q= &page= &per=. How many on a page stays
   chosen while signed in. `rows` are all of them, or { count, load(limit, offset) }. */
async function listPage(req, rows, text) {
  const said = req.query, per = people.PER.includes(Number(said.per)) ? Number(said.per) : req.session.per || 25;
  if (per !== (req.session.per || 25)) req.session.per = per;
  const q = String(said.q || '').trim().slice(0, 80), asked = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (Array.isArray(rows) && asked.length) rows = rows.filter(r => { const t = text(r).filter(Boolean).join(' ').toLowerCase(); return asked.every(w => t.includes(w)); });
  const total = Array.isArray(rows) ? rows.length : rows.count, pages = Math.max(1, Math.ceil(total / per)), page = Math.min(Math.max(1, parseInt(said.page, 10) || 1), pages), from = (page - 1) * per;
  const shown = Array.isArray(rows) ? rows.slice(from, from + per) : await rows.load(per, from), keep = {};
  for (const [k, v] of Object.entries(said)) if (typeof v === 'string' && v && !['page', 'per', 'saved', 'error'].includes(k)) keep[k] = v;
  return { rows: shown, total, page, pages, per, pers: people.PER, q, keep, from: shown.length ? from + 1 : 0, to: from + shown.length };
}
/* After Withdraw or Restore: the list it was pressed on, or the page given. */
function docBack(req, or, saved) {
  try {
    const u = new URL(req.get('referer'));
    if (u.host === req.get('host') && /^\/portal\/admin\/(certificates\/issued|visitor-certificates|appointments)$/.test(u.pathname)) { u.searchParams.delete('error'); u.searchParams.set('saved', saved); return u.pathname + u.search; }
  } catch (e) { /* no address was sent along */ }
  return or + '?saved=' + saved;
}
router.get('/members', (req, res, next) => showPeople(req, res, req.query.status === 'guest' ? 'guest' : 'all').catch(next));

/* Record a membership fee taken offline, and activate the member.
   This is the other half of "registered but has not paid": the fee usually
   arrives as cash at an event or as a bank transfer, and until now there was no
   way to enter one — membership could only be granted by completing a
   Razorpay checkout. */
router.post('/members/:id/membership', async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || user.role !== 'member') return res.status(404).send('No such member');

  const mode = String(req.body.mode || '').toLowerCase();
  if (!membership.isOfflineMode(mode)) {
    // 'online' is rejected on purpose — see utils/membership.js. A cash payment
    // must never be recordable as a gateway transaction.
    return res.redirect('/portal/admin/members?status=guest&error=mode');
  }

  const plan = membership.planKey(req.body.plan);
  // The amount is what was actually collected, which is not always the list
  // price. Blank means "the plan price".
  const rupees = parseFloat(req.body.amount);
  const amount = Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : undefined;
  if (req.body.amount && amount === undefined) {
    return res.redirect('/portal/admin/members?status=guest&error=amount');
  }

  const when = req.body.paidAt ? new Date(req.body.paidAt) : null;
  const paidAt = when && !isNaN(when) && when <= new Date(Date.now() + 86400000) ? when : new Date();

  const first = !user.memberId;
  const payment = await membership.activate({
    user, MembershipPayment, plan, amount, mode,
    reference: String(req.body.reference || '').trim().slice(0, 120) || null,
    note: String(req.body.note || '').trim().slice(0, 240) || null,
    recordedBy: req.session.userId,
    paidAt
  });
  if (first) after.later(after.memberJoined(payment));

  res.redirect(`/portal/admin/members/${user.id}?saved=${encodeURIComponent(payment.receiptNo)}`);
});

/* One member, everything about them on one page — the "View" action.
   Membership and its payment history, certificates issued, donations given. */
router.get('/members/:id', async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || user.role !== 'member') return res.status(404).render('error',
    { title: 'Not found', message: 'No such member.' });

  const [payments, issues, donations, access, certs, card, home] = await Promise.all([
    MembershipPayment.findAll({ where: { userId: user.id }, order: [['paidAt', 'DESC']] }),
    CertificateIssue.findAll({
      where: { userId: user.id },
      include: [{ model: Certificate, as: 'certificate', attributes: ['id', 'title'] }],
      order: [['issuedAt', 'DESC']]
    }),
    require('../utils/my-donations').donationsOf(user, { paidOnly: true }),
    UserAccess.findOne({ where: { userId: user.id } }),
    Certificate.findAll({ order: [['title', 'ASC']] }),
    IdCardProfile.findOne({ where: { userId: user.id } }),
    MemberDetail.findOne({ where: { userId: user.id } })
  ]);

  /* Which of this person's codes have been withdrawn. One query for the page,
     so each certificate row can show its own state without N+1 lookups. */
  const codes = issues.map(i => i.serial).concat(user.memberId ? [user.memberId] : []);
  const revoked = codes.length
    ? (await Revocation.findAll({ where: { code: codes } })).reduce((m, r) => {
        m[r.code] = r; return m;
      }, {})
    : {};

  const newPassword = req.session.newPassword && req.session.newPassword.id === user.id ? req.session.newPassword.password : null;
  delete req.session.newPassword;                   // shown once

  res.render('admin/member-detail', {
    newPassword, mustChange: !!(access && access.mustChangePassword),
    title: user.name, member: user, payments, issues, donations, certs,
    card, home, revoked, bloodGroups: BLOOD_GROUPS,
    verifyUrl: user.memberId ? require('../utils/verify').verifyUrl(user.memberId) : null,
    blocked: !!(access && access.blocked),
    plans: config.plans, modes: membership.OFFLINE_MODES,
    saved: req.query.saved, error: req.query.error
  });
});

/* card.pdf was the old one-page landscape card. There is one card now and it is
   idcard.pdf, so this redirects rather than 404s: the old URL is sitting in
   open tabs and browser history, and somebody has certainly pasted it into a
   WhatsApp message. 302, not 301 — a permanent redirect is cached by the
   browser forever and would be impossible to walk back. */
router.get('/members/:id/card.pdf', (req, res) =>
  res.redirect(302, `/portal/admin/members/${encodeURIComponent(req.params.id)}/idcard.pdf`));

/* Their most recent membership receipt, straight from the row. */
router.get('/members/:id/receipt.pdf', async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || user.role !== 'member') return res.status(404).send('No such member');
  const payment = await MembershipPayment.findOne({
    where: { userId: user.id }, order: [['paidAt', 'DESC']]
  });
  if (!payment) return res.status(404).render('error', {
    title: 'No receipt',
    message: `No membership payment has been recorded for ${user.name} yet.`
  });
  await membershipReceiptPdf(res, payment, user);
});

/* The one place a member's certificate is created. The automatic email only goes
   out if it is switched on in Mail design, and never holds up the page. */
async function issueCertificate(cert, user, extra = {}) {
  const issue = await CertificateIssue.create({ certificateId: cert.id, userId: user.id, serial: serial('TKF-C'),
    ...(extra.issuedAt ? { issuedAt: extra.issuedAt } : {}) });
  if (extra.details) await certificates.saveDetails(issue.id, extra.details);
  mailer.sendFor('certificate', issue.id).catch(e => console.error('certificate email:', e.message));
  return issue;
}

/* Issue a certificate to this member, from the member's own row.
   The existing route is POST /certificates/:id/issue, which starts from the
   certificate and picks a member; this starts from the member and picks a
   certificate. Same table, opposite direction — which is the direction you are
   facing when you are looking at a member. */
router.post('/members/:id/certificate', async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || user.role !== 'member') return res.status(404).send('No such member');
  const cert = await Certificate.findByPk(req.body.certificateId);
  if (!cert) return res.redirect(`/portal/admin/members/${user.id}?error=nocert`);

  // Do not issue the same certificate to the same person twice: the serial is
  // what makes it verifiable, and two live serials for one award is a mess to
  // unpick later.
  const already = await CertificateIssue.findOne({
    where: { certificateId: cert.id, userId: user.id }
  });
  if (already) return res.redirect(`/portal/admin/members/${user.id}?error=duplicate`);

  const issue = await issueCertificate(cert, user);
  res.redirect(`/portal/admin/members/${user.id}?saved=${encodeURIComponent(issue.serial)}`);
});

/* ==========================================================================
   Revocation.

   This used to be a DELETE. Destroying the issue row was wrong in a way that
   only shows up once the certificates are verifiable: the paper certificate is
   still in somebody's hands, and after a delete its serial verified as "not
   recognised" — as though we had never issued it. That is indistinguishable
   from a forgery, and it loses the record that we ever made the award.

   A revocation is a row instead. The serial keeps resolving, and now says
   "withdrawn on <date>", with a reason. It can also be undone, which a delete
   could not be.
   ========================================================================== */

async function revoke(code, kind, req) {
  const [row] = await Revocation.findOrCreate({
    where: { code },
    defaults: {
      kind,
      reason: String(req.body.reason || '').trim().slice(0, 240) || null,
      revokedBy: req.session.userId,
      revokedAt: new Date()
    }
  });
  return row;
}

router.post('/members/:id/certificate/:issueId/revoke', async (req, res) => {
  const row = await CertificateIssue.findOne({
    where: { id: req.params.issueId, userId: req.params.id }
  });
  if (row) await revoke(row.serial, 'certificate', req);
  res.redirect(docBack(req, `/portal/admin/members/${req.params.id}`, 'revoked'));
});

router.post('/members/:id/certificate/:issueId/restore', async (req, res) => {
  const row = await CertificateIssue.findOne({
    where: { id: req.params.issueId, userId: req.params.id }
  });
  if (row) await Revocation.destroy({ where: { code: row.serial } });
  res.redirect(docBack(req, `/portal/admin/members/${req.params.id}`, 'restored'));
});

/* Revoking the membership CARD, which is a different thing from deactivating
   the account: a card can be reported lost and cancelled while the person
   remains a member in good standing and gets a replacement. */
router.post('/members/:id/card/revoke', async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || !user.memberId) return res.redirect(`/portal/admin/members/${req.params.id}?error=nocard`);
  await revoke(user.memberId, 'member', req);
  res.redirect(`/portal/admin/members/${user.id}?saved=revoked`);
});

router.post('/members/:id/card/restore', async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (user && user.memberId) await Revocation.destroy({ where: { code: user.memberId } });
  res.redirect(`/portal/admin/members/${req.params.id}?saved=restored`);
});

/* ==========================================================================
   ID card details and printing.
   ========================================================================== */

const cardPhoto = (req, res, next) => {
  uploadImage.single('photo')(req, res, err => {
    if (err) return res.status(err.status || 400).render('error',
      { title: 'Upload failed', message: uploadErrorMessage(err) });
    next();
  });
};

router.post('/members/:id/idcard', cardPhoto, async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user) {
    if (req.file) dropPhoto(req.file.filename);
    return res.status(404).send('No such member');
  }

  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n) || null;
  const day = v => {
    const d = v ? new Date(v) : null;
    return d && !isNaN(d) ? d.toISOString().slice(0, 10) : null;
  };
  const type = ['member', 'staff', 'volunteer'].includes(req.body.cardType) ? req.body.cardType : 'member';

  const data = {
    cardType: type,
    employeeCode: s(req.body.employeeCode, 60),
    designation:  s(req.body.designation, 80),
    department:   s(req.body.department, 80),
    // Constrained: a blood group is one of eight values, and "O positive
    // (maybe)" on a card that might be read in an emergency is worse than blank.
    bloodGroup:   BLOOD_GROUPS.includes(req.body.bloodGroup) ? req.body.bloodGroup : null,
    joinedOn:   day(req.body.joinedOn),
    issuedOn:   day(req.body.issuedOn) || new Date().toISOString().slice(0, 10),
    validUntil: day(req.body.validUntil),
    updatedBy:  req.session.userId
  };

  const [profile] = await IdCardProfile.findOrCreate({
    where: { userId: user.id }, defaults: { userId: user.id }
  });
  if (req.file) {
    dropPhoto(profile.photoFile);
    data.photoUrl = '/uploads/' + req.file.filename;
    data.photoFile = req.file.filename;
  } else if (req.body.removePhoto === 'on') {
    dropPhoto(profile.photoFile);
    data.photoUrl = null;
    data.photoFile = null;
  }
  await profile.update(data);
  res.redirect(`/portal/admin/members/${user.id}?saved=card`);
});

/* The one ID card. cardContext gathers the profile, the photograph and the code
   the QR carries, so this route and the member's own download produce the same
   document byte for byte. */
router.get('/members/:id/idcard.pdf', async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user) return res.status(404).send('No such member');
  const { profile, photoPath, code, reason } = await cardContext(IdCardProfile, user);
  if (!code) return res.status(400).render('error', { title: 'No ID number yet', message: reason });
  await idCardPdf(res, user, profile, { photoPath, code });
});

/* ==========================================================================
   Appointment letters.

   Generated per use. Nothing is stored but the row; the PDF is re-rendered from
   it on every request, so a reprint is free and there is no file store.

   WHO CAN RECEIVE ONE. Active members only — the same rule, and the same
   reason, as Certificates -> Generate: the letter prints a Member ID and
   verifies against it, and a person with no Member ID has nothing for the QR to
   resolve to. Registrations whose fee has not arrived are not offered, because
   they are not members yet.
   ========================================================================== */

/* The letter's own defaults. Deliberately thin: these are the values an admin
   would otherwise retype on every letter, NOT policy decisions. Anything that
   is a real term of employment is left blank so somebody has to think about it
   and type it in. */
const LETTER_KIND_LABEL = { staff: 'Staff', volunteer: 'Volunteer', board: 'Board / trustee',
  intern: 'Intern', advisor: 'Advisor', other: 'Other' };

/* The subject line, chosen from SUBJECTS. "Other" is typed in. Every letter
   needs one: it decides the duties the letter prints. */
function subjectFromForm(body) {
  const pick = SUBJECTS.find(s => s.key === body.subject);
  if (!pick) return { subject: '', kind: 'other', role: '' };
  const typed = String(body.subjectOther || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const subject = pick.subject || typed;
  return { subject, kind: pick.kind, role: pick.role || subject.replace(/^appointment as (an? )?/i, '') };
}

/* Read the form once, for both preview and issue, so the document you looked at
   is the document you sent. Two readers would drift. */
function letterFromForm(body, user) {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n) || null;
  const about = subjectFromForm(body);
  return {
    userId: user ? user.id : null,
    subject: about.subject,   // saved in AppointmentSubject
    kind: about.kind,
    // Snapshotted from the member record, overridable — the address on file is
    // often the one the letter should go to, but not always.
    name:    s(body.name, 120) || (user && user.name) || null,
    address: s(body.address, 240) || (user && user.city) || null,
    phone:   s(body.phone, 30)  || (user && user.phone) || null,
    email:   s(body.email, 160) || (user && user.email) || null,

    designation:    s(body.designation, 120) || s(about.role, 120),
    department:     s(body.department, 120),
    reportsTo:      s(body.reportsTo, 120),
    location:       s(body.location, 120),
    joiningDate:    s(body.joiningDate, 10),
    // No pay, probation or employment type: every position is honorary. The
    // columns stay for letters issued before that.
    hours:          s(body.hours, 120),
    notice:         s(body.notice, 60),

    signatoryName: s(body.signatoryName, 120),
    signatoryRole: s(body.signatoryRole, 120) || 'Authorised Signatory',
    letterDate:    s(body.letterDate, 10) || new Date().toISOString().slice(0, 10)
  };
}

/* One form (choose the member, choose the subject), then the register. */
router.get('/appointments', async (req, res) => {
  const [members, letters] = await Promise.all([
    User.findAll({ where: { role: 'member', status: 'active' }, order: [['name', 'ASC']],
      attributes: ['id', 'name', 'memberId', 'city'] }),
    AppointmentLetter.findAll({ order: [['createdAt', 'DESC']] })
  ]);
  const [revs, abouts] = await Promise.all([Revocation.findAll(), AppointmentSubject.findAll()]);
  const revoked = {}, subjectOf = {}, counts = {};
  revs.forEach(r => { revoked[r.code] = r; });
  abouts.forEach(a => { subjectOf[a.letterId] = a.subject; });
  // userId -> letters that person already has, so a second one is not issued by accident.
  letters.forEach(l => { if (l.userId) counts[l.userId] = (counts[l.userId] || 0) + 1; });

  const show = ['valid', 'withdrawn'].includes(req.query.status) ? req.query.status : '', gone = letters.filter(l => revoked[l.serial]).length;
  const list = await listPage(req, letters.filter(l => !show || (show === 'withdrawn') === !!revoked[l.serial]), l => [l.name, l.serial, l.designation, l.department, l.location, subjectOf[l.id]]);
  res.render('admin/appointments', {
    title: 'Appointment letters', list, show, gone, all: letters.length,
    members, letters: list.rows, revoked, counts, subjectOf, subjects: SUBJECTS,
    kindLabel: LETTER_KIND_LABEL, chosen: String(req.query.member || ''),
    saved: req.query.saved, error: req.query.error
  });
});

/* Preview. Renders from the form WITHOUT writing a row, watermarked SPECIMEN.
   The point is to see the wording and the spacing before a serial is burned —
   serials are permanent and a mistyped one cannot be tidied away. */
router.post('/appointments/preview', async (req, res) => {
  const user = req.body.userId ? await User.findByPk(req.body.userId) : null;
  const draft = letterFromForm(req.body, user);
  if (draft.subject === '') return res.redirect('/portal/admin/appointments?error=subject');
  if (!draft.name) return res.redirect('/portal/admin/appointments?error=name');
  await appointmentLetterPdf(res, draft, { specimen: true });
});

/* Issue. Mints the serial, writes the row. */
router.post('/appointments', async (req, res) => {
  const user = req.body.userId ? await User.findByPk(req.body.userId) : null;
  if (!user || user.role !== 'member' || user.status !== 'active') {
    return res.redirect('/portal/admin/appointments?error=member');
  }
  const { subject, ...data } = letterFromForm(req.body, user);
  if (subject === '') return res.redirect('/portal/admin/appointments?error=subject');
  if (!data.name) return res.redirect('/portal/admin/appointments?error=name');
  if (!data.designation) return res.redirect('/portal/admin/appointments?error=designation');

  const row = await AppointmentLetter.create(Object.assign(data, {
    serial: serial('TKF-AL'),
    issuedBy: req.session.userId
  }));
  // A letter must never exist without the subject it was issued under.
  try { await AppointmentSubject.create({ letterId: row.id, subject }); }
  catch (e) { await row.destroy(); throw e; }
  res.redirect(`/portal/admin/appointments?saved=${encodeURIComponent(row.serial)}`);
});

/* The document. Re-rendered from the row every time — this is the "per use"
   part. specimen:false, and this is the ONLY caller that passes it. */
router.get('/appointments/:id.pdf', async (req, res) => {
  const l = await AppointmentLetter.findByPk(req.params.id);
  if (!l) return res.status(404).send('Not found');
  const about = await AppointmentSubject.findOne({ where: { letterId: l.id } });
  await appointmentLetterPdf(res, { ...l.get({ plain: true }), subject: about && about.subject }, { specimen: false });
});

/* Withdrawal, not deletion — same as cards and certificates. A letter that has
   been handed over exists whether or not the row does; deleting it would make a
   scan say "not recognised", which reads as forgery rather than withdrawal. */
router.post('/appointments/:id/revoke', async (req, res) => {
  const l = await AppointmentLetter.findByPk(req.params.id);
  if (l) await revoke(l.serial, 'appointment', req);
  res.redirect(docBack(req, '/portal/admin/appointments', 'withdrawn'));
});

router.post('/appointments/:id/restore', async (req, res) => {
  const l = await AppointmentLetter.findByPk(req.params.id);
  if (l) await Revocation.destroy({ where: { code: l.serial } });
  res.redirect(docBack(req, '/portal/admin/appointments', 'restored'));
});

/* ==========================================================================
   Verification scan log — who checked what, and what they were told.
   ========================================================================== */
router.get('/verification-log', async (req, res) => {
  const filter = await reportFilter.read('verify', req.query), { result, kind } = filter.v;
  const words = String(req.query.q || '').trim().toUpperCase().slice(0, 40);
  const where = { ...filter.where('createdAt'), ...(kind && { kind }), ...(words && { code: { [Op.like]: `%${words}%` } }) }, these = { ...where, ...(result && { result }) };
  const [count, tally] = await Promise.all([
    VerificationScan.count({ where: these }),
    VerificationScan.count({ where, group: ['result'] })
  ]);
  const counts = Object.fromEntries(tally.map(t => [t.result, Number(t.count)]));
  const list = await listPage(req, { count, load: (limit, offset) => VerificationScan.findAll({ where: these, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit, offset }) });
  const revocations = await Revocation.findAll({ order: [['revokedAt', 'DESC']] });
  res.render('admin/verification-log', {
    title: 'Verification log', scans: list.rows, list, count, counts, revocations, filter, docs: reportFilter.DOCS
  });
});

/* A certificate PDF for any member, without signing in as them. */
router.get('/members/:id/certificate/:issueId.pdf', async (req, res) => {
  const issue = await CertificateIssue.findOne({
    where: { id: req.params.issueId, userId: req.params.id },
    include: [{ model: Certificate, as: 'certificate' }]
  });
  if (!issue) return res.status(404).send('Not found');
  const user = await User.findByPk(req.params.id);
  await certificates.print(res, issue, user);
});

/* 1b. Membership receipts — every fee received, in one list. */
async function membershipFees(query) {
  const filter = await reportFilter.read('membership-receipts', query), { plan, mode } = filter.v;
  const payments = (await MembershipPayment.findAll({
    where: plan ? { plan } : {},
    include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email', 'memberId'] }],
    order: [['paidAt', 'DESC']]
  })).filter(p => filter.inside(p.paidAt || p.createdAt) && reportFilter.paidBy(mode, p.mode || 'online'));
  return { filter, payments, total: payments.reduce((n, p) => n + p.amount, 0) };
}
const showFees = async (req, res) => res.render('admin/membership-receipts', {
  title: 'Membership receipts', ...await membershipFees(req.query), modeLabel: MODE_LABEL, plans: config.plans
});
router.get('/membership-receipts', showFees);

router.get('/membership-receipts/:id/pdf', async (req, res) => {
  const payment = await MembershipPayment.findByPk(req.params.id);
  if (!payment) return res.status(404).send('Not found');
  const user = await User.findByPk(payment.userId);
  await membershipReceiptPdf(res, payment, user);
});

router.get('/membership-receipts.csv', async (req, res) => {
  const { payments } = await membershipFees(req.query);
  sendCsv(res, 'membership-receipts.csv', ['Receipt', 'Date', 'MemberId', 'Name', 'Email', 'Plan', 'Amount(INR)', 'Mode', 'Reference', 'ValidTill', 'RecordedOffline'], payments.map(p => {
    const u = p.user || {};
    return [
      p.receiptNo, (p.paidAt || p.createdAt).toISOString().slice(0, 10),
      u.memberId || '', u.name || '', u.email || '',
      p.plan || '', (p.amount / 100).toFixed(2), p.mode || '',
      p.reference || '',
      p.validTill ? p.validTill.toISOString().slice(0, 10) : '',
      p.recordedBy ? 'yes' : 'no'
    ];
  }));
});

// 2. Certificates
router.get('/certificates', async (req, res) => {
  const certs = await Certificate.findAll({
    include: [{ model: CertificateIssue, as: 'issued' }],
    order: [['createdAt', 'DESC']]
  });
  const have = new Set(certs.map(c => sameTitle(c.title)));
  res.render('admin/certificates', {
    title: 'Certificates', certs, styles: await styleMap(certs.map(c => c.id)),
    designs: CERT_TEMPLATES, presets: CERT_PRESETS.filter(p => !have.has(sameTitle(p.title))),
    saved: req.query.saved, added: Number(req.query.n) || 0, error: req.query.error
  });
});

const sameTitle = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();

/* Create a type and its design together. Null if the title is already in use:
   two types with one name cannot be told apart when issuing. */
async function createCertType({ title, description, template }) {
  const all = await Certificate.findAll({ attributes: ['title'] });
  if (all.some(c => sameTitle(c.title) === sameTitle(title))) return null;
  const cert = await Certificate.create({ title, description });
  await CertificateStyle.create({ certificateId: cert.id, template });
  return cert;
}

router.post('/certificates', async (req, res) => {
  const title = String(req.body.title || '').trim().slice(0, 120);
  if (!title) return res.redirect('/portal/admin/certificates?error=title');
  const made = await createCertType({
    title, description: String(req.body.description || '').trim().slice(0, 400) || null,
    template: CERT_TEMPLATE_KEYS.includes(req.body.template) ? req.body.template : 'navy'
  });
  res.redirect('/portal/admin/certificates?' + (made ? 'saved=created' : 'error=exists'));
});

/* Add ready-made types: one by key, or every one not there yet. */
router.post('/certificates/presets', async (req, res) => {
  let n = 0;
  for (const p of CERT_PRESETS) {
    if ((req.body.key === 'all' || req.body.key === p.key) && await createCertType(p)) n++;
  }
  res.redirect('/portal/admin/certificates' + (n ? `?saved=presets&n=${n}` : ''));
});

/* A printed design filled with sample details and marked SAMPLE. */
router.get('/samples/:set/:key.pdf', async (req, res) => {
  if (!await samplePdf(res, req.params.set, req.params.key)) res.status(404).send('Not found');
});
/* ORDER MATTERS. These two must stay ABOVE '/certificates/:id' — Express
   matches in declaration order, so with :id first a request for
   /certificates/generate is handled as certificate id "generate" and dies in
   findByPk. Do not move them below it. */
/* "Generate Certificate" — the reference admin's flow. Starts from the list of
   active members rather than from a certificate, which is the direction you are
   facing when you have a batch of people to award. */
router.get('/certificates/generate', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const where = { role: 'member', status: 'active' };
  if (q) {
    /* LOWER, because Postgres takes capital letters as different ones. */
    where[Op.or] = ['name', 'email', 'memberId', 'phone'].map(c => sqlWhere(fn('LOWER', col(c)), { [Op.like]: `%${q.toLowerCase()}%` }));
  }
  const [list, certs] = await Promise.all([
    User.count({ where }).then(count => listPage(req, { count, load: (limit, offset) => User.findAll({ where, order: [['name', 'ASC'], ['id', 'ASC']], limit, offset }) })),
    Certificate.findAll({ order: [['title', 'ASC']] })
  ]);
  const members = list.rows, issues = members.length
    ? await CertificateIssue.findAll({ where: { userId: members.map(m => m.id) } })
    : [];
  // userId -> Set of certificateIds already issued, so the page can grey out a
  // duplicate instead of letting the admin click it and get an error.
  const already = {};
  issues.forEach(i => {
    (already[i.userId] = already[i.userId] || []).push(i.certificateId);
  });
  res.render('admin/cert-generate', {
    title: 'Generate certificate', list, members, certs, already, q,
    saved: req.query.saved, error: req.query.error
  });
});

/* The signature on every certificate (utils/brand.js keeps the picture; a white
   copy is for the dark designs). */
router.get('/certificates/signature', adminOnly, (req, res) => {
  res.render('admin/cert-signature', { title: 'Signature', org: config.org, has: !!brand.own('signature'), version: Date.now(),
    saved: req.query.saved, error: req.query.error });
});
router.get('/certificates/signature.png', adminOnly, (req, res) => {
  const p = brand.own('signature');
  if (!p) return res.status(404).send('Not found');
  res.set('Cache-Control', 'no-store').sendFile(p);
});
router.post('/certificates/signature', adminOnly, async (req, res, next) => {
  try {
    const b = req.body || {}, done = ok => res.redirect('/portal/admin/certificates/signature?' + (ok ? 'saved=1' : 'error=1'));
    if (b.do === 'name') return done(!await org.save(SiteContent, { ...config.org, signatory: b.signatory, signatoryRole: b.signatoryRole }));
    if (b.do === 'reset') { await brand.reset('signature'); await brand.reset('signaturelight'); return done(true); }
    done(await brand.save('signature', b.data) && await brand.save('signaturelight', b.light));
  } catch (e) { next(e); }
});

/* One issued certificate: its printed details, a preview, and sending it. */
const findIssued = id => CertificateIssue.findByPk(id, { include: [{ model: Certificate, as: 'certificate' }, { model: User, as: 'user' }] });
router.get('/certificates/issued/:id(\\d+)', async (req, res) => {
  const issue = await findIssued(req.params.id);
  if (!issue || !issue.user || !issue.certificate) return res.status(404).render('error', { title: 'Not found', message: 'No such certificate.' });
  const notice = req.session.certNotice; delete req.session.certNotice;
  const [d, withdrawn, last] = await Promise.all([certificates.detailsOf(issue.id), Revocation.findOne({ where: { code: issue.serial } }),
    MailLog.findOne({ where: { kind: 'certificate', refId: issue.id, status: 'sent' }, order: [['id', 'DESC']] })]);
  res.render('admin/cert-edit', { title: issue.serial, issue, member: issue.user, d: d || {}, withdrawn: !!withdrawn, last, notice,
    issuedOn: isoDay(issue.issuedAt), pdf: `/portal/admin/members/${issue.userId}/certificate/${issue.id}.pdf`,
    designations: certificates.DESIGNATIONS, departments: certificates.DEPARTMENTS, saved: req.query.saved, error: req.query.error });
});
router.post('/certificates/issued/:id(\\d+)', async (req, res) => {
  const issue = await findIssued(req.params.id);
  if (!issue) return res.status(404).send('Not found');
  const back = '/portal/admin/certificates/issued/' + issue.id, { error, details, issuedAt } = certificates.clean(req.body);
  if (error) return res.redirect(back + '?error=' + error);
  await certificates.saveDetails(issue.id, details);
  if (issuedAt && isoDay(issue.issuedAt) !== isoDay(issuedAt)) await issue.update({ issuedAt });
  res.redirect(back + '?saved=details');
});
router.post('/certificates/issued/:id(\\d+)/send', async (req, res) => {
  const issue = await findIssued(req.params.id);
  if (!issue) return res.status(404).send('Not found');
  const withdrawn = await Revocation.findOne({ where: { code: issue.serial } });
  const r = withdrawn ? { error: 'It is withdrawn.' } : await mailer.sendFor('certificate', issue.id, { again: true });
  req.session.certNotice = r && r.status === 'sent' ? { ok: true, text: `Sent to ${r.email}.` } : { ok: false, text: 'Not sent. ' + (r ? r.error : 'The record is missing.') };
  res.redirect('/portal/admin/certificates/issued/' + issue.id);
});

/* Every certificate ever issued — members and visitors together, because
   "which certificates exist" is one question, not two. */
async function issuedCertificates(query) {
  const filter = await reportFilter.read('certificates', query), { kind, title, status } = filter.v;
  const [issues, visitors] = await Promise.all([
    CertificateIssue.findAll({
      include: [
        { model: Certificate, as: 'certificate', attributes: ['id', 'title'] },
        { model: User, as: 'user', attributes: ['id', 'name', 'email', 'memberId'] }
      ],
      order: [['issuedAt', 'DESC']]
    }),
    VisitorCertificate.findAll({ order: [['createdAt', 'DESC']] })
  ]);

  const revoked = Object.fromEntries((await Revocation.findAll()).map(r => [r.code, r]));

  /* One list, sorted together — an admin looking for a serial does not know or
     care which table it came from. */
  const rows = issues.map(i => ({
    serial: i.serial, title: i.certificate ? i.certificate.title : '—',
    holder: i.user ? i.user.name : '—', email: i.user ? i.user.email : '', code: i.user ? i.user.memberId : '', extra: i.user ? (i.user.memberId || i.user.email) : '',
    issuedAt: i.issuedAt, kind: 'member',
    pdf: i.user ? `/portal/admin/members/${i.user.id}/certificate/${i.id}.pdf` : null,
    memberId: i.user ? i.user.id : null, issueId: i.id
  })).concat(visitors.map(v => ({
    serial: v.serial, title: v.programme || 'Certificate',
    holder: v.name, email: v.email, extra: v.mobile || v.email || '',
    issuedAt: v.issuedOn ? new Date(v.issuedOn) : v.createdAt, kind: 'visitor',
    pdf: `/portal/admin/visitor-certificates/${v.id}.pdf`,
    visitorId: v.id
  }))).filter(r => filter.inside(new Date(r.issuedAt)) && (!kind || r.kind === kind) && (!title || r.title === title) && (!status || (status === 'withdrawn') === !!revoked[r.serial]))
    .sort((a, b) => new Date(b.issuedAt) - new Date(a.issuedAt));
  return { rows, revoked, filter };
}
router.get('/certificates/issued', async (req, res) => {
  const { rows, revoked, filter } = await issuedCertificates(req.query);
  const list = await listPage(req, rows, r => [r.serial, r.title, r.holder, r.email, r.extra]);
  res.render('admin/cert-issued', {
    title: 'Issued certificates', list, count: rows.length, rows: list.rows, revoked, filter,
    liveCount: rows.filter(r => !revoked[r.serial]).length,
    saved: req.query.saved
  });
});

router.get('/certificates/:id', async (req, res) => {
  const cert = await Certificate.findByPk(req.params.id, {
    include: [{ model: CertificateIssue, as: 'issued', include: [{ model: User, as: 'user', attributes: ['name', 'email', 'memberId'] }] }]
  });
  if (!cert) return res.status(404).render('error', { title: 'Not found', message: 'No such certificate.' });
  const members = await User.findAll({ where: { role: 'member', status: 'active' }, order: [['name', 'ASC']] });
  const file = await CertificateFile.findOne({ where: { certificateId: cert.id } });
  const style = await CertificateStyle.findOne({ where: { certificateId: cert.id } });
  res.render('admin/certificate-detail', {
    title: cert.title, cert, members, file,
    templates: CERT_TEMPLATES, template: style ? style.template : 'navy',
    designations: certificates.DESIGNATIONS, departments: certificates.DEPARTMENTS,
    saved: req.query.saved, error: req.query.error
  });
});
router.post('/certificates/:id/issue', async (req, res) => {
  const cert = await Certificate.findByPk(req.params.id);
  if (!cert) return res.status(404).send('No such certificate');
  const back = `/portal/admin/certificates/${cert.id}`;
  const user = await User.findOne({ where: { id: Number(req.body.userId) || 0, role: 'member', status: 'active' } });
  if (!user) return res.redirect(back + '?error=member');
  const where = { certificateId: cert.id, userId: user.id };
  if (await CertificateIssue.findOne({ where })) return res.redirect(back + '?error=duplicate');
  const extra = certificates.clean(req.body);
  if (extra.error) return res.redirect(back + '?error=dates');
  const issue = await issueCertificate(cert, user, extra);
  res.redirect(`${back}?saved=${encodeURIComponent(issue.serial)}`);
});

/* Look before issuing: the real drawing with what is typed in the form, marked
   SAMPLE and without a serial, so it can never be used as a certificate. */
router.post('/certificates/:id/preview', async (req, res) => {
  const cert = await Certificate.findByPk(req.params.id);
  if (!cert) return res.status(404).send('No such certificate');
  const user = await User.findOne({ where: { id: Number(req.body.userId) || 0, role: 'member' } });
  const { details, issuedAt } = certificates.clean(req.body);
  await certificatePdf(res, cert, { serial: 'TKF-C-0000-SAMPLE', issuedAt: issuedAt || new Date() },
    user || { name: 'Sample Name', memberId: 'TKF-M-0000-SAMPLE' }, await certificates.styleOf(cert.id), true, details);
});

// 3. Donation lists
router.get('/donations', async (req, res) => {
  const kind = ['guest', 'member'].includes(req.query.kind) ? req.query.kind : '';
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
  const paid = await Donation.findAll({ where: { status: 'paid' }, attributes: ['id', 'kind', 'amount', 'paidAt', 'createdAt'] });
  const sum = keep => { const l = paid.filter(keep); return { n: l.length, sum: l.reduce((n, d) => n + d.amount, 0) }; };
  const totals = { all: sum(() => true), member: sum(d => d.kind === 'member'), guest: sum(d => d.kind === 'guest'), month: sum(d => (d.paidAt || d.createdAt) >= month) };
  const donations = await Donation.findAll({
    where: kind ? { kind, status: 'paid' } : { status: 'paid' },
    include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email', 'memberId'] }],
    order: [['paidAt', 'DESC']]
  });
  const offlineBy = (await OfflineDonation.findAll({
    where: donations.length ? { donationId: donations.map(d => d.id) } : { donationId: -1 }
  })).reduce((m, r) => { m[r.donationId] = r; return m; }, {});
  res.render('admin/donations', {
    title: 'Donations', donations, kind, totals, offlineBy, modeLabel: MODE_LABEL,
    categories: config.donationCategories, modes: membership.OFFLINE_MODES,
    saved: req.query.saved, error: req.query.error
  });
});
async function donationsFor(query, start) {
  const filter = await reportFilter.read('donations', query, start);
  return { filter, ...await donationReport({ period: filter.period, from: filter.period === 'custom' && filter.from, to: filter.period === 'custom' && filter.to, ...filter.v }) };
}
/* The same figures as the page: ?period= or ?from=&to=, everything by default. */
router.get('/donations.csv', async (req, res) => {
  const { rows } = await donationsFor(req.query, 'all');
  sendCsv(res, 'donations.csv', ['Receipt', 'Date', 'Kind', 'Name', 'Email', 'Category', 'Amount(INR)', 'Txn', 'Paid by'],
    rows.map(r => [r.receiptNo, isoDay(r.at), r.kind, r.name, r.email, r.category,
      (r.amount / 100).toFixed(2), r.ref, MODE_LABEL[r.mode] || r.mode]));
});

router.get('/donation-report', async (req, res) => {
  const { filter, ...r } = await donationsFor(req.query, 'year');
  res.render('admin/donation-report', { title: 'Donation report', r, filter,
    modeLabel: MODE_LABEL,
    canCsv: res.locals.isAdmin || (res.locals.managerSections || []).includes('reports') });
});

/* Razorpay's raw account of events — every webhook delivery, verified,
   whether or not it matched a Donation/membership this app recognises. See
   the PaymentEvent comment in models/index.js for why this exists alongside
   the Donations list rather than instead of it. Admin-only (not grantable to
   a manager section): this is gateway payload data, including error detail
   on live failed payments, not something the donations-manager role needs to
   reconcile receipts. */
router.get('/payment-events', adminOnly, async (req, res) => {
  const filter = await reportFilter.read('payevents', req.query), { status, mode } = filter.v;
  const where = { ...filter.where('receivedAt'), ...(mode && { mode }) };
  const other = { [Op.or]: [{ [Op.notIn]: ['captured', 'failed'] }, { [Op.is]: null }] };
  const { rows: events, count } = await PaymentEvent.findAndCountAll({ where: { ...where, ...(status && { status: status === 'other' ? other : status }) }, order: [['receivedAt', 'DESC']], limit: 500 });
  const { unpaid, peopleFor } = require('../utils/unpaid');
  res.render('admin/payment-events', { title: 'Payment log', events, count, filter,
    toCall: await unpaid(filter.where('createdAt')), who: await peopleFor(events.map(e => e.txnId)),
    tally: (await PaymentEvent.findAll({ where, attributes: ['status', 'amount'] })).reduce((t, e) => {
      const k = ['captured', 'failed'].includes(e.status) ? e.status : 'other'; t[k].n++; t[k].sum += e.amount || 0; return t;
    }, { captured: { n: 0, sum: 0 }, failed: { n: 0, sum: 0 }, other: { n: 0, sum: 0 } }) });
});

// 4. Website content — RETIRED.
//
// This used to be a second, older admin screen writing five SiteContent rows
// (about/banner/team/works/press) that assets/js/content.js read back into the
// public pages. It grew up alongside the registry-driven CMS (server/cms/) and
// nothing ever removed it, so the nav offered two different "edit the site"
// screens that could silently fight over the same element — the homepage hero
// heading carried both this system's `data-cms-banner-headline` hook and the
// real one's `data-cms="index.h1.1"`, and whichever fetch resolved first on a
// given page load won, with no error visible anywhere. See assets/js/content.js
// for the full account.
//
// The redirect (not a 404) is for anyone with this URL bookmarked or cached;
// nothing writes to these five rows any more, and the routes accept nothing.
router.get('/content', (req, res) => res.redirect('/portal/admin/cms'));
router.post('/content/:key', (req, res) => res.redirect('/portal/admin/cms'));

// 6. Volunteer registrations (from the public site — no login for volunteers)
const VOL_STATUSES = ['new', 'contacted', 'active', 'inactive'];
router.get('/volunteers', (req, res, next) => showPeople(req, res, 'volunteers').catch(next));
router.post('/volunteers/:id/status', async (req, res) => {
  if (VOL_STATUSES.includes(req.body.status))
    await Volunteer.update({ status: req.body.status }, { where: { id: req.params.id } });
  if (req.body.from === 'requests') return res.redirect('/portal/admin/requests?saved=1');
  if (req.body.from === 'members') return res.redirect(listBack(req, '/portal/admin/members', 'status'));
  res.redirect('/portal/admin/volunteers' + (req.body.back ? '?status=' + req.body.back : ''));
});
router.get('/volunteers.csv', async (req, res) => {
  const { where, v: { status, type } } = await reportFilter.read('volunteers', req.query);
  const volunteers = await Volunteer.findAll({ where: { ...where('createdAt'), ...(status && { status }), ...(type && { type }) }, order: [['createdAt', 'DESC']] });
  sendCsv(res, 'volunteers.csv', ['Date', 'Name', 'Email', 'Phone', 'City', 'Type', 'Availability', 'Interests', 'Message', 'Status'],
    volunteers.map(v => [v.createdAt.toISOString().slice(0, 10), v.name, v.email, v.phone, v.city, v.type, v.availability, v.interests, v.message, v.status]));
});

// 7. Contact enquiries (from the public site contact form)
const ENQ_STATUSES = ['new', 'replied', 'closed'];
router.get('/enquiries', async (req, res) => {
  const status = ENQ_STATUSES.includes(req.query.status) ? req.query.status : 'all';
  const where = status === 'all' ? {} : { status };
  const enquiries = await Enquiry.findAll({ where, order: [['createdAt', 'DESC']] });
  res.render('admin/enquiries', { title: 'Enquiries', enquiries, status, statuses: ENQ_STATUSES });
});
router.post('/enquiries/:id/status', async (req, res) => {
  if (ENQ_STATUSES.includes(req.body.status))
    await Enquiry.update({ status: req.body.status }, { where: { id: req.params.id } });
  if (req.body.from === 'requests') return res.redirect('/portal/admin/requests?saved=1');
  res.redirect('/portal/admin/enquiries' + (req.body.back ? '?status=' + req.body.back : ''));
});
router.get('/enquiries.csv', async (req, res) => {
  const { where, v: { status } } = await reportFilter.read('enquiries', req.query);
  const enquiries = await Enquiry.findAll({ where: { ...where('createdAt'), ...(status && { status }) }, order: [['createdAt', 'DESC']] });
  sendCsv(res, 'enquiries.csv', ['Date', 'Name', 'Email', 'Subject', 'Message', 'Status'],
    enquiries.map(e => [e.createdAt.toISOString().slice(0, 10), e.name, e.email, e.subject, e.message, e.status]));
});

// 5. Donation form config
router.get('/form', async (req, res) => {
  const form = await FormConfig.findOne({ where: { formKey: 'donation' } });
  res.render('admin/form', { title: 'Donation form fields', fields: form ? form.fields : [], saved: req.query.saved });
});
router.post('/form/add', async (req, res) => {
  const { label, type, required } = req.body;
  const name = (req.body.name || label || '').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  if (!label || !name) return res.redirect('/portal/admin/form');
  const [form] = await FormConfig.findOrCreate({ where: { formKey: 'donation' }, defaults: { fields: [] } });
  form.fields = [...form.fields, {
    name, label, type: type || 'text', required: !!required,
    options: (req.body.options || '').split(',').map(s => s.trim()).filter(Boolean)
  }];
  await form.save();
  res.redirect('/portal/admin/form?saved=1');
});
router.post('/form/remove', async (req, res) => {
  const form = await FormConfig.findOne({ where: { formKey: 'donation' } });
  if (form) { form.fields = form.fields.filter(f => f.name !== req.body.name); await form.save(); }
  res.redirect('/portal/admin/form');
});

/* ==========================================================================
   Account control — activate / deactivate
   ========================================================================== */

/* Deliberately NOT User.status. That column is a membership state (payment.js
   sets it to 'active' when someone pays), so reusing it would make a deactivated
   member look like an unpaid guest — and paying again would silently reactivate
   them. Access lives in its own table. */
router.post('/members/:id/access', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const block = req.body.action === 'block';

  const target = await User.findByPk(id);
  if (!target) return res.status(404).send('No such user');

  // Two guards against locking the organisation out of its own portal.
  if (target.id === req.session.userId) {
    return res.status(400).render('error', { title: 'Not allowed',
      message: 'You cannot deactivate your own account.' });
  }
  if (block && target.role === 'admin') {
    const admins = await User.count({ where: { role: 'admin' } });
    if (admins <= 1) {
      return res.status(400).render('error', { title: 'Not allowed',
        message: 'This is the only administrator account. Promote another admin before deactivating this one.' });
    }
  }

  const [access] = await UserAccess.findOrCreate({ where: { userId: id }, defaults: {} });
  access.blocked = block;
  access.blockedAt = block ? new Date() : null;
  access.blockedBy = block ? req.session.userId : null;
  access.note = String(req.body.note || '').slice(0, 255);
  await access.save();
  res.redirect(req.get('referer') || '/portal/admin/members');
});

/* ==========================================================================
   Volunteer logins
   ========================================================================== */

/* A readable one-time password. Ambiguous characters are left out so it survives
   being read off a screen and typed on a phone — no O/0, l/1/I. */
function tempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(12);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out.slice(0, 4) + '-' + out.slice(4, 8) + '-' + out.slice(8, 12);
}

/* Sets a one-time password. It must be changed at the first sign-in; until then
   the account reaches nothing but that page (see middleware/auth.js). */
async function issuePassword(user) {
  const password = tempPassword();
  user.passwordHash = await bcrypt.hash(password, 10);
  await user.save();
  const [access] = await UserAccess.findOrCreate({ where: { userId: user.id }, defaults: {} });
  access.mustChangePassword = true;
  access.passwordIssuedAt = new Date();
  await access.save();
  return password;
}

/* A member who lost their password. Shown once on the member's page. */
router.post('/members/:id/password', adminOnly, async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || user.role !== 'member') return res.status(404).render('error', { title: 'Not found', message: 'No such member.' });
  req.session.newPassword = { id: user.id, password: await issuePassword(user) };
  res.redirect(`/portal/admin/members/${user.id}#signin`);
});

/* Deleting. The name has to be typed, because this cannot be undone. */
const removed = require('../utils/remove');
router.post('/members/:id(\\d+)/delete', adminOnly, async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || user.role !== 'member') return res.status(404).render('error', { title: 'Not found', message: 'No such member.' });
  const same = v => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (same(req.body.name) !== same(user.name)) return res.redirect(`/portal/admin/members/${user.id}?error=name#delete`);
  if (req.session.viewAs === user.id) delete req.session.viewAs;
  await removed.member(user, req.session.userId);
  res.redirect(`/portal/admin/members?status=${user.status}&saved=deleted`);
});
router.post('/donations/:id(\\d+)/delete', adminOnly, async (req, res) => {
  const why = await removed.donation(+req.params.id, req.session.userId);
  res.redirect('/portal/admin/donations?' + (why ? 'error=' + why : 'saved=deleted'));
});

/* Look at the member's own pages. View only: see the top of routes/member.js. */
router.post('/members/:id/open', adminOnly, async (req, res) => {
  const user = await User.findByPk(req.params.id);
  if (!user || user.role !== 'member') return res.status(404).render('error', { title: 'Not found', message: 'No such member.' });
  req.session.viewAs = user.id;
  res.redirect('/portal/member');
});

/* Create a login for a volunteer, or reissue its password.

   The generated password is returned to the admin ONCE, in this response, and
   never stored — only its bcrypt hash goes to the database. That is why there is
   no "show password" screen anywhere: a stored password that can be displayed is
   a stored password that can be stolen. Reissuing is free, so losing it costs
   nothing.  */
router.post('/volunteers/:id/login', async (req, res) => {
  const vol = await Volunteer.findByPk(req.params.id);
  if (!vol) return res.status(404).send('No such volunteer');

  const password = tempPassword();
  const hash = await bcrypt.hash(password, 10);
  const email = String(vol.email || '').toLowerCase().trim();

  let link = await VolunteerLogin.findOne({ where: { volunteerId: vol.id } });
  let user = link ? await User.findByPk(link.userId) : await User.findOne({ where: { email } });

  /* The form on the website is open to anybody, so it must never reach the
     password of an administrator who happens to have that email. */
  if (user && user.role !== 'member') return res.status(400).render('error', { title: 'Not allowed', message: 'This email belongs to an administrator, so no volunteer login can be made with it.' });
  if (user) {
    user.passwordHash = hash;
    await user.save();
  } else {
    user = await User.create({
      name: vol.name, email, phone: vol.phone || '0',
      role: 'member', status: 'guest', passwordHash: hash
    });
  }
  if (!link) await VolunteerLogin.create({ volunteerId: vol.id, userId: user.id });
  else { link.issuedAt = new Date(); await link.save(); }

  // Force a change at first sign-in; until then the account can reach nothing
  // but the change-password page (see middleware/auth.js).
  const [access] = await UserAccess.findOrCreate({ where: { userId: user.id }, defaults: {} });
  access.mustChangePassword = true;
  access.passwordIssuedAt = new Date();
  await access.save();

  // Shown once on their page, and never written into an address.
  req.session.newPassword = { id: user.id, password };
  res.redirect(`/portal/admin/members/${user.id}#signin`);
});

router.post('/volunteers/:id(\\d+)/delete', adminOnly, async (req, res) => {
  const where = { volunteerId: req.params.id };
  await VolunteerLogin.destroy({ where });                   // the account itself, if there is one, stays
  await Volunteer.destroy({ where: { id: req.params.id } });
  res.redirect(listBack(req, '/portal/admin/members?saved=formgone', 'formgone'));
});

/* ==========================================================================
   Certificate file upload — image or PDF
   ========================================================================== */

/* Stored in its own table rather than MediaAsset, whose `kind` is
   ENUM('image','video'). That table is already live and a bare sequelize.sync()
   cannot extend an enum, so 'document' has nowhere to go. */
router.post('/certificates/:id/file', (req, res, next) => {
  uploadDoc.single('file')(req, res, err => {
    if (err) return res.status(err.status || 400).render('error',
      { title: 'Upload failed', message: uploadErrorMessage(err) });
    next();
  });
}, async (req, res) => {
  const cert = await Certificate.findByPk(req.params.id);
  if (!cert) return res.status(404).send('No such certificate');
  if (!req.file) return res.redirect(`/portal/admin/certificates/${cert.id}?error=nofile`);

  const existing = await CertificateFile.findOne({ where: { certificateId: cert.id } });
  if (existing) {
    // Replace: drop the old row first, then unlink. A dangling file is harmless;
    // a row pointing at a missing file shows a broken preview.
    const old = existing.filename;
    await existing.destroy();
    require('fs').promises.unlink(require('path').join(UPLOAD_DIR, old)).catch(() => {});
  }
  await CertificateFile.create({
    certificateId: cert.id,
    url: '/uploads/' + req.file.filename,
    filename: req.file.filename,
    original: req.file.originalname,
    mimetype: req.file.mimetype,
    bytes: req.file.size,
    uploadedBy: req.session.userId
  });
  res.redirect(`/portal/admin/certificates/${cert.id}?saved=file`);
});

router.post('/certificates/:id/file/delete', async (req, res) => {
  const row = await CertificateFile.findOne({ where: { certificateId: req.params.id } });
  if (row) {
    const name = row.filename;
    await row.destroy();
    require('fs').promises.unlink(require('path').join(UPLOAD_DIR, name)).catch(() => {});
  }
  res.redirect(`/portal/admin/certificates/${req.params.id}`);
});

/* ==========================================================================
   Board of trustees — the admin side of the About page's "Our Board" section.

   Photo upload, name, designation, email, an optional short note and the four
   social handles the client asked for. Order and visibility are per-person, so
   a trustee can be taken off the website without deleting the record.
   ========================================================================== */

const BOARD_ORDER = [['sortOrder', 'ASC'], ['id', 'ASC']];

/* A social field accepts a full URL or a bare handle. Handles are far more
   likely to be what someone types, and "koustav" is not a link — so it is
   expanded against the right host. Anything that is a URL but not http(s) is
   dropped: a javascript: or data: value here would end up in an href on the
   public page. */
const SOCIAL_HOSTS = {
  facebook:  'https://www.facebook.com/',
  linkedin:  'https://www.linkedin.com/in/',
  twitter:   'https://x.com/',
  instagram: 'https://www.instagram.com/'
};
function socialUrl(kind, raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith('//')) {
    // Looks like a URL (or a protocol-relative one) — only http(s) may pass.
    let u;
    try { u = new URL(v.startsWith('//') ? 'https:' + v : v); } catch (e) { return null; }
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : null;
  }
  if (v.includes('/') || v.includes('.')) {
    // A bare domain path like "facebook.com/someone" — assume https.
    try { return new URL('https://' + v).href; } catch (e) { return null; }
  }
  return SOCIAL_HOSTS[kind] + encodeURIComponent(v.replace(/^@/, ''));
}

function boardFields(body) {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const order = parseInt(body.sortOrder, 10);
  return {
    name:        s(body.name, 120),
    designation: s(body.designation, 120),
    // Not validated as strictly as the donor email: this is an admin typing a
    // colleague's address, and a mailto: with a typo is a smaller problem than
    // a form that refuses a valid unusual address.
    email:       s(body.email, 160),
    bio:         s(body.bio, 600),
    facebook:    socialUrl('facebook',  body.facebook),
    linkedin:    socialUrl('linkedin',  body.linkedin),
    twitter:     socialUrl('twitter',   body.twitter),
    instagram:   socialUrl('instagram', body.instagram),
    sortOrder:   Number.isFinite(order) ? Math.max(0, Math.min(999, order)) : 0,
    visible:     body.visible === 'on' || body.visible === 'true' || body.visible === '1'
  };
}

/* Photographs live in the same uploads directory as everything else. Dropping a
   row's old file on replace keeps the directory from growing with every edit;
   the unlink is best-effort because a missing file must never fail the save. */
function dropPhoto(name) {
  if (!name) return;
  require('fs').promises.unlink(require('path').join(UPLOAD_DIR, name)).catch(() => {});
}

router.get('/board', async (req, res) => {
  const members = await BoardMember.findAll({ order: BOARD_ORDER });
  res.render('admin/board', {
    title: 'Board', members,
    saved: req.query.saved, error: req.query.error
  });
});

const boardPhoto = (req, res, next) => {
  uploadImage.single('photo')(req, res, err => {
    if (err) return res.status(err.status || 400).render('error',
      { title: 'Upload failed', message: uploadErrorMessage(err) });
    next();
  });
};

router.post('/board', boardPhoto, async (req, res) => {
  const data = boardFields(req.body);
  if (!data.name) {
    if (req.file) dropPhoto(req.file.filename);
    return res.redirect('/portal/admin/board?error=name');
  }
  if (req.file) {
    data.photoUrl = '/uploads/' + req.file.filename;
    data.photoFile = req.file.filename;
  }
  // A new person goes to the end of the list unless an order was typed.
  if (!req.body.sortOrder) {
    const last = await BoardMember.max('sortOrder');
    data.sortOrder = (Number.isFinite(last) ? last : 0) + 10;
  }
  await BoardMember.create(data);
  res.redirect('/portal/admin/board?saved=1');
});

router.post('/board/:id', boardPhoto, async (req, res) => {
  const m = await BoardMember.findByPk(req.params.id);
  if (!m) {
    if (req.file) dropPhoto(req.file.filename);
    return res.status(404).send('No such board member');
  }
  const data = boardFields(req.body);
  if (!data.name) {
    if (req.file) dropPhoto(req.file.filename);
    return res.redirect('/portal/admin/board?error=name');
  }
  if (req.file) {
    dropPhoto(m.photoFile);
    data.photoUrl = '/uploads/' + req.file.filename;
    data.photoFile = req.file.filename;
  } else if (req.body.removePhoto === 'on') {
    dropPhoto(m.photoFile);
    data.photoUrl = null;
    data.photoFile = null;
  }
  await m.update(data);
  res.redirect('/portal/admin/board?saved=1');
});

router.post('/board/:id/delete', async (req, res) => {
  const m = await BoardMember.findByPk(req.params.id);
  if (m) {
    const file = m.photoFile;
    await m.destroy();
    dropPhoto(file);
  }
  res.redirect('/portal/admin/board?saved=1');
});

/* ==========================================================================
   Press & media coverage.

   Same shape as the board above, for the same reason: an admin-managed list
   with any number of rows, each carrying its own optional photograph.
   ========================================================================== */
const PRESS_ORDER = [['sortOrder', 'ASC'], ['id', 'ASC']];

function pressFields(body) {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const order = parseInt(body.sortOrder, 10);
  const date = String(body.date || '').trim();
  return {
    title:   s(body.title, 200),
    source:  s(body.source, 120),
    url:     pressUrl(body.url),
    date:    date || null,
    excerpt: s(body.excerpt, 600),
    sortOrder: Number.isFinite(order) ? Math.max(0, Math.min(999, order)) : 0,
    visible: body.visible === 'on' || body.visible === 'true' || body.visible === '1'
  };
}

// A press link can be any external URL, not just a handful of known social
// hosts — socialUrl() only ever returns http(s) or null for a bare handle, so
// this runs the same http(s)-only check directly rather than stretching that
// helper to cover an arbitrary link.
function pressUrl(raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (!v) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : null;
  } catch (e) { return null; }
}

router.get('/press', async (req, res) => {
  const items = await PressItem.findAll({ order: PRESS_ORDER });
  res.render('admin/press', {
    title: 'Press', items,
    saved: req.query.saved, error: req.query.error
  });
});

const pressPhoto = (req, res, next) => {
  uploadImage.single('photo')(req, res, err => {
    if (err) return res.status(err.status || 400).render('error',
      { title: 'Upload failed', message: uploadErrorMessage(err) });
    next();
  });
};

router.post('/press', pressPhoto, async (req, res) => {
  const data = pressFields(req.body);
  if (!data.title) {
    if (req.file) dropPhoto(req.file.filename);
    return res.redirect('/portal/admin/press?error=title');
  }
  if (req.file) {
    data.photoUrl = '/uploads/' + req.file.filename;
    data.photoFile = req.file.filename;
  }
  if (!req.body.sortOrder) {
    const last = await PressItem.max('sortOrder');
    data.sortOrder = (Number.isFinite(last) ? last : 0) + 10;
  }
  await PressItem.create(data);
  res.redirect('/portal/admin/press?saved=1');
});

router.post('/press/:id', pressPhoto, async (req, res) => {
  const m = await PressItem.findByPk(req.params.id);
  if (!m) {
    if (req.file) dropPhoto(req.file.filename);
    return res.status(404).send('No such press item');
  }
  const data = pressFields(req.body);
  if (!data.title) {
    if (req.file) dropPhoto(req.file.filename);
    return res.redirect('/portal/admin/press?error=title');
  }
  if (req.file) {
    dropPhoto(m.photoFile);
    data.photoUrl = '/uploads/' + req.file.filename;
    data.photoFile = req.file.filename;
  } else if (req.body.removePhoto === 'on') {
    dropPhoto(m.photoFile);
    data.photoUrl = null;
    data.photoFile = null;
  }
  await m.update(data);
  res.redirect('/portal/admin/press?saved=1');
});

router.post('/press/:id/delete', async (req, res) => {
  const m = await PressItem.findByPk(req.params.id);
  if (m) {
    const file = m.photoFile;
    await m.destroy();
    dropPhoto(file);
  }
  res.redirect('/portal/admin/press?saved=1');
});

/* ==========================================================================
   Gallery — photographs from events the team has run.

   Same shape as the press list above, minus the fields a clipping needs and a
   photograph does not. A gallery row is a picture and a title, so that is all
   it asks for; anything more is a form nobody finishes.

   The photograph is the point here, not optional decoration — an item with no
   picture would render as an empty tile — so it is required when adding.
   ========================================================================== */
const GALLERY_ORDER = [['sortOrder', 'ASC'], ['id', 'ASC']];

function galleryFields(body) {
  const order = parseInt(body.sortOrder, 10);
  return {
    title: String(body.title == null ? '' : body.title).trim().slice(0, 200),
    sortOrder: Number.isFinite(order) ? Math.max(0, Math.min(999, order)) : 0,
    visible: body.visible === 'on' || body.visible === 'true' || body.visible === '1'
  };
}

router.get('/gallery', async (req, res) => {
  const items = await GalleryItem.findAll({ order: GALLERY_ORDER });
  res.render('admin/gallery', {
    title: 'Gallery', items,
    saved: req.query.saved, error: req.query.error
  });
});

const galleryPhoto = (req, res, next) => {
  uploadImage.single('photo')(req, res, err => {
    if (err) return res.status(err.status || 400).render('error',
      { title: 'Upload failed', message: uploadErrorMessage(err) });
    next();
  });
};

router.post('/gallery', galleryPhoto, async (req, res) => {
  const data = galleryFields(req.body);
  if (!data.title) {
    if (req.file) dropPhoto(req.file.filename);
    return res.redirect('/portal/admin/gallery?error=title');
  }
  if (!req.file) return res.redirect('/portal/admin/gallery?error=photo');
  data.photoUrl = '/uploads/' + req.file.filename;
  data.photoFile = req.file.filename;
  if (!req.body.sortOrder) {
    const last = await GalleryItem.max('sortOrder');
    data.sortOrder = (Number.isFinite(last) ? last : 0) + 10;
  }
  await GalleryItem.create(data);
  res.redirect('/portal/admin/gallery?saved=1');
});

router.post('/gallery/:id', galleryPhoto, async (req, res) => {
  const m = await GalleryItem.findByPk(req.params.id);
  if (!m) {
    if (req.file) dropPhoto(req.file.filename);
    return res.status(404).send('No such gallery item');
  }
  const data = galleryFields(req.body);
  if (!data.title) {
    if (req.file) dropPhoto(req.file.filename);
    return res.redirect('/portal/admin/gallery?error=title');
  }
  /* Replacing the picture is allowed; removing it is not. A gallery row with
     no photograph has nothing to show, so the way to take one off the page is
     "Show on the website", and the way to be rid of it is Delete. */
  if (req.file) {
    dropPhoto(m.photoFile);
    data.photoUrl = '/uploads/' + req.file.filename;
    data.photoFile = req.file.filename;
  }
  await m.update(data);
  res.redirect('/portal/admin/gallery?saved=1');
});

router.post('/gallery/:id/delete', async (req, res) => {
  const m = await GalleryItem.findByPk(req.params.id);
  if (m) {
    const file = m.photoFile;
    await m.destroy();
    dropPhoto(file);
  }
  res.redirect('/portal/admin/gallery?saved=1');
});

/* ==========================================================================
   Certificate designs, the Generate page, and the issued-certificate register.
   ========================================================================== */

/* Which design a certificate type prints in. Stored per type in
   CertificateStyle — see models/index.js on why it cannot be a column. */
async function styleMap(ids) {
  if (!ids.length) return {};
  const rows = await CertificateStyle.findAll({ where: { certificateId: ids } });
  return rows.reduce((m, r) => { m[r.certificateId] = r.template; return m; }, {});
}

router.post('/certificates/:id/style', async (req, res) => {
  const cert = await Certificate.findByPk(req.params.id);
  if (!cert) return res.status(404).send('No such certificate');
  const template = CERT_TEMPLATE_KEYS.includes(req.body.template) ? req.body.template : 'navy';
  const [row] = await CertificateStyle.findOrCreate({
    where: { certificateId: cert.id }, defaults: { certificateId: cert.id, template }
  });
  if (row.template !== template) await row.update({ template });
  res.redirect(`/portal/admin/certificates/${cert.id}?saved=style`);
});

/* ==========================================================================
   Visitor certificates — for somebody with no account.
   ========================================================================== */

router.get('/visitor-certificates', async (req, res) => {
  const all = await VisitorCertificate.findAll({ order: [['createdAt', 'DESC'], ['id', 'DESC']] });
  const revoked = Object.fromEntries((await Revocation.findAll()).map(r => [r.code, r]));
  const show = ['valid', 'withdrawn'].includes(req.query.status) ? req.query.status : '', gone = all.filter(v => revoked[v.serial]).length;
  const list = await listPage(req, all.filter(v => !show || (show === 'withdrawn') === !!revoked[v.serial]), v => [v.serial, v.name, v.fatherName, v.programme, v.mobile, v.email]);
  res.render('admin/visitor-certificates', {
    title: 'Visitor certificates', list, show, gone, all: all.length, revoked,
    templates: VISITOR_TEMPLATES, programmes: config.donationCategories,
    saved: req.query.saved, error: req.query.error
  });
});

router.post('/visitor-certificates', async (req, res) => {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n) || null;
  const name = s(req.body.name, 120);
  if (!name) return res.redirect('/portal/admin/visitor-certificates?error=name');

  const vc = await VisitorCertificate.create({
    serial: serial('TKF-VC'),
    name,
    fatherName: s(req.body.fatherName, 120),
    mobile:     s(req.body.mobile, 30),
    email:      s(req.body.email, 160),
    programme:  s(req.body.programme, 120),
    template:   VISITOR_TEMPLATE_KEYS.includes(req.body.template) ? req.body.template : 'navy',
    issuedOn:   new Date().toISOString().slice(0, 10),
    issuedBy:   req.session.userId
  });
  res.redirect(`/portal/admin/visitor-certificates?saved=${encodeURIComponent(vc.serial)}`);
});

router.get('/visitor-certificates/:id.pdf', async (req, res) => {
  const vc = await VisitorCertificate.findByPk(req.params.id);
  if (!vc) return res.status(404).send('Not found');
  await visitorCertificatePdf(res, vc);
});

router.post('/visitor-certificates/:id/revoke', async (req, res) => {
  const vc = await VisitorCertificate.findByPk(req.params.id);
  if (vc) await revoke(vc.serial, 'certificate', req);
  res.redirect(docBack(req, '/portal/admin/visitor-certificates', 'revoked'));
});

router.post('/visitor-certificates/:id/restore', async (req, res) => {
  const vc = await VisitorCertificate.findByPk(req.params.id);
  if (vc) await Revocation.destroy({ where: { code: vc.serial } });
  res.redirect(docBack(req, '/portal/admin/visitor-certificates', 'restored'));
});

/* ==========================================================================
   A donation taken offline.

   Stored as an ordinary Donation so it appears in every list and total, with an
   OfflineDonation row recording how it arrived and who entered it. Same
   reasoning as a membership fee taken in cash.
   ========================================================================== */
router.post('/donations/offline', async (req, res) => {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n) || null;
  const mode = String(req.body.mode || '').toLowerCase();
  if (!membership.isOfflineMode(mode)) return res.redirect('/portal/admin/donations?error=mode');

  const rupees = parseFloat(req.body.amount);
  if (!Number.isFinite(rupees) || rupees < 1) return res.redirect('/portal/admin/donations?error=amount');
  const name = s(req.body.name, 120);
  if (!name) return res.redirect('/portal/admin/donations?error=name');

  const category = config.donationCategories.includes(req.body.category)
    ? req.body.category : 'Where it is needed most';

  const when = req.body.paidAt ? new Date(req.body.paidAt) : null;
  const paidAt = when && !isNaN(when) && when <= new Date(Date.now() + 86400000) ? when : new Date();

  /* An offline donation is `guest` kind even when the donor is a member: `kind`
     records HOW it arrived (through the member portal, or not), and this one did
     not come through the portal at all. If they are a member we still link the
     userId, so it shows on their record. */
  const linkedMember = req.body.userId ? await User.findByPk(req.body.userId) : null;

  const donation = await Donation.create({
    kind: 'guest',
    guest: {
      name,
      email: s(req.body.email, 160),
      phone: s(req.body.phone, 30),
      city:  s(req.body.city, 80),
      address: s(req.body.address, 300),
      pan:   s(req.body.pan, 20)
    },
    userId: linkedMember ? linkedMember.id : null,
    category,
    amount: Math.round(rupees * 100),
    status: 'paid',
    // Prefixed so it is obvious in the list that no gateway was involved.
    txnId: 'OFFLINE' + Date.now() + crypto.randomBytes(3).toString('hex').toUpperCase(),
    receiptNo: serial('TKF-R'),
    paidAt
  });
  await OfflineDonation.create({
    donationId: donation.id, mode,
    reference: s(req.body.reference, 120),
    note: s(req.body.note, 240),
    recordedBy: req.session.userId
  });
  after.later(after.donationPaid(donation));
  res.redirect(`/portal/admin/donations?saved=${encodeURIComponent(donation.receiptNo)}`);
});

/* ==========================================================================
   All Receipts — one hub, four lists.
   ========================================================================== */

const RECEIPT_TABS = [
  { key: 'membership', label: 'Membership receipts' },
  { key: 'member',     label: 'Member donation receipts' },
  { key: 'visitor',    label: 'Visitor donation receipts' },
  { key: 'offline',    label: 'Cash & offline receipts' }
];

router.get('/receipts', async (req, res) => {
  const filter = await reportFilter.read('allreceipts', req.query), when = filter.where('paidAt');
  const hand = (await OfflineDonation.findAll({ attributes: ['donationId'] })).map(o => o.donationId);
  const [memberships, memberDon, visitorDon, offline, mTotal, dTotal] = await Promise.all([
    MembershipPayment.count({ where: when }),
    Donation.count({ where: { ...when, kind: 'member', status: 'paid' } }),
    Donation.count({ where: { ...when, kind: 'guest', status: 'paid' } }),
    Donation.count({ where: { ...when, id: hand.length ? hand : [-1], status: 'paid' } }),
    MembershipPayment.sum('amount', { where: when }),
    Donation.sum('amount', { where: { ...when, status: 'paid' } })
  ]);
  res.render('admin/receipts', {
    title: 'All receipts', tabs: RECEIPT_TABS, filter,
    counts: { membership: memberships, member: memberDon, visitor: visitorDon, offline },
    totals: { membership: mTotal || 0, donations: dTotal || 0 }
  });
});

router.get('/receipts/:kind', async (req, res) => {
  const kind = RECEIPT_TABS.some(t => t.key === req.params.kind) ? req.params.kind : 'membership';

  if (kind === 'membership') return showFees(req, res);
  const filter = await reportFilter.read('receipts', req.query), { category, mode } = filter.v;

  /* The three donation lists. `offline` cuts across the other two — it is the
     ones an admin keyed in rather than a kind of donor — so it is selected by
     the presence of an OfflineDonation row, not by Donation.kind. */
  let where = { status: 'paid', ...(category && { category }) };
  let offlineIds = null;
  if (kind === 'member') where.kind = 'member';
  if (kind === 'visitor') where.kind = 'guest';
  if (kind === 'offline') {
    const rows = await OfflineDonation.findAll({ attributes: ['donationId'] });
    offlineIds = rows.map(r => r.donationId);
    where.id = offlineIds.length ? offlineIds : [-1];
  }
  let donations = await Donation.findAll({
    where, include: [{ model: User, as: 'user', attributes: ['id', 'name', 'email', 'memberId'] }],
    order: [['paidAt', 'DESC']]
  });
  const offlineBy = (await OfflineDonation.findAll({
    where: donations.length ? { donationId: donations.map(d => d.id) } : { donationId: -1 }
  })).reduce((m, r) => { m[r.donationId] = r; return m; }, {});

  donations = donations.filter(d => filter.inside(d.paidAt || d.createdAt) && reportFilter.paidBy(mode, (offlineBy[d.id] || { mode: 'online' }).mode));

  res.render('admin/donation-receipts', {
    title: RECEIPT_TABS.find(t => t.key === kind).label,
    kind, tabs: RECEIPT_TABS, filter, donations, offlineBy, modeLabel: MODE_LABEL,
    total: donations.reduce((n, d) => n + d.amount, 0)
  });
});

/* ==========================================================================
   All Users Data, and the Blocked Users list.
   ========================================================================== */

router.get('/users', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const where = {};
  if (q) {
    where[Op.or] = [
      { name: { [Op.like]: `%${q}%` } },
      { email: { [Op.like]: `%${q}%` } },
      { phone: { [Op.like]: `%${q}%` } },
      { memberId: { [Op.like]: `%${q}%` } }
    ];
  }
  const users = await User.findAll({ where, order: [['createdAt', 'DESC']], limit: 500 });
  const ids = users.map(u => u.id);
  const [access, managers, payments] = await Promise.all([
    ids.length ? UserAccess.findAll({ where: { userId: ids } }) : [],
    ids.length ? ManagerAccess.findAll({ where: { userId: ids } }) : [],
    ids.length ? MembershipPayment.findAll({ where: { userId: ids }, attributes: ['userId'] }) : []
  ]);
  const accessBy = access.reduce((m, a) => { m[a.userId] = a; return m; }, {});
  const managerBy = managers.reduce((m, a) => { m[a.userId] = a; return m; }, {});
  const paidIds = new Set(payments.map(p => p.userId));
  res.render('admin/users', {
    title: 'All users', users, accessBy, managerBy, paidIds, q,
    total: await User.count()
  });
});

router.get('/blocked', async (req, res) => {
  const blocks = await UserAccess.findAll({ where: { blocked: true }, order: [['blockedAt', 'DESC']] });
  const users = blocks.length
    ? await User.findAll({ where: { id: blocks.map(b => b.userId) } })
    : [];
  const byId = users.reduce((m, u) => { m[u.id] = u; return m; }, {});
  res.render('admin/blocked', { title: 'Deactivated accounts', blocks, byId });
});

/* ==========================================================================
   Notices.

   Posting shows a notice on dashboards. Sending the same words by email is for
   administrators only and lives in routes/mail.js (/mail/bulk/...).
   ========================================================================== */

router.get('/notices', async (req, res) => {
  const notices = await Notice.findAll({ order: [['pinned', 'DESC'], ['createdAt', 'DESC']] });
  const [members, guests] = await Promise.all([
    User.count({ where: { role: 'member', status: 'active' } }),
    User.count({ where: { role: 'member', status: 'guest' } })
  ]);
  const mayMail = res.locals.isAdmin, mailNotice = mayMail ? req.session.mailNotice : null;
  if (mailNotice) delete req.session.mailNotice;
  res.render('admin/notices', {
    title: 'Notices', notices, mailNotice, bulk: mayMail ? { groups: bulkMail.GROUPS, ...await bulkMail.counts(), runs: await bulkMail.recent(), ready: mailer.ready(), from: settings.get('mail').fromEmail } : null, audienceCounts: { members, guests, all: members + guests },
    saved: req.query.saved, error: req.query.error
  });
});

router.post('/notices', async (req, res) => {
  // An email is checked and sent from the page's own popup, never from here.
  if (req.body.to && req.body.to !== 'portal') return res.redirect('/portal/admin/notices?error=popup');
  if (!await postNotice(req.body, req.session.userId)) return res.redirect('/portal/admin/notices?error=empty');
  res.redirect('/portal/admin/notices?saved=1');
});

router.post('/notices/:id/toggle', async (req, res) => {
  const n = await Notice.findByPk(req.params.id);
  if (n) await n.update({ active: !n.active });
  res.redirect('/portal/admin/notices?saved=1');
});

router.post('/notices/:id/delete', adminOnly, async (req, res) => {
  const n = await Notice.findByPk(req.params.id);
  if (n) await n.destroy();
  res.redirect('/portal/admin/notices?saved=1');
});

/* ==========================================================================
   Manager section.

   Admin-only throughout, including the GET: the list of who can see what is
   itself sensitive, and a manager who can read it is halfway to editing it.
   `adminOnly` is redundant with the allow table (which does not mention these
   paths at all) and that is the point — two independent checks on the one thing
   where a mistake is a privilege escalation.
   ========================================================================== */

router.get('/managers', adminOnly, async (req, res) => {
  const grants = await ManagerAccess.findAll({ order: [['createdAt', 'DESC']] });
  const users = grants.length
    ? await User.findAll({ where: { id: grants.map(g => g.userId) } })
    : [];
  const byId = users.reduce((m, u) => { m[u.id] = u; return m; }, {});
  // Candidates: ordinary member accounts that are not already managers.
  const taken = new Set(grants.map(g => g.userId));
  const candidates = (await User.findAll({
    where: { role: 'member' }, order: [['name', 'ASC']], limit: 500
  })).filter(u => !taken.has(u.id));
  res.render('admin/managers', {
    title: 'Managers', grants, byId, candidates,
    sections: STAFF_SECTIONS, saved: req.query.saved, error: req.query.error
  });
});

router.post('/managers', adminOnly, async (req, res) => {
  const user = await User.findByPk(req.body.userId);
  if (!user) return res.redirect('/portal/admin/managers?error=nouser');
  if (user.role === 'admin') return res.redirect('/portal/admin/managers?error=isadmin');
  const sections = cleanSections([].concat(req.body.sections || []));
  const [grant] = await ManagerAccess.findOrCreate({
    where: { userId: user.id },
    defaults: { userId: user.id, sections, grantedBy: req.session.userId }
  });
  await grant.update({
    sections,
    note: String(req.body.note || '').trim().slice(0, 240) || null,
    active: true,
    grantedBy: req.session.userId
  });
  res.redirect('/portal/admin/managers?saved=1');
});

router.post('/managers/:id/update', adminOnly, async (req, res) => {
  const grant = await ManagerAccess.findByPk(req.params.id);
  if (!grant) return res.redirect('/portal/admin/managers?error=nouser');
  await grant.update({
    sections: cleanSections([].concat(req.body.sections || [])),
    note: String(req.body.note || '').trim().slice(0, 240) || null,
    active: req.body.active === 'on'
  });
  res.redirect('/portal/admin/managers?saved=1');
});

router.post('/managers/:id/delete', adminOnly, async (req, res) => {
  const grant = await ManagerAccess.findByPk(req.params.id);
  if (grant) await grant.destroy();
  res.redirect('/portal/admin/managers?saved=1');
});

/* ==========================================================================
   Report downloads — every export in one place.
   ========================================================================== */

const REPORTS = [
  { key: 'donations', yearly: true,           label: 'All donations',        href: '/portal/admin/donations.csv',
    note: 'Every paid donation, member and visitor, with receipt number and transaction.' },
  { key: 'membership-receipts', label: 'Membership fees',      href: '/portal/admin/membership-receipts.csv',
    note: 'Every membership fee received, online and written down by the office.' },
  { key: 'members',             label: 'Members',              href: '/portal/admin/members.csv',
    note: 'ID, plan, valid until and whether the fee is paid.' },
  { key: 'certificates',        label: 'Issued certificates',  href: '/portal/admin/certificates.csv',
    note: 'Every certificate with its number and whether it is still valid.' },
  { key: 'volunteers',          label: 'Volunteer applications', href: '/portal/admin/volunteers.csv',
    note: 'Everybody who filled in the volunteer form.' },
  { key: 'leads',               label: 'Donation leads',       href: '/portal/admin/leads.csv',
    note: 'Every lead with its status, calls made and next call date.' },
  { key: 'enquiries',           label: 'Contact enquiries',    href: '/portal/admin/enquiries.csv',
    note: 'Messages from the contact form.' }
];

router.get('/reports', async (req, res) => {
  const numbers = await require('../utils/report-boxes').boxes(), years = await tax.years();
  const year = years.find(y => y.key === req.query.fy) || null;
  /* Each box starts with the year chosen at the top. */
  const keys = REPORTS.map(r => r.key), read = k => reportFilter.read(k, { period: year ? year.key : '' });
  const filters = Object.fromEntries(await Promise.all(keys.map(async k => [k, await read(k)])));
  res.render('admin/reports', { title: 'Reports and documents', years, year, filters, reports: Object.fromEntries(REPORTS.map(r => [r.key, { ...r, ...numbers[r.key] }])) });
});

/* ---- for the accountant: ?fy=2026-27, or everything ------------------------ */
const asYear = q => { const y = tax.yearOf(q.fy); return y ? { from: `${y.y}-04-01`, to: `${y.y + 1}-03-31` } : { period: 'all' }; };
const asFile = (res, name, text) => res.req.query.count ? res.json({ n: text.trim().split('\n').length - 1 }) : res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` }).send(text);
const inr = p => (p / 100).toFixed(2);

router.get('/donors.csv', async (req, res) => {
  const { rows } = await donationsFor(tax.yearOf(req.query.fy) ? { ...req.query, period: tax.yearOf(req.query.fy).key } : req.query, 'all'), all = new Map();
  for (const r of rows) {                                   // newest first
    const k = (r.email || r.name).toLowerCase() + '|' + r.name.toLowerCase(), d = all.get(k) || { ...r, n: 0, sum: 0 };
    d.n++; d.sum += r.amount; d.first = r.at; all.set(k, d);
  }
  asFile(res, 'donors.csv', tax.csv(['Donor', 'Email', 'Member or visitor', 'Donations', 'Total (INR)', 'First donation', 'Latest donation'],
    [...all.values()].sort((a, b) => b.sum - a.sum).map(d => [d.name || 'Name not given', d.email, d.kind === 'member' ? 'Member' : 'Visitor', d.n, inr(d.sum), isoDay(d.first), isoDay(d.at)])));
});
router.get('/year-summary.csv', async (req, res) => {
  const q = asYear(req.query), { rows, total } = await donationReport(q), modes = Object.keys(MODE_LABEL);
  const month = d => isoDay(d).slice(0, 7), add = (o, k, n) => { o[k] = (o[k] || 0) + n; };
  const fees = (await MembershipPayment.findAll()).map(p => ({ at: p.paidAt || p.createdAt, amount: p.amount })).filter(p => !q.from || (isoDay(p.at) >= q.from && isoDay(p.at) <= q.to));
  const at = {}, fee = {}, cause = {}, by = {};
  rows.forEach(r => { const m = at[month(r.at)] = at[month(r.at)] || {}; add(m, r.mode, r.amount); add(m, 'all', r.amount); add(by, r.mode, r.amount); add(cause, r.category, r.amount); });
  fees.forEach(f => add(fee, month(f.at), f.amount));
  const sum = fees.reduce((n, f) => n + f.amount, 0), line = (name, d, f) => [name, ...modes.map(k => inr(d[k] || 0)), inr(d.all || 0), inr(f), inr((d.all || 0) + f)];
  const months = [...new Set([...Object.keys(at), ...Object.keys(fee)])].sort();
  asFile(res, 'year-summary.csv', tax.csv(['Month', ...modes.map(k => 'Donations: ' + MODE_LABEL[k]), 'All donations', 'Membership fees', 'Total received'],
    [...months.map(k => line(k, at[k] || {}, fee[k] || 0)), line('Total', { ...by, all: total }, sum), [], ['Programme', 'Donations (INR)'],
      ...Object.entries(cause).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, inr(n)])]));
});

const csvCell = v => {
  let s = String(v == null ? '' : v);
  // Names come from public forms: Excel must not run one as a formula.
  if (/^[=@+\-\t\r]/.test(s) && !/^[+\-]?[\d\s().-]+$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
function sendCsv(res, filename, header, rows) {
  if (res.req.query.count) return res.json({ n: rows.length });      // "how many lines will this file have?"
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send([header.join(','), ...rows.map(r => r.map(csvCell).join(','))].join('\n'));
}

router.get('/leads.csv', async (req, res) => {
  const { where, v: { source, status } } = await reportFilter.read('leads', req.query);
  const rows = await Lead.findAll({ where: { ...where('createdAt'), ...(source && { source }), ...(status && { status }) }, order: [['createdAt', 'DESC']] });
  sendCsv(res, 'leads.csv', ['Added', 'Name', 'Phone', 'Email', 'City', 'From', 'Campaign', 'Status', 'Calls', 'Next call', 'Promised(INR)'],
    rows.map(l => [l.createdAt.toISOString().slice(0, 10), l.name, l.phone, l.email, l.city, leads.SOURCES[l.source], l.campaign,
      leads.STATUSES[l.status], l.calls, l.nextCallOn, l.promised ? l.promised / 100 : '']));
});

router.get('/members.csv', async (req, res) => {
  const { where, v: { status, plan } } = await reportFilter.read('members', req.query);
  const members = await User.findAll({ where: { role: 'member', ...where('createdAt'), ...(status && { status }), ...(plan && { membershipPlan: plan }) }, order: [['createdAt', 'DESC']] });
  const paid = new Set((await MembershipPayment.findAll({ attributes: ['userId'] })).map(p => p.userId));
  const home = new Map((await MemberDetail.findAll()).map(h => [h.userId, h]));
  sendCsv(res, 'members.csv',
    ['MemberId', 'Name', 'Email', 'Phone', 'City', 'Status', 'Plan', 'PaidOn', 'ValidTill', 'FeeReceived', 'Registered', 'Address', 'District', 'State'],
    members.map(u => [
      u.memberId || '', u.name, u.email, u.phone, u.city || '',
      u.status, u.membershipPlan || '',
      u.membershipPaidAt ? u.membershipPaidAt.toISOString().slice(0, 10) : '',
      u.membershipValidTill ? u.membershipValidTill.toISOString().slice(0, 10) : '',
      paid.has(u.id) ? 'yes' : 'no',
      u.createdAt.toISOString().slice(0, 10),
      u.address || '', (home.get(u.id) || {}).district || '', (home.get(u.id) || {}).state || ''
    ]));
});

router.get('/certificates.csv', async (req, res) => {
  const { rows, revoked } = await issuedCertificates(req.query);
  sendCsv(res, 'certificates.csv', ['Serial', 'Type', 'Title', 'Holder', 'MemberId', 'Email', 'Issued', 'Status'],
    rows.map(r => [r.serial, r.kind, r.title, r.holder, r.code || '', r.email || '', isoDay(new Date(r.issuedAt)), revoked[r.serial] ? 'withdrawn' : 'valid']));
});

module.exports = router;

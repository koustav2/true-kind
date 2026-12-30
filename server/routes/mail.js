/* Emails: the design, the account they are sent from, and what was sent.
   Admin only. Mounted inside routes/admin.js. */
'use strict';

const router = require('express').Router();
const multer = require('multer');
const form10ac = require('../utils/form10ac');
const mailer = require('../utils/mailer');
const settings = require('../utils/settings');
const brand = require('../utils/brand');
const config = require('../config');
const { adminOnly } = require('../middleware/auth');
const { one } = require('../utils/leads');
const { DONOR_TEMPLATES } = require('../utils/pdf');
const bulk = require('../utils/bulk-mail');
const { postNotice } = require('../utils/notices');
const { MailLog } = require('../models');

const A = '/portal/admin/mail', EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/;
const run = fn => (req, res, next) => fn(req, res, next).catch(next);
const say = (req, ok, text) => { req.session.mailNotice = { ok, text }; };
const heard = req => { const n = req.session.mailNotice; delete req.session.mailNotice; return n || null; };
router.use('/mail', adminOnly);

router.get('/mail', (req, res) => res.redirect(A + '/design/donation'));

router.get('/mail/design/:kind', run(async (req, res) => {
  const kind = req.params.kind;
  if (!Object.prototype.hasOwnProperty.call(mailer.KINDS, kind)) return res.redirect(A);
  const t = mailer.template(kind);
  res.render('admin/mail-design', { title: 'Mail design', kinds: mailer.KINDS, kind, k: mailer.KINDS[kind], t, designs: DONOR_TEMPLATES, photo: !!brand.own('donorphoto'), has10ac: !!form10ac.own(), version: Date.now(), colours: mailer.COLOURS, ready: mailer.ready(),
    preview: mailer.render(kind, t, mailer.SAMPLE[kind](), { logo: '/assets/img/logo.png', see: true }), me: res.locals.user.email, notice: heard(req) });
}));
router.post('/mail/design/:kind', run(async (req, res) => {
  const kind = req.params.kind;
  if (!Object.prototype.hasOwnProperty.call(mailer.KINDS, kind)) return res.redirect(A);
  const t = mailer.cleanTemplate(kind, req.body);
  if (req.body.do === 'preview') return res.json(mailer.render(kind, t, mailer.SAMPLE[kind](), { logo: '/assets/img/logo.png', see: true }));
  const all = { ...settings.get('maildesign') };
  if (req.body.do === 'reset') { delete all[kind]; say(req, true, 'The starting design is back.'); }
  else { all[kind] = t; say(req, true, t.on ? 'Saved. Emails from now on use this design.' : 'Saved. This email is switched off and will not be sent.'); }
  await settings.set('maildesign', all);
  if (req.body.do === 'test') {
    const to = one(req.body.to, 160);
    if (!EMAIL.test(to)) say(req, false, 'Saved, but the test was not sent. Enter a correct email address.');
    else if (!mailer.ready()) say(req, false, 'Saved, but the test was not sent. Set up the mail account first.');
    else { const bad = await mailer.sendTest(kind, to); say(req, !bad, bad ? 'Saved, but the test was not sent. ' + bad : `Saved. A test was sent to ${to}.`); }
  }
  res.redirect(`${A}/design/${kind}`);
}));
/* The office's own photograph on the first donor certificate. */
router.get('/mail/photo.jpg', (req, res) => {
  const p = brand.own('donorphoto');
  return p ? res.set('Cache-Control', 'no-store').sendFile(p) : res.status(404).send('Not found');
});
router.post('/mail/photo', run(async (req, res) => {
  if (req.body.do === 'reset') { await brand.reset('donorphoto'); say(req, true, 'The drawing is back on the donor certificate.'); }
  else { const ok = await brand.savePhoto('donorphoto', req.body.data); say(req, ok, ok ? 'Saved. The photo is on the “Helping hand” donor certificate now.' : 'That picture could not be used, so nothing changed. Choose a JPG, PNG or WebP photo.'); }
  res.redirect(A + '/design/donation#photo');
}));
router.get('/mail/sample/:kind/:file.pdf', run(async (req, res) => {
  if (!await mailer.sampleFile(res, req.params.kind, req.params.file, String(req.query.design || ''))) res.status(404).send('Not found');
}));

router.get('/mail/setup', (req, res) => {
  const { pass, ...s } = settings.get('mail');
  res.render('admin/mail-setup', { title: 'Mail setup', s, hasPass: !!pass, ready: mailer.ready(), org: config.org, me: res.locals.user.email, notice: heard(req) });
});
router.post('/mail/setup', run(async (req, res) => {
  const b = req.body, now = settings.get('mail'), back = () => res.redirect(A + '/setup');
  const no = text => { say(req, false, text + ' Nothing was saved.'); return back(); };
  if (b.do === 'test') {
    const to = one(b.to, 160);
    if (!EMAIL.test(to)) { say(req, false, 'Enter a correct email address for the test.'); return back(); }
    if (!mailer.ready()) { say(req, false, 'Save the mail account first.'); return back(); }
    const bad = await mailer.sendTest('donation', to);
    say(req, !bad, bad ? 'The test was not sent. ' + bad : `A test was sent to ${to}. If it does not arrive, look in the spam folder.`);
    return back();
  }
  const fromEmail = one(b.fromEmail, 160).toLowerCase(), at = v => String(v || '').split('@')[1];
  if (!EMAIL.test(fromEmail)) return no('The email address is not written correctly.');
  let host = one(b.host, 120).toLowerCase(), port = Number(b.port) || 465;
  // Another address at another provider: the old server does not fit any more.
  if (host && host === now.host && at(fromEmail) !== at(now.fromEmail)) host = '';
  if (!host) {
    const found = await mailer.findServer(fromEmail);
    if (!found) return no('We could not find the mail server of this address by ourselves. Open “More settings”, choose who runs your email, and save again.');
    ({ host, port } = found);
  }
  const s = { host, port, user: one(b.user, 160) || fromEmail, pass: String(b.pass || '').trim().slice(0, 200),
    fromName: one(b.fromName, 80) || config.org.name, fromEmail, replyTo: one(b.replyTo, 160).toLowerCase() };
  if (!/^[a-z0-9.-]+$/.test(s.host)) return no('The mail server name is not written correctly.');
  if (!(s.port > 0 && s.port < 65536)) return no('The port is a number, usually 465 or 587.');
  if (s.replyTo && !EMAIL.test(s.replyTo)) return no('“Replies go to” is not a correct email address.');
  // A saved password is only reused for the same account on the same server.
  if (!s.pass) { if (now.pass && now.host === s.host && now.user === s.user) s.pass = now.pass; else return no('Enter the password.'); }
  if (/(^|\.)gmail\.com$/.test(s.host)) s.pass = s.pass.replace(/\s/g, '');     // Google shows app passwords in groups of four
  await settings.set('mail', s);
  const bad = await mailer.check(s);
  say(req, !bad, bad ? 'Saved, but signing in to this mail account did not work. ' + bad : 'Saved, and signing in worked. Send yourself a test to see how it looks.');
  back();
}));

router.get('/mail/sent', run(async (req, res) => {
  const filter = await require('../utils/report-filter').read('mails', req.query), { status, kind } = filter.v;
  const { rows, count } = await MailLog.findAndCountAll({ where: { ...filter.where('createdAt'), ...(status && { status }), ...(kind && { kind }) }, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: 300 });
  res.render('admin/mail-sent', { title: 'Sent emails', rows, count, filter,
    kinds: mailer.KINDS, ready: mailer.ready(), notice: heard(req) });
}));
router.post('/mail/sent/:id/again', run(async (req, res) => {
  const row = await MailLog.findByPk(/^\d{1,9}$/.test(req.params.id) ? req.params.id : 0);
  if (row && mailer.KINDS[row.kind]) {
    const r = await mailer.sendFor(row.kind, row.refId, { again: true });
    say(req, !!r && r.status === 'sent', !r ? 'That record no longer exists.' : r.status === 'sent' ? `Sent to ${r.email}.` : 'Not sent. ' + r.error);
  }
  res.redirect(A + '/sent');
}));

/* One email to many people: the Notices screen. Answers fetch() calls. */
router.post('/mail/bulk/preview', run(async (req, res) => {
  const w = bulk.words(req.body), groups = bulk.pick(req.body);
  if (!w.subject || !w.message) return res.json({ error: 'Write a title and a message first.' });
  if (!groups.length) return res.json({ error: 'Choose who gets the email.' });
  const l = await bulk.lists(), people = bulk.join(l, groups);
  if (!people.length) return res.json({ error: 'There is nobody with an email address in this group.' });
  const { subject, html } = bulk.letter(w, people[0], { logo: '/assets/img/logo.png' });
  res.json({ subject, html, people, ready: mailer.ready() });
}));
router.post('/mail/bulk/test', run(async (req, res) => {
  const w = bulk.words(req.body), me = res.locals.user;
  if (!w.subject || !w.message) return res.json({ error: 'Write a title and a message first.' });
  if (!mailer.ready()) return res.json({ error: 'The mail account is not set up yet.' });
  const mail = bulk.letter({ ...w, subject: 'Test: ' + w.subject }, me);
  let error = null;
  try { await mailer.deliver(me.email, me.name, mail); } catch (e) { error = mailer.explain(e); }
  await MailLog.create({ kind: 'test', email: me.email, name: me.name, subject: mail.subject, status: error ? 'failed' : 'sent', error });
  res.json(error ? { error } : { ok: true, text: `A test was sent to ${me.email}.` });
}));
router.post('/mail/bulk/send', run(async (req, res) => {
  const r = await bulk.start(req.body, req.session.userId);
  if (r.error) return res.json(r);
  if (req.body.to === 'both') await postNotice(req.body, req.session.userId);
  res.json({ ok: true });
}));
router.get('/mail/bulk/runs', run(async (req, res) => res.render('partials/mail-runs', { runs: await bulk.recent() })));
router.post('/mail/bulk/:id(\\d{1,9})/:do(again|stop)', run(async (req, res) => {
  const r = req.params.do === 'stop' ? await bulk.stop(req.params.id) : await bulk.again(req.params.id);
  if (r && r.error) req.session.mailNotice = { ok: false, text: r.error };
  res.redirect('/portal/admin/notices#emails');
}));

/* ---- Form 10AC: uploaded once, then sent with every donation email -------- */
const F = '/portal/admin/form-10ac';
const PAST = { title: 'Form No. 10AC of True Kind Foundation',
  body: 'Thank you for your donation to True Kind Foundation.\n\nWe are sending you a copy of our Form No. 10AC, the order the Income Tax Department has issued to our Foundation. It is attached to this email as a PDF.\n\nPlease keep it with your donation receipt. If you have a question, reply to this email and our office will answer you.' };
router.use('/form-10ac', adminOnly);
router.get('/form-10ac', run(async (req, res) => {
  const t = mailer.template('donation'), form = form10ac.info();
  res.render('admin/form-10ac', { title: 'Form 10AC', form, t, ready: mailer.ready(), version: form ? form.file.slice(0, 8) : 'sample', words: PAST,
    donors: form ? (await bulk.counts()).n.donors : 0, notice: heard(req),
    preview: mailer.render('donation', { ...t, form10ac: true }, mailer.SAMPLE.donation(), { logo: '/assets/img/logo.png', all: true }) });
}));
router.get('/form-10ac/file.pdf', run(async (req, res) => {
  res.set('Cache-Control', 'no-store').type('application/pdf').send(form10ac.own() ? await form10ac.read() : await form10ac.samplePdf());
}));
const take = multer({ storage: multer.memoryStorage(), limits: { fileSize: form10ac.MAX, files: 1, fields: 5, parts: 8 } }).single('file');
router.post('/form-10ac', (req, res, next) => take(req, res, err => {
  if (!err) return next();
  say(req, false, (err.code === 'LIMIT_FILE_SIZE' ? 'That file is larger than 5 MB. Scan it again at a lower quality.' : 'The file did not arrive. Please try again.') + ' Nothing was changed.');
  res.redirect(F);
}), run(async (req, res) => {
  const bad = await form10ac.save(req.file && req.file.buffer, req.file && req.file.originalname);
  say(req, !bad, bad ? bad + ' Nothing was changed.' : 'Saved. Check below that every page is there.');
  res.redirect(F);
}));
router.post('/form-10ac/remove', run(async (req, res) => {
  await form10ac.remove(); say(req, true, 'Removed. Donation emails go out without Form 10AC now.'); res.redirect(F);
}));
router.post('/form-10ac/send', run(async (req, res) => {
  const r = form10ac.own() ? await bulk.start({ title: req.body.title, body: req.body.body, groups: 'donors' }, req.session.userId, { withForm: true }) : { error: 'Upload Form 10AC first.' };
  say(req, !r.error, r.error || `Sending to ${r.run.total} donor${r.run.total === 1 ? '' : 's'} has started. You can follow it under Notices, “Emails sent to many”.`);
  res.redirect(F);
}));

module.exports = router;

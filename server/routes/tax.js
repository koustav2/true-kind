/* The yearly statement of donations (Form 10BD, from April 2026 Form 113).
   Admin only: it shows donors' PANs. Mounted inside routes/admin.js. */
'use strict';

const router = require('express').Router();
const tax = require('../utils/tax');
const multer = require('multer');
const mailer = require('../utils/mailer');
const pdf = require('../utils/pdf');
const { wa } = require('../utils/leads');
const { sendZip } = require('../utils/zip');
const { Op } = require('sequelize');
const { MailLog, Donation, User } = require('../models');
const { adminOnly } = require('../middleware/auth');

const T = '/portal/admin/tax-statement';
const run = fn => (req, res, next) => fn(req, res, next).catch(next);
const say = (req, ok, text) => { req.session.mailNotice = { ok, text }; };
router.use('/tax-statement', adminOnly);

router.get('/tax-statement', run(async (req, res) => {
  const list = await tax.years();
  let year = list.find(y => y.key === req.query.fy);
  if (!year) {                                   // the year that is waiting to be filed, otherwise this one
    const last = list[1], b = last && await tax.build(last);
    year = b && b.gifts && !b.filed ? last : list[0];
  }
  const notice = req.session.mailNotice; delete req.session.mailNotice;
  res.render('admin/tax-statement', { title: 'Form ' + year.form, org: require('../config').org, ready: mailer.ready(), wa, askText: tax.askText, years: list, b: await tax.build(year), types: tax.TYPES, ids: tax.ID_LABEL, day: tax.day, today: tax.day(Date.now()), notice: notice || null });
}));

/* Everything below is about one year. */
router.use('/tax-statement/:fy', (req, res, next) => {
  req.year = tax.yearOf(req.params.fy);
  if (!req.year) return res.redirect(T);
  req.back = hash => res.redirect(`${T}?fy=${req.year.key}${hash || ''}`);
  next();
});
router.post('/tax-statement/:fy/urn', run(async (req, res) => {
  const bad = await tax.saveUrn(req.body);
  say(req, !bad, bad ? bad + ' Nothing was saved.' : 'Saved.'); req.back();
}));
router.post('/tax-statement/:fy/donor', run(async (req, res) => {
  const bad = await tax.saveDonor(req.year, String(req.body.key || ''), req.body);
  say(req, !bad, bad ? bad + ' Nothing was saved.' : 'Saved. This donor is in the statement now.'); req.back('#donors');
}));
router.post('/tax-statement/:fy/sign', run(async (req, res) => {
  const b = await tax.build(req.year);
  const no = !req.year.ended ? 'The year is not over yet. You can approve it from 1 April.' : b.filed ? 'This year is already recorded as filed.'
    : !b.urn ? 'Enter the registration number first.' : !b.rows.length ? 'There is no donor with an ID in this year yet.'
    : req.body.print !== b.print ? 'The list changed while the page was open. Check it again, then approve.'
    : req.body.ok !== 'on' ? 'Tick the box to say that you checked the list.' : null;
  if (!no) await tax.saveRecord(req.year.key, { signed: { print: b.print, at: new Date().toISOString(), by: res.locals.user.name }, sheetAt: null });
  say(req, !no, no || 'Approved. Now download the sheet.'); req.back();
}));
router.get('/tax-statement/:fy/sheet.csv', run(async (req, res) => {
  const b = await tax.build(req.year);
  if (b.signed && !b.filed) await tax.saveRecord(req.year.key, { sheetAt: new Date().toISOString() });
  const name = `form-${req.year.form.toLowerCase()}-${req.year.key}${b.signed || b.filed ? '' : '-draft'}.csv`;
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="${name}"` }).send(tax.sheet(b));
}));
router.get('/tax-statement/:fy/missing.csv', run(async (req, res) => {
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="donors-without-pan-${req.year.key}.csv"` }).send(tax.missing(await tax.build(req.year)));
}));
router.post('/tax-statement/:fy/filed', run(async (req, res) => {
  const b = await tax.build(req.year), ack = String(req.body.ack || '').trim().toUpperCase(), on = String(req.body.on || '');
  const no = !b.signed ? 'Approve the list first.' : !/^[A-Z0-9-]{6,40}$/.test(ack) ? 'Copy the acknowledgement number from the Income Tax website.'
    : !/^\d{4}-\d{2}-\d{2}$/.test(on) || isNaN(new Date(on)) || on > tax.day(Date.now()) || on < tax.day(req.year.to) ? 'Enter the day you filed it. It is after 31 March and not in the future.' : null;
  if (!no) await tax.saveRecord(req.year.key, { filed: { ack, on, print: b.print, rows: b.rows.length, total: b.rowTotal, by: res.locals.user.name } });
  say(req, !no, no || 'Recorded as filed.'); req.back();
}));

/* ---- letters to one donor -------------------------------------------------- */
const EMAIL = /^[^\s@<>",;:()]+@[^\s@<>",;:()]+\.[^\s@<>",;:()]{2,}$/;
/* Sends, writes it to Sent emails, and answers with what went wrong or null. */
async function letter(kind, to, d, words, files) {
  const mail = mailer.render('notice', words, {}), row = { kind, email: to, name: d.name, subject: mail.subject };
  try { await mailer.deliver(to, d.name, mail, files); } catch (e) { const error = mailer.explain(e); await MailLog.create({ ...row, status: 'failed', error }); return error; }
  await MailLog.create({ ...row, status: 'sent' });
  return null;
}
const NOMAIL = 'The mail account is not set up yet. Open Setup, Emails, Mail setup first.';

router.post('/tax-statement/:fy/ask', run(async (req, res) => {
  const d = (await tax.build(req.year)).out.find(x => x.key === req.body.key);
  let no = !d ? 'This donor already has an ID, or was not found.' : !EMAIL.test(d.email) ? 'This donor has no email address.' : !mailer.ready() ? NOMAIL : null;
  if (!no) { no = await letter('askpan', d.email, d, tax.askWords(d, req.year)); if (!no) await tax.mark(d, 'askedAt'); }
  say(req, !no, no ? 'Not sent. ' + no : `Sent to ${d.email}. When they answer, press Fix and type the PAN.`); req.back('#donors');
}));

/* The certificate goes on in the email and is not kept here: it shows a PAN. */
const take = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 8, parts: 10 } }).single('file');
router.post('/tax-statement/:fy/certificate', (req, res, next) => take(req, res, err => {
  if (!err) return next();
  say(req, false, 'Not sent. ' + (err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 5 MB.' : 'The file did not arrive.')); req.back('#certificates');
}), run(async (req, res) => {
  const b = await tax.build(req.year), d = b.inside.find(x => x.key === req.body.key), f = req.file && req.file.buffer, to = String(req.body.email || '').trim();
  let no = !b.filed ? 'Record the filing first.' : !d ? 'That donor was not found.' : !f || !f.subarray(0, 1024).includes('%PDF-') ? 'Choose the PDF you downloaded from the Income Tax website.'
    : !EMAIL.test(to) ? 'Enter a correct email address.' : !mailer.ready() ? NOMAIL : null;
  if (!no) { no = await letter('taxcertificate', to, d, tax.certificateWords(d, req.year), [{ filename: `Form ${req.year.certificate} ${req.year.key}.pdf`, content: () => f }]); if (!no) await tax.mark(d, 'sentAt'); }
  say(req, !no, no ? 'Not sent. ' + no : `The certificate of ${d.name} was sent to ${to}.`); req.back('#certificates');
}));

/* Every donation receipt of the year in one ZIP. */
router.get('/tax-statement/:fy/receipts.zip', run(async (req, res) => {
  const all = await Donation.findAll({ where: { status: 'paid', receiptNo: { [Op.ne]: null }, paidAt: { [Op.gte]: req.year.from, [Op.lt]: req.year.to } }, include: [{ model: User, as: 'user' }], order: [['paidAt', 'ASC'], ['id', 'ASC']] });
  if (!all.length) { say(req, false, 'There is no receipt in this year.'); return req.back(); }
  async function * files() {
    for (const d of all) {
      const name = String((d.guest || d.user || {}).name || '').replace(/[^\p{L}\p{M}\p{N} .-]/gu, '').trim().slice(0, 60);
      yield { name: `${tax.day(d.paidAt)} ${d.receiptNo}${name ? ' ' + name : ''}.pdf`, content: await mailer.toBuffer(o => pdf.receiptPdf(o, d, d.user)) };
    }
  }
  await sendZip(res, `receipts-${req.year.key}.zip`, files());
}));
router.post('/tax-statement/:fy/undo', run(async (req, res) => {
  await tax.saveRecord(req.year.key, null);
  say(req, true, 'The approval and filing record of this year were removed. The donations are unchanged.'); req.back();
}));

module.exports = router;

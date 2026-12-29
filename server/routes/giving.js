/* Donation links and the payment gateway. Mounted inside routes/admin.js, so
   the admin guard and the manager allow table have already run. */
'use strict';

const router = require('express').Router();
const crypto = require('crypto');
const config = require('../config');
const razorpay = require('../utils/razorpay');
const settings = require('../utils/settings');
const { adminOnly } = require('../middleware/auth');
const { origin } = require('../utils/verify');
const { qrBuffer } = require('../utils/codes');
const { today, one } = require('../utils/leads');
const share = require('../utils/share-words');
const { DonationLink, DonationMeta, Donation, PaymentEvent } = require('../models');

const A = '/portal/admin';
const linkUrl = l => `${origin()}/give/${l.code}`;

/* Ready-made causes for "What is it for?", each with its programme and a line
   for the donor. Nothing here promises a result or a cost. */
const CAUSES = [
  ['Winter blanket drive', 'Where it is needed most', 'Help us give warm blankets to families who sleep in the cold.'],
  ['Food and ration support', 'Where it is needed most', 'Help us give food and dry rations to families in need.'],
  ['Disaster relief', 'Where it is needed most', 'Help us reach families after a flood, a cyclone or a fire.'],
  ['Books and school kits for children', 'Digital Education', 'Help a child go to school with books, a bag and what they need to learn.'],
  ['Computers for a learning centre', 'Digital Education', 'Help students learn on computers they do not have at home.'],
  ['Skill training for young people', 'Skill Development', 'Help a young person learn a trade and find a first job.'],
  ['Sewing machines for women', "Women's Empowerment", 'Help a woman earn from her own work at home.'],
  ['Support for women’s groups', "Women's Empowerment", 'Help women’s savings groups start small businesses.'],
  ['Free health check-up camp', 'Health & Safety', 'Help us bring a doctor and a check-up to people who cannot travel to one.'],
  ['Medical help for a patient', 'Health & Safety', 'Help a family pay for treatment they cannot afford.'],
  ['Tree planting', 'Environment', 'Help us plant trees and look after them.'],
  ['Clean water and surroundings', 'Environment', 'Help us clean ponds, streets and public places.']
].map(([title, category, message]) => ({ title, category, message }));

/* Returns the new link, or the name of the field that is wrong. */
async function makeLink(body, extra) {
  const title = one(body.title, 90);
  if (title.length < 3) return 'title';
  const typed = one(body.amount, 12), rupees = Number(typed);
  if (typed && !(rupees >= 1 && rupees <= 1000000)) return 'amount';
  const lastDay = /^\d{4}-\d{2}-\d{2}$/.test(body.lastDay || '') && !isNaN(new Date(body.lastDay)) ? body.lastDay : null;
  if (body.lastDay && (!lastDay || lastDay < today())) return 'lastDay';
  // No 0/O or 1/I/L: a code may be read out over the phone.
  const code = Array.from(crypto.randomBytes(8), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
  return DonationLink.create({ code, title, message: one(body.message, 400) || null,
    amount: typed ? Math.round(rupees * 100) : null,
    category: config.donationCategories.includes(body.category) ? body.category : null, lastDay, ...extra });
}

router.get('/donation-links', async (req, res, next) => {
  try {
    const links = await DonationLink.findAll({ order: [['createdAt', 'DESC']], limit: 300 });
    const metas = links.length ? await DonationMeta.findAll({ where: { linkId: links.map(l => l.id) } }) : [];
    const paid = metas.length ? await Donation.findAll({ where: { id: metas.map(m => m.donationId), status: 'paid' }, attributes: ['id', 'amount'] }) : [];
    const got = {};
    metas.forEach(m => { const d = paid.find(x => x.id === m.donationId); if (d) { const g = got[m.linkId] = got[m.linkId] || { n: 0, sum: 0 }; g.n++; g.sum += d.amount; } });
    res.render('admin/donation-links', { title: 'Donation links', links, got, linkUrl, today: today(), causes: CAUSES, share: l => share.allMessages(l, linkUrl(l)), langs: share.LANGS,
      categories: config.donationCategories, made: links.find(l => l.code === req.query.made) || null,
      error: ['title', 'amount', 'lastDay'].includes(req.query.error) ? req.query.error : null });
  } catch (e) { next(e); }
});
router.post('/donation-links', async (req, res, next) => {
  try {
    const l = await makeLink({ ...req.body, title: req.body.cause && req.body.cause !== 'other' ? req.body.cause : req.body.title }, { createdBy: req.session.userId });
    res.redirect(A + '/donation-links?' + (typeof l === 'string' ? 'error=' + l : 'made=' + l.code));
  } catch (e) { next(e); }
});
router.post('/donation-links/:id/toggle', async (req, res, next) => {
  try {
    const l = await DonationLink.findByPk(req.params.id);
    if (l) await l.update({ active: !l.active });
    res.redirect(A + '/donation-links');
  } catch (e) { next(e); }
});
router.get('/donation-links/:id/qr.png', async (req, res, next) => {
  try {
    const l = await DonationLink.findByPk(req.params.id);
    if (!l) return res.status(404).send('Not found');
    res.type('png').send(await qrBuffer(linkUrl(l), { width: 900, margin: 3 }));
  } catch (e) { next(e); }
});

/* ---- payment gateway ----------------------------------------------------- */
const MSG = {
  saved: 'Saved. Razorpay accepted these keys.', paused: 'Online payments are paused.', open: 'Online payments are open.',
  removed: 'The saved keys were removed.',
  keyid: 'The Key ID starts with rzp_test_ or rzp_live_. Copy it again from Razorpay.',
  secret: 'Enter the Key Secret that belongs to this Key ID.',
  refused: 'Razorpay did not accept these keys, so nothing was saved. Copy both again from the same Razorpay screen.',
  offline: 'Razorpay could not be reached, so the keys were not checked or saved. Try again in a minute.'
};
router.get('/gateway', adminOnly, async (req, res, next) => {
  try {
    const c = razorpay.creds();
    res.render('admin/gateway', { title: 'Payment gateway', mode: razorpay.mode(), closed: razorpay.closed(), paused: c.paused, from: c.from,
      keyId: c.keyId || '', hasSecret: !!c.keySecret, hasHook: !!c.webhookSecret, hookUrl: origin() + '/portal/pay/webhook',
      lastEvent: await PaymentEvent.findOne({ order: [['receivedAt', 'DESC']] }),
      ok: ['saved', 'paused', 'open', 'removed'].includes(req.query.m) ? MSG[req.query.m] : null,
      error: ['keyid', 'secret', 'refused', 'offline'].includes(req.query.m) ? MSG[req.query.m] : null });
  } catch (e) { next(e); }
});
router.post('/gateway', adminOnly, async (req, res, next) => {
  try {
    const back = m => res.redirect(A + '/gateway?m=' + m);
    const now = settings.get('gateway'), b = req.body || {};
    if (b.do === 'pause' || b.do === 'open') {
      await settings.set('gateway', { ...now, paused: b.do === 'pause' });
      return back(b.do === 'pause' ? 'paused' : 'open');
    }
    if (b.do === 'remove') { await settings.set('gateway', { paused: !!now.paused }); return back('removed'); }
    const c = razorpay.creds(), keyId = one(b.keyId, 60);
    if (!/^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(keyId)) return back('keyid');
    const same = keyId === c.keyId;                      // an empty box keeps what is saved for THIS key
    const keySecret = one(b.keySecret, 120) || (same ? c.keySecret : '');
    if (!keySecret) return back('secret');
    const answer = await razorpay.checkKeys(keyId, keySecret);
    if (answer !== 'ok') return back(answer);
    await settings.set('gateway', { keyId, keySecret, webhookSecret: one(b.webhookSecret, 120) || (same ? c.webhookSecret || '' : ''), paused: !!now.paused });
    back('saved');
  } catch (e) { next(e); }
});

module.exports = { router, makeLink, linkUrl };

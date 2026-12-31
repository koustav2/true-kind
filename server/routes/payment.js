const router = require('express').Router();
const crypto = require('crypto');
const config = require('../config');
const razorpay = require('../utils/razorpay');
const { serial } = require('../utils/codes');
const membership = require('../utils/membership');
const { Op } = require('sequelize');
const { User, Donation, MembershipPayment, PaymentEvent, PaymentOrder, DonationLink, DonationMeta } = require('../models');
const after = require('../utils/after-payment');
const { today } = require('../utils/leads');

function txn() { return 'TXN' + Date.now() + crypto.randomBytes(3).toString('hex').toUpperCase(); }

/* ==========================================================================
   Both flows share the same shape: create a Razorpay order, send the browser
   to a checkout page that opens the Checkout.js modal, and confirm on the way
   back. Confirmation happens TWICE — once from the browser (`/verify`, driven
   by Checkout.js's success handler) and once from Razorpay itself
   (`/webhook`) — because the browser callback alone is not guaranteed to
   fire: a closed tab or a dropped connection after a real capture would
   otherwise leave a paid donation stuck at "initiated" forever. Both call the
   same finalize() below, which is written to be safe to call twice for the
   same payment.
   ========================================================================== */

/* Create the order and write down what it is for. Null once the donor has been
   told, when payments are closed or the gateway did not answer. */
async function startOrder(res, { amount, txnId, type, plan, userId }) {
  let order;
  try {
    order = await razorpay.createOrder({ amount, txnId, notes: { type, ...(plan ? { plan } : {}) } });
  } catch (e) {
    const closed = razorpay.closed();
    if (!closed) console.error('Razorpay order failed:', (e && e.error && e.error.description) || (e && e.message));
    res.status(503).render('error', closed
      ? { title: 'Online payment is closed', message: 'We cannot take online payments at the moment. Our bank details are on the Donate page of this website.' }
      : { title: 'Payment could not start', message: 'The payment service did not answer. Nothing was charged. Please try again in a few minutes.' });
    return null;
  }
  await PaymentOrder.create({ orderId: order.orderId, txnId, type, plan: plan || null, userId: userId || null, amount });
  return order;
}

router.post('/membership', async (req, res) => {
  if (!req.session.userId) return res.redirect('/portal/signin');
  const plan = config.plans[req.body.plan] ? req.body.plan : 'annual';
  const user = await User.findByPk(req.session.userId);
  const txnId = txn();
  if (!user) return res.redirect('/portal/signin');
  if (await require('../utils/member-details').mustFill(user)) return res.redirect('/portal/member/welcome');      // the details come first
  const order = await startOrder(res, { amount: config.plans[plan].amount, txnId, type: 'membership', plan, userId: user.id });
  if (!order) return;
  if (order.mock) {
    return res.redirect(`/portal/pay/mock?txnId=${txnId}&orderId=${order.orderId}&type=membership&plan=${plan}`);
  }
  res.render('pay-checkout', {
    title: 'Complete payment',
    orderId: order.orderId, keyId: order.keyId, amount: config.plans[plan].amount,
    txnId, type: 'membership', plan,
    name: user.name, email: user.email, phone: user.phone,
    testMode: razorpay.mode() === 'test'
  });
});

router.post('/donation', async (req, res) => {
  const { category, amount, link: code, ...rest } = req.body;
  const link = typeof code === 'string' && code ? await DonationLink.findOne({ where: { code } }) : null;
  if (code && !(link && link.active && !(link.lastDay && link.lastDay < today()))) return res.redirect('/give/' + encodeURIComponent(String(code)));
  /* Staff trying out a link they made fill in the form like any visitor. */
  const isMember = !!req.session.userId && !(link && req.session.role === 'admin');

  /* Server-side validation.
     The form marks these fields required, but `required` is a browser courtesy —
     anything can POST straight here. Without this check a guest donation could
     be created with no name and no email, and the receipt built from it would
     have nobody to send it to. A rejected guest submission goes back to the form
     with a message instead of a bare 400 page. */
  const reject = () => isMember
    ? res.redirect('/portal/member/donate?error=invalid')
    : res.redirect(link ? `/give/${link.code}?error=invalid` : '/portal/donate?error=invalid');

  const rupees = parseFloat(amount);
  // A link with a set amount charges that amount, whatever the form says.
  const paise = link && link.amount ? link.amount : Number.isFinite(rupees) ? Math.round(rupees * 100) : 0;
  if (!paise || paise < 100 || paise > 100000000) return reject();

  const str = v => String(v == null ? '' : v).trim();
  if (!isMember) {
    if (str(rest.name).length < 2) return reject();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(str(rest.email))) return reject();
    if (str(rest.phone).replace(/\D/g, '').length < 8) return reject();
  }

  /* The category lands on a receipt and in the admin's reporting, so it is
     matched against the configured list rather than trusted as free text. */
  const cat = link && link.category ? link.category : config.donationCategories.includes(category) ? category : 'Where it is needed most';

  const txnId = txn();
  const doc = {
    kind: isMember ? 'member' : 'guest',
    category: cat,
    amount: paise, txnId, status: 'initiated', extra: {}
  };
  if (isMember) doc.userId = req.session.userId;
  else doc.guest = {
    name: rest.name, email: rest.email, phone: rest.phone,
    address: rest.address, city: rest.city,
    pan: rest.pan, bankName: rest.bankName, branchName: rest.branchName
  };
  for (const k of Object.keys(rest)) if (k.startsWith('x_')) doc.extra[k.slice(2)] = rest[k];
  const donation = await Donation.create(doc);
  if (link) await DonationMeta.create({ donationId: donation.id, linkId: link.id, leadId: link.leadId });

  const order = await startOrder(res, { amount: paise, txnId, type: 'donation' });
  if (!order) return;
  if (order.mock) {
    return res.redirect(`/portal/pay/mock?txnId=${txnId}&orderId=${order.orderId}&type=donation`);
  }
  res.render('pay-checkout', {
    title: 'Complete payment',
    orderId: order.orderId, keyId: order.keyId, amount: paise,
    txnId, type: 'donation', plan: null,
    name: isMember ? undefined : rest.name,
    email: isMember ? undefined : rest.email,
    phone: isMember ? undefined : rest.phone,
    testMode: razorpay.mode() === 'test'
  });
});

router.get('/mock', (req, res) => res.render('pay-mock', {
  title: 'Mock payment',
  txnId: req.query.txnId, orderId: req.query.orderId,
  type: req.query.type, plan: req.query.plan
}));

/* ==========================================================================
   finalize() — the single place a confirmed payment turns into a receipt or an
   active membership. Called from both /verify (the browser, right after
   Checkout.js returns) and /webhook (Razorpay itself), often at the same
   moment, so each kind is CLAIMED with one conditional UPDATE: only the caller
   whose update changed a row does the work, and only that one sends the email.

   What the payment was for comes from our own PaymentOrder row. Nothing the
   browser or the payment's notes say about type, plan, person or amount counts.
   ========================================================================== */
async function finalize({ orderId, paymentId }) {
  const order = await PaymentOrder.findOne({ where: { orderId: String(orderId || '') } });
  if (!order) return null;
  const [mine] = await PaymentOrder.update({ doneAt: new Date() }, { where: { id: order.id, doneAt: null } });

  if (order.type === 'membership') {
    const user = await User.findByPk(order.userId);
    if (!user) return null;
    let payment = null;
    if (mine) {
      const first = !user.memberId;
      try {
        payment = await membership.activate({ user, MembershipPayment, plan: order.plan, amount: order.amount, mode: 'online', reference: paymentId });
      } catch (e) {
        await order.update({ doneAt: null });      // let the other caller, or a retry, do it
        throw e;
      }
      if (first) after.later(after.memberJoined(payment));
    } else {
      payment = await MembershipPayment.findOne({ where: { reference: paymentId } });
    }
    return {
      title: 'Membership active', ok: true,
      message: payment && user.memberId
        ? `Welcome — your membership is active. Member ID ${user.memberId}. Receipt ${payment.receiptNo}.`
        : 'Your payment is received. Your membership card is on your member page.',
      cta: { href: '/portal/member/card', label: 'View your membership card' }
    };
  }

  const [paid] = await Donation.update(
    { status: 'paid', paidAt: new Date(), gatewayRef: paymentId, receiptNo: serial('TKF-R') },
    { where: { txnId: order.txnId, status: { [Op.ne]: 'paid' } } });
  const donation = await Donation.findOne({ where: { txnId: order.txnId } });
  if (!donation) return null;
  if (paid) after.later(after.donationPaid(donation));
  return {
    title: 'Thank you', ok: true,
    message: `Donation received — receipt ${donation.receiptNo}.`,
    cta: donation.userId ? { href: `/portal/member/receipt/${donation.id}`, label: 'View receipt' }
                         : { href: `/portal/receipt/${donation.txnId}`, label: 'View receipt' }
  };
}

/* Reached by the checkout page's JS handler (real gateway) or the mock page's
   "Simulate successful payment" button — a normal, session-bound, CSRF-
   protected POST from the browser. Not a webhook. */
router.post('/verify', async (req, res, next) => {
  try {
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
    if (!orderId) return res.status(400).render('error', { title: 'Invalid request', message: 'Missing transaction reference.' });

    if (!razorpay.verifyPayment({ orderId, paymentId, signature })) {
      return res.render('pay-result', {
        title: 'Payment not confirmed', ok: false,
        message: 'We could not confirm that payment. If money has left your account, contact us with the payment number before trying again.'
      });
    }
    const result = await finalize({ orderId, paymentId });
    if (!result) return res.status(404).render('error', { title: 'Not found', message: 'Unknown transaction.' });
    res.render('pay-result', result);
  } catch (e) { next(e); }
});

/* The person closed the payment window. Only noted, for the office to call them:
   it changes nothing about the donation, and a paid order is never touched. */
router.post('/cancelled', async (req, res, next) => {
  try {
    const orderId = String(req.body.orderId || '').slice(0, 80);
    const order = orderId && await PaymentOrder.findOne({ where: { orderId, doneAt: null } });
    if (order && !await PaymentEvent.findOne({ where: { orderId, status: 'cancelled' } })) {
      await PaymentEvent.create({ event: 'checkout.closed', mode: razorpay.mode(), txnId: order.txnId, orderId, amount: order.amount,
        status: 'cancelled', errorDescription: 'Closed the payment window', payload: {} });
    }
    res.sendStatus(204);
  } catch (e) { next(e); }
});

/* Razorpay's server-to-server webhook. Verified by its own HMAC signature
   (not a session, not CSRF — see server.js for the exemption and the raw-body
   middleware this route depends on), and the ONE place every event Razorpay
   sends is recorded, success or failure — see PaymentEvent in models/index.js.
   Always answers 200 once an event is logged, so Razorpay's retry policy
   never turns a slow response into a storm of duplicate deliveries. */
router.post('/webhook', async (req, res) => {
  const signature = req.get('x-razorpay-signature');
  const raw = req.body; // Buffer — express.raw() is scoped to this path in server.js
  if (!Buffer.isBuffer(raw) || !razorpay.verifyWebhookSignature(raw, signature)) {
    return res.sendStatus(400);
  }
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch (e) { return res.sendStatus(400); }

  const paymentEntity = body.payload && body.payload.payment && body.payload.payment.entity;
  const orderEntity = body.payload && body.payload.order && body.payload.order.entity;
  const notes = (paymentEntity && paymentEntity.notes) || (orderEntity && orderEntity.notes) || {};
  const orderId = (paymentEntity && paymentEntity.order_id) || (orderEntity && orderEntity.id) || null;
  const order = orderId ? await PaymentOrder.findOne({ where: { orderId } }).catch(() => null) : null;
  const txnId = order ? order.txnId : notes.txnId || null;

  await PaymentEvent.create({
    event: body.event || 'unknown',
    mode: razorpay.mode(),
    txnId,
    orderId,
    paymentId: paymentEntity ? paymentEntity.id : null,
    amount: (paymentEntity && paymentEntity.amount) || (orderEntity && orderEntity.amount) || null,
    status: (paymentEntity && paymentEntity.status) || (orderEntity && orderEntity.status) || 'other',
    errorCode: (paymentEntity && paymentEntity.error_code) || null,
    errorDescription: (paymentEntity && paymentEntity.error_description) || null,
    payload: body
  }).catch(() => {});   // logging must never be why a 200 fails to go back

  try {
    if (order && paymentEntity && paymentEntity.status === 'captured') {
      await finalize({ orderId, paymentId: paymentEntity.id });
    } else if (order && order.type === 'donation' && paymentEntity && paymentEntity.status === 'failed') {
      const donation = await Donation.findOne({ where: { txnId } });
      if (donation && donation.status !== 'paid') {
        donation.status = 'failed';
        donation.extra = { ...(donation.extra || {}), failure: {
          code: paymentEntity.error_code, description: paymentEntity.error_description
        } };
        await donation.save();
      }
      // A failed membership attempt has nothing to update — see finalize()'s
      // comment — the PaymentEvent row above is its only record.
    }
  } catch (e) { /* the event is already logged; a finalize error here is not the webhook's to report */ }

  res.sendStatus(200);
});

module.exports = router;

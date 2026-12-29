const crypto = require('crypto');
const settings = require('./settings');

/* Razorpay Checkout.js.

   The keys come from the Payment gateway screen, or from .env when nothing has
   been saved there. With no keys at all the module runs in MOCK mode, so the
   whole flow can be tried locally without a gateway account.

   NEVER IN PRODUCTION: a pretend payment issues a real receipt, so on the live
   site "no keys" means closed, not mock. */
function creds() {
  const s = settings.get('gateway');
  return s.keyId
    ? { keyId: s.keyId, keySecret: s.keySecret, webhookSecret: s.webhookSecret, paused: !!s.paused, from: 'saved' }
    : { keyId: process.env.RAZORPAY_KEY_ID, keySecret: process.env.RAZORPAY_KEY_SECRET,
        webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET, paused: !!s.paused, from: process.env.RAZORPAY_KEY_ID ? 'env' : 'none' };
}
const MOCK = () => !creds().keyId;
const closed = () => creds().paused || (MOCK() && process.env.NODE_ENV === 'production');

/* Which environment a key belongs to: rzp_test_... or rzp_live_.... Used to tag
   every PaymentEvent and to show a "Test mode" notice on the checkout page. */
function mode() {
  if (MOCK()) return 'mock';
  return /^rzp_live_/.test(creds().keyId) ? 'live' : 'test';
}

function client({ keyId, keySecret }) {
  const Razorpay = require('razorpay');
  return new Razorpay({ key_id: keyId, key_secret: keySecret });
}

/* Ask Razorpay whether it accepts a pair of keys: 'ok', 'refused' or 'offline'. */
async function checkKeys(keyId, keySecret) {
  try { await client({ keyId, keySecret }).orders.all({ count: 1 }); return 'ok'; }
  catch (e) { return e && e.statusCode >= 400 && e.statusCode < 500 ? 'refused' : 'offline'; }
}

/* An order for the checkout window to open against. The notes are for whoever
   reads the Razorpay dashboard; nothing here trusts them on the way back. */
async function createOrder({ amount, txnId, notes }) {
  if (closed()) throw new Error('closed');
  if (MOCK()) return { mock: true, orderId: 'MOCK-' + txnId, keyId: null };
  const order = await client(creds()).orders.create({
    amount, currency: 'INR', receipt: txnId, notes: { ...notes, txnId }
  });
  return { mock: false, orderId: order.id, keyId: creds().keyId };
}

function matches(secret, message, signature) {
  if (!secret || typeof signature !== 'string') return false;
  const expected = crypto.createHmac('sha256', secret).update(message).digest('hex');
  try { return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature)); }
  catch (e) { return false; }
}

/* Checkout.js returns an HMAC of "order_id|payment_id" signed with the key
   secret: proof the response came from Razorpay and was not made up. */
function verifyPayment({ orderId, paymentId, signature }) {
  if (!orderId || !paymentId) return false;
  if (MOCK()) return !closed() && String(paymentId).startsWith('MOCK-');
  return matches(creds().keySecret, `${orderId}|${paymentId}`, signature);
}

/* The webhook's own signature, over the raw body, with its own secret. */
function verifyWebhookSignature(rawBody, signature) {
  if (MOCK()) return process.env.NODE_ENV !== 'production';
  return matches(creds().webhookSecret, rawBody, signature);
}

module.exports = { MOCK, closed, mode, creds, checkKeys, createOrder, verifyPayment, verifyWebhookSignature };

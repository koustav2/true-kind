/* "Forgot password": a link sent to the account's own email address.

   Nothing is stored. The link carries the account number and an end time, sealed
   with the server's secret AND the present password hash, so it stops working
   after an hour and also as soon as the password has been changed once. */
'use strict';
const crypto = require('crypto');
const { User, UserAccess, MailLog } = require('../models');
const mailer = require('./mailer');

const LIFE = 60 * 60e3;
const base = () => (process.env.APP_BASE_URL || 'https://truekindfoundation.org').replace(/\/+$/, '');   // never the Host header: a stranger chooses that
const seal = (user, end) => crypto.createHmac('sha256', 'truekind/password-reset|' + (process.env.SESSION_SECRET || 'dev-only-secret'))
  .update([user.id, end, user.passwordHash].join('|')).digest('base64url');
const tokenFor = (user, end = Date.now() + LIFE) => `${user.id}.${end}.${seal(user, end)}`;

const blocked = async user => { const a = await UserAccess.findOne({ where: { userId: user.id } }); return !!(a && a.blocked); };

/* The account a link belongs to, or null when it is old, used or made up. */
async function accountOf(token) {
  const m = /^(\d{1,12})\.(\d{13})\.([\w-]{43})$/.exec(String(token || ''));
  if (!m || Number(m[2]) < Date.now()) return null;
  const user = await User.findByPk(Number(m[1]));
  if (!user || !crypto.timingSafeEqual(Buffer.from(seal(user, m[2])), Buffer.from(m[3])) || await blocked(user)) return null;
  return user;
}

async function send(user) {
  if (await blocked(user)) return;
  const log = (status, error) => MailLog.create({ kind: 'password', refId: user.id, email: user.email, name: user.name, subject: 'Choose a new password', status, error: error || null });
  try {
    await mailer.deliver(user.email, user.name, mailer.render('password', { colour: 'brand', subject: 'Choose a new password', heading: 'Choose a new password',
      message: 'Dear {name},\n\nSomebody asked for a new password for your True Kind Foundation account. Press the button to choose one. The link works for one hour and only once.\n\nIf it was not you, do nothing. Your present password stays as it is.',
      button: 'Choose a new password', link: base() + '/portal/reset/' + tokenFor(user), sign: '' }, { name: user.name }));
    await log('sent');
  } catch (e) { await log('failed', mailer.explain(e)); }
}

/* A few letters an hour for each account, so nobody can flood an inbox. */
const asked = new Map();
function mayAsk(key, most) {
  const now = Date.now(), hits = (asked.get(key) || []).filter(t => now - t < LIFE);
  if (asked.size > 5000) asked.clear();
  if (hits.length >= most) return false;
  asked.set(key, hits.concat(now));
  return true;
}
module.exports = { accountOf, send, mayAsk, tokenFor };

const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const config = require('../config');
const { User, UserAccess } = require('../models');
const { homeFor } = require('../utils/home');
const mailer = require('../utils/mailer');
const reset = require('../utils/password-reset');

const text = v => typeof v === 'string' ? v.trim() : '';

function signupPage(req, res, error) {
  const b = req.body || {};
  res.render('auth/signup', { title: 'Create your account', org: config.org, error,
    typed: { name: text(b.name), email: text(b.email), phone: text(b.phone) } });
}
router.get('/signup', (req, res) => signupPage(req, res, null));
router.post('/signup', async (req, res) => {
  try {
    const name = text(req.body.name), email = text(req.body.email).toLowerCase(), phone = text(req.body.phone);
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!name || !email || !phone || password.length < 6)
      return signupPage(req, res, 'Fill in every box. The password needs at least 6 characters.');
    if (await User.findOne({ where: { email } }))
      return signupPage(req, res, 'An account with this email already exists. Sign in instead.');
    const user = await User.create({ name, email, phone, passwordHash: await bcrypt.hash(password, 10) });
    await require('../utils/leads').website('signup', user);
    req.session.userId = user.id; req.session.role = user.role;
    res.redirect('/portal/member');
  } catch (e) {
    signupPage(req, res, 'Could not create the account. Try again.');
  }
});

/* Every account with this email address or mobile number. */
async function accountsBy(login) {
  let found = [];
  if (login.includes('@')) found = await User.findAll({ where: { email: login }, limit: 1 });
  else {
    const digits = v => String(v).replace(/\D/g, '').slice(-10), number = digits(login);
    if (number.length === 10)
      found = (await User.findAll({ where: { phone: { [Op.like]: '%' + number.slice(-4) } } }))
        .filter(u => digits(u.phone) === number).slice(0, 5);
  }
  return found;
}

/* The account for an email address or a mobile number, if the password fits it.
   A family can share one number, so a number counts only when the password picks
   out exactly one account. */
async function accountFor(login, password) {
  const found = await accountsBy(login);
  const fits = [];
  for (const u of found) if (await bcrypt.compare(password, u.passwordHash)) fits.push(u);
  return fits.length === 1 ? fits[0] : null;
}

/* One sign-in page for members, managers and admins. */
function signinPage(res, { error = null, email = '', current = null, done = null } = {}) {
  res.render('auth/signin', { title: 'Sign in', error, email, current, done, org: config.org });
}
router.get('/signin', async (req, res, next) => {
  try {
    const user = req.session.userId && await User.findByPk(req.session.userId);
    signinPage(res, { done: req.query.reset ? 'Your new password is saved. Sign in with it now.' : null, current: user ? { name: user.name, ...await homeFor(user) } : null });
  } catch (e) { next(e); }
});
router.post('/signin', async (req, res, next) => {
  try {
    const email = text(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const user = await accountFor(email, password);
    if (!user)
      return signinPage(res, { error: 'Wrong email, mobile number or password. Check them and try again.', email });
    // Said only after the right password, so it tells a stranger nothing.
    const access = await UserAccess.findOne({ where: { userId: user.id } });
    if (access && access.blocked)
      return signinPage(res, { error: 'This account has been deactivated. Please contact the Foundation if you think this is a mistake.', email });
    req.session.userId = user.id; req.session.role = user.role;
    // Ticked: 30 days on this device. Not ticked: until the browser is closed.
    if (req.body.keep === '1') req.session.cookie.maxAge = 30 * 24 * 60 * 60 * 1000;
    else req.session.cookie.expires = false;
    res.redirect((await homeFor(user)).href);
  } catch (e) { next(e); }
});

/* Forgot password. The answer is the same whether or not the account exists, and
   it does not wait for the mail server, so it tells a stranger nothing. */
const forgotPage = (res, more) => res.render('auth/forgot', { title: 'Forgot password', org: config.org, closed: !mailer.ready(), sent: false, login: '', error: null, ...more });
router.get('/forgot', (req, res) => forgotPage(res));
router.post('/forgot', async (req, res, next) => {
  try {
    const login = text(req.body.login).toLowerCase().slice(0, 160);
    if (!login) return forgotPage(res, { error: 'Enter your email or mobile number.' });
    if (!mailer.ready()) return forgotPage(res);
    if (!reset.mayAsk('ip' + req.ip, 20)) return forgotPage(res, { login, error: 'Too many tries. Please wait an hour, or call us.' });
    const found = await accountsBy(login);
    forgotPage(res, { sent: true, login });
    for (const user of found) if (reset.mayAsk('user' + user.id, 3)) reset.send(user).catch(e => console.error('Password email:', e.message));
  } catch (e) { next(e); }
});
const resetPage = (res, user, error) => res.set({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' })
  .render('auth/reset', { title: 'New password', org: config.org, valid: !!user, email: user ? user.email : '', error: error || null });
router.get('/reset/:token', async (req, res, next) => {
  try { resetPage(res, await reset.accountOf(req.params.token)); } catch (e) { next(e); }
});
router.post('/reset/:token', async (req, res, next) => {
  try {
    const user = await reset.accountOf(req.params.token), password = typeof req.body.password === 'string' ? req.body.password : '';
    if (!user) return resetPage(res, null);
    if (password.length < 8) return resetPage(res, user, 'Use at least 8 characters.');
    user.passwordHash = await bcrypt.hash(password, 10);
    await user.save();
    await UserAccess.update({ mustChangePassword: false }, { where: { userId: user.id } });
    res.redirect('/portal/signin?reset=1');
  } catch (e) { next(e); }
});

router.post('/signout', (req, res) => req.session.destroy(() => res.redirect('/portal/signin')));
module.exports = router;

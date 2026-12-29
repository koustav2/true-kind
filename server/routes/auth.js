const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { Op } = require('sequelize');
const config = require('../config');
const { User, UserAccess } = require('../models');
const { homeFor } = require('../utils/home');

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

/* The account for an email address or a mobile number, if the password fits it.
   A family can share one number, so a number counts only when the password picks
   out exactly one account. */
async function accountFor(login, password) {
  let found = [];
  if (login.includes('@')) found = await User.findAll({ where: { email: login }, limit: 1 });
  else {
    const digits = v => String(v).replace(/\D/g, '').slice(-10), number = digits(login);
    if (number.length === 10)
      found = (await User.findAll({ where: { phone: { [Op.like]: '%' + number.slice(-4) } } }))
        .filter(u => digits(u.phone) === number).slice(0, 5);
  }
  const fits = [];
  for (const u of found) if (await bcrypt.compare(password, u.passwordHash)) fits.push(u);
  return fits.length === 1 ? fits[0] : null;
}

/* One sign-in page for members, managers and admins. */
function signinPage(res, { error = null, email = '', current = null } = {}) {
  res.render('auth/signin', { title: 'Sign in', error, email, current, org: config.org });
}
router.get('/signin', async (req, res, next) => {
  try {
    const user = req.session.userId && await User.findByPk(req.session.userId);
    signinPage(res, { current: user ? { name: user.name, ...await homeFor(user) } : null });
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

router.post('/signout', (req, res) => req.session.destroy(() => res.redirect('/portal/signin')));
module.exports = router;

/* Website setup > Social links. Admin only. Mounted inside routes/admin.js. */
'use strict';
const router = require('express').Router();
const { adminOnly } = require('../middleware/auth');
const social = require('../utils/social');

const page = (res, sites, notice, wrong) => res.render('admin/social', { title: 'Social links', sites, notice: notice || null, wrong: wrong || [] });
router.use('/social', adminOnly);

router.get('/social', (req, res) => {
  const notice = req.session.socialNotice; delete req.session.socialNotice;
  page(res, social.all(), notice);
});
router.post('/social', async (req, res, next) => {
  try {
    const links = {}, wrong = [];
    const typed = social.SITES.map(s => {
      const raw = String(req.body['url_' + s.key] || '').slice(0, 500), url = social.tidy(s, raw), show = req.body['show_' + s.key] === 'on';
      if (url === null) wrong.push(s.key);
      links[s.key] = { url: url || '', show };
      return { ...s, url: raw, show };
    });
    if (wrong.length) {
      const names = typed.filter(s => wrong.includes(s.key)).map(s => s.name).join(', ');
      res.status(422);
      return page(res, typed, { ok: false, text: `Nothing was saved. Please check the link for ${names}.` }, wrong);
    }
    await social.save(links);
    const n = social.shown().length;
    req.session.socialNotice = { ok: true, text: n ? `Saved. The website footer now shows ${n} ${n === 1 ? 'logo' : 'logos'}.` : 'Saved. The website footer shows no social logos now.' };
    res.redirect('/portal/admin/social');
  } catch (e) { next(e); }
});
module.exports = router;

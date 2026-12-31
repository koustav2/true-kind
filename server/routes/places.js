/* Website setup > Offices and branches. Admin only. Mounted inside routes/admin.js. */
'use strict';
const router = require('express').Router();
const places = require('../utils/places');
const { adminOnly } = require('../middleware/auth');

const run = fn => (req, res, next) => fn(req, res, next).catch(next);
const back = (req, res, ok, text) => { req.session.placeNotice = { ok, text }; res.redirect('/portal/admin/places'); };
router.use('/places', adminOnly);

router.get('/places', run(async (req, res) => {
  const notice = req.session.placeNotice; delete req.session.placeNotice;
  res.render('admin/places', { title: 'Offices and branches', places: await places.all(), known: places.KNOWN, districts: places.DISTRICTS, kinds: places.KINDS, notice: notice || null });
}));
router.post('/places', run(async (req, res) => {
  const id = /^\d{1,9}$/.test(req.body.id) ? Number(req.body.id) : 0, p = places.read(req.body);
  if (p.error) return back(req, res, false, p.error + ' Nothing was saved.');
  if (!await places.save(id, p)) return back(req, res, false, 'That place was already removed.');
  back(req, res, true, `${p.name} is saved.${p.visible ? '' : ' It is not shown on the website.'}`);
}));
router.post('/places/:id(\\d{1,9})/delete', run(async (req, res) => {
  const row = await places.remove(req.params.id);
  back(req, res, true, row ? `${row.name} is removed.` : 'That place was already removed.');
}));
module.exports = router;

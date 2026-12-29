/* Website setup > Places on the map. Admin only. Mounted inside routes/admin.js. */
'use strict';
const router = require('express').Router();
const places = require('../utils/places');
const { Place } = require('../models');
const { adminOnly } = require('../middleware/auth');

const run = fn => (req, res, next) => fn(req, res, next).catch(next);
const back = (req, res, ok, text) => { req.session.placeNotice = { ok, text }; res.redirect('/portal/admin/places'); };
router.use('/places', adminOnly);

router.get('/places', run(async (req, res) => {
  const notice = req.session.placeNotice; delete req.session.placeNotice;
  res.render('admin/places', { title: 'Places on the map', places: await places.all(), known: places.KNOWN, notice: notice || null });
}));
router.post('/places', run(async (req, res) => {
  const id = /^\d{1,9}$/.test(req.body.id) ? Number(req.body.id) : 0, p = places.read(req.body);
  if (p.error) return back(req, res, false, p.error + ' Nothing was saved.');
  const row = id ? await Place.findByPk(id) : null;
  if (id && !row) return back(req, res, false, 'That place was already removed.');
  if (row) await row.update(p); else await Place.create(p);
  back(req, res, true, `${p.name} is saved.${p.visible ? '' : ' It is not shown on the website.'}`);
}));
router.post('/places/:id(\\d{1,9})/delete', run(async (req, res) => {
  const row = await Place.findByPk(req.params.id);
  if (row) await row.destroy();
  back(req, res, true, row ? `${row.name} is removed.` : 'That place was already removed.');
}));
module.exports = router;

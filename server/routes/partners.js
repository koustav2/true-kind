/* Website setup > Partners. Admin only. Mounted inside routes/admin.js. */
'use strict';
const router = require('express').Router();
const fs = require('fs'), path = require('path');
const { Partner } = require('../models');
const { adminOnly } = require('../middleware/auth');
const { uploadImage, uploadErrorMessage, UPLOAD_DIR } = require('../utils/media');

const A = '/portal/admin/partners', ORDER = [['sortOrder', 'ASC'], ['id', 'ASC']];
const KINDS = { csr: 'CSR partner', partner: 'Partner' };
const run = fn => (req, res, next) => fn(req, res, next).catch(next);
const drop = file => file && fs.promises.unlink(path.join(UPLOAD_DIR, file)).catch(() => {});
const back = (req, res, ok, text) => { req.session.partnerNotice = { ok, text }; res.redirect(A); };
router.use('/partners', adminOnly);

const logo = (req, res, next) => uploadImage.single('photo')(req, res, err => err ? back(req, res, false, 'The logo was not saved. ' + uploadErrorMessage(err)) : next());
const one = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
/* http(s) addresses only; "example.org" is read as https://example.org. */
function web(raw) {
  const v = one(raw, 500);
  if (!v) return null;
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : undefined; } catch (e) { return undefined; }
}

router.get('/partners', run(async (req, res) => {
  const notice = req.session.partnerNotice; delete req.session.partnerNotice;
  res.render('admin/partners', { title: 'Partners', partners: await Partner.findAll({ order: ORDER }), kinds: KINDS, notice: notice || null });
}));
router.post('/partners', logo, run(async (req, res) => {
  const b = req.body, id = /^\d{1,9}$/.test(b.id) ? Number(b.id) : 0, row = id ? await Partner.findByPk(id) : null, file = req.file && req.file.filename;
  const no = text => { drop(file); return back(req, res, false, text + ' Nothing was saved.'); };
  const name = one(b.name, 120), url = web(b.url);
  if (id && !row) return no('That partner was already removed.');
  if (!name) return no('Type the name of the organisation.');
  if (url === undefined) return no('The website address is not written correctly.');
  const p = { name, url, kind: KINDS[b.kind] ? b.kind : 'partner', visible: b.visible === 'on' }, old = row && row.photoFile;
  if (file) Object.assign(p, { photoUrl: '/uploads/' + file, photoFile: file });
  else if (b.removePhoto === 'on') Object.assign(p, { photoUrl: null, photoFile: null });
  if (row) await row.update(p); else await Partner.create({ ...p, sortOrder: (await Partner.max('sortOrder') || 0) + 10 });
  if (old && old !== row.photoFile) drop(old);
  back(req, res, true, `${name} is saved.${p.visible ? '' : ' It is not shown on the website.'}`);
}));
router.post('/partners/:id(\\d{1,9})/:way(up|down)', run(async (req, res) => {
  const all = await Partner.findAll({ order: ORDER }), i = all.findIndex(p => String(p.id) === req.params.id), j = i + (req.params.way === 'up' ? -1 : 1);
  if (i > -1 && all[j]) { [all[i], all[j]] = [all[j], all[i]]; for (const [n, p] of all.entries()) if (p.sortOrder !== (n + 1) * 10) await p.update({ sortOrder: (n + 1) * 10 }); }
  res.redirect(A + '#list');
}));
router.post('/partners/:id(\\d{1,9})/delete', run(async (req, res) => {
  const row = await Partner.findByPk(req.params.id);
  if (row) { await row.destroy(); drop(row.photoFile); }
  back(req, res, true, row ? `${row.name} is removed.` : 'That partner was already removed.');
}));
module.exports = router;

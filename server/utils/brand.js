/* The Foundation's logo in its three shapes. The files in assets/img are the
   originals; a replacement uploaded on the Logo screen is kept in /uploads and
   served at the same address, so the website, the portal, the emails and every
   PDF change together. */
'use strict';

const fs = require('fs');
const path = require('path');
const settings = require('./settings');

const IMG = path.join(__dirname, '..', '..', 'assets', 'img');
const UPLOADS = path.join(__dirname, '..', '..', 'uploads');
const SHAPES = {
  lockup: { file: 'logo-lockup.png', label: 'Wide logo', use: 'Top of the website and the admin, sign-in page, ID cards' },
  logo: { file: 'logo.png', label: 'Tall logo', use: 'Emails, receipts, certificates, letters, bottom of the website' },
  icon: { file: 'logo-icon.png', label: 'Symbol only', use: 'Browser tab, loading screen, round places on certificates' }
};

function own(shape) {
  const name = settings.get('brand')[shape];
  const p = name && path.join(UPLOADS, path.basename(name));
  return p && fs.existsSync(p) ? p : null;               // an upload lost in a move must not break a print
}
const file = shape => own(shape) || path.join(IMG, SHAPES[shape].file);

/* Answers for the four public file names, before the static folder does. */
const NAMES = { 'logo-lockup.png': 'lockup', 'logo.png': 'logo', 'logo-icon.png': 'icon', 'favicon.png': 'icon' };
function serve(req, res, next) {
  const shape = NAMES[req.params.name], p = shape && own(shape);
  if (!p) return next();
  res.set('Cache-Control', 'no-cache').sendFile(p);
}

/* A photograph (JPEG the browser made): the one on the donor certificate. */
async function savePhoto(key, data) {
  const name = await saveJpeg('brand-' + key, data);
  if (!name) return false;
  await settings.set('brand', { ...settings.get('brand'), [key]: name });
  return true;
}
/* Any photograph a browser made smaller: checked, kept in /uploads, its file name returned. */
async function saveJpeg(prefix, data) {
  const b = Buffer.from(String(data || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
  if (b.length < 2000 || b.length > 1500000 || b.readUInt32BE(0) >>> 8 !== 0xFFD8FF || b.readUInt16BE(b.length - 2) !== 0xFFD9) return null;
  try { require('pdfkit').prototype.openImage.call({ _imageRegistry: {} }, b); } catch (e) { return null; }
  const name = `${prefix}-${require('crypto').randomUUID()}.jpg`;
  await fs.promises.writeFile(path.join(UPLOADS, name), b);
  return name;
}

/* `data` is the PNG the browser made after trimming the empty border. */
async function save(shape, data) {
  const b = Buffer.from(String(data || '').replace(/^data:image\/png;base64,/, ''), 'base64');
  const png = b.length > 60 && b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && b.subarray(12, 16).toString() === 'IHDR';
  if (!png || b.length > 1500000) return false;
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  if (w < 40 || h < 40 || w > 1600 || h > 1600) return false;
  const name = `brand-${shape}-${Date.now()}.png`;
  await fs.promises.writeFile(path.join(UPLOADS, name), b);
  await settings.set('brand', { ...settings.get('brand'), [shape]: name });
  return true;
}
async function reset(shape) {
  const s = { ...settings.get('brand') };
  delete s[shape];
  await settings.set('brand', s);
}

module.exports = { SHAPES, own, file, serve, save, savePhoto, saveJpeg, reset };

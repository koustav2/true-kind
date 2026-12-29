/* The places on the map of India. The six that were drawn into the page before
   become the first rows, once; after that the office decides, and an empty list
   stays empty. */
'use strict';
const { Place } = require('../models');
const settings = require('./settings');
const KNOWN = require('./india-places');

const FIRST = ["Odisha","West Bengal*","Jharkhand*","Chhattisgarh*","Andhra Pradesh*","Maharashtra*"];
let filling = null;
function first() {
  if (settings.get('places').started) return null;
  return filling = filling || (async () => {
    if (!await Place.count()) for (const [i, name] of FIRST.entries()) {
      const [lat, lon] = KNOWN[name.replace('*', '')];
      await Place.create({ name, lat, lon, main: !i, note: i ? null : 'registered office' });
    }
    await settings.set('places', { started: true });
  })().finally(() => { filling = null; });
}
async function all(where) { await first(); return Place.findAll({ where, order: [['main', 'DESC'], ['id', 'ASC']] }); }

/* What the form sent, or { error }. Without a point on the map, a known name gives one. */
function read(b) {
  const one = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const name = one(b.name, 60), hit = Object.keys(KNOWN).find(k => k.toLowerCase() === name.toLowerCase());
  const num = v => one(v, 20) === '' ? NaN : Number(v);
  let lat = num(b.lat), lon = num(b.lon);
  if (!name) return { error: 'Type the name of the place.' };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) { if (!hit) return { error: 'Click on the map to show where ' + name + ' is.' }; [lat, lon] = KNOWN[hit]; }
  if (lat < 6 || lat > 38 || lon < 67 || lon > 98.5) return { error: 'That point is outside the map of India.' };
  return { name, note: one(b.note, 80) || null, lat, lon, main: b.main === 'on', visible: b.visible === 'on' };
}
module.exports = { all, read, KNOWN };

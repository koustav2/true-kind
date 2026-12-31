/* The places on the map of India. The six that were drawn into the page before
   become the first rows, once; after that the office decides, and an empty list
   stays empty. */
'use strict';
const { Place, PlaceDetail, sequelize } = require('../models');
const settings = require('./settings');
const KNOWN = require('./india-places');
const DISTRICTS = require('./india-districts');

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
/* What can be at a place. An older note stays as it was typed. */
const KINDS = ['Registered office', 'Head office', 'Branch office', 'Training centre', 'Project centre'];
const PARTS = ['state', 'district', 'address', 'phone'];
async function all(where) {
  await first();
  const [rows, more] = await Promise.all([Place.findAll({ where, order: [['main', 'DESC'], ['id', 'ASC']] }), PlaceDetail.findAll()]);
  const of = new Map(more.map(d => [d.placeId, d]));
  return rows.map(p => {
    const d = of.get(p.id) || {}, one = { id: p.id, name: p.name, note: p.note || '', lat: p.lat, lon: p.lon, main: p.main, visible: p.visible };
    for (const k of PARTS) one[k] = d[k] || '';
    return one;
  });
}
/* Returns false when the place to change is gone. */
function save(id, { area, ...place }) {
  return sequelize.transaction(async transaction => {
    let row = id ? await Place.findByPk(id, { transaction }) : null;
    if (id && !row) return false;
    if (row) await row.update(place, { transaction }); else row = await Place.create(place, { transaction });
    const [d] = await PlaceDetail.findOrCreate({ where: { placeId: row.id }, defaults: area, transaction });
    await d.update(area, { transaction });
    return true;
  });
}
async function remove(id) {
  const row = await Place.findByPk(id);
  if (row) await sequelize.transaction(async transaction => { await PlaceDetail.destroy({ where: { placeId: row.id }, transaction }); await row.destroy({ transaction }); });
  return row;
}

/* What the form sent, or { error }. Without a point on the map, the district, the
   state or a known name gives one. */
function read(b) {
  const one = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const state = one(b.state, 60), district = one(b.district, 60), name = one(b.name, 60) || district || state, hit = Object.keys(KNOWN).find(k => k.toLowerCase() === name.toLowerCase());
  const num = v => one(v, 20) === '' ? NaN : Number(v);
  let lat = num(b.lat), lon = num(b.lon);
  if (state && !Object.hasOwn(DISTRICTS, state)) return { error: 'Choose the state from the list.' };
  if (district && !(state && Object.hasOwn(DISTRICTS[state], district))) return { error: 'Choose a district of that state from the list.' };
  if (!name) return { error: 'Choose the state and district.' };
  const phone = one(b.phone, 20);
  if (phone && !/^[+\d][\d ()-]{6,}$/.test(phone)) return { error: 'The phone number is not written correctly.' };
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    const at = district ? DISTRICTS[state][district] : state ? KNOWN[state] : KNOWN[hit];
    if (!at) return { error: 'Click on the map to show where ' + name + ' is.' };
    [lat, lon] = at;
  }
  if (lat < 6 || lat > 38 || lon < 67 || lon > 98.5) return { error: 'That point is outside the map of India.' };
  return { name, note: one(b.note, 80) || null, lat, lon, main: b.main === 'on', visible: b.visible === 'on',
    area: { state: state || null, district: district || null, address: one(b.address, 200) || null, phone: phone || null } };
}
module.exports = { all, read, save, remove, KNOWN, DISTRICTS, KINDS };

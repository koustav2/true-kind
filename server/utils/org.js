/* ==========================================================================
   The Foundation's own details, as printed on receipts, certificates, letters
   and ID cards. config.js holds the starting values; what an administrator
   saves on the Foundation details screen is laid over them.

   config.org is changed IN PLACE, because the PDF code keeps a reference to it.
   ========================================================================== */
'use strict';

const config = require('../config');
const KEY = 'org';

const FIELDS = [
  { key: 'name', label: 'Foundation name', max: 80, required: true },
  { key: 'phone', label: 'Phone', max: 30, required: true },
  { key: 'email', label: 'Email', max: 120, required: true, type: 'email' },
  { key: 'address', label: 'Address', max: 160, required: true, wide: true },
  { key: 'regNo', label: 'Registration number', max: 40, required: true },
  { key: 'darpan', label: 'NGO Darpan ID', max: 40, required: true },
  { key: 'pan', label: 'PAN', max: 10, required: true },
  { key: 'signatory', label: 'Name of the person who signs', max: 60 },
  { key: 'signatoryRole', label: 'Their role', max: 60 }
];

async function load(SiteContent) {
  const row = await SiteContent.findOne({ where: { key: KEY } });
  for (const f of FIELDS) if (row && row.data && f.key in row.data) config.org[f.key] = row.data[f.key];
}

/* Returns the key of the first field that is wrong, or null once saved. */
async function save(SiteContent, body) {
  const data = {};
  for (const f of FIELDS) {
    data[f.key] = String(body[f.key] == null ? '' : body[f.key]).replace(/\s+/g, ' ').trim().slice(0, f.max);
    if (f.required && !data[f.key]) return f.key;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return 'email';
  data.pan = data.pan.toUpperCase();
  if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(data.pan)) return 'pan';
  const [row] = await SiteContent.findOrCreate({ where: { key: KEY }, defaults: { data } });
  row.data = data;
  await row.save();
  Object.assign(config.org, data);
  return null;
}

module.exports = { FIELDS, load, save };

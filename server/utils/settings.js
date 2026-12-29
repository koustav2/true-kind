/* ==========================================================================
   Office settings that must stay private: gateway keys, the mail password,
   the Facebook tokens.

   NOT in SiteContent, because /api/content/:key hands any SiteContent row to
   the public. The fields named in SECRET are also encrypted, so a copy of the
   database alone does not give the keys away. The key comes from
   SESSION_SECRET: if that is ever changed, the secrets have to be typed again.

   Read once at startup and kept in memory, so callers can use get() directly.
   ========================================================================== */
'use strict';

const crypto = require('crypto');
const { AppSetting } = require('../models');

const SECRET = {
  gateway: ['keySecret', 'webhookSecret'],
  mail: ['pass'],
  meta: ['appSecret', 'pageToken', 'verifyToken'],
  whatsapp: ['appSecret', 'token', 'verifyToken']
};
const cache = {};

const key = () => crypto.createHash('sha256').update('tk-settings|' + (process.env.SESSION_SECRET || 'dev-only-secret')).digest();

function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return 'v1:' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function open(sealed) {
  try {
    const b = Buffer.from(String(sealed).slice(3), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch (e) { return ''; }
}

async function load() {
  for (const row of await AppSetting.findAll()) {
    const data = { ...(row.data || {}) };
    for (const f of SECRET[row.key] || []) if (data[f]) data[f] = open(data[f]);
    cache[row.key] = data;
  }
}
const get = name => cache[name] || {};

async function set(name, data) {
  const stored = { ...data };
  for (const f of SECRET[name] || []) if (stored[f]) stored[f] = seal(stored[f]);
  const [row] = await AppSetting.findOrCreate({ where: { key: name }, defaults: { data: stored } });
  row.data = stored;
  await row.save();
  cache[name] = { ...data };
}

module.exports = { load, get, set };

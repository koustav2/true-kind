/* Facebook and Instagram lead ads. Meta calls our webhook with a lead's number;
   the name and phone are then fetched with the Page's own access token. */
'use strict';

const crypto = require('crypto');
const axios = require('axios');
const settings = require('./settings');

const GRAPH = 'https://graph.facebook.com/v23.0';

function call(method, path, params, s) {
  const appsecret_proof = crypto.createHmac('sha256', s.appSecret).update(s.pageToken).digest('hex');
  return axios({ method, url: GRAPH + path, timeout: 12000, params: { ...params, access_token: s.pageToken, appsecret_proof } }).then(r => r.data);
}
/* Never the axios error itself: its text can carry the token. */
function reason(e) {
  const m = e.response && e.response.data && e.response.data.error;
  return m ? 'Facebook said: ' + String(m.message).slice(0, 250) : 'Facebook could not be reached. Try again in a minute.';
}

/* Check the token and ask Facebook to send this Page's leads here. */
async function connect(s) {
  try {
    const page = await call('get', '/me', { fields: 'id,name' }, s);
    await call('post', `/${page.id}/subscribed_apps`, { subscribed_fields: 'leadgen' }, s);
    return { page };
  } catch (e) { return { error: reason(e) }; }
}

function signed(raw, header) {
  const { appSecret } = settings.get('meta');
  if (!appSecret || typeof header !== 'string') return false;
  const want = 'sha256=' + crypto.createHmac('sha256', appSecret).update(raw).digest('hex');
  return want.length === header.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(header));
}

async function fetchLead(id) {
  let d;
  try { d = await call('get', '/' + encodeURIComponent(id), { fields: 'id,platform,campaign_name,ad_name,field_data' }, settings.get('meta')); }
  catch (e) { throw new Error(reason(e)); }
  const f = {};
  for (const x of d.field_data || []) f[String(x.name).toLowerCase()] = (x.values || [])[0];
  const like = re => { const k = Object.keys(f).find(n => re.test(n)); return k && f[k]; };
  return {
    externalId: String(d.id), source: d.platform === 'ig' ? 'instagram' : 'facebook', campaign: d.campaign_name || d.ad_name,
    name: f.full_name || [f.first_name, f.last_name].filter(Boolean).join(' ') || like(/name/),
    phone: f.phone_number || like(/phone|mobile|whatsapp/), email: f.email || like(/email/), city: f.city || like(/city/)
  };
}

module.exports = { connect, signed, fetchLead };

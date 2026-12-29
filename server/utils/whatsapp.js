/* WhatsApp Business (Meta's Cloud API). Messages people write to the
   Foundation's number become leads; the office can answer from the lead's page.

   Meta's rule: free words may be sent only within 24 hours of the person's
   last message. After that only a template Meta has approved goes through. */
'use strict';

const crypto = require('crypto');
const axios = require('axios');
const settings = require('./settings');
const { Lead, LeadActivity, WhatsAppMessage } = require('../models');

const GRAPH = 'https://graph.facebook.com/v23.0';
const DAY = 864e5;
const conf = () => settings.get('whatsapp');
const ready = () => !!(conf().token && conf().phoneId && conf().number);

function call(method, path, params, body, s) {
  const appsecret_proof = crypto.createHmac('sha256', s.appSecret).update(s.token).digest('hex');
  return axios({ method, url: GRAPH + path, timeout: 12000, params: { ...params, appsecret_proof }, data: body,
    headers: { Authorization: 'Bearer ' + s.token } }).then(r => r.data);
}
/* Never the axios error itself: its text can carry the token. */
function reason(e) {
  const m = e.response && e.response.data && e.response.data.error;
  if (!m) return 'WhatsApp could not be reached. Try again in a minute.';
  if (m.code === 131047) return 'More than 24 hours have passed since this person wrote, so WhatsApp needs an approved template.';
  return 'WhatsApp said: ' + String((m.error_data && m.error_data.details) || m.message).slice(0, 250);
}

/* Approved templates that need nothing, or only the person's name. */
async function templates(s) {
  const d = await call('get', `/${s.accountId}/message_templates`, { fields: 'name,language,status,components', limit: 100 }, undefined, s);
  return (d.data || []).filter(t => t.status === 'APPROVED').map(t => {
    const parts = t.components || [], body = parts.find(c => c.type === 'BODY'), text = body && body.text || '';
    const vars = text.match(/\{\{\s*[^}]+\}\}/g) || [];
    const other = parts.some(c => c.type !== 'BODY' && (/\{\{/.test(JSON.stringify(c)) || (c.format && c.format !== 'TEXT')));
    return { name: t.name, language: t.language, text, vars: vars.length, key: vars[0] ? vars[0].replace(/[{}\s]/g, '') : '', other };
  }).filter(t => t.text && t.vars <= 1 && !t.other).map(({ other, ...t }) => t).slice(0, 40);
}

/* Check the keys and ask WhatsApp to send this account's messages here. */
async function connect(s) {
  try {
    const p = await call('get', '/' + encodeURIComponent(s.phoneId), { fields: 'display_phone_number,verified_name' }, undefined, s);
    await call('post', `/${encodeURIComponent(s.accountId)}/subscribed_apps`, {}, undefined, s);
    return { number: p.display_phone_number, name: p.verified_name, templates: await templates(s) };
  } catch (e) { return { error: reason(e) }; }
}

function signed(raw, header) {
  const { appSecret } = conf();
  if (!appSecret || typeof header !== 'string') return false;
  const want = 'sha256=' + crypto.createHmac('sha256', appSecret).update(raw).digest('hex');
  return want.length === header.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(header));
}

const KINDS = { image: 'Photo', video: 'Video', audio: 'Voice message', document: 'Document', sticker: 'Sticker', location: 'Location', contacts: 'Contact card' };
function words(m) {
  if (m.type === 'text') return m.text && m.text.body || '';
  if (m.type === 'button') return m.button && m.button.text || '';
  if (m.type === 'interactive') { const i = m.interactive || {}, r = i.button_reply || i.list_reply; return r ? r.title : ''; }
  if (m.type === 'reaction') return m.reaction && m.reaction.emoji || '';
  const part = m[m.type] || {};
  return `[${KINDS[m.type] || 'Message'}: open WhatsApp to see it]` + (part.caption ? ' ' + part.caption : '');
}

/* One delivery from WhatsApp: new messages, and ticks for the ones we sent. */
async function receive(body) {
  const L = require('./leads');
  for (const entry of body.entry || []) for (const c of entry.changes || []) {
    if (c.field !== 'messages' || !c.value) continue;
    const v = c.value;
    if (v.metadata && String(v.metadata.phone_number_id) !== String(conf().phoneId)) continue;      // another number of the same account
    for (const m of v.messages || []) {
      if (!m.id || await WhatsAppMessage.findOne({ where: { waId: m.id } })) continue;               // WhatsApp repeats a delivery it is unsure of
      if (!m.from) throw new Error('Somebody who hides their phone number wrote. Read the message in WhatsApp itself.');
      const who = (v.contacts || []).find(x => x.wa_id === m.from) || (v.contacts || [])[0];
      const text = String(words(m)).slice(0, 4000), at = new Date(Number(m.timestamp) * 1000 || Date.now());
      await L.add({ phone: '+' + m.from, name: who && who.profile && who.profile.name, source: 'whatsapp' });
      const lead = await Lead.findOne({ where: { phoneKey: L.phoneKey(m.from) } });
      await WhatsAppMessage.create({ leadId: lead.id, waId: m.id, direction: 'in', text, sentAt: at });
      if (/^\s*(stop|unsubscribe)\s*[.!]?\s*$/i.test(text)) {
        await lead.update({ status: 'notinterested', nextCallOn: null, nextCallAt: null });
        await LeadActivity.create({ leadId: lead.id, kind: 'note', text: 'Wrote STOP on WhatsApp. Do not write or call again.' });
      } else await L.wake(lead);
    }
    const order = ['sent', 'delivered', 'read'];
    for (const s of v.statuses || []) {
      const row = await WhatsAppMessage.findOne({ where: { waId: s.id } });
      if (!row || (s.status !== 'failed' && order.indexOf(s.status) <= order.indexOf(row.status))) continue;   // ticks can come out of order
      const err = (s.errors || [])[0];
      await row.update({ status: s.status, error: err ? String((err.error_data && err.error_data.details) || err.title || '').slice(0, 250) : null });
    }
  }
}

/* May free words be sent to this lead now? Gives the time it ends, or null. */
async function openUntil(leadId) {
  const last = await WhatsAppMessage.findOne({ where: { leadId, direction: 'in' }, order: [['sentAt', 'DESC']] });
  const end = last && last.sentAt.getTime() + DAY;
  return end > Date.now() ? new Date(end) : null;
}

/* Returns an error text, or null when WhatsApp took the message. */
async function send(lead, { text, template }, userId) {
  const s = conf(), to = require('./leads').wa(lead.phone), t = template && (s.templates || []).find(x => x.name + '|' + x.language === template);
  if (!ready()) return 'WhatsApp is not connected yet.';
  const body = { messaging_product: 'whatsapp', recipient_type: 'individual', to };
  if (t) {
    const first = { type: 'text', text: lead.name, ...(t.key && !/^\d+$/.test(t.key) ? { parameter_name: t.key } : {}) };
    Object.assign(body, { type: 'template', template: { name: t.name, language: { code: t.language }, ...(t.vars ? { components: [{ type: 'body', parameters: [first] }] } : {}) } });
    text = t.text.replace(/\{\{\s*[^}]+\}\}/, () => lead.name);
  } else if (template) return 'This template is no longer there. Choose another.';
  else {
    text = String(text || '').replace(/\r/g, '').trim().slice(0, 4000);
    if (!text) return 'Write a message first.';
    if (!await openUntil(lead.id)) return 'More than 24 hours have passed since this person wrote, so WhatsApp needs an approved template.';
    Object.assign(body, { type: 'text', text: { preview_url: true, body: text } });
  }
  try {
    const r = await call('post', `/${s.phoneId}/messages`, {}, body, s);
    await WhatsAppMessage.create({ leadId: lead.id, waId: r.messages && r.messages[0] && r.messages[0].id || null, direction: 'out', text, status: 'sent', userId, sentAt: new Date() });
    return null;
  } catch (e) { return reason(e); }
}

module.exports = { conf, ready, connect, signed, receive, openUntil, send, templates, reason };

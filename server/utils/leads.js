/* ==========================================================================
   Donation leads: people who filled in a form on a Facebook or Instagram ad or
   on our own website, wrote on WhatsApp, or were added by hand, and are to be
   called and asked for a donation.
   ========================================================================== */
'use strict';

const { Op } = require('sequelize');
const { Lead, LeadActivity } = require('../models');

const STATUSES = {
  new: 'New', callback: 'Call again', interested: 'Interested', promised: 'Promised to donate',
  donated: 'Donated', notinterested: 'Not interested', wrong: 'Wrong number'
};
const OPEN = ['callback', 'interested', 'promised'];                 // still to be called
const OUTCOMES = { spoke: 'Spoke', noanswer: 'No answer', busy: 'Busy', off: 'Switched off', wrong: 'Wrong number' };
const SOURCES = { website: 'Website', facebook: 'Facebook', instagram: 'Instagram', whatsapp: 'WhatsApp', import: 'Imported list', manual: 'Added by hand' };

/* Callers work in India whatever clock the server runs on. */
const today = (plus = 0) => new Date(Date.now() + plus * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const phoneKey = p => String(p || '').replace(/\D/g, '').slice(-10);
const wa = p => { const d = String(p || '').replace(/\D/g, '').replace(/^0+/, ''); return d.length === 10 ? '91' + d : d; };
const one = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

const dueWhere = () => ({ [Op.or]: [{ status: 'new' }, { status: OPEN, nextCallOn: { [Op.lte]: today() } }, { status: OPEN, nextCallOn: null }] });

/* Add one lead, or recognise it. Returns 'added', 'again' or 'bad'.
   A person who fills in a new ad form is asking to be called, so a closed lead
   opens again. A repeat in an imported list changes nothing. */
async function add(raw, { userId = null, reopen = false } = {}) {
  let phone = one(raw.phone, 30).replace(/^p:/i, ''), key = phoneKey(phone);
  const email = one(raw.email, 160).toLowerCase();
  // The contact form does not insist on a phone number: that person can be written to.
  if (key.length < 7) { if (raw.source !== 'website' || !email) return 'bad'; phone = key = ''; }
  const externalId = one(raw.externalId, 60).replace(/^l:/i, '') || null;
  if (externalId && await Lead.findOne({ where: { externalId } })) return 'again';
  const source = SOURCES[raw.source] ? raw.source : 'manual';
  const old = await Lead.findOne({ where: key ? { phoneKey: key } : { email } });
  if (old && source === 'website') {
    if (reopen) {
      await LeadActivity.create({ leadId: old.id, kind: 'added', text: `Filled in a form on our website: ${one(raw.campaign, 120)}.` + (raw.note ? ' ' + one(raw.note, 1000) : '') });
      await wake(old);
    }
    return 'again';
  }
  if (old) {
    if (reopen) {
      await old.update({ externalId: externalId || old.externalId, ...(['donated', 'notinterested', 'wrong'].includes(old.status) ? { status: 'new', nextCallOn: null, nextCallAt: null } : {}) });
      await LeadActivity.create({ leadId: old.id, kind: 'added', text: `Filled in the ${SOURCES[source]} form again${raw.campaign ? ': ' + one(raw.campaign, 120) : ''}.` });
    }
    return 'again';
  }
  const lead = await Lead.create({ phone, phoneKey: key, externalId, source,
    name: one(raw.name, 120) || 'Name not given', email: email || null, city: one(raw.city, 80) || null,
    campaign: one(raw.campaign, 160) || null, assignedTo: raw.assignedTo || null, ...(raw.at ? { createdAt: raw.at } : {}) });
  await LeadActivity.create({ leadId: lead.id, userId, kind: 'added', text: (source === 'website' ? 'Filled in a form on our website: ' + one(raw.campaign, 120) : 'Added from ' + SOURCES[source]) + '.' });
  if (raw.note) await LeadActivity.create({ leadId: lead.id, userId, kind: 'note', text: one(raw.note, 1000) });
  return 'added';
}

/* Somebody we know got in touch again: put them on today's list. A donor stays
   a donor. */
async function wake(lead) {
  if (['notinterested', 'wrong'].includes(lead.status)) await lead.update({ status: 'callback', nextCallOn: today(), nextCallAt: null });
  else if (OPEN.includes(lead.status) && lead.nextCallOn > today()) await lead.update({ nextCallOn: today() });
}

/* The website's own forms. The form itself is already saved when this runs, so
   a problem here is written to the log and never shown to the visitor. */
const FORMS = { volunteer: 'Volunteer form', contact: 'Contact form', signup: 'Create account form' };
function fromForm(kind, r) {
  const note = kind === 'volunteer' ? [r.type, r.interests && 'Interested in: ' + r.interests, r.message] : kind === 'contact' ? [r.subject, r.message] : [];
  return { source: 'website', campaign: FORMS[kind], name: r.name, email: r.email, phone: r.phone, city: r.city, note: note.filter(Boolean).join('. '), at: r.createdAt };
}
async function website(kind, r) {
  try { return await add(fromForm(kind, r), { reopen: true }); }
  catch (e) { console.error('Lead from the website form was not saved:', e.message); }
}
/* Everybody who filled in a form before the leads list knew about forms. */
async function websiteBefore() {
  const { Volunteer, Enquiry, User } = require('../models'), n = { added: 0, again: 0, bad: 0 };
  for (const [kind, rows] of [['volunteer', await Volunteer.findAll()], ['contact', await Enquiry.findAll()], ['signup', await User.findAll({ where: { role: 'member' } })]])
    for (const r of rows) n[await add(fromForm(kind, r.get ? r.get() : r))]++;
  return n;
}

/* The list Facebook gives you to download: comma or tab separated, quoted. */
function parseSheet(text) {
  const t = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = t.split('\n', 1)[0];
  const sep = ['\t', ';', ','].map(s => [s, first.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) { if (ch === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell); rows.push(row);
  const full = rows.filter(r => r.some(c => c.trim()));
  if (full.length < 2) return [];
  const heads = full[0].map(h => h.toLowerCase().replace(/[^a-z]+/g, ' ').trim());
  const col = (...names) => heads.findIndex(h => names.includes(h));
  const at = {
    name: col('full name', 'name', 'donor name', 'your name'), first: col('first name'), last: col('last name'),
    phone: col('phone number', 'phone', 'mobile', 'mobile number', 'contact', 'contact number', 'whatsapp number', 'work phone number'),
    email: col('email', 'email address', 'e mail', 'work email'), city: col('city', 'location', 'place'),
    campaign: col('campaign name', 'campaign', 'ad name', 'form name'), platform: col('platform', 'source'), externalId: col('id', 'lead id'), note: col('note', 'notes', 'remark', 'remarks')
  };
  if (at.phone < 0) return null;
  const pick = (r, k) => at[k] < 0 ? '' : (r[at[k]] || '').trim();
  return full.slice(1).map(r => ({
    name: pick(r, 'name') || [pick(r, 'first'), pick(r, 'last')].filter(Boolean).join(' '),
    phone: pick(r, 'phone'), email: pick(r, 'email'), city: pick(r, 'city'), campaign: pick(r, 'campaign'), note: pick(r, 'note'),
    // Only a real Facebook export has these numbers; "1, 2, 3" in a hand-made list is not one.
    externalId: /^(l:)?\d{9,}$/.test(pick(r, 'externalId')) ? pick(r, 'externalId') : '',
    source: /^(ig|instagram)$/i.test(pick(r, 'platform')) ? 'instagram' : /^(fb|facebook)$/i.test(pick(r, 'platform')) ? 'facebook' : 'import'
  }));
}

module.exports = { STATUSES, OPEN, OUTCOMES, SOURCES, today, phoneKey, wa, one, dueWhere, add, wake, website, websiteBefore, parseSheet };

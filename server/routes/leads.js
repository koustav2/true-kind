/* Donation leads: the calling list, each lead's page, results, and where leads
   come from. Mounted inside routes/admin.js, behind its guards. */
'use strict';

const router = require('express').Router();
const crypto = require('crypto');
const { Op } = require('sequelize');
const L = require('../utils/leads');
const reportFilter = require('../utils/report-filter');
const meta = require('../utils/meta');
const whatsapp = require('../utils/whatsapp');
const settings = require('../utils/settings');
const { adminOnly } = require('../middleware/auth');
const { LANGS, wordsFor } = require('../utils/lead-words');
const { origin } = require('../utils/verify');
const { makeLink, linkUrl } = require('./giving');
const { Lead, LeadActivity, DonationLink, DonationMeta, Donation, User, ManagerAccess, WhatsAppMessage } = require('../models');

const A = '/portal/admin/leads';

const id = req => (/^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : 0);
const run = fn => (req, res, next) => fn(req, res, next).catch(next);

/* Everybody who can make calls: admins, and managers holding this section. */
async function callers() {
  const grants = (await ManagerAccess.findAll({ where: { active: true } })).filter(g => (g.sections || []).includes('leads')).map(g => g.userId);
  return User.findAll({ where: { [Op.or]: [{ role: 'admin' }, { id: grants }] }, attributes: ['id', 'name'], order: [['name', 'ASC']] });
}
const base = async () => ({ L, callers: await callers() });
const mineWhere = req => req.query.who === 'me' ? { assignedTo: req.session.userId } : {};
const page = (req, path) => A + path + (req.body.who === 'me' ? (path.includes('?') ? '&' : '?') + 'who=me' : '');

/* New leads first, because an ad lead cools within hours; then calls promised
   for today or earlier. */
async function queue(where = {}) {
  const [fresh, again] = await Promise.all([
    Lead.findAll({ where: { status: 'new', ...where }, order: [['createdAt', 'DESC']], limit: 100 }),
    Lead.findAll({ where: { [Op.and]: [where, { status: L.OPEN }, { [Op.or]: [{ nextCallOn: { [Op.lte]: L.today() } }, { nextCallOn: null }] }] },
      order: [['nextCallOn', 'ASC'], ['nextCallAt', 'ASC']], limit: 100 })
  ]);
  return { fresh, again };
}

router.get('/leads', run(async (req, res) => {
  const later = await Lead.count({ where: { status: L.OPEN, nextCallOn: { [Op.gt]: L.today() }, ...mineWhere(req) } });
  const total = await Lead.count();
  res.render('admin/leads-today', { title: 'Calls to make', ...await base(), ...await queue(mineWhere(req)), later, total,
    who: req.query.who === 'me' ? 'me' : '', done: req.query.done === '1' });
}));

router.get('/leads/all', run(async (req, res) => {
  const status = L.STATUSES[req.query.status] ? req.query.status : '', source = L.SOURCES[req.query.source] ? req.query.source : '';
  const q = L.one(req.query.q, 60), where = { ...mineWhere(req) };
  if (status) where.status = status;
  if (source) where.source = source;
  if (q) where[Op.or] = ['name', 'phone', 'email', 'campaign'].map(f => ({ [f]: { [Op.like]: `%${q}%` } }));
  const { status: _, ...others } = where;             // each status with the other filters kept
  const [{ rows, count }, tally] = await Promise.all([
    Lead.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit: 200 }),
    Lead.count({ where: others, group: ['status'] })
  ]);
  const counts = Object.fromEntries(tally.map(t => [t.status, Number(t.count)]));
  res.render('admin/leads-all', { title: 'All leads', ...await base(), rows, count, counts, status, source, q, who: req.query.who === 'me' ? 'me' : '' });
}));

/* Which ad brings donors, not only leads. */
router.get('/leads/results', run(async (req, res) => {
  const filter = await reportFilter.read('leadresults', req.query), { source, campaign } = filter.v;
  const [leads, metas] = await Promise.all([
    Lead.findAll({ where: { ...filter.where('createdAt'), ...(source && { source }), ...(campaign && { campaign }) }, attributes: ['id', 'source', 'campaign', 'status', 'calls'] }),
    DonationMeta.findAll({ where: { leadId: { [Op.ne]: null } } })
  ]);
  const paid = metas.length ? await Donation.findAll({ where: { id: metas.map(m => m.donationId), status: 'paid' }, attributes: ['id', 'amount'] }) : [];
  const amount = {}, asked = new Set(leads.map(l => l.id));
  metas.filter(m => asked.has(m.leadId)).forEach(m => { const d = paid.find(x => x.id === m.donationId); if (d) amount[m.leadId] = (amount[m.leadId] || 0) + d.amount; });
  const groups = new Map();
  leads.forEach(l => {
    const k = l.source + '|' + (l.campaign || ''), g = groups.get(k) || { source: l.source, campaign: l.campaign, n: 0, called: 0, donated: 0, sum: 0 };
    g.n++; if (l.calls) g.called++; if (l.status === 'donated') g.donated++; g.sum += amount[l.id] || 0; groups.set(k, g);
  });
  res.render('admin/leads-results', { title: 'Lead results', L, filter, any: await Lead.count(), total: leads.length, called: leads.filter(l => l.calls).length,
    byStatus: Object.keys(L.STATUSES).map(k => [k, leads.filter(l => l.status === k).length]),
    sum: Object.values(amount).reduce((a, b) => a + b, 0), groups: [...groups.values()].sort((a, b) => b.sum - a.sum || b.n - a.n) });
}));

router.get('/leads/add', run(async (req, res) => {
  const n = k => (/^\d{1,6}$/.test(req.query[k] || '') ? Number(req.query[k]) : 0);
  res.render('admin/leads-add', { title: 'Add leads', ...await base(),
    result: req.query.added !== undefined ? { added: n('added'), again: n('again'), bad: n('bad') } : null,
    error: ['phone', 'columns', 'empty'].includes(req.query.error) ? req.query.error : null });
}));
async function caller(v) { return (await callers()).some(c => String(c.id) === String(v)) ? Number(v) : null; }
router.post('/leads', run(async (req, res) => {
  const b = req.body, r = await L.add({ ...b, source: 'manual', externalId: '', assignedTo: await caller(b.assignedTo) }, { userId: req.session.userId });
  if (r === 'bad') return res.redirect(A + '/add?error=phone');
  const l = await Lead.findOne({ where: { phoneKey: L.phoneKey(b.phone) } });
  res.redirect(`${A}/${l.id}?m=${r}`);
}));
/* People who used the website's forms before they came here by themselves. */
router.post('/leads/website', run(async (req, res) => {
  const n = await L.websiteBefore();
  res.redirect(`${A}/add?added=${n.added}&again=${n.again}&bad=${n.bad}`);
}));
router.post('/leads/import', run(async (req, res) => {
  const rows = L.parseSheet(req.body.sheet);
  if (!rows) return res.redirect(A + '/add?error=columns');
  if (!rows.length) return res.redirect(A + '/add?error=empty');
  const list = await callers(), share = req.body.assignedTo === 'share', to = share ? null : await caller(req.body.assignedTo);
  const n = { added: 0, again: 0, bad: 0 };
  for (const r of rows.slice(0, 5000)) n[await L.add({ ...r, assignedTo: share ? list[n.added % list.length].id : to }, { userId: req.session.userId })]++;
  res.redirect(`${A}/add?added=${n.added}&again=${n.again}&bad=${n.bad}`);
}));

/* ---- Facebook and Instagram --------------------------------------------- */
router.get('/leads/connect', adminOnly, run(async (req, res) => {
  let s = settings.get('meta');
  if (!s.verifyToken) { s = { ...s, verifyToken: crypto.randomBytes(12).toString('hex') }; await settings.set('meta', s); }
  const notice = req.session.metaNotice; delete req.session.metaNotice;
  res.render('admin/leads-connect', { title: 'Facebook and Instagram', s: { page: s.pageName, verifyToken: s.verifyToken, hasSecret: !!s.appSecret, hasToken: !!s.pageToken },
    problem: s.problem || null, hook: origin() + '/portal/hooks/facebook', langs: LANGS.map(g => ({ ...g, script: s[g.field] || g.script })), notice: notice || null,
    last: await Lead.findOne({ where: { source: ['facebook', 'instagram'], externalId: { [Op.ne]: null } }, order: [['createdAt', 'DESC']] }) });
}));
const spoken = (langs, value) => Object.fromEntries(langs.map(g => [g.field, value(g)]));
router.post('/leads/connect', adminOnly, run(async (req, res) => {
  const s = settings.get('meta'), b = req.body;
  const say = (ok, text) => { req.session.metaNotice = { ok, text }; res.redirect(A + '/connect'); };
  if (b.do === 'script') {
    await settings.set('meta', { ...s, ...spoken(LANGS, g => (b[g.field] === undefined ? s[g.field] : String(b[g.field]).replace(/\r/g, '').trim().slice(0, 3000))) });
    return say(true, 'The words for the call are saved.');
  }
  if (b.do === 'remove') {
    await settings.set('meta', { verifyToken: s.verifyToken, ...spoken(LANGS, g => s[g.field]) });
    return say(true, 'Disconnected. New leads will no longer arrive by themselves.');
  }
  const next = { ...s, appSecret: L.one(b.appSecret, 120) || s.appSecret, pageToken: L.one(b.pageToken, 600) || s.pageToken };
  if (!next.appSecret || !next.pageToken) return say(false, 'Enter both the App secret and the Page access token.');
  const r = await meta.connect(next);
  if (r.error) return say(false, r.error + ' Nothing was saved.');
  await settings.set('meta', { ...next, pageName: r.page.name, problem: null });
  say(true, `Connected to ${r.page.name}. New leads will arrive here by themselves.`);
}));

/* ---- WhatsApp Business ---------------------------------------------------- */
router.get('/leads/whatsapp', adminOnly, run(async (req, res) => {
  let s = whatsapp.conf();
  if (!s.verifyToken) { s = { ...s, verifyToken: crypto.randomBytes(12).toString('hex') }; await settings.set('whatsapp', s); }
  const notice = req.session.waNotice; delete req.session.waNotice;
  const last = await WhatsAppMessage.findOne({ where: { direction: 'in' }, order: [['sentAt', 'DESC']] });
  res.render('admin/leads-whatsapp', { title: 'WhatsApp Business', notice: notice || null, problem: s.problem || null, hook: origin() + '/portal/hooks/whatsapp', last,
    s: { number: s.number, name: s.name, phoneId: s.phoneId, accountId: s.accountId, verifyToken: s.verifyToken, hasSecret: !!s.appSecret, hasToken: !!s.token, templates: s.templates || [] } });
}));
router.post('/leads/whatsapp', adminOnly, run(async (req, res) => {
  const s = whatsapp.conf(), b = req.body;
  const say = (ok, text) => { req.session.waNotice = { ok, text }; res.redirect(A + '/whatsapp'); };
  if (b.do === 'remove') { await settings.set('whatsapp', { verifyToken: s.verifyToken }); return say(true, 'Disconnected. Messages will no longer arrive here.'); }
  const next = b.do === 'templates' ? s : { ...s, phoneId: L.one(b.phoneId, 40), accountId: L.one(b.accountId, 40), appSecret: L.one(b.appSecret, 120) || s.appSecret, token: L.one(b.token, 600) || s.token };
  if (!/^\d{6,}$/.test(next.phoneId || '') || !/^\d{6,}$/.test(next.accountId || '')) return say(false, 'The Phone number ID and the WhatsApp Business Account ID are numbers. Copy both from API Setup. The phone number itself does not work here.');
  if (!next.appSecret || !next.token) return say(false, 'Enter both the App secret and the access token.');
  const r = await whatsapp.connect(next);
  if (r.error) return say(false, r.error + ' Nothing was saved.');
  await settings.set('whatsapp', { ...next, ...r, problem: null });
  say(true, b.do === 'templates' ? `${r.templates.length} approved template${r.templates.length === 1 ? '' : 's'} can be used here.` : `Connected to ${r.name || 'WhatsApp'}, ${r.number}. New messages will arrive here by themselves.`);
}));

/* ---- one lead ------------------------------------------------------------ */
router.get('/leads/:id', run(async (req, res) => {
  const lead = await Lead.findByPk(id(req));
  if (!lead) return res.status(404).render('error', { title: 'Not found', message: 'This lead does not exist.' });
  const [log, links, chat, waOpen] = await Promise.all([
    LeadActivity.findAll({ where: { leadId: lead.id }, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: 100 }),
    DonationLink.findAll({ where: { leadId: lead.id, active: true }, order: [['createdAt', 'DESC']], limit: 3 }),
    WhatsAppMessage.findAll({ where: { leadId: lead.id }, order: [['sentAt', 'DESC'], ['id', 'DESC']], limit: 60 }), whatsapp.openUntil(lead.id)
  ]);
  const waError = req.session.waError; delete req.session.waError;
  const people = await User.findAll({ where: { id: [...new Set(log.map(a => a.userId).filter(Boolean))] }, attributes: ['id', 'name'] });
  const langs = wordsFor(lead, ['facebook', 'instagram'].includes(lead.source) ? L.SOURCES[lead.source] : '', settings.get('meta'), links[0], links[0] && linkUrl(links[0]));
  res.render('admin/lead', { title: lead.name, ...await base(), lead, log, people, langs, links, linkUrl, chat: chat.reverse(), waOpen, waError: waError || null, waReady: whatsapp.ready(), templates: whatsapp.conf().templates || [], who: req.query.who === 'me' ? 'me' : '',
    m: ['added', 'again', 'saved', 'link', 'outcome', 'amount', 'wa'].includes(req.query.m) ? req.query.m : null });
}));

router.post('/leads/:id/call', run(async (req, res) => {
  const lead = await Lead.findByPk(id(req)), b = req.body;
  if (!lead) return res.redirect(A);
  if (!L.OUTCOMES[b.outcome]) return res.redirect(page(req, `/${lead.id}?m=outcome`));
  const reached = b.outcome === 'spoke';
  let status = b.outcome === 'wrong' ? 'wrong' : reached && L.STATUSES[b.status] && b.status !== 'new' ? b.status : lead.status === 'new' || reached ? 'callback' : lead.status;
  const open = L.OPEN.includes(status), date = /^\d{4}-\d{2}-\d{2}$/.test(b.nextCallOn || '') && !isNaN(new Date(b.nextCallOn)) && b.nextCallOn >= L.today() ? b.nextCallOn : null;
  const rupees = Number(L.one(b.promised, 12));
  const next = open ? date || L.today(1) : null;         // never let an open lead drop off the list
  await lead.update({ status, nextCallOn: next, nextCallAt: open && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.nextCallAt || '') ? b.nextCallAt : null,
    promised: rupees >= 1 && rupees <= 1e7 ? Math.round(rupees * 100) : lead.promised,
    calls: lead.calls + 1, lastCallAt: new Date(), assignedTo: lead.assignedTo || req.session.userId });
  await LeadActivity.create({ leadId: lead.id, userId: req.session.userId, kind: 'call',
    text: [L.OUTCOMES[b.outcome] + '.', 'Status: ' + L.STATUSES[status] + '.', next ? 'Next call: ' + next + '.' : '',
      reached && rupees >= 1 ? `Promised ₹${rupees.toLocaleString('en-IN')}.` : '', String(b.note || '').trim().slice(0, 1500)].filter(Boolean).join(' ') });
  if (b.then !== 'next') return res.redirect(page(req, `/${lead.id}?m=saved`));
  const q = await queue(b.who === 'me' ? { assignedTo: req.session.userId } : {});
  const after = [...q.fresh, ...q.again].find(l => l.id !== lead.id);
  res.redirect(after ? page(req, '/' + after.id) : page(req, '?done=1'));
}));

router.post('/leads/:id/update', run(async (req, res) => {
  const lead = await Lead.findByPk(id(req)), b = req.body;
  if (!lead) return res.redirect(A);
  const change = {};
  if (b.assignedTo !== undefined) change.assignedTo = await caller(b.assignedTo);
  if (L.STATUSES[b.status] && b.status !== lead.status) {
    change.status = b.status;
    Object.assign(change, L.OPEN.includes(b.status) ? { nextCallOn: lead.nextCallOn || L.today(1) } : { nextCallOn: null, nextCallAt: null });
    await LeadActivity.create({ leadId: lead.id, userId: req.session.userId, kind: 'note', text: `Status changed to ${L.STATUSES[b.status]}.` });
  }
  const note = String(b.note || '').trim().slice(0, 1500);
  if (note) await LeadActivity.create({ leadId: lead.id, userId: req.session.userId, kind: 'note', text: note });
  await lead.update(change);
  res.redirect(page(req, `/${lead.id}?m=saved`));
}));

router.post('/leads/:id/whatsapp', run(async (req, res) => {
  const lead = await Lead.findByPk(id(req));
  if (!lead) return res.redirect(A);
  const problem = lead.phone ? await whatsapp.send(lead, { text: req.body.text, template: req.body.template }, req.session.userId) : 'There is no phone number for this person.';
  if (problem) req.session.waError = { problem, text: String(req.body.text || '').slice(0, 4000) };
  res.redirect(page(req, `/${lead.id}${problem ? '' : '?m=wa'}`) + '#chat');
}));

/* A donation link for this person: when they pay, the lead closes by itself. */
router.post('/leads/:id/link', run(async (req, res) => {
  const lead = await Lead.findByPk(id(req));
  if (!lead) return res.redirect(A);
  const l = await makeLink({ title: 'Support our work', amount: req.body.amount }, { leadId: lead.id, createdBy: req.session.userId });
  if (typeof l === 'string') return res.redirect(page(req, `/${lead.id}?m=amount`));
  await LeadActivity.create({ leadId: lead.id, userId: req.session.userId, kind: 'link', text: `Donation link made${l.amount ? ' for ₹' + (l.amount / 100).toLocaleString('en-IN') : ''}.` });
  res.redirect(page(req, `/${lead.id}?m=link`));
}));

module.exports = router;

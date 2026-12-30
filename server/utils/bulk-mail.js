/* ==========================================================================
   One email to many people at once, from the Notices screen.

   Everybody gets a message of their own, with their own name and only their own
   address on it. One message with a long BCC list could not carry names, and
   mail providers treat it as spam sooner.

   The list is fixed when the office presses Send (MailRun.people) and each
   result is written to MailLog, so a run that stops half way, for a password, a
   daily limit or a restart, can go on later with only those who are left.
   ========================================================================== */
'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const mailer = require('./mailer');
const form10ac = require('./form10ac');
const { origin } = require('./verify');
const { User, UserAccess, Donation, MailLog, MailRun, MailStop } = require('../models');

const EMAIL = /^[^\s@<>",;:()\\]+@[^\s@<>",;:()\\]+\.[^\s@<>",;:()\\]{2,}$/;
const GROUPS = { donors: 'Donors', members: 'Paid members', guests: 'Registered, fee not paid' };
/* Kept as one more word in MailRun.groups: this run carries Form 10AC. */
const WITH_FORM = 'form10ac';
const GAP = Number(process.env.BULK_MAIL_GAP_MS) || 1000;     // a pause between two emails
const QUIET = 3 * 60e3;                                        // no sign of life for this long: the run was cut off
const wait = ms => new Promise(r => setTimeout(r, ms));
const low = e => String(e || '').trim().toLowerCase();

/* ---- who ---------------------------------------------------------------- */
/* Each group as email -> name, without blocked accounts and without people who
   asked for no more of these emails. */
async function lists() {
  const [users, blocks, gifts, stops] = await Promise.all([
    User.findAll({ attributes: ['id', 'name', 'email', 'role', 'status'] }),
    UserAccess.findAll({ where: { blocked: true }, attributes: ['userId'] }),
    Donation.findAll({ where: { status: 'paid' }, attributes: ['id', 'guest', 'userId'], order: [['id', 'DESC']] }),
    MailStop.findAll({ attributes: ['email'] })
  ]);
  const byId = new Map(users.map(u => [u.id, u])), blocked = new Set(blocks.map(b => b.userId));
  const shut = new Set(users.filter(u => blocked.has(u.id)).map(u => low(u.email))), stopped = new Set(stops.map(s => s.email));
  const out = { donors: new Map(), members: new Map(), guests: new Map() }, left = new Set();
  const add = (group, email, name) => {
    const e = low(email);
    if (!EMAIL.test(e) || shut.has(e)) return;
    if (stopped.has(e)) return void left.add(e);
    if (!out[group].has(e)) out[group].set(e, String(name || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Friend');
  };
  for (const u of users) if (u.role === 'member' && ['active', 'guest'].includes(u.status)) add(u.status === 'active' ? 'members' : 'guests', u.email, u.name);
  for (const d of gifts) { const u = byId.get(d.userId), g = d.guest || {}; add('donors', g.email || (u && u.email), g.email ? g.name : u && u.name); }
  return { groups: out, stopped: left.size };
}
const pick = body => { const w = [].concat((body && body.groups) || []); return Object.keys(GROUPS).filter(g => w.includes(g)); };
/* Several groups together: a person in two of them is written to once. */
function join(l, groups) {
  const all = new Map();
  for (const g of ['members', 'guests', 'donors']) if (groups.includes(g)) for (const [e, n] of l.groups[g]) if (!all.has(e)) all.set(e, n);
  return [...all].map(([email, name]) => ({ email, name }));
}
/* The number of people for every way the boxes can be ticked. */
async function counts() {
  const l = await lists(), keys = Object.keys(GROUPS), n = {};
  for (let bits = 1; bits < 8; bits++) { const g = keys.filter((k, i) => bits & (1 << i)); n[g.join(' ')] = join(l, g).length; }
  return { n, stopped: l.stopped };
}

/* ---- the words ----------------------------------------------------------- */
const words = body => ({
  subject: String((body && body.title) || '').replace(/\s+/g, ' ').trim().slice(0, 160),
  message: String((body && body.body) || '').replace(/\r/g, '').trim().slice(0, 4000)
});
function letter(w, person, opts) {
  const t = { colour: 'brand', subject: w.subject, heading: w.subject, message: (w.message.includes('{name}') ? '' : 'Dear {name},\n\n') + w.message,
    sign: 'With warm regards,\nTrue Kind Foundation' };
  const stop = stopUrl(person.email);
  return { ...mailer.render('notice', t, { name: person.name, stop }, opts), headers: { 'List-Unsubscribe': `<${stop}>` } };
}

/* ---- "stop these emails" ------------------------------------------------- */
const mark = email => crypto.createHmac('sha256', 'truekind/mail-stop|' + (process.env.VERIFY_SECRET || process.env.SESSION_SECRET || 'dev-only-secret')).update(low(email)).digest('hex').slice(0, 24);
const stopUrl = email => `${origin()}/portal/emails?e=${encodeURIComponent(low(email))}&k=${mark(email)}`;
function known(q) {
  const e = low(q && q.e), k = String((q && q.k) || ''), want = mark(e);
  return EMAIL.test(e) && k.length === want.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(want)) ? e : null;
}

/* ---- sending ------------------------------------------------------------- */
const busy = new Set();
/* Faults of our own mail account, not of one person's address: no use going on. */
function accountFault(e) {
  if (['EAUTH', 'EDNS', 'ENOTFOUND', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ETLS'].includes(e.code)) return mailer.explain(e);
  const said = String(e.response || e.message || '');
  if (!/mailbox|inbox|[45]\.2\.2/i.test(said) && /limit|quota|too many|\brate\b|5\.4\.5/i.test(said)) return 'The mail account has reached the number of emails its provider allows. Send to the rest tomorrow.';
  return null;
}

async function work(id, worker) {
  const mine = { id, worker, status: 'sending' };
  const beat = async more => (await MailRun.update({ beat: new Date(), ...more }, { where: mine }))[0] > 0;
  const halt = note => MailRun.update({ status: 'stopped', note }, { where: mine });
  let line = null;
  try {
    const run = await MailRun.findByPk(id);
    const done = new Set((await MailLog.findAll({ where: { kind: 'notice', refId: id, status: 'sent' }, attributes: ['email'] })).map(r => r.email));
    let sent = done.size, failed = 0, inRow = 0;
    const withForm = run.groups.split(' ').includes(WITH_FORM);
    if (withForm && !form10ac.own()) return void await halt('Form 10AC was removed, so sending stopped. Upload it again first.');
    const paper = withForm ? await form10ac.read() : null, files = paper ? [{ filename: form10ac.FILENAME, content: () => paper }] : [];
    line = mailer.open();
    for (const p of run.people) {
      if (done.has(p.email)) continue;
      if (!await beat({ sent, failed })) return;                       // stopped by the office
      if (await MailStop.count({ where: { email: p.email } })) continue;
      const mail = letter(run, p), row = { kind: 'notice', refId: id, email: p.email, name: p.name, subject: mail.subject };
      try {
        await mailer.deliver(p.email, p.name, mail, files, line);
        sent++; inRow = 0;
        await MailLog.create({ ...row, status: 'sent' });
      } catch (e) {
        const fault = accountFault(e);
        if (fault) return void await halt(fault);
        failed++;
        await MailLog.create({ ...row, status: 'failed', error: mailer.explain(e) });
        if (++inRow >= 8) return void await halt('Eight emails in a row were refused, so sending stopped. ' + mailer.explain(e));
      }
      await beat({ sent, failed });
      await wait(GAP);
    }
    await MailRun.update({ status: 'done', sent, failed, note: null }, { where: mine });
  } catch (e) {
    console.error('bulk email:', e.message);
    await halt('Something went wrong on the server. Send to the rest to go on.').catch(() => {});
  } finally { if (line) line.close(); busy.delete(id); }
}
function begin(run) { busy.add(run.id); work(run.id, run.worker); }

const running = () => MailRun.findOne({ where: { status: 'sending', beat: { [Op.gt]: new Date(Date.now() - QUIET) } } });

/* Both answer { error } or { run }. */
async function start(body, userId, { withForm = false } = {}) {
  const w = words(body), groups = pick(body), kept = groups.concat(withForm ? WITH_FORM : []).join(' ');
  if (!w.subject || !w.message) return { error: 'Write a title and a message first.' };
  if (!groups.length) return { error: 'Choose who gets the email.' };
  if (!mailer.ready()) return { error: 'The mail account is not set up yet, so nothing was sent.' };
  if (await running()) return { error: 'Another email is still going out. Wait until it is finished.' };
  const twin = await MailRun.findOne({ where: { subject: w.subject, groups: kept, createdAt: { [Op.gt]: new Date(Date.now() - 10 * 60e3) } }, order: [['id', 'DESC']] });
  if (twin && twin.message === w.message) return { error: 'This same email was sent a few minutes ago. See “Emails sent to many” below.' };
  const people = join(await lists(), groups);
  if (!people.length) return { error: 'There is nobody with an email address in this group.' };
  const run = await MailRun.create({ ...w, groups: kept, people, total: people.length, status: 'sending', beat: new Date(), worker: crypto.randomUUID(), createdBy: userId });
  begin(run);
  return { run };
}
async function again(id) {
  const run = await MailRun.findByPk(id);
  if (!run) return { error: 'That email no longer exists.' };
  if (!mailer.ready()) return { error: 'The mail account is not set up yet, so nothing was sent.' };
  if (busy.has(run.id) || await running()) return { error: 'An email is still going out. Wait a moment and try again.' };
  const worker = crypto.randomUUID();
  const [took] = await MailRun.update({ status: 'sending', worker, beat: new Date(), note: null }, { where: { id: run.id, worker: run.worker } });
  if (!took) return { error: 'This email is already going out.' };
  run.worker = worker; begin(run);
  return { run };
}
const stop = id => MailRun.update({ status: 'stopped', note: 'Stopped by the office.' }, { where: { id, status: 'sending' } });

/* For the screen: a run whose server went away shows as stopped. */
async function recent() {
  const rows = await MailRun.findAll({ attributes: { exclude: ['people', 'message'] }, order: [['id', 'DESC']], limit: 10 });
  return rows.map(r => {
    const cut = r.status === 'sending' && Date.now() - new Date(r.beat) > QUIET;
    return { id: r.id, subject: r.subject, total: r.total, sent: r.sent, failed: r.failed, at: r.createdAt,
      to: r.groups.split(' ').map(g => g === WITH_FORM ? 'with Form 10AC' : GROUPS[g]).join(', '), state: cut ? 'stopped' : r.status, note: cut ? 'The server was restarted while sending.' : r.note };
  });
}

module.exports = { GROUPS, EMAIL, lists, join, pick, counts, words, letter, known, start, again, stop, recent };

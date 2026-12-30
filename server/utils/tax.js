/* ==========================================================================
   The yearly statement of donations for the Income Tax Department: Form 10BD
   for money received up to 31 March 2026, Form 113 from 1 April 2026.

   The portal here only PREPARES it. The Foundation files it itself on the
   Income Tax website; nothing is sent there from this software.

   A donor's receipt is never changed here. What the office adds for the
   statement (an ID, a full name, the kind of gift) is kept in DonationTax and
   laid over the donation.
   ========================================================================== */
'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const config = require('../config');
const settings = require('./settings');
const { Donation, OfflineDonation, DonationTax, User } = require('../models');

const IST = 5.5 * 3600e3;
const TYPES = { others: 'Others', corpus: 'Corpus', grant: 'Specific grant' };
/* Aadhaar is left out on purpose: PAN is what the donor's tax return needs, and
   Aadhaar numbers should not be collected without good reason. */
const IDS = { pan: 'Permanent Account Number', passport: 'Passport number', voter: "Elector's photo identity number",
  licence: 'Driving License number', tin: 'Tax Identification Number' };
const ID_LABEL = { pan: 'PAN', passport: 'Passport', voter: 'Voter ID', licence: 'Driving licence', tin: 'Foreign tax number' };
const ELECTRONIC = 'Electronic modes including account payee cheque/draft';
const PAN = /^[A-Z]{3}[ABCFGHJLPTK][A-Z]\d{4}[A-Z]$/;

const clean = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
const day = d => new Date(new Date(d).getTime() + IST).toISOString().slice(0, 10);

/* ---- financial years: 1 April to 31 March, Indian time -------------------- */
const fyStart = (now = Date.now()) => { const d = new Date(now + IST); return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };
const fyKey = y => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
function yearOf(key) {
  const m = /^(20\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m || Number(m[2]) !== (Number(m[1]) + 1) % 100) return null;
  const y = Number(m[1]), fresh = y >= 2026;
  return { key: fyKey(y), y, from: new Date(Date.UTC(y, 3, 1) - IST), to: new Date(Date.UTC(y + 1, 3, 1) - IST),
    ended: Date.now() >= Date.UTC(y + 1, 3, 1) - IST, due: `31 May ${y + 1}`, late: Date.now() >= Date.UTC(y + 1, 5, 1) - IST,
    form: fresh ? '113' : '10BD', certificate: fresh ? '114' : '10BE', section: fresh ? 'Section 133' : 'Section 80G' };
}
async function years() {
  const first = await Donation.findOne({ where: { status: 'paid', paidAt: { [Op.ne]: null } }, order: [['paidAt', 'ASC']], attributes: ['paidAt'] });
  const now = fyStart(), from = first ? Math.max(2021, Math.min(now, fyStart(new Date(first.paidAt).getTime()))) : now, out = [];
  for (let y = now; y >= from; y--) out.push(yearOf(fyKey(y)));
  return out;
}

/* ---- one ID --------------------------------------------------------------- */
/* { idType, idNo } or null. The Foundation's own PAN is never a donor's. */
function idOf(type, no) {
  const idType = IDS[type] ? type : 'pan', idNo = clean(no, 75).toUpperCase().replace(/[\s-]/g, '');
  if (idType === 'pan') return PAN.test(idNo) && idNo !== String(config.org.pan).toUpperCase() ? { idType, idNo } : null;
  return /^[A-Z0-9/]{5,30}$/.test(idNo) ? { idType, idNo } : null;
}

const records = () => settings.get('tax').years || {};
async function saveRecord(key, change) {
  const all = settings.get('tax'), list = { ...(all.years || {}) };
  if (change) list[key] = { ...(list[key] || {}), ...change }; else delete list[key];
  await settings.set('tax', { ...all, years: list });
}

/* ---- the whole year: donors, rows, what is missing, how far it is --------- */
async function build(year) {
  const gifts = await Donation.findAll({ where: { status: 'paid', [Op.or]: [
    { paidAt: { [Op.gte]: year.from, [Op.lt]: year.to } }, { paidAt: null, createdAt: { [Op.gte]: year.from, [Op.lt]: year.to } }] },
    include: [{ model: User, as: 'user' }], order: [['id', 'ASC']] });
  const [offline, notes] = await Promise.all([OfflineDonation.findAll({ attributes: ['donationId', 'mode'] }), DonationTax.findAll()]);
  const mode = new Map(offline.map(o => [o.donationId, o.mode])), extra = new Map(notes.map(n => [n.donationId, n]));

  /* Read each gift once. A donor who gave their PAN with one gift and left it
     out of the next is the same person when the email and name are the same. */
  const seen = new Map(), read = gifts.map(g => {
    const who = { ...(g.user ? { name: g.user.name, email: g.user.email, phone: g.user.phone, address: g.user.address, city: g.user.city, pan: g.user.pan } : {}) };
    for (const [k, v] of Object.entries(g.guest || {})) if (v) who[k] = v;
    const x = extra.get(g.id) || {}, typed = x.idNo || who.pan, id = x.idNo ? idOf(x.idType, x.idNo) : idOf('pan', who.pan);
    const name = clean(x.name || who.name, 250), contact = clean(who.email || who.phone, 160).toLowerCase();
    const person = g.userId ? 'u' + g.userId : contact && name ? contact + '|' + name.toLowerCase() : 'g' + g.id;
    if (id) seen.set(person, (seen.get(person) || new Map()).set(id.idType + id.idNo, id));
    return { g, who, x, typed, id, name, person };
  });

  const donors = new Map();
  for (const { g, who, x, typed, name, person, id: own } of read) {
    const known = seen.get(person), id = own || (!typed && known && known.size === 1 ? [...known.values()][0] : null);
    const key = hash(id ? id.idType + id.idNo : person);
    const d = donors.get(key) || { key, ids: [], names: new Set(), total: 0, n: 0, bigCash: 0, parts: new Map() };
    donors.set(key, d);
    d.ids.push(g.id); d.n++; d.total += g.amount; if (name) d.names.add(name.toLowerCase());
    // The latest gift has the freshest details, but an empty one wipes nothing.
    d.name = name || d.name || ''; d.email = who.email || d.email || ''; d.phone = who.phone || d.phone || '';
    const city = clean(who.city, 80), street = clean(who.address, 300);
    d.address = clean(x.address || (street && city && !street.toLowerCase().includes(city.toLowerCase()) ? street + ', ' + city : street), 400) || d.address || '';
    d.id = id; d.typed = d.typed || clean(typed, 40);
    const how = mode.get(g.id) === 'cash' ? 'Cash' : ELECTRONIC, type = TYPES[x.type] ? x.type : 'others';
    d.type = type; d.askedAt = x.askedAt || d.askedAt || null; d.sentAt = x.sentAt || d.sentAt || null;
    if (how === 'Cash' && g.amount > 200000) d.bigCash++;
    const pk = type + '|' + how, p = d.parts.get(pk) || { type, how, amount: 0 };
    p.amount += g.amount; d.parts.set(pk, p);
  }
  const all = [...donors.values()].sort((a, b) => b.total - a.total);
  for (const d of all) d.missing = !d.id ? (d.typed ? 'The ID number is not written correctly' : 'No PAN or other ID') : !d.name ? 'No name' : null;
  const inside = all.filter(d => !d.missing), out = all.filter(d => d.missing);
  const rows = inside.flatMap(d => [...d.parts.values()].map(p => ({ idCode: IDS[d.id.idType], idNo: d.id.idNo, name: d.name, address: d.address, type: TYPES[p.type], how: p.how, amount: p.amount })));
  const sum = l => l.reduce((n, x) => n + x.amount, 0), { urn, urnDate } = settings.get('tax');
  const print = hash(JSON.stringify([urn, urnDate, rows, out.map(d => [d.key, d.total])]));
  const rec = records()[year.key] || {}, signed = !!(rec.signed && rec.signed.print === print), filed = rec.filed || null;
  return {
    year, donors: all, inside, out, rows, print, rec, urn: urn || '', urnDate: urnDate || '',
    gifts: gifts.length, total: sum(gifts), rowTotal: sum(rows), outTotal: out.reduce((n, d) => n + d.total, 0),
    noAddress: inside.filter(d => !d.address), twoNames: inside.filter(d => d.names.size > 1), bigCash: all.filter(d => d.bigCash),
    signed, stale: !!rec.signed && !signed && !filed, filed, changed: !!filed && filed.print !== print,
    sheet: signed && !!rec.sheetAt
  };
}

/* ---- what the office types ------------------------------------------------ */
async function saveUrn(body) {
  const urn = clean(body.urn, 40).toUpperCase().replace(/\s/g, ''), urnDate = String(body.urnDate || '');
  if (!/^[A-Z0-9/]{10,30}$/.test(urn)) return 'The registration number is not written correctly. Copy it from your approval order.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(urnDate) || isNaN(new Date(urnDate)) || urnDate > day(Date.now())) return 'Enter the date on the approval order. It cannot be in the future.';
  await settings.set('tax', { ...settings.get('tax'), urn, urnDate });
  return null;
}
async function saveDonor(year, key, body) {
  const d = (await build(year)).donors.find(x => x.key === key);
  if (!d) return 'That donor was not found. Open the list again.';
  const id = idOf(body.idType, body.idNo), name = clean(body.name, 250), address = clean(body.address, 400);
  if (!id) return body.idType === 'pan' || !IDS[body.idType] ? 'The PAN is not correct. It has 5 letters, 4 numbers and 1 letter, like ABCPK1234L.' : 'The ID number is not written correctly.';
  if (name.length < 2) return 'Enter the donor’s name as it is on the ID.';
  const row = { ...id, name, address: address || null, type: TYPES[body.type] ? body.type : 'others' };
  for (const donationId of d.ids) {
    const [r] = await DonationTax.findOrCreate({ where: { donationId }, defaults: row });
    await r.update(row);
  }
  return null;
}

/* Writes the day something was sent to the donor beside each of their gifts. */
async function mark(d, what) {
  for (const donationId of d.ids) { const [r] = await DonationTax.findOrCreate({ where: { donationId } }); await r.update({ [what]: new Date() }); }
}

/* ---- letters to a donor ---------------------------------------------------- */
const money = p => '₹' + (p / 100).toLocaleString('en-IN');
const SIGN = 'With gratitude,\nOffice of True Kind Foundation';
const askWords = (d, year) => ({ subject: 'We need your PAN for your donation to True Kind Foundation', heading: 'Please send us your PAN', colour: 'brand', sign: SIGN,
  message: `Dear ${d.name || 'Friend'},\n\nThank you for your donation of ${money(d.total)} in the year ${year.key}.\n\nOnce a year we report donations to the Income Tax Department. After that you can receive your donation certificate (Form ${year.certificate}), which you need if you want to claim the tax benefit. For this we need:\n\n1. Your PAN\n2. Your name as it is on the PAN card\n3. Your full address\n\nPlease reply to this email with these details. If you are not sure that this email is from us, call our office first.\n\nWe never ask for your OTP, password, card or bank details.` });
const askText = (d, year) => `Namaste ${d.name || ''}, this is ${config.org.name}. Thank you for your donation of ${money(d.total)} in ${year.key}. To give you the tax certificate (Form ${year.certificate}) we need your PAN, your name as on the PAN card and your full address. Please reply here, or call ${config.org.phone} if you want to check that this message is from us. We never ask for OTP, password or bank details.`.replace('Namaste ,', 'Namaste,');
const certificateWords = (d, year) => ({ subject: `Your donation certificate, Form ${year.certificate}, for ${year.key}`, heading: 'Your donation certificate', colour: 'brand', sign: SIGN,
  message: `Dear ${d.name},\n\nThank you for supporting True Kind Foundation. Your donation certificate, Form ${year.certificate}, for the year ${year.key} is attached to this email as a PDF.\n\nPlease keep it safe. You need it if you claim the tax benefit for your donation in your income tax return.\n\nCheck your name, PAN and the amount. If anything is not correct, reply to this email and we will help you.` });

/* ---- files ----------------------------------------------------------------- */
const cell = v => {
  let s = String(v == null ? '' : v);
  if (/^[=@+\-\t\r]/.test(s)) s = "'" + s;                      // a name must not run as a formula in Excel
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const csv = (head, rows) => '\ufeff' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
const HEAD = ['Sl. No.', 'Pre Acknowledgement Number', 'ID Code', 'Unique Identification Number', 'Section Code', 'Unique Registration Number (URN)',
  'Date of Issuance of URN', 'Name of donor', 'Address of donor', 'Donation Type', 'Mode of receipt', 'Amount of donation (Indian rupees)'];
function sheet(b) {
  const date = b.urnDate ? b.urnDate.split('-').reverse().join('-') : '';
  return csv(HEAD, b.rows.map((r, i) => [i + 1, '', r.idCode, r.idNo, b.year.section, b.urn, date, r.name, r.address, r.type, r.how, (r.amount / 100).toFixed(2)]));
}
const missing = b => csv(['Donor', 'Email', 'Phone', 'Donations', 'Total (INR)', 'What is missing'],
  b.out.map(d => [d.name || 'Name not given', d.email, d.phone, d.n, (d.total / 100).toFixed(2), d.missing]));

module.exports = { TYPES, ID_LABEL, years, yearOf, build, saveUrn, saveDonor, saveRecord, mark, askWords, askText, certificateWords, sheet, missing, csv, day };

/* The dropdowns over every report, and on every box of Reports and documents.

   ONE TABLE. A report's page, its Excel file and its box read the same entry,
   so what is chosen means the same thing in all three. Only a value that is in
   a dropdown counts: anything else in the address is ignored. */
'use strict';

const { Op } = require('sequelize');
const config = require('../config');
const L = require('./leads');
const mailer = require('./mailer');
const { MODE_LABEL } = require('./receipts');
const { PERIODS, periodOf, isoDay } = require('./donation-report');
const { Donation, Lead, Certificate, VisitorCertificate, Volunteer, VerificationScan } = require('../models');

const pairs = o => Object.entries(o);
const same = list => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b)).map(x => [x, x]);
const values = async (model, col) => (await model.findAll({ attributes: [col], group: [col], raw: true })).map(r => r[col]);
const pick = (name, label, all, options) => ({ name, label, all, options });

const MODES = () => pick('mode', 'Paid by', 'Every way', [...pairs(MODE_LABEL), ['offline', 'All cash and offline']]);
const CAUSE = async () => pick('category', 'Programme', 'All', same([...config.donationCategories, ...await values(Donation, 'category')]));
const WHO = () => pick('kind', 'Who gave', 'Everyone', [['member', 'Members'], ['guest', 'Visitors']]);
const PLAN = () => pick('plan', 'Plan', 'All plans', pairs(config.plans).map(([k, p]) => [k, p.name]));
const FROM = () => pick('source', 'Where from', 'Everywhere', pairs(L.SOURCES));
const STATUS = (...o) => pick('status', 'Status', 'Every status', o);

const FIELDS = {
  donations: async () => [WHO(), await CAUSE(), MODES()],
  /* The four receipt lists already say who gave, or how. */
  receipts: async () => [await CAUSE(), MODES()],
  allreceipts: async () => [],
  'membership-receipts': async () => [PLAN(), MODES()],
  members: async () => [STATUS(['active', 'Active'], ['guest', 'Not paid yet']), PLAN()],
  certificates: async () => [
    pick('kind', 'Given to', 'Everyone', [['member', 'Members'], ['visitor', 'Visitors']]),
    pick('title', 'Certificate', 'All', same([...await values(Certificate, 'title'), ...await values(VisitorCertificate, 'programme')])),
    STATUS(['valid', 'Valid'], ['withdrawn', 'Withdrawn'])],
  volunteers: async () => [STATUS(['new', 'New'], ['contacted', 'Contacted'], ['active', 'Active'], ['inactive', 'Inactive']),
    pick('type', 'Type', 'All types', same(await values(Volunteer, 'type')))],
  leads: async () => [FROM(), STATUS(...pairs(L.STATUSES))],
  leadresults: async () => [FROM(), pick('campaign', 'Campaign', 'All campaigns', same(await values(Lead, 'campaign')))],
  enquiries: async () => [STATUS(['new', 'New'], ['replied', 'Replied'], ['closed', 'Closed'])],
  payevents: async () => [STATUS(['captured', 'Received'], ['failed', 'Failed'], ['other', 'Other messages']),
    pick('mode', 'Mode', 'Live and test', [['live', 'Live'], ['test', 'Test'], ['mock', 'Practice']])],
  verify: async () => [pick('result', 'Answer', 'Every answer', [['valid', 'Valid'], ['expired', 'Expired'], ['revoked', 'Withdrawn'], ['not_found', 'Not recognised']]),
    pick('kind', 'Document', 'All', same(await values(VerificationScan, 'kind')).map(([k]) => [k, DOCS[k] || k]))],
  mails: async () => [STATUS(['sent', 'Sent'], ['failed', 'Not sent'], ['notset', 'Waiting for mail setup']),
    pick('kind', 'Email', 'All emails', [...pairs(mailer.KINDS).map(([k, x]) => [k, x.label]), ['notice', 'Notices'], ['askpan', 'PAN requests'], ['taxcertificate', 'Tax certificates'], ['test', 'Tests']])]
};
const DOCS = { member: 'Membership card', membership: 'Membership fee receipt', certificate: 'Certificate', visitorcert: 'Visitor certificate',
  receipt: 'Donation receipt', appointment: 'Appointment letter' };

/* This year and last year have names; the three before them have numbers. */
function periods(key) {
  const now = new Date(), fy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const year = y => `${y}-${String(y + 1).slice(2)}`, list = pairs(PERIODS).map(([k, t]) => [k, k === 'year' ? `This year, ${year(fy)}` : k === 'lastyear' ? `Last year, ${year(fy - 1)}` : t]);
  const all = list.pop();
  for (let y = fy - 2; y > fy - 5; y--) list.push([year(y), year(y)]);
  if (/^\d{4}-\d{2}$/.test(key) && !list.some(x => x[0] === key)) list.push([key, key]);
  return [all, ...list, ['custom', 'Choose dates']];
}

/* What was asked for. `start` is the period shown when none was chosen. */
async function read(report, query, start = 'all') {
  const q = query || {}, period = periodOf({ ...q, period: q.period || start }, new Date(), start);
  const fields = (await FIELDS[report]()).map(f => {
    const v = typeof q[f.name] === 'string' ? q[f.name] : '';
    return { ...f, value: f.options.some(o => o[0] === v) ? v : '' };
  });
  const v = Object.fromEntries(fields.map(f => [f.name, f.value]));
  const from = period.from && isoDay(period.from), to = period.to && isoDay(new Date(period.to - 1));
  const asked = period.key === 'custom' ? { period: 'custom', from, to } : period.key === start ? {} : { period: period.key };
  /* The same choice as an address, with some of it changed. */
  const url = change => new URLSearchParams(Object.entries({ ...asked, ...v, ...change }).filter(([, x]) => x)).toString();
  return {
    v, fields, period: period.key, from, to, periods: periods(period.key), url,
    /* A file shows everything unless told otherwise, so it needs the period in words. */
    file: change => url({ period: period.key, ...change }),
    on: period.key !== start || fields.some(f => f.value),
    inside: d => (!period.from || d >= period.from) && (!period.to || d < period.to),
    where: col => period.from ? { [col]: { [Op.gte]: period.from, [Op.lt]: period.to } } : {}
  };
}
const paidBy = (want, mode) => !want || (want === 'offline' ? mode !== 'online' : mode === want);

module.exports = { read, paidBy, DOCS };

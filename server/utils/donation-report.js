/* Figures for the donation report: one period, added up five ways.
   Amounts stay in paise until the page prints them. */
'use strict';

const { Donation, OfflineDonation, User } = require('../models');
const { MODE_LABEL } = require('./receipts');

const PERIODS = {
  today: 'Today', week: 'Last 7 days', month: 'This month', lastmonth: 'Last month', year: 'This financial year', lastyear: 'Last financial year', all: 'All time'
};

const day = s => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getMonth() === +m[2] - 1 && d.getFullYear() >= 2000 ? d : null;
};
const iso = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');

/* { key, from, to }: `to` is the first moment AFTER the period. */
function periodOf(q, now = new Date(), start = 'year') {
  const y = now.getFullYear(), m = now.getMonth(), fy = m >= 3 ? y : y - 1;     // April to March
  const a = day(q.from), b = day(q.to);
  if (a && b && a <= b) return { key: 'custom', from: a, to: new Date(b.getFullYear(), b.getMonth(), b.getDate() + 1) };
  /* "2024-25" is a financial year. This one and the last have their own names. */
  const f = /^(20\d{2})-(\d{2})$/.exec(String(q.period || '')), n = f && (+f[1] + 1) % 100 === +f[2] ? +f[1] : null;
  if (n && n !== fy && n !== fy - 1) return { key: q.period, from: new Date(n, 3, 1), to: new Date(n + 1, 3, 1) };
  const key = n ? (n === fy ? 'year' : 'lastyear') : Object.prototype.hasOwnProperty.call(PERIODS, q.period) ? q.period : start;
  const [from, to] = {
    today: [new Date(y, m, now.getDate()), new Date(y, m, now.getDate() + 1)],
    week: [new Date(y, m, now.getDate() - 6), new Date(y, m, now.getDate() + 1)],
    month: [new Date(y, m, 1), new Date(y, m + 1, 1)],
    lastmonth: [new Date(y, m - 1, 1), new Date(y, m, 1)],
    year: [new Date(fy, 3, 1), new Date(fy + 1, 3, 1)],
    lastyear: [new Date(fy - 1, 3, 1), new Date(fy, 3, 1)],
    all: [null, null]
  }[key];
  return { key, from, to };
}

async function donationReport(q) {
  const period = periodOf(q);
  const [all, offline] = await Promise.all([
    Donation.findAll({ where: { status: 'paid' }, include: [{ model: User, as: 'user', attributes: ['name', 'email'] }] }),
    OfflineDonation.findAll({ attributes: ['donationId', 'mode'] })
  ]);
  const modeOf = new Map(offline.map(o => [o.donationId, o.mode]));
  const rows = all.map(d => ({
    receiptNo: d.receiptNo, txnId: d.txnId, ref: d.gatewayRef || d.txnId, kind: d.kind, category: d.category, amount: d.amount,
    at: d.paidAt || d.createdAt, mode: modeOf.get(d.id) || 'online',
    name: (d.user || d.guest || {}).name || '', email: (d.user || d.guest || {}).email || ''
  })).filter(r => (!q.kind || r.kind === q.kind) && (!q.category || r.category === q.category) && (!q.mode || (q.mode === 'offline' ? r.mode !== 'online' : r.mode === q.mode)))
    .filter(r => (!period.from || r.at >= period.from) && (!period.to || r.at < period.to))
    .sort((a, b) => b.at - a.at);

  const by = label => {
    const m = new Map();
    rows.forEach(r => { const k = label(r), e = m.get(k) || { label: k, amount: 0, n: 0 }; e.amount += r.amount; e.n++; m.set(k, e); });
    return [...m.values()].sort((a, b) => b.amount - a.amount);
  };

  /* The chart runs from the start of the period to today (or the period's end),
     by day for about a month and by month for anything longer. */
  const now = new Date();
  const start = period.from || (rows.length ? rows[rows.length - 1].at : now);
  const end = period.to && period.to < now ? new Date(period.to - 1) : (rows.length && rows[0].at > now ? rows[0].at : now);
  const daily = (end - start) / 864e5 <= 31;
  const keyOf = d => iso(d).slice(0, daily ? 10 : 7);
  const sums = new Map();
  rows.forEach(r => { const k = keyOf(r.at), e = sums.get(k) || { amount: 0, n: 0 }; e.amount += r.amount; e.n++; sums.set(k, e); });
  let bars = [];
  for (let d = new Date(start.getFullYear(), start.getMonth(), daily ? start.getDate() : 1); d <= end && bars.length < 400;
    d = daily ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) : new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    bars.push({ short: daily ? String(d.getDate()) : d.toLocaleDateString('en-IN', { month: 'short' }),
      full: d.toLocaleDateString('en-IN', daily ? { day: 'numeric', month: 'long' } : { month: 'long', year: 'numeric' }),
      ...(sums.get(keyOf(d)) || { amount: 0, n: 0 }) });
  }
  const cut = bars.length > 36;
  bars = bars.slice(-36);

  const total = rows.reduce((s, r) => s + r.amount, 0);
  return {
    period, rows, total, bars, daily, cut,
    average: rows.length ? Math.round(total / rows.length) : 0,
    largest: rows.reduce((m, r) => Math.max(m, r.amount), 0),
    groups: [
      ['Who gave', by(r => r.kind === 'member' ? 'Members' : 'Visitors')],
      ['For which programme', by(r => r.category)],
      ['How it was paid', by(r => MODE_LABEL[r.mode] || r.mode)]
    ],
    from: period.from && iso(period.from), to: period.to && iso(new Date(period.to - 1))
  };
}

module.exports = { donationReport, PERIODS, periodOf, isoDay: iso };

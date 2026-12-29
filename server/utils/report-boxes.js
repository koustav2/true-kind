/* The numbers in the boxes of Reports, Report downloads: one total, one more
   fact, and twelve months of the same thing the file lists. */
'use strict';

const { MembershipPayment, User, CertificateIssue, VisitorCertificate, Volunteer, Enquiry, Lead } = require('../models');
const { donationReport } = require('./donation-report');

const rs = p => '₹' + Math.round(p / 100).toLocaleString('en-IN');
const ist = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(0, 7);       // "2026-12"

function lastTwelve(rows, show) {
  const [y, m] = ist(Date.now()).split('-').map(Number), months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    months.push({ key: d.toISOString().slice(0, 7), label: d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }), n: 0 });
  }
  const at = Object.fromEntries(months.map(x => [x.key, x]));
  rows.forEach(r => { const x = r.at && at[ist(r.at)]; if (x) x.n += r.n; });
  months.forEach(x => { x.text = show(x.n); });
  return months;
}
const s = (n, one, many) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many || one + 's'}`;

async function boxes() {
  const attr = a => ({ attributes: a });
  const [gifts, fees, people, issued, visitors, volunteers, leads, enquiries] = await Promise.all([
    donationReport({ period: 'all' }), MembershipPayment.findAll(attr(['amount', 'paidAt', 'createdAt'])),
    User.findAll({ where: { role: 'member' }, attributes: ['status', 'createdAt'] }), CertificateIssue.findAll(attr(['issuedAt', 'createdAt'])),
    VisitorCertificate.findAll(attr(['createdAt'])), Volunteer.findAll(attr(['status', 'createdAt'])),
    Lead.findAll(attr(['status', 'createdAt'])), Enquiry.findAll(attr(['status', 'createdAt']))
  ]);
  const sum = rows => rows.reduce((n, r) => n + r.amount, 0), count = n => n.toLocaleString('en-IN');
  const each = rows => rows.map(r => ({ at: r.issuedAt || r.createdAt, n: 1 })), of = (rows, st) => rows.filter(r => r.status === st).length;
  return {
    donations: { colour: '#c22437', icon: 'heart', big: rs(sum(gifts.rows)), more: 'from ' + s(gifts.rows.length, 'donation'), months: lastTwelve(gifts.rows.map(r => ({ at: r.at, n: r.amount })), rs) },
    'membership-receipts': { colour: '#6a3a9e', icon: 'receipt', big: rs(sum(fees)), more: 'from ' + s(fees.length, 'payment'), months: lastTwelve(fees.map(r => ({ at: r.paidAt || r.createdAt, n: r.amount })), rs) },
    members: { colour: '#0276AC', icon: 'people', big: count(people.length), more: s(of(people, 'active'), 'is active now', 'are active now'), months: lastTwelve(each(people), n => count(n) + ' joined') },
    certificates: { colour: '#a8501a', icon: 'award', big: count(issued.length + visitors.length), more: `${count(issued.length)} to members, ${count(visitors.length)} to visitors`, months: lastTwelve(each([...issued, ...visitors]), n => count(n) + ' issued') },
    volunteers: { colour: '#3b7a00', icon: 'form', big: count(volunteers.length), more: s(of(volunteers, 'new'), 'is waiting for an answer', 'are waiting for an answer'), months: lastTwelve(each(volunteers), n => s(n, 'application')) },
    leads: { colour: '#2f49c4', icon: 'phone', big: count(leads.length), more: s(of(leads, 'donated'), 'has donated', 'have donated'), months: lastTwelve(each(leads), n => s(n, 'lead')) },
    enquiries: { colour: '#087a70', icon: 'inbox', big: count(enquiries.length), more: s(of(enquiries, 'new'), 'is waiting for an answer', 'are waiting for an answer'), months: lastTwelve(each(enquiries), n => s(n, 'message')) }
  };
}
module.exports = { boxes };

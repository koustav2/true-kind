/* Payments that were started and not finished, with the person to call.

   A donation row, or an order for a membership fee, is written before the payment
   window opens. If the payment fails, is closed, or the person just leaves, the
   row stays unpaid: that is where these come from. Whoever paid afterwards is left
   out, and several tries for the same thing are one line. */
'use strict';
const { Op } = require('sequelize');
const config = require('../config');
const { Donation, PaymentOrder, PaymentEvent, MembershipPayment, User } = require('../models');

const WAIT = 15 * 60e3;                                      // they may still be typing the card number
const key = p => String(p.phone || '').replace(/\D/g, '').slice(-10) || String(p.email || '').trim().toLowerCase();

/* txnId -> { name, phone, email, what }, for the lines of the payment log. */
async function peopleFor(txnIds) {
  const ids = [...new Set(txnIds.filter(Boolean))], out = {};
  if (!ids.length) return out;
  const [gifts, orders] = await Promise.all([
    Donation.findAll({ where: { txnId: ids }, include: [{ model: User, as: 'user' }] }),
    PaymentOrder.findAll({ where: { txnId: ids, type: 'membership' } })
  ]);
  const users = orders.length ? await User.findAll({ where: { id: orders.map(o => o.userId) } }) : [];
  for (const d of gifts) out[d.txnId] = { ...person(d.guest || d.user), what: d.category };
  for (const o of orders) out[o.txnId] = { ...person(users.find(u => u.id === o.userId)), what: fee(o.plan) };
  return out;
}
const person = p => ({ name: (p && p.name) || 'Name not given', phone: (p && p.phone) || '', email: (p && p.email) || '' });
const fee = plan => 'Membership fee' + (config.plans[plan] ? ' (' + config.plans[plan].name + ')' : '');

async function unpaid(when = {}) {
  const [gifts, orders] = await Promise.all([
    Donation.findAll({ where: { ...when, status: { [Op.ne]: 'paid' } } }),
    PaymentOrder.findAll({ where: { ...when, type: 'membership', doneAt: null } })
  ]);
  const rows = gifts.map(d => ({ txnId: d.txnId, amount: d.amount, at: d.createdAt, failure: (d.extra || {}).failure }))
    .concat(orders.map(o => ({ txnId: o.txnId, amount: o.amount, at: o.createdAt })));
  if (!rows.length) return [];

  const ids = rows.map(r => r.txnId), since = new Date(Math.min(...rows.map(r => +new Date(r.at))));
  const [who, events, paid, fees] = await Promise.all([
    peopleFor(ids),
    PaymentEvent.findAll({ where: { txnId: ids }, order: [['id', 'ASC']] }),
    Donation.findAll({ where: { status: 'paid', paidAt: { [Op.gte]: since } }, include: [{ model: User, as: 'user' }] }),
    MembershipPayment.findAll({ where: { paidAt: { [Op.gte]: since } } })
  ]);
  const payers = fees.length ? await User.findAll({ where: { id: fees.map(f => f.userId) } }) : [];
  const lastPaid = new Map(), note = (p, at) => { const k = p && key(p); if (k) lastPaid.set(k, Math.max(lastPaid.get(k) || 0, +new Date(at))); };
  paid.forEach(d => note(d.guest || d.user, d.paidAt));
  fees.forEach(f => note(payers.find(u => u.id === f.userId), f.paidAt));

  const list = new Map();
  for (const r of rows.sort((a, b) => new Date(b.at) - new Date(a.at))) {
    const p = who[r.txnId] || person(null), mine = events.filter(e => e.txnId === r.txnId);
    const failed = mine.filter(e => e.status === 'failed').pop(), closed = mine.some(e => e.status === 'cancelled');
    const kind = failed || r.failure ? 'Failed' : closed ? 'Cancelled' : 'Not finished';
    if (kind === 'Not finished' && Date.now() - new Date(r.at) < WAIT) continue;
    if ((lastPaid.get(key(p)) || 0) > new Date(r.at)) continue;
    const k = (key(p) || r.txnId) + '|' + p.what, had = list.get(k);
    if (had) { had.tries++; continue; }
    list.set(k, { ...p, ...r, kind, tries: 1,
      why: (failed && failed.errorDescription) || (r.failure && r.failure.description) || (closed ? 'Closed the payment window' : kind === 'Failed' ? 'The bank gave no reason' : 'Left before paying') });
  }
  return [...list.values()];
}
module.exports = { unpaid, peopleFor };

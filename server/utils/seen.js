/* Notifications: what came in since this person last looked.

   The red numbers count only what is NEW TO THIS PERSON. Opening a list clears
   its number; the people on it stay there until somebody answers them. Each
   admin and manager has their own times, one AppSetting row each. */
'use strict';

const { Op } = require('sequelize');
const leads = require('./leads');
const { AppSetting, User, Volunteer, Enquiry, Lead } = require('../models');

const QUEUES = ['guests', 'newVolunteers', 'newEnquiries', 'leadsDue'];
const rowOf = userId => 'seen:' + userId;

/* Which lists a page shows. A list narrowed to other people clears nothing. */
function shownBy(path, q) {
  const fresh = !q.status || q.status === 'all' || q.status === 'new';
  if (path === '/requests') return ['guests', 'newVolunteers', 'newEnquiries'];
  if (path === '/members') return q.status === 'guest' ? ['guests'] : [];
  if (path === '/volunteers') return fresh ? ['newVolunteers'] : [];
  if (path === '/enquiries') return fresh ? ['newEnquiries'] : [];
  if (path === '/leads') return q.who === 'me' ? [] : ['leadsDue'];
  return [];
}

async function mark(userId, queues) {
  const now = new Date().toISOString(), key = rowOf(userId);
  const [row] = await AppSetting.findOrCreate({ where: { key }, defaults: { key, data: {} } });
  await row.update({ data: { ...(row.data || {}), ...Object.fromEntries(queues.map(k => [k, now])) } });
}

/* { guests: 2, ... }: never more than is really waiting. */
async function unread(userId) {
  const row = await AppSetting.findOne({ where: { key: rowOf(userId) } }), at = (row && row.data) || {};
  const since = k => at[k] ? { createdAt: { [Op.gt]: new Date(at[k]) } } : {};
  /* A lead is new when it arrives, and again on the day its next call is due. */
  const day = at.leadsDue && new Date(at.leadsDue).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const due = !day ? leads.dueWhere() : { [Op.and]: [leads.dueWhere(), { [Op.or]: [since('leadsDue'), { status: leads.OPEN, nextCallOn: { [Op.gt]: day } }] }] };
  const n = await Promise.all([
    User.count({ where: { role: 'member', status: 'guest', ...since('guests') } }),
    Volunteer.count({ where: { status: 'new', ...since('newVolunteers') } }),
    Enquiry.count({ where: { status: 'new', ...since('newEnquiries') } }),
    Lead.count({ where: due })
  ]);
  return Object.fromEntries(QUEUES.map((k, i) => [k, n[i]]));
}

module.exports = { QUEUES, shownBy, mark, unread };

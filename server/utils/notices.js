/* A notice on the portal dashboard, from the Notices form. */
'use strict';
const { Notice } = require('../models');

async function postNotice(b, userId) {
  const title = String(b.title || '').trim().slice(0, 160), body = String(b.body || '').trim().slice(0, 4000);
  if (!title || !body) return null;
  const exp = b.expiresOn ? new Date(b.expiresOn) : null;
  return Notice.create({
    title, body, audience: ['all', 'members', 'guests'].includes(b.audience) ? b.audience : 'all',
    pinned: b.pinned === 'on', expiresOn: exp && !isNaN(exp) ? exp.toISOString().slice(0, 10) : null, createdBy: userId
  });
}
module.exports = { postNotice };

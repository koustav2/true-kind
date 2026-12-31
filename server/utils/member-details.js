/* What a new member fills in at the first sign-in, before the membership fee:
   state, district, address and a photo (GET /portal/member/welcome).

   Asked only until somebody has a Member ID. People who paid before this was
   added are never stopped; they can add the same things on Edit profile. */
'use strict';
const { MemberDetail, IdCardProfile, ManagerAccess } = require('../models');
const DISTRICTS = require('./india-districts');

const NAMES = Object.fromEntries(Object.entries(DISTRICTS).map(([state, d]) => [state, Object.keys(d)]));

async function of(user) {
  const where = { userId: user.id }, [d, card] = await Promise.all([MemberDetail.findOne({ where }), IdCardProfile.findOne({ where })]);
  return { state: d && d.state || '', district: d && d.district || '', address: user.address || '', photo: !!(card && card.photoFile) };
}
const whole = d => !!(d.state && d.district && d.address.trim() && d.photo);

async function mustFill(user) {
  if (user.role !== 'member' || user.memberId || whole(await of(user))) return false;
  return !await ManagerAccess.findOne({ where: { userId: user.id, active: true } });      // staff are not joining
}

/* The state and district from a form, or null when they are not on the list. */
function area(body) {
  const { state, district } = body;
  return typeof state === 'string' && Object.hasOwn(NAMES, state) && NAMES[state].includes(district) ? { state, district } : null;
}
async function saveArea(user, a) {
  const [row] = await MemberDetail.findOrCreate({ where: { userId: user.id }, defaults: { userId: user.id, ...a } });
  await row.update(a);
}
module.exports = { of, whole, mustFill, area, saveArea, NAMES };

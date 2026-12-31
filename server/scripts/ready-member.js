/* For the tests: a new account that has already filled in its details, so a test
   about something else can go straight to the profile or the fee. */
'use strict';
module.exports = async function ready(email) {
  const m = require('../models'), user = await m.User.findOne({ where: { email } });
  await user.update({ address: 'House 1, Test Street' });
  await m.MemberDetail.findOrCreate({ where: { userId: user.id }, defaults: { userId: user.id, state: 'Odisha', district: 'Bhadrak' } });
  const [card] = await m.IdCardProfile.findOrCreate({ where: { userId: user.id }, defaults: { userId: user.id } });
  await card.update({ photoFile: 'test-only.jpg', photoUrl: '/uploads/test-only.jpg' });
};

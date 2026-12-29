/* One sign-in page for everybody; the account decides where it leads.
   Admins and managers get the office, everyone else their own member area.

   A manager is an ordinary member row with a grant (middleware/staff.js), so
   the role alone does not tell. This only picks the first page to show. What
   a person may open is decided again on every request by middleware/auth.js. */
'use strict';

async function homeFor(user) {
  if (user.role === 'admin') return { href: '/portal/admin', role: 'Admin' };
  const { ManagerAccess } = require('../models');
  const grant = await ManagerAccess.findOne({ where: { userId: user.id, active: true } });
  return grant && (grant.sections || []).length
    ? { href: '/portal/admin', role: 'Manager' }
    : { href: '/portal/member', role: 'Member' };
}

module.exports = { homeFor };

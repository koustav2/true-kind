/* ==========================================================================
   Manager access — a second, restricted tier inside /portal/admin.

   THE CONSTRAINT
   --------------
   User.role is ENUM('member','admin') on a live table, and a bare
   sequelize.sync() cannot extend an ENUM. So a manager is not a third role: it
   is a MEMBER row with a grant in ManagerAccess listing the sections they may
   work.

   THE RULE, and why it is this way round
   --------------------------------------
   DEFAULT DENY. A route reaches a manager only if it appears in the ALLOW table
   below. Anything not listed is admin-only.

   That direction is the whole design. The alternative — deny-list — would mean
   every route added to routes/admin.js in future is silently manager-accessible
   the moment it is written, and the person writing it has no reason to think
   about who should see it. With an allow-list, forgetting to think about
   permissions fails closed: the manager gets a 403 and somebody asks why. That
   is a bug report. The other way round is a data leak nobody notices.

   NEVER GRANTABLE, at any section level:
     - account deactivation and reactivation      (/members/:id/access)
     - issuing volunteer logins and passwords     (/volunteers/:id/login)
     - the CMS, the media library, the board      (separate routers + /board)
     - the manager section itself                 (/managers*)
     - deleting anything
   A manager who can create managers is an admin with extra steps; a manager who
   can issue a password can take over any account.

   The mount path is stripped before matching, so these patterns are written
   against paths relative to /portal/admin — the same way they are declared in
   routes/admin.js. Matching the full path would silently break if the router
   were ever mounted elsewhere.
   ========================================================================== */
'use strict';

/* The sections an admin can grant. Order is the order they appear in the UI. */
const SECTIONS = [
  { key: 'memberships',  label: 'New memberships & payments',
    help: 'See unpaid registrations and record a fee taken in cash, bank, UPI or cheque.' },
  { key: 'members',      label: 'Member list (read only)',
    help: 'Open the member list and member pages. Cannot deactivate anyone.' },
  { key: 'certificates', label: 'Certificates',
    help: 'Issue, email, withdraw and print certificates, including visitor certificates.' },
  { key: 'idcards',      label: 'ID cards',
    help: 'Fill in card details and print ID cards.' },
  /* Its own grant, NOT folded into certificates. An appointment letter carries
     salary and terms of employment; someone trusted to print training
     certificates is not automatically someone who may appoint people. */
  { key: 'letters',      label: 'Appointment letters',
    help: 'Write, issue and withdraw appointment letters.' },
  { key: 'donations',    label: 'Donations',
    help: 'See donations and record one taken offline.' },
  { key: 'leads',        label: 'Donation leads',
    help: 'Call the people from ads, website forms and WhatsApp, answer them and send donation links.' },
  { key: 'volunteers',   label: 'Volunteer applications',
    help: 'Work the volunteer queue and update statuses. Cannot create logins.' },
  { key: 'enquiries',    label: 'Contact enquiries',
    help: 'Read and update contact enquiries.' },
  { key: 'notices',      label: 'Notices',
    help: 'Post and withdraw portal notices. Sending them by email is for administrators only.' },
  { key: 'verification', label: 'Verification log',
    help: 'See which cards and certificates have been scanned.' },
  { key: 'reports',      label: 'Report downloads',
    help: 'Download the CSV exports.' }
];

const SECTION_KEYS = SECTIONS.map(s => s.key);

/* ---- the allow table ----------------------------------------------------
   [section, method, RegExp] against the path relative to /portal/admin.
   GET-only entries are read access; the POST entries are named individually so
   that "can see the member list" never accidentally means "can change it".
   ------------------------------------------------------------------------- */
const ALLOW = [
  // The dashboard is visible to any manager — it is counts, nothing more.
  [null,           'GET',  /^\/$/],
  // The numbers in the menu and the bell, for the sections they hold.
  [null,           'GET',  /^\/counts$/],
  [null,           'POST', /^\/seen$/],
  // One list of open requests; the route shows only the queues they hold.
  ['memberships',  'GET',  /^\/requests$/],
  ['volunteers',   'GET',  /^\/requests$/],
  ['enquiries',    'GET',  /^\/requests$/],
  ['members',      'GET',  /^\/find$/],

  ['memberships',  'GET',  /^\/members(\?.*)?$/],
  ['memberships',  'POST', /^\/members\/\d+\/membership$/],
  ['memberships',  'GET',  /^\/membership-receipts$/],
  ['memberships',  'GET',  /^\/membership-receipts\/\d+\/pdf$/],
  ['memberships',  'GET',  /^\/members\/\d+\/receipt\.pdf$/],

  ['members',      'GET',  /^\/members$/],
  ['members',      'GET',  /^\/members\/\d+$/],
  ['members',      'GET',  /^\/users$/],
  /* card.pdf was listed here. It is a redirect to idcard.pdf now, and printing a
     card is the `idcards` grant — so leaving it would have let a members-only
     manager follow a link into a 403 instead of simply not being offered it. */

  ['certificates', 'GET',  /^\/certificates$/],
  ['certificates', 'GET',  /^\/certificates\/\d+$/],
  ['certificates', 'POST', /^\/certificates$/],
  ['certificates', 'POST', /^\/certificates\/presets$/],
  ['certificates', 'GET',  /^\/samples\/(cert|visitor)\/[a-z]+\.pdf$/],
  ['certificates', 'POST', /^\/certificates\/\d+\/issue$/],
  ['certificates', 'POST', /^\/certificates\/\d+\/style$/],
  ['certificates', 'POST', /^\/certificates\/\d+\/preview$/],
  ['certificates', 'GET',  /^\/certificates\/issued\/\d+$/],
  ['certificates', 'POST', /^\/certificates\/issued\/\d+$/],
  ['certificates', 'POST', /^\/certificates\/issued\/\d+\/send$/],
  ['certificates', 'GET',  /^\/certificates\/generate$/],
  ['certificates', 'GET',  /^\/certificates\/issued$/],
  ['certificates', 'POST', /^\/members\/\d+\/certificate$/],
  ['certificates', 'GET',  /^\/members\/\d+\/certificate\/\d+\.pdf$/],
  ['certificates', 'POST', /^\/members\/\d+\/certificate\/\d+\/revoke$/],
  ['certificates', 'GET',  /^\/visitor-certificates$/],
  ['certificates', 'POST', /^\/visitor-certificates$/],
  ['certificates', 'GET',  /^\/visitor-certificates\/\d+\.pdf$/],
  ['certificates', 'POST', /^\/visitor-certificates\/\d+\/revoke$/],

  ['idcards',      'POST', /^\/members\/\d+\/idcard$/],
  ['idcards',      'GET',  /^\/members\/\d+\/idcard\.pdf$/],

  ['letters',      'GET',  /^\/appointments$/],
  ['letters',      'POST', /^\/appointments$/],
  ['letters',      'POST', /^\/appointments\/preview$/],
  ['letters',      'GET',  /^\/appointments\/\d+\.pdf$/],
  ['letters',      'POST', /^\/appointments\/\d+\/revoke$/],
  ['letters',      'POST', /^\/appointments\/\d+\/restore$/],

  ['donations',    'GET',  /^\/donations$/],
  ['donations',    'GET',  /^\/donation-report$/],
  ['donations',    'GET',  /^\/receipts$/],
  ['donations',    'GET',  /^\/samples\/receipt\/[a-z]+\.pdf$/],
  ['donations',    'GET',  /^\/receipts\/[a-z-]+$/],
  ['donations',    'POST', /^\/donations\/offline$/],

  ['donations',    'GET',  /^\/donation-links$/],
  ['donations',    'POST', /^\/donation-links$/],
  ['donations',    'POST', /^\/donation-links\/\d+\/toggle$/],
  ['donations',    'GET',  /^\/donation-links\/\d+\/qr\.png$/],

  // Connecting Facebook or WhatsApp is not here: it holds access tokens, so it is admin only.
  ['leads',        'GET',  /^\/leads(\/(all|results|add|\d+))?$/],
  ['leads',        'POST', /^\/leads(\/import|\/website)?$/],
  ['leads',        'POST', /^\/leads\/\d+\/(call|update|link|whatsapp)$/],

  ['volunteers',   'GET',  /^\/volunteers$/],
  ['volunteers',   'POST', /^\/volunteers\/\d+\/status$/],

  ['enquiries',    'GET',  /^\/enquiries$/],
  ['enquiries',    'POST', /^\/enquiries\/\d+\/status$/],

  ['notices',      'GET',  /^\/notices$/],
  ['notices',      'POST', /^\/notices$/],
  ['notices',      'POST', /^\/notices\/\d+\/toggle$/],

  ['verification', 'GET',  /^\/verification-log$/],

  ['reports',      'GET',  /^\/reports$/],
  ['reports',      'GET',  /^\/[a-z-]+\.csv$/]
];

/**
 * Can a manager holding `sections` perform `method` on `path`?
 * `path` is relative to the /portal/admin mount, without a query string.
 */
function managerMay(sections, method, path) {
  const held = new Set(Array.isArray(sections) ? sections : []);
  const m = String(method || 'GET').toUpperCase();
  const p = String(path || '/').split('?')[0].replace(/\/+$/, '') || '/';
  for (const [section, verb, re] of ALLOW) {
    if (verb !== m) continue;
    if (!re.test(p)) continue;
    // section === null means "any manager", not "everyone".
    if (section === null || held.has(section)) return true;
  }
  return false;
}

/** Keep only real section keys — an admin cannot invent a permission. */
function cleanSections(raw) {
  const list = [].concat(raw || []);
  return SECTION_KEYS.filter(k => list.includes(k));
}

module.exports = { SECTIONS, SECTION_KEYS, ALLOW, managerMay, cleanSections };

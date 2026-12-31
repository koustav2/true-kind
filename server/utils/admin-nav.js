/* ==========================================================================
   The admin's structure: every section, every screen, and the tabs on it.

   ONE TABLE, EVERY MENU. The sidebar, the tabs under the page heading, the
   search box and the dashboard shortcuts all read from here, so a new screen
   is one entry and cannot be in one menu but missing from another.

   A screen has either an href, or `tabs`: closely related pages that share one
   place in the sidebar. The first tab a person may open is where the link goes.

   gate:  true          any signed-in admin or manager
          'admin'       admins only, never grantable
          'x' / ['x']   holders of that manager section (admins always)
          A page a manager may not open is left out entirely: a link that
          answers "no access" teaches people to distrust the menu. Hiding a
          link is a courtesy, not the lock. The lock is middleware/staff.js.

   alert: a count that means SOMEBODY HAS TO DO SOMETHING, and only of what this
          person has not looked at yet (utils/seen.js). Only four qualify:
          unpaid registrations, new volunteers, new enquiries, leads due a call.
   sum:   true on a tab that lists what its neighbours hold: its number is theirs
          added up, and it is not counted a second time.
   quiet: where the link goes while nothing is waiting.
   total: a plain "how many are there", shown as a quiet number.
   ========================================================================== */
'use strict';

const A = '/portal/admin';

const NAV = [
  { key: 'top', label: '', items: [
    { key: 'dash', label: 'Dashboard', icon: 'grid', href: A, gate: true }
  ]},

  { key: 'people', label: 'People', icon: 'people', items: [
    { key: 'waiting', label: 'Waiting for you', icon: 'inbox', tabs: [
      { key: 'waiting', label: 'Everything', href: A + '/requests', gate: ['memberships', 'volunteers', 'enquiries'], sum: true },
      { key: 'newmem', label: 'New memberships', href: A + '/members?status=guest', gate: 'memberships', alert: 'guests' },
      { key: 'vols', label: 'Volunteers', href: A + '/volunteers?status=new', quiet: A + '/volunteers', gate: 'volunteers', alert: 'newVolunteers' },
      { key: 'enq', label: 'Enquiries', href: A + '/enquiries?status=new', quiet: A + '/enquiries', gate: 'enquiries', alert: 'newEnquiries' }
    ]},
    { key: 'members', label: 'Members and volunteers', icon: 'people', href: A + '/members', gate: ['members', 'memberships'] },
    { key: 'notices', label: 'Notices', icon: 'bell', href: A + '/notices', gate: 'notices', total: 'notices' }
  ]},

  { key: 'leads', label: 'Donation leads', icon: 'phone', items: [
    { key: 'leadsnow', label: 'Calls to make', icon: 'phone', href: A + '/leads', gate: 'leads', alert: 'leadsDue' },
    { key: 'leadsall', label: 'All leads', icon: 'people', href: A + '/leads/all', gate: 'leads', total: 'leads' },
    { key: 'leadsres', label: 'Lead results', icon: 'chart', href: A + '/leads/results', gate: 'leads' },
    { key: 'leadsadd', label: 'Add leads', icon: 'plus', href: A + '/leads/add', gate: 'leads' },
    { key: 'leadscon', label: 'Facebook, Instagram', icon: 'link', href: A + '/leads/connect', gate: 'admin' },
    { key: 'leadswa', label: 'WhatsApp Business', icon: 'letter', href: A + '/leads/whatsapp', gate: 'admin' }
  ]},

  { key: 'money', label: 'Donations', icon: 'heart', items: [
    { key: 'don', label: 'Donations', icon: 'heart', href: A + '/donations', gate: 'donations', total: 'donations' },
    { key: 'donlinks', label: 'Donation links', icon: 'link', href: A + '/donation-links', gate: 'donations', total: 'links' },
    { key: 'receiptgroup', label: 'Receipts', icon: 'receipt', sum: true, tabs: [
      { key: 'receipts', label: 'All receipts', href: A + '/receipts', gate: 'donations', total: 'donations' },
      { key: 'memreceipts', label: 'Membership receipts', href: A + '/membership-receipts', gate: 'memberships', total: 'fees' }
    ]},
    { key: 'tax10bd', label: 'Form 10BD / 113', icon: 'check', href: A + '/tax-statement', gate: 'admin' },
    { key: 'form10ac', label: 'Form 10AC', icon: 'doc', href: A + '/form-10ac', gate: 'admin' },
    { key: 'payevents', label: 'Payment log', icon: 'list', href: A + '/payment-events', gate: 'admin', total: 'paymentEvents' },
    { key: 'donreport', label: 'Donation report', icon: 'chart', href: A + '/donation-report', gate: 'donations' }
  ]},

  { key: 'docs', label: 'Documents', icon: 'doc', items: [
    { key: 'certs', label: 'Certificates', icon: 'award', tabs: [
      { key: 'certtypes', label: 'Types and designs', href: A + '/certificates', gate: 'certificates' },
      { key: 'certgen', label: 'Give to members', href: A + '/certificates/generate', gate: 'certificates' },
      { key: 'certissued', label: 'Issued', href: A + '/certificates/issued', gate: 'certificates', total: 'certificates' }
    ]},
    { key: 'vcerts', label: 'Visitor certificates', icon: 'visitor', href: A + '/visitor-certificates', gate: 'certificates' },
    { key: 'letters', label: 'Appointment letters', icon: 'letter', href: A + '/appointments', gate: 'letters' },
    { key: 'certsign', label: 'Signature', icon: 'sign', href: A + '/certificates/signature', gate: 'admin' }
  ]},

  { key: 'reports', label: 'Reports', icon: 'chart', items: [
    { key: 'reports', label: 'All reports', icon: 'down', href: A + '/reports', gate: 'reports' },
    { key: 'verify', label: 'Verification log', icon: 'check', href: A + '/verification-log', gate: 'verification' }
  ]},

  { key: 'setup', label: 'Setup', icon: 'gear', items: [
    { key: 'foundation', label: 'Foundation details', icon: 'info', href: A + '/foundation', gate: 'admin' },
    { key: 'logo', label: 'Logo', icon: 'photo', href: A + '/logo', gate: 'admin' },
    { key: 'gateway', label: 'Payment gateway', icon: 'card', href: A + '/gateway', gate: 'admin' },
    { key: 'mail', label: 'Emails', icon: 'letter', tabs: [
      { key: 'maildesign', label: 'Mail design', href: A + '/mail/design/donation', gate: 'admin' },
      { key: 'mailsetup', label: 'Mail setup', href: A + '/mail/setup', gate: 'admin' },
      { key: 'mailsent', label: 'Sent emails', href: A + '/mail/sent', gate: 'admin' }
    ]},
    /* Blocked sits here rather than under Members because blocking is an
       access decision, not a membership one. */
    { key: 'team', label: 'Team access', icon: 'key', tabs: [
      { key: 'managers', label: 'Managers', href: A + '/managers', gate: 'admin' },
      { key: 'users', label: 'All users', href: A + '/users', gate: 'admin', total: 'users' },
      { key: 'blocked', label: 'Blocked', href: A + '/blocked', gate: 'admin', total: 'blocked' }
    ]},
    { key: 'form', label: 'Donation form', icon: 'form', href: A + '/form', gate: 'admin' }
  ]},

  /* Never grantable: separate routers with no entry in the manager allow table. */
  { key: 'website', label: 'Website setup', icon: 'globe', items: [
    { key: 'cmshome', label: 'Home page', icon: 'home', href: A + '/cms/page/index', gate: 'admin' },
    { key: 'cms', label: 'Other pages', icon: 'doc', href: A + '/cms', gate: 'admin' },
    { key: 'media', label: 'Photos and videos', icon: 'photo', href: A + '/cms/media', gate: 'admin' },
    { key: 'gallery', label: 'Gallery', icon: 'frame', href: A + '/gallery', gate: 'admin' },
    { key: 'press', label: 'Press', icon: 'news', href: A + '/press', gate: 'admin' },
    { key: 'board', label: 'Board members', icon: 'badge', href: A + '/board', gate: 'admin' },
    { key: 'places', label: 'Offices and branches', icon: 'pin', href: A + '/places', gate: 'admin' },
    { key: 'partners', label: 'Partners', icon: 'shake', href: A + '/partners', gate: 'admin' },
    { key: 'social', label: 'Social links', icon: 'link', href: A + '/social', gate: 'admin' }
  ]}
];

/**
 * The menu this person may see, with counts and "you are here" resolved.
 * Every count is optional: a missing one shows the link with no number.
 */
function adminNav({ admin, managerSections, counts, here }) {
  const held = managerSections || [];
  const n = counts || {}, unread = n.unread || n;
  const may = gate => gate === true || admin ||
    (gate !== 'admin' && [].concat(gate).some(g => held.includes(g)));
  const resolve = p => ({
    ...p,
    href: p.quiet && !n[p.alert] ? p.quiet : p.href,
    on: p.key === here,
    alertCount: (p.alert && unread[p.alert]) || 0,
    totalCount: (p.total && n[p.total]) || 0
  });

  return NAV.map(s => ({
    ...s,
    items: s.items.map(item => {
      if (!item.tabs) return may(item.gate) ? { ...resolve(item), tabs: [] } : null;
      const tabs = item.tabs.filter(t => may(t.gate)).map(resolve);
      if (!tabs.length) return null;
      const alerts = tabs.reduce((sum, t) => sum + t.alertCount, 0);
      tabs.forEach(t => { if (t.sum) t.alertCount = alerts; });
      return {
        ...item, tabs, href: tabs[0].href,
        on: tabs.some(t => t.on),
        alertCount: alerts,
        // Only where the tabs hold different things that add up, like receipts.
        totalCount: item.sum ? tabs.reduce((n, t) => n + t.totalCount, 0) : 0
      };
    }).filter(Boolean)
  })).filter(s => s.items.length).map(s => ({
    ...s,
    mine: s.items.some(i => i.on),
    alertCount: s.items.reduce((sum, i) => sum + i.alertCount, 0)
  }));
}

/* The same numbers for the bell and for a page that is already open:
   { badges: { 's:people': [alerts, total], ... }, bell: [{ key, label, n, href }] } */
function navNumbers(sections) {
  const badges = {}, bell = [];
  sections.forEach(s => {
    badges['s:' + s.key] = [s.alertCount, 0];
    s.items.forEach(i => {
      badges['i:' + i.key] = [i.alertCount, i.totalCount];
      i.tabs.forEach(t => { badges['t:' + t.key] = [t.alertCount, 0]; });
      (i.tabs.length ? i.tabs : [i]).forEach(t => { if (t.alert) bell.push({ key: t.key, label: t.label, n: t.alertCount, href: t.href }); });
    });
  });
  return { badges, bell };
}

module.exports = { adminNav, navNumbers };

/* One page of the "Members and volunteers" list.

   Members and volunteers are kept apart in the database, because they are two
   things: a member has an account and pays a fee, a volunteer filled in the form
   on the website. Here everybody is on one list, once: somebody who is both
   (linked by a login, or the same email AND mobile number) has both labels.

   Whether two records are one person cannot be asked of the database in one
   query that works on Postgres, MySQL and sqlite. So a few short columns of
   everybody are read, matched and sorted here, and the rest (photo, payments,
   certificates, the volunteer's message) only for the people on the page. */
'use strict';
const m = require('../models');

const PER = [10, 25, 50, 100, 200];
const same = (email, phone) => String(email || '').trim().toLowerCase() + '|' + String(phone || '').replace(/\D/g, '').slice(-10);
const words = list => list.filter(Boolean).join(' ').toLowerCase();

/* view: 'all', 'guest' (fee not received) or 'volunteers'. forms: may this
   person see volunteers. show: 'all' or one of the marks in `is`. */
async function page(view, { forms: seesForms, q = '', show = 'all', sort = 'new', per = 25, at = 1 }) {
  const raw = true;
  const [users, forms, links, homes, blocks] = await Promise.all([
    view === 'volunteers' ? [] : m.User.findAll({ raw, where: { role: 'member', ...(view === 'guest' && { status: 'guest' }) }, attributes: ['id', 'name', 'email', 'phone', 'city', 'status', 'memberId', 'membershipValidTill', 'createdAt'] }),
    view === 'guest' || !seesForms ? [] : m.Volunteer.findAll({ raw, attributes: ['id', 'name', 'email', 'phone', 'city', 'status', 'createdAt'] }),
    m.VolunteerLogin.findAll({ raw, attributes: ['volunteerId', 'userId'] }),
    m.MemberDetail.findAll({ raw, attributes: ['userId', 'state', 'district'] }),
    m.UserAccess.findAll({ raw, where: { blocked: true }, attributes: ['userId'] })
  ]);
  const out = new Set(blocks.map(b => b.userId)), home = new Map(homes.map(h => [h.userId, h])), loginOf = new Map(links.map(l => [l.volunteerId, l.userId]));
  const now = Date.now(), soon = now + 30 * 864e5, byId = new Map(), byContact = new Map();
  const people = users.map(u => {
    const active = u.status === 'active', till = u.membershipValidTill ? +new Date(u.membershipValidTill) : 0, h = home.get(u.id);
    const p = { user: u.id, forms: [], home: h, name: u.name, when: +new Date(u.createdAt), words: words([u.name, u.email, u.phone, String(u.phone).replace(/\D/g, ''), u.memberId, u.city, h && h.district, h && h.state]),
      is: { member: active, unpaid: !active, over: active && till <= now, soon: active && till > now && till < soon, out: out.has(u.id) } };
    byId.set(u.id, p); byContact.set(same(u.email, u.phone), p);
    return p;
  });
  for (const f of forms) {
    const login = loginOf.get(f.id);
    let p = byId.get(login) || byContact.get(same(f.email, f.phone));
    if (!p) people.push(p = { user: null, forms: [], login, name: f.name, when: +new Date(f.createdAt), words: words([f.name, f.email, f.phone, String(f.phone).replace(/\D/g, ''), f.city]), is: {} });
    p.forms.push(f.id); p.is.volunteer = p.is[f.status] = true;
  }

  const count = { all: people.length };
  for (const p of people) for (const k in p.is) if (p.is[k]) count[k] = (count[k] || 0) + 1;
  const asked = q.toLowerCase().split(/\s+/).filter(Boolean), digits = q.replace(/[\s+()-]/g, '');
  if (/^\d{5,}$/.test(digits)) asked.splice(0, asked.length, digits.slice(-10));          // a mobile number, however it was typed
  const found = people.filter(p => (show === 'all' || p.is[show]) && asked.every(w => p.words.includes(w)));
  const abc = new Intl.Collator('en', { sensitivity: 'base' });
  found.sort(sort === 'name' ? (a, b) => abc.compare(a.name, b.name) || b.when - a.when : sort === 'old' ? (a, b) => a.when - b.when : (a, b) => b.when - a.when);

  const pages = Math.max(1, Math.ceil(found.length / per)), no = Math.min(Math.max(1, at), pages), rows = found.slice((no - 1) * per, no * per);
  return { people: await fill(rows, out), count, total: found.length, page: no, pages, from: rows.length ? (no - 1) * per + 1 : 0, to: (no - 1) * per + rows.length };
}

/* Everything the page shows about the people on it. */
async function fill(rows, out) {
  const ids = rows.map(p => p.user).filter(Boolean), fids = rows.flatMap(p => p.forms), where = { userId: ids };
  const [users, forms, payments, issues, cards] = await Promise.all([
    ids.length ? m.User.findAll({ where: { id: ids } }) : [],
    fids.length ? m.Volunteer.findAll({ where: { id: fids } }) : [],
    ids.length ? m.MembershipPayment.findAll({ where, order: [['paidAt', 'ASC']] }) : [],
    ids.length ? m.CertificateIssue.findAll({ where, attributes: ['userId'] }) : [],
    ids.length ? m.IdCardProfile.findAll({ where, attributes: ['userId', 'photoUrl'] }) : []
  ]);
  const user = new Map(users.map(u => [u.id, u])), form = new Map(forms.map(f => [f.id, f])), photo = new Map(cards.map(c => [c.userId, c.photoUrl]));
  const paid = new Map(payments.map(p => [p.userId, p])), certs = {};                      // the last payment wins
  issues.forEach(i => { certs[i.userId] = (certs[i.userId] || 0) + 1; });
  return rows.map(p => ({ u: user.get(p.user) || null, forms: p.forms.map(id => form.get(id)).filter(Boolean).sort((a, b) => b.createdAt - a.createdAt), login: p.login, home: p.home,
    paid: paid.get(p.user), certs: certs[p.user] || 0, photo: photo.get(p.user), out: out.has(p.user), is: p.is })).filter(p => p.u || p.forms.length);
}
module.exports = { page, PER };

/* The member's own pages: gifts matched by email and mobile, the profile photo,
   an administrator looking in, unfinished payments and the forgotten password.
   Run:  npm run area:smoke   (nothing is kept, and no real email is sent) */
'use strict';
process.env.DB_DIALECT = 'sqlite'; process.env.PORT = process.env.PORT || '5925';
process.env.APP_BASE_URL = `http://127.0.0.1:${process.env.PORT}`; process.env.SESSION_SECRET = 'area-smoke';
require('../server');
const net = require('net'), fs = require('fs'), path = require('path');
const m = require('../models'), base = process.env.APP_BASE_URL, wait = ms => new Promise(r => setTimeout(r, ms));
let ok = 0, bad = 0;
const check = (n, y, d = '') => { y ? ok++ : bad++; console.log(`${y ? 'PASS' : 'FAIL'}  ${n}${y ? '' : '  << ' + d}`); };
const jars = {}, toks = {};
async function call(method, p, body, who = 'x') {
  const o = { method, redirect: 'manual', headers: { cookie: jars[who] || '' } };
  if (body) {
    if (!toks[who]) toks[who] = (await call('GET', '/portal/signin', null, who)).html.match(/name="_csrf" value="([^"]+)"/)[1];
    o.headers = { cookie: jars[who], 'content-type': 'application/x-www-form-urlencoded' }; o.body = new URLSearchParams({ _csrf: toks[who], ...body });
  }
  const r = await fetch(base + p, o), c = r.headers.get('set-cookie'); if (c) jars[who] = c.split(';')[0];
  return { status: r.status, to: r.headers.get('location') || '', html: await r.text(), type: r.headers.get('content-type') || '' };
}
const inbox = [], MAIL = 1025;
const post = net.createServer(s => {
  let data = null, buf = ''; s.write('220 t\r\n'); s.on('error', () => {}); s.on('data', d => {
    buf += d.toString('latin1');
    for (let i; (i = buf.indexOf('\r\n')) > -1;) {
      const l = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data !== null) { if (l === '.') { inbox.push(data); data = null; s.write('250 ok\r\n'); } else data += l + '\n'; }
      else if (/^EHLO/i.test(l)) s.write('250-t\r\n250 AUTH PLAIN LOGIN\r\n'); else if (/^AUTH/i.test(l)) s.write('235 ok\r\n');
      else if (/^DATA/i.test(l)) { data = ''; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) { s.write('221 b\r\n'); s.end(); } else s.write('250 ok\r\n');
    }
  });
});

(async () => {
  await wait(1500);
  const hash = await require('bcryptjs').hash('secret12', 4), mk = (name, email, phone, more) => m.User.create({ name, email, phone, role: 'member', status: 'guest', passwordHash: hash, ...more });
  const asha = await mk('Asha', 'asha@test.org', '9000000001'), ravi = await mk('Ravi', 'ravi@test.org', '9000000002');
  await mk('Boss', 'boss@test.org', '9000000009', { role: 'admin', status: 'active' });
  for (const w of ['asha', 'ravi', 'boss']) await call('POST', '/portal/signin', { email: w + '@test.org', password: 'secret12' }, w);
  let r;

  /* a gift made without signing in */
  const give = async (g, who = 'guest') => { const x = await call('POST', '/portal/pay/donation', { category: 'Environment', amount: '321', ...g }, who); const q = new URL(x.to, base).searchParams; return { orderId: q.get('orderId'), txnId: q.get('txnId') }; };
  const pay = o => call('POST', '/portal/pay/verify', { txnId: o.txnId, type: 'donation', razorpay_order_id: o.orderId, razorpay_payment_id: 'MOCK-' + o.txnId, razorpay_signature: 'MOCK' }, 'guest');
  const mine = await give({ name: 'Asha K', email: 'ASHA@test.org', phone: '+91 90000 00001' }); await pay(mine);
  const half = await give({ name: 'Other', email: 'asha@test.org', phone: '9111111111', amount: '777' }); await pay(half);
  const d = await m.Donation.findOne({ where: { txnId: mine.txnId } }), other = await m.Donation.findOne({ where: { txnId: half.txnId } });
  r = await call('GET', '/portal/member/donations', null, 'asha');
  check('a gift with the same email and mobile is in the profile', r.html.includes(`/portal/member/receipt/${d.id}`));
  check('...one with only the same email is not', !r.html.includes(`/receipt/${other.id}`) && !r.html.includes('₹777'));
  check('...its receipt opens for its owner', (await call('GET', `/portal/member/receipt/${d.id}/pdf`, null, 'asha')).type === 'application/pdf');
  check('...and for nobody else', (await call('GET', `/portal/member/receipt/${d.id}`, null, 'ravi')).status === 404 && (await call('GET', `/portal/member/receipt/${other.id}`, null, 'asha')).status === 404);
  check('the donation itself is not rewritten', (await d.reload()).userId === null && d.guest.name === 'Asha K');

  /* the photo */
  const png = 'data:image/png;base64,' + 'A'.repeat(4000);
  check('something that is not a JPEG is refused', (await call('POST', '/portal/member/photo', { photo: png }, 'asha')).to.endsWith('photo=bad'));
  const jpg = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'img', fs.readdirSync(path.join(__dirname, '..', '..', 'assets', 'img')).find(f => /\.jpe?g$/i.test(f) && fs.statSync(path.join(__dirname, '..', '..', 'assets', 'img', f)).size < 1e6))).toString('base64');
  r = await call('POST', '/portal/member/photo', { photo: 'data:image/jpeg;base64,' + jpg }, 'asha');
  const card = await m.IdCardProfile.findOne({ where: { userId: asha.id } }), file = card && card.photoFile && path.join(__dirname, '..', '..', 'uploads', card.photoFile);
  check('a photo is saved and shown', r.to.endsWith('photo=saved') && fs.existsSync(file) && (await call('GET', '/portal/member/profile', null, 'asha')).html.includes(card.photoUrl), r.to);
  await call('POST', '/portal/member/photo', { remove: '1' }, 'asha'); await wait(100);
  check('...and removed again, file included', !(await card.reload()).photoFile && !fs.existsSync(file));

  /* the first sign-in: details, then the fee */
  const nina = 'nina@test.org'; await call('POST', '/portal/signup', { name: 'Nina', email: nina, phone: '9000000077', password: 'secret12' }, 'nina');
  const home = async p => (await call('GET', p, null, 'nina')).to, W = '/portal/member/welcome', photo = 'data:image/jpeg;base64,' + jpg, step = b => call('POST', W, b, 'nina');
  check('a new account is asked for its details first', await home('/portal/member') === W && await home('/portal/member/fee') === W && (await call('GET', W, null, 'nina')).html.includes('Submit and continue'));
  check('...and cannot pay before that', (await call('POST', '/portal/pay/membership', { plan: 'annual' }, 'nina')).to === W && !await m.PaymentOrder.count({ where: { type: 'membership' } }));
  const full = { state: 'Odisha', district: 'Bhadrak', address: 'Gelpur, 756181' };
  check('a missing photo is asked for', (await step(full)).html.includes('Please add your photo'));
  r = await step({ ...full, district: 'Pune', photo }); check('a district of another state is refused, and the photo is kept', r.html.includes('choose your state and district') && r.html.includes('/uploads/member-') && r.html.includes('Gelpur, 756181'));
  check('an empty address is refused', (await step({ ...full, address: ' ' })).html.includes('write your address'));
  r = await step(full); check('then the fee comes', r.to === '/portal/member/fee' && (await call('GET', r.to, null, 'nina')).html.includes('Pay &amp; activate'));
  const nu = await m.User.findOne({ where: { email: nina } }), nd = await m.MemberDetail.findOne({ where: { userId: nu.id } });
  check('...the details are saved, and the profile opens', nu.address === full.address && nd.state === 'Odisha' && nd.district === 'Bhadrak' && (await call('GET', '/portal/member', null, 'nina')).html.includes('Hello, Nina') && await home(W) === '/portal/member');
  check('...the payment starts', (await call('POST', '/portal/pay/membership', { plan: 'annual' }, 'nina')).to.includes('/portal/pay/mock'));
  await call('POST', '/portal/member/profile', { name: 'Nina', phone: '9000000077', address: 'New', state: 'Odisha', district: 'Cuttack' }, 'nina'); check('state and district can be changed on Edit profile', (await nd.reload()).district === 'Cuttack');
  r = await call('GET', '/portal/admin/members/' + nu.id, null, 'boss'); check('the office sees them', r.html.includes('Cuttack') && (await call('GET', '/portal/admin/members.csv', null, 'boss')).html.includes('Cuttack'));
  await call('POST', '/portal/admin/members/' + nu.id + '/delete', { name: 'Nina' }, 'boss'); check('...and deleting the account removes them', !await m.MemberDetail.count({ where: { userId: nu.id } }));
  for (const e of ['asha', 'ravi']) await require('./ready-member')(e + '@test.org');

  /* an administrator looks in */
  check('a member cannot open another profile', (await call('POST', `/portal/admin/members/${asha.id}/open`, { a: 1 }, 'ravi')).status === 403);
  await call('POST', `/portal/admin/members/${asha.id}/open`, { a: 1 }, 'boss');
  check('an administrator sees the member’s page', (await call('GET', '/portal/member', null, 'boss')).html.includes('Hello, Asha'));
  check('...but can change nothing there', (await call('POST', '/portal/member/profile', { name: 'Changed' }, 'boss')).status === 403 && (await asha.reload()).name === 'Asha');
  r = await call('GET', '/portal/member/close-view', null, 'boss'); check('...and gets back to the admin', r.to === '/portal/admin/members/' + asha.id && !(await call('GET', '/portal/member', null, 'boss')).html.includes('Hello, Asha'));
  await call('POST', `/portal/admin/members/${ravi.id}/password`, { a: 1 }, 'boss');
  r = await call('GET', '/portal/admin/members/' + ravi.id, null, 'boss'); const pw = (r.html.match(/New password for Ravi:<\/strong> <span[^>]*>([^<]+)/) || [])[1];
  check('a new password is shown once', !!pw && !(await call('GET', '/portal/admin/members/' + ravi.id, null, 'boss')).html.includes(pw));
  check('...and works', [302, 303].includes((await call('POST', '/portal/signin', { email: 'ravi@test.org', password: pw || 'x' }, 'ravi2')).status));

  /* people to call */
  const shut = await give({ name: 'Closed It', email: 'c@test.org', phone: '9333333333' });
  check('closing the payment window is written down', (await call('POST', '/portal/pay/cancelled', { orderId: shut.orderId }, 'guest')).status === 204);
  await call('POST', '/portal/pay/cancelled', { orderId: mine.orderId }, 'guest');
  const lost = await give({ name: 'Just Left', email: 'l@test.org', phone: '9444444444' });
  await m.Donation.update({ createdAt: new Date(Date.now() - 36e5) }, { where: { txnId: lost.txnId }, silent: true });
  const back = await give({ name: 'Came Back', email: 'b@test.org', phone: '9555555555' }); await call('POST', '/portal/pay/cancelled', { orderId: back.orderId }, 'guest'); await wait(20); await pay(await give({ name: 'Came Back', email: 'b@test.org', phone: '9555555555' }));
  const list = await require('../utils/unpaid').unpaid(), of = n => list.find(x => x.name === n) || {};
  check('cancelled and unfinished payments are listed with who to call', of('Closed It').kind === 'Cancelled' && of('Closed It').phone === '9333333333' && of('Just Left').kind === 'Not finished' && of('Just Left').what === 'Environment', JSON.stringify(list));
  check('...not the ones who paid', !of('Came Back').name && !of('Asha K').name);
  r = await call('GET', '/portal/admin/payment-events?period=all', null, 'boss'); check('...and the payment log shows them', r.html.includes('Closed It') && r.html.includes('c@test.org') && r.html.includes('tel:9333333333'));

  /* forgot password */
  check('without a mail account the page says to call', (await call('GET', '/portal/forgot')).html.includes('cannot send emails'));
  await new Promise(done => post.listen(MAIL, done));
  await require('../utils/settings').set('mail', { host: '127.0.0.1', port: MAIL, user: 'u', pass: 'p', fromEmail: 'office@test.org' });
  const a = await call('POST', '/portal/forgot', { login: 'nobody@test.org' }), b = await call('POST', '/portal/forgot', { login: '90000 00001' });
  check('the answer is the same for a stranger', a.status === 200 && a.html.includes('If there is an account') && b.html.includes('If there is an account'));
  for (let i = 0; i < 60 && !inbox.length; i++) await wait(80);
  const text = (inbox[0] || '').replace(/=\n/g, '').replace(/=3D/g, '='), link = (text.match(/\/portal\/reset\/[\w.-]+/) || [])[0];
  check('one email arrives, with a link', inbox.length === 1 && !!link && text.includes('asha@test.org'), String(inbox.length));
  check('the link opens a form', (await call('GET', link)).html.includes('Choose a new password'));
  check('a changed link does not', (await call('GET', link.replace(/reset\/\d+/, 'reset/' + ravi.id))).html.includes('This link has ended') && (await call('GET', link.slice(0, -3) + 'abc')).html.includes('This link has ended'));
  check('a short password is refused', (await call('POST', link, { password: 'short' })).html.includes('at least 8'));
  r = await call('POST', link, { password: 'brand-new-1' }); check('a good one is saved', r.to === '/portal/signin?reset=1');
  check('...and signs in', (await call('POST', '/portal/signin', { email: 'asha@test.org', password: 'brand-new-1' }, 'asha2')).to === '/portal/member');
  check('the link works only once', (await call('POST', link, { password: 'another-one-2' })).html.includes('This link has ended'));

  /* members and volunteers on one list */
  const vol = (name, email, phone) => m.Volunteer.create({ name, email, phone, interests: 'Health' }), only = await vol('Only Volunteer', 'only@test.org', '9666666666'); await vol('Asha V', 'ASHA@test.org', '+91 9000000001'); await vol('Fake Boss', 'boss@test.org', '1');
  r = await call('GET', '/portal/admin/members', null, 'boss'); const cards = r.html.split('<li class="mb"').slice(1), cardOf = n => cards.filter(c => c.includes(n));
  check('one list has members and volunteers, each person once', cardOf('asha@test.org').length === 1 && /pill vol/.test(cardOf('asha@test.org')[0]) && cardOf('only@test.org').length === 1 && /pill vol">New</.test(cardOf('only@test.org')[0]) && !/pill mem/.test(cardOf('only@test.org')[0]), cards.length + '');
  check('...and the volunteer page only volunteers', !(await call('GET', '/portal/admin/volunteers', null, 'boss')).html.includes('ravi@test.org'));
  /* page by page */
  await m.User.bulkCreate(Array.from({ length: 60 }, (_, i) => ({ name: 'Page Person ' + String(i + 1).padStart(2, '0'), email: `pp${i}@test.org`, phone: '98' + String(10000000 + i), passwordHash: 'x', status: 'guest' })));
  const M = '/portal/admin/members', on = h => h.split('<li class="mb"').length - 1, list1 = async q => (await call('GET', M + q, null, 'boss')).html;
  r = await list1('?q=page+person&per=25&sort=name'); check('one page of the list, in order', on(r) === 25 && r.includes('Page Person 01') && !r.includes('Page Person 26') && /1 to 25<\/b> of <b>60/.test(r));
  r = await list1('?q=page+person&page=3'); check('...the last page has the rest, and the size is remembered', on(r) === 10 && r.includes('Page Person 60') && /51 to 60/.test(r) && !/rel="next"/.test(r));
  check('...a page that is not there shows the last one', on(await list1('?q=page+person&page=999')) === 10);
  check('...any size from the list, nothing else', on(await list1('?q=page+person&per=100')) === 60 && on(await list1('?q=page+person&per=7')) === 60);
  check('a mobile number is found however it is typed', on(await list1('?q=%2B91+98100+00005')) === 1);
  check('the boxes choose who is shown', !(await list1('?show=volunteer')).includes('Page Person') && on(await list1('?show=unpaid&per=200')) >= 60);
  check('cards show the same people', on(await list1('?look=cards&q=page+person&per=10')) === 10 && (await list1('')).includes('class="mb-list tiles"'));
  await list1('?look=list&per=200');
  const vf = await m.Volunteer.findOne({ where: { email: 'only@test.org' } }); r = await call('POST', `/portal/admin/volunteers/${vf.id}/status`, { status: 'contacted', from: 'members' }, 'boss'); check('a volunteer’s status is saved from the list', r.to === M && (await vf.reload()).status === 'contacted');
  await m.ManagerAccess.create({ userId: ravi.id, sections: ['members'], active: true }); r = await call('GET', '/portal/admin/members', null, 'ravi2'); check('a manager without that section sees no volunteers', r.status !== 200 || !r.html.includes('only@test.org'));
  await m.ManagerAccess.destroy({ where: {} });
  const before = (await m.User.findOne({ where: { email: 'boss@test.org' } })).passwordHash, fake = await m.Volunteer.findOne({ where: { email: 'boss@test.org' } });
  r = await call('POST', `/portal/admin/volunteers/${fake.id}/login`, { a: 1 }, 'boss'); check('a volunteer form cannot change an administrator’s password', r.status === 400 && (await m.User.findOne({ where: { email: 'boss@test.org' } })).passwordHash === before);
  r = await call('POST', `/portal/admin/volunteers/${only.id}/login`, { a: 1 }, 'boss'); check('a volunteer login shows its password once, not in the address', /\/members\/\d+#signin$/.test(r.to) && (await call('GET', r.to.split('#')[0], null, 'boss')).html.includes('New password for Only Volunteer'), r.to);
  await call('POST', `/portal/admin/volunteers/${only.id}/delete`, { a: 1 }, 'boss'); check('a volunteer form can be deleted, and the account stays', !await m.Volunteer.findByPk(only.id) && !!await m.User.findOne({ where: { email: 'only@test.org' } }));

  /* deleting */
  const online = await m.Donation.create({ kind: 'member', userId: asha.id, category: 'Environment', amount: 100, status: 'paid', txnId: 'ON1', receiptNo: 'TKF-R-2026-ABC123', paidAt: new Date() });
  const byHand = async mode => { await call('POST', '/portal/admin/donations/offline', { mode, amount: '100', name: 'By ' + mode }, 'boss'); const o = await m.OfflineDonation.findOne({ order: [['id', 'DESC']] }); return o.donationId; };
  const cash = await byHand('cash'), bank = await byHand('bank'), del = (id, w = 'boss') => call('POST', `/portal/admin/donations/${id}/delete`, { a: 1 }, w);
  r = await call('GET', '/portal/admin/donations', null, 'boss'); check('Delete is offered on cash donations only', r.html.includes(`/donations/${cash}/delete`) && !r.html.includes(`/donations/${bank}/delete`) && !r.html.includes(`/donations/${online.id}/delete`));
  check('a member cannot delete a donation', (await del(cash, 'ravi2')).to !== '/portal/admin/donations?saved=deleted' && !!await m.Donation.findByPk(cash));
  check('an online or bank donation is never deleted', (await del(online.id)).to.endsWith('error=notcash') && (await del(bank)).to.endsWith('error=notcash') && await m.Donation.count({ where: { id: [online.id, bank] } }) === 2);
  check('a cash donation is deleted with its entry', (await del(cash)).to.endsWith('saved=deleted') && !await m.Donation.findByPk(cash) && !await m.OfflineDonation.findOne({ where: { donationId: cash } }));
  await require('../utils/membership').activate({ user: await m.User.findByPk(asha.id), MembershipPayment: m.MembershipPayment, plan: 'annual', mode: 'cash' });
  const ct = await m.Certificate.create({ title: 'T' }); await m.CertificateIssue.create({ certificateId: ct.id, userId: asha.id, serial: 'TKF-C-2026-ABC123' });
  const out = (name, w = 'boss') => call('POST', `/portal/admin/members/${asha.id}/delete`, { name }, w);
  await out('Asha', 'ravi2'); check('a member needs the right name typed, by an administrator', (await out('Wrong')).to.includes('error=name') && !!await m.User.findByPk(asha.id));
  r = await out(' asha '); check('...and is then deleted', r.to.includes('saved=deleted') && !await m.User.findByPk(asha.id) && !await m.MembershipPayment.count({ where: { userId: asha.id } }) && !await m.CertificateIssue.count({ where: { userId: asha.id } }), r.to + r.status);
  await online.reload(); check('their donation stays, with their name', online.userId === null && online.guest.name === 'Asha' && (await call('GET', '/portal/receipt/ON1/pdf')).type === 'application/pdf');
  check('they are signed out', (await call('GET', '/portal/member', null, 'asha2')).to === '/portal/signin');

  console.log(`\n${ok}/${ok + bad} passed`); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });

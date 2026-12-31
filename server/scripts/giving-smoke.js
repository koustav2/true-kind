/* Donation links, leads, payment safety, gateway settings and automatic emails,
   end to end, with a small mail server running inside the test.
   Run:  node server/scripts/giving-smoke.js */
process.env.DB_DIALECT = 'sqlite'; process.env.PORT = '3990'; process.env.APP_BASE_URL = 'http://localhost:3990'; process.env.SESSION_SECRET = 'test-secret';
for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'NODE_ENV']) process.env[k] = '';
const net = require('net'), crypto = require('crypto');
process.env.BULK_MAIL_GAP_MS = '20';
require('../server');
const m = require('../models'), rzp = require('../utils/razorpay'), meta = require('../utils/meta'), settings = require('../utils/settings');
const base = 'http://localhost:3990', jars = {}, wait = ms => new Promise(r => setTimeout(r, ms));
let bad = 0; const check = (n, ok, extra) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok || !extra ? '' : '  ' + extra}`); };
async function call(method, path, body, who = 'admin', headers = {}) {
  const o = { method, redirect: 'manual', headers: { cookie: jars[who] || '', ...headers } };
  if (body && typeof body === 'object') { o.headers['content-type'] = 'application/x-www-form-urlencoded'; o.body = new URLSearchParams({ _csrf: await token(who), ...body }); } else if (body) o.body = body;
  o.headers.cookie = jars[who] || '';
  const r = await fetch(base + path, o), c = r.headers.get('set-cookie'); if (c) jars[who] = c.split(';')[0];
  r.html = await r.text(); r.to = r.headers.get('location') || ''; return r;
}
const toks = {};
async function token(who) { if (!toks[who]) toks[who] = (await call('GET', '/portal/signin', null, who)).html.match(/name="_csrf" value="([^"]+)"/)[1]; return toks[who]; }
const until = async (fn, ms = 9000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(60)) { const v = await fn(); if (v) return v; } return null; };

/* Accepts any login and keeps every message. */
const inbox = [];
net.createServer(s => {
  let data = null; s.write('220 test\r\n');
  let buf = ''; s.on('error', () => {}); s.on('data', d => {
    buf += d.toString('latin1');
    for (let i; (i = buf.indexOf('\r\n')) > -1;) {
      const line = buf.slice(0, i); buf = buf.slice(i + 2);
      if (data !== null) { if (line === '.') { inbox.push(data); data = null; s.write('250 ok\r\n'); } else data += line + '\n'; continue; }
      if (/^EHLO/i.test(line)) s.write('250-test\r\n250 AUTH PLAIN LOGIN\r\n');
      else if (/^AUTH/i.test(line)) s.write('235 ok\r\n');
      else if (/^DATA/i.test(line)) { data = ''; s.write('354 go\r\n'); }
      else if (/^QUIT/i.test(line)) { s.write('221 bye\r\n'); s.end(); } else s.write('250 ok\r\n');
    }
  });
}).listen(1025);

(async () => {
  await wait(1500);
  const bcrypt = require('bcryptjs'), hash = await bcrypt.hash('admin123', 4);
  await m.User.create({ name: 'Admin', email: 'admin@test.org', phone: '1', role: 'admin', status: 'active', passwordHash: hash });
  const mgr = await m.User.create({ name: 'Caller One', email: 'mgr@test.org', phone: '2', role: 'member', status: 'active', passwordHash: hash });
  await m.ManagerAccess.create({ userId: mgr.id, sections: ['leads'], active: true });
  await m.User.create({ name: 'New Member', email: 'mem@test.org', phone: '3', role: 'member', status: 'guest', passwordHash: hash });
  for (const [w, e] of [['admin', 'admin@test.org'], ['mgr', 'mgr@test.org'], ['mem', 'mem@test.org']]) await call('POST', '/portal/signin', { email: e, password: 'admin123' }, w);
  let r;

  /* sign-in: email or mobile number, and how long it lasts */
  const other = await bcrypt.hash('other123', 4);
  await m.User.create({ name: 'Phone One', email: 'p1@test.org', phone: '+91 98765 43210', role: 'member', status: 'guest', passwordHash: hash });
  await m.User.create({ name: 'Phone Two', email: 'p2@test.org', phone: '9876543210', role: 'member', status: 'guest', passwordHash: other });
  await m.User.create({ name: 'Same A', email: 's1@test.org', phone: '9000012345', role: 'member', status: 'guest', passwordHash: hash });
  await m.User.create({ name: 'Same B', email: 's2@test.org', phone: '9000012345', role: 'member', status: 'guest', passwordHash: hash });
  for (const e of ['mem', 'p1', 'p2']) await require('./ready-member')(e + '@test.org');
  let who = 0; const enter = async (email, password, keep) => { const w = 'in' + ++who; const x = await call('POST', '/portal/signin', { email, password, ...(keep ? { keep: '1' } : {}) }, w); x.who = w; return x; };
  r = await enter('98765 43210', 'admin123'); check('a mobile number signs in, however it was typed', r.to === '/portal/member'); check('...into the right account', (await call('GET', '/portal/member', null, r.who)).html.includes('Phone One'));
  r = await enter('+919876543210', 'other123'); check('a shared number goes by the password', (await call('GET', '/portal/member', null, r.who)).html.includes('Phone Two'));
  check('a number and password that fit two accounts open neither', (await enter('9000012345', 'admin123')).status === 200);
  check('a wrong password or part of a number does not sign in', (await enter('9876543210', 'nope')).status === 200 && (await enter('3210', 'admin123')).status === 200 && (await enter('%', 'admin123')).status === 200);
  r = await enter('mem@test.org', 'admin123', true); const days = (new Date((r.headers.get('set-cookie').match(/Expires=([^;]+)/) || [])[1]) - Date.now()) / 864e5; check('keep me signed in lasts 30 days', days > 29 && days < 31);
  r = await enter('mem@test.org', 'admin123'); check('...and without it, until the browser closes', !/Expires=/i.test(r.headers.get('set-cookie') || ''));

  /* links */
  r = await call('POST', '/portal/admin/donation-links', { title: 'x', amount: '100' }); check('a link needs a name', /error=title/.test(r.to));
  r = await call('POST', '/portal/admin/donation-links', { title: 'Blankets', amount: '-5' }); check('...and a sensible amount', /error=amount/.test(r.to));
  r = await call('POST', '/portal/admin/donation-links', { title: 'Blankets <b>', amount: '500', category: 'Environment', message: 'Hello' });
  const code = (r.to.match(/made=(\w+)/) || [])[1]; check('a link is made', !!code, r.to);
  r = await call('GET', '/portal/admin/donation-links?made=' + code); check('...and shown to copy', r.html.includes('/give/' + code));
  r = await call('GET', '/give/' + code, null, 'don'); check('the public page shows it, safely', r.status === 200 && r.html.includes('Blankets &lt;b&gt;') && /name="amount"[^>]*value="500"[^>]*readonly/.test(r.html.replace(/\n/g, ' ')));
  const donor = { name: 'Asha =1+1', email: 'asha@example.org', phone: '9876543210' };
  r = await call('POST', '/portal/pay/donation', { ...donor, link: code, amount: '1', category: 'Health & Safety' }, 'don');
  let q = new URLSearchParams(r.to.split('?')[1]); const t1 = q.get('txnId'), o1 = q.get('orderId');
  let d = await m.Donation.findOne({ where: { txnId: t1 } }); check('a set amount and programme cannot be changed by the browser', d.amount === 50000 && d.category === 'Environment');

  /* mail not set up yet */
  const pay = (o, extra, who = 'don') => call('POST', '/portal/pay/verify', { razorpay_order_id: o, razorpay_payment_id: 'MOCK-' + o, razorpay_signature: 'x', ...extra }, who);
  r = await call('POST', '/portal/pay/donation', { ...donor, amount: '100000', category: 'Environment' }, 'don'); const t2 = new URLSearchParams(r.to.split('?')[1]).get('txnId');
  r = await pay(o1, { txnId: t2, type: 'donation' }); await d.reload();
  check('paying one donation never marks another as paid', d.status === 'paid' && (await m.Donation.findOne({ where: { txnId: t2 } })).status !== 'paid');
  const row = await until(() => m.MailLog.findOne({ where: { kind: 'donation' } })); check('without a mail account the letter is kept for later', row && row.status === 'notset');
  r = await pay('MOCK-made-up'); check('an order we never made is refused', r.status === 404);

  /* membership cannot be bought with a small donation */
  r = await call('POST', '/portal/pay/donation', { amount: '1', category: 'Environment' }, 'mem'); q = new URLSearchParams(r.to.split('?')[1]);
  await pay(q.get('orderId'), { txnId: q.get('txnId'), type: 'membership', plan: 'annual' }, 'mem');
  check('a ₹1 donation cannot become a membership', (await m.User.findOne({ where: { email: 'mem@test.org' } })).status === 'guest');

  /* mail setup: an address is enough when its provider is known */
  const mlr = require('../utils/mailer'); check('the mail server is found from the address', (await mlr.findServer('a@gmail.com')).host === 'smtp.gmail.com');
  /* mail setup */
  r = await call('POST', '/portal/admin/mail/setup', { host: 'bad host!', port: '465', user: 'u', pass: 'p', fromEmail: 'a@b.org' }); r = await call('GET', '/portal/admin/mail/setup'); check('a wrong server name is refused', r.html.includes('not written correctly'));
  await call('POST', '/portal/admin/mail/setup', { host: 'localhost', port: '1025', user: 'u', pass: 'mail-pass-1', fromEmail: 'office@test.org', fromName: 'Office' });
  r = await call('GET', '/portal/admin/mail/setup'); check('the mail password is never shown again', r.html.includes('Emails go out from office@test.org') && !r.html.includes('mail-pass-1'));
  check('...and is encrypted in the database', !JSON.stringify(await m.AppSetting.findAll()).includes('mail-pass-1'));
  r = await call('GET', '/api/content/mail', null, 'don'); check('...and not readable by the public', r.html === '{}');
  await call('POST', `/portal/admin/mail/sent/${row.id}/again`, {});
  let mail = await until(() => inbox.find(x => x.includes('asha@example.org')));
  check('the kept letter can be sent, with receipt and certificate', !!mail && (mail.match(/Content-Type: application\/pdf/g) || []).length === 2 && /From: Office <office@test.org>/.test(mail), mail && mail.slice(0, 400));
  const pdfs = [...(mail || '').matchAll(/Content-Type: application\/pdf[\s\S]*?\n\n([A-Za-z0-9+/=\n]+)/g)].map(x => Buffer.from(x[1], 'base64'));
  check('...both are whole PDFs', pdfs.length === 2 && pdfs.every(p => p.subarray(0, 5).toString() === '%PDF-' && p.includes('%%EOF')));
  const vc = await m.VisitorCertificate.findOne(); r = await call('GET', '/verify/' + (vc && vc.serial), null, 'don'); check('the donor certificate verifies', r.status === 200 && r.html.includes('Asha'));
  await call('POST', `/portal/admin/mail/sent/${row.id}/again`, {}); check('sending twice makes one certificate', (await m.VisitorCertificate.count({ where: { email: 'asha@example.org' } })) === 1);
  r = await call('GET', `/portal/admin/visitor-certificates/${vc.id}.pdf`); check('...which the office can print', r.html.startsWith('%PDF')); r = await call('GET', '/portal/admin/visitor-certificates'); check('...and find', r.status === 200 && r.html.includes(vc.serial));

  /* a new member, browser and webhook at the same moment */
  inbox.length = 0; r = await call('POST', '/portal/pay/membership', { plan: 'annual' }, 'mem'); q = new URLSearchParams(r.to.split('?')[1]); const oid = q.get('orderId');
  const hook = (id, notes) => fetch(base + '/portal/pay/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'MOCK-' + id, order_id: id, status: 'captured', amount: 1, notes } } } }) });
  await Promise.all([pay(oid, { type: 'donation', plan: 'monthly' }, 'mem'), hook(oid, { txnId: q.get('txnId'), type: 'donation' })]);
  const mp = await m.MembershipPayment.findAll(); check('paid once, activated once, on the plan that was paid for', mp.length === 1 && mp[0].plan === 'annual' && mp[0].amount === 100000, JSON.stringify(mp));
  mail = await until(() => inbox.find(x => x.includes('mem@test.org'))); await wait(300);
  check('a new member gets one welcome with three PDFs', inbox.length === 1 && (mail.match(/Content-Type: application\/pdf/g) || []).length === 3, String(inbox.length));
  inbox.length = 0; r = await call('POST', '/portal/pay/membership', { plan: 'monthly' }, 'mem'); await pay(new URLSearchParams(r.to.split('?')[1]).get('orderId'), {}, 'mem'); await wait(500); check('a renewal is not welcomed again', inbox.length === 0);

  /* design */
  r = await call('POST', '/portal/admin/mail/design/donation', { do: 'preview', subject: 'Hi {name}', heading: 'H', message: '<script>x</script> {amount}', colour: 'red', link: 'javascript:alert(1)', button: 'Go' });
  const j = JSON.parse(r.html); check('the preview is live and safe', j.subject === 'Hi Sample Name' && j.html.includes('&lt;script&gt;') && !j.html.includes('javascript:') && j.html.includes('₹2,500') && j.html.includes('linear-gradient'));
  await call('POST', '/portal/admin/mail/design/donation', { do: 'save', subject: 'Off', message: 'm' }); await call('POST', '/portal/admin/donations/offline', { name: 'Cash Donor', amount: '50', mode: 'cash', email: 'cash@example.org' }); await wait(400);
  check('a switched-off letter is not sent', inbox.length === 0 && !(await m.MailLog.findOne({ where: { email: 'cash@example.org' } })));
  await call('POST', '/portal/admin/mail/design/donation', { do: 'reset' }); await call('POST', '/portal/admin/donations/offline', { name: 'Cash Two', amount: '50', mode: 'cash', email: 'cash2@example.org' });
  check('a cash donation is thanked too', !!await until(() => inbox.find(x => x.includes('cash2@example.org'))));
  for (const f of ['donation/receipt', 'donation/certificate', 'welcome/letter', 'welcome/idcard', 'welcome/receipt']) { r = await call('GET', `/portal/admin/mail/sample/${f}.pdf`); check('sample ' + f, r.html.startsWith('%PDF')); }

  /* leads */
  const sheet = 'id\tcreated_time\tcampaign_name\tplatform\tfull_name\tphone_number\temail\tcity\nl:1234567890123\t2026\tAd "A"\tig\tRavi Das\tp:+919811111111\tr@x.org\tPuri\nl:1234567890124\t2026\tAd A\tfb\tNo Phone\t\t\t\nl:1234567890125\t2026\tAd A\tfb\tRavi Again\t09811111111\t\t';
  r = await call('POST', '/portal/admin/leads/import', { sheet, assignedTo: 'share' }, 'mgr'); check('a Facebook file is read; repeats and empty numbers are not added', /added=1&again=1&bad=1/.test(r.to), r.to);
  r = await call('POST', '/portal/admin/leads/import', { sheet: 'a,b\n1,2' }); check('a file with no phone column is explained', /error=columns/.test(r.to));
  let l = await m.Lead.findOne(); check('...with its source', l.source === 'instagram' && l.name === 'Ravi Das' && l.city === 'Puri');
  r = await call('GET', '/portal/admin/leads', null, 'mgr'); check('it is waiting to be called', r.html.includes('Ravi Das'));
  r = await call('POST', `/portal/admin/leads/${l.id}/call`, {}, 'mgr'); check('a call needs a result', /m=outcome/.test(r.to));
  await call('POST', `/portal/admin/leads/${l.id}/call`, { outcome: 'noanswer', nextCallOn: '2020-01-01', then: 'stay' }, 'mgr'); await l.reload();
  check('no answer: called again tomorrow, never lost', l.status === 'callback' && l.nextCallOn === require('../utils/leads').today(1) && l.calls === 1);
  r = await call('POST', `/portal/admin/leads/${l.id}/call`, { outcome: 'spoke', status: 'promised', promised: '2000', note: 'After salary', then: 'next' }, 'mgr'); await l.reload();
  check('a promise is written down', l.status === 'promised' && l.promised === 200000 && /done=1/.test(r.to), r.to);
  await call('POST', `/portal/admin/leads/${l.id}/link`, { amount: '2000' }, 'mgr'); const dl = await m.DonationLink.findOne({ where: { leadId: l.id } });
  r = await call('POST', '/portal/pay/donation', { ...donor, link: dl.code, amount: '5', category: 'Environment' }, 'don'); await pay(new URLSearchParams(r.to.split('?')[1]).get('orderId'));
  check('paying the lead’s link closes the lead', !!await until(async () => { await l.reload(); return l.status === 'donated' && l.nextCallOn === null; }));
  r = await call('GET', `/portal/admin/leads/${l.id}`); check('...and shows in its history', r.html.includes('Donated ₹2,000'));
  r = await call('GET', '/portal/admin/leads/results'); check('...and in the results', r.html.includes('₹2,000 from 1 lead'));
  r = await call('GET', '/portal/admin/leads/all'); check('each status shows its count', /Donated <b>1<\/b>/.test(r.html) && /New <b>0<\/b>/.test(r.html));
  r = await call('GET', `/portal/admin/leads/${l.id}`, null, 'mgr');
  check('the words are there in English, Hindi and Odia, with the name filled in', ['speaking with Ravi Das', 'बात Ravi Das जी', 'ମୁଁ Ravi Dasଙ୍କ'].every(x => r.html.includes(x)) && !/\{(name|source|url)\}/.test(r.html));
  await call('GET', '/portal/admin/leads/connect'); await call('POST', '/portal/admin/leads/connect', { do: 'script', script: '', scriptHi: 'नमूना {name}', scriptOr: 'ନମୁନା {name}' });
  r = await call('GET', `/portal/admin/leads/${l.id}`); check('each language can be rewritten; an emptied one returns to ours', r.html.includes('नमूना Ravi Das') && r.html.includes('ନମୁନା Ravi Das') && r.html.includes('speaking with Ravi Das'));
  for (const p of ['/leads/connect', '/gateway', '/mail/setup', '/mail/design/donation', '/mail/sent', '/donation-links']) { r = await call('GET', '/portal/admin' + p, null, 'mgr'); check('a caller cannot open ' + p, r.status === 403, String(r.status)); }
  r = await call('GET', '/portal/admin/leads.csv'); check('leads download', r.html.includes('Ravi Das'));
  r = await call('GET', '/portal/admin/donations.csv'); check('a donor’s name cannot run as a formula', r.html.includes('Asha =1+1') && !/,=/.test(r.html));

  /* Facebook */
  await call('GET', '/portal/admin/leads/connect'); const vt = settings.get('meta').verifyToken;
  r = await call('GET', `/portal/hooks/facebook?hub.mode=subscribe&hub.verify_token=${vt}&hub.challenge=42`, null, 'don'); check('Facebook can prove the address', r.html === '42');
  r = await call('GET', '/portal/hooks/facebook?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42', null, 'don'); check('...and nobody else can', r.status === 403);
  meta.connect = async () => ({ page: { id: '1', name: 'Test Page' } }); await call('POST', '/portal/admin/leads/connect', { appSecret: 'app-sec', pageToken: 'page-tok' });
  r = await call('GET', '/portal/admin/leads/connect'); check('connecting shows the Page and hides the keys', r.html.includes('Connected to Test Page') && !r.html.includes('app-sec') && !r.html.includes('page-tok'));
  const body = JSON.stringify({ entry: [{ changes: [{ field: 'leadgen', value: { leadgen_id: '777' } }] }] }), sign = s => 'sha256=' + crypto.createHmac('sha256', s).update(body).digest('hex');
  const fb = s => call('POST', '/portal/hooks/facebook', body, 'don', { 'content-type': 'application/json', 'x-hub-signature-256': sign(s) });
  let fail = true; meta.fetchLead = async id => { if (fail) throw new Error('Facebook said: token expired'); return { externalId: id, source: 'facebook', name: 'Fb Lead', phone: '+91 98222 22222', campaign: 'C' }; };
  r = await fb('wrong'); check('an unsigned lead is refused', r.status === 403);
  r = await fb('app-sec'); check('a lead that cannot be read is asked for again', r.status === 500 && (await call('GET', '/portal/admin/leads/connect')).html.includes('token expired'));
  fail = false; await fb('app-sec'); r = await fb('app-sec'); check('then it is saved, once', r.status === 200 && (await m.Lead.count({ where: { externalId: '777' } })) === 1);

  /* the website's own forms become leads */
  const site = (path, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(x => x.json());
  await site('/api/volunteer', { name: 'Vol Lead', email: 'vol@example.org', phone: '9811100011', city: 'Bhadrak', interests: 'Health', message: 'On Sundays' });
  l = await m.Lead.findOne({ where: { phoneKey: '9811100011' } }); check('the volunteer form makes a lead', l && l.source === 'website' && l.campaign === 'Volunteer form' && l.city === 'Bhadrak');
  check('...with what was written', (await m.LeadActivity.findAll({ where: { leadId: l.id } })).some(a => a.text.includes('On Sundays')));
  await l.update({ status: 'notinterested' }); await site('/api/contact', { name: 'Vol Lead', email: 'vol@example.org', phone: '+91 98111 00011', subject: 'Hello', message: 'Please call' }); await l.reload();
  check('writing again brings the same lead back for a call today', l.status === 'callback' && l.nextCallOn === require('../utils/leads').today() && (await m.Lead.count({ where: { phoneKey: '9811100011' } })) === 1);
  await site('/api/contact', { name: 'Mail Only', email: 'only@example.org', message: 'No phone' }); await site('/api/contact', { name: 'Mail Only', email: 'only@example.org', message: 'Again' });
  l = await m.Lead.findAll({ where: { email: 'only@example.org' } }); check('a contact form without a phone number is one lead too', l.length === 1 && l[0].phone === '');
  r = await call('GET', '/portal/admin/leads/' + l[0].id); check('...which can be written to', r.status === 200 && r.html.includes('mailto:only@example.org') && !r.html.includes('href="tel:"'));
  r = await call('GET', '/portal/admin/leads/all?source=website', null, 'mgr'); check('the list can show only website leads', r.html.includes('Mail Only') && r.html.includes('id="live"') && !r.html.includes('data-lead="1"'));
  const beforeN = await m.Lead.count(); r = await call('POST', '/portal/admin/leads/website', {}); check('earlier forms are brought in once', /added=\d+/.test(r.to) && (await m.Lead.count()) >= beforeN); const afterN = await m.Lead.count();
  r = await call('POST', '/portal/admin/leads/website', {}); check('...and not twice', /added=0/.test(r.to) && (await m.Lead.count()) === afterN);

  /* WhatsApp Business, with WhatsApp itself played by the test */
  const wa = require('../utils/whatsapp'), axios = require('axios'); let asked = [], reply = () => ({});
  const realAdapter = axios.defaults.adapter; axios.defaults.adapter = async c => { asked.push(c); const d = reply(c); if (d.error) { const e = new Error('x'); e.response = { data: d }; throw e; } return { data: d, status: 200, statusText: 'OK', headers: {}, config: c }; };
  await call('GET', '/portal/admin/leads/whatsapp'); const wt = settings.get('whatsapp').verifyToken;
  r = await call('GET', `/portal/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=${wt}&hub.challenge=77`, null, 'don'); check('WhatsApp can prove the address', r.html === '77');
  r = await call('GET', '/portal/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=no&hub.challenge=77', null, 'don'); check('...and nobody else can', r.status === 403);
  const keysW = { phoneId: '111222333', accountId: '444555666', appSecret: 'wa-secret', token: 'wa-token' };
  await call('POST', '/portal/admin/leads/whatsapp', { ...keysW, phoneId: '+91 98' }); check('a phone number in place of its ID is explained', !wa.ready() && !asked.length);
  reply = () => ({ error: { message: 'Bad token', code: 190 } }); await call('POST', '/portal/admin/leads/whatsapp', keysW); r = await call('GET', '/portal/admin/leads/whatsapp'); check('wrong keys are not saved', r.html.includes('Bad token') && !wa.ready());
  reply = c => /message_templates/.test(c.url) ? { data: [{ name: 'hello_again', language: 'en', status: 'APPROVED', components: [{ type: 'BODY', text: 'Namaste {{1}}, may we call you?' }] }, { name: 'no', language: 'en', status: 'REJECTED', components: [{ type: 'BODY', text: 'x' }] }] } : /subscribed/.test(c.url) ? { success: true } : { display_phone_number: '+91 73700 00000', verified_name: 'True Kind' };
  await call('POST', '/portal/admin/leads/whatsapp', keysW); r = await call('GET', '/portal/admin/leads/whatsapp');
  check('the right keys connect and stay hidden', r.html.includes('Connected: +91 73700 00000') && r.html.includes('hello_again') && !r.html.includes('wa-secret') && !r.html.includes('wa-token') && !JSON.stringify(await m.AppSetting.findAll()).includes('wa-token'));
  const hookW = (value, secret = 'wa-secret') => { const b = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '111222333' }, ...value } }] }] }); return call('POST', '/portal/hooks/whatsapp', b, 'don', { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', secret).update(b).digest('hex') }); };
  const hi = (id, body, ago = 0) => ({ contacts: [{ wa_id: '919822233344', profile: { name: 'Wa Person' } }], messages: [{ id, from: '919822233344', timestamp: String(Math.floor(Date.now() / 1000) - ago), type: 'text', text: { body } }] });
  r = await hookW(hi('w0', 'x'), 'wrong'); check('an unsigned message is refused', r.status === 403 && !(await m.WhatsAppMessage.count()));
  await hookW(hi('w1', 'How can I <b>help</b>?', 90000)); await hookW(hi('w1', 'How can I help?', 90000)); l = await m.Lead.findOne({ where: { phoneKey: '9822233344' } });
  check('a message makes one lead, once', l && l.source === 'whatsapp' && l.name === 'Wa Person' && (await m.WhatsAppMessage.count()) === 1);
  r = await call('GET', `/portal/admin/leads/${l.id}`, null, 'mgr'); check('...shown safely on the lead', r.html.includes('How can I &lt;b&gt;help') && r.html.includes('wrote to us on WhatsApp'));
  asked = []; await call('POST', `/portal/admin/leads/${l.id}/whatsapp`, { text: 'Hello' }, 'mgr'); check('after 24 hours free words are not sent', !asked.length);
  reply = () => ({ messages: [{ id: 'out1' }] }); r = await call('POST', `/portal/admin/leads/${l.id}/whatsapp`, { template: 'hello_again|en' }, 'mgr'); const sentW = asked[0] && JSON.parse(asked[0].data);
  check('...but an approved message is, with the name', /m=wa/.test(r.to) && sentW.type === 'template' && sentW.template.components[0].parameters[0].text === 'Wa Person' && sentW.to === '919822233344');
  await hookW({ statuses: [{ id: 'out1', status: 'read' }] }); await hookW({ statuses: [{ id: 'out1', status: 'delivered' }] }); check('a late tick does not undo "read"', (await m.WhatsAppMessage.findOne({ where: { waId: 'out1' } })).status === 'read');
  await hookW(hi('w2', 'Yes please')); asked = []; reply = () => ({ messages: [{ id: 'out2' }] }); await call('POST', `/portal/admin/leads/${l.id}/whatsapp`, { text: 'Thank you!' }, 'mgr'); check('within 24 hours free words are sent', asked.length === 1 && JSON.parse(asked[0].data).text.body === 'Thank you!');
  await hookW(hi('w3', 'STOP')); await l.reload(); check('STOP takes the person off the calls', l.status === 'notinterested');
  r = await call('GET', '/portal/admin/leads/whatsapp', null, 'mgr'); check('a caller cannot open the WhatsApp keys', r.status === 403);
  axios.defaults.adapter = realAdapter;

  /* the message that goes with a donation link */
  await call('POST', '/portal/admin/donation-links', { cause: 'Tree planting', category: 'Environment', amount: '500' }); let tree = await m.DonationLink.findOne({ where: { title: 'Tree planting' } }); check('a cause from the list names the link', !!tree);
  await call('POST', '/portal/admin/donation-links', { cause: 'other', title: 'My own cause' }); check('...or your own words do', !!await m.DonationLink.findOne({ where: { title: 'My own cause' } }));
  const says = require('../utils/share-words').allMessages(tree, 'https://x.org/give/abc'); check('the message has the cause, the amount and the link, in three languages', ['en', 'hi', 'or'].every(k => says[k].long.includes('https://x.org/give/abc') && says[k].long.includes('₹500') && says[k].sms.includes('https://x.org/give/abc')) && says.en.long.includes('*Tree planting*'));
  r = await call('GET', '/portal/admin/donation-links?made=' + tree.code); check('...ready to copy', r.html.includes('Copy message') && r.html.includes('*Tree planting*'));
  r = await call('GET', '/portal/admin/reports'); check('each report box shows its own numbers', r.status === 200 && (r.html.match(/class="rp-num"/g) || []).length === 7 && r.html.includes('from ') );

  /* logo */
  const png = require('fs').readFileSync(require('path').join(__dirname, '../../assets/img/favicon.png'));
  r = await call('POST', '/portal/admin/logo', { shape: 'icon', do: 'save', data: 'data:image/png;base64,' + Buffer.from('<svg onload=x>').toString('base64') }); check('only a real picture can be a logo', /error=1/.test(r.to));
  r = await call('POST', '/portal/admin/logo', { shape: 'icon', do: 'save', data: 'data:image/png;base64,' + png.toString('base64') }); const mine = require('../utils/brand').own('icon');
  const size = async () => (await (await fetch(base + '/assets/img/logo-icon.png')).arrayBuffer()).byteLength; check('a new logo is used at the same address', /saved=1/.test(r.to) && (await size()) === png.length);
  await call('POST', '/portal/admin/logo', { shape: 'icon', do: 'reset' }); check('...and the original comes back', (await size()) !== png.length); if (mine) require('fs').unlinkSync(mine);
  r = await call('GET', '/portal/admin/logo', null, 'mgr'); check('a caller cannot change the logo', r.status === 403);

  /* gateway */
  let answer = 'refused'; rzp.checkKeys = async () => answer; const keys = { keyId: 'rzp_live_ABCDEF123', keySecret: 'gw-secret', webhookSecret: 'hook-sec' };
  r = await call('POST', '/portal/admin/gateway', { ...keys, keyId: 'abc' }); check('a wrong Key ID is refused', /m=keyid/.test(r.to));
  r = await call('POST', '/portal/admin/gateway', keys); check('keys Razorpay refuses are not saved', /m=refused/.test(r.to) && rzp.mode() === 'mock');
  answer = 'ok'; await call('POST', '/portal/admin/gateway', keys); r = await call('GET', '/portal/admin/gateway'); check('good keys go live and stay hidden', rzp.mode() === 'live' && r.html.includes('Taking real payments') && !r.html.includes('gw-secret') && !r.html.includes('hook-sec'));
  await settings.load(); check('...and survive a restart', rzp.creds().keySecret === 'gw-secret');
  check('a pretend payment no longer works', !rzp.verifyPayment({ orderId: 'a', paymentId: 'MOCK-a', signature: 'x' })); r = await hook('zz', {}); check('...nor an unsigned webhook', r.status === 400);
  check('a real signature does', rzp.verifyPayment({ orderId: 'a', paymentId: 'b', signature: crypto.createHmac('sha256', 'gw-secret').update('a|b').digest('hex') }));
  await call('POST', '/portal/admin/gateway', { do: 'pause' }); r = await call('POST', '/portal/pay/donation', { ...donor, amount: '100', category: 'Environment' }, 'don'); check('paused payments say so', r.status === 503 && r.html.includes('closed'));
  await call('POST', '/portal/admin/gateway', { do: 'remove' }); await call('POST', '/portal/admin/gateway', { do: 'open' }); process.env.NODE_ENV = 'production';
  check('on the live site, no keys means closed, never pretend', rzp.closed() && !rzp.verifyPayment({ orderId: 'a', paymentId: 'MOCK-a' }) && !rzp.verifyWebhookSignature(Buffer.from(''), ''));

  /* one email to everybody */
  process.env.NODE_ENV = 'test'; inbox.length = 0;
  await m.UserAccess.create({ userId: (await m.User.findOne({ where: { email: 's1@test.org' } })).id, blocked: true });
  const give = (n, name, email, status = 'paid') => m.Donation.create({ kind: 'guest', guest: { name, email }, category: 'Health', amount: 100, status, txnId: 'BULK' + n });
  await give(1, 'Bina Rao', 'bina@example.org'); await give(2, 'Bina Rao', 'BINA@example.org'); await give(3, 'Not Paid', 'notpaid@example.org', 'initiated'); await give(4, 'Blocked', 's1@test.org'); await give(5, 'No Address', 'not an address');
  const B = '/portal/admin/mail/bulk/', words = { title: 'Annual meeting', body: 'Please come on Sunday.', groups: 'donors', to: 'email' }, js = async (p, b, w = 'admin') => { const x = await call('POST', B + p, b, w); try { return JSON.parse(x.html); } catch (e) { return { status: x.status }; } };
  const pre = await js('preview', words), list = pre.people || [];
  check('the donor list has each address once, paid gifts only', list.filter(p => p.email === 'bina@example.org').length === 1 && !list.some(p => /notpaid|s1@|not an/.test(p.email)), JSON.stringify(list));
  check('the preview greets the first person by name', pre.html.includes('Dear ' + list[0].name));
  check('a manager cannot send one', (await js('send', words, 'mgr')).status === 403 && (await js('preview', words, 'mgr')).status === 403 && inbox.length === 0);
  check('no group or no words sends nothing', !!(await js('send', { ...words, groups: '' })).error && !!(await js('send', { ...words, title: '' })).error);
  const unq = x => x.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (q, h) => String.fromCharCode(parseInt(h, 16)));
  check('it starts', (await js('send', words)).ok === true);
  check('a second press is refused', !!(await js('send', words)).error);
  const runRow = await until(() => m.MailRun.findOne({ where: { status: 'done' } }), 15000);
  check('everybody got one', !!runRow && inbox.length === list.length && runRow.sent === list.length && runRow.failed === 0, inbox.length + '/' + list.length + ' ' + JSON.stringify(runRow && { s: runRow.sent, f: runRow.failed }));
  check('each email has its own name and nobody else’s address', list.every(p => { const mine = inbox.filter(x => new RegExp('^To: .*' + p.email.replace(/\./g, '\\.'), 'm').test(x)); return mine.length === 1 && unq(mine[0]).includes('Dear ' + p.name) && !list.some(q => q.email !== p.email && unq(mine[0]).includes(q.email)); }));
  check('the same email again is refused', /few minutes/.test((await js('send', words)).error || ''));
  check('"By email" alone posts no notice', (await m.Notice.count({ where: { title: 'Annual meeting' } })) === 0);
  const link = (unq(inbox.find(x => x.includes('bina@example.org'))).match(/\/portal\/emails\?e=[^"&>\s]+(?:&amp;|&)k=[0-9a-f]+/) || [''])[0].replace('&amp;', '&');
  r = await call('GET', link, null, 'don'); check('opening the stop link stops nothing yet', r.html.includes('Stop our emails?') && (await m.MailStop.count()) === 0, link);
  const kk = new URLSearchParams(link.split('?')[1]); await call('POST', '/portal/emails', { e: kk.get('e'), k: kk.get('k') }, 'don');
  check('pressing the button does', (await m.MailStop.count({ where: { email: 'bina@example.org' } })) === 1);
  r = await call('GET', '/portal/emails?e=asha@example.org&k=' + kk.get('k'), null, 'don'); check('a link works for its own address only', r.status === 404);
  check('...and that person is left out from then on', !(await js('preview', words)).people.some(p => p.email === 'bina@example.org'));
  /* cut off half way, then sent to the rest */
  await runRow.update({ status: 'stopped' }); const gone = list.find(p => p.email !== 'bina@example.org'); await m.MailLog.destroy({ where: { kind: 'notice', email: gone.email } }); inbox.length = 0;
  await call('POST', B + runRow.id + '/again', {}); await until(async () => (await runRow.reload()).status === 'done');
  check('"send to the rest" writes only to those left', inbox.length === 1 && inbox[0].includes(gone.email), String(inbox.length));
  const keep = settings.get('mail'); await settings.set('mail', { ...keep, port: 1026 }); await js('send', { ...words, title: 'Portal too', to: 'both' });
  const off = await until(() => m.MailRun.findOne({ where: { subject: 'Portal too', status: 'stopped' } }), 15000);
  check('a mail account that does not answer stops the run and marks nobody', !!off && /did not answer/.test(off.note) && off.failed === 0, JSON.stringify(off && off.note)); await settings.set('mail', keep);
  check('"both" also posts the notice', (await m.Notice.count({ where: { title: 'Portal too' } })) === 1);
  r = await call('GET', '/portal/admin/notices'); check('the page shows what was sent', r.html.includes('Send to the other') && r.html.includes('Annual meeting'));

  /* places on the map */
  const api = async () => JSON.parse((await call('GET', '/api/places', null, 'don')).html).places;
  let pl = await api(); check('the map starts with the six places of the page', pl.length === 6 && pl[0].name === 'Odisha' && pl[0].main);
  await call('POST', '/portal/admin/places', { name: 'pune', visible: 'on' }); pl = await api(); check('a known name finds its own spot', pl.some(p => p.name === 'pune' && Math.abs(p.lat - 18.52) < .01));
  await call('POST', '/portal/admin/places', { name: 'Somewhere', visible: 'on' }); check('an unknown one needs a point', (await api()).length === 7);
  const all = require('../utils/india-districts'), pts = Object.values(all).flatMap(d => Object.values(d));
  check('every state and district of India is there, each with a point', Object.keys(all).length === 36 && pts.length === 790 && pts.every(p => p[0] > 6 && p[0] < 38 && p[1] > 67 && p[1] < 98.5));
  await call('POST', '/portal/admin/places', { state: 'Uttar Pradesh', district: 'Lucknow', note: 'Branch office', address: '12 Station Road', phone: '+91 90000 00000', visible: 'on' });
  let up = (await api()).find(p => p.name === 'Lucknow'); check('a branch goes to its district, with its address', !!up && Math.abs(up.lat - 26.85) < .4 && up.state === 'Uttar Pradesh' && up.address === '12 Station Road' && up.note === 'Branch office', JSON.stringify(up));
  await call('POST', '/portal/admin/places', { state: 'Odisha', district: 'Lucknow', visible: 'on' }); await call('POST', '/portal/admin/places', { state: 'constructor', district: 'name', visible: 'on' }); check('a district of another state is refused', (await api()).length === 8);
  const lko = await m.Place.findOne({ where: { name: 'Lucknow' } }); await call('POST', '/portal/admin/places', { id: lko.id, state: 'Uttar Pradesh', district: 'Agra', name: 'Agra', visible: 'on' }); up = (await api()).find(p => p.name === 'Agra'); check('...and can be moved', !!up && up.district === 'Agra' && !up.address);
  await call('POST', `/portal/admin/places/${lko.id}/delete`, {}); check('...and removed with its details', (await api()).length === 7 && !await m.PlaceDetail.count({ where: { placeId: lko.id } }));
  await call('POST', '/portal/admin/places', { name: 'Paris', lat: '48.8', lon: '2.3', visible: 'on' }); check('...inside India', (await api()).length === 7);
  await call('POST', '/portal/admin/places', { name: 'Somewhere', lat: '21', lon: '80', note: 'Camp' }); check('a hidden place is not public', (await api()).length === 7 && (await m.Place.count()) === 8);
  for (const p of await m.Place.findAll()) await call('POST', `/portal/admin/places/${p.id}/delete`, {}); check('an emptied list stays empty', (await api()).length === 0);
  /* the office's own photo on the donor certificate */
  const own = require('../utils/brand'), jpg = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'assets', 'img', 'banner-women.jpg'));
  await call('POST', '/portal/admin/mail/photo', { do: 'save', data: 'data:image/jpeg;base64,' + Buffer.from('not a photo'.repeat(400)).toString('base64') }); check('a file that is not a photo is refused', !own.own('donorphoto'));
  const plain = (await call('GET', '/portal/admin/samples/donor/kindness.pdf')).html.length;
  await call('POST', '/portal/admin/mail/photo', { do: 'save', data: 'data:image/jpeg;base64,' + jpg.toString('base64') }); const ph = own.own('donorphoto');
  check('a photo is kept and printed on the donor certificate', !!ph && (await call('GET', '/portal/admin/samples/donor/kindness.pdf')).html.length > plain + 10000);
  await call('POST', '/portal/admin/mail/photo', { do: 'reset' }); check('...and can be taken off again', !own.own('donorphoto')); if (ph) require('fs').unlinkSync(ph);
  check('a manager cannot change it', (await call('POST', '/portal/admin/mail/photo', { do: 'reset' }, 'mgr')).status === 403);

  /* Form 10AC: uploaded once, then with every donation email */
  const f10 = require('../utils/form10ac'), F10 = '/portal/admin/form-10ac', pdfsIn = x => (x.match(/Content-Type: application\/pdf/g) || []).length;
  const send10 = async (b, n, w = 'admin') => { const fd = new FormData(); fd.append('file', new Blob([b]), n); const t = await token(w); return fetch(base + F10 + '?_csrf=' + t, { method: 'POST', body: fd, headers: { cookie: jars[w] }, redirect: 'manual' }); };
  const gift = async (name, email) => { inbox.length = 0; await call('POST', '/portal/admin/donations/offline', { name, amount: '75', mode: 'cash', email }); return until(() => inbox.find(x => x.includes(email))); };
  r = await call('GET', F10); check('Form 10AC opens with a sample page', r.status === 200 && r.html.includes('Not uploaded yet') && (await call('GET', F10 + '/file.pdf')).html.startsWith('%PDF'));
  let gm = await gift('Before Form', 'before10@example.org'); check('before the upload it is not promised or sent', pdfsIn(gm) === 2 && !/10AC/.test(gm), String(pdfsIn(gm)));
  await send10(Buffer.from('<html>not a form</html>'), 'form.pdf'); check('a file that is no PDF or picture is refused', !f10.own());
  await send10(Buffer.alloc(5.5 * 1024 * 1024, 1), 'big.pdf'); check('...and one that is too large', !f10.own() && (await call('GET', F10)).html.includes('larger than 5 MB'));
  await send10(jpg, 'scan.jpg'); const first10 = f10.own(); check('a photo is kept as a PDF', !!first10 && (await f10.read()).subarray(0, 5).toString() === '%PDF-');
  const real10 = await f10.samplePdf(); await send10(real10, 'Form 10AC.pdf'); check('a new file takes the place of the old one', f10.own() !== first10 && !require('fs').existsSync(first10) && (await f10.read()).equals(real10));
  gm = await gift('After Form', 'after10@example.org');
  const sent10 = [...gm.matchAll(/Content-Type: application\/pdf[\s\S]*?\n\n([A-Za-z0-9+/=\n]+)/g)].map(x => Buffer.from(x[1], 'base64'));
  check('the donor gets receipt, certificate and Form 10AC', pdfsIn(gm) === 3 && /Form 10AC\.pdf/.test(gm) && sent10.some(b => b.equals(real10)), String(pdfsIn(gm)));
  inbox.length = 0; await call('POST', F10 + '/send', { title: 'Our Form 10AC', body: 'Attached.' }); const run10 = await until(() => m.MailRun.findOne({ where: { subject: 'Our Form 10AC', status: 'done' } }), 25000);
  check('earlier donors get it too, one email each', !!run10 && run10.sent === run10.total && inbox.length === run10.total && inbox.every(x => pdfsIn(x) === 1), JSON.stringify(run10 && [run10.sent, run10.total, inbox.length]));
  check('the list of sent emails says so', (await call('GET', '/portal/admin/notices')).html.includes('Donors, with Form 10AC'));
  check('a manager cannot open or change it', (await call('GET', F10, null, 'mgr')).status === 403 && (await send10(real10, 'x.pdf', 'mgr')).status === 403);
  await call('POST', F10 + '/remove', {}); check('it can be removed again', !f10.own()); gm = await gift('No Form', 'no10@example.org'); check('...and is not sent any more', pdfsIn(gm) === 2);

  /* partners */
  const team = async () => JSON.parse((await call('GET', '/api/partners', null, 'don')).html).partners;
  const add = async b => { const fd = new FormData(); for (const k in b) k === 'photo' ? fd.append('photo', new Blob([b[k]], { type: 'image/png' }), 'logo.png') : fd.append(k, b[k]); const t = await token('admin'); return fetch(base + '/portal/admin/partners?_csrf=' + t, { method: 'POST', body: fd, headers: { cookie: jars.admin }, redirect: 'manual' }); };
  const dotPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  check('no partners to begin with', (await team()).length === 0);
  await add({ name: 'Alpha Ltd', kind: 'csr', url: 'www.example.org', visible: 'on', photo: dotPng }); await add({ name: 'Beta', kind: 'x', visible: 'on' }); await add({ name: 'Bad', url: 'javascript:alert(1)', visible: 'on' }); await add({ name: '', visible: 'on' }); await add({ name: 'Hidden one' });
  let tm = await team(); check('partners appear with logo and a safe link; hidden and wrong ones do not', tm.length === 2 && tm[0].url === 'https://www.example.org/' && tm[0].kind === 'csr' && /^\/uploads\//.test(tm[0].logo) && tm[1].kind === 'partner', JSON.stringify(tm));
  const alpha = await m.Partner.findOne({ where: { name: 'Alpha Ltd' } }), seen = () => call('GET', alpha.photoUrl, null, 'don').then(x => x.status);
  check('the logo opens', (await seen()) === 200);
  await call('POST', `/portal/admin/partners/${alpha.id}/down`, {}); tm = await team(); check('the order can be changed', tm[0].name === 'Beta');
  await call('POST', `/portal/admin/partners/${alpha.id}/delete`, {}); await wait(150); check('removing one removes its logo file too', (await team()).length === 1 && (await seen()) === 404);
  /* social links in the footer */
  const soc = async () => JSON.parse((await call('GET', '/api/social', null, 'don')).html).links, SOC = '/portal/admin/social';
  let so = await soc(); check('the four links of the website are there before anything is saved', so.length === 4 && so.map(x => x.name).join() === 'WhatsApp channel,Facebook,Instagram,LinkedIn', JSON.stringify(so));
  await call('POST', SOC, { url_whatsapp: '98765 43210', show_whatsapp: 'on', url_facebook: 'facebook.com/abc', url_youtube: 'www.youtube.com/@tk', show_youtube: 'on', show_x: 'on' });
  so = await soc(); check('a new link shows; hidden and empty ones do not', JSON.stringify(so) === JSON.stringify([{ name: 'WhatsApp channel', url: 'https://wa.me/919876543210' }, { name: 'YouTube', url: 'https://www.youtube.com/@tk' }]), JSON.stringify(so));
  check('a hidden link is kept in the admin', (await call('GET', SOC)).html.includes('https://facebook.com/abc'));
  for (const u of ['javascript:alert(1)', 'https://evil.example/facebook.com', 'https://notfacebook.com/a', 'hello']) await call('POST', SOC, { url_facebook: u, show_facebook: 'on' });
  check('wrong links are refused and nothing changes', JSON.stringify(await soc()) === JSON.stringify(so));
  const sw = await call('POST', SOC, { url_facebook: 'https://notfacebook.com/a', show_facebook: 'on' }); check('...with a message, and what was typed is still there', sw.status === 422 && sw.html.includes('not a Facebook link') && sw.html.includes('https://notfacebook.com/a'));
  check('a manager cannot open or change social links', (await call('GET', SOC, null, 'mgr')).status === 403 && (await call('POST', SOC, {}, 'mgr')).status === 403 && (await soc()).length === 2);
  check('a manager cannot open partners', (await call('GET', '/portal/admin/partners', null, 'mgr')).status === 403);
  check('a manager cannot open it', (await call('GET', '/portal/admin/places', null, 'mgr')).status === 403);
  console.log(bad ? `${bad} FAILURES` : 'ALL PASS'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 90000);

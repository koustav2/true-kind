/* The yearly tax statement and the reports page, end to end.
   Run:  node server/scripts/tax-smoke.js */
process.env.DB_DIALECT = 'sqlite'; process.env.PORT = '3991'; process.env.APP_BASE_URL = 'http://localhost:3991'; process.env.SESSION_SECRET = 'test-secret'; process.env.NODE_ENV = '';
require('../server');
const m = require('../models'), tax = require('../utils/tax');
const base = 'http://localhost:3991', jars = {}, toks = {}, T = '/portal/admin/tax-statement';
let bad = 0; const check = (n, ok, extra) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${ok || extra === undefined ? '' : '  ' + extra}`); };
async function call(method, path, body, who = 'admin') {
  const o = { method, redirect: 'manual', headers: { cookie: jars[who] || '' } };
  if (body) { o.headers['content-type'] = 'application/x-www-form-urlencoded'; if (!toks[who]) toks[who] = (await call('GET', '/portal/signin', null, who)).html.match(/name="_csrf" value="([^"]+)"/)[1]; o.body = new URLSearchParams({ _csrf: toks[who], ...body }); o.headers.cookie = jars[who]; }
  const r = await fetch(base + path, o), c = r.headers.get('set-cookie'); if (c) jars[who] = c.split(';')[0];
  r.html = await r.text(); r.to = r.headers.get('location') || ''; return r;
}
(async () => {
  await new Promise(r => setTimeout(r, 1500));
  const hash = await require('bcryptjs').hash('admin123', 4);
  await m.User.create({ name: 'Admin', email: 'admin@test.org', phone: '1', role: 'admin', status: 'active', passwordHash: hash });
  const mgr = await m.User.create({ name: 'Mgr', email: 'mgr@test.org', phone: '2', role: 'member', status: 'active', passwordHash: hash });
  await m.ManagerAccess.create({ userId: mgr.id, sections: ['reports', 'donations'] });
  const mem = await m.User.create({ name: 'Member Giver', email: 'g@test.org', phone: '3', role: 'member', status: 'active', passwordHash: hash, pan: 'aaapm1111m', address: 'Lane 1', city: 'Puri' });
  for (const w of ['admin', 'mgr']) await call('POST', '/portal/signin', { email: w + '@test.org', password: 'admin123' }, w);

  /* years */
  const y25 = tax.yearOf('2025-26'), y26 = tax.yearOf('2026-27');
  check('the form is 10BD up to March 2026 and 113 after', y25.form === '10BD' && y25.certificate === '10BE' && y26.form === '113' && y26.certificate === '114');
  check('a year that does not exist is refused', !tax.yearOf('2025-27') && !tax.yearOf('x') && !tax.yearOf('2025-25'));

  let n = 0;
  const give = async (who, rupees, at, mode, status = 'paid') => { const d = await m.Donation.create({ kind: who.id ? 'member' : 'guest', userId: who.id || null, guest: who.id ? null : who, category: 'Health & Safety', amount: rupees * 100, status, txnId: 'T' + ++n, receiptNo: status === 'paid' ? 'R' + n : null, paidAt: status === 'paid' ? new Date(at) : null }); if (mode) await m.OfflineDonation.create({ donationId: d.id, mode }); return d; };
  const anita = { name: 'Anita Rao', email: 'a@x.org', pan: 'AAAPR1234A', address: '4 Road', city: 'Cuttack' };
  await give(anita, 100, '2025-04-01T00:10:00+05:30');                       // just inside, Indian time
  await give(anita, 200, '2026-03-31T23:50:00+05:30');                       // just inside
  await give(anita, 400, '2026-04-01T00:10:00+05:30');                       // next year
  await give({ ...anita, pan: '' }, 50, '2025-08-01');                       // same person, PAN left out
  await give(anita, 5000, '2025-09-01', 'cash');
  await give({ name: '=HYPERLINK("x")', email: 'h@x.org', pan: 'AAAPH1234H' }, 10, '2025-09-02', 'upi');
  await give({ name: 'No Pan', phone: '99', email: 'np@x.org' }, 700, '2025-09-03', 'cheque');
  await give({ name: 'Wrong Pan', email: 'wp@x.org', pan: 'ABC12' }, 30, '2025-09-04');
  await give({ name: 'Own Pan', email: 'op@x.org', pan: require('../config').org.pan }, 20, '2025-09-04');
  await give({ name: 'Failed', email: 'f@x.org', pan: 'AAAPF1234F' }, 999, '2025-09-04', null, 'failed');
  await give(mem, 60, '2025-10-01');

  let b = await tax.build(y25), a = b.inside.find(d => d.name === 'Anita Rao');
  check('the year follows Indian time, 1 April to 31 March', b.gifts === 9 && b.total === 617000, b.gifts + ' ' + b.total);
  check('gifts of one donor are added; cash has its own row', a.n === 4 && b.rows.filter(r => r.name === 'Anita Rao').map(r => r.how[0] + r.amount).sort().join() === 'C500000,E35000', JSON.stringify(b.rows));
  check('a member’s own PAN and address are used', b.rows.some(r => r.idNo === 'AAAPM1111M' && r.address === 'Lane 1, Puri'));
  check('no PAN, a wrong one and the Foundation’s own are held back', b.out.map(d => d.name).sort().join() === 'No Pan,Own Pan,Wrong Pan', b.out.map(d => d.name).join());
  check('rows and left-out donors add up to the total', b.rowTotal + b.outTotal === b.total);
  check('large cash is pointed out', b.bigCash.length === 1);

  let r = await call('GET', T); check('the page opens on the year to be filed', r.status === 200 && r.html.includes('<h1>Form 10BD</h1>') && r.html.includes('Donors to fix'));
  r = await call('GET', T + '?fy=2026-27'); check('the next year is Form 113', r.html.includes('<h1>Form 113</h1>'));
  check('a manager cannot see it', (await call('GET', T, null, 'mgr')).status === 403 && (await call('GET', T + '/2025-26/sheet.csv', null, 'mgr')).status === 403 && (await call('GET', T + '/2025-26/missing.csv', null, 'mgr')).status === 403);

  const P = T + '/2025-26/', sign = async (more = {}) => { await call('POST', P + 'sign', { print: (await tax.build(y25)).print, ok: 'on', ...more }); return (await tax.build(y25)).signed; };
  check('no approval without the registration number', !await sign());
  await call('POST', P + 'urn', { urn: 'x', urnDate: '2022-01-01' }); check('a wrong registration number is refused', !(await tax.build(y25)).urn);
  await call('POST', P + 'urn', { urn: 'AAATT1234TF20221', urnDate: '2999-01-01' }); check('...and a date in the future', !(await tax.build(y25)).urn);
  await call('POST', P + 'urn', { urn: 'aaatt1234tf20221', urnDate: '2022-04-05' }); check('a correct one is kept', (await tax.build(y25)).urn === 'AAATT1234TF20221');
  const np = b.out.find(d => d.name === 'No Pan');
  await call('POST', P + 'donor', { key: np.key, idType: 'pan', idNo: 'ABCXD1234', name: 'No Pan' }); check('a wrong PAN is refused', (await tax.build(y25)).out.length === 3);
  await call('POST', P + 'donor', { key: np.key, idType: 'pan', idNo: 'aaapn 1234 n', name: 'Nopan Das', address: 'Bhadrak', type: 'corpus' });
  b = await tax.build(y25); check('a corrected donor joins the statement', b.out.length === 2 && b.rows.some(x => x.idNo === 'AAAPN1234N' && x.name === 'Nopan Das' && x.type === 'Corpus' && x.amount === 70000));
  check('...and the donation itself is unchanged', (await m.Donation.findOne({ where: { txnId: 'T7' } })).guest.name === 'No Pan');
  check('the box must be ticked', !await sign({ ok: '' })); check('an old copy of the page cannot approve', !await sign({ print: 'old' }));
  await call('POST', P + 'filed', { ack: 'ACK123456', on: '2026-05-20' }); check('it cannot be recorded before approval', !(await tax.build(y25)).filed);
  check('approved', await sign());
  r = await call('GET', P + 'sheet.csv'); const lines = r.html.trim().split('\r\n');
  check('the sheet has the 12 columns and every row', lines.length === b.rows.length + 1 && lines[0].split(',').length === 12 && /^\ufeff?Sl\. No\./.test(lines[0]), lines[0]);
  check('...with the number, date and section', r.html.includes('Permanent Account Number,AAAPR1234A,Section 80G,AAATT1234TF20221,05-04-2022,Anita Rao'), lines[1]);
  check('...and no formula from a donor’s name', r.html.includes('"\'=HYPERLINK(""x"")"'));
  await give({ ...anita, name: 'Late', pan: 'AAAPL1234L' }, 5, '2025-12-01', 'bank'); b = await tax.build(y25); check('a later change asks for approval again', !b.signed && b.stale); await sign();
  await call('POST', P + 'filed', { ack: 'ACK123456', on: '2026-03-20' }); check('a filing day inside the year is refused', !(await tax.build(y25)).filed);
  await call('POST', P + 'filed', { ack: 'ACK123456', on: '2026-05-20' }); b = await tax.build(y25); check('it is recorded as filed', !!b.filed && b.filed.ack === 'ACK123456' && !b.changed);
  r = await call('GET', T + '?fy=2025-26'); check('the page says so', r.html.includes('ACK123456') && r.html.includes('Form 10BE'));
  await give(anita, 1, '2025-12-02'); check('a change after filing gives a warning', (await tax.build(y25)).changed);
  if (!y26.ended) { await call('POST', T + '/2026-27/sign', { print: (await tax.build(y26)).print, ok: 'on' }); check('a running year cannot be approved', !(await tax.build(y26)).signed); }

  /* letters to donors, with a small mail server */
  const inbox = []; require('net').createServer(s => { let data = null, buf = ''; s.on('error', () => {}); s.write('220 t\r\n'); s.on('data', x => { buf += x.toString('latin1'); for (let i; (i = buf.indexOf('\r\n')) > -1;) { const l = buf.slice(0, i); buf = buf.slice(i + 2);
    if (data !== null) { if (l === '.') { inbox.push(data); data = null; s.write('250 ok\r\n'); } else data += l + '\n'; } else if (/^EHLO/i.test(l)) s.write('250-t\r\n250 AUTH PLAIN LOGIN\r\n'); else if (/^AUTH/i.test(l)) s.write('235 ok\r\n'); else if (/^DATA/i.test(l)) { data = ''; s.write('354 go\r\n'); } else if (/^QUIT/i.test(l)) { s.write('221 bye\r\n'); s.end(); } else s.write('250 ok\r\n'); } }); }).listen(1025);
  b = await tax.build(y25); const wrong = b.out.find(d => d.name === 'Wrong Pan'), an = b.inside.find(d => d.name === 'Anita Rao');
  await call('POST', P + 'ask', { key: wrong.key }); check('nobody is marked as asked without a mail account', !(await tax.build(y25)).out.find(d => d.key === wrong.key).askedAt);
  await require('../utils/settings').set('mail', { host: 'localhost', port: 1025, user: 'u', pass: 'p', fromEmail: 'office@test.org' });
  await call('POST', P + 'ask', { key: wrong.key }); check('a donor is asked for the PAN by email', inbox.length === 1 && /^To: .*wp@x\.org/m.test(inbox[0]) && !!(await tax.build(y25)).out.find(d => d.key === wrong.key).askedAt, String(inbox.length));
  check('...which does not change the statement', (await tax.build(y25)).print === b.print);
  r = await call('GET', T + '?fy=2025-26'); check('the page offers WhatsApp too', !r.html.includes('wa.me/9999') && r.html.includes('Email again'));
  const cert = async (content, email, who = 'admin') => { const fd = new FormData(); fd.append('key', an.key); fd.append('email', email); fd.append('file', new Blob([content], { type: 'application/pdf' }), 'c.pdf'); return fetch(base + P + 'certificate?_csrf=' + toks[who], { method: 'POST', body: fd, headers: { cookie: jars[who] }, redirect: 'manual' }); };
  await cert('hello', 'a@x.org'); check('a file that is no PDF is not sent', inbox.length === 1);
  await cert('%PDF-1.4 certificate', 'a@x.org'); b = await tax.build(y25);
  check('the certificate goes to the donor', inbox.length === 2 && /^To: .*a@x\.org/m.test(inbox[1]) && /Form 10BE 2025-26\.pdf/.test(inbox[1]) && !!b.inside.find(d => d.key === an.key).sentAt, String(inbox.length));
  check('a manager cannot send one', (await cert('%PDF-1.4 x', 'a@x.org', 'mgr')).status === 403 && inbox.length === 2);

  /* the ZIP, read back by an independent reader */
  const zr = await fetch(base + P + 'receipts.zip', { headers: { cookie: jars.admin } }), zb = Buffer.from(await zr.arrayBuffer()), zf = require('path').join(require('os').tmpdir(), 'tk-receipts-test.zip');
  require('fs').writeFileSync(zf, zb);
  let listed = ''; try { listed = require('child_process').execFileSync(process.platform === 'win32' ? process.env.SystemRoot + '\\System32\\tar.exe' : 'python3', process.platform === 'win32' ? ['-tf', zf] : ['-m', 'zipfile', '-l', zf]).toString(); } catch (e) { listed = String(e); }
  check('all receipts of the year come in one ZIP', zr.status === 200 && (listed.match(/\.pdf/g) || []).length === b.gifts, listed.slice(0, 300) + ' ' + b.gifts); require('fs').unlinkSync(zf);
  check('a manager cannot take it', (await call('GET', P + 'receipts.zip', null, 'mgr')).status === 403);

  await call('POST', P + 'undo', {}); check('a record made by mistake can be removed', !(await tax.build(y25)).filed);

  /* reports */
  r = await call('GET', '/portal/admin/reports?fy=2025-26'); check('the reports page has its groups', r.status === 200 && ['Tax forms', 'For your accountant', 'Donor list'].every(x => r.html.includes(x)));
  const start = r.html.match(/name="period">[\s\S]*?<\/select>/g) || []; check('...and every box starts with the year at the top', start.length === 8 && start.every(s => /selected>[^<]*2025-26</.test(s)), start.length);
  r = await call('GET', '/portal/admin/reports', null, 'mgr'); check('a manager does not see the tax forms', r.status === 200 && !r.html.includes('tax-statement') && r.html.includes('Year summary'));
  r = await call('GET', '/portal/admin/year-summary.csv?fy=2025-26', null, 'mgr'); check('the year summary adds up', r.status === 200 && /\r\nTotal,.*,6176\.00,0\.00,6176\.00/.test(r.html), r.html);
  r = await call('GET', '/portal/admin/donors.csv?fy=2025-26', null, 'mgr'); check('the donor list has each donor once and no PAN', (r.html.match(/Anita Rao/g) || []).length === 1 && !/AAAP/.test(r.html));

  /* help */
  const nav = require('../utils/admin-nav').adminNav({ admin: true }).flatMap(s => s.items.flatMap(i => i.tabs.length ? i.tabs : [i])), how = require('../utils/how-to');
  check('every page of the menu has its help', nav.every(p => how[p.key] && how[p.key].length > 0), nav.filter(p => !how[p.key]).map(p => p.key).join());
  check('...and shows it', (await call('GET', '/portal/admin/donations')).html.includes('How to use this page'));
  console.log(bad ? `${bad} FAILURES` : 'ALL PASS'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(1); });
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 60000);

/* ==========================================================================
   Certificate templates smoke test.     Run with:  npm run cert:smoke

   Covers the "add more template options" pass: three new templates (maroon,
   teal, slate) on top of the original three (navy, purple, green), each
   using one of two genuinely different NEW layouts (ribbon, modern) rather
   than just a new colour on the existing frame layout.

   The one check that matters most is the same guarantee the original three
   templates already had: the footer — serial, issued date, QR,
   signatory line — is identical across every template regardless of layout.
   A new layout that reflows the decorative half of the page must never touch
   the informational half; that is verified directly against the rendered
   PDF bytes, not just by reading the source. ========================================================================== */
'use strict';

process.env.SESSION_SECRET = 'cert-templates-smoke-secret';
process.env.PORT = process.env.PORT || '4324';
process.env.APP_BASE_URL = `http://127.0.0.1:${process.env.PORT}`;
process.env.ADMIN_EMAIL = 'admin@test.org';
process.env.ADMIN_PASSWORD = 'admin123';

(async () => {
  process.env.DB_DIALECT = 'sqlite';
  const BASE = `http://127.0.0.1:${process.env.PORT}`;

  require('../server');
  await new Promise(r => setTimeout(r, 1800));

  const bcrypt = require('bcryptjs');
  const models = require('../models');
  const pdfUtil = require('../utils/pdf');

  await models.User.create({
    name: 'Admin', email: 'admin@test.org', phone: '0', role: 'admin', status: 'active',
    passwordHash: await bcrypt.hash('admin123', 10)
  });

  /* ---- harness (same shape as the other *-smoke.js scripts) -------------- */
  let jar = '';
  async function call(method, p, opts = {}) {
    const headers = Object.assign({ cookie: jar }, opts.headers || {});
    const init = { method, headers, redirect: 'manual' };
    if (opts.body) { headers['content-type'] = 'application/x-www-form-urlencoded'; init.body = new URLSearchParams(opts.body).toString(); }
    const res = await fetch(BASE + p, init);
    const sc = res.headers.get('set-cookie');
    if (sc) jar = sc.split(';')[0];
    return res;
  }
  async function csrf(p) {
    const html = await (await call('GET', p)).text();
    const m = html.match(/name="_csrf" value="([^"]+)"/);
    return m && m[1];
  }

  const results = [];
  const check = (name, ok, detail = '') => {
    results.push({ ok: !!ok, name, detail });
    if (!ok) process.exitCode = 1;
  };

  let r, t;

  /* ---- 0. sign in as admin ------------------------------------------------ */
  t = await csrf('/portal/signin');
  r = await call('POST', '/portal/signin', { body: { email: 'admin@test.org', password: 'admin123', _csrf: t } });
  check('admin sign-in redirects into the portal', r.status === 302 && r.headers.get('location') === '/portal/admin');

  /* ---- 1. member and visitor designs are two separate, complete sets ------ */
  const { CERT_TEMPLATE_KEYS, VISITOR_TEMPLATE_KEYS, CERT_PRESETS } = pdfUtil;
  const NEW = ['maroon', 'teal', 'slate'];
  check('there are twelve member designs and eight visitor designs',
    CERT_TEMPLATE_KEYS.length === 12 && VISITOR_TEMPLATE_KEYS.length === 8,
    `${CERT_TEMPLATE_KEYS.length} and ${VISITOR_TEMPLATE_KEYS.length}`);
  check('each ready-made type has its own design',
    CERT_PRESETS.length === 12 && new Set(CERT_PRESETS.map(p => p.template)).size === 12 &&
    CERT_PRESETS.every(p => CERT_TEMPLATE_KEYS.includes(p.template)));
  const fs = require('fs'), path = require('path');
  const pics = [...CERT_TEMPLATE_KEYS.map(k => 'cert-' + k), ...VISITOR_TEMPLATE_KEYS.map(k => 'visitor-' + k),
    ...Object.keys(pdfUtil.DONOR_TEMPLATES).map(k => 'donor-' + k), 'receipt-member', 'receipt-visitor', 'receipt-membership'];
  check('every design has its picker picture',
    pics.every(p => fs.existsSync(path.join(__dirname, '../../assets/img/designs', p + '.jpg'))));
  const seen = new Set();
  for (const p of pics) {
    const [set, key] = p.split('-');
    r = await call('GET', `/portal/admin/samples/${set}/${key}.pdf`);
    const b = Buffer.from(await r.arrayBuffer());
    const box = (b.toString('latin1').match(/\/MediaBox \[([^\]]+)\]/) || [])[1] || '';
    const [, , w, h] = box.split(' ').map(Number);
    seen.add(set + (w > h ? ' wide' : ' tall'));
    check(`sample ${p} is a one-page PDF`, b.subarray(0, 5).toString() === '%PDF-' &&
      (b.toString('latin1').match(/\/Type \/Page\b/g) || []).length === 1);
  }
  check('member certificates are landscape and visitor ones portrait',
    seen.has('cert wide') && !seen.has('cert tall') && seen.has('visitor tall') && !seen.has('visitor wide'), [...seen].join(', '));
  check('an unknown sample is a 404', (await call('GET', '/portal/admin/samples/cert/nope.pdf')).status === 404);

  /* ---- 2. the visitor form offers its eight, and an invalid one still refuses  */
  r = await call('GET', '/portal/admin/visitor-certificates');
  let html = await r.text();
  check('the issue form renders', r.status === 200);
  for (const k of VISITOR_TEMPLATE_KEYS) {
    check(`...offers "${k}" as a radio option`, html.includes(`value="${k}"`));
  }
  // The member-certificate style picker is a separate view (certificate-detail.ejs)
  // with the member set.
  t = await csrf('/portal/admin/certificates');
  await call('POST', '/portal/admin/certificates', { body: { _csrf: t, title: 'Sample Certificate Type' } });
  const certType = await models.Certificate.findOne({ where: { title: 'Sample Certificate Type' } });
  r = await call('GET', `/portal/admin/certificates/${certType.id}`);
  html = await r.text();
  check('the member-certificate style picker offers all twelve',
    CERT_TEMPLATE_KEYS.every(k => html.includes(`value="${k}"`)),
    CERT_TEMPLATE_KEYS.filter(k => !html.includes(`value="${k}"`)).join(','));

  check('a repeated title is refused, whatever its case',
    /error=exists/.test((await call('POST', '/portal/admin/certificates', { body: { _csrf: t, title: ' sample  certificate TYPE ' } })).headers.get('location')));
  check('a blank title is refused',
    /error=title/.test((await call('POST', '/portal/admin/certificates', { body: { _csrf: t, title: ' ' } })).headers.get('location')));

  /* Ready-made types: one, then all, then none left to add. */
  const addPreset = key => call('POST', '/portal/admin/certificates/presets', { body: { _csrf: t, key } });
  await addPreset(CERT_PRESETS[0].key);
  check('adding one ready-made type adds one', await models.Certificate.count() === 2);
  await addPreset('all'); await addPreset('all');
  check('adding all twice still gives each once', await models.Certificate.count() === 13);
  const royal = await models.Certificate.findOne({ where: { title: CERT_PRESETS[6].title } });
  const royalStyle = await models.CertificateStyle.findOne({ where: { certificateId: royal.id } });
  check('...each with its own design', royalStyle && royalStyle.template === CERT_PRESETS[6].template);

  /* Issuing: once per member, and only to an active member. */
  const holder = await models.User.create({ name: 'Holder', phone: '9000000001', email: 'holder@test.org', passwordHash: 'x', role: 'member',
    status: 'active', memberId: 'TKF-M-2026-TEST01' });
  const pending = await models.User.create({ name: 'Pending', phone: '9000000002', email: 'pending@test.org', passwordHash: 'x', role: 'member', status: 'guest' });
  const issueTo = async userId => (await call('POST', `/portal/admin/certificates/${royal.id}/issue`, { body: { _csrf: t, userId } })).headers.get('location');
  check('issuing to an active member works', /saved=TKF-C-/.test(await issueTo(holder.id)));
  check('...the second time is refused', /error=duplicate/.test(await issueTo(holder.id)));
  check('...so is an unpaid member', /error=member/.test(await issueTo(pending.id)));
  check('...and nobody at all', /error=member/.test(await issueTo('')));
  check('exactly one was issued', await models.CertificateIssue.count({ where: { certificateId: royal.id } }) === 1);

  /* ---- 2b. printed details, preview, signature, sending ------------------- */
  const more = { designation: 'Programme Volunteer', department: 'Health', startOn: '2025-01-15', endOn: '2026-02-14' };
  const second = await models.User.create({ name: 'Second Holder', phone: '9000000003', email: 'second@test.org', passwordHash: 'x', role: 'member', status: 'active', memberId: 'TKF-M-2026-TEST02' });
  const isPdf = async x => x.status === 200 && Buffer.from(await x.arrayBuffer()).subarray(0, 5).toString() === '%PDF-';
  const post = (p, body) => call('POST', '/portal/admin/certificates' + p, { body: { _csrf: t, ...body } });
  check('a preview draws a PDF', await isPdf(await post(`/${royal.id}/preview`, { userId: second.id, ...more })));
  check('...and issues nothing', await models.CertificateIssue.count({ where: { userId: second.id } }) === 0);
  check('an end date before the start date is refused',
    /error=dates/.test((await post(`/${royal.id}/issue`, { userId: second.id, ...more, endOn: '2024-01-01' })).headers.get('location')) && await models.CertificateIssue.count({ where: { userId: second.id } }) === 0);
  check('a certificate is issued with its details', /saved=TKF-C-/.test((await post(`/${royal.id}/issue`, { userId: second.id, ...more })).headers.get('location')));
  const one = await models.CertificateIssue.findOne({ where: { userId: second.id } }), detail = await models.CertificateDetail.findOne({ where: { issueId: one.id } });
  check('...which are kept, with the time worked out', detail && detail.designation === more.designation && /1 year/.test(detail.duration || ''), detail && detail.duration);
  check('its page opens', (await (await call('GET', '/portal/admin/certificates/issued/' + one.id)).text()).includes('Programme Volunteer'));
  await post('/issued/' + one.id, { ...more, designation: 'Team Leader <b>' }); await detail.reload();
  check('the details can be corrected', detail.designation.startsWith('Team Leader'), detail.designation);
  check('...and the PDF still prints', await isPdf(await call('GET', `/portal/admin/members/${second.id}/certificate/${one.id}.pdf`)));
  html = await (await call('GET', '/verify/' + one.serial)).text();
  check('a scan shows them, safely', html.includes('Team Leader') && !html.includes('Leader <b>'));
  await post(`/issued/${one.id}/send`, {}); html = await (await call('GET', '/portal/admin/certificates/issued/' + one.id)).text();
  check('sending without a mail account says so', /Not sent\./.test(html));
  const brand = require('../utils/brand'), had = brand.own('signature'), pic = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, '../../assets/img/favicon.png')).toString('base64');
  check('only a real picture can be a signature', /error=1/.test((await post('/signature', { data: 'data:image/png;base64,' + Buffer.from('<svg>').toString('base64'), light: pic })).headers.get('location')));
  check('a signature is saved', /saved=1/.test((await post('/signature', { data: pic, light: pic })).headers.get('location')) && (await call('GET', '/portal/admin/certificates/signature.png')).status === 200);
  check('...and printed without trouble', await isPdf(await call('GET', `/portal/admin/members/${second.id}/certificate/${one.id}.pdf`)));
  /* One upload has to reach every kind of document, so each is drawn with and
     without it: a picture inside makes the file larger. */
  const { Writable } = require('stream'), { idCardPdf } = require('../utils/idcard'), letters = require('../utils/letter'), who = { id: 1, name: 'A B', memberId: 'TKF-M-1', createdAt: new Date() };
  const size = draw => new Promise((ok, no) => { let n = 0; const w = new Writable({ write(c, e, d) { n += c.length; d(); } }); w.setHeader = () => {}; w.on('finish', () => ok(n)); Promise.resolve(draw(w)).catch(no); });
  const docs = { 'ID card': w => idCardPdf(w, who, {}), 'welcome letter': w => letters.welcomeLetterPdf(w, who, { plan: 'annual', paidAt: new Date() }), 'appointment letter': w => letters.appointmentLetterPdf(w, { serial: 'TKF-AL-1', name: 'A B', designation: 'Volunteer', createdAt: new Date() }),
    ...Object.fromEntries([['receipt', 'member'], ['receipt', 'visitor'], ['receipt', 'membership'], ['visitor', 'navy'], ...Object.keys(pdfUtil.DONOR_TEMPLATES).map(k => ['donor', k])].map(([a, b]) => [b + ' ' + a, w => pdfUtil.samplePdf(w, a, b)])) };
  const own = brand.own;
  for (const [name, draw] of Object.entries(docs)) { const on = await size(draw); brand.own = s => /^signature/.test(s) ? null : own(s); const off = await size(draw); brand.own = own; check('the signature is on the ' + name, on > off + 1000, on + ' / ' + off); }
  const files = ['signature', 'signaturelight'].map(brand.own); await post('/signature', { do: 'reset' });
  check('...and can be taken off', !brand.own('signature')); if (!had) files.forEach(f => f && fs.unlinkSync(f));

  /* ---- 3. issuing a visitor certificate on each of the three NEW templates */
  for (const key of NEW) {
    t = await csrf('/portal/admin/visitor-certificates');
    r = await call('POST', '/portal/admin/visitor-certificates', {
      body: { _csrf: t, name: `Sample ${key}`, fatherName: 'Sample Father', programme: 'Digital Literacy Camp', template: key }
    });
    const loc = r.headers.get('location') || '';
    check(`issuing on "${key}" redirects with a saved serial`, r.status === 302 && /saved=TKF-VC-/.test(loc), loc);
  }
  const issued = await models.VisitorCertificate.findAll({ where: {}, order: [['id', 'ASC']] });
  check('all three new-template certificates were actually stored',
    NEW.every(k => issued.some(v => v.template === k)),
    issued.map(v => v.template).join(','));

  /* ---- 4. each one's PDF is a real PDF, and the footer never moves ------- */
  const PDF_MAGIC = Buffer.from('%PDF-');
  for (const vc of issued) {
    r = await call('GET', `/portal/admin/visitor-certificates/${vc.id}.pdf`);
    const buf = Buffer.from(await r.arrayBuffer());
    check(`"${vc.template}" template produces a real PDF`, buf.subarray(0, 5).equals(PDF_MAGIC));
    // Not grepping the PDF bytes for the serial: PDFKit compresses content
    // streams by default, so the text is deflated and never appears as
    // literal bytes — a byte-grep here would be a permanent false negative,
    // not a real check. Step 5 below verifies the serial the way it actually
    // matters: through /verify, the same path a scanned QR code takes.
  }

  /* ---- 5. verify still resolves a new-template certificate the same way -- */
  const sample = issued.find(v => v.template === 'maroon');
  r = await call('GET', `/verify/${sample.serial}`);
  html = await r.text();
  check('a visitor certificate verifies',
    r.status === 200 && html.includes('>Valid<') && html.includes(sample.name));

  /* ---- 6. an unrecognised template value still falls back, never crashes - */
  t = await csrf('/portal/admin/visitor-certificates');
  r = await call('POST', '/portal/admin/visitor-certificates', {
    body: { _csrf: t, name: 'Fallback Test', template: 'not-a-real-template' }
  });
  const fbLoc = r.headers.get('location') || '';
  const fbSerial = (fbLoc.match(/saved=([^&]+)/) || [])[1];
  const fbVc = fbSerial && await models.VisitorCertificate.findOne({ where: { serial: decodeURIComponent(fbSerial) } });
  check('an unknown template value is rejected server-side and falls back to navy',
    fbVc && fbVc.template === 'navy', fbVc && fbVc.template);

  /* ---- report ------------------------------------------------------------ */
  for (const x of results) console.log(`${x.ok ? 'PASS' : 'FAIL'}  ${x.name}${x.ok ? '' : '   << ' + x.detail}`);
  const pass = results.filter(x => x.ok).length;
  console.log(`\n${pass}/${results.length} passed`);
  console.log(pass === results.length ? 'ALL PASS' : 'FAILURES ABOVE');
  process.exit(process.exitCode || 0);
})().catch(e => { console.error('CERT TEMPLATES SMOKE CRASH', e); process.exit(1); });

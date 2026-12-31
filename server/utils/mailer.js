/* ==========================================================================
   Letters the portal sends by itself: the thank-you after a donation and the
   welcome to a new member. The office writes the words and picks the look on
   the Mail design screen; the account they go out from is on Mail setup.

   Every attempt is written to MailLog, including "mail was not set up yet", so
   anything missed can be sent later from the Sent emails screen.
   ========================================================================== */
'use strict';

const { Writable } = require('stream');
const dns = require('dns').promises;
const nodemailer = require('nodemailer');
const config = require('../config');
const settings = require('./settings');
const { serial } = require('./codes');
const { origin } = require('./verify');
const brand = require('./brand');
const pdf = require('./pdf');
const certificates = require('./certificates');
const form10ac = require('./form10ac');
const { welcomeLetterPdf } = require('./letter');
const { idCardPdf, cardContext } = require('./idcard');
const { User, Donation, DonationMeta, VisitorCertificate, MembershipPayment, IdCardProfile, MailLog, Certificate, CertificateIssue } = require('../models');

/* Each look is a run of colours. White words keep 4.5:1 or more on every part
   of it. Outlook for Windows draws no gradients and shows `base` instead. */
const COLOURS = {
  brand:  { label: 'Our colours', base: '#2230C4', run: '#5A1FBD,#2230C4,#0A5FAE,#08784A' },
  purple: { label: 'Purple', base: '#5B3480', run: '#3D1F8F,#7B2FB5,#A8358F' },
  blue:   { label: 'Blue', base: '#015A85', run: '#1B2F9C,#0566AE,#087A8F' },
  green:  { label: 'Green', base: '#2F5D03', run: '#0A5C52,#1A7A3C,#527A00' },
  red:    { label: 'Red', base: '#A81B2B', run: '#7E1650,#B3202F,#B84A00' }
};

const WORDS = require('./mail-words');
const KINDS = {
  donation: {
    label: 'Thank you for a donation', when: 'Sent to the donor as soon as a donation is received.',
    tags: { name: 'Donor name', amount: 'Amount', programme: 'Programme', receipt: 'Receipt number', date: 'Date' },
    files: { receipt: 'Donation receipt', certificate: 'Donor certificate', form10ac: 'Form No. 10AC' },
    start: {
      on: true, colour: 'brand', receipt: true, certificate: true, form10ac: true, design: 'kindness',
      ...WORDS.donation[0],
      button: 'See our work', link: '/work.html'
    },
    choices: WORDS.donation,
    why: 'You receive this email because a donation was made with this address.', box: 'Donation details', ref: v => v.receipt,
    facts: v => [['Amount', v.amount], ['Programme', v.programme], ['Receipt number', v.receipt], ['Date', v.date]]
  },
  welcome: {
    label: 'Welcome to a new member', when: 'Sent when a new member’s first fee is received.',
    tags: { name: 'Member name', memberid: 'Member ID', plan: 'Plan', validtill: 'Valid until', amount: 'Fee paid' },
    files: { letter: 'Welcome letter', idcard: 'ID card', receipt: 'Membership receipt' },
    start: {
      on: true, colour: 'brand', letter: true, idcard: true, receipt: true,
      ...WORDS.welcome[0],
      button: 'Open my member page', link: '/portal/signin'
    },
    choices: WORDS.welcome,
    why: 'You receive this email because you became a member with this address.', box: 'Membership details', ref: v => v.memberid,
    facts: v => [['Member ID', v.memberid], ['Plan', v.plan], ['Valid until', v.validtill], ['Fee paid', v.amount]]
  },
  certificate: {
    label: 'Certificate for a member', when: 'Sent when a certificate is issued, if this is switched on. You can also send it by hand from the certificate.',
    tags: { name: 'Member name', certificate: 'Certificate', serial: 'Certificate number', date: 'Date of issue' },
    files: { certificate: 'Certificate' },
    start: {
      on: false, colour: 'brand', certificate: true,
      ...WORDS.certificate[0],
      button: 'Check a certificate', link: '/verify'
    },
    choices: WORDS.certificate,
    why: 'You receive this email because a certificate was issued to you.', box: 'Certificate details', ref: v => v.serial,
    facts: v => [['Certificate', v.certificate], ['Certificate number', v.serial], ['Date of issue', v.date]]
  }
};

/* Written on the Notices screen, so it has no design page of its own. */
const LETTERS = { ...KINDS, notice: { files: {}, facts: () => [], ref: () => '', why: 'You receive this email because you gave to or registered with True Kind Foundation.' },
  password: { files: {}, facts: () => [], ref: () => '', why: 'You receive this email because a new password was asked for on our website.' } };

const template = kind => ({ ...KINDS[kind].start, ...(settings.get('maildesign')[kind] || {}) });

/* Only known fields, trimmed; an emptied required line goes back to the start text. */
function cleanTemplate(kind, body) {
  const k = KINDS[kind], b = body || {}, out = {};
  const s = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);
  out.on = b.on === 'on';
  out.colour = COLOURS[b.colour] ? b.colour : k.start.colour;
  out.subject = s(b.subject, 150).replace(/\s+/g, ' ') || k.start.subject;
  out.heading = s(b.heading, 100).replace(/\s+/g, ' ') || k.start.heading;
  out.message = s(b.message, 3000) || k.start.message;
  out.button = s(b.button, 40);
  out.link = s(b.link, 300);
  out.sign = s(b.sign, 200);
  for (const f of Object.keys(k.files)) out[f] = b[f] === 'on';
  if (kind === 'donation') out.design = pdf.DONOR_TEMPLATES[b.design] ? b.design : k.start.design;
  return out;
}

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (text, v) => String(text || '').replace(/\{(\w+)\}/g, (m, k) => k in v ? (v[k] == null ? '' : v[k]) : m);
function address(link) {
  if (/^https?:\/\//i.test(link)) return link;
  return /^\/(?!\/)/.test(link) ? origin() + link : '';
}

/* Ticked, and there to be sent: Form 10AC only once the office has uploaded it. */
const attached = (k, t, all) => Object.keys(k.files).filter(f => t[f] && (f !== 'form10ac' || all || form10ac.own()));

/* Tables and inline styles, because that is what mail programs still need. */
function render(kind, t, v, { logo = 'cid:tk-logo', see = false, all = false } = {}) {
  const look = COLOURS[t.colour] || COLOURS.brand, o = config.org, k = LETTERS[kind], href = address(t.link);
  const paint = `background-color:${look.base};background-image:linear-gradient(100deg,${look.run})`;
  const F = 'font-family:Arial,Helvetica,sans-serif;', P = F + 'font-size:16px;line-height:1.65;color:#1f2937;', small = F + 'font-size:13px;line-height:1.6;';
  const table = (style, rows, more = '') => `<table role="presentation" cellpadding="0" cellspacing="0" ${more} style="${style}">${rows}</table>`;
  const paras = fill(t.message, v).split(/\n\s*\n/).filter(x => x.trim())
    .map(p => `<p style="margin:0 0 18px;${P}">${esc(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
  const facts = k.facts(v).filter(f => f[1]).map(([a, b], i) =>
    `<tr><td style="padding:10px 18px;${i ? 'border-top:1px solid #dde2f0;' : ''}${F}font-size:15px;line-height:1.5;color:#4b5563">${esc(a)}</td><td align="right" style="padding:10px 18px;${i ? 'border-top:1px solid #dde2f0;' : ''}${F}font-size:15px;line-height:1.5;font-weight:bold;color:#111827">${esc(b)}</td></tr>`).join('');
  const files = attached(k, t, all);
  const title = words => `<p style="margin:0 0 10px;${F}font-size:15px;line-height:1.4;font-weight:bold;color:${look.base}">${words}</p>`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(fill(t.subject, v))}</title></head>
<body style="margin:0;padding:0;background:#e9ecf5"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9ecf5"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="padding:22px 32px">${table('', `<tr><td><img src="${esc(logo)}" width="104" alt="${esc(o.name)}" style="display:block;width:104px;height:auto;border:0"></td><td align="right" style="${small}color:#4b5563">${k.ref(v) ? `Reference<br><strong style="color:#111827">${esc(k.ref(v))}</strong><br>` : ''}${esc(day(new Date()))}</td></tr>`, 'width="100%"')}</td></tr>
<tr><td style="padding:40px 32px;${paint}"><h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-weight:normal;font-size:32px;line-height:1.2;color:#ffffff">${esc(fill(t.heading, v))}</h1></td></tr>
<tr><td style="padding:32px 32px 14px">${paras}
${facts ? `<div style="margin:10px 0 28px">${title(esc(k.box))}${table('background:#f4f6fc;border-radius:12px', facts, 'width="100%"')}</div>` : ''}
${files.length ? `<div style="margin:0 0 28px">${title('Attached to this email')}${table('', files.map(f => `<tr><td style="padding:0 12px 8px 0"><span style="display:inline-block;padding:3px 8px;border-radius:5px;background:#b3202f;${F}font-size:12px;line-height:1.4;font-weight:bold;color:#ffffff">PDF</span></td><td style="padding:0 0 8px;${F}font-size:15px;line-height:1.5;color:#1f2937">${see ? `<a href="#" data-see="${f}" style="color:#1f2937">${esc(k.files[f])}</a>` : esc(k.files[f])}</td></tr>`).join(''))}</div>` : ''}
${t.button && href ? table('margin:0 0 30px', `<tr><td style="${paint};border-radius:26px"><a href="${esc(href)}" style="display:inline-block;padding:14px 28px;${F}font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${esc(t.button)}</a></td></tr>`) : ''}
${t.sign ? `<p style="margin:0 0 22px;${P}">${esc(fill(t.sign, v)).replace(/\n/g, '<br>')}</p>` : ''}</td></tr>
<tr><td style="padding:24px 32px;${paint};${small}color:#ffffff"><strong style="font-size:15px">${esc(o.name)}</strong><br>${esc(o.address)}<br>${esc(o.phone)} | <a href="mailto:${esc(o.email)}" style="color:#ffffff">${esc(o.email)}</a><br>Reg. No ${esc(o.regNo)} | NGO Darpan ${esc(o.darpan)} | PAN ${esc(o.pan)}</td></tr>
</table><p style="max-width:600px;margin:16px auto 0;${small}color:#4b5563">${esc(k.why)}${v.stop ? ` <a href="${esc(v.stop)}" style="color:#4b5563">Stop these emails</a>` : ''}</p></td></tr></table></body></html>`;
  const text = [fill(t.heading, v), fill(t.message, v), k.facts(v).filter(f => f[1]).map(f => f.join(': ')).join('\n'),
    t.button && href ? `${t.button}: ${href}` : '', fill(t.sign, v), `${o.name}\n${o.address}\n${o.phone}`, v.stop ? 'Stop these emails: ' + v.stop : ''].filter(Boolean).join('\n\n');
  return { subject: fill(t.subject, v).replace(/\s+/g, ' ').slice(0, 200), html, text };
}

/* The PDF functions write to an Express response; this is just enough of one. */
function toBuffer(draw) {
  return new Promise((resolve, reject) => {
    const parts = [];
    const out = new Writable({ write(chunk, enc, cb) { parts.push(chunk); cb(); } });
    out.setHeader = () => {};
    out.on('finish', () => resolve(Buffer.concat(parts))).on('error', reject);
    Promise.resolve(draw(out)).catch(reject);
  });
}

const rs = p => '₹' + (p / 100).toLocaleString('en-IN');
const day = d => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '';

/* One certificate per donation, however often the email is sent again. */
async function donorCertificate(d, name, email, design) {
  const [meta] = await DonationMeta.findOrCreate({ where: { donationId: d.id } });
  let vc = meta.certificateId && await VisitorCertificate.findByPk(meta.certificateId);
  if (!vc) {
    vc = await VisitorCertificate.create({ serial: serial('TKF-VC'), name, email, template: 'donor:' + design,
      programme: d.category, issuedOn: new Date(d.paidAt || Date.now()).toISOString().slice(0, 10) });
    await meta.update({ certificateId: vc.id });
  }
  return vc;
}

/* The person, the values and the attachments for one record; null if it is gone. */
async function gather(kind, refId, t) {
  if (kind === 'donation') {
    const d = await Donation.findOne({ where: { id: refId, status: 'paid' } });
    if (!d) return null;
    const user = d.userId ? await User.findByPk(d.userId) : null, who = d.guest || user || {};
    const name = who.name || 'Friend';
    const files = [];
    if (who.email && t.receipt) files.push({ filename: `Receipt ${d.receiptNo}.pdf`, content: () => toBuffer(o => pdf.receiptPdf(o, d, user)) });
    if (who.email && t.certificate) {
      const vc = await donorCertificate(d, name, who.email, t.design);
      files.push({ filename: `Certificate ${vc.serial}.pdf`, content: () => toBuffer(o => pdf.visitorCertificatePdf(o, vc)) });
    }
    if (who.email && t.form10ac && form10ac.own()) files.push({ filename: form10ac.FILENAME, content: form10ac.read });
    return { email: who.email, name, files, values: { name, amount: rs(d.amount), programme: d.category === 'Where it is needed most' ? 'the work that needs it most' : d.category, receipt: d.receiptNo, date: day(d.paidAt) } };
  }
  if (kind === 'certificate') {
    const i = await CertificateIssue.findByPk(refId, { include: [{ model: Certificate, as: 'certificate' }, { model: User, as: 'user' }] });
    if (!i || !i.user || !i.certificate) return null;
    const files = t.certificate ? [{ filename: `Certificate ${i.serial}.pdf`, content: () => toBuffer(o => certificates.print(o, i, i.user)) }] : [];
    return { email: i.user.email, name: i.user.name, files, values: { name: i.user.name, certificate: i.certificate.title, serial: i.serial, date: day(i.issuedAt) } };
  }
  const p = await MembershipPayment.findByPk(refId), user = p && await User.findByPk(p.userId);
  if (!user) return null;
  const values = { name: user.name, memberid: user.memberId, plan: (config.plans[p.plan] || {}).name || p.plan, validtill: day(p.validTill), amount: rs(p.amount) };
  const files = [];
  if (t.letter) files.push({ filename: 'Welcome letter.pdf', content: () => toBuffer(o => welcomeLetterPdf(o, user, p)) });
  if (t.idcard) {
    const c = await cardContext(IdCardProfile, user);
    if (!c.reason) files.push({ filename: `ID card ${c.code}.pdf`, content: () => toBuffer(o => idCardPdf(o, user, c.profile, { code: c.code, photoPath: c.photoPath })) });
  }
  if (t.receipt) files.push({ filename: `Receipt ${p.receiptNo}.pdf`, content: () => toBuffer(o => pdf.membershipReceiptPdf(o, p, user)) });
  return { email: user.email, name: user.name, files, values };
}

/* Which server sends for this address: read from where its mail arrives, so
   the office need not know it. */
const HOSTS = [[/google|gmail/, 'smtp.gmail.com', 465], [/hostinger/, 'smtp.hostinger.com', 465], [/zoho\.in/, 'smtppro.zoho.in', 465], [/zoho/, 'smtppro.zoho.com', 465],
  [/titan/, 'smtp.titan.email', 465], [/secureserver/, 'smtpout.secureserver.net', 465], [/outlook|office365/, 'smtp.office365.com', 587], [/yahoo/, 'smtp.mail.yahoo.com', 465]];
async function findServer(email) {
  const domain = email.split('@')[1] || '', pick = names => { const h = HOSTS.find(x => names.some(n => x[0].test(n))); return h && { host: h[1], port: h[2] }; };
  if (/^(gmail|googlemail|yahoo|outlook|hotmail|live)\./.test(domain)) return pick([domain.replace(/^(hotmail|live)/, 'outlook')]);
  const mx = await Promise.race([dns.resolveMx(domain).catch(() => []), new Promise(r => setTimeout(r, 6000, []))]);
  return pick(mx.map(m => m.exchange.toLowerCase())) || null;
}
/* Sign in to the mail account without sending anything. */
const check = s => transport(s).verify().then(() => null, explain);

const ready = (s = settings.get('mail')) => !!(s.host && s.user && s.pass && s.fromEmail);

function transport(s, more) {
  const plain = s.port === 1025 && /^(localhost|127\.0\.0\.1)$/.test(s.host);      // a local mail catcher
  return nodemailer.createTransport({
    host: s.host, port: s.port, secure: s.port === 465, requireTLS: !plain && s.port !== 465, ignoreTLS: plain,
    auth: { user: s.user, pass: s.pass }, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 40000, ...more
  });
}

/* What a person can act on, not a library's error text. */
function explain(e) {
  if (e.code === 'EAUTH') return 'The mail account refused the username or password. Gmail needs an app password, not the normal one.';
  if (['EDNS', 'ENOTFOUND'].includes(e.code)) return 'The mail server name was not found. Check its spelling.';
  if (['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ETLS'].includes(e.code)) return 'The mail server did not answer. Check the server name and port.';
  if (e.code === 'EENVELOPE') return 'The mail server refused the address.';
  return String(e.message || e).slice(0, 300);
}

/* One connection kept open for many emails; the caller closes it. */
const open = () => transport(settings.get('mail'), { pool: true, maxConnections: 1, maxMessages: 50 });

async function deliver(to, name, mail, files = [], line) {
  const s = settings.get('mail');
  await (line || transport(s)).sendMail({
    from: { name: s.fromName || config.org.name, address: s.fromEmail }, replyTo: s.replyTo || undefined,
    to: { name: String(name || '').replace(/[\r\n]/g, ' '), address: to }, ...mail,
    attachments: [{ filename: 'logo.png', path: brand.file('logo'), cid: 'tk-logo' },
      ...await Promise.all(files.map(async f => ({ filename: f.filename, content: await f.content(), contentType: 'application/pdf' })))]
  });
}

/* Send one automatic letter. `again` sends it even if that letter is switched
   off, because then a person asked for it. Returns the MailLog row. */
async function sendFor(kind, refId, { again = false } = {}) {
  const t = template(kind);
  if (!t.on && !again) return null;
  let who = null;
  const log = (status, error, subject) => MailLog.create({ kind, refId, status, subject: subject || null,
    email: who && who.email, name: who && who.name, error: error ? String(error).slice(0, 400) : null });
  try {
    who = await gather(kind, refId, t);
    if (!who) return null;
    const mail = render(kind, t, who.values);
    if (!who.email) return log('failed', 'No email address was given.', mail.subject);
    if (!ready()) return log('notset', 'Mail was not set up yet.', mail.subject);
    await deliver(who.email, who.name, mail, who.files);
    return log('sent', null, mail.subject);
  } catch (e) { return log('failed', explain(e)); }
}

/* ---- samples for the design screen -------------------------------------- */
const SAMPLE = {
  donation: () => ({ name: 'Sample Name', amount: '₹2,500', programme: 'Skill Development', receipt: 'TKF-R-0000-SAMPLE', date: day(new Date()) }),
  welcome: () => ({ name: 'Sample Name', memberid: 'TKF-M-0000-SAMPLE', plan: 'Annual', validtill: day(Date.now() + 365 * 864e5), amount: '₹1,000' }),
  certificate: () => ({ name: 'Sample Name', certificate: 'Certificate of Appreciation', serial: 'TKF-C-0000-SAMPLE', date: day(new Date()) })
};

async function sampleFile(res, kind, file, design) {
  const now = new Date(), till = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  const user = { id: 0, name: 'Sample Name', memberId: 'TKF-M-0000-SAMPLE', email: 'name@example.org', phone: '90000 00000', membershipValidTill: till };
  if (kind === 'donation' && file === 'receipt') return pdf.samplePdf(res, 'receipt', 'visitor');
  if (kind === 'donation' && file === 'certificate') {
    await pdf.visitorCertificatePdf(res, { serial: 'TKF-VC-0000-SAMPLE', name: user.name, programme: 'Skill Development',
      template: 'donor:' + (pdf.DONOR_TEMPLATES[design] ? design : template('donation').design) }, true);
    return true;
  }
  if (kind === 'donation' && file === 'form10ac') {
    res.setHeader('Content-Type', 'application/pdf');
    res.end(form10ac.own() ? await form10ac.read() : await form10ac.samplePdf());
    return true;
  }
  if (kind === 'certificate' && file === 'certificate') return pdf.samplePdf(res, 'cert', 'navy');
  if (kind === 'welcome' && file === 'receipt') return pdf.samplePdf(res, 'receipt', 'membership');
  if (kind === 'welcome' && file === 'letter') { await welcomeLetterPdf(res, user, { plan: 'annual', paidAt: now, validTill: till }, { sample: true }); return true; }
  if (kind === 'welcome' && file === 'idcard') { await idCardPdf(res, user, { cardType: 'member' }, {}); return true; }
  return false;
}

async function sendTest(kind, to) {
  const t = template(kind), mail = render(kind, t, SAMPLE[kind]());
  mail.subject = 'Test: ' + mail.subject;
  try {
    await deliver(to, '', mail, attached(KINDS[kind], t)
      .map(f => ({ filename: f === 'form10ac' ? form10ac.FILENAME : `Sample ${f}.pdf`, content: () => toBuffer(o => sampleFile(o, kind, f)) })));
    await MailLog.create({ kind: 'test', email: to, subject: mail.subject, status: 'sent' });
    return null;
  } catch (e) {
    await MailLog.create({ kind: 'test', email: to, subject: mail.subject, status: 'failed', error: explain(e) });
    return explain(e);
  }
}

module.exports = { toBuffer, findServer, check, KINDS, COLOURS, SAMPLE, template, cleanTemplate, render, ready, explain, open, deliver, sendFor, sendTest, sampleFile };

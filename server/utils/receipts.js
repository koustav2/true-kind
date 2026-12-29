/* ==========================================================================
   Receipts. Three documents, three designs, all A5 landscape:

     membershipReceipt   purple: letterhead, title band, table of particulars
     memberReceipt       blue and green: a member's donation
     visitorReceipt      green: the framed, written-out receipt of an office book

   They look different on purpose. Somebody sorting a pile of paper should know
   which kind of money each one is without reading it.
   ========================================================================== */
'use strict';

const config = require('../config');
const K = require('./pdf-kit');
const { line, para, lockup, logoDisc, gradient, money, amountInWords, fmtDate, org } = K;

const INK = '#1F2937', SOFT = '#4B5563', RULE = '#E2E5EA';
const PAGE = { size: 'A5', layout: 'landscape' };       // 595 x 420

const MODE_LABEL = {
  online: 'Online (Razorpay)', cash: 'Cash', bank: 'Bank transfer', upi: 'UPI', cheque: 'Cheque'
};

function field(doc, label, value, x, y, w, o = {}) {
  line(doc, label, x, y, w, { size: 7.5, color: o.soft || SOFT });
  line(doc, value || '—', x, y + 11, w, { font: 'SB', size: o.size || 10.5, min: 6.5, color: o.color || INK });
}

function orgFoot(doc, x, y, w, color = SOFT) {
  doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.7).stroke(RULE);
  line(doc, `${org.address}`, x, y + 7, w, { size: 7, color });
  line(doc, `${org.phone}  ·  ${org.email}  ·  PAN ${org.pan}`, x, y + 17, w, { size: 7, color });
}

function heart(doc, x, y, s, color) {
  doc.path(`M ${x} ${y + s * 0.9} C ${x - s * 1.3} ${y} ${x - s * 0.7} ${y - s * 0.9} ${x} ${y - s * 0.2} C ${x + s * 0.7} ${y - s * 0.9} ${x + s * 1.3} ${y} ${x} ${y + s * 0.9} Z`).fill(color);
}

/* The four logo colours in one thin strip, as on the Foundation's letters. */
function strip(doc, W, h) {
  ['#0392D4', '#7D4AB1', '#59B306', '#DF3548'].forEach((c, i) => doc.rect(i * W / 4, 0, W / 4 + 0.5, h).fill(c));
}

async function membershipReceipt(res, p, user, sample) {
  const doc = K.open(res, `membership-${p.receiptNo}`, PAGE, `Membership fee receipt ${p.receiptNo}`);
  const W = doc.page.width, H = doc.page.height, who = user || {}, x = 32, w = W - 64, DEEP = '#4A2578';
  const plan = config.plans[p.plan] ? config.plans[p.plan].name : (p.plan || '—');

  doc.rect(0, 0, W, H).fill('#FFFFFF');
  strip(doc, W, 6);
  lockup(doc, x, 21, 176, 48);
  [org.address, `${org.phone}  ·  ${org.email}`, `Reg. No ${org.regNo}  ·  Darpan ${org.darpan}  ·  PAN ${org.pan}`]
    .forEach((s, i) => line(doc, s, 250, 27 + i * 12.5, W - 32 - 250, { size: 7.5, align: 'right', color: SOFT }));
  doc.rect(0, 82, W, 34).fill(DEEP);
  line(doc, 'Membership fee receipt', x, 89, 300, { font: 'H', size: 15.5, color: '#FFFFFF' });
  line(doc, `Receipt no  ${p.receiptNo}`, W - 292, 93, 260, { font: 'SB', size: 9.5, align: 'right', color: '#FFFFFF' });

  /* Who paid, and for what. */
  line(doc, 'Received with thanks from', x, 130, 300, { size: 8, color: SOFT });
  line(doc, who.name || '—', x, 141, 300, { font: 'H', size: 18, color: INK });
  line(doc, [who.email, who.phone].filter(Boolean).join('  ·  ') || '—', x, 165, 300, { size: 8.5, color: SOFT });
  [['Member ID', who.memberId], ['Plan', plan + ' membership'], ['Valid till', fmtDate(p.validTill)],
    ['Paid by', MODE_LABEL[p.mode] || p.mode], ['Reference', p.reference]].forEach(([k, v], i) => {
    const y = 184 + i * 20.5;
    doc.moveTo(x, y).lineTo(x + 300, y).lineWidth(0.7).stroke(RULE);
    line(doc, k, x, y + 6, 92, { size: 8.5, color: SOFT });
    line(doc, v || '—', x + 96, y + 5.5, 204, { font: 'SB', size: 9.5, min: 6.5, color: INK });
  });
  doc.moveTo(x, 286.5).lineTo(x + 300, 286.5).lineWidth(0.7).stroke(RULE);

  /* How much. */
  const bx = 360, bw = W - 32 - bx;
  doc.rect(bx, 130, bw, 156.5).fill('#F6F1FB');
  doc.rect(bx, 130, bw, 2.5).fill(DEEP);
  field(doc, 'Date', fmtDate(p.paidAt || p.createdAt), bx + 16, 144, 100);
  doc.roundedRect(bx + bw - 62, 146, 46, 18, 3).lineWidth(1.2).stroke('#3F7F04');
  line(doc, 'PAID', bx + bw - 62, 149.5, 46, { font: 'SB', size: 9.5, align: 'center', cs: 1, color: '#3F7F04' });
  doc.moveTo(bx + 16, 178).lineTo(bx + bw - 16, 178).lineWidth(0.7).stroke('#D9CBEA');
  line(doc, 'Amount received', bx + 16, 190, bw - 32, { size: 8.5, color: SOFT });
  line(doc, money(p.amount), bx + 16, 202, bw - 32, { font: 'H', size: 31, min: 14, color: DEEP });
  para(doc, amountInWords(p.amount), bx + 16, 246, bw - 32, 30, { size: 8.5, color: INK, gap: 1 });

  await K.codes(doc, p.receiptNo, fmtDate(p.paidAt || p.createdAt), x, 303, { accent: '#6A3A9E' });
  K.signature(doc, bx, 358, bw, '#4B5563', 46);
  if (sample) K.sampleMark(doc);
  doc.end();
}

async function memberReceipt(res, d, user, sample) {
  const doc = K.open(res, `receipt-${d.receiptNo}`, PAGE, `Member donation receipt ${d.receiptNo}`);
  const W = doc.page.width, H = doc.page.height, who = user || d.guest || {}, x = 32, w = W - 64;

  doc.rect(0, 0, W, H).fill('#FFFFFF');
  doc.path(`M 0 0 L ${W} 0 L ${W} 92 C 430 142 210 66 0 126 Z`).fill('#CDEBB2');
  doc.path(`M 0 0 L ${W} 0 L ${W} 78 C 430 128 210 52 0 112 Z`).fill(gradient(doc, 0, 0, W, 0, '#025F92', '#0392D4', '#3FA35B'));
  logoDisc(doc, 76, 58, 42);
  line(doc, org.name, 134, 22, 280, { font: 'H', size: 18, color: '#FFFFFF' });
  line(doc, `Reg. No ${org.regNo}  ·  Darpan ${org.darpan}`, 134, 46, 290, { size: 8, color: '#E3F4FC' });
  line(doc, 'Member donation receipt', W - 232, 24, 200, { font: 'SB', size: 13, align: 'right', color: '#FFFFFF' });
  line(doc, d.receiptNo, W - 232, 44, 200, { size: 10, align: 'right', color: '#FFFFFF' });

  line(doc, 'Received with thanks from our member', x, 134, 280, { size: 8.5, color: SOFT });
  line(doc, who.name || '—', x, 146, 285, { font: 'H', size: 20, color: '#025F92' });
  line(doc, [who.email, who.phone].filter(Boolean).join('  ·  '), x, 174, 285, { size: 8.5, color: SOFT });
  field(doc, 'Member ID', who.memberId, x, 196, 140);
  field(doc, 'PAN', who.pan, x + 160, 196, 120);
  field(doc, 'Donated to', d.category, x, 234, 140);
  field(doc, 'Date', fmtDate(d.paidAt || d.createdAt), x + 160, 234, 120);

  const bx = 342, bw = W - bx - 32;
  doc.roundedRect(bx, 130, bw, 138, 12).fillAndStroke('#EFF9FE', '#A9DAF1');
  heart(doc, bx + bw / 2, 153, 11, '#59B306');
  line(doc, money(d.amount), bx + 10, 168, bw - 20, { font: 'H', size: 32, align: 'center', color: '#025F92' });
  para(doc, amountInWords(d.amount), bx + 14, 212, bw - 28, 24, { size: 8.5, align: 'center', color: SOFT, gap: 1 });
  line(doc, 'Thank you for giving as a member', bx + 10, 246, bw - 20, { font: 'SB', size: 9, align: 'center', color: '#2F6B12' });

  await K.codes(doc, d.receiptNo, fmtDate(d.paidAt || d.createdAt), x, 280, { accent: '#0276AC' });
  field(doc, 'Payment reference', d.gatewayRef || d.txnId, bx, 286, bw);
  K.signature(doc, bx + 30, 350, bw - 60);
  orgFoot(doc, x, 382, w);
  if (sample) K.sampleMark(doc);
  doc.end();
}

async function visitorReceipt(res, d, user, sample) {
  const doc = K.open(res, `receipt-${d.receiptNo}`, PAGE, `Visitor donation receipt ${d.receiptNo}`);
  const W = doc.page.width, H = doc.page.height, who = d.guest || user || {}, x = 40, w = W - 80, DEEP = '#2C5F08';

  doc.rect(0, 0, W, H).fill('#FFFFFF');
  doc.rect(12, 12, W - 24, H - 24).lineWidth(1.6).stroke(DEEP);
  doc.rect(16.5, 16.5, W - 33, H - 33).lineWidth(0.5).stroke(DEEP);

  lockup(doc, W / 2 - 100, 27, 200, 48, 'center');
  line(doc, `Reg. No ${org.regNo}  ·  NGO Darpan ${org.darpan}  ·  PAN ${org.pan}`, x, 82, w, { size: 8, align: 'center', color: INK });
  line(doc, `${org.address}  ·  ${org.phone}  ·  ${org.email}`, x, 94, w, { size: 7.5, align: 'center', color: SOFT });
  doc.rect(x, 112, w, 26).fill(DEEP);
  line(doc, 'Donation receipt', x, 116, w, { font: 'H', size: 14.5, align: 'center', color: '#FFFFFF' });

  line(doc, 'Receipt no', x, 151, 60, { size: 8.5, color: SOFT });
  line(doc, d.receiptNo, x + 54, 150, 200, { font: 'SB', size: 10, color: INK });
  line(doc, `Date  ${fmtDate(d.paidAt || d.createdAt)}`, W - 240, 150, 200, { font: 'SB', size: 10, align: 'right', color: INK });

  /* Written out along ruled lines, the way a receipt book is filled in. */
  const entry = (label, value, ex, y, ew, lw, o = {}) => {
    line(doc, label, ex, y + 5, lw, { size: 9, color: SOFT });
    line(doc, value || '—', ex + lw, y + (o.up || 4), ew - lw, { font: 'SB', size: 10.5, min: 6.5, color: INK, ...o });
    doc.moveTo(ex + lw, y + 20).lineTo(ex + ew, y + 20).lineWidth(0.6).stroke('#A9B79D');
  };
  entry('Received with thanks from', who.name, x, 172, w, 124, { font: 'H', size: 14.5, up: -2 });
  entry('The sum of', amountInWords(d.amount), x, 199, w, 124);
  entry('Towards', d.category, x, 226, w, 124);
  entry('Email and phone', [who.phone, who.email].filter(Boolean).join('  ·  '), x, 253, 392, 124, { size: 9, min: 6 });
  entry('PAN', who.pan, x + 404, 253, w - 404, 28, { size: 9.5 });

  await K.codes(doc, d.receiptNo, fmtDate(d.paidAt || d.createdAt), x, 300 - 8, { accent: DEEP, border: '#C5D3B8' });
  const bx = 352, bw = W - 40 - bx;
  doc.rect(bx, 292, bw, 44).fillAndStroke('#F1F7EA', DEEP);
  line(doc, money(d.amount), bx + 10, 297, bw - 20, { font: 'H', size: 25, min: 13, align: 'center', color: DEEP });
  line(doc, `Reference  ${d.gatewayRef || d.txnId || '—'}`, bx, 341, bw, { size: 7.5, align: 'center', color: SOFT });
  K.signature(doc, bx, 376, bw, '#4B5563', 25);
  if (sample) K.sampleMark(doc);
  doc.end();
}

module.exports = { MODE_LABEL, membershipReceipt, memberReceipt, visitorReceipt };

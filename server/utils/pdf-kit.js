/* ==========================================================================
   Shared drawing tools for every PDF the portal prints: receipts, certificates
   and letters. Fonts, money, dates, the logo, the QR block, and the handful of
   shapes the designs are built from.

   FONTS are bundled in server/assets/fonts (all SIL Open Font Licence, licence
   texts alongside). They have to be bundled: the runtime image is
   node:20-alpine, which ships no fonts at all, so a system font would work here
   and break in production. They also carry the rupee sign, which PDFKit's
   built-in Helvetica does not: it silently printed "¹1,500" for "₹1,500".
     R   Work Sans Regular      SB  Work Sans SemiBold
     H   Fraunces SemiBold      C   Cinzel Bold (formal capitals)
     S   Great Vibes (script)
   Certificates only (./cert-designs.js):
     CR  Cinzel Regular         P/PI Playfair Display Bold / Italic
     J/JB/JX  Plus Jakarta Sans Regular / Bold / ExtraBold
   ========================================================================== */
'use strict';

const path = require('path');
const PDFDocument = require('pdfkit');
const config = require('../config');
const { qrBuffer } = require('./codes');
const verify = require('./verify');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONTS = {
  R: 'WorkSans-Regular.ttf', SB: 'WorkSans-SemiBold.ttf', H: 'Fraunces-SemiBold.ttf',
  C: 'Cinzel-Bold.ttf', S: 'GreatVibes-Regular.ttf',
  CR: 'Cinzel-Regular.ttf', P: 'PlayfairDisplay-Bold.ttf', PI: 'PlayfairDisplay-Italic.ttf',
  J: 'PlusJakartaSans-Regular.ttf', JB: 'PlusJakartaSans-Bold.ttf', JX: 'PlusJakartaSans-ExtraBold.ttf'
};
const brand = require('./brand');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A document with the fonts registered, already piped to the response. */
function open(res, filename, options, title) {
  const doc = new PDFDocument({ margin: 0, ...options });
  Object.keys(FONTS).forEach(k => doc.registerFont(k, path.join(FONT_DIR, FONTS[k])));
  doc.info.Author = config.org.name;
  if (title) doc.info.Title = title;
  if (res.setHeader) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}.pdf"`);
  }
  doc.pipe(res);
  return doc;
}

function money(paise) { return '₹' + (paise / 100).toLocaleString('en-IN'); }

/* 12,34,567 -> "Twelve lakh thirty-four thousand five hundred and sixty-seven".
   A receipt states the amount twice, once in words, so a smudged or altered
   figure can be caught. */
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
  'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function words(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + words(n % 100) : '');
  for (const [size, name] of [[1e7, 'crore'], [1e5, 'lakh'], [1e3, 'thousand']]) {
    if (n >= size) return words(Math.floor(n / size)) + ' ' + name + (n % size ? ' ' + words(n % size) : '');
  }
}
function amountInWords(paise) {
  const r = Math.floor(paise / 100), p = Math.round(paise % 100);
  const s = (r ? words(r) + ' rupees' : '') + (p ? (r ? ' and ' : '') + words(p) + ' paise' : '') || 'zero rupees';
  return s.charAt(0).toUpperCase() + s.slice(1) + ' only';
}

/* A plain "YYYY-MM-DD" is read FIELD BY FIELD, not through new Date(). Sequelize
   DATEONLY hands back exactly that string and new Date() parses it as UTC
   midnight, so west of UTC the printed date would be the day before. */
function fmtDate(v) {
  if (!v) return '—';
  const m = typeof v === 'string' && v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[3] + ' ' + MONTHS[Number(m[2]) - 1] + ' ' + m[1];
  const t = v instanceof Date ? v : new Date(v);
  if (isNaN(t)) return '—';
  return ('0' + t.getDate()).slice(-2) + ' ' + MONTHS[t.getMonth()] + ' ' + t.getFullYear();
}

/* ---- text --------------------------------------------------------------- */

/** One line of text, shrunk until it fits `w`. Names and titles vary wildly in
    length; shrinking keeps them on one line instead of over the border.
    If it still will not fit at `min` it is cut with an ellipsis. */
function line(doc, str, x, y, w, o = {}) {
  let size = o.size || 10;
  const cs = o.cs || 0, min = o.min || size * 0.55, s = String(str == null ? '' : str);
  doc.font(o.font || 'R').fontSize(size);
  while (size > min && doc.widthOfString(s, { characterSpacing: cs }) > w) doc.fontSize(size -= 0.5);
  doc.fillColor(o.color || '#1F2937')
    .text(s, x, y, { width: w, align: o.align || 'left', characterSpacing: cs, height: size * 1.1, ellipsis: true, lineBreak: true });
  return size;
}

/** A paragraph limited to `h`: shrinks a little first, then ends in an ellipsis. */
function para(doc, str, x, y, w, h, o = {}) {
  let size = o.size || 10;
  const opt = { width: w, align: o.align || 'left', lineGap: o.gap == null ? 2.5 : o.gap };
  doc.font(o.font || 'R').fontSize(size);
  while (size > 7.5 && doc.heightOfString(str, opt) > h) doc.fontSize(size -= 0.5);
  const used = Math.min(h, doc.heightOfString(str, opt));
  doc.fillColor(o.color || '#1F2937').text(str, x, y, { ...opt, height: h, ellipsis: true });
  return y + used;
}

/* ---- the logo and the verification block --------------------------------- */

function logo(doc, x, y, w, h, align = 'center') {
  try { doc.image(brand.file('logo'), x, y, { fit: [w, h], align, valign: 'center' }); } catch (e) { /* never block a print */ }
}

/** The wide logo, for letterheads: symbol and name side by side. */
function lockup(doc, x, y, w, h, align = 'left') {
  try { doc.image(brand.file('lockup'), x, y, { fit: [w, h], align, valign: 'center' }); } catch (e) { /* never block a print */ }
}

/** The logo's symbol on a white disc, for use over a coloured area. The full logo
    has its name under it, which is too small to read inside a circle. */
function logoDisc(doc, cx, cy, r, ring) {
  doc.circle(cx, cy, r).fill('#FFFFFF');
  if (ring) doc.circle(cx, cy, r - 3).lineWidth(1).stroke(ring);
  try { doc.image(brand.file('icon'), cx - r * 0.68, cy - r * 0.68, { fit: [r * 1.36, r * 1.36], align: 'center', valign: 'center' }); } catch (e) { /* never block a print */ }
}

/* QR, serial and date, always together and always drawn by this one function,
   so no design can lose one of them. */
async function codes(doc, serial, issued, x, y, o = {}) {
  const accent = o.accent || '#7D4AB1';
  const qr = await qrBuffer(verify.printUrl(serial), { ec: 'Q', width: 420 });
  if (o.card !== false) {
    doc.roundedRect(x, y, 286, 88, 8).fillAndStroke('#FFFFFF', o.border || '#E2E5EA');
  }
  doc.image(qr, x + 8, y + 8, { width: 72 });
  const tx = x + 92, w = 184;
  line(doc, 'Serial number', tx, y + 11, w, { size: 8, color: '#4B5563' });
  line(doc, serial, tx, y + 21, w, { font: 'SB', size: 11.5 });
  line(doc, `Issued ${issued}`, tx, y + 38, w, { size: 8.5, color: '#4B5563' });
  /* On its own line and shrunk to fit: the live address is longer than localhost. */
  line(doc, 'Scan the QR, or check at', tx, y + 55, w, { size: 7.5, color: '#4B5563' });
  line(doc, verify.siteName() + '/verify', tx, y + 65.5, w, { font: 'SB', size: 8.5, min: 5, color: accent });
}

/* The uploaded signature, standing on `bottom`. One picture for every document;
   nothing is drawn until the office has uploaded one (Documents > Signature). */
function signPicture(doc, x, bottom, w, h, o = {}) {
  const p = brand.own(o.dark ? 'signaturelight' : 'signature');
  if (!p) return false;
  try { doc.image(p, x, bottom - h, { fit: [w, h], align: o.align || 'center', valign: 'bottom' }); return true; } catch (e) { return false; }
}

function signature(doc, x, y, w, color = '#4B5563', h = 34) {
  signPicture(doc, x + 6, y - 1, w - 12, h);
  doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.8).stroke(color);
  const { signatory, signatoryRole } = config.org;
  if (signatory) {
    line(doc, signatory, x, y + 5, w, { font: 'SB', size: 9, align: 'center', color });
    line(doc, signatoryRole || 'Authorised Signatory', x, y + 17, w, { size: 7.5, align: 'center', color });
    return;
  }
  line(doc, 'AUTHORISED SIGNATORY', x, y + 6, w, { font: 'SB', size: 7.5, align: 'center', cs: 0.6, color });
}

/* A design sample must never pass for a real document. */
function sampleMark(doc) {
  const W = doc.page.width, H = doc.page.height;
  doc.save().rotate(-28, { origin: [W / 2, H / 2] }).fillOpacity(0.09)
    .font('SB').fontSize(W / 5).fillColor('#C92135')
    .text('SAMPLE', 0, H / 2 - W / 9, { width: W, align: 'center', lineBreak: false }).restore();
  doc.fillOpacity(1);
  doc.info.Keywords = 'SAMPLE design preview';
}

/* ---- shapes -------------------------------------------------------------- */

function leaf(doc, x, y, len, angle, color, opacity = 1) {
  doc.save().translate(x, y).rotate(angle).fillOpacity(opacity)
    .path(`M 0 0 C ${len * 0.25} ${-len * 0.32} ${len * 0.75} ${-len * 0.3} ${len} 0 C ${len * 0.75} ${len * 0.3} ${len * 0.25} ${len * 0.32} 0 0 Z`).fill(color)
    .strokeOpacity(0.45).moveTo(len * 0.08, 0).lineTo(len * 0.86, 0).lineWidth(0.8).stroke('#FFFFFF').restore();
}

function flower(doc, x, y, r, petal, centre, opacity = 1) {
  doc.save().fillOpacity(opacity);
  for (let i = 0; i < 6; i++) {
    doc.save().translate(x, y).rotate(i * 60)
      .path(`M 0 0 C ${r * 0.5} ${-r * 0.6} ${r} ${-r * 0.45} ${r} 0 C ${r} ${r * 0.45} ${r * 0.5} ${r * 0.6} 0 0 Z`).fill(petal).restore();
  }
  doc.circle(x, y, r * 0.24).fill(centre).restore();
}

function mandala(doc, x, y, r, color, opacity = 1) {
  doc.save().strokeOpacity(opacity).fillOpacity(opacity).lineWidth(0.9);
  [[1, 24], [0.72, 16], [0.44, 12]].forEach(([k, n]) => {
    const R = r * k, inner = R * 0.66;
    for (let i = 0; i < n; i++) {
      doc.save().translate(x, y).rotate(i * 360 / n);
      const h = R * Math.sin(Math.PI / n) * 1.05;
      doc.path(`M ${inner} 0 C ${inner + (R - inner) * 0.3} ${-h} ${inner + (R - inner) * 0.7} ${-h} ${R} 0 C ${inner + (R - inner) * 0.7} ${h} ${inner + (R - inner) * 0.3} ${h} ${inner} 0 Z`).stroke(color);
      doc.circle(R * 1.05, 0, r * 0.012 + 0.5).fill(color).restore();
    }
    doc.circle(x, y, inner).stroke(color);
  });
  doc.circle(x, y, r * 0.1).fill(color).restore();
}

/** An award rosette: scalloped edge, rings, a star, optional ribbon tails. */
function rosette(doc, x, y, r, c1, c2, tails = true) {
  if (tails) {
    [-1, 1].forEach(s => doc.path(`M ${x + s * r * 0.15} ${y + r * 0.6} L ${x + s * r * 0.85} ${y + r * 2} L ${x + s * r * 0.45} ${y + r * 1.75} L ${x + s * r * 0.15} ${y + r * 2.05} Z`).fill(c1));
  }
  const pts = [];
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24, k = i % 2 ? r * 0.9 : r;
    pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k]);
  }
  doc.polygon(...pts).fill(c2);
  doc.circle(x, y, r * 0.76).fill(c1);
  doc.circle(x, y, r * 0.66).lineWidth(0.9).stroke(c2);
  star(doc, x, y, r * 0.42, c2);
}

function star(doc, x, y, r, color) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r * 0.42 : r;
    pts.push([x + Math.cos(a) * k, y + Math.sin(a) * k]);
  }
  doc.polygon(...pts).fill(color);
}

function gradient(doc, x1, y1, x2, y2, ...stops) {
  const g = doc.linearGradient(x1, y1, x2, y2);
  stops.forEach((c, i) => g.stop(i / (stops.length - 1), c));
  return g;
}

module.exports = {
  open, money, amountInWords, fmtDate, line, para, logo, lockup, logoDisc, codes, signature, signPicture, sampleMark,
  leaf, flower, mandala, rosette, star, gradient, verify, org: config.org
};

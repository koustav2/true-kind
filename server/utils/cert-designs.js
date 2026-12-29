/* ==========================================================================
   Certificate designs.

     CERT_TEMPLATES     twelve A4 landscape designs, for members. Six layouts
                        taken over from the L R Technology certificates
                        (modern, formal, colourful, black, minimal, geometric)
                        and six more in the same style with other colours.
     VISITOR_TEMPLATES  eight A4 PORTRAIT designs, for visitors, with artwork of
                        their own, so the two kinds can be told apart at arm's
                        length.

   Artwork is written in MILLIMETRES (`art` scales the page), text sizes in
   points. Every design prints the serial number, the issue date, the QR code
   and the signature: `need` in the smoke test counts them.

   KEYS ARE STORED in the database (CertificateStyle, VisitorCertificate). Add
   new ones freely; never rename or remove one that has shipped.

   The pictures in the admin pickers are /assets/img/designs/<set>-<key>.jpg.
   They are photographs of these drawings, so redo them if a design changes.
   ========================================================================== */
'use strict';

const fs = require('fs');
const K = require('./pdf-kit');
const brand = require('./brand');
const verify = require('./verify');
const { qrBuffer } = require('./codes');
const { org, mandala, leaf } = K;

const U = 72 / 25.4;                       // points in a millimetre
const mm = n => n * U;
const reg = () => `Reg. No ${org.regNo}  ·  NGO Darpan ${org.darpan}`;
const TAG = 'TOGETHER, WE CAN';

/* ---- tools ---------------------------------------------------------------- */

function art(doc, fn) { doc.save().scale(U); fn(doc); doc.restore(); doc.opacity(1); }
function lin(doc, x1, y1, x2, y2, ...stops) {
  const g = doc.linearGradient(x1, y1, x2, y2);
  stops.forEach((s, i) => { const [c, o = 1] = [].concat(s); g.stop(stops.length === 1 ? 0 : i / (stops.length - 1), c, o); });
  return g;
}
const poly = (doc, fill, ...p) => doc.polygon(...p).fill(fill);

function picture(doc, shape, x, y, w, h, o = {}) {      // millimetres
  const p = ['signature', 'signaturelight'].includes(shape) ? brand.own(shape) : brand.file(shape);
  if (!p || !fs.existsSync(p)) return;
  doc.save();
  if (o.opacity) doc.opacity(o.opacity);
  try { doc.image(p, mm(x), mm(y), { fit: [mm(w), mm(h)], align: o.align || 'center', valign: o.valign || 'center' }); } catch (e) { /* never block a print */ }
  doc.restore();
}

/* One line of text. `size` in points, `cs` letter spacing in em, x y w in mm, y
   is the top of the line box. It shrinks to fit, and is cut only if it is still
   too long at the smallest size. `color` may be a function that makes a gradient. */
function put(doc, str, x, y, w, o) {
  let s = String(str == null ? '' : str), size = o.size;
  const cs = o.cs || 0, min = o.min || size * 0.45, W = mm(w);
  const wide = () => doc.fontSize(size).widthOfString(s) + cs * size * Math.max(0, s.length - 1);
  doc.font(o.f || 'J');
  while (size > min && wide() > W) size -= 0.25;
  if (wide() > W) { while (s.length > 1 && wide() > W) s = s.slice(0, -2).trimEnd() + '…'; }
  const t = wide(), lh = (o.lh || 1.3) * size;
  const px = mm(x) + (o.align === 'center' ? (W - t) / 2 : o.align === 'right' ? W - t : 0);
  const py = mm(y) + ((o.lh || 1.3) * o.size - lh) / 2 + (lh - doc.currentLineHeight()) / 2;
  doc.fillColor(typeof o.color === 'function' ? o.color(px, t, py, size) : o.color);
  doc.text(s, px, py, { lineBreak: false, characterSpacing: cs * size });
  return { x: px / U, w: t / U, size };
}

/* A paragraph with bold and highlighted words. `segs` is [text, 'b' | 'h'] pairs. */
function wrap(doc, segs, W, size, o) {
  const words = []; let cur = [];
  const font = k => k ? (o.bold || 'C') : (o.f || 'CR');
  segs.forEach(([t, k]) => String(t).split(/(\s+)/).forEach(p => {
    if (!p) return;
    if (/^\s+$/.test(p)) { if (cur.length) words.push(cur); cur = []; return; }
    cur.push({ t: p, k, w: doc.font(font(k)).fontSize(size).widthOfString(p) });
  }));
  if (cur.length) words.push(cur);
  const space = doc.font(font()).fontSize(size).widthOfString(' '), lines = [[]]; let used = 0;
  words.forEach(word => {
    const w = word.reduce((n, p) => n + p.w, 0);
    if (used && used + space + w > W) { lines.push([]); used = 0; }
    lines[lines.length - 1].push({ word, w }); used += (used ? space : 0) + w;
  });
  return { lines, space, font };
}
function rich(doc, segs, x, y, w, size, o) {
  const { lines, space, font } = wrap(doc, segs, mm(w), size, o), step = size * o.lh;
  lines.forEach((l, i) => {
    const total = l.reduce((n, a) => n + a.w, 0) + space * (l.length - 1);
    let px = mm(x) + (o.align === 'center' ? (mm(w) - total) / 2 : 0);
    l.forEach(({ word, w: ww }) => {
      word.forEach(p => {
        doc.font(font(p.k)).fontSize(size).fillColor(p.k === 'h' ? o.hl : p.k ? o.strong : o.color);
        doc.text(p.t, px, mm(y) + i * step + (step - doc.currentLineHeight()) / 2, { lineBreak: false });
        px += p.w;
      });
      px += space;
    });
  });
}

/* Lay a column out between two heights. Entries are numbers (a gap in mm),
   {h, d} (a height and what draws it) or {rich} (the citation, which takes the
   largest size that fits). Room left over goes into the gaps. */
function flow(doc, list, top, bottom) {
  const room = bottom - top, r = list.find(i => i.rich);
  const gaps = list.reduce((n, i) => n + (typeof i === 'number' ? i : 0), 0), fixed = list.reduce((n, i) => n + (i.h || 0), 0);
  let size = 0, rh = 0;
  if (r) {
    size = r.size * 1.22;
    const high = () => wrap(doc, r.rich, mm(r.w), size, r).lines.length * size * r.lh / U;
    while ((rh = high()) > room - fixed - gaps && size > 6.5) size -= 0.2;
  }
  const spare = room - fixed - gaps - rh, k = Math.max(0.35, Math.min(1.9, 1 + spare / gaps));
  let y = top + Math.max(0, room - fixed - rh - gaps * k) * 0.45;
  list.forEach(i => {
    if (typeof i === 'number') { y += i * k; return; }
    if (i.rich) { rich(doc, i.rich, i.x, y, i.w, size, i); y += rh; return; }
    i.d(y); y += i.h;
  });
}
const text = (doc, str, x, w, o) => ({ h: (o.lh || 1.3) * o.size / U, d: y => put(doc, str, x, y, w, o) });

/* "Certificate of Appreciation" -> CERTIFICATE / OF APPRECIATION;
   "Internship Certificate" -> CERTIFICATE / OF INTERNSHIP;
   "Volunteer Service Certificate" -> CERTIFICATE / VOLUNTEER SERVICE. */
function split(title) {
  const t = String(title || 'Certificate').trim();
  const m = t.match(/^certificate\s+(.+)$/i) || t.match(/^(.+?)\s+certificate$/i);
  const s = m ? m[1] : /^certificate$/i.test(t) ? 'of recognition' : t;
  return (m && /^\S+$/.test(s) && !/\d/.test(s) ? 'of ' + s : s).toUpperCase();
}
function onSeal(title) {
  const s = split(title).replace(/^(OF|FOR)\s+/, '');
  return s.length <= 22 ? s : 'CERTIFIED';
}

/* The citation, with the details somebody typed when issuing. */
function citation(o) {
  const d = o.details || {}, out = [];
  if (o.body) out.push([o.body.trim().replace(/([^.!?])$/, '$1.')]);
  const from = d.startOn && longDate(d.startOn), to = d.endOn && longDate(d.endOn), len = d.duration;
  if (d.designation || d.department || from || len) {
    out.push([' ' + (d.designation || d.department ? 'Served' : 'The period was')]);
    if (d.designation) out.push([' as '], [d.designation, 'h']);
    if (d.department) out.push([' in the '], [d.department, 'b'], [' department']);
    if (from && to) { out.push([(d.designation || d.department ? ', ' : ' ') + 'from '], [from, 'b'], [' to '], [to, 'b']); if (len) out.push([` (${len})`]); }
    else if (from) out.push([(d.designation || d.department ? ', ' : ' ') + 'from '], [from, 'b']);
    else if (len) out.push([(d.designation || d.department ? ' for ' : ' ')], [len, 'b']);
    out.push(['.']);
  }
  if (!o.plain && (o.body || '').length < 240) out.push([' We wish them every success in their future endeavours.']);
  return out;
}
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function longDate(v) {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${+m[3]} ${MONTH[m[2] - 1]} ${m[1]}` : '';
}

/* Words around the seal, spread evenly over the ring. */
function ring(doc, str, cx, cy, r, size, font, color) {
  doc.font(font).fontSize(size).fillColor(color);
  const ws = [...str].map(c => doc.widthOfString(c)), extra = (2 * Math.PI * r - ws.reduce((a, b) => a + b, 0)) / ws.length;
  let at = 0;
  [...str].forEach((c, i) => {
    const a = Math.PI + (at + ws[i] / 2) / r;
    doc.save().translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r).rotate(a * 180 / Math.PI + 90)
      .text(c, -ws[i] / 2, -size * 0.98, { lineBreak: false }).restore();
    at += ws[i] + extra;
  });
}
/* The award seal: a toothed edge, a ring of words and the logo. (cx, cy) is the
   middle of the disc in mm, `d` the width of the disc in mm. */
function seal(doc, cx, cy, d, o) {
  const teeth = o.teeth || 48, pts = [];
  for (let i = 0; i < teeth; i++) { const a = i / teeth * Math.PI * 2, r = i % 2 ? 44.5 : 49; pts.push([r * Math.cos(a), r * Math.sin(a)]); }
  doc.save().translate(mm(cx), mm(cy)).scale(mm(d) / 98);
  if (o.tail) {
    [-1, 1].forEach(s => {
      doc.polygon([s * 21, 34], [s * 33, 79], [s * 19, 71], [s * 10, 83], [0, 40]).fill(o.tail);
      if (o.tailLine) doc.moveTo(s * 21, 40).lineTo(s * 28, 71).lineWidth(1).stroke(o.tailLine);
    });
  }
  doc.polygon(...pts).fill(lin(doc, -49, -49, 49, 49, ...o.edge));
  doc.circle(0, 0, 40).fill(o.face);
  doc.circle(0, 0, 37.5).lineWidth(0.9).stroke(o.line);
  doc.circle(0, 0, 24).lineWidth(0.6).stroke(o.line);
  ring(doc, `${org.name.toUpperCase()} • ${o.words} • `, 0, 0, 27.6, 6.6, o.f || 'JX', o.ink);
  doc.circle(0, 0, 21).fill('#FFFFFF');
  try { doc.image(brand.file('icon'), -15, -15, { fit: [30, 30], align: 'center', valign: 'center' }); } catch (e) { /* never block a print */ }
  doc.restore();
}

function qr(doc, o, x, y, size, s = {}) {
  const pad = s.pad == null ? 1.6 : s.pad;
  if (pad) {
    doc.roundedRect(mm(x), mm(y), mm(size), mm(size), mm(s.r || 0)).fill('#FFFFFF');
    if (s.border) doc.roundedRect(mm(x), mm(y), mm(size), mm(size), mm(s.r || 0)).lineWidth(0.9).stroke(s.border);
  }
  doc.image(o.qr, mm(x + pad), mm(y + pad), { width: mm(size - pad * 2) });
}

/* Signature block standing on `bottom`: picture, line, name, role. */
function sign(doc, x, w, bottom, s) {
  const name = org.signatory, role = org.signatoryRole || 'Authorised Signatory', align = s.align || 'center';
  const under = name ? [role, org.name] : [org.name];
  let y = bottom - under.length * 3.7;
  under.forEach((t, i) => put(doc, t, x, y + i * 3.7, w, { size: 8, color: s.soft, align }));
  y -= 5;
  put(doc, name || role, x, y, w, { f: s.f || 'JB', size: 10.5, color: s.ink, align });
  y -= 1.4;
  doc.moveTo(mm(x), mm(y)).lineTo(mm(x + w), mm(y)).lineWidth(0.9).stroke(s.line || s.ink);
  picture(doc, s.dark ? 'signaturelight' : 'signature', x + 2, y - 15, w - 4, 16.5, { align, valign: 'bottom' });
}
/* Small capitals over a value, the way the certificate number is shown. */
function fact(doc, k, v, x, y, w, s) {
  put(doc, k.toUpperCase(), x, y, w, { f: 'J', size: s.k || 6.6, cs: 0.15, color: s.soft, align: s.align });
  put(doc, v, x, y + 3.5, w, { f: 'JB', size: s.v || 9.5, color: s.ink, align: s.align });
}
const scan = () => `Scan the QR code, or check at ${verify.siteName()}/verify`;

/* ---- member layouts (297 x 210 mm) ---------------------------------------- */

/* Modern: a coloured band down the left with logo, seal and QR. */
function modern(doc, o, c) {
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFFFF');
    d.save().rect(0, 0, 66, 210).clip();
    d.rect(0, 0, 66, 210).fill(lin(d, 0, 0, 0, 210, c.deep, c.main));
    d.strokeOpacity(0.05).lineWidth(2.2);
    for (let i = -30; i < 60; i++) d.moveTo(i * 7.3 - 150, 210).lineTo(i * 7.3, 0).stroke('#FFFFFF');
    d.restore();
    d.rect(66, 0, 2.6, 210).fill(c.second);
    for (let x = 0; x < 10; x++) for (let y = 0; y < 7; y++) d.circle(249 + x * 5, 2 + y * 5, 0.45).fillOpacity(0.25).fill(c.main);
    d.fillOpacity(0.08); poly(d, c.main, [68.6, 0], [108, 0], [68.6, 22]);
    d.fillOpacity(1); poly(d, c.main, [297, 180], [297, 210], [255, 210]); poly(d, c.second, [297, 193], [297, 210], [273, 210]);
  });
  picture(doc, 'icon', 196, 50, 112, 112, { opacity: 0.05 });
  doc.roundedRect(mm(18), mm(16), mm(30), mm(30), mm(7)).fill('#FFFFFF');
  picture(doc, 'icon', 21.5, 19.5, 23, 23);
  seal(doc, 33, 96, 36, { edge: c.edge, face: '#FFFFFF', line: c.main, ink: c.deep, tail: c.second, words: onSeal(o.title) });
  qr(doc, o, 17, 157, 32, { r: 3 });
  put(doc, 'SCAN TO VERIFY', 4, 191, 58, { size: 7, cs: 0.08, color: '#FFFFFF', align: 'center' });
  put(doc, verify.siteName() + '/verify', 4, 194.6, 58, { size: 7, color: '#FFFFFF', align: 'center' });

  const x = 82, w = 193;
  put(doc, org.name.toUpperCase(), x, 14.5, 120, { f: 'JX', size: 14, cs: 0.04, color: c.deep });
  put(doc, TAG, x, 20.8, 120, { f: 'JX', size: 7.5, cs: 0.3, color: c.second });
  put(doc, reg(), x, 24.8, 120, { size: 7, color: '#5F6B84' });
  fact(doc, 'Certificate No.', o.serial, x + 113, 15.5, 80, { ink: c.deep, soft: '#5F6B84', align: 'right', v: 10.5 });
  doc.moveTo(mm(x), mm(31)).lineTo(mm(x + w), mm(31)).lineWidth(0.8).stroke('#E3E8F2');

  flow(doc, [
    text(doc, 'CERTIFICATE', x, w, { f: 'JX', size: 44, lh: 1.05, cs: 0.05, color: c.deep }), 2.5,
    { h: 5.4, d: y => { doc.roundedRect(mm(x), mm(y + 2.1), mm(12), mm(1.2), mm(0.6)).fill(lin(doc, mm(x), 0, mm(x + 12), 0, c.main, c.second)); put(doc, split(o.title), x + 15, y, w - 40, { f: 'JX', size: 12, cs: 0.3, color: c.main }); } }, 8,
    text(doc, 'This is proudly presented to', x, w, { size: 12, color: '#5F6B84' }), 1.5,
    text(doc, o.holder, x, w, { f: 'JX', size: 32, lh: 1.2, color: c.deep }), 1.8,
    { h: 1.3, d: y => doc.roundedRect(mm(x), mm(y), mm(34), mm(1.3), mm(0.65)).fill(lin(doc, mm(x), 0, mm(x + 34), 0, c.second, c.main)) },
    ...(o.subline ? [2, text(doc, o.subline, x, w, { size: 9.5, color: '#5F6B84' })] : []), 4.5,
    { rich: citation(o), x, w: 186, size: 11, lh: 1.72, color: '#2C3852', strong: c.deep, hl: c.main }
  ], 38, 158);

  const len = (o.details || {}).duration;
  [[x, 'Date of issue', o.issuedOn], [x + 60, len ? 'Duration' : 'Foundation', len || 'Regd. Charitable Trust']].forEach(([fx, k, v]) => {
    doc.moveTo(mm(fx), mm(183)).lineTo(mm(fx + 52), mm(183)).lineWidth(0.9).stroke('#D5DCEA');
    fact(doc, k, v, fx, 185, 52, { ink: c.deep, soft: '#5F6B84', v: 10 });
  });
  sign(doc, x + 120, 60, 195, { ink: c.deep, soft: '#5F6B84' });
}

/* Formal: double frame, ornamented corners, Cinzel capitals. */
function formal(doc, o, c) {
  const corner = (d, x, y, sx, sy) => {
    d.save().translate(x, y).scale(sx, sy);
    d.path('M0 0h26v1.2H1.2V26H0z').fill(c.gold);
    d.path('M4 4h16M4 4v16').lineWidth(0.5).stroke(c.gold);
    d.path('M6 6c6 0 9 3 9 9M6 6c0 6 3 9 9 9').lineWidth(0.55).stroke(c.gold);
    d.circle(6, 6, 1.4).fill(c.gold);
    d.polygon([11, 2.8], [12.2, 4], [11, 5.2], [9.8, 4]).fill(c.gold).polygon([2.8, 11], [4, 12.2], [5.2, 11], [4, 9.8]).fill(c.gold).restore();
  };
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFDF6');
    d.rect(0, 0, 297, 210).fill(d.radialGradient(148, 105, 90, 148, 105, 190).stop(0, '#FFFDF6').stop(1, c.paper));
    d.save().rect(12, 12, 273, 186).clip().strokeOpacity(0.1).lineWidth(0.3);
    for (let y = 0; y < 20; y++) { let p = `M 0 ${10 + y * 10}`; for (let i = 0; i < 20; i++) p += ' c 2.5 -3 5 -3 7.5 0 s 5 3 7.5 0'; d.path(p).stroke(c.gold); }
    d.restore();
    d.rect(6, 6, 285, 198).lineWidth(3.2).stroke(c.deep);
    d.rect(9.2, 9.2, 278.6, 191.6).lineWidth(0.6).stroke(c.gold);
    d.rect(12, 12, 273, 186).lineWidth(0.25).stroke(c.gold);
    corner(d, 13, 13, 1, 1); corner(d, 284, 13, -1, 1); corner(d, 13, 197, 1, -1); corner(d, 284, 197, -1, -1);
  });
  picture(doc, 'icon', 101, 60, 95, 95, { opacity: 0.05 });
  const x = 30, w = 237, soft = '#5F5B4C';
  picture(doc, 'icon', 89, 19, 17, 17);
  put(doc, org.name.toUpperCase(), 109, 19, 110, { f: 'C', size: 14, cs: 0.08, color: c.deep });
  put(doc, TAG, 109, 25.4, 110, { f: 'JB', size: 7, cs: 0.32, color: c.goldInk });
  put(doc, reg(), 109, 29.4, 110, { size: 7, color: soft });
  flow(doc, [
    text(doc, 'CERTIFICATE', x, w, { f: 'C', size: 40, lh: 1.08, cs: 0.16, color: c.deep, align: 'center' }), 1.5,
    { h: 6.2, d: y => {
      const r = put(doc, split(o.title), x + 45, y, w - 90, { f: 'C', size: 12.5, cs: 0.26, color: c.goldInk, align: 'center' });
      [[r.x - 27, r.x - 4, 0], [r.x + r.w + 4, r.x + r.w + 27, 1]].forEach(([a, b, f]) => doc.rect(mm(a), mm(y + 2.8), mm(b - a), 0.9).fill(lin(doc, mm(a), 0, mm(b), 0, [c.gold, f], [c.gold, 1 - f])));
    } }, 5.5,
    text(doc, 'This is proudly presented to', x, w, { f: 'PI', size: 13, color: '#55627F', align: 'center' }), 1,
    text(doc, o.holder, x + 10, w - 20, { f: 'P', size: 31, lh: 1.3, color: c.deep, align: 'center' }), 0.6,
    { h: 0.4, d: y => doc.rect(mm(73), mm(y), mm(151), 1).fill(lin(doc, mm(73), 0, mm(224), 0, [c.gold, 0], c.gold, c.gold, [c.gold, 0])) },
    ...(o.subline ? [1.4, text(doc, o.subline, x, w, { size: 9.5, color: soft, align: 'center' })] : []), 3.5,
    { rich: citation(o), x: x + 6, w: w - 12, size: 11.6, lh: 1.68, align: 'center', color: '#2A3550', strong: c.deep, hl: c.goldInk }
  ], 38, 148);
  qr(doc, o, 34, 160, 26, { border: c.gold });
  fact(doc, 'Certificate No.', o.serial, 64, 160.5, 50, { ink: c.deep, soft, v: 9 });
  fact(doc, 'Date of issue', o.issuedOn, 64, 169.5, 50, { ink: c.deep, soft, v: 9 });
  put(doc, 'Scan the QR, or check at', 64, 178.6, 50, { size: 6.8, color: soft });
  put(doc, verify.siteName() + '/verify', 64, 181.8, 50, { f: 'JB', size: 6.8, color: c.deep });
  seal(doc, 148.5, 167, 34, { teeth: 60, edge: [c.shine, c.gold, c.goldInk], face: c.deep, line: c.shine, ink: c.shine, f: 'C', tail: c.deep, tailLine: c.gold, words: onSeal(o.title) });
  sign(doc, 196, 62, 186, { ink: c.deep, soft, f: 'C' });
}

/* Colourful: cut corners, a ribbon under the title and a pill for the role. */
function colourful(doc, o, c) {
  const navy = '#0A1A3B', gold = '#B8892D';
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFFFF');
    d.save().rect(9, 9, 279, 192).clip().strokeOpacity(0.08).lineWidth(0.35);
    for (let y = 0; y < 14; y++) { let p = `M 0 ${7 + y * 14}`; for (let i = 0; i < 15; i++) p += ' c 3.5 -4 7 -4 10.5 0 s 7 4 10.5 0'; d.path(p).stroke(c.ac); }
    d.restore();
    const g = () => lin(d, 0, 0, 90, 60, c.ac, c.ac2);
    poly(d, navy, [0, 0], [70, 0], [0, 52]); poly(d, g(), [70, 0], [86, 0], [0, 64], [0, 52]); poly(d, gold, [92, 0], [97, 0], [0, 72], [0, 68]);
    const h = lin(d, 254, 210, 297, 177, c.ac, c.ac2);
    poly(d, navy, [297, 210], [263, 210], [297, 184]); poly(d, h, [263, 210], [254, 210], [297, 177], [297, 184]); poly(d, gold, [250, 210], [247, 210], [297, 172], [297, 174.5]);
    d.roundedRect(9.45, 9.45, 278.1, 191.1, 2).lineWidth(0.9).stroke(navy);
    d.roundedRect(11.8, 11.8, 273.4, 186.4, 1.2).lineWidth(0.35).stroke(gold);
  });
  picture(doc, 'icon', 91, 52, 115, 115, { opacity: 0.05 });
  const x = 24, w = 249, soft = '#55627F';
  picture(doc, 'logo', 77, 15.5, 26, 23);
  doc.moveTo(mm(107), mm(17)).lineTo(mm(107), mm(37)).lineWidth(1.1).stroke('#D6DCEB');
  put(doc, org.name.toUpperCase(), 112, 16.5, 120, { f: 'P', size: 16, cs: 0.05, color: navy });
  put(doc, TAG, 112, 23.8, 120, { f: 'JB', size: 8, cs: 0.3, color: c.acInk });
  put(doc, reg(), 112, 28.2, 120, { size: 7.5, color: soft });
  put(doc, `${verify.siteName()}  ·  ${org.email}  ·  ${org.phone}`, 112, 32, 120, { size: 7.5, color: soft });
  flow(doc, [
    text(doc, 'CERTIFICATE', x, w, { f: 'P', size: 38, lh: 1.1, cs: 0.2, color: navy, align: 'center' }), 1.6,
    { h: 8.4, d: y => {
      doc.font('JX').fontSize(10.5); const s = split(o.title);
      const tw = Math.min(150, (doc.widthOfString(s) + 0.3 * 10.5 * s.length) / U), rw = tw + 24, rx = 148.5 - rw / 2;
      [[rx - 4, [[0, 0], [5, 0], [5, 8.4], [0, 8.4], [2, 4.2]]], [rx + rw - 1, [[0, 0], [5, 0], [3, 4.2], [5, 8.4], [0, 8.4]]]].forEach(([ox, p], i) =>
        doc.polygon(...p.map(([a, b]) => [mm(ox + a), mm(y + b)])).fill(i ? c.acInk : c.acInk));
      doc.rect(mm(rx), mm(y), mm(rw), mm(8.4)).fill(lin(doc, mm(rx), 0, mm(rx + rw), 0, c.acInk, c.ac));
      put(doc, s, rx + 8, y + 1.7, rw - 16, { f: 'JX', size: 10.5, cs: 0.3, color: '#FFFFFF', align: 'center' });
    } }, 4.5,
    text(doc, 'This is proudly presented to', x, w, { size: 11.5, color: soft, align: 'center' }), 0.8,
    text(doc, o.holder, x + 14, w - 28, { f: 'P', size: 32, lh: 1.28, color: navy, align: 'center' }), 0.6,
    { h: 0.4, d: y => doc.rect(mm(73), mm(y), mm(151), 1).fill(gold) }, 3,
    { rich: citation(o), x: x + 11, w: w - 22, size: 11.2, lh: 1.66, align: 'center', color: '#2B3A5C', strong: navy, hl: c.acInk },
    ...(o.subline ? [2.6, { h: 7.6, d: y => {
      doc.font('JX').fontSize(9); const t = o.subline.toUpperCase(), pw = Math.min(150, doc.widthOfString(t) / U + 20), px = 148.5 - pw / 2;
      doc.roundedRect(mm(px), mm(y), mm(pw), mm(7.6), mm(3.8)).fillAndStroke(c.tint, c.ac);
      doc.circle(mm(px + 3.9), mm(y + 3.8), mm(2.8)).fill(c.acInk); K.star(doc, mm(px + 3.9), mm(y + 3.8), mm(1.7), '#FFFFFF');
      put(doc, t, px + 8.5, y + 1.7, pw - 12, { f: 'JX', size: 9, cs: 0.03, color: c.acInk, align: 'center' });
    } }] : [])
  ], 40, 152);
  sign(doc, 32, 66, 193, { ink: navy, soft });
  seal(doc, 148.5, 174, 34, { edge: [c.ac, c.ac2], face: navy, line: '#E8C77A', ink: '#FFFFFF', words: onSeal(o.title) });
  fact(doc, 'Certificate No.', o.serial, 180, 165.5, 48, { ink: navy, soft, align: 'right' });
  fact(doc, 'Date of issue', o.issuedOn, 180, 174.6, 48, { ink: navy, soft, align: 'right' });
  put(doc, 'Scan the QR, or check at', 180, 183.6, 48, { size: 6.8, color: soft, align: 'right' });
  put(doc, verify.siteName() + '/verify', 180, 186.8, 48, { f: 'JB', size: 6.8, color: navy, align: 'right' });
  qr(doc, o, 231, 164.5, 27, { r: 2, border: '#D6DCEB' });
}

/* Black and gold. */
const GOLD = ['#FFF3B0', '#D4AF37', '#A8771F', '#F3D77A'];
function black(doc, o) {
  const g = '#D4AF37', pale = '#F1D78A';
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#09090C');
    d.rect(0, 0, 297, 210).fill(d.radialGradient(148, 84, 0, 148, 84, 190).stop(0, '#23232B').stop(0.7, '#111116').stop(1, '#09090C'));
    const gd = (a, b) => lin(d, a, b, a + 62, b + 44, ...GOLD);
    d.rect(8, 8, 281, 194).lineWidth(1).stroke(lin(d, 8, 8, 289, 202, ...GOLD));
    d.rect(10.5, 10.5, 276, 189).lineWidth(0.3).stroke('#8F7730');
    poly(d, gd(0, 0), [0, 0], [62, 0], [0, 44]); poly(d, '#111116', [0, 0], [50, 0], [0, 35]); d.fillOpacity(0.35); poly(d, gd(0, 0), [0, 0], [40, 0], [0, 28]); d.fillOpacity(1);
    poly(d, gd(235, 166), [297, 210], [235, 210], [297, 166]); poly(d, '#111116', [297, 210], [247, 210], [297, 175]); d.fillOpacity(0.35); poly(d, gd(235, 166), [297, 210], [257, 210], [297, 182]); d.fillOpacity(1);
  });
  mandala(doc, mm(148.5), mm(108), mm(62), g, 0.07);
  const x = 30, w = 237, soft = '#B9B9C6';
  doc.circle(mm(98), mm(27), mm(8.4)).fill(g).circle(mm(98), mm(27), mm(7.7)).fill('#FFFFFF'); picture(doc, 'icon', 92.4, 21.4, 11.2, 11.2);
  put(doc, org.name.toUpperCase(), 110, 19.6, 110, { f: 'C', size: 13.5, cs: 0.12, color: pale });
  put(doc, TAG, 110, 25.8, 110, { size: 7, cs: 0.38, color: '#D3D3DE' });
  put(doc, reg(), 110, 29.6, 110, { size: 7, color: soft });
  flow(doc, [
    text(doc, 'CERTIFICATE', x, w, { f: 'C', size: 42, lh: 1.08, cs: 0.17, align: 'center', color: (px, t, py, s) => lin(doc, 0, py + s * 0.2, 0, py + s * 1.15, ...GOLD) }), 2,
    { h: 5.4, d: y => {
      const r = put(doc, split(o.title), x + 45, y, w - 90, { f: 'JB', size: 11, cs: 0.36, color: '#FFFFFF', align: 'center' });
      [[r.x - 25, r.x - 5, 0], [r.x + r.w + 5, r.x + r.w + 25, 1]].forEach(([a, b, f]) => doc.rect(mm(a), mm(y + 2.4), mm(b - a), 0.9).fill(f ? lin(doc, mm(a), 0, mm(b), 0, g, '#16161B') : lin(doc, mm(a), 0, mm(b), 0, '#1B1B21', g)));
    } }, 5,
    text(doc, 'This is proudly presented to', x, w, { f: 'PI', size: 12.5, color: soft, align: 'center' }), 0.8,
    text(doc, o.holder, x + 12, w - 24, { f: 'P', size: 32, lh: 1.3, color: '#FFFFFF', align: 'center' }), 0.8,
    { h: 0.4, d: y => doc.rect(mm(73), mm(y), mm(151), 1).fill(g) },
    ...(o.subline ? [1.6, text(doc, o.subline, x, w, { size: 9.5, color: soft, align: 'center' })] : []), 3.6,
    { rich: citation(o), x: x + 7, w: w - 14, size: 11.2, lh: 1.68, align: 'center', color: '#DCDCE4', strong: pale, hl: pale }
  ], 38, 150);
  qr(doc, o, 30, 160, 26, { r: 1.5, border: g });
  fact(doc, 'Certificate No.', o.serial, 60, 160.4, 52, { ink: '#FFFFFF', soft, v: 9 });
  fact(doc, 'Date of issue', o.issuedOn, 60, 169.4, 52, { ink: '#FFFFFF', soft, v: 9 });
  put(doc, 'Scan the QR, or check at', 60, 178.6, 52, { size: 6.8, color: soft });
  put(doc, verify.siteName() + '/verify', 60, 181.8, 52, { f: 'JB', size: 6.8, color: pale });
  seal(doc, 148.5, 167, 34, { teeth: 60, edge: GOLD, face: '#141418', line: g, ink: pale, f: 'C', tail: '#8A6116', words: onSeal(o.title) });
  sign(doc, 192, 62, 186, { ink: pale, soft, line: g, f: 'C', dark: true });
}

/* Minimal: white, a hairline frame and two coloured corners. */
function minimal(doc, o, c) {
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFFFF');
    d.rect(10, 10, 277, 190).lineWidth(0.35).stroke('#E1E4E9');
    d.rect(10, 10, 14, 1.2).fill(c.one).rect(10, 10, 1.2, 14).fill(c.one).rect(273, 198.8, 14, 1.2).fill(c.two).rect(285.8, 186, 1.2, 14).fill(c.two);
  });
  const x = 34, w = 229, soft = '#5B6472', ink = '#111827';
  picture(doc, 'logo', x, 19, 34, 26, { align: 'left', valign: 'top' });
  fact(doc, 'Certificate No.', o.serial, 183, 20, 80, { ink, soft, align: 'right' });
  flow(doc, [
    text(doc, org.name.toUpperCase(), x, w, { f: 'JB', size: 9, cs: 0.42, color: c.oneInk, align: 'center' }), 0.6,
    text(doc, reg(), x, w, { size: 7.4, color: soft, align: 'center' }), 2.2,
    text(doc, o.title, x, w, { f: 'P', size: 37, lh: 1.2, min: 16, color: ink, align: 'center' }), 6,
    text(doc, 'This is proudly presented to', x, w, { size: 11, color: soft, align: 'center' }), 1.4,
    text(doc, o.holder, x, w, { f: 'P', size: 31, lh: 1.25, color: '#0F172A', align: 'center' }), 2.2,
    { h: 0.7, d: y => doc.rect(mm(139.5), mm(y), mm(18), mm(0.7)).fill(c.one) },
    ...(o.subline ? [2, text(doc, o.subline, x, w, { size: 9.5, color: soft, align: 'center' })] : []), 4,
    { rich: citation(o), x: x + 8, w: w - 16, size: 11.2, lh: 1.72, align: 'center', color: '#374151', strong: ink, hl: c.oneInk }
  ], 36, 150);
  const len = (o.details || {}).duration;
  if (len) fact(doc, 'Duration', len, 34, 166.5, 72, { ink, soft, align: 'center', v: 10 });
  fact(doc, 'Date of issue', o.issuedOn, 34, len ? 177 : 175, 72, { ink, soft, align: 'center', v: 10 });
  qr(doc, o, 136.5, 157, 24, { pad: 0 });
  put(doc, scan(), 108, 182.6, 81, { size: 7, color: soft, align: 'center' });
  sign(doc, 197, 60, 187, { ink, soft, line: '#9CA3AF' });
}

/* Geometric: crossing bands in the corners, honeycomb paper, gradient title. */
function geometric(doc, o, c) {
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFFFF');
    d.save().strokeOpacity(0.05).lineWidth(0.3);
    for (let r = 0; r < 28; r++) for (let i = 0; i < 34; i++) { const x = i * 9 + (r % 2) * 4.5, y = r * 7.8; d.path(`M ${x + 4.5} ${y} l 4.5 2.6 v 5.2 l -4.5 2.6 l -4.5 -2.6 v -5.2 z`).stroke(c.deep); }
    d.restore();
    const one = (a, b, e, f) => lin(d, a, b, e, f, c.main, c.main2), two = (a, b, e, f) => lin(d, a, b, e, f, c.second, c.second2);
    poly(d, c.deep, [0, 0], [78, 0], [0, 70]); poly(d, one(0, 0, 52, 48), [0, 0], [52, 0], [0, 48]); poly(d, two(0, 0, 80, 72), [58, 0], [80, 0], [0, 72], [0, 52]);
    d.fillOpacity(0.55); poly(d, c.deep, [0, 0], [26, 0], [0, 24]); d.fillOpacity(1);
    poly(d, c.deep, [297, 210], [257, 210], [297, 176]); poly(d, one(271, 188, 297, 210), [297, 210], [271, 210], [297, 188]); poly(d, two(243, 165, 297, 210), [252, 210], [243, 210], [297, 165], [297, 173]);
    d.strokeOpacity(0.28).lineWidth(1.2).circle(284, 62, 7).stroke(c.main).circle(16, 140, 6).stroke(c.second).strokeOpacity(1).fillOpacity(0.3).circle(276, 76, 3).fill(c.second).fillOpacity(1);
  });
  const x = 30, w = 227, soft = '#59677D';
  picture(doc, 'icon', 76, 14, 16, 16);
  put(doc, org.name.toUpperCase(), 95.5, 14, 100, { f: 'JX', size: 13.5, cs: 0.04, color: c.deep });
  put(doc, TAG, 95.5, 20.2, 100, { f: 'JX', size: 7, cs: 0.28, color: c.secondInk });
  put(doc, reg(), 95.5, 24.2, 100, { size: 7, color: soft });
  fact(doc, 'Certificate No.', o.serial, 197, 15.5, 60, { ink: c.deep, soft, align: 'right', v: 10 });
  flow(doc, [
    text(doc, 'CERTIFICATE', x, w, { f: 'JX', size: 47, lh: 1.05, cs: 0.06, align: 'center', color: (px, t) => lin(doc, px, 0, px + t, 0, c.deep, c.main, c.secondInk) }), 2.2,
    { h: 7.8, d: y => {
      doc.font('JX').fontSize(10); const s = split(o.title), pw = Math.min(170, (doc.widthOfString(s) + 3 * s.length) / U + 14), px = 143.5 - pw / 2;
      doc.roundedRect(mm(px), mm(y), mm(pw), mm(7.8), mm(3.9)).fill(c.deep);
      put(doc, s, px + 5, y + 1.6, pw - 10, { f: 'JX', size: 10, cs: 0.3, color: '#FFFFFF', align: 'center' });
    } }, 4.8,
    text(doc, 'This is proudly presented to', x, w, { size: 11.5, color: soft, align: 'center' }), 1,
    text(doc, o.holder, x, w, { f: 'JX', size: 33, lh: 1.2, color: c.deep, align: 'center' }), 1.6,
    { h: 1.2, d: y => doc.roundedRect(mm(113.5), mm(y), mm(60), mm(1.2), mm(0.6)).fill(lin(doc, mm(113.5), 0, mm(173.5), 0, c.main, c.second)) },
    ...(o.subline ? [1.8, text(doc, o.subline, x, w, { size: 9.5, color: soft, align: 'center' })] : []), 3.6,
    { rich: citation(o), x: x + 6, w: w - 12, size: 11.2, lh: 1.68, align: 'center', color: '#2B3650', strong: c.deep, hl: c.mainInk || c.main }
  ], 36, 150);
  sign(doc, 34, 64, 193, { ink: c.deep, soft });
  seal(doc, 143.5, 170, 34, { edge: c.edge, face: '#FFFFFF', line: c.main, ink: c.deep, tail: c.second, words: onSeal(o.title) });
  fact(doc, 'Date of issue', o.issuedOn, 172, 172.6, 52, { ink: c.deep, soft, align: 'right' });
  put(doc, 'Scan the QR, or check at', 172, 182.8, 52, { size: 6.8, color: soft, align: 'right' });
  put(doc, verify.siteName() + '/verify', 172, 186, 52, { f: 'JB', size: 6.8, color: c.deep, align: 'right' });
  qr(doc, o, 227, 164, 26, { r: 2, border: c.main });
}

const design = (label, frame, accent, fn, c) => ({ label, frame, accent, draw: (doc, o) => fn(doc, o, c) });
const CERT_TEMPLATES = {
  slate: design('Modern corporate', '#0A1A3B', '#16A34A', modern, { deep: '#0A1A3B', main: '#1D4ED8', second: '#16A34A', edge: ['#4ADE80', '#16A34A'] }),
  navy: design('Navy & gold formal', '#0D1F45', '#B08A3E', formal, { deep: '#0D1F45', gold: '#B08A3E', goldInk: '#876420', shine: '#F3DC8F', paper: '#EFE3C4' }),
  brand: design('Original colourful', '#0A1A3B', '#2563EB', colourful, { ac: '#2563EB', ac2: '#06B6D4', acInk: '#1D4ED8', tint: '#EAF1FE' }),
  royal: design('Black & gold premium', '#111116', '#D4AF37', black),
  heritage: design('Minimal clean', '#111827', '#16A34A', minimal, { one: '#16A34A', oneInk: '#12803B', two: '#2563EB' }),
  teal: design('Bold geometric', '#0A1A3B', '#2563EB', geometric, { deep: '#0A1A3B', main: '#2563EB', main2: '#06B6D4', second: '#22B455', second2: '#16A34A', secondInk: '#12803B', edge: ['#4ADE80', '#16A34A'] }),
  purple: design('Purple geometric', '#2E1065', '#7C3AED', geometric, { deep: '#2E1065', main: '#7C3AED', main2: '#A855F7', second: '#F472B6', second2: '#DB2777', secondInk: '#BE1D66', edge: ['#F9A8D4', '#DB2777'] }),
  green: design('Green modern', '#0B3B1E', '#D9A520', modern, { deep: '#0B3B1E', main: '#15803D', second: '#C9971C', edge: ['#F6DE8D', '#C9971C'] }),
  maroon: design('Maroon & gold formal', '#6B1424', '#B08A3E', formal, { deep: '#6B1424', gold: '#B8893A', goldInk: '#8A5F1B', shine: '#F6DC98', paper: '#F3E0CF' }),
  sunrise: design('Orange colourful', '#0A1A3B', '#EA580C', colourful, { ac: '#EA580C', ac2: '#F59E0B', acInk: '#B93F06', tint: '#FFF1E6' }),
  sky: design('Sky modern', '#0B3954', '#0891B2', modern, { deep: '#0B3954', main: '#0E7FA8', second: '#F08A24', edge: ['#FFC987', '#F08A24'] }),
  rose: design('Rose colourful', '#0A1A3B', '#DB2777', colourful, { ac: '#DB2777', ac2: '#F472B6', acInk: '#B51A5E', tint: '#FDEBF4' })
};

/* ---- visitor certificates: A4 portrait (210 x 297 mm) ---------------------- */

/* The wording. The programme is part of the sentence rather than the headline,
   and the words "visitor certificate" are printed on every one. */
function visitorWords(doc, o, s) {
  const { x, w, ink, soft, accent } = s, align = s.align || 'center', T = s.titleFont || 'P', N = s.nameFont || 'P';
  const bar = 46, bx = align === 'center' ? x + (w - bar) / 2 : x;
  flow(doc, [
    ...(s.noKicker ? [] : [text(doc, 'VISITOR CERTIFICATE', x, w, { f: 'JX', size: 10, cs: 0.34, color: s.kick || accent, align }), 3.5]),
    text(doc, 'Certificate', x, w, { f: T, size: s.titleSize || 46, lh: 1.08, cs: s.cs || 0, color: s.title || ink, align }), 1,
    text(doc, 'OF PARTICIPATION', x, w, { f: 'JX', size: 12.5, cs: 0.3, color: s.sub || accent, align }), 9,
    text(doc, 'This certificate is given to', x, w, { f: s.script || 'J', size: 13, color: soft, align }), 2.4,
    text(doc, o.holder, x, w, { f: N, size: s.nameSize || 34, lh: 1.26, min: 8.5, color: s.name || ink, align }), 2,
    { h: 1.1, d: y => doc.roundedRect(mm(bx), mm(y), mm(bar), mm(1.1), mm(0.55)).fill(lin(doc, mm(bx), 0, mm(bx + bar), 0, ...s.bar)) },
    ...(o.subline ? [3, text(doc, o.subline, x, w, { size: 11, color: soft, align })] : []), 7,
    ...(o.programme ? [text(doc, 'for taking part in', x, w, { f: s.script || 'J', size: 13, color: soft, align }), 2.2,
      { rich: [[o.programme, 'b']], bold: s.progFont || 'JX', f: 'J', x, w, size: 19, lh: 1.3, align, strong: s.prog || accent, color: ink }, 4] : []),
    text(doc, `${o.programme ? 'organised' : 'with thanks'} by ${org.name}`, x, w, { size: 12, color: soft, align })
  ], s.top, s.bottom);
}
/* QR and number on the left, signature on the right, the seal between them. */
function visitorFoot(doc, o, s) {
  const y = s.y, x = s.x || 18, w = s.w || 174, size = 27;
  qr(doc, o, x, y, size, { r: 2, border: s.border });
  const tw = s.seal ? 40 : 58;
  fact(doc, 'Certificate No.', o.serial, x + size + 4, y + 0.6, tw, { ink: s.ink, soft: s.soft, v: 8.6 });
  fact(doc, 'Date of issue', o.issuedOn, x + size + 4, y + 9.4, tw, { ink: s.ink, soft: s.soft, v: 8.6 });
  put(doc, 'Scan the QR, or check at', x + size + 4, y + 18.8, tw, { size: 6.8, color: s.soft });
  put(doc, verify.siteName() + '/verify', x + size + 4, y + 22, tw, { f: 'JB', size: 6.8, min: 5, color: s.ink });
  const sw = s.signW || 56;
  if (s.seal) seal(doc, x + (size + 4 + tw + w - sw) / 2 + 0.8, y + 11, s.sealD || 27, { words: 'VISITOR', ...s.seal });
  sign(doc, x + w - sw, sw, y + size, { ink: s.ink, soft: s.soft, line: s.line, dark: s.dark, f: s.signFont });
}
const orgHead = (doc, x, y, w, c, align) => {
  put(doc, org.name.toUpperCase(), x, y, w, { f: 'JX', size: 14, cs: 0.06, color: c[0], align });
  put(doc, TAG, x, y + 6.6, w, { f: 'JB', size: 7.5, cs: 0.34, color: c[1], align });
  put(doc, reg(), x, y + 11, w, { size: 7.6, color: c[2] || c[0], align });
};

const VISITOR_TEMPLATES = {
  /* A slanted header with a stripe of green under it. */
  navy: { label: 'Blue diagonal', frame: '#0A1A3B', accent: '#1D4ED8', draw(doc, o) {
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill('#FFFFFF');
      poly(d, lin(d, 0, 0, 210, 100, '#22B455', '#0E9F6E'), [0, 0], [210, 0], [210, 58], [0, 101]);
      poly(d, '#FFFFFF', [0, 0], [210, 0], [210, 53.5], [0, 96.5]);
      poly(d, lin(d, 0, 0, 210, 80, '#0A1A3B', '#1D4ED8', '#0891B2'), [0, 0], [210, 0], [210, 51.5], [0, 94.5]);
      d.save().polygon([0, 0], [210, 0], [210, 51.5], [0, 94.5]).clip().fillOpacity(0.06);
      [[196, 6, 46], [150, 60, 30], [30, 96, 34]].forEach(([x, y, r]) => d.circle(x, y, r).fill('#FFFFFF'));
      d.restore();
      poly(d, '#0A1A3B', [0, 297], [0, 270], [40, 297]); poly(d, '#22B455', [40, 297], [47, 297], [0, 265], [0, 270]);
      poly(d, '#1D4ED8', [210, 297], [176, 297], [210, 281]);
    });
    doc.roundedRect(mm(18), mm(18), mm(34), mm(34), mm(8)).fill('#FFFFFF'); picture(doc, 'icon', 22, 22, 26, 26);
    orgHead(doc, 60, 20, 134, ['#FFFFFF', '#A7F3C9', '#DCE7FF']);
    visitorWords(doc, o, { x: 20, w: 170, top: 100, bottom: 236, titleFont: 'JX', nameFont: 'JX', titleSize: 48, ink: '#0A1A3B', soft: '#55627F', accent: '#1D4ED8', kick: '#12803B', bar: ['#1D4ED8', '#22B455'] });
    visitorFoot(doc, o, { y: 245, x: 20, w: 170, ink: '#0A1A3B', soft: '#55627F', border: '#C9D6F5', seal: { edge: ['#4ADE80', '#16A34A'], face: '#FFFFFF', line: '#1D4ED8', ink: '#0A1A3B', tail: '#16A34A' } });
  } },

  /* A long sash on the right; the words are set to the left of it. */
  purple: { label: 'Purple sash', frame: '#4C1D95', accent: '#DB2777', draw(doc, o) {
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill('#FFFFFF');
      d.rect(0, 0, 210, 297).fill(d.radialGradient(20, 20, 0, 20, 20, 260).stop(0, '#F5EEFF').stop(1, '#FFFFFF'));
      poly(d, '#D9C7F2', [157, 0], [199, 0], [199, 236], [178, 220], [157, 236]);
      poly(d, lin(d, 160, 0, 196, 230, '#4C1D95', '#7C3AED', '#DB2777'), [160, 0], [196, 0], [196, 229], [178, 214], [160, 229]);
      d.strokeOpacity(0.55).lineWidth(0.4).moveTo(163, 0).lineTo(163, 222).stroke('#FFFFFF').moveTo(193, 0).lineTo(193, 222).stroke('#FFFFFF').strokeOpacity(1);
      d.rect(0, 0, 160, 3).fill(lin(d, 0, 0, 160, 0, '#DB2777', '#7C3AED')); d.rect(0, 294, 210, 3).fill(lin(d, 0, 0, 210, 0, '#4C1D95', '#DB2777'));
    });
    doc.circle(mm(178), mm(38), mm(15.5)).fill('#FFFFFF'); picture(doc, 'icon', 167.5, 27.5, 21, 21);
    seal(doc, 178, 172, 31, { edge: GOLD, face: '#2E1065', line: '#F1D78A', ink: '#F1D78A', words: 'VISITOR' });
    doc.save().translate(mm(178), mm(105)).rotate(-90);
    doc.font('JX').fontSize(23).fillColor('#FFFFFF'); const vt = 'VISITOR', vw = doc.widthOfString(vt) + 7 * 6;
    doc.text(vt, -vw / 2, -doc.currentLineHeight() / 2, { characterSpacing: 7, lineBreak: false }).restore();
    orgHead(doc, 18, 20, 128, ['#2E1065', '#BE1D66', '#5F5673']);
    visitorWords(doc, o, { noKicker: false, align: 'left', x: 18, w: 130, top: 48, bottom: 232, titleSize: 50, ink: '#2E1065', soft: '#5F5673', accent: '#BE1D66', name: '#4C1D95', bar: ['#7C3AED', '#DB2777'] });
    visitorFoot(doc, o, { y: 250, x: 18, w: 174, ink: '#2E1065', soft: '#5F5673', border: '#D9C7F2', signW: 62 });
  } },

  /* An arched window cut into deep green. */
  green: { label: 'Green arch', frame: '#0B3B1E', accent: '#B08A3E', draw(doc, o) {
    const arch = i => `M ${i} ${285 - (i - 12)} L ${i} 92 C ${i} 60 62 ${44 + (i - 12)} 105 ${12 + (i - 12) * 1.25} C 148 ${44 + (i - 12)} ${210 - i} 60 ${210 - i} 92 L ${210 - i} ${285 - (i - 12)} Z`;
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill(lin(d, 0, 0, 210, 297, '#0B3B1E', '#15803D', '#0B3B1E'));
      [[1, 0], [-1, 210]].forEach(([s, ox]) => [[8, 34, 70], [16, 26, 48], [26, 19, 30], [38, 13, 14], [6, 52, 82]].forEach(([x, y, a], i) =>
        leaf(d, ox + s * x, y, 19 - i, s > 0 ? -a : a - 180, i % 2 ? '#7CC26B' : '#D6B45F', 0.75)));
      d.path(arch(12)).fill('#B08A3E'); d.path(arch(13.6)).fill('#FFFDF6'); d.path(arch(17)).lineWidth(0.4).stroke('#B08A3E');
    });
    mandala(doc, mm(105), mm(168), mm(62), '#15803D', 0.05);
    picture(doc, 'icon', 91, 34, 28, 28);
    orgHead(doc, 40, 65, 130, ['#0B3B1E', '#876420', '#4F5F52'], 'center');
    visitorWords(doc, o, { x: 28, w: 154, top: 86, bottom: 232, titleFont: 'C', titleSize: 40, cs: 0.06, script: 'PI', ink: '#0B3B1E', soft: '#4F5F52', accent: '#876420', progFont: 'P', prog: '#0B3B1E', bar: [['#B08A3E', 0.2], '#B08A3E', ['#B08A3E', 0.2]] });
    visitorFoot(doc, o, { y: 242, x: 27, w: 156, ink: '#0B3B1E', soft: '#4F5F52', border: '#B08A3E', signW: 48, seal: { teeth: 60, edge: ['#F3DC8F', '#B08A3E', '#876420'], face: '#0B3B1E', line: '#F3DC8F', ink: '#F3DC8F', f: 'C' }, sealD: 25 });
  } },

  /* A great medallion hanging from the top edge. */
  maroon: { label: 'Maroon medallion', frame: '#6B1424', accent: '#B8893A', draw(doc, o) {
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill('#FFFAF1');
      d.rect(8, 8, 194, 281).lineWidth(0.4).stroke('#B8893A'); d.rect(10, 10, 190, 277).lineWidth(0.9).stroke('#6B1424');
      d.save().rect(0, 0, 210, 120).clip();
      for (let i = 0; i <= 26; i++) { const a = i / 26 * Math.PI; d.circle(105 + Math.cos(a) * 72, -8 + Math.sin(a) * 72, 5.2).fill('#B8893A'); }
      d.circle(105, -8, 72).fill('#6B1424'); d.circle(105, -8, 68).lineWidth(0.6).stroke('#F0D79A'); d.circle(105, -8, 65.8).lineWidth(0.25).stroke('#F0D79A').restore();
      d.rect(0, 0, 210, 2.4).fill('#B8893A');
      [[10, 287, 1], [200, 287, -1]].forEach(([x, y, s]) => { poly(d, '#6B1424', [x, y], [x + s * 26, y], [x, y - 26]); poly(d, '#B8893A', [x + s * 28, y], [x + s * 30, y], [x, y - 30], [x, y - 28]); });
    });
    doc.save().rect(0, 0, mm(210), mm(62)).clip(); mandala(doc, mm(105), mm(-8), mm(64), '#F0D79A', 0.2); doc.restore();
    doc.circle(mm(105), mm(27), mm(19)).fill('#FFFFFF').circle(mm(105), mm(27), mm(17.6)).lineWidth(1).stroke('#B8893A'); picture(doc, 'icon', 92, 14, 26, 26);
    orgHead(doc, 35, 76, 140, ['#6B1424', '#8A5F1B', '#6A5A52'], 'center');
    visitorWords(doc, o, { x: 24, w: 162, top: 98, bottom: 234, titleFont: 'C', titleSize: 42, cs: 0.08, script: 'PI', ink: '#6B1424', soft: '#6A5A52', accent: '#8A5F1B', progFont: 'P', prog: '#6B1424', bar: [['#B8893A', 0], '#B8893A', ['#B8893A', 0]] });
    visitorFoot(doc, o, { y: 243, x: 26, w: 158, ink: '#4A0E1A', soft: '#6A5A52', border: '#B8893A', signW: 48, seal: { teeth: 60, edge: ['#F6DC98', '#B8893A', '#8A5F1B'], face: '#6B1424', line: '#F6DC98', ink: '#F6DC98', f: 'C' }, sealD: 25 });
  } },

  /* Layers of waves at the top and the foot. */
  teal: { label: 'Teal waves', frame: '#0F5257', accent: '#0E8C8C', draw(doc, o) {
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill('#F7FDFD');
      const g = () => lin(d, 0, 0, 210, 70, '#0F5257', '#0E9F9F', '#38BDF8');
      d.fillOpacity(0.18).path('M0 0H210V60C170 92 130 48 82 74C48 92 20 86 0 72Z').fill(g());
      d.fillOpacity(0.35).path('M0 0H210V48C168 80 128 40 80 66C46 84 20 76 0 62Z').fill(g());
      d.fillOpacity(1).path('M0 0H210V36C166 68 126 32 78 56C46 72 20 66 0 50Z').fill(g());
      const h = () => lin(d, 0, 270, 210, 297, '#38BDF8', '#0E9F9F', '#0F5257');
      d.fillOpacity(0.18).path('M0 297V282C40 264 80 292 130 278C160 270 190 272 210 264V297Z').fill(h());
      d.fillOpacity(1).path('M0 297V290C40 274 84 298 132 286C164 279 190 282 210 274V297Z').fill(h());
    });
    doc.circle(mm(105), mm(52), mm(20)).fill('#FFFFFF').circle(mm(105), mm(52), mm(18.4)).lineWidth(1).stroke('#0E9F9F'); picture(doc, 'icon', 91, 38, 28, 28);
    put(doc, org.name.toUpperCase(), 20, 13, 170, { f: 'JX', size: 15, cs: 0.14, color: '#FFFFFF', align: 'center' });
    put(doc, TAG, 20, 20.4, 170, { f: 'JB', size: 7.5, cs: 0.36, color: '#D5F5F3', align: 'center' });
    put(doc, reg(), 20, 77, 170, { size: 7.8, color: '#46666A', align: 'center' });
    visitorWords(doc, o, { x: 20, w: 170, top: 86, bottom: 230, titleFont: 'JX', titleSize: 46, nameFont: 'P', ink: '#0F5257', soft: '#46666A', accent: '#0B7575', title: (px, t) => lin(doc, px, 0, px + t, 0, '#0F5257', '#0B7E8C'), bar: ['#0E9F9F', '#38BDF8'] });
    visitorFoot(doc, o, { y: 237, x: 20, w: 170, ink: '#0F3B3F', soft: '#46666A', border: '#9ADBD8', seal: { edge: ['#7DD3FC', '#0E9F9F'], face: '#0F5257', line: '#A7F3F0', ink: '#FFFFFF' } });
  } },

  /* Night blue with a gold ring behind the name. */
  slate: { label: 'Midnight & gold', frame: '#0B1226', accent: '#D4AF37', draw(doc, o) {
    const g = '#D4AF37', pale = '#F1D78A', soft = '#C2C9DA';
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill('#070B18');
      d.rect(0, 0, 210, 297).fill(d.radialGradient(105, 130, 0, 105, 130, 190).stop(0, '#1D2A4F').stop(0.6, '#0E1630').stop(1, '#070B18'));
      d.strokeOpacity(0.28).lineWidth(0.4);
      [92, 95, 101].forEach(r => d.circle(105, 150, r).stroke(g));
      d.strokeOpacity(1);
      for (let i = 0; i < 40; i++) { const x = (i * 53) % 206 + 2, y = (i * 97) % 290 + 3; d.fillOpacity(0.25 + (i % 4) * 0.12).circle(x, y, 0.35 + (i % 3) * 0.18).fill(pale); }
      d.fillOpacity(1);
      d.rect(7, 7, 196, 283).lineWidth(0.8).stroke(lin(d, 0, 0, 210, 297, ...GOLD));
      [[7, 7, 1, 1], [203, 7, -1, 1], [7, 290, 1, -1], [203, 290, -1, -1]].forEach(([x, y, a, b]) => {
        d.polygon([x, y], [x + a * 30, y], [x + a * 24, y + b * 6], [x + a * 6, y + b * 6], [x + a * 6, y + b * 24], [x, y + b * 30]).fill(lin(d, x, y, x + a * 30, y + b * 30, ...GOLD));
      });
    });
    seal(doc, 105, 40, 40, { teeth: 60, edge: GOLD, face: '#0E1630', line: g, ink: pale, f: 'C', tail: '#8A6116', words: 'VISITOR' });
    orgHead(doc, 30, 73, 150, [pale, '#E3E7F1', soft], 'center');
    visitorWords(doc, o, { x: 24, w: 162, top: 94, bottom: 236, titleFont: 'C', titleSize: 44, cs: 0.1, script: 'PI', ink: '#FFFFFF', soft, accent: pale, kick: '#E3E7F1', title: (px, t, py, s) => lin(doc, 0, py + s * 0.2, 0, py + s * 1.15, ...GOLD), progFont: 'P', prog: pale, bar: [[g, 1], g] });
    visitorFoot(doc, o, { y: 246, x: 22, w: 166, ink: '#FFFFFF', soft, border: g, line: g, dark: true, signW: 60 });
  } },

  /* Rings in two corners, everything set to the left. */
  sunrise: { label: 'Orange rings', frame: '#7C2D12', accent: '#EA580C', draw(doc, o) {
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill('#FFFCF8');
      const C = ['#FDBA3B', '#F97316', '#E11D74', '#7C3AED'];
      C.forEach((c, i) => { d.lineWidth(9); d.circle(210, 0, 82 - i * 13).stroke(c); });
      d.circle(210, 0, 30).fill('#7C2D12');
      C.forEach((c, i) => { d.lineWidth(3.4); d.circle(0, 297, 30 - i * 5.6).stroke(c); });
      d.rect(0, 0, 4, 210).fill(lin(d, 0, 0, 0, 210, '#7C3AED', '#E11D74', '#F97316', '#FDBA3B'));
    });
    picture(doc, 'logo', 18, 16, 44, 36, { align: 'left', valign: 'top' });
    put(doc, reg(), 18, 56, 110, { size: 7.8, color: '#6B5B52' });
    visitorWords(doc, o, { align: 'left', x: 18, w: 168, top: 80, bottom: 232, titleFont: 'JX', nameFont: 'JX', titleSize: 56, ink: '#3B1A0E', soft: '#6B5B52', accent: '#B93F06', title: (px, t) => lin(doc, px, 0, px + t, 0, '#C2410C', '#D31668', '#7C3AED'), bar: ['#F97316', '#E11D74'] });
    visitorFoot(doc, o, { y: 244, x: 36, w: 156, ink: '#3B1A0E', soft: '#6B5B52', border: '#F7C9A5', signW: 58 });
    seal(doc, 172, 214, 32, { edge: ['#FDBA3B', '#F97316', '#E11D74'], face: '#FFFFFF', line: '#EA580C', ink: '#7C2D12', words: 'VISITOR' });
  } },

  /* An event pass: a card with a tear-off line above the foot. */
  rose: { label: 'Rose event pass', frame: '#831843', accent: '#DB2777', draw(doc, o) {
    art(doc, d => {
      d.rect(0, 0, 210, 297).fill(lin(d, 0, 0, 210, 297, '#FBD0E3', '#E7D3FB'));
      d.roundedRect(11, 11, 188, 275, 9).fill('#FFFFFF');
      d.save().roundedRect(11, 11, 188, 275, 9).clip();
      d.rect(11, 11, 188, 62).fill(lin(d, 11, 11, 199, 73, '#831843', '#DB2777', '#9333EA'));
      d.fillOpacity(0.13); [[186, 18, 34], [150, 70, 20], [22, 72, 26]].forEach(([x, y, r]) => d.circle(x, y, r).fill('#FFFFFF')); d.fillOpacity(1).restore();
      [11, 199].forEach(x => d.circle(x, 236, 6).fill(x < 100 ? '#F4D1EA' : '#EBD3F6'));
      d.moveTo(20, 236).lineTo(190, 236).lineWidth(0.5).dash(2, { space: 2 }).stroke('#D9A4C3').undash();
    });
    doc.circle(mm(41), mm(42), mm(20)).fill('#FFFFFF'); picture(doc, 'icon', 27.5, 28.5, 27, 27);
    put(doc, 'VISITOR', 70, 23, 118, { f: 'JX', size: 40, lh: 1.1, cs: 0.1, color: '#FFFFFF' });
    put(doc, org.name.toUpperCase(), 70.5, 41, 118, { f: 'JX', size: 12, cs: 0.1, color: '#FFFFFF' });
    put(doc, TAG, 70.5, 47.6, 118, { f: 'JB', size: 7.5, cs: 0.32, color: '#FFFFFF' });
    put(doc, reg(), 70.5, 52.6, 118, { size: 7.8, color: '#FFFFFF' });
    visitorWords(doc, o, { noKicker: true, x: 24, w: 162, top: 82, bottom: 228, titleFont: 'S', titleSize: 62, ink: '#831843', soft: '#6B5566', accent: '#BE1D66', name: '#3B0A22', bar: ['#DB2777', '#9333EA'] });
    visitorFoot(doc, o, { y: 247, x: 24, w: 162, ink: '#3B0A22', soft: '#6B5566', border: '#F3BCD6', signW: 50, seal: { edge: ['#F9A8D4', '#DB2777', '#9333EA'], face: '#831843', line: '#FBCFE8', ink: '#FFFFFF' }, sealD: 25 });
  } }
};

/* Ready-made certificate types, one per design. The admin adds the ones they
   want; nothing is created on its own. */
const CERT_PRESETS = [
  ['Certificate of Appreciation', 'In sincere appreciation of valuable support and contribution to the work of the Foundation.', 'navy'],
  ['Volunteer Service Certificate', 'For dedicated voluntary service and commitment to the community.', 'purple'],
  ['Green Champion Certificate', 'For active participation in tree planting and care for the environment.', 'green'],
  ['Certificate of Excellence', 'For outstanding performance and exemplary dedication.', 'maroon'],
  ['Training Completion Certificate', 'For successfully completing the skill development training programme.', 'teal'],
  ['Internship Certificate', 'For successfully completing an internship with sincerity and responsibility.', 'slate'],
  ['Certificate of Honour', 'In recognition of distinguished service to society.', 'royal'],
  ['Youth Leadership Certificate', 'For showing leadership, initiative and team spirit among young people.', 'sunrise'],
  ['Health Camp Service Certificate', 'For valuable service at the community health camp.', 'sky'],
  ["Women's Empowerment Certificate", "For contribution to women's enterprise, learning and leadership.", 'rose'],
  ['Donor Appreciation Certificate', 'With heartfelt gratitude for generous support to our programmes.', 'heritage'],
  ['Certificate of Membership', 'In recognition of membership of the True Kind Foundation family.', 'brand']
].map(([title, description, template]) => ({ key: template, title, description, template }));

async function draw(doc, set, key, o) {
  const t = set[key] || set.navy || Object.values(set)[0];
  o = { ...o, title: o.title || 'Certificate', holder: o.holder || '—' };
  o.qr = await qrBuffer(verify.printUrl(o.serial), { ec: 'Q', width: 420 });
  t.draw(doc, o);
  if (o.sample) K.sampleMark(doc);
}

module.exports = { CERT_TEMPLATES, VISITOR_TEMPLATES, CERT_PRESETS, draw, longDate,
  tools: { mm, art, lin, picture, put, flow, text, qr, sign, fact, seal, GOLD, TAG, reg } };

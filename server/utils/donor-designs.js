/* ==========================================================================
   Donor certificates: four A4 landscape designs that say thank you.

   They are separate from the member designs (./cert-designs.js) on purpose: a
   donor is thanked, not certified. No amount is printed, so the certificate can
   be put on a wall. The page is drawn in millimetres, text sizes are points.

   A donor certificate stores 'donor:<key>'. Add keys freely; never rename one
   that has shipped. Older records carry the key of a member design; those print
   in the first design here.

   Pictures for the picker: /assets/img/designs/donor-<key>.jpg
   ========================================================================== */
'use strict';

const K = require('./pdf-kit');
const verify = require('./verify');
const brand = require('./brand');
const { mm, art, lin, picture, put, flow, text, qr, sign, fact, seal, GOLD, TAG, reg } = require('./cert-designs').tools;
const { org, leaf, mandala } = K;

const BRAND = ['#0392D4', '#7D4AB1', '#59B306', '#DF3548'], TITLE = 'DONOR APPRECIATION CERTIFICATE';

/* The reaching figure of the logo: a head over a pointed body. */
function figure(d, cx, foot, h, color, o = 1) {
  const s = h / 120;
  d.save().translate(cx - 50 * s, foot - h).scale(s).fillOpacity(o);
  d.circle(50, 22, 19).fill(color);
  d.path('M50 50C28 66 14 92 12 120H88C86 92 72 66 50 50Z').fill(color);
  d.restore(); d.fillOpacity(1);
}
/* A heart of width `w` whose middle is (x, y). */
function heart(d, x, y, w, color, turn = 0) {
  d.save().translate(x, y).rotate(turn).scale(w / 32)
    .path('M0 13C-6 8-16 2-16-6C-16-12-11-15-7-15C-4-15-1-13 0-10C1-13 4-15 7-15C11-15 16-12 16-6C16 2 6 8 0 13Z').fill(color).restore();
}
const thanks = (o, more) => [['for a generous donation'], ...(o.programme ? [[' towards '], [o.programme, 'h']] : []), ['. '], [more]];
const where = (doc, x, y, w, ink, soft, align) => {
  put(doc, 'Scan the QR, or check at', x, y, w, { size: 7, color: soft, align });
  put(doc, verify.siteName() + '/verify', x, y + 3.3, w, { f: 'JB', size: 7, min: 5, color: ink, align });
};

/* An open hand reaching in from the right with a sleeve; (x, y) is its palm. */
function hand(d, x, y, w, skin, sleeve, shade) {
  const s = w / 100;
  d.save().translate(x + 50 * s, y - 24 * s).scale(-s, s);
  d.path('M-60 30L14 26L14 62L-60 84Z').fill(sleeve);
  d.path('M10 24.500C10 23 11 22 12.500 22L17 21.700C18.500 21.700 19.500 22.700 19.500 24.200L19.500 63.500C19.500 65 18.500 66 17 66L12.500 66.300C11 66.300 10 65.300 10 63.800Z').fill('#FFFFFF');
  d.path('M19.500 33C27 26 36 23 46 23L66 23C73.500 23 74.500 32.500 67 33.700L70 37C74 36.600 77 35 80 32.500L90 24.500C96.500 19.700 102.500 27 97.500 32.500L80 51C76 55.500 71 58 65 58L19.500 60Z').fill(skin);
  d.path('M67 33.700L53 35.400C50 35.800 50 38.400 53 38.400L70 37').lineWidth(1.3).lineCap('round').stroke(shade);
  d.restore();
}
/* The office's own photograph, filling the box x y w h; false without one. */
function photo(d, x, y, w, h) {
  const p = brand.own('donorphoto');
  if (!p) return false;
  try { d.image(p, x, y, { cover: [w, h], align: 'center', valign: 'center' }); return true; } catch (e) { return false; }
}

/* A helping hand holding a heart with people in it, or the office's own photo. */
function kindness(doc, o) {
  const deep = '#3A2355', soft = '#4B5563', x = 20, w = 166;
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFFFF');
    const edge = 'M222 0C190 62 226 128 196 210L297 210L297 0Z';
    d.save().path(edge).clip();
    d.rect(180, 0, 117, 210).fill(lin(d, 200, 0, 297, 210, '#4A2E6B', '#3A2355', '#2C1A42'));
    d.rect(180, 0, 117, 210).fill(d.radialGradient(290, 5, 0, 290, 5, 95).stop(0, '#0392D4', 0.45).stop(1, '#0392D4', 0));
    if (photo(d, 196, 0, 101, 210)) d.rect(180, 120, 117, 90).fill(lin(d, 0, 120, 0, 210, ['#2C1A42', 0], ['#2C1A42', 0.72]));
    else {
      d.circle(254, 104, 58).fill(d.radialGradient(254, 104, 0, 254, 104, 58).stop(0, '#B58BE0', 0.5).stop(1, '#B58BE0', 0));
      [[233, 44, 9, 3, -14], [252, 30, 13, 0, 8], [273, 46, 10, 2, 16], [243, 62, 6, 2, 10], [268, 66, 6, 1, -10], [262, 18, 6, 3, 14], [284, 28, 6, 3, 6]].forEach(([a, b, c, i, t]) => heart(d, a, b, c, i === 1 ? '#B58BE0' : BRAND[i], t));
      heart(d, 253, 118, 74, '#DF3548');
      d.save().translate(253, 118).scale(74 / 32).path('M0 13C-6 8-16 2-16-6C-16-12-11-15-7-15C-4-15-1-13 0-10C1-13 4-15 7-15C11-15 16-12 16-6C16 2 6 8 0 13Z').clip();
      d.scale(32 / 74).translate(-253, -118);
      figure(d, 235, 147, 41, '#FFD9DD'); figure(d, 271, 147, 41, '#FFD9DD'); figure(d, 253, 152, 56, '#FFFFFF');
      d.restore();
      hand(d, 255, 163, 86, '#DDA67C', '#0392D4', '#B47E56');
    }
    d.restore();
    [0, 1, 2, 3].forEach(i => d.rect(i * 74.25, 0, 74.3, 2.4).fill(BRAND[i]));
  });
  picture(doc, 'lockup', x, 14, 70, 19, { align: 'left' });
  put(doc, reg(), x, 35, 150, { size: 7.4, color: '#5B6472' });
  flow(doc, [
    text(doc, TITLE, x, w, { f: 'JX', size: 10, cs: 0.22, color: '#7D4AB1' }), 2,
    text(doc, 'Thank you', x, w, { f: 'H', size: 62, lh: 1.08, color: '#111827' }), 5,
    text(doc, 'This certificate is presented, with gratitude, to', x, w, { f: 'R', size: 13, color: soft }), 1.6,
    text(doc, o.holder, x, w, { f: 'H', size: 33, lh: 1.26, min: 11, color: '#C92135' }), 4,
    { rich: thanks(o, 'Your support helps our team and volunteers to carry this work forward.'), x, w: 160, f: 'R', bold: 'SB', size: 13, lh: 1.6, color: soft, strong: deep, hl: deep }
  ], 47, 156);
  doc.moveTo(mm(x), mm(162)).lineTo(mm(x + w - 4), mm(162)).lineWidth(0.7).stroke('#D9DCE3');
  qr(doc, o, x, 168, 26, { r: 2, border: '#CDBFE0' });
  fact(doc, 'Certificate No.', o.serial, x + 31, 168.2, 58, { ink: deep, soft: '#5B6472' });
  fact(doc, 'Date', o.issuedOn, x + 31, 177.6, 58, { ink: deep, soft: '#5B6472' });
  where(doc, x + 31, 187.4, 58, deep, '#5B6472');
  sign(doc, 122, 58, 194.5, { ink: deep, soft: '#5B6472', f: 'SB' });
}

/* A heart made of leaves over a quiet centred page. */
function heartLeaves(doc, o) {
  const ink = '#2A1C42', soft = '#5A5468', x = 34, w = 229, mid = { align: 'center' };
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFEFB');
    d.save().rect(9, 9, 279, 192).clip();
    [[9, 9, '#0392D4'], [288, 9, '#7D4AB1'], [9, 201, '#59B306'], [288, 201, '#DF3548']].forEach(([a, b, c]) => d.circle(a, b, 74).fill(d.radialGradient(a, b, 0, a, b, 74).stop(0, c, 0.2).stop(1, c, 0)));
    d.restore();
    d.rect(9, 9, 279, 192).lineWidth(0.7).stroke('#7D4AB1');
    d.rect(11.4, 11.4, 274.2, 187.2).lineWidth(0.25).stroke('#B79AD6');
  });
  const at = t => [148.5 + 16 * Math.sin(t) ** 3 * 1.42, 38.5 - (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 1.42];
  /* Points an equal distance apart, or the leaves bunch up at the tip. */
  const n = 48, walk = [[0, 0]]; for (let t = 0.01; t <= 6.284; t += 0.01) { const [a, b] = at(t), [p, q] = at(t - 0.01); walk.push([t, walk[walk.length - 1][1] + Math.hypot(a - p, b - q)]); }
  const all = walk[walk.length - 1][1];
  for (let i = 0; i < n; i++) {
    const t = walk.find(s => s[1] >= (i + 0.5) / n * all)[0], [a, b] = at(t), [p, q] = at(t + 0.02), side = i % 2 ? 24 : -24;
    leaf(doc, mm(a), mm(b), mm(6.8), Math.atan2(q - b, p - a) * 180 / Math.PI + side, BRAND[Math.floor(i / n * 4) % 4], 0.92);
  }
  picture(doc, 'icon', 138, 29.5, 21, 19);
  flow(doc, [
    text(doc, TITLE, x, w, { f: 'JX', size: 10, cs: 0.3, color: '#6B3FA0', ...mid }), 1.6,
    text(doc, 'With heartfelt thanks', x, w, { f: 'P', size: 39, lh: 1.15, color: ink, ...mid }), 3.4,
    text(doc, 'to', x, w, { f: 'PI', size: 15, color: soft, ...mid }), 0.6,
    text(doc, o.holder, x, w, { f: 'P', size: 32, lh: 1.28, min: 11, color: '#6B3FA0', ...mid }), 1.6,
    { h: 3.4, d: y => art(doc, d => { d.rect(108, y + 1.5, 34, 0.35).fill('#B79AD6').rect(155, y + 1.5, 34, 0.35).fill('#B79AD6'); heart(d, 148.5, y + 1.8, 4.6, '#DF3548'); }) }, 3,
    { rich: thanks(o, 'Your kindness gives strength to the people we work with.'), x: 54, w: 189, f: 'J', bold: 'JB', size: 12, lh: 1.65, align: 'center', color: soft, strong: ink, hl: ink }
  ], 71, 154);
  qr(doc, o, 24, 163, 27, { r: 2, border: '#B79AD6' });
  fact(doc, 'Certificate No.', o.serial, 56, 163.6, 60, { ink, soft });
  fact(doc, 'Date', o.issuedOn, 56, 173, 60, { ink, soft });
  where(doc, 56, 183, 60, ink, soft);
  put(doc, org.name, 112, 180, 73, { f: 'JB', size: 9.5, color: ink, ...mid });
  put(doc, reg(), 112, 185, 73, { size: 7, min: 5, color: soft, ...mid });
  sign(doc, 211, 60, 190, { ink, soft });
}

/* A tree whose leaves are hearts. */
function givingTree(doc, o) {
  const ink = '#12401F', soft = '#46564A', x = 122, w = 157;
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill('#FFFFFF');
    d.rect(0, 0, 297, 150).fill(lin(d, 0, 0, 0, 150, '#E3F4FC', '#FFFFFF'));
    d.circle(26, 30, 11).fill('#FFD873');
    d.path('M0 172C60 150 120 156 180 166C230 174 270 168 297 160L297 210L0 210Z').fill('#DDF0CC');
    d.path('M0 184C50 168 110 172 170 180C220 187 262 184 297 178L297 210L0 210Z').fill('#C9E6B0');
    d.path('M55 176C60 150 59 132 54 112L59 110C61 118 62 124 63 130C64 118 63 106 60 92L65 92C67 106 68 116 68 126C71 119 74 113 79 106L83 109C75 122 71 134 72 150C72 160 74 168 78 176Z').fill('#7A4E2D');
    const many = 118, tone = ['#59B306', '#3F8F1C', '#7CC63A', '#2F7A22', '#59B306', '#96D35A'];
    for (let i = many; i > 0; i--) {                        // a sunflower spiral fills the crown evenly
      const a = i * 2.39996, r = Math.sqrt(i / many), px = 65 + Math.cos(a) * r * 50, py = 80 + Math.sin(a) * r * 42;
      heart(d, px, py, 10.5 + (i % 4) * 1.3, i % 9 === 0 ? BRAND[[3, 1, 0][i / 9 % 3]] : tone[i % 6], (i * 47) % 50 - 25);
    }
    [[24, 170, 3], [96, 165, 1], [106, 178, 0], [38, 182, 3], [88, 186, 1]].forEach(([a, b, c]) => heart(d, a, b, 6, BRAND[c], a % 40 - 20));
  });
  picture(doc, 'lockup', x, 13, 64, 18, { align: 'left' });
  put(doc, reg(), x, 33, w, { size: 7.4, color: soft });
  flow(doc, [
    text(doc, TITLE, x, w, { f: 'JX', size: 10, cs: 0.2, color: '#2F6B00' }), 2,
    text(doc, 'Your gift grows', x, w, { f: 'P', size: 45, lh: 1.12, color: ink }), 5,
    text(doc, 'With sincere thanks to', x, w, { f: 'PI', size: 15, color: soft }), 1,
    text(doc, o.holder, x, w, { f: 'P', size: 31, lh: 1.28, min: 11, color: '#2F6B00' }), 3.4,
    { rich: thanks(o, 'Like a tree, a good deed gives shade to many people.'), x, w: 152, f: 'J', bold: 'JB', size: 12.5, lh: 1.65, color: soft, strong: ink, hl: ink }
  ], 43, 150);
  qr(doc, o, x, 169, 28, { r: 2, border: '#8CC063' });
  fact(doc, 'Certificate No.', o.serial, x + 32, 170.6, 56, { ink, soft: '#33482F' });
  fact(doc, 'Date', o.issuedOn, x + 32, 180, 56, { ink, soft: '#33482F' });
  where(doc, x + 32, 189.6, 56, ink, '#33482F');
  sign(doc, 219, 60, 197, { ink, soft: '#33482F' });
}

/* Deep purple and gold, for a formal occasion. */
function patron(doc, o) {
  const gold = '#D9B24A', pale = '#F5DE9C', soft = '#D6CBE6', x = 34, w = 229, mid = { align: 'center' };
  art(doc, d => {
    d.rect(0, 0, 297, 210).fill(d.radialGradient(148, 90, 0, 148, 90, 200).stop(0, '#5B2E8C').stop(0.6, '#3A1B60').stop(1, '#220F3C'));
    d.rect(8, 8, 281, 194).lineWidth(1.1).stroke(lin(d, 8, 8, 289, 202, ...GOLD));
    d.rect(11, 11, 275, 188).lineWidth(0.3).stroke('#A88635');
  });
  [[8, 8], [289, 8], [8, 202], [289, 202]].forEach(([a, b]) => { doc.save().rect(mm(8), mm(8), mm(281), mm(194)).clip(); mandala(doc, mm(a), mm(b), mm(38), gold, 0.5); doc.restore(); });
  mandala(doc, mm(148.5), mm(98), mm(76), gold, 0.07);
  doc.circle(mm(148.5), mm(29), mm(12.6)).fill(gold).circle(mm(148.5), mm(29), mm(11.8)).fill('#FFFFFF'); picture(doc, 'icon', 140.5, 21, 16, 16);
  put(doc, org.name.toUpperCase(), 60, 43.5, 177, { f: 'C', size: 13, cs: 0.16, color: pale, ...mid });
  put(doc, reg(), 60, 49.6, 177, { size: 7, color: soft, ...mid });
  flow(doc, [
    text(doc, 'Certificate of Gratitude', x, w, { f: 'C', size: 33, lh: 1.15, cs: 0.03, color: (px, t, py, s) => lin(doc, 0, py + s * 0.2, 0, py + s * 1.15, ...GOLD), ...mid }), 1.4,
    text(doc, TITLE, x, w, { f: 'JB', size: 9, cs: 0.34, color: soft, ...mid }), 4.4,
    text(doc, 'Presented with deep respect to', x, w, { f: 'PI', size: 14, color: soft, ...mid }), 0.6,
    text(doc, o.holder, x + 8, w - 16, { f: 'P', size: 35, lh: 1.28, min: 11, color: '#FFFFFF', ...mid }), 0.8,
    { h: 0.4, d: y => doc.rect(mm(84), mm(y), mm(129), 1).fill(lin(doc, mm(84), 0, mm(213), 0, '#4A2478', gold, '#4A2478')) }, 3.4,
    { rich: thanks(o, 'We honour your trust in our work.'), x: 63, w: 171, f: 'J', bold: 'JB', size: 12, lh: 1.65, align: 'center', color: '#EAE3F4', strong: pale, hl: pale }
  ], 57, 149);
  qr(doc, o, 26, 159, 27, { r: 1.5, border: gold });
  fact(doc, 'Certificate No.', o.serial, 57, 159.8, 60, { ink: '#FFFFFF', soft });
  fact(doc, 'Date', o.issuedOn, 57, 169.2, 60, { ink: '#FFFFFF', soft });
  where(doc, 57, 179, 60, pale, soft);
  seal(doc, 148.5, 168, 33, { teeth: 60, edge: GOLD, face: '#2A1248', line: gold, ink: pale, f: 'C', tail: '#9A7324', words: 'WITH GRATITUDE' });
  sign(doc, 209, 60, 186, { ink: pale, soft, line: gold, f: 'C', dark: true });
}

const one = (label, frame, accent, draw) => ({ label, frame, accent, draw });
module.exports = {
  kindness: one('Helping hand', '#3A2355', '#DF3548', kindness),
  heart: one('Heart of leaves', '#7D4AB1', '#DF3548', heartLeaves),
  tree: one('Giving tree', '#12401F', '#59B306', givingTree),
  patron: one('Purple & gold', '#3A1B60', '#D9B24A', patron)
};

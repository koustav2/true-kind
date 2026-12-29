/* ==========================================================================
   ID card, in the same look as the certificates and the website: deep purple,
   the four colours of the logo, Fraunces for the name and Work Sans for the rest.

   Two pages at true card size, front then back, because a card printer takes one
   card per page. Size: CR80 portrait, 54 x 85.6 mm = 153.07 x 242.65 pt, the
   standard plastic card, so it fits every holder and printer without scaling.

   Everything is drawn, so a long name or a missing photograph changes the layout
   instead of breaking it. Colours are solid hex on purpose: PDFKit silently
   ignores a CSS rgba() string, and card printers handle transparency badly.
   ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const config = require('../config');
const K = require('./pdf-kit');
const brand = require('./brand');
const { qrBuffer } = require('./codes');
const verify = require('./verify');
const { UPLOAD_DIR } = require('./media');
const { line, fmtDate } = K;

const W = 153.07, H = 242.65;          // 54 x 85.6 mm, in points
const BRAND = ['#0392D4', '#7D4AB1', '#59B306', '#DF3548'];
const DEEP = '#3A2355', PURPLE = '#6A3A9E', RED = '#C92135', INK = '#111827', SOFT = '#4B5563', RULE = '#DAD3E4';
const M = 11;                          // side margin

const TYPE = {
  member:    { word: 'MEMBER', id: 'Member ID', since: 'Member since' },
  staff:     { word: 'EMPLOYEE', id: 'Employee ID', since: 'Date of joining' },
  volunteer: { word: 'VOLUNTEER', id: 'Member ID', since: 'Date of joining' }
};

/* ---- shared parts ------------------------------------------------------- */

function base(doc) {
  doc.rect(0, 0, W, H).fill('#FFFFFF');
  BRAND.forEach((c, i) => doc.rect(i * W / 4, 0, W / 4 + 0.3, 3).fill(c));
  /* The lanyard slot is an outline: it shows the printer where to punch. */
  doc.roundedRect((W - 32) / 2, 8, 32, 6.5, 3.2).lineWidth(0.7).stroke('#B9B2C6');
  try { doc.image(brand.file('lockup'), (W - 88) / 2, 18, { fit: [88, 24], align: 'center', valign: 'center' }); } catch (e) { /* never block a print */ }
}
const purple = doc => doc.linearGradient(0, 0, W, H * 0.6).stop(0, '#5B3480').stop(1, '#2C1A42');

/* The reaching figure of the logo, standing on `foot`. */
function figure(doc, cx, foot, h, color) {
  doc.save().translate(cx - h * 50 / 120, foot - h).scale(h / 120);
  doc.circle(50, 22, 19).fill(color);
  doc.path('M50 50C28 66 14 92 12 120H88C86 92 72 66 50 50Z').fill(color).restore();
}
/* A small label over its value. */
function field(doc, label, value, x, y, w, o = {}) {
  line(doc, label, x, y, w, { size: 4.9, color: o.soft || SOFT });
  line(doc, value || '—', x, y + 5.9, w, { font: 'SB', size: o.size || 6.6, min: 4.6, color: o.color || INK });
}

/* ---- front --------------------------------------------------------------- */

async function drawFront(doc, { user, profile, code, photoPath }) {
  const t = TYPE[profile.cardType] || TYPE.member;
  base(doc);

  /* The purple band, with the photograph standing over its lower edge. */
  doc.path(`M0 50C48 42 104 56 ${W} 47L${W} 94C104 103 48 88 0 98Z`).fill(purple(doc));
  const px = M, py = 53, pw = 56, ph = 68;
  doc.roundedRect(px - 2, py - 2, pw + 4, ph + 4, 6).fill('#FFFFFF');
  let shown = false;
  if (photoPath) {
    doc.save();
    try {
      doc.roundedRect(px, py, pw, ph, 4.5).clip();
      doc.image(photoPath, px, py, { cover: [pw, ph], align: 'center', valign: 'center' });
      shown = true;
    } catch (e) { /* an unreadable picture prints as no picture */ }
    doc.restore();
  }
  if (!shown) {
    doc.save().roundedRect(px, py, pw, ph, 4.5).clip();
    doc.rect(px, py, pw, ph).fill('#EBE3F4');
    figure(doc, px + pw / 2, py + ph + 6, 58, '#8E5CC4');
    doc.restore();
  }
  const rx = px + pw + 9, rw = W - rx - 7;
  line(doc, t.word, rx, 60, rw, { font: 'JX', size: 13, min: 8, color: '#FFFFFF' });
  line(doc, 'Identity card', rx, 77, rw, { size: 7, color: '#E3D8F0' });
  field(doc, t.id, profile.employeeCode || code, rx, 105, rw, { color: PURPLE, size: 7 });

  /* A very long name takes two lines instead of losing its end. */
  const name = String(user.name || '—'), nw = W - M * 2;
  if (doc.font('H').fontSize(9).widthOfString(name) <= nw) line(doc, name, M, 126, nw, { font: 'H', size: 13.5, min: 8.5, color: INK });
  else K.para(doc, name, M, 124.5, nw, 19, { font: 'H', size: 7.6, gap: 0, color: INK });
  line(doc, profile.designation || org().name, M, 143.5, W - M * 2, { font: 'SB', size: 7.2, min: 5, color: RED });

  const wide = 74, x2 = M + wide + 7, slim = W - M - x2;
  doc.moveTo(M, 156).lineTo(W - M, 156).lineWidth(0.5).stroke(RULE);
  /* Only what is known is printed; the rest closes up. */
  [['Department', profile.department], ['Blood group', profile.bloodGroup], ['Mobile', user.phone], [t.since, fmtDate(profile.joinedOn || user.createdAt)]]
    .filter(f => f[1]).forEach(([k, v], i) => field(doc, k, v, i % 2 ? x2 : M, 160 + (i >> 1) * 15.5, i % 2 ? slim : wide));

  /* QR and signature. */
  const qy = 191, size = 45;
  doc.roundedRect(M, qy, size, size, 3).lineWidth(0.6).fillAndStroke('#FFFFFF', RULE);
  try { doc.image(await qrBuffer(verify.printUrl(code), { ec: 'Q', width: 420 }), M + 1.5, qy + 1.5, { width: size - 3 }); }
  catch (e) { /* a QR failure must not stop the card */ }
  const sx = M + size + 10, sw = W - M - sx;
  K.signPicture(doc, sx + 4, qy + 24, sw - 8, 23);
  doc.moveTo(sx, qy + 25).lineTo(sx + sw, qy + 25).lineWidth(0.6).stroke(DEEP);
  const o = org();
  line(doc, o.signatory || 'Authorised Signatory', sx, qy + 27.5, sw, { font: 'SB', size: 6, min: 4.4, align: 'center', color: DEEP });
  if (o.signatory) line(doc, o.signatoryRole || 'Authorised Signatory', sx, qy + 35.5, sw, { size: 5, min: 4, align: 'center', color: SOFT });
  else line(doc, o.name, sx, qy + 35.5, sw, { size: 5, align: 'center', color: SOFT });
}
const org = () => config.org;

/* ---- back ---------------------------------------------------------------- */

async function drawBack(doc, { profile, code }) {
  const o = org(), w = W - M * 2;
  base(doc);

  line(doc, 'If found, please return to', M, 50, w, { font: 'H', size: 8.6, align: 'center', color: DEEP });
  line(doc, o.name, M, 64, w, { font: 'SB', size: 7, align: 'center', color: INK });
  K.para(doc, o.address, M + 4, 74, w - 8, 25, { size: 6.2, align: 'center', gap: 1, color: SOFT });
  line(doc, o.phone, M, 100, w, { font: 'SB', size: 6.6, align: 'center', color: INK });
  line(doc, o.email, M, 109, w, { size: 6.2, align: 'center', color: INK });

  doc.moveTo(M, 121).lineTo(W - M, 121).lineWidth(0.5).stroke(RULE);
  const half = (w - 8) / 2;
  field(doc, 'Reg. No', o.regNo, M, 125.5, half);
  field(doc, 'NGO Darpan', o.darpan, M + half + 8, 125.5, half);
  doc.moveTo(M, 141.5).lineTo(W - M, 141.5).lineWidth(0.5).stroke(RULE);
  line(doc, 'To check this card, scan the QR or visit', M, 146, w, { size: 5.4, align: 'center', color: SOFT });
  line(doc, verify.siteName() + '/verify', M, 153, w, { font: 'SB', size: 6.4, min: 4.6, align: 'center', color: PURPLE });

  /* The band from the certificates: the figures of the logo on deep purple. */
  doc.save().path(`M0 176C48 164 104 182 ${W} 168L${W} ${H}L0 ${H}Z`).clip();
  doc.rect(0, 160, W, H - 160).fill(purple(doc));
  figure(doc, 143, H, 40, BRAND[0]); figure(doc, 121, H, 56, '#8E5CC4'); figure(doc, 135, H, 27, BRAND[3]);
  doc.restore();
  const light = { soft: '#D6CBE6', color: '#FFFFFF', size: 7 };
  field(doc, 'Date of issue', fmtDate(profile.issuedOn || new Date()), M, 187, 70, light);
  field(doc, 'Valid until', fmtDate(profile.validUntil), M, 205, 70, light);
  line(doc, 'Together, we can', M, 226, 84, { font: 'H', size: 7.6, color: '#FFFFFF' });
}

/* ---- entry point -------------------------------------------------------- */

/**
 * @param res            express response
 * @param user           User instance
 * @param profile        IdCardProfile-shaped object (may be a bare {} — every
 *                       field is optional and the card degrades gracefully)
 * @param opts.photoPath absolute path to the holder's photograph, if any
 * @param opts.code      the code the QR verifies — the Member ID by default
 */
async function idCardPdf(res, user, profile, opts = {}) {
  const p = profile || {};
  const code = opts.code || p.employeeCode || user.memberId || '';
  const ctx = {
    user, code,
    profile: {
      cardType: p.cardType || 'member',
      employeeCode: p.employeeCode || null,
      designation: p.designation || null,
      department: p.department || null,
      bloodGroup: p.bloodGroup || null,
      joinedOn: p.joinedOn || null,
      issuedOn: p.issuedOn || null,
      validUntil: p.validUntil || user.membershipValidTill || null
    },
    photoPath: opts.photoPath || null
  };

  const doc = K.open(res, `idcard-${code || user.id}`, { size: [W, H] }, `ID card ${code || user.id}`);
  await drawFront(doc, ctx);
  doc.addPage({ size: [W, H], margin: 0 });
  await drawBack(doc, ctx);
  doc.end();
}

/* Everything a card needs, gathered from the database in one place.
 *
 * This exists because the admin route and the member's own download route used
 * to each assemble this themselves — look up the profile, join the photo
 * filename onto the upload directory, stat it, work out which code the QR
 * should carry. Two copies of that meant the member's card and the admin's card
 * could drift apart, and they did: the member's route was still calling the old
 * generator entirely, so a member downloading "their" card got a different
 * document from the one the office printed for them.
 *
 * Takes the IdCardProfile model rather than the whole models object so it can
 * be called from any router without one of them having to reach for a global.
 *
 * Returns { profile, photoPath, code, reason }. `code` empty means the card
 * cannot be printed and `reason` says why, in words that name the fix — the
 * caller renders it. It is a returned value rather than a thrown error because
 * both callers want to show a page, not a stack trace.
 */
async function cardContext(IdCardProfile, user) {
  const profile = await IdCardProfile.findOne({ where: { userId: user.id } }) || {};

  /* A member card verifies the Member ID, because that is the code that
     resolves in /verify. A staff card carrying only a local employee number has
     nothing to resolve against, so the Member ID wins when both exist. */
  const code = user.memberId || profile.employeeCode || '';

  let photoPath = null;
  if (profile.photoFile) {
    const guess = path.join(UPLOAD_DIR, profile.photoFile);
    // stat rather than trust the column: an upload directory restored from a
    // backup that missed /uploads would otherwise crash every card at once.
    try { if (fs.statSync(guess).isFile()) photoPath = guess; } catch (e) {}
  }

  return {
    profile, photoPath, code,
    reason: code ? null
      : `${user.name} has no Member ID and no employee code, so there is nothing for `
      + `the card's QR code to verify. Record the membership payment (which assigns a `
      + `Member ID), or enter an employee code in the ID card panel first.`
  };
}

module.exports = { idCardPdf, cardContext, CARD_W: W, CARD_H: H };

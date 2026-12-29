/* ==========================================================================
   Appointment letter.

   Generated PER USE: there is no stored PDF anywhere. Issuing a letter writes
   one AppointmentLetter row — the recipient and the terms as agreed on the day
   — and every request for the document re-renders it from that row. So the
   letter can be reprinted forever, a lost copy costs nothing, and there is no
   file store to back up or to leak.

   Reuses the letterhead idiom of utils/pdf.js so an appointment letter looks
   like it came from the same office as the membership receipt and the
   certificate. A letter that does not match the receipt reads as though it came
   from somewhere else.

   THE SPECIMEN WATERMARK DEFAULTS TO ON, and the default is load-bearing rather
   than lazy. The admin has a Preview button that renders an unsaved letter from
   whatever is currently typed into the form, and that preview must be
   unmistakably not-a-letter — otherwise the natural thing to do is preview it,
   like it, save the PDF and email that, and the organisation has sent out a
   letter with no serial, no row and nothing to verify against. Only the route
   that has an issued row with a real serial passes {specimen:false}.

   TWO THINGS THIS FILE WILL NOT DO:

     1. It does not hold the wording. What each position's letter says, and the
        rules every letter carries, are in utils/letter-content.js. The
        organisation and its lawyer must read them before the first real letter
        goes out.

     2. It does not offer pay. Every position is honorary. Letters issued before
        that (they have no saved subject) still print the figure and the
        clauses they were issued with, because reprinting must not change them.
   ========================================================================== */
'use strict';

const { Writable } = require('stream');
const config = require('../config');
const { qrBuffer } = require('./codes');
const K = require('./pdf-kit');
const { line, fmtDate: fmt, verify } = K;
const { POSITIONS, RULES, contentFor } = require('./letter-content');

const INK = '#1F2937', SOFT = '#4B5563', RULE = '#E2E5EA';
const PURPLE = '#5B2E91', TINT = '#F6F1FB';
const M = 58;                     // page margin, points
const FOOT = 56;                  // height of the footer on every page
const BAND = ['#0392D4', '#7D4AB1', '#59B306', '#DF3548'];   // the logo's colours

/* What the letter is about: one entry per position in letter-content.js. */
const SUBJECTS = POSITIONS.map(s => ({ ...s, subject: s.role ? 'Appointment as ' + s.role : null }));

function rupees(n) {
  return n === null || n === undefined || n === '' ? '—' : '₹' + Number(n).toLocaleString('en-IN');
}

/* ---- page furniture ---------------------------------------------------- */

function band(doc) {
  const w = doc.page.width / BAND.length;
  BAND.forEach((c, i) => doc.rect(i * w, 0, w, 7).fill(c));
}

function letterhead(doc) {
  const W = doc.page.width;
  doc.path(`M ${W} 0 L ${W} 128 C ${W - 70} 112 ${W - 150} 60 ${W - 178} 0 Z`).fill(TINT);
  band(doc);
  K.logo(doc, M, 24, 96, 66, 'left');
  const x = M + 108, w = W - M - x;
  line(doc, config.org.name, x, 26, w, { font: 'H', size: 21, color: PURPLE });
  line(doc, 'Together, we can', x, 55, w, { font: 'SB', size: 9.5, color: '#C92135' });
  line(doc, `Reg. No ${config.org.regNo}  ·  NGO Darpan ${config.org.darpan}  ·  PAN ${config.org.pan}`, x, 74, w, { size: 8.5, color: SOFT });
  doc.moveTo(M, 102).lineTo(W - M, 102).lineWidth(1).stroke(PURPLE);
}

/* The short head of a following page. */
function continued(doc, right) {
  const W = doc.page.width;
  band(doc);
  K.lockup(doc, M, 17, 112, 30, 'left');
  line(doc, right, W - M - 240, 28, 240, { size: 8.5, align: 'right', color: SOFT });
  doc.moveTo(M, 54).lineTo(W - M, 54).lineWidth(1).stroke(PURPLE);
}

/* Diagonal SPECIMEN wash, drawn UNDER the text so the preview stays readable. */
function watermark(doc) {
  const W = doc.page.width, H = doc.page.height;
  doc.save().rotate(-32, { origin: [W / 2, H / 2] });
  doc.font('SB').fontSize(88).fillColor(PURPLE).fillOpacity(0.08)
     .text('SPECIMEN', 0, H / 2 - 52, { width: W, align: 'center', lineBreak: false });
  doc.fillOpacity(1).restore();
}

function footer(doc, page, pages) {
  const W = doc.page.width, H = doc.page.height, y = H - FOOT, o = config.org;
  doc.rect(0, y, W, FOOT).fill(TINT);
  doc.moveTo(0, y).lineTo(W, y).lineWidth(1).stroke(PURPLE);
  const w = doc.page.width / BAND.length;
  BAND.forEach((c, i) => doc.rect(i * w, H - 6, w, 6).fill(c));
  K.para(doc, o.address, M, y + 13, 196, 26, { size: 8.5, gap: 1.5, color: INK });
  line(doc, o.phone, M + 220, y + 13, 140, { size: 8.5, color: INK });
  line(doc, o.email, M + 220, y + 25, 140, { size: 8.5, color: INK });
  line(doc, verify.siteName(), W - M - 130, y + 13, 130, { font: 'SB', size: 8.5, min: 6, align: 'right', color: PURPLE });
  line(doc, `Page ${page} of ${pages}`, W - M - 130, y + 25, 130, { size: 8.5, align: 'right', color: SOFT });
}

/* A numbered list of [heading, text], shrunk a little if it would pass `bottom`. */
function numbered(doc, items, y, bottom, size, gap = 8) {
  const w = doc.page.width - M * 2 - 28;
  const full = ([h, t]) => (h ? h + ': ' : '') + t;
  const height = () => items.reduce((n, i) => n + doc.heightOfString(full(i), { width: w, lineGap: 2.2 }) + gap, 0);
  doc.font('R').fontSize(size);
  while (size > 7.5 && y + height() > bottom) doc.fontSize(size -= 0.2);
  items.forEach(([h, t], i) => {
    doc.circle(M + 9, y + 6.5, 9).fill(TINT);
    line(doc, i + 1, M, y + 1, 18, { font: 'SB', size: 9, align: 'center', color: PURPLE });
    if (h) doc.font('SB').fontSize(size).fillColor(PURPLE).text(h + ': ', M + 28, y, { width: w, lineGap: 2.2, continued: true });
    doc.font('R').fontSize(size).fillColor(INK);
    if (h) doc.text(t, { lineGap: 2.2 }); else doc.text(t, M + 28, y, { width: w, lineGap: 2.2 });
    y = doc.y + gap;
  });
  return y;
}

/* ---- the letter -------------------------------------------------------- */

/**
 * @param res       a writable stream (an Express response, or a file stream)
 * @param a         the appointment. Every field is optional; anything missing
 *                  prints an em dash rather than throwing, so a half-filled
 *                  draft can still be previewed.
 * @param opts.specimen  watermark on. DEFAULTS TO TRUE — see the header.
 */
async function appointmentLetterPdf(res, a, opts = {}) {
  const specimen = opts.specimen !== false;
  const serial = a.serial || 'TKF-AL-0000-XXXXXX';
  const doc = K.open(res, `appointment-${serial}`, { size: 'A4' });

  /* The document SAYS what it is, in its metadata, not only in ink.
   *
   * The diagonal wash is the thing a person sees, and it is genuinely there —
   * but it cannot be read back out of the file, because PDFKit writes text as
   * encoded glyph indices rather than literal strings. So "is this a specimen"
   * was not answerable by any check short of rendering the page to a bitmap and
   * comparing pixels, which is not a thing to make a test suite do.
   *
   * Declaring it in the info dictionary fixes that, and is worth having anyway:
   * the title shows in the viewer's window and in a file listing, so a preview
   * that gets saved to somebody's desktop is still labelled a specimen when the
   * watermark is no longer in front of them. */
  doc.info.Title = (specimen ? 'SPECIMEN — ' : '') + `Appointment letter ${serial}`;
  doc.info.Author = config.org.name;
  doc.info.Subject = specimen
    ? 'SPECIMEN. Layout preview only — not issued, not verifiable, not a valid appointment.'
    : `Appointment letter ${serial}`;
  /* KEEP THIS ONE PURE ASCII. Title and Subject above contain an em dash, which
     makes PDFKit write them as UTF-16BE inside the string object — so the word
     SPECIMEN lands in the file as S\0P\0E\0C\0... and no plain text search finds
     it. Keywords is the field the test greps, so it stays ASCII on purpose. */
  doc.info.Keywords = specimen ? 'SPECIMEN preview' : 'appointment letter';

  const W = doc.page.width;
  const CW = W - M * 2;                     // content width

  /* A letter issued before subjects existed has none saved. It keeps the wording
     and every clause it was issued with; only the stationery is new. */
  const legacy = !a.subject;
  const role = a.designation || '—';

  /* ---------- page 1 ----------
     Drawn by a function of `g`, the room between things, so that a short letter
     opens out and a long one closes up: either way the text ends at the foot of
     the page. The type grows too, but only a little. */
  const from = `takes effect from ${fmt(a.joiningDate)}`;
  const about = legacy ? null : contentFor(a.subject, role);
  const opening = legacy
    ? `With reference to your application and the interview that followed, we are pleased to appoint you as ${role} at ${config.org.name}. Your appointment ${from} and is governed by the terms set out below.`
    : `${about.opening} ${a.joiningDate ? `Your appointment ${from}. ` : ''}Your duties are given below, and the rules on the next page form part of this letter.`;

  /* The terms: a table, because these are the facts somebody comes back to look
     up. An old letter shows a dash for anything left blank; a new one drops the
     row. */
  const pay = legacy && a.grossMonthly ? rupees(a.grossMonthly) + ' per month' : null;
  const rows = [
    ['Designation', a.designation, true], ['Department', a.department], ['Reporting to', a.reportsTo],
    ['Place of posting', a.location], ['Date of joining', a.joiningDate && fmt(a.joiningDate), true],
    !legacy && ['Type of position', 'Honorary (no salary)', true],
    legacy && ['Employment type', a.employmentType], legacy && ['Probation', a.probation], legacy && ['Gross remuneration', pay, true],
    legacy && a.annualCtc ? ['Annual (indicative)', rupees(a.annualCtc)] : null,
    ['Working hours', a.hours], ['Notice period', a.notice]
  ].filter(r => r && (legacy || r[1]));

  const pageOne = (doc, g) => {
    const t = Math.max(0.9, Math.min(1.16, 1 + (g - 1) * 0.5));
    let y = 118;
    doc.font('R').fontSize(9.4).fillColor(SOFT).text('Ref: ', M, y, { continued: true })
       .font('SB').fillColor(INK).text(serial);
    line(doc, 'Date: ' + fmt(a.letterDate || new Date()), W - M - 180, y, 180, { size: 9.4, align: 'right', color: SOFT });

    y += 28 * g;
    line(doc, 'To,', M, y, CW, { size: 9.5 * t, color: SOFT });
    y += 14 * t;
    line(doc, a.name || '—', M, y, CW, { font: 'H', size: 15 * t, color: INK });
    y += 23 * t;
    doc.font('R').fontSize(9.2 * t).fillColor(SOFT).text(a.address || '—', M, y, { width: CW * 0.7, height: 36 * t, ellipsis: true });
    y = doc.y + 2;
    if (a.phone || a.email) { line(doc, [a.phone, a.email].filter(Boolean).join('  ·  '), M, y, CW, { size: 9 * t, color: SOFT }); y += 13 * t; }

    y += 14 * g;
    const bar = 30 * t;
    doc.roundedRect(M, y, CW, bar, 7).fill(PURPLE);
    line(doc, 'Subject: ' + (a.subject || 'Appointment as ' + role), M + 14, y + bar / 2 - 7 * t, CW - 28, { font: 'SB', size: 11.5 * t, color: '#FFFFFF' });
    y += bar + 14 * g;

    line(doc, `Dear ${(a.name || '').split(' ')[0] || 'Sir/Madam'},`, M, y, CW, { size: 10.5 * t });
    y += 20 * t;
    doc.font('R').fontSize(10 * t).fillColor(INK).text(opening, M, y, { width: CW, lineGap: 3 * g });
    y = doc.y + 16 * g;

    line(doc, 'Terms of appointment', M, y, CW, { font: 'H', size: 13 * t, color: PURPLE });
    y += 22 * t;
    const rh = 21 * Math.min(g, 1.5);
    rows.forEach(([k, v, bold], i) => {
      if (i % 2 === 0) doc.rect(M, y, CW, rh).fill(TINT);
      line(doc, k, M + 14, y + rh / 2 - 5.5 * t, 130, { size: 9 * t, color: SOFT });
      line(doc, v || '—', M + 150, y + rh / 2 - 6 * t, CW - 164, { font: bold ? 'SB' : 'R', size: 9.6 * t });
      y += rh;
    });
    y += 18 * g;
    if (about) {
      line(doc, 'Your role and duties', M, y, CW, { font: 'H', size: 13 * t, color: PURPLE });
      return numbered(doc, about.duties.map(d => [null, d]), y + 24 * t, Infinity, 10 * t, 8 * g) - 8 * g;
    }
    doc.font('R').fontSize(8.4 * t).fillColor(SOFT).text(
      'Remuneration is stated gross, before statutory deductions. Deductions, if any, are made as required by law and shown on your monthly pay statement.',
      M, y, { width: CW, lineGap: 1.6 });
    return doc.y;
  };

  /* Find g on a scratch document nobody sees. */
  const foot = doc.page.height - FOOT - 18;
  const scratch = K.open(new Writable({ write(c, e, done) { done(); } }), 'scratch', { size: [W, 4000] });   // tall, so nothing wraps to a new page
  let lo = 0.6, hi = 2.1;
  for (let i = 0; i < 9; i++) { const mid = (lo + hi) / 2; if (pageOne(scratch, mid) > foot) hi = mid; else lo = mid; }
  scratch.end();

  if (specimen) watermark(doc);
  letterhead(doc);
  pageOne(doc, lo);
  footer(doc, 1, 2);

  /* ---------- page 2 ---------- */
  doc.addPage({ size: 'A4', margin: 0 });
  if (specimen) watermark(doc);
  continued(doc, 'Reference ' + serial);

  let y = 68;
  line(doc, legacy ? 'General conditions' : 'Rules of your appointment', M, y, CW, { font: 'H', size: 15, color: PURPLE });
  y += 28;

  /* Not checked by anybody's lawyer: see the file header. */
  const site = verify.siteName();
  const clauses = legacy ? [
    `You will be on probation for ${a.probation || 'the period stated above'} from the date of joining. Confirmation in writing follows a satisfactory review; the probation may be extended once, in writing, with reasons.`,
    'This appointment is subject to verification of the documents you have submitted and of the information given in your application. Any material misstatement makes the appointment void from the outset.',
    'You will keep confidential all information about the organisation, its donors, its staff and the people it serves, both during and after your engagement, other than where disclosure is required by law.',
    "You will comply with the organisation's code of conduct, its child and vulnerable adult safeguarding policy, and its policy on the prevention of sexual harassment at the workplace. Each is available from the office and forms part of these terms.",
    `Either party may end this engagement by giving ${a.notice || 'the notice stated above'} in writing, or payment in lieu. The organisation may terminate without notice for misconduct.`,
    "You may be assigned to any of the organisation's programmes or locations as the work requires, with reasonable notice.",
    "Your entitlement to leave and to statutory benefits is per the organisation's policy in force from time to time."
  ].map(c => [null, c]) : [
    ...RULES(site),
    ['Ending the appointment', `Either side may end this appointment by giving ${a.notice ? a.notice + ' notice' : 'reasonable notice'} in writing. The Foundation may end it at once for misconduct. You will then return your ID card and anything that belongs to the Foundation.`]
  ];
  /* The signatures stand on the verify box at the foot, and the rules take the
     room above them. */
  const vy = doc.page.height - FOOT - 98, sy = vy - 128;
  y = numbered(doc, clauses, y, sy - 44, 10.6) + 2;
  doc.font('R').fontSize(10).fillColor(INK).text(
    legacy ? 'Please sign and return the duplicate copy of this letter as your acceptance of the above. We look forward to your joining us.'
      : 'I have read the duties and rules above and I accept them. Please sign a copy of this letter and send it back to the Foundation.',
    M, y, { width: CW, lineGap: 2.4 });
  y = sy;

  /* Signatures: the organisation on the left, the appointee on the right. */
  const colW = (CW - 24) / 2;
  /* The uploaded signature belongs to one person. A letter somebody else signs
     leaves the line empty for their pen. */
  const same = v => String(v || '').trim().toLowerCase().replace(/\s+/g, ' '), { signatory } = config.org;
  if (!a.signatoryName || !signatory || same(a.signatoryName) === same(signatory)) K.signPicture(doc, M + 14, y + 75, colW - 28, 50, { align: 'left' });
  [[M, `For ${config.org.name}`, a.signatoryName || signatory, (a.signatoryName ? a.signatoryRole : config.org.signatoryRole || a.signatoryRole) || 'Authorised Signatory'],
   [M + colW + 24, 'Accepted by me', a.name, 'Date: ______________']].forEach(([x, top, who, under]) => {
    doc.roundedRect(x, y, colW, 118, 8).lineWidth(0.9).stroke(RULE);
    line(doc, top, x + 14, y + 11, colW - 28, { size: 9, color: SOFT });
    doc.moveTo(x + 14, y + 76).lineTo(x + colW - 14, y + 76).lineWidth(0.8).stroke(INK);
    line(doc, who || '—', x + 14, y + 82, colW - 28, { font: 'SB', size: 10 });
    line(doc, under, x + 14, y + 97, colW - 28, { size: 8.6, color: SOFT });
  });

  /* The QR is a link a phone can open; the reference is what to quote on the
     telephone. */
  doc.roundedRect(M, vy, CW, 84, 8).fill(TINT);
  try {
    doc.roundedRect(M + 8, vy + 8, 68, 68, 4).fill('#FFFFFF');
    doc.image(await qrBuffer(verify.printUrl(serial), { ec: 'Q', width: 320 }), M + 10, vy + 10, { width: 64 });
  } catch (e) { /* no QR is better than no letter */ }
  line(doc, 'Verify this letter', M + 92, vy + 13, 300, { font: 'SB', size: 11, color: PURPLE });
  line(doc, 'Scan the code, or check the reference at ' + verify.siteName() + '/verify', M + 92, vy + 32, CW - 106, { size: 9, color: SOFT });
  line(doc, 'Reference ' + serial, M + 92, vy + 47, CW - 106, { font: 'SB', size: 9 });
  if (specimen) line(doc, 'SPECIMEN: layout only. Not a valid appointment.', M + 92, vy + 62, CW - 106, { font: 'SB', size: 8.5, color: '#C92135' });

  footer(doc, 2, 2);
  doc.end();
}

/* ---- welcome letter -----------------------------------------------------
   One page for a new member. The QR verifies the Member ID, so the letter needs
   no number of its own. */
async function welcomeLetterPdf(res, user, payment, opts = {}) {
  const doc = K.open(res, `welcome-${user.memberId}`, { size: 'A4' }, `Welcome letter ${user.memberId}`);
  const W = doc.page.width, CW = W - M * 2;
  letterhead(doc);
  line(doc, 'Date: ' + fmt(payment.paidAt || new Date()), W - M - 180, 120, 180, { size: 9.5, align: 'right', color: SOFT });
  line(doc, 'To,', M, 140, CW, { size: 9.5, color: SOFT });
  line(doc, user.name, M, 154, CW, { font: 'H', size: 17 });
  doc.roundedRect(M, 192, CW, 32, 7).fill(PURPLE);
  line(doc, 'Subject: Welcome to ' + config.org.name, M + 14, 201, CW - 28, { font: 'SB', size: 11.5, color: '#FFFFFF' });
  const p = (t, y) => { doc.font('R').fontSize(11).fillColor(INK).text(t, M, y, { width: CW, lineGap: 4 }); return doc.y + 13; };
  let y = p(`Dear ${user.name},`, 246);
  y = p(`It is a pleasure to welcome you as a member of ${config.org.name}. Your membership fee has been received and your membership is now active.`, y);
  y = p('The Foundation works in skill development, women’s empowerment, digital education, health and the environment. Members are part of that work: you can support a programme, join our activities and bring others along.', y);
  y += 6;
  [['Member ID', user.memberId], ['Plan', (config.plans[payment.plan] || {}).name || payment.plan], ['Member since', fmt(payment.paidAt)], ['Valid until', fmt(payment.validTill)]]
    .forEach(([k, v], i) => {
      if (i % 2 === 0) doc.rect(M, y, CW, 27).fill(TINT);
      line(doc, k, M + 14, y + 7.5, 140, { size: 10, color: SOFT });
      line(doc, v || '—', M + 160, y + 7, CW - 174, { font: 'SB', size: 11 });
      y += 27;
    });
  y = p('Please keep your ID card with you at Foundation events. You can sign in to the member portal at any time to see your receipts, certificates and notices.', y + 20);
  y = p('Thank you for joining us. Together, we can.', y);
  y = Math.max(y + 34, 612);
  K.signPicture(doc, M, y + 23, 190, 46, { align: 'left' });
  doc.moveTo(M, y + 24).lineTo(M + 200, y + 24).lineWidth(0.8).stroke(INK);
  line(doc, config.org.signatory || 'Authorised Signatory', M, y + 30, 240, { font: 'SB', size: 11 });
  if (config.org.signatory) line(doc, config.org.signatoryRole || 'Authorised Signatory', M, y + 45, 240, { size: 9.5, color: SOFT });
  line(doc, 'For ' + config.org.name, M, y + (config.org.signatory ? 58 : 45), 240, { size: 9.5, color: SOFT });
  try {
    doc.image(await qrBuffer(verify.printUrl(user.memberId), { ec: 'Q', width: 320 }), W - M - 84, y - 8, { width: 84 });
    line(doc, 'Scan to check this membership', W - M - 184, y + 82, 184, { size: 8, align: 'right', color: SOFT });
  } catch (e) { /* no QR is better than no letter */ }
  if (opts.sample) K.sampleMark(doc);
  footer(doc, 1, 1);
  doc.end();
}

module.exports = { appointmentLetterPdf, welcomeLetterPdf, SUBJECTS };

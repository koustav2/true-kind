/* ==========================================================================
   Every PDF except the ID card (./idcard.js) and the appointment letter
   (./letter.js). This file decides WHICH design a record prints in; the
   drawing lives in ./receipts.js and ./cert-designs.js.

   Nothing is stored. A PDF is drawn from the record each time it is opened, so
   a reprint always carries the current design and the original facts.
   ========================================================================== */
'use strict';

const K = require('./pdf-kit');
const receipts = require('./receipts');
const { CERT_TEMPLATES, VISITOR_TEMPLATES, CERT_PRESETS, draw } = require('./cert-designs');
const DONOR_TEMPLATES = require('./donor-designs');

/* `kind` says how the money arrived: through a member's own account, or not. */
function receiptPdf(res, donation, user, sample) {
  return donation.kind === 'member'
    ? receipts.memberReceipt(res, donation, user, sample)
    : receipts.visitorReceipt(res, donation, user, sample);
}

async function certificatePdf(res, cert, issuance, user, template, sample, details) {
  const doc = K.open(res, `certificate-${issuance.serial}`, { size: 'A4', layout: 'landscape' }, `${cert.title} ${issuance.serial}`);
  await draw(doc, CERT_TEMPLATES, template, {
    title: cert.title,
    holder: user && user.name,
    subline: user && user.memberId ? `Member ID ${user.memberId}` : null,
    body: cert.description,
    serial: issuance.serial,
    issuedOn: K.fmtDate(issuance.issuedAt || new Date()),
    details,
    plain: /\bdon(or|ation)/i.test(cert.title || ''),      // no "success in future" for donors
    sample
  });
  doc.end();
}

/* A certificate for somebody with no account: see models/index.js on why
   VisitorCertificate is its own table. */
async function visitorCertificatePdf(res, vc, sample) {
  /* Made for a donation (utils/mailer.js), in one of the donors' own designs. */
  const donor = /^donor:(\w+)$/.exec(vc.template || '');
  if (donor) {
    const page = K.open(res, `certificate-${vc.serial}`, { size: 'A4', layout: 'landscape' }, `Donor Appreciation Certificate ${vc.serial}`);
    await draw(page, DONOR_TEMPLATES, donor[1], { title: 'Donor Appreciation Certificate', holder: vc.name,
      programme: vc.programme === 'Where it is needed most' ? '' : vc.programme,
      serial: vc.serial, issuedOn: K.fmtDate(vc.issuedOn || new Date()), sample });
    return page.end();
  }
  const doc = K.open(res, `certificate-${vc.serial}`, { size: 'A4' }, `Visitor certificate ${vc.serial}`);
  await draw(doc, VISITOR_TEMPLATES, vc.template, {
    holder: vc.name,
    subline: vc.fatherName ? `S/o, D/o ${vc.fatherName}` : null,
    programme: vc.programme,
    serial: vc.serial,
    issuedOn: K.fmtDate(vc.issuedOn || new Date()),
    sample
  });
  doc.end();
}

/* ---- design samples ------------------------------------------------------
   What the admin opens to look at a design before using it. Invented names, a
   serial that verifies as not recognised, and SAMPLE printed across the page. */
const SAMPLE_USER = { name: 'Sample Name', memberId: 'TKF-M-0000-SAMPLE', email: 'name@example.org', phone: '90000 00000', pan: 'ABCDE1234F' };

async function samplePdf(res, set, key) {
  const now = new Date(), next = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  if (set === 'cert' && CERT_TEMPLATES[key]) {
    const p = CERT_PRESETS.find(x => x.template === key);
    await certificatePdf(res, p, { serial: 'TKF-C-0000-SAMPLE', issuedAt: now }, SAMPLE_USER, key, true);
  } else if (set === 'visitor' && VISITOR_TEMPLATES[key]) {
    await visitorCertificatePdf(res, { serial: 'TKF-VC-0000-SAMPLE', name: SAMPLE_USER.name, fatherName: 'Sample Parent',
      programme: 'Digital Literacy Camp', template: key }, true);
  } else if (set === 'donor' && DONOR_TEMPLATES[key]) {
    await visitorCertificatePdf(res, { serial: 'TKF-VC-0000-SAMPLE', name: SAMPLE_USER.name, programme: 'Skill Development', template: 'donor:' + key }, true);
  } else if (set === 'receipt' && key === 'membership') {
    await receipts.membershipReceipt(res, { receiptNo: 'TKF-MR-0000-SAMPLE', amount: 100000, plan: 'annual', mode: 'upi',
      reference: 'SAMPLE', paidAt: now, validTill: next }, SAMPLE_USER, true);
  } else if (set === 'receipt' && (key === 'member' || key === 'visitor')) {
    await receiptPdf(res, { kind: key === 'member' ? 'member' : 'guest', guest: SAMPLE_USER, receiptNo: 'TKF-R-0000-SAMPLE',
      amount: 250000, category: 'Skill Development', gatewayRef: 'pay_SAMPLE', paidAt: now }, key === 'member' ? SAMPLE_USER : null, true);
  } else return false;
  return true;
}

module.exports = {
  receiptPdf, membershipReceiptPdf: receipts.membershipReceipt, certificatePdf, visitorCertificatePdf, samplePdf,
  MODE_LABEL: receipts.MODE_LABEL, CERT_TEMPLATES, CERT_TEMPLATE_KEYS: Object.keys(CERT_TEMPLATES),
  VISITOR_TEMPLATES, VISITOR_TEMPLATE_KEYS: Object.keys(VISITOR_TEMPLATES), DONOR_TEMPLATES, CERT_PRESETS
};

/* Form No. 10AC: the Income Tax order that belongs to the Foundation itself.
   The office uploads it once; from then on it goes with every donation email.
   A photo or scan is turned into a PDF, so donors always receive one kind of
   file. It is the same paper for everybody and carries no donor's details. */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PDFDocument = require('pdfkit');
const settings = require('./settings');
const { UPLOAD_DIR } = require('./media');

const MAX = 5 * 1024 * 1024;                     // the receipt and certificate share the email with it
const FILENAME = 'Form 10AC.pdf';

function own() {
  const name = settings.get('form10ac').file, p = name && path.join(UPLOAD_DIR, path.basename(name));
  return p && fs.existsSync(p) ? p : null;       // a file lost in a move must not stop the email
}
const info = () => (own() ? settings.get('form10ac') : null);
const read = () => fs.promises.readFile(own());

function finish(doc) {
  return new Promise((resolve, reject) => {
    const parts = [];
    doc.on('data', c => parts.push(c)).on('end', () => resolve(Buffer.concat(parts))).on('error', reject);
    doc.end();
  });
}
function pictureToPdf(b) {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'Form No. 10AC' } });
  doc.image(b, 24, 24, { fit: [doc.page.width - 48, doc.page.height - 48], align: 'center', valign: 'center' });
  return finish(doc);
}

/* null when saved, otherwise what is wrong. The bytes decide, not the name. */
async function save(b, original) {
  if (!b || !b.length) return 'Choose the file first.';
  if (b.length > MAX) return 'That file is larger than 5 MB. Scan it again at a lower quality.';
  let pdf;
  if (b.subarray(0, 1024).includes('%PDF-')) {
    if (!b.subarray(-2048).includes('%%EOF')) return 'That PDF is not complete. Download it again and try once more.';
    pdf = b;
  } else if (b.readUInt32BE(0) === 0x89504E47 || b.readUInt32BE(0) >>> 8 === 0xFFD8FF) {
    try { pdf = await pictureToPdf(b); } catch (e) { return 'That picture could not be read. Try a PDF.'; }
  } else return 'Choose a PDF, JPG or PNG file.';
  const old = own(), file = crypto.randomUUID() + '.pdf';
  await fs.promises.writeFile(path.join(UPLOAD_DIR, file), pdf);
  await settings.set('form10ac', { file, name: String(original || '').replace(/[\r\n]/g, ' ').slice(0, 120), size: pdf.length, at: new Date().toISOString() });
  if (old) await fs.promises.unlink(old).catch(() => {});
  return null;
}
async function remove() {
  const old = own();
  await settings.set('form10ac', {});
  if (old) await fs.promises.unlink(old).catch(() => {});
}

/* Shown until the real one is there. It is a plain notice on purpose: nothing
   that could be taken for an order of the Income Tax Department. */
async function samplePdf() {
  const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: 'Sample page' } }), w = doc.page.width;
  doc.roundedRect(40, 40, w - 80, doc.page.height - 80, 10).dash(6, { space: 5 }).lineWidth(1.2).stroke('#8B7BC4').undash();
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#5A1FBD').text('SAMPLE PAGE', 0, 250, { width: w, align: 'center', characterSpacing: 2 });
  doc.fontSize(30).fillColor('#141C5E').text('Form No. 10AC', 0, 282, { width: w, align: 'center' });
  doc.font('Helvetica').fontSize(13).fillColor('#4B5563').text('Your own document takes the place of this page as soon as you upload it. Donors never receive this sample.', 120, 334, { width: w - 240, align: 'center', lineGap: 4 });
  return finish(doc);
}

module.exports = { MAX, FILENAME, own, info, read, save, remove, samplePdf };

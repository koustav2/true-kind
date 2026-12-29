/* What goes on a member's certificate besides the name: the position held, the
   department, and the period. All optional. Kept in CertificateDetail, a table
   of its own, because the live database never gains new columns. */
'use strict';

const { CertificateDetail, CertificateStyle } = require('../models');
const { certificatePdf } = require('./pdf');

const DEPARTMENTS = ['Skill Development', 'Digital Education', "Women's Empowerment", 'Health & Safety', 'Environment',
  'Field Operations', 'Administration', 'Finance & Accounts', 'Media & Communication', 'Fundraising', 'Events'];
const DESIGNATIONS = ['Volunteer', 'Field Volunteer', 'Event Volunteer', 'Digital Class Volunteer', 'Intern', 'Programme Coordinator',
  'District Coordinator', 'Team Leader', 'Trainer', 'Trainee', 'Health Camp Volunteer', 'Office Assistant', 'Advisor'];

const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') && !isNaN(new Date(v + 'T00:00:00Z')) ? v : null);
const plural = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;

/* Both days counted: "2 months", "8 weeks", "45 days". The form works it out the
   same way in the browser (partials/cert-details.ejs). */
function duration(a, b) {
  a = day(a); b = day(b);
  if (!a || !b || b < a) return '';
  const s = new Date(a + 'T00:00:00Z'), n = new Date(b + 'T00:00:00Z'), days = Math.round((n - s) / 864e5) + 1;
  n.setUTCDate(n.getUTCDate() + 1);
  const months = (n.getUTCFullYear() - s.getUTCFullYear()) * 12 + n.getUTCMonth() - s.getUTCMonth();
  const long = m => [m >= 12 && plural(Math.floor(m / 12), 'year'), m % 12 && plural(m % 12, 'month')].filter(Boolean).join(' ');
  if (months >= 1 && n.getUTCDate() === s.getUTCDate()) return long(months);
  if (days >= 60) return long(Math.max(1, Math.round(days / 30.44)));
  return days % 7 ? plural(days, 'day') : plural(days / 7, 'week');
}

/* Returns { error } or { details, issuedAt }. */
function clean(body) {
  const b = body || {}, s = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n) || null;
  const d = { designation: s(b.designation, 80), department: s(b.department, 80), startOn: day(b.startOn), endOn: day(b.endOn) };
  if (d.startOn && d.endOn && d.endOn < d.startOn) return { error: 'dates' };
  d.duration = s(b.duration, 40) || duration(d.startOn, d.endOn) || null;
  const on = day(b.issuedOn);
  /* Noon in India, so the printed day is right in any server time zone near it. */
  return { details: d, issuedAt: on ? new Date(on + 'T06:30:00Z') : null };
}

const detailsOf = async issueId => { const r = await CertificateDetail.findOne({ where: { issueId } }); return r ? r.get({ plain: true }) : null; };
async function saveDetails(issueId, details) {
  const any = Object.values(details).some(Boolean), row = await CertificateDetail.findOne({ where: { issueId } });
  if (row) return any ? row.update(details) : row.destroy();
  return any ? CertificateDetail.create({ issueId, ...details }) : null;
}
const styleOf = async certificateId => { const s = await CertificateStyle.findOne({ where: { certificateId } }); return s ? s.template : 'navy'; };

/* Draw an issued certificate. `issue` must carry its certificate. */
async function print(res, issue, user) {
  const [details, template] = await Promise.all([detailsOf(issue.id), styleOf(issue.certificateId)]);
  await certificatePdf(res, issue.certificate, issue, user, template, false, details);
}

module.exports = { DEPARTMENTS, DESIGNATIONS, duration, clean, detailsOf, saveDetails, styleOf, print };

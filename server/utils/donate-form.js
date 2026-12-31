/* What the donation form needs, for the guest page and the member page alike. */
'use strict';
const config = require('../config');
const { FormConfig, SiteContent } = require('../models');

async function donateForm(query = {}) {
  let extraFields = [];
  try { const f = await FormConfig.findOne({ where: { formKey: 'donation' } }); extraFields = f ? f.fields : []; } catch (e) {}
  // A link may carry ?amount= and ?category=, so that they arrive filled in. Both are validated: an out-of-range amount or
  // an unknown category is simply ignored rather than trusted into the form.
  const amt = parseInt(query.amount, 10);
  const preset = {
    amount: Number.isFinite(amt) && amt > 0 && amt <= 10000000 ? amt : '',
    category: config.donationCategories.includes(query.category) ? query.category : ''
  };
  // The bank details and programme photographs are the ones of the home page.
  let home = {};
  try { home = (await require('../cms').valuesForPage(SiteContent, 'index')).values; } catch (e) { console.error('Home page texts not read:', e.message); }
  const photos = {};
  for (const k of ['skilling', 'livelihoods', 'education', 'health', 'environment']) photos[k] = (home[`index.photo.${k}`] || {}).src;
  return {
    extraFields, preset, photos, link: null,
    bank: [1, 2, 3, 4].map(n => home[`index.dd.${n}`] || ''),
    categories: config.donationCategories,
    payClosed: require('./razorpay').closed(),
    presets: config.donationPresets,
    blurbs: config.donationCategoryBlurbs || {},
    impact: config.donationImpact || {},
    org: config.org
  };
}
module.exports = { donateForm };

module.exports = {
  org: {
    name: 'True Kind Foundation',
    email: 'info@truekindfoundation.org',
    phone: '+91 73700 67005',
    address: 'Plot No 221-245, NH-16, Gelpur, Gopabandhupur, Bhadrak, Odisha - 756181',
    regNo: '40232603192',
    darpan: 'OR/2026/1126881',
    pan: 'AAFTT5651D'
  },
  // Membership plans (paise). Annual is the recommended plan.
  //
  // `label` is the sales wording, for the plan selector on the payment form.
  // `name` is what the plan IS, for tables, receipts and PDFs — a receipt that
  // reads "Annual (recommended)" is a receipt with marketing on it.
  plans: {
    monthly: { name: 'Monthly', label: 'Monthly', amount: 100 * 100, months: 1 },
    annual:  { name: 'Annual', label: 'Annual (recommended)', amount: 1000 * 100, months: 12 }
  },
  // Preset amounts offered as one-tap chips on the donation form. The costs
  // behind them are in donationImpact below.
  donationPresets: [500, 1500, 3000, 6000, 25000],

  donationCategories: [
    'Skill Development', "Women's Empowerment", 'Digital Education',
    'Health & Safety', 'Environment', 'Where it is needed most'
  ],

  /* One line per category, shown on the cause cards of the donation page so the
     donor picks a programme rather than a word off a dropdown. Keyed by the
     exact category string above — a category with no entry here simply renders
     without a description, so adding to the list above can never break the
     page. */
  donationCategoryBlurbs: {
    'Skill Development':       'Trade and digital training that helps young people towards a first job.',
    "Women's Empowerment":     'Savings and business groups for women: training, materials and help to reach buyers.',
    'Digital Education':       'Devices, internet and teaching time for students who do not have them.',
    'Health & Safety':         'Health camps, check-ups, and follow-up care for those who need it.',
    'Environment':             'Tree planting, sorting waste, and bringing ponds and lakes back to life.',
    'Where it is needed most': 'We use it for the programme that needs support the most right now.'
  },

  /* What each preset amount is costed against. INDICATIVE: these
     are budget figures, not a promise
     that one specific donation bought one specific thing. The page says exactly
     that under the chips. A preset with no entry renders as a plain chip. */
  donationImpact: {
    500:   'Learning materials for one participant',
    1500:  'One trainee, one month of skills training',
    3000:  'A week of digital-literacy classes for a batch',
    6000:  'One full community health camp',
    25000: 'Seed support for a women’s enterprise collective'
  }
};

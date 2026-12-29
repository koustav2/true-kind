/* What follows a payment that has been confirmed, however it arrived: the lead
   it came from is closed, the certificate is made and the email goes out.
   Nothing here may ever fail the payment itself, so callers do not wait. */
'use strict';

const { Lead, LeadActivity, DonationMeta } = require('../models');

async function donationPaid(donation) {
  try {
    const meta = await DonationMeta.findOne({ where: { donationId: donation.id } });
    const lead = meta && meta.leadId && await Lead.findByPk(meta.leadId);
    if (lead) {
      await lead.update({ status: 'donated', nextCallOn: null, nextCallAt: null });
      await LeadActivity.create({ leadId: lead.id, kind: 'donation',
        text: `Donated ₹${(donation.amount / 100).toLocaleString('en-IN')}. Receipt ${donation.receiptNo}.` });
    }
  } catch (e) { console.error('Lead update after a donation failed:', e.message); }
  return require('./mailer').sendFor('donation', donation.id);
}

const memberJoined = payment => require('./mailer').sendFor('welcome', payment.id);

/* Fire and forget. */
const later = promise => { promise.catch(e => console.error('After-payment work failed:', e.message)); };

module.exports = { donationPaid, memberJoined, later };

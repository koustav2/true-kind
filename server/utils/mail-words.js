/* Ready-made subjects for the automatic emails, each with a letter that says
   what its subject promises. The first of each kind is the starting text.
   Words in {braces} are filled in for each person. */
'use strict';

const D = 'With gratitude,\nOffice of True Kind Foundation', M = 'Yours sincerely,\nOffice of True Kind Foundation';

module.exports = {
  donation: [
    { subject: 'Thank you for your donation of {amount}, {name}', heading: 'Thank you for your donation', sign: D,
      message: 'Dear {name},\n\nOn behalf of True Kind Foundation, thank you for your donation of {amount} towards {programme}. We received it on {date}.\n\nYour official receipt and a certificate of appreciation are attached to this email. Please keep the receipt with your records.\n\nIf you would like to know how the work you support is going, reply to this email and our office will answer you.\n\nWe are grateful for your trust in us.' },
    { subject: 'Official receipt for your donation: {receipt}', heading: 'Your donation receipt', sign: M,
      message: 'Dear {name},\n\nThis email confirms that True Kind Foundation received your donation of {amount} towards {programme} on {date}.\n\nThe official receipt, number {receipt}, is attached as a PDF. To check that it is genuine, scan the QR code printed on it or enter its number on the verification page of our website.\n\nIf your name or any other detail on the receipt is not correct, please reply to this email and we will correct it.\n\nThank you for supporting our work.' },
    { subject: 'Your kindness has reached us, {name}', heading: 'Your kindness has reached us', sign: D,
      message: 'Dear {name},\n\nYour gift of {amount} arrived on {date}. It goes towards {programme}, and it helps our team and volunteers to carry on with this work.\n\nWe have attached your receipt and a certificate of appreciation with your name on it.\n\nYou are welcome to visit us, meet the people behind the work or join us as a volunteer. Just reply to this email.\n\nThank you for standing with us.' }
  ],
  welcome: [
    { subject: 'Welcome to True Kind Foundation, {name}', heading: 'Welcome to True Kind Foundation', sign: M,
      message: 'Dear {name},\n\nWe are pleased to welcome you as a member of True Kind Foundation. Your Member ID is {memberid}, and your membership is valid until {validtill}.\n\nYour welcome letter, ID card and fee receipt are attached to this email. Please quote your Member ID whenever you write to us.\n\nYou can sign in on our website at any time to see your certificates, donations and notices.\n\nWe look forward to working with you.' },
    { subject: 'Your membership is confirmed: {memberid}', heading: 'Your membership is confirmed', sign: M,
      message: 'Dear {name},\n\nThis email confirms your membership of True Kind Foundation. We have received your fee of {amount} for the {plan} plan.\n\nYour Member ID is {memberid}. Your membership is valid until {validtill}.\n\nThe fee receipt, your ID card and your welcome letter are attached. If any detail in them is not correct, please reply to this email and we will correct it.' },
    { subject: 'Your member ID card from True Kind Foundation', heading: 'Your member ID card', sign: M,
      message: 'Dear {name},\n\nYour ID card as a member of True Kind Foundation is attached to this email, together with your welcome letter and fee receipt.\n\nPlease print the card or keep it on your phone, and carry it when you take part in our work. Anyone can scan its QR code to confirm that you are a member.\n\nThe card is valid until {validtill}. If you lose it, sign in on our website with your account and download it again.' }
  ],
  certificate: [
    { subject: 'Your {certificate} from True Kind Foundation', heading: 'Your certificate is here', sign: M,
      message: 'Dear {name},\n\nTrue Kind Foundation is pleased to present you with the {certificate}. It was issued on {date} and is attached to this email as a PDF.\n\nThe certificate carries its own number, {serial}, and a QR code. Anyone you show it to can scan the code to confirm that it is genuine.\n\nPlease check the spelling of your name. If anything needs to be corrected, reply to this email.\n\nThank you for your work with us.' },
    { subject: 'Congratulations on your {certificate}, {name}', heading: 'Congratulations, {name}', sign: M,
      message: 'Dear {name},\n\nCongratulations. You have been awarded the {certificate} by True Kind Foundation.\n\nWe thank you for the time and care you have given. Your certificate is attached to this email, ready to print or to share.\n\nWe wish you every success and hope to go on working with you.' },
    { subject: 'Certificate issued: {serial}', heading: 'Certificate issued', sign: M,
      message: 'Dear {name},\n\nThis is to inform you that True Kind Foundation has issued the {certificate} in your name on {date}. The certificate number is {serial}.\n\nThe certificate is attached as a PDF. An employer or institution can confirm it at any time by scanning its QR code or by entering the number on the verification page of our website.\n\nPlease keep this email for your records.' }
  ]
};

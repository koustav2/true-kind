/* What a caller says, in the three languages of the Foundation's donors, and
   the WhatsApp message in the same language. The admin can rewrite the spoken
   words under Leads, Facebook and Instagram; {name} and {source} are filled in.

   The Hindi and Odia are written so that a caller of any gender can read them
   out as they stand. */
'use strict';

const { linkMessage } = require('./share-words');

const LANGS = [
  { key: 'en', label: 'English', field: 'script', site: 'our website',
    script: `Namaste, am I speaking with {name}?

I am calling from True Kind Foundation. You filled in our form on {source}. Thank you for your interest.

We work on skill training, women's empowerment, digital education, health and the environment. Which of these matters most to you?

Would you like to support it with a donation today? I can send you a payment link on WhatsApp now. You will get the receipt and a certificate by email.`,
    hello: 'Namaste {name}, this is True Kind Foundation.' },
  { key: 'hi', label: 'हिन्दी', name: 'Hindi', field: 'scriptHi', site: 'हमारी वेबसाइट',
    script: `नमस्ते, क्या मेरी बात {name} जी से हो रही है?

यह कॉल ट्रू काइंड फाउंडेशन की ओर से है। आपने {source} पर हमारा फ़ॉर्म भरा था। आपकी रुचि के लिए धन्यवाद।

हम कौशल प्रशिक्षण, महिला सशक्तिकरण, डिजिटल शिक्षा, स्वास्थ्य और पर्यावरण पर काम करते हैं। इनमें से आपके लिए सबसे महत्वपूर्ण क्या है?

क्या आप आज दान देकर इसमें सहयोग करना चाहेंगे? भुगतान का लिंक अभी आपके WhatsApp पर भेजा जा सकता है। रसीद और प्रमाणपत्र आपको ईमेल से मिलेंगे।`,
    hello: 'नमस्ते {name}, यह संदेश True Kind Foundation की ओर से है।' },
  { key: 'or', label: 'ଓଡ଼ିଆ', name: 'Odia', field: 'scriptOr', site: 'ଆମ ୱେବସାଇଟ',
    script: `ନମସ୍କାର, ମୁଁ {name}ଙ୍କ ସହ କଥା ହେଉଛି କି?

ମୁଁ ଟ୍ରୁ କାଇଣ୍ଡ ଫାଉଣ୍ଡେସନରୁ କହୁଛି। ଆପଣ {source}ରେ ଆମର ଫର୍ମ ପୂରଣ କରିଥିଲେ। ଆପଣଙ୍କ ଆଗ୍ରହ ପାଇଁ ଧନ୍ୟବାଦ।

ଆମେ ଦକ୍ଷତା ତାଲିମ, ମହିଳା ସଶକ୍ତିକରଣ, ଡିଜିଟାଲ ଶିକ୍ଷା, ସ୍ୱାସ୍ଥ୍ୟ ଓ ପରିବେଶ କ୍ଷେତ୍ରରେ କାମ କରୁ। ଏଥିମଧ୍ୟରୁ କେଉଁଟି ଆପଣଙ୍କ ପାଇଁ ସବୁଠାରୁ ଗୁରୁତ୍ୱପୂର୍ଣ୍ଣ?

ଆପଣ ଆଜି ଦାନ ଦେଇ ଏଥିରେ ସହଯୋଗ କରିବାକୁ ଚାହିଁବେ କି? ମୁଁ ଏବେ ଆପଣଙ୍କୁ WhatsAppରେ ପେମେଣ୍ଟ ଲିଙ୍କ ପଠାଇପାରିବି। ରସିଦ ଓ ପ୍ରମାଣପତ୍ର ଆପଣଙ୍କୁ ଇମେଲରେ ମିଳିବ।`,
    hello: 'ନମସ୍କାର {name}, ଏହା True Kind Foundation ତରଫରୁ ଏକ ବାର୍ତ୍ତା।' }
];

/* Somebody who wrote on WhatsApp filled in no form. */
const WROTE = {
  en: ['You filled in our form on {source}.', 'You wrote to us on WhatsApp.'],
  hi: ['आपने {source} पर हमारा फ़ॉर्म भरा था।', 'आपने हमें WhatsApp पर संदेश भेजा था।'],
  or: ['ଆପଣ {source}ରେ ଆମର ଫର୍ମ ପୂରଣ କରିଥିଲେ।', 'ଆପଣ ଆମକୁ WhatsAppରେ ବାର୍ତ୍ତା ପଠାଇଥିଲେ।']
};
const fill = (text, v) => text.replace(/\{(name|source|url)\}/g, (m, k) => (v[k] === undefined ? m : v[k]));

/* The words for one lead in every language. `saved` is the 'meta' setting,
   `link` the donation link to send, if there is one. */
function wordsFor(lead, sourceName, saved, link, url) {
  return LANGS.map(g => {
    const v = { name: lead.name, source: sourceName || g.site, url };
    return { key: g.key, label: g.label, script: fill(lead.source === 'whatsapp' ? (saved[g.field] || g.script).replace(...WROTE[g.key]) : saved[g.field] || g.script, v),
      whatsapp: link ? linkMessage(link, url, g.key, lead.name).long : fill(g.hello, v) };
  });
}

module.exports = { LANGS, wordsFor };

/* The message that goes out with a donation link: long for WhatsApp, short for
   an SMS. *Stars* make bold words in WhatsApp. No figure or result is claimed
   here that the office did not type itself. */
'use strict';

const rupees = p => '₹' + (p / 100).toLocaleString('en-IN');
const T = {
  en: {
    label: 'English', hi: n => `🙏 *Namaste${n ? ' ' + n : ''}!*`,
    ask: a => a ? `A gift of *${a}* helps this work go on. Any other amount helps too.` : 'A gift of any amount helps this work go on.',
    go: '👉 *Donate here in one minute:*', safe: '✅ Pay by UPI, card or net banking\n✅ Receipt for every donation',
    until: d => `⏳ Open until *${d}*`, pass: 'Please send this on to your family and friends too. Thank you! 💜', by: '*True Kind Foundation*\n_Together, We Can_',
    sms: (t, a, u) => `Namaste! True Kind Foundation asks for your support: ${t}.${a ? ` ${a} or any amount helps.` : ' Any amount helps.'} Donate: ${u}`,
    thanks: 'Thank you for speaking with us.', locale: 'en-IN'
  },
  hi: {
    label: 'हिन्दी', hi: n => `🙏 *नमस्ते${n ? ' ' + n + ' जी' : ''}!*`,
    ask: a => a ? `आपका *${a}* का सहयोग इस काम को आगे बढ़ाएगा। आप कोई भी राशि दे सकते हैं।` : 'आपकी दी हुई कोई भी राशि इस काम को आगे बढ़ाएगी।',
    go: '👉 *एक मिनट में यहाँ दान करें:*', safe: '✅ UPI, कार्ड या नेट बैंकिंग से भुगतान\n✅ हर दान की रसीद',
    until: d => `⏳ अंतिम तारीख: *${d}*`, pass: 'कृपया यह संदेश अपने परिवार और मित्रों को भी भेजें। धन्यवाद! 💜', by: '*True Kind Foundation*\n_Together, We Can_',
    sms: (t, a, u) => `नमस्ते! True Kind Foundation को आपका सहयोग चाहिए: ${t}. ${a ? a + ' या ' : ''}कोई भी राशि दें: ${u}`,
    thanks: 'हमसे बात करने के लिए धन्यवाद।', locale: 'hi-IN'
  },
  or: {
    label: 'ଓଡ଼ିଆ', hi: n => `🙏 *ନମସ୍କାର${n ? ' ' + n : ''}!*`,
    ask: a => a ? `ଆପଣଙ୍କ *${a}* ସହଯୋଗ ଏହି କାମକୁ ଆଗକୁ ନେବ। ଆପଣ ଯେକୌଣସି ରାଶି ଦେଇପାରିବେ।` : 'ଆପଣଙ୍କ ଯେକୌଣସି ରାଶିର ସହଯୋଗ ଏହି କାମକୁ ଆଗକୁ ନେବ।',
    go: '👉 *ଏଠାରେ ଏକ ମିନିଟରେ ଦାନ କରନ୍ତୁ:*', safe: '✅ UPI, କାର୍ଡ କିମ୍ବା ନେଟ ବ୍ୟାଙ୍କିଂରେ ପେମେଣ୍ଟ\n✅ ପ୍ରତ୍ୟେକ ଦାନର ରସିଦ',
    until: d => `⏳ ଶେଷ ତାରିଖ: *${d}*`, pass: 'ଦୟାକରି ଏହି ବାର୍ତ୍ତା ଆପଣଙ୍କ ପରିବାର ଓ ବନ୍ଧୁଙ୍କୁ ମଧ୍ୟ ପଠାନ୍ତୁ। ଧନ୍ୟବାଦ! 💜', by: '*True Kind Foundation*\n_Together, We Can_',
    sms: (t, a, u) => `ନମସ୍କାର! True Kind Foundationକୁ ଆପଣଙ୍କ ସହଯୋଗ ଦରକାର: ${t}. ${a ? a + ' କିମ୍ବା ' : ''}ଯେକୌଣସି ରାଶି ଦିଅନ୍ତୁ: ${u}`,
    thanks: 'ଆମ ସହ କଥା ହୋଇଥିବାରୁ ଧନ୍ୟବାଦ।', locale: 'en-IN'
  }
};
/* A star typed in a title would break the bold. */
const plain = s => String(s || '').replace(/[*_~`]/g, '').trim();

function linkMessage(link, url, lang, name) {
  const t = T[lang], a = link.amount ? rupees(link.amount) : '';
  const day = link.lastDay && new Date(link.lastDay + 'T12:00:00').toLocaleDateString(t.locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const long = [t.hi(plain(name)), name ? t.thanks : `*${plain(link.title)}*`, plain(link.message), t.ask(a), t.go + '\n' + url,
    [t.safe, day && t.until(day)].filter(Boolean).join('\n'), name ? '' : t.pass, t.by].filter(Boolean).join('\n\n');
  return { long, sms: t.sms(plain(link.title), a, url) };
}
const LANGS = Object.keys(T).map(key => ({ key, label: T[key].label }));
const allMessages = (link, url) => Object.fromEntries(LANGS.map(g => [g.key, linkMessage(link, url, g.key)]));

module.exports = { LANGS, linkMessage, allMessages };

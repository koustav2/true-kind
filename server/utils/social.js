/* The social links in the website footer. Kept in AppSetting under "social".
   Until somebody saves the page once, the links the website shipped with apply.
   The coloured logos are CSS, chosen by the start of the label. */
'use strict';
const settings = require('./settings');

const SITES = [
  { key: 'whatsapp', name: 'WhatsApp', label: 'WhatsApp channel', hosts: ['whatsapp.com', 'wa.me'], hint: 'Your channel link, or a phone number to open a chat', first: 'https://whatsapp.com/channel/0029Vb5kwfCAYlUOP1Euzb3f' },
  { key: 'facebook', name: 'Facebook', hosts: ['facebook.com', 'fb.com', 'fb.me'], hint: 'www.facebook.com/yourpage', first: 'https://www.facebook.com/share/1FnwpwKvyi/?mibextid=wwXIfr' },
  { key: 'instagram', name: 'Instagram', hosts: ['instagram.com'], hint: 'www.instagram.com/yourname', first: 'https://www.instagram.com/true_kind_foundation' },
  { key: 'linkedin', name: 'LinkedIn', hosts: ['linkedin.com', 'lnkd.in'], hint: 'www.linkedin.com/company/yourname', first: 'https://www.linkedin.com/company/true-kind-foundation/' },
  { key: 'youtube', name: 'YouTube', hosts: ['youtube.com', 'youtu.be'], hint: 'www.youtube.com/@yourchannel' },
  { key: 'x', name: 'X', label: 'X (Twitter)', hosts: ['x.com', 'twitter.com'], hint: 'x.com/yourname' },
  { key: 'telegram', name: 'Telegram', hosts: ['t.me', 'telegram.me'], hint: 't.me/yourchannel' },
  { key: 'threads', name: 'Threads', hosts: ['threads.net', 'threads.com'], hint: 'www.threads.com/@yourname' }
];

/* '' when empty, null when it is not a link to that site. */
function tidy(site, raw) {
  const v = String(raw == null ? '' : raw).trim().slice(0, 500);
  if (!v) return '';
  if (site.key === 'whatsapp' && /^\+?[\d\s()-]{10,20}$/.test(v)) {
    const d = v.replace(/\D/g, '').replace(/^0+/, '');
    return d.length < 10 ? null : 'https://wa.me/' + (d.length === 10 ? '91' + d : d);
  }
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v);
    const ok = /^https?:$/.test(u.protocol) && !u.username && site.hosts.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
    return ok ? u.href : null;
  } catch (e) { return null; }
}

function all() {
  const saved = settings.get('social').links;
  return SITES.map(s => {
    const row = saved ? saved[s.key] || {} : { url: s.first, show: true };
    return { ...s, url: row.url || '', show: row.show !== false };
  });
}
const shown = () => all().filter(s => s.url && s.show).map(s => ({ name: s.label || s.name, url: s.url }));
const save = links => settings.set('social', { links });

module.exports = { SITES, tidy, all, shown, save };

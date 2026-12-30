/* ==========================================================================
   Moving and hiding whole sections of a page.

   Only the home page has blocks for now. Each block is an element carrying
   data-block="<key>" in the HTML, plus the editor groups whose fields it holds.
   The saved layout is one SiteContent row, `layout:<page>`, so no table changes.
   With no row the page is exactly what the HTML says.

   `fixed`  the top banner: it holds the page's main heading, so it stays first
            and cannot be hidden.
   `inside` sits within another block: it can be hidden, but not moved.
   ========================================================================== */
'use strict';

const BLOCKS = {
  index: [
    { key: 'hero', name: 'Top banner', fixed: true, groups: ['Top of the page', 'Photo slider', 'Video'] },
    { key: 'numbers', name: 'Impact numbers', inside: 'hero', groups: ['Impact numbers'] },
    { key: 'who', name: 'Who we are', groups: ['Who we are'] },
    { key: 'board', name: 'Board numbers', groups: ['Where the effort goes', 'Programme completion',
      'In a job or self-employed', 'Funds reaching programmes', 'Would recommend us'] },
    { key: 'work', name: 'Our programmes', groups: ['Our work', 'Skill Development & Employment', "Women's Empowerment",
      'Digital Education Access', 'Health & Safety Camps', 'Environmental Sustainability'] },
    { key: 'partners', name: 'Our partners', groups: ['Our partners'] },
    { key: 'how', name: 'How we work', groups: ['How we work'] },
    { key: 'places', name: 'Map of India', groups: ['Our footprint'] },
    { key: 'voices', name: 'Voices', groups: ['Voices'] },
    { key: 'donate', name: 'Donate box', groups: ['Donate box'] }
  ]
};

const rowKey = page => 'layout:' + page;
const list = v => String(v == null ? '' : v).split(',').map(s => s.trim()).filter(Boolean);

/* Whatever came in, return a complete, valid layout: every movable block once,
   nothing unknown, nothing fixed hidden. */
function clean(page, raw) {
  const blocks = BLOCKS[page] || [];
  const movable = blocks.filter(b => !b.fixed && !b.inside).map(b => b.key);
  const wanted = [...new Set([].concat((raw && raw.order) || []))].filter(k => movable.includes(k));
  /* A section added to the site later goes after the one it follows in the HTML,
     not to the end of an order saved before it existed. */
  if (wanted.length === movable.length - 1) movable.forEach((k, i) => { if (!wanted.includes(k)) wanted.splice(i ? wanted.indexOf(movable[i - 1]) + 1 : 0, 0, k); });
  const mayHide = blocks.filter(b => !b.fixed).map(b => b.key);
  return {
    order: wanted.concat(movable.filter(k => !wanted.includes(k))),
    hidden: mayHide.filter(k => [].concat((raw && raw.hidden) || []).includes(k))
  };
}

async function read(SiteContent, page) {
  if (!BLOCKS[page]) return null;
  const row = await SiteContent.findOne({ where: { key: rowKey(page) } });
  return clean(page, row && row.data);
}

/* `raw` is the form's layout[order] / layout[hidden], comma separated.
   Returns whether anything changed. */
async function save(SiteContent, page, raw) {
  if (!BLOCKS[page] || !raw || typeof raw !== 'object') return false;
  const next = clean(page, { order: list(raw.order), hidden: list(raw.hidden) });
  if (JSON.stringify(next) === JSON.stringify(await read(SiteContent, page))) return false;
  const [row] = await SiteContent.findOrCreate({ where: { key: rowKey(page) }, defaults: { data: next } });
  row.data = next;
  await row.save();
  return true;
}

/* What the editor lists down its left side: the blocks, in their saved order,
   with any group that belongs to no block (page title, older fields) after. */
function itemsFor(page, groups, layout) {
  const at = name => groups.findIndex(g => g.name === name);
  const blocks = BLOCKS[page];
  if (!blocks) return groups.map((g, i) => ({ key: 'g' + i, name: g.short, groups: [i] }));
  const pos = b => b.fixed ? -2 : b.inside ? -1 : layout.order.indexOf(b.key);
  const items = blocks.slice().sort((a, b) => pos(a) - pos(b)).map(b => ({
    key: b.key, name: b.name, groups: b.groups.map(at).filter(i => i > -1),
    block: true, movable: !b.fixed && !b.inside, hideable: !b.fixed, hidden: layout.hidden.includes(b.key)
  }));
  const used = new Set(items.flatMap(i => i.groups));
  groups.forEach((g, i) => { if (!used.has(i)) items.push({ key: 'g' + i, name: g.short, groups: [i] }); });
  return items;
}

module.exports = { BLOCKS, clean, read, save, itemsFor };

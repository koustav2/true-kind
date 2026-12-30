/* The header and footer of the public website, for a page the server draws
   itself. They are read from index.html, so there is one copy to look after.
   The links there are relative, and this page has another address. */
'use strict';
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'index.html');

function shell() {
  const html = fs.readFileSync(FILE, 'utf8');
  const part = (from, to) => {
    const a = html.indexOf(from), b = html.indexOf(to, a);
    return a < 0 || b < 0 ? '' : html.slice(a, b + to.length)
      .replace(/\b(href|src)="(?!https?:|\/|#|mailto:|tel:)/g, '$1="/')
      .replace(' class="on" aria-current="page"', '');
  };
  return { header: part('<div class="top">', '</header>'), footer: part('<footer', '</footer>') };
}
module.exports = { shell };

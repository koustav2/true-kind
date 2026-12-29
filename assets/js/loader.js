/* True Kind Foundation: page loader.
   Self-contained: one <script src=".../assets/js/loader.js"> in <head> is all a
   page needs. The logo sits in a white disc with four brand-coloured arcs
   turning round it.

   - First page of a visit: shown straight away, for at least MIN ms.
   - Later pages: shown only if the page takes longer than WAIT ms, so quick
     pages do not flash.
   - Links that open a new tab or fetch a file (PDF, CSV) never show it, because
     the page underneath does not go away and nothing would hide it again. */
(function () {
  'use strict';
  if (window.TKLoader) return;

  var MIN = 650, WAIT = 180, GIVE_UP = 12000;
  var src = (document.currentScript && document.currentScript.src) || '/assets/js/loader.js';
  var logo = src.replace(/js\/loader\.js.*$/, 'img/logo-icon.png');
  var framed = window.self !== window.top;
  var el, shownAt = 0, waitTimer, stopTimer, hideTimer;

  var css =
    '#tk-loader{position:fixed;inset:0;z-index:2147483000;display:grid;place-content:center;justify-items:center;gap:20px;' +
    'background:rgba(255,255,255,.94);opacity:0;visibility:hidden;transition:opacity .25s,visibility .25s}' +
    '#tk-loader.on{opacity:1;visibility:visible}' +
    '#tk-loader .tk-ring{position:relative;width:176px;height:176px}' +
    '#tk-loader svg{position:absolute;inset:0;width:100%;height:100%;animation:tk-turn 1.5s linear infinite}' +
    '#tk-loader svg.tk-dots{animation:tk-turn 4.5s linear infinite reverse}' +
    '#tk-loader .tk-disc{position:absolute;inset:27px;border-radius:50%;background:#fff;display:grid;place-items:center;' +
    'box-shadow:0 6px 22px rgba(60,35,100,.18)}' +
    '#tk-loader img{width:82px;height:auto;display:block}' +
    '#tk-loader p{margin:0;font:600 17px/1.2 "Work Sans",system-ui,sans-serif;color:#4a2a78}' +
    '#tk-loader p i{font-style:normal;animation:tk-blink 1.2s infinite}' +
    '#tk-loader p i:nth-child(2){animation-delay:.2s}#tk-loader p i:nth-child(3){animation-delay:.4s}' +
    '@keyframes tk-turn{to{transform:rotate(360deg)}}@keyframes tk-blink{0%,100%{opacity:.2}50%{opacity:1}}' +
    '@media (prefers-reduced-motion:reduce){#tk-loader svg{animation:none}#tk-loader p i{animation:none}}' +
    '@media print{#tk-loader{display:none}}';

  var COLOURS = ['#0392D4', '#7D4AB1', '#59B306', '#DF3548'];

  function build() {
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    var round = 2 * Math.PI * 72, arc = round / 4 - 22;
    var arcs = COLOURS.map(function (c, i) {
      return '<circle cx="88" cy="88" r="72" fill="none" stroke="' + c + '" stroke-width="9" stroke-linecap="round" ' +
        'stroke-dasharray="' + arc + ' ' + (round - arc) + '" transform="rotate(' + (i * 90) + ' 88 88)"/>';
    }).join('');
    var dots = COLOURS.map(function (c, i) {
      return '<circle cx="88" cy="4.5" r="4.5" fill="' + c + '" transform="rotate(' + (i * 90 + 45) + ' 88 88)"/>';
    }).join('');
    el = document.createElement('div');
    el.id = 'tk-loader';
    el.setAttribute('role', 'status');
    el.innerHTML = '<div class="tk-ring"><svg viewBox="0 0 176 176" aria-hidden="true">' + arcs + '</svg>' +
      '<svg class="tk-dots" viewBox="0 0 176 176" aria-hidden="true">' + dots + '</svg>' +
      '<div class="tk-disc"><img src="' + logo + '" alt="" width="82" height="82"></div></div>' +
      '<p>Loading<i>.</i><i>.</i><i>.</i></p>';
    // On <html>, not <body>: <body> does not exist yet when this runs in <head>.
    document.documentElement.appendChild(el);
  }

  function show() {
    if (!el) build();
    clearTimeout(hideTimer);
    clearTimeout(stopTimer);
    shownAt = Date.now();
    el.classList.add('on');
    stopTimer = setTimeout(hide, GIVE_UP);
  }

  function hide() {
    clearTimeout(waitTimer);
    clearTimeout(stopTimer);
    if (el) el.classList.remove('on');
  }

  window.TKLoader = { show: show, hide: hide };
  if (framed) return; // the website editor shows pages in a frame

  /* ---- this page loading ---- */
  var first = true;
  try {
    first = !sessionStorage.getItem('tk-seen');
    sessionStorage.setItem('tk-seen', '1');
  } catch (e) { /* storage blocked: treat every page as the first */ }

  if (document.readyState !== 'complete') {
    if (first) show();
    else waitTimer = setTimeout(show, WAIT);
  }
  // The page is readable once parsed; do not hold it back for photos and video.
  function ready() {
    clearTimeout(waitTimer);
    hideTimer = setTimeout(hide, first ? Math.max(0, MIN - (Date.now() - shownAt)) : 0);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
  // Coming back with the Back button restores the page as it was left.
  window.addEventListener('pageshow', function (e) { if (e.persisted) hide(); });

  /* ---- leaving for the next page ---- */
  var FILE = /\.(pdf|csv|xlsx?|zip|jpe?g|png|webp|mp4)$|\/(pdf|csv|export|download)(\/|$)/i;

  function leaving() {
    clearTimeout(waitTimer);
    waitTimer = setTimeout(show, WAIT);
  }

  document.addEventListener('click', function (e) {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
    var to;
    try { to = new URL(a.href, location.href); } catch (err) { return; }
    if (to.origin !== location.origin || FILE.test(to.pathname)) return;
    if (to.hash && to.pathname === location.pathname && to.search === location.search) return;
    // After the page's own handlers have had their say.
    setTimeout(function () { if (!e.defaultPrevented) leaving(); }, 0);
  });

  document.addEventListener('submit', function (e) {
    var f = e.target, b = e.submitter;
    var target = (b && b.getAttribute('formtarget')) || f.getAttribute('target');
    var action = (b && b.getAttribute('formaction')) || f.getAttribute('action') || location.href;
    if (target && target !== '_self') return;
    try { if (FILE.test(new URL(action, location.href).pathname)) return; } catch (err) { return; }
    setTimeout(function () { if (!e.defaultPrevented) leaving(); }, 0);
  });
})();

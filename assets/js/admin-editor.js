/* ==========================================================================
   The website editor: sections on the left, the real page in the middle, the
   fields of the chosen section on the right.

   It sits on top of an ordinary form (views/admin/cms-page.ejs). Publish is
   that form's submit button, so if this script fails, every field is still on
   screen and still saves.

   The preview is the real page in a frame. Unsaved values go in through
   window.TKCms (assets/js/cms.js), the same code that shows saved values to
   visitors, so what you see is what publishing gives.
   ========================================================================== */
(function () {
  'use strict';
  var $ = function (i) { return document.getElementById(i); };
  var form = $('cmsForm'), frame = $('edFrame');
  var data = JSON.parse($('edData').textContent), META = data.meta;
  var list = $('edItems'), stage = $('edStage'), box = $('edFrameBox'), grid = form.querySelector('.ed-grid');
  var order = $('layOrder'), hidden = $('layHidden');
  var groups = [].slice.call(form.querySelectorAll('[data-group]'));
  var controls = [].slice.call(form.elements).filter(function (e) { return e.name && e.name !== '_csrf'; });
  var KEY = 'ed:' + data.page, phone = false, selected = null, ready = false, file = null, sending = false;

  form.classList.add('ed-on');
  [form.querySelector('.ed-seg'), $('edBig'), $('edUndo'), $('edDiscard'), form.querySelector('.ed-list'), stage, $('edTitle')]
    .forEach(function (e) { e.hidden = false; });

  /* ---- values, undo, "not published" ------------------------------------ */
  function snap() { return controls.map(function (e) { return e.value; }); }
  var published = snap(), last = snap(), undo = [], lastField = null;
  function idOf(el) { return el.name.replace(/\[.*$/, ''); }

  function changedIds(a, b) {
    var ids = {};
    a.forEach(function (v, i) { if (v !== b[i]) ids[idOf(controls[i])] = 1; });
    return Object.keys(ids);
  }

  /* Call after any change. Typing in one box is a single undo step. */
  function note(id, typing) {
    var now = snap();
    if (!changedIds(last, now).length) return;
    if (!typing || id !== lastField) { undo.push(last); if (undo.length > 80) undo.shift(); }
    lastField = typing ? id : null;
    last = now;
    push([id]);
    status();
  }

  function restore(values) {
    var ids = changedIds(snap(), values);
    controls.forEach(function (e, i) { e.value = values[i]; });
    last = values.slice(); lastField = null;
    ids.forEach(refresh);
    push(ids);
    status();
  }

  function status() {
    var n = changedIds(published, last).length;
    $('edState').textContent = n ? n + (n === 1 ? ' change' : ' changes') + ' not published' : 'Everything is published';
    $('edPublish').disabled = $('edDiscard').disabled = !n && !data.error;
    $('edUndo').disabled = !undo.length;
  }

  /* Redraw the parts of a field that are not form boxes (picture, video tabs). */
  function refresh(id) {
    if (id === 'layout') return drawLayout();
    var src = $(id + '_src'), t = META[id] && META[id].t;
    if (t === 'image') {
      var url = src.value.replace(/^assets/, '/assets');
      $(id + '_prev').hidden = !url; $(id + '_none').hidden = !!url;
      if (url) $(id + '_prev').src = url;
      $(id + '_thumb').classList.toggle('has-file', !!url);
      form.querySelector('[data-clearimg="' + id + '"]').hidden = !url;
    } else if (t === 'video') {
      var v = form.querySelector('[data-video="' + id + '"]'), mode = $(id + '_mode').value;
      v.querySelectorAll('[data-vmode]').forEach(function (e) { e.classList.toggle('on', e.dataset.vmode === mode); });
      v.querySelectorAll('[data-vpane]').forEach(function (e) { e.hidden = e.dataset.vpane !== mode; });
      $(id + '_srclabel').textContent = src.value || 'Nothing chosen yet';
      v.querySelector('[data-vembedinput]').value = $(id + '_embed').value;
    }
  }

  /* ---- the preview ------------------------------------------------------- */
  function valueOf(id) {
    var t = META[id].t, o = {};
    if (t !== 'image' && t !== 'video') {
      var v = form.elements[id].value;
      return t === 'richtext' ? safeHtml(v) : v;
    }
    controls.forEach(function (e) { var m = e.name.match(/\[(\w+)\]$/); if (m && idOf(e) === id) o[m[1]] = e.value; });
    return o;
  }

  /* The server cleans formatted text when it is saved; the preview shows it
     before that, so clean it here too. */
  function safeHtml(html) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    [].slice.call(doc.body.querySelectorAll('*')).forEach(function (e) {
      if (!/^(A|EM|STRONG|B|I|SPAN|BR|SMALL|SUP|SUB|CODE|ABBR|U|S|MARK|TIME)$/.test(e.tagName)) return e.remove();
      [].slice.call(e.attributes).forEach(function (a) {
        if (a.name !== 'class' && !(a.name === 'href' && /^(https?:|mailto:|tel:|\/|#|[\w.-]+\.html)/i.test(a.value))) e.removeAttribute(a.name);
      });
    });
    return doc.body.innerHTML;
  }

  function page() { return ready && frame.contentWindow && frame.contentWindow.TKCms ? frame.contentDocument : null; }
  function find(id) {
    var doc = page(), m = META[id];
    if (!doc || !m) return null;
    return doc.querySelector('[data-cms="' + id + '"]') || (m.s && doc.body.querySelector(m.s)) || null;
  }

  function push(ids) {
    var doc = page(), fields = {};
    if (!doc) return;
    ids.forEach(function (id) {
      if (id === 'layout') return frame.contentWindow.TKCms.layout(layoutNow());
      if (META[id]) fields[id] = { t: META[id].t, v: valueOf(id), s: META[id].s, a: META[id].a };
    });
    frame.contentWindow.TKCms.apply({ fields: fields });
    ids.forEach(function (id) {
      if (!META[id] || META[id].t !== 'image') return;
      var el = find(id), slide = el && el.closest('.slide');
      if (slide) slide.hidden = !valueOf(id).src;
    });
  }

  function load(name) {
    if (file === name) return;
    file = name; ready = false;
    frame.src = '/' + name;
  }

  frame.addEventListener('load', function () {
    var doc = frame.contentDocument;
    if (!doc || !doc.body) return;
    var style = doc.createElement('style');
    style.textContent = '[data-cms],[data-cms-image],[data-cms-video]{cursor:pointer}' +
      '[data-cms]:hover{outline:2px dashed #0392D4;outline-offset:3px}' +
      '.ed-here{outline:3px solid #0392D4!important;outline-offset:-3px}html{scroll-behavior:auto!important}';
    doc.head.appendChild(style);
    // A click chooses what to edit; it must never leave the page.
    doc.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); choose(e.target); }, true);
    doc.addEventListener('submit', function (e) { e.preventDefault(); }, true);
    var begun = false;
    function begin() {
      if (begun) return;
      begun = true; ready = true;
      // After the page has put its saved words in, add the unpublished ones.
      push(changedIds(published, last));
      mark(true);
    }
    doc.addEventListener('cms:hydrated', begin);
    setTimeout(begin, 1500);
  });

  /* Which field did they click? */
  function choose(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var id = e.getAttribute('data-cms');
      if (!META[id]) id = Object.keys(META).filter(function (k) { return META[k].t !== 'url' && META[k].s && e.matches(META[k].s); })[0];
      if (!id && e.classList.contains('cms-photo-slot')) {
        var img = e.querySelector('[data-cms-image]');
        id = img && META[img.getAttribute('data-cms-image')] && img.getAttribute('data-cms-image');
      }
      if (id) return edit(id);
      var li = e.dataset.block && list.querySelector('[data-item="' + e.dataset.block + '"]');
      if (li) return select(li.dataset.item);
    }
  }

  function edit(id) {
    var g = groups[META[id].g];
    var li = [].filter.call(list.children, function (l) { return l.dataset.groups.split(',').indexOf(String(META[id].g)) > -1; })[0];
    if (li) select(li.dataset.item, true);
    g.open = true;
    var input = $(id);
    if (!input) return;
    var field = input.closest('.cms-field') || input;
    field.scrollIntoView({ block: 'nearest' });
    input.focus({ preventScroll: true });
  }

  /* ---- choosing a section ------------------------------------------------ */
  function select(key, keepPlace) {
    var li = list.querySelector('[data-item="' + key + '"]') || list.firstElementChild;
    selected = li.dataset.item;
    try { sessionStorage.setItem(KEY, selected); } catch (e) {}
    var mine = li.dataset.groups.split(',').filter(Boolean).map(Number);
    [].forEach.call(list.children, function (l) {
      l.classList.toggle('on', l === li);
      if (l === li) l.querySelector('.ed-pick').setAttribute('aria-current', 'true');
      else l.querySelector('.ed-pick').removeAttribute('aria-current');
    });
    groups.forEach(function (g, i) {
      g.hidden = mine.indexOf(i) < 0;
      g.classList.toggle('only', mine.length === 1);
      if (mine.length === 1 && !g.hidden) g.open = true;
    });
    if (mine.length > 1 && !mine.some(function (i) { return groups[i].open; })) groups[mine[0]].open = true;
    $('edTitle').textContent = li.querySelector('.ed-pick').textContent;
    var first = Object.keys(META).filter(function (id) { return META[id].g === mine[0]; })[0];
    load(first ? META[first].file : file || 'index.html');
    mark(!keepPlace);
  }

  function place() {
    var doc = page();
    if (!doc) return null;
    var block = doc.querySelector('[data-block="' + selected + '"]');
    if (block) return block;
    var li = list.querySelector('[data-item="' + selected + '"]'), mine = li.dataset.groups.split(',').map(Number);
    var el = null;
    Object.keys(META).some(function (id) { if (mine.indexOf(META[id].g) > -1) el = find(id); return el; });
    return el && (el.closest('section,header,footer') || el);
  }

  function mark(scroll) {
    var doc = page(), el = place();
    if (!doc) return;
    doc.querySelectorAll('.ed-here').forEach(function (e) { e.classList.remove('ed-here'); });
    if (!el) return;
    el.classList.add('ed-here');
    if (scroll) frame.contentWindow.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + frame.contentWindow.scrollY - 90));
  }

  /* ---- moving and hiding sections ---------------------------------------- */
  function split(v) { return v ? v.split(',') : []; }
  function layoutNow() { return { order: split(order.value), hidden: split(hidden.value) }; }

  function drawLayout() {
    if (!order) return;
    var now = layoutNow(), rows = {};
    [].forEach.call(list.children, function (l) { rows[l.dataset.item] = l; });
    var after = [].filter.call(list.children, function (l) { return !('block' in l.dataset); })[0] || null;
    now.order.forEach(function (k, i) {
      list.insertBefore(rows[k], after);
      rows[k].querySelector('[data-mv="-1"]').disabled = i === 0;
      rows[k].querySelector('[data-mv="1"]').disabled = i === now.order.length - 1;
    });
    Object.keys(rows).forEach(function (k) {
      var off = now.hidden.indexOf(k) > -1, eye = rows[k].querySelector('[data-eye]');
      rows[k].classList.toggle('off', off);
      if (eye) eye.setAttribute('aria-pressed', String(!off));
    });
  }

  list.addEventListener('click', function (e) {
    var b = e.target.closest('button'), li = e.target.closest('li');
    if (!b) return;
    var key = li.dataset.item;
    if (b.classList.contains('ed-pick')) return select(key);
    if (b.dataset.mv) {
      var o = split(order.value), i = o.indexOf(key), to = i + Number(b.dataset.mv);
      o.splice(i, 1); o.splice(to, 0, key);
      order.value = o.join(',');
    } else {
      var h = split(hidden.value), at = h.indexOf(key);
      if (at > -1) h.splice(at, 1); else h.push(key);
      hidden.value = h.join(',');
    }
    drawLayout();
    note('layout');
    select(key);
    (b.disabled ? li.querySelector('.ed-i:enabled') : b).focus();
  });

  /* ---- Desktop and Phone -------------------------------------------------
     The frame is really that many pixels wide, so the page picks its own
     computer or phone layout; then the whole frame is scaled to fit. */
  function size() {
    var W = stage.clientWidth - 24, H = stage.clientHeight - 24;
    var wide = phone ? 390 : 1280, k, w, h;
    if (phone) {
      H -= 48; W -= 18;
      k = Math.min(1, W / wide, H / 640);
      w = wide * k; h = Math.min(H, 844 * k);
    } else { k = W / wide; w = W; h = H; }
    stage.classList.toggle('phone', phone);
    box.style.width = w + 'px'; box.style.height = h + 'px';
    frame.style.width = wide + 'px'; frame.style.height = h / k + 'px';
    frame.style.transform = 'scale(' + k + ')';
  }
  form.querySelector('.ed-seg').addEventListener('click', function (e) {
    var b = e.target.closest('[data-dev]');
    if (!b) return;
    phone = b.dataset.dev === 'phone';
    form.querySelectorAll('[data-dev]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    size();
    setTimeout(function () { mark(true); }, 60);
  });
  $('edBig').addEventListener('click', function () {
    var on = grid.classList.toggle('big');
    this.setAttribute('aria-pressed', String(on));
    size(); mark(true);
  });
  new ResizeObserver(size).observe(stage);

  /* ---- wiring ------------------------------------------------------------ */
  form.addEventListener('input', function (e) { if (e.target.name) note(idOf(e.target), true); });
  document.addEventListener('ed:changed', function (e) { note(e.detail); });
  $('edUndo').addEventListener('click', function () { if (undo.length) restore(undo.pop()); });
  $('edDiscard').addEventListener('click', function () {
    undo.push(last); restore(published);
    $('edState').textContent = 'Changes discarded. Undo brings them back.';
  });
  form.addEventListener('submit', function () { sending = true; });
  window.addEventListener('pageshow', function () { sending = false; });
  window.addEventListener('beforeunload', function (e) {
    if (sending || !changedIds(published, last).length) return;
    e.preventDefault(); e.returnValue = '';
  });

  drawLayout(); size(); status();
  var start = null;
  try { start = sessionStorage.getItem(KEY); } catch (e) {}
  select(start);
  if (data.error && META[data.error]) edit(data.error);
})();

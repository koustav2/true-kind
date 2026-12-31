/* ==========================================================================
   True Kind Foundation — shared behaviour
   ==========================================================================
   Forms post to the True Kind portal API — volunteer registrations and
   contact enquiries land in the portal database and show up in the admin
   (Volunteers / Enquiries tabs).

   The site and the portal are served by the SAME Express server on our own
   VPS, so /api and /portal are always same-origin. There is no second host and
   no external gateway: an earlier build fell back to a separate
   api.truehr.co.in whenever the hostname was unrecognised, which failed
   silently on any host not in its allowlist and made cookie-authenticated
   requests impossible. Every path here is relative, deliberately — nothing in
   this file hardcodes a domain, so moving the site is a DNS change and nothing
   more.

   FORM_ENDPOINT is an optional override — set it to a Formspree-style URL
   and ALL forms post there instead. Leave it "" to use the portal API.
   ========================================================================== */

var FORM_ENDPOINT = "";
var FALLBACK_EMAIL = "info@truekindfoundation.org";

var API_BASE = "/api";

// Which public form posts to which portal endpoint
var API_FORMS = { volunteerForm: "/volunteer", contactForm: "/contact" };

(function () {
  "use strict";

  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ----------------------------------------------------------------------
     Mobile navigation
     ---------------------------------------------------------------------- */
  (function nav() {
    var btn = document.getElementById("menubtn");
    var links = document.getElementById("navlinks");
    if (!btn || !links) return;

    var scrim = document.createElement("div");
    scrim.className = "nav-scrim";
    document.body.appendChild(scrim);

    function setOpen(open) {
      links.classList.toggle("open", open);
      scrim.classList.toggle("show", open);
      document.body.classList.toggle("nav-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        var first = links.querySelector("a");
        if (first) first.focus({ preventScroll: true });
      }
    }

    btn.addEventListener("click", function () {
      setOpen(!links.classList.contains("open"));
    });
    scrim.addEventListener("click", function () { setOpen(false); });
    links.querySelectorAll("a").forEach(function (a) {
      a.addEventListener("click", function () { setOpen(false); });
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && links.classList.contains("open")) {
        setOpen(false);
        btn.focus();
      }
    });
    window.addEventListener("resize", function () {
      if (window.innerWidth > 1180 && links.classList.contains("open")) setOpen(false);
    });
  })();

  /* ----------------------------------------------------------------------
     The photographs in the leaf at the top of the home page take turns. Ten can
     be set in the admin; the ones without a photograph are left out. Their
     headline, line and link are the boxes under the numbers, and a box without
     a headline is not shown.
     ---------------------------------------------------------------------- */
  (function slider() {
    var root = document.querySelector("[data-slider]");
    if (!root) return;
    var slides = [], at = 0, over = false;

    function build() {
      var all = [].slice.call(root.querySelectorAll(".slide"));
      slides = all.filter(function (li) {
        var img = li.querySelector("img.cms-photo");
        return img && img.getAttribute("src") && !img.hidden;
      });
      all.forEach(function (li) { li.hidden = slides.indexOf(li) === -1; });
      show(Math.min(at, Math.max(0, slides.length - 1)));

      document.querySelectorAll(".trio [data-slide]").forEach(function (box) {
        box.hidden = !box.querySelector("h3").textContent.trim();
        var a = box.querySelector("a"), href = (a.getAttribute("href") || "").trim();
        a.hidden = !(a.textContent.trim() && href && href !== "#");
      });
    }
    function show(i) {
      at = i;
      slides.forEach(function (li, n) { li.classList.toggle("on", n === i); });
    }

    root.addEventListener("mouseenter", function () { over = true; });
    root.addEventListener("mouseleave", function () { over = false; });
    document.addEventListener("cms:hydrated", build);
    build();
    if (!reduceMotion) setInterval(function () {
      if (!over && !document.hidden && slides.length > 1) show((at + 1) % slides.length);
    }, 6000);
  })();

  /* Voices: the quotes slide by themselves, one at a time, and go round without
     a jump. They wait while somebody points at, touches or tabs to them, and
     stay still for people who asked for less motion and in the website editor.
     The copies are made when the section comes into view, so they carry the
     admin's own text and photographs. */
  (function voices() {
    var track = document.querySelector(".voice-track");
    if (!track || reduceMotion || window !== window.top || !("IntersectionObserver" in window)) return;
    var cards = [].slice.call(track.children), seen = false, over = false, held = 0, loop = 0;

    function copy(card) {
      var c = card.cloneNode(true);
      c.setAttribute("aria-hidden", "true"); c.classList.add("in"); c.style.transitionDelay = "";
      [c].concat([].slice.call(c.querySelectorAll("*"))).forEach(function (e) {
        ["id", "data-cms", "data-cms-image"].forEach(function (a) { e.removeAttribute(a); });
      });
      return c;
    }
    function start() {
      if (loop || cards.length < 2 || track.scrollWidth <= track.clientWidth + 4) return;
      for (var n = 0; n < 3 && (!n || track.scrollWidth - track.clientWidth < far()); n++) cards.forEach(function (c) { track.appendChild(copy(c)); });
      track.classList.add("runs");
      wait(2500);
      loop = setInterval(step, 250);
    }
    function far() { return track.children.length > cards.length ? track.children[cards.length].offsetLeft - cards[0].offsetLeft : Infinity; }
    function wait(ms) { held = Math.max(held, Date.now() + ms); }
    function step() {
      if (!seen || over || document.hidden || Date.now() < held || track.matches(":focus-visible") || document.body.classList.contains("tkedit")) return;
      var set = far(), wide = track.children[1].offsetLeft - cards[0].offsetLeft;
      if (track.scrollLeft >= set - 2) track.scrollLeft -= set;
      track.scrollTo({ left: (Math.round(track.scrollLeft / wide) + 1) * wide, behavior: "smooth" });
      held = Date.now() + 4000;
    }
    track.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") over = true; });
    track.addEventListener("pointerleave", function () { over = false; wait(1200); });
    ["touchstart", "touchmove", "wheel"].forEach(function (t) { track.addEventListener(t, function () { wait(6000); }, { passive: true }); });
    new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; if (seen) start(); }, { threshold: .25 }).observe(track);
  })();

  /* Our Partners in Change: the logos come from the admin's Partners screen. The
     list is written once for reading; the copies that make the loop are hidden
     from screen readers and from the Tab key. */
  (function partners() {
    var part = document.querySelector(".partners"), box = part && part.querySelector(".pn-window");
    if (!box) return;
    var row = document.createElement("div"), list = [];
    row.className = "pn-row"; box.appendChild(row);

    function set(copy) {
      var ul = document.createElement("ul"); ul.className = "pn-set";
      if (copy) ul.setAttribute("aria-hidden", "true");
      list.forEach(function (p) {
        var li = document.createElement("li"), link = /^https?:\/\//i.test(p.url || ""), card = document.createElement(link ? "a" : "div"), el;
        li.className = "pn-card";
        if (link) { card.href = p.url; card.target = "_blank"; card.rel = "noopener"; if (copy) card.tabIndex = -1; }
        if (p.logo) { el = document.createElement("img"); el.src = p.logo; el.alt = p.name; } else { el = document.createElement("strong"); el.textContent = p.name; }
        card.appendChild(el);
        if (p.kind === "csr") { el = document.createElement("small"); el.textContent = "CSR partner"; card.appendChild(el); }
        li.appendChild(card); ul.appendChild(li);
      });
      return ul;
    }
    function lay() {
      box.classList.remove("runs"); row.textContent = ""; row.appendChild(set());
      var far = row.firstChild.offsetWidth, runs = far - 16 > box.clientWidth && !reduceMotion;
      if (runs) {
        row.appendChild(set(true));
        row.style.setProperty("--pn-far", far + "px"); row.style.setProperty("--pn-time", Math.round(far / 45) + "s"); box.classList.add("runs");
      }
    }
    fetch(API_BASE + "/partners", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        list = (data && data.partners) || [];
        if (!list.length) return;
        part.classList.add("on"); lay();
        var wide = innerWidth; addEventListener("resize", function () { if (innerWidth !== wide) { wide = innerWidth; lay(); } });
      }).catch(function () {});
  })();

  /* Where we work: the places come from the admin's Places screen. If the
     server does not answer, the map stays without pins and the list as written. */
  (function places() {
    var box = document.querySelector(".im-map"), list = document.querySelector(".footprint-list");
    if (!box || !window.TKMap) return;
    fetch(API_BASE + "/places", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.ok) return;
        TKMap.draw(box, data.places);
        if (!list) return;
        list.textContent = "";
        data.places.forEach(function (p) {
          var row = document.createElement("div"), dot = document.createElement("span"), words = document.createElement("span");
          if (p.main) row.className = "main";
          dot.className = "fp-dot"; words.textContent = p.name;
          if (p.note) { var s = document.createElement("small"); s.textContent = " (" + p.note + ")"; words.appendChild(s); }
          var same = p.name.toLowerCase(), area = [p.district, p.state].filter(function (a) { return a && a.toLowerCase() !== same; }).join(", ");
          [p.address, area].forEach(function (t) { if (t) { var l = document.createElement("small"); l.className = "fp-at"; l.textContent = t; words.appendChild(l); } });
          if (p.phone) { var a = document.createElement("a"); a.className = "fp-at"; a.href = "tel:" + p.phone.replace(/[^+\d]/g, ""); a.textContent = p.phone; words.appendChild(a); }
          row.appendChild(dot); row.appendChild(words); list.appendChild(row);
        });
      }).catch(function () {});
  })();

  /* ----------------------------------------------------------------------
     Our Board (About page)

     The board is admin-managed data now (the BoardMember table, edited at
     /portal/admin/board), because "add another trustee" is not something a
     fixed set of CMS fields can express.

     Three rules, in this order:

     1. The four cards already in about.html are the fallback and they are NEVER
        removed speculatively. They are replaced only once we hold at least one
        real person. A failed request, an empty list, a server that is down — all
        leave the page exactly as it shipped.
     2. Everything the admin typed is written with textContent, and every link is
        re-checked for an http(s) scheme here even though the server already
        validated it. An admin is trusted, an admin's typo is not.
     3. Photograph optional: without one the card shows initials in the ring,
        which is what the placeholder cards do, so a half-filled board still
        looks deliberate.
     ---------------------------------------------------------------------- */
  (function board() {
    var grid = document.querySelector(".board-grid");
    if (!grid) return;

    var ICONS = {
      facebook:  '<svg viewBox="0 0 24 24" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"></rect><path d="M15 8h-1.5A1.5 1.5 0 0012 9.5V21M9.5 13h5"></path></svg>',
      linkedin:  '<svg viewBox="0 0 24 24" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"></rect><path d="M7 10v7M7 7v.01M11 17v-4.5a2 2 0 014 0V17"></path></svg>',
      // The X mark sits in a rounded square like the other three: on its own, a
      // bare diagonal cross in a circle reads as a "close" button.
      twitter:   '<svg viewBox="0 0 24 24" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4"></rect><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"></path></svg>',
      instagram: '<svg viewBox="0 0 24 24" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"></rect><circle cx="12" cy="12" r="4"></circle><circle cx="17.5" cy="6.5" r="1"></circle></svg>'
    };
    var LABEL = { facebook: "Facebook", linkedin: "LinkedIn", twitter: "X", instagram: "Instagram" };

    function initials(name) {
      return String(name || "").trim().split(/\s+/).slice(0, 2)
        .map(function (w) { return w.charAt(0).toUpperCase(); }).join("") || "?";
    }

    /* Only http(s) may become an href. Anything else is dropped silently — a
       link that does not work is better than a javascript: URL that does. */
    function safeHref(url) {
      if (!url) return null;
      try {
        var u = new URL(url, location.href);
        return (u.protocol === "http:" || u.protocol === "https:") ? u.href : null;
      } catch (e) { return null; }
    }

    function card(m) {
      var el = document.createElement("div");
      el.className = "board-card";

      var ring = document.createElement("div");
      ring.className = "board-avatar cms-photo-slot";
      if (m.photo) {
        var img = document.createElement("img");
        img.className = "cms-photo";
        img.src = m.photo;
        img.alt = m.name ? m.name + " — photograph" : "";
        img.loading = "lazy";
        ring.classList.add("has-photo");
        ring.appendChild(img);
      } else {
        ring.textContent = initials(m.name);   // the stylesheet shows a figure instead
        ring.setAttribute("aria-hidden", "true");
      }
      var face = document.createElement("div");
      face.className = "board-face";
      face.appendChild(ring);
      el.appendChild(face);

      var body = document.createElement("div");
      body.className = "board-body";
      el.appendChild(body);

      var h = document.createElement("h3");
      h.textContent = m.name || "";
      body.appendChild(h);

      if (m.designation) {
        var role = document.createElement("p");
        role.className = "role";
        role.textContent = m.designation;
        body.appendChild(role);
      }

      if (m.bio) {
        var bio = document.createElement("p");
        bio.className = "board-bio";
        bio.textContent = m.bio;
        body.appendChild(bio);
      }

      var links = [];
      if (m.email) {
        var a = document.createElement("a");
        a.className = "board-mail";
        // encodeURIComponent, not the raw string: an address with a space or a
        // stray quote must not be able to shape the mailto: URL.
        a.href = "mailto:" + encodeURIComponent(m.email).replace(/%40/g, "@");
        a.textContent = m.email;
        links.push(a);
      }
      Object.keys(ICONS).forEach(function (k) {
        var href = safeHref(m.social && m.social[k]);
        if (!href) return;
        var s = document.createElement("a");
        s.href = href;
        s.target = "_blank";
        s.rel = "noopener";
        s.setAttribute("aria-label", (m.name ? m.name + " on " : "") + LABEL[k]);
        s.innerHTML = ICONS[k];      // a literal from this file, never user data
        links.push(s);
      });
      if (links.length) {
        var row = document.createElement("div");
        row.className = "board-foot";
        links.forEach(function (s) { row.appendChild(s); });
        body.appendChild(row);
      }
      return el;
    }

    fetch(API_BASE + "/board", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var list = data && data.members;
        if (!list || !list.length) return;          // keep the shipped cards
        var frag = document.createDocumentFragment();
        list.forEach(function (m) { if (m && m.name) frag.appendChild(card(m)); });
        if (!frag.childNodes.length) return;
        grid.textContent = "";
        grid.appendChild(frag);
        /* These cards did not exist when the scroll-reveal observer bound, so
           they would otherwise be the only section on the page that appears
           without the fade-and-lift everything else has. reveal() below listens
           for this and registers them. */
        document.dispatchEvent(new CustomEvent("board:rendered"));
      })
      .catch(function () { /* the shipped cards stay */ });
  })();

  /* ----------------------------------------------------------------------
     Press & media coverage (Press page)

     Same reasoning and the same three rules as the board, above: the list is
     admin-managed (the PressItem table, edited at /portal/admin/press)
     because "add one more mention" is not something a fixed set of CMS
     fields can express.

     1. The placeholder note already in press-release.html is the fallback and
        is never removed speculatively — only once we hold at least one real
        item.
     2. Everything the admin typed is written with textContent; a link is
        re-checked for an http(s) scheme here even though the server already
        validated it.
     3. Photograph optional: a card with no photo simply shows no thumbnail.
     ---------------------------------------------------------------------- */
  (function press() {
    var list = document.querySelector(".press-list");
    if (!list) return;

    function safeHref(url) {
      if (!url) return null;
      try {
        var u = new URL(url, location.href);
        return (u.protocol === "http:" || u.protocol === "https:") ? u.href : null;
      } catch (e) { return null; }
    }

    function formatDate(iso) {
      if (!iso) return "";
      var d = new Date(iso + "T00:00:00");
      if (isNaN(d.getTime())) return "";
      return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    }

    function card(item) {
      var el = document.createElement("div");
      el.className = "press-card";

      /* Photograph first, and only if there is one — no empty frame and no
         reserved column on an item the client has no image for. */
      if (item.photo) {
        var img = document.createElement("img");
        img.className = "press-thumb";
        img.src = item.photo;
        img.alt = "";
        img.loading = "lazy";
        el.appendChild(img);
      }

      var body = document.createElement("div");
      body.className = "press-body";
      if (item.source) {
        var tag = document.createElement("span");
        tag.className = "press-tag";
        tag.textContent = item.source;
        body.appendChild(tag);
      }
      var h = document.createElement("h3");
      var href = safeHref(item.url);
      if (href) {
        var a = document.createElement("a");
        a.href = href;
        a.target = "_blank";
        a.rel = "noopener";
        a.className = "textlink";
        a.textContent = item.title || "";
        h.appendChild(a);
      } else {
        h.textContent = item.title || "";
      }
      body.appendChild(h);
      if (item.excerpt) {
        var p = document.createElement("p");
        p.className = "press-excerpt";
        p.textContent = item.excerpt;
        body.appendChild(p);
      }
      /* The date closes the card rather than sitting under the thumbnail, so
         it reads as a dateline and stays aligned across a row. */
      var when = formatDate(item.date);
      if (when) {
        var date = document.createElement("p");
        date.className = "press-date";
        date.textContent = when;
        body.appendChild(date);
      }
      el.appendChild(body);
      return el;
    }

    fetch(API_BASE + "/press", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var items = data && data.items;
        if (!items || !items.length) return;       // keep the placeholder note
        var frag = document.createDocumentFragment();
        items.forEach(function (item) { if (item && item.title) frag.appendChild(card(item)); });
        if (!frag.childNodes.length) return;
        list.textContent = "";
        list.appendChild(frag);
        document.dispatchEvent(new CustomEvent("press:rendered"));
      })
      .catch(function () { /* the placeholder note stays */ });
  })();

  /* ----------------------------------------------------------------------
     Gallery

     Same three rules as the board and press lists above:

     1. The note already in gallery.html is the fallback and is never removed
        speculatively — only once we hold at least one real photograph.
     2. Everything the admin typed is written with textContent.
     3. A row with no photograph is skipped: a tile with no picture is not a
        tile, and the server already filters those out.

     Each tile is a button that opens the picture full size, because a gallery
     people cannot look at properly is a wall of thumbnails.
     ---------------------------------------------------------------------- */
  (function gallery() {
    var grid = document.querySelector(".gallery-grid");
    if (!grid) return;

    var lightbox = null;

    function open(src, title) {
      if (!lightbox) {
        lightbox = document.createElement("div");
        lightbox.className = "gallery-lightbox";
        lightbox.setAttribute("role", "dialog");
        lightbox.setAttribute("aria-modal", "true");
        lightbox.innerHTML =
          '<button type="button" class="gallery-close" aria-label="Close">\u00d7</button>' +
          '<figure><img alt=""><figcaption></figcaption></figure>';
        lightbox.addEventListener("click", function (e) {
          if (e.target === lightbox || e.target.className === "gallery-close") close();
        });
        document.body.appendChild(lightbox);
      }
      lightbox.querySelector("img").src = src;
      lightbox.querySelector("img").alt = title || "";
      lightbox.querySelector("figcaption").textContent = title || "";
      lightbox.classList.add("on");
      document.body.style.overflow = "hidden";
      lightbox.querySelector(".gallery-close").focus();
    }
    function close() {
      if (!lightbox) return;
      lightbox.classList.remove("on");
      document.body.style.overflow = "";
    }
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") close();
    });

    function tile(item) {
      var el = document.createElement("button");
      el.type = "button";
      el.className = "gallery-tile";

      var img = document.createElement("img");
      img.src = item.photo;
      img.alt = item.title || "";
      img.loading = "lazy";
      el.appendChild(img);

      var cap = document.createElement("span");
      cap.className = "gallery-title";
      cap.textContent = item.title || "";
      el.appendChild(cap);

      el.addEventListener("click", function () { open(item.photo, item.title); });
      return el;
    }

    fetch(API_BASE + "/gallery", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        var items = data && data.items;
        if (!items || !items.length) return;       // keep the note
        var frag = document.createDocumentFragment();
        items.forEach(function (item) { if (item && item.photo) frag.appendChild(tile(item)); });
        if (!frag.childNodes.length) return;
        grid.textContent = "";
        grid.appendChild(frag);
        document.dispatchEvent(new CustomEvent("gallery:rendered"));
      })
      .catch(function () { /* the note stays */ });
  })();

  /* The Areas box on the volunteer form: a dropdown where more than one answer
     can be ticked. */
  (function areas() {
    var box = document.querySelector(".multi"), said = document.getElementById("v-av");
    if (!box || !said) return;
    function show() {
      var on = box.querySelectorAll(":checked");
      said.textContent = on.length > 1 ? on.length + " areas selected" : on.length ? on[0].value : "Select areas";
    }
    box.addEventListener("change", show);
    box.closest("form").addEventListener("reset", function () { box.open = false; setTimeout(show); });
    document.addEventListener("click", function (e) { if (!box.contains(e.target)) box.open = false; });
    box.addEventListener("focusout", function (e) { if (e.relatedTarget && !box.contains(e.relatedTarget)) box.open = false; });
    box.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && box.open) { box.open = false; box.querySelector("summary").focus(); }
    });
    show();
  })();

  /* A Copy button beside every bank detail marked data-copy="what it copies".
     If the browser refuses, the number is selected instead. */
  document.querySelectorAll("[data-copy]").forEach(function (row) {
    var b = document.createElement("button"), dd = row.querySelector("dd");
    b.type = "button"; b.textContent = "Copy"; b.setAttribute("aria-label", row.getAttribute("data-copy"));
    function say(word) { b.textContent = word; setTimeout(function () { b.textContent = "Copy"; }, 1600); }
    function pick() { getSelection().selectAllChildren(dd); say(document.execCommand("copy") ? "Copied" : "Selected"); }
    b.addEventListener("click", function () {
      if (navigator.clipboard) navigator.clipboard.writeText(dd.textContent.trim()).then(function () { say("Copied"); }, pick);
      else pick();
    });
    row.appendChild(b);
  });

  /* ----------------------------------------------------------------------
     Forms — validation, POST submission, graceful mailto fallback
     ---------------------------------------------------------------------- */
  var OVERRIDE = /^https?:\/\//i.test(FORM_ENDPOINT);

  // The portal endpoint for a form, or the override URL, or null (→ mailto)
  function endpointFor(form) {
    if (OVERRIDE) return FORM_ENDPOINT;
    if (form.id && API_FORMS[form.id]) return API_BASE + API_FORMS[form.id];
    return null;
  }

  function showError(field, message) {
    field.classList.add("invalid");
    var slot = field.querySelector(".field-error");
    if (slot) slot.textContent = message;
    var input = field.querySelector("input, select, textarea");
    if (input) input.setAttribute("aria-invalid", "true");
  }

  function clearError(field) {
    field.classList.remove("invalid");
    var input = field.querySelector("input, select, textarea");
    if (input) input.removeAttribute("aria-invalid");
  }

  function validate(form) {
    var ok = true;
    var firstBad = null;

    form.querySelectorAll(".field").forEach(function (field) {
      var input = field.querySelector("input, select, textarea");
      if (!input || input.type === "checkbox" || input.classList.contains("hp-input")) return;

      clearError(field);
      var value = (input.value || "").trim();

      if (input.required && !value) {
        showError(field, "This field is required.");
        ok = false;
        firstBad = firstBad || input;
        return;
      }
      if (value && input.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
        showError(field, "Enter a valid email address, e.g. name@example.com");
        ok = false;
        firstBad = firstBad || input;
        return;
      }
      if (value && input.type === "tel" && value.replace(/[^0-9]/g, "").length < 7) {
        showError(field, "Enter a valid phone number.");
        ok = false;
        firstBad = firstBad || input;
      }
    });

    if (firstBad) {
      firstBad.focus();
      firstBad.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    }
    return ok;
  }

  function collect(form) {
    var data = {};
    var fd = new FormData(form);
    fd.forEach(function (value, key) {
      if (key === "_hp") return;
      if (data[key] !== undefined) {
        data[key] = [].concat(data[key], value).join(", ");
      } else {
        data[key] = value;
      }
    });
    return data;
  }

  function mailtoFallback(form, data) {
    var subject = form.dataset.subject || "Website enquiry";
    var body = Object.keys(data)
      .map(function (k) { return k.replace(/^\w/, function (c) { return c.toUpperCase(); }) + ": " + data[k]; })
      .join("\n");
    window.location.href =
      "mailto:" + FALLBACK_EMAIL +
      "?subject=" + encodeURIComponent(subject) +
      "&body=" + encodeURIComponent(body);
  }

  function alertBox(form, type, message) {
    var box = form.querySelector(".form-alert");
    if (!box) return;
    box.className = "form-alert show " + type;
    box.textContent = message;
    box.setAttribute("role", type === "error" ? "alert" : "status");
    box.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
  }

  document.querySelectorAll("form[data-form]").forEach(function (form) {
    // Clear the error state as soon as the visitor starts fixing it
    form.querySelectorAll("input, select, textarea").forEach(function (input) {
      input.addEventListener("input", function () {
        var field = input.closest(".field");
        if (field && field.classList.contains("invalid")) clearError(field);
      });
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();

      // Honeypot — bots fill hidden fields, humans don't
      var hp = form.querySelector('[name="_hp"]');
      if (hp && hp.value) return;

      if (!validate(form)) return;

      var data = collect(form);
      var button = form.querySelector('button[type="submit"]');
      var box = form.querySelector(".form-alert");
      if (box) box.className = "form-alert";

      var endpoint = endpointFor(form);
      if (!endpoint) {
        mailtoFallback(form, data);
        alertBox(form, "success", form.dataset.fallbackMessage ||
          "Your email app should now be open with these details filled in — send it and we'll reply shortly.");
        form.reset();
        return;
      }

      if (button) { button.setAttribute("aria-busy", "true"); button.disabled = true; }

      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(data)
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (body) {
            if (!res.ok) throw new Error(body && body.error ? body.error : "Request failed with status " + res.status);
            alertBox(form, "success", form.dataset.successMessage ||
              "Thanks — we've received your message and will get back to you within a few working days.");
            form.reset();
          });
        })
        .catch(function (err) {
          var specific = err && err.message && !/^Request failed|Failed to fetch|NetworkError|Load failed/i.test(err.message);
          alertBox(form, "error", specific ? err.message :
            "Something went wrong sending that. Please try again in a moment, or call +91 73700 67005.");
        })
        .finally(function () {
          if (button) { button.removeAttribute("aria-busy"); button.disabled = false; }
        });
    });
  });

  /* ----------------------------------------------------------------------
     Footer social logos, as set in the admin. If the request fails the links
     already in the page stay. The logos are CSS, chosen by the aria-label.
     ---------------------------------------------------------------------- */
  var social = document.querySelector("footer.site .foot-social");
  if (social) {
    fetch(API_BASE + "/social", { headers: { Accept: "application/json" } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.ok || !Array.isArray(data.links)) return;
        social.textContent = "";
        data.links.forEach(function (l) {
          if (!/^https?:\/\//i.test(l.url)) return;
          var a = document.createElement("a");
          a.href = l.url; a.target = "_blank"; a.rel = "noopener";
          a.setAttribute("aria-label", l.name);
          social.appendChild(a);
        });
      })
      .catch(function () {});
  }

  /* ----------------------------------------------------------------------
     Footer year
     ---------------------------------------------------------------------- */
  document.querySelectorAll("[data-year]").forEach(function (el) {
    el.textContent = new Date().getFullYear();
  });
})();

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
      if (window.innerWidth > 960 && links.classList.contains("open")) setOpen(false);
    });
  })();

  /* ----------------------------------------------------------------------
     Sticky header shadow
     ---------------------------------------------------------------------- */
  (function headerShadow() {
    var header = document.querySelector("header.site");
    if (!header) return;
    var ticking = false;
    function update() {
      header.classList.toggle("scrolled", window.scrollY > 8);
      ticking = false;
    }
    window.addEventListener("scroll", function () {
      if (!ticking) { window.requestAnimationFrame(update); ticking = true; }
    }, { passive: true });
    update();
  })();

  /* ----------------------------------------------------------------------
     Header donate button — the attention pulse

     Fires once per page view, 1.4s after load so it does not compete with the
     page painting, and runs a FIXED three times. The class is removed on
     animationend, which is what guarantees it can never become an endless loop:
     even if something re-adds it, each run is finite.

     Skipped entirely under prefers-reduced-motion, and skipped on the donation
     pages themselves — pulsing a button at someone who is already on their way
     to donating is noise, not encouragement.
     ---------------------------------------------------------------------- */
  (function donatePulse() {
    var btn = document.querySelector("[data-nav-donate]");
    if (!btn || reduceMotion) return;

    var here = (location.pathname.split("/").pop() || "index.html").replace(/\.html$/, "");
    if (here === "donate") return;

    var fired = false;
    function pulse() {
      if (fired) return;
      fired = true;
      btn.classList.add("pulse");
      btn.addEventListener("animationend", function () {
        btn.classList.remove("pulse");
      }, { once: true });
    }
    setTimeout(pulse, 1400);
  })();

  /* ----------------------------------------------------------------------
     Homepage slider

     Reveals itself ONLY if the CMS has put a photograph in at least one slide;
     otherwise the section stays hidden and the page is exactly as it was. That
     is why this waits for cms:hydrated rather than running at load — at load
     every slide is still empty.

     Movement is scroll-snap, not a transform: swipe, arrow buttons, dots and
     the keyboard all end up calling the same scrollTo, so there is one source of
     truth for "which slide are we on" and no state to drift.

     Auto-advance runs only when the user has not asked for reduced motion, and
     pauses on hover, on focus, and whenever the tab is in the background.
     ---------------------------------------------------------------------- */
  (function slider() {
    var root = document.querySelector("[data-slider]");
    if (!root) return;

    var track = root.querySelector("[data-slider-track]");
    var dotsBox = root.querySelector("[data-slider-dots]");
    var prev = root.querySelector("[data-slider-prev]");
    var next = root.querySelector("[data-slider-next]");
    var timer = null, index = 0, slides = [];

    function build() {
      var all = [].slice.call(track.querySelectorAll(".slide"));
      // A slide counts only once its photograph has arrived.
      slides = all.filter(function (li) {
        var img = li.querySelector("img.cms-photo");
        return img && img.getAttribute("src") && !img.hidden;
      });
      all.forEach(function (li) { li.hidden = slides.indexOf(li) === -1; });

      if (!slides.length) { root.hidden = true; stop(); return; }
      root.hidden = false;

      // A button needs both a label and a destination, and those are two
      // separate CMS fields — so an admin can fill in one and not the other.
      // cms.js reveals whatever it is given a value for, which would leave
      // either a button-shaped thing that goes nowhere or a bare arrow with no
      // words on it. Neither ships: it takes both or it stays hidden.
      slides.forEach(function (li) {
        var cta = li.querySelector(".slide-cta");
        if (!cta) return;
        var href = (cta.getAttribute("href") || "").trim();
        cta.hidden = !(cta.textContent.trim() && href && href !== "#");
      });

      var many = slides.length > 1;
      prev.hidden = next.hidden = !many;
      dotsBox.innerHTML = "";
      // DOTS UP TO SIX, A COUNTER BEYOND IT.
      //
      // There are ten slots now, and ten dots is 224px of row: in the hero the
      // panel is about 455px wide and the arrows take 96 of it, so the dots would
      // have run under the arrows and then off the edge. Past six the row is
      // replaced by a "4 / 9" counter, which is a fixed width whatever the count.
      // The arrows do the moving at that point, so nothing is lost but the
      // ability to jump straight to slide 7 — which nobody does on a banner.
      dotsBox.classList.toggle("as-count", slides.length > 6);
      // role=tablist on a box holding no tabs is a lie to a screen reader, so the
      // role goes with the dots it describes.
      if (slides.length > 6) {
        dotsBox.removeAttribute("role");
        dotsBox.removeAttribute("aria-label");
      } else {
        dotsBox.setAttribute("role", "tablist");
        dotsBox.setAttribute("aria-label", "Choose a photograph");
      }
      if (many && slides.length > 6) {
        var c = document.createElement("span");
        c.className = "slider-count";
        // Announced on change, since the dots' aria-selected is what a screen
        // reader would otherwise have followed.
        c.setAttribute("role", "status");
        c.setAttribute("aria-live", "polite");
        dotsBox.appendChild(c);
      } else if (many) {
        slides.forEach(function (li, i) {
          var d = document.createElement("button");
          d.type = "button";
          d.setAttribute("role", "tab");
          // Name the dot after the slide's own headline where there is one. "Skill
          // Development (slide 1 of 3)" tells a screen-reader user where the dot
          // goes; "Photograph 1 of 3" — what this said while a slide was nothing
          // but a picture — tells them nothing.
          var h = li.querySelector(".slide-title");
          var name = h && !h.hidden ? h.textContent.trim() : "";
          d.setAttribute("aria-label", name
            ? name + " (slide " + (i + 1) + " of " + slides.length + ")"
            : "Slide " + (i + 1) + " of " + slides.length);
          d.addEventListener("click", function () { go(i); restart(); });
          dotsBox.appendChild(d);
        });
      }
      index = Math.min(index, slides.length - 1);
      mark();
      if (many) start();
    }

    function go(i) {
      if (!slides.length) return;
      index = (i + slides.length) % slides.length;
      var li = slides[index];
      track.scrollTo({ left: li.offsetLeft - track.offsetLeft, behavior: reduceMotion ? "auto" : "smooth" });
      mark();
    }
    function mark() {
      var counter = dotsBox.querySelector(".slider-count");
      if (counter) counter.textContent = (index + 1) + " / " + slides.length;
      [].slice.call(dotsBox.querySelectorAll("button")).forEach(function (d, i) {
        d.setAttribute("aria-selected", i === index ? "true" : "false");
      });
      slides.forEach(function (li, i) {
        var on = i === index;
        // Hide the off-screen slides from assistive tech, so a screen reader is
        // not read four headlines for one visible photograph.
        li.setAttribute("aria-hidden", on ? "false" : "true");
        // The slides now carry a LINK, and a focusable element inside an
        // aria-hidden subtree is the classic version of this bug: tab past the
        // banner and focus lands on an off-screen button, the track scrolls
        // sideways on its own, and the focus ring is nowhere on screen. Take the
        // off-screen ones out of the tab order to match what they claim.
        var cta = li.querySelector(".slide-cta");
        if (cta) { if (on) cta.removeAttribute("tabindex"); else cta.setAttribute("tabindex", "-1"); }
      });
    }

    function start() {
      if (reduceMotion || timer || slides.length < 2) return;
      timer = setInterval(function () { go(index + 1); }, 6000);
    }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }
    function restart() { stop(); start(); }

    prev.addEventListener("click", function () { go(index - 1); restart(); });
    next.addEventListener("click", function () { go(index + 1); restart(); });

    root.addEventListener("mouseenter", stop);
    root.addEventListener("mouseleave", start);
    root.addEventListener("focusin", stop);
    root.addEventListener("focusout", start);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stop(); else start();
    });
    root.addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft") { go(index - 1); restart(); }
      if (e.key === "ArrowRight") { go(index + 1); restart(); }
    });
    // A manual swipe should win over the timer.
    track.addEventListener("touchstart", stop, { passive: true });
    track.addEventListener("touchend", restart, { passive: true });

    // Slides arrive with the CMS bundle, so build after it lands. The timeout is
    // the case where cms.js is absent or its request never resolves.
    document.addEventListener("cms:hydrated", build);
    setTimeout(build, 1200);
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
          row.appendChild(dot); row.appendChild(words); list.appendChild(row);
        });
      }).catch(function () {});
  })();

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

  /* ----------------------------------------------------------------------
     Impact dials

     The percentage lives in the visible .ring-num text, not in a data
     attribute, so it is the single source of truth: the CMS can edit it and the
     arc follows. Nothing to keep in sync, nothing to get out of step.

     On scroll into view each dial sweeps its arc, travels its head dot to the
     value, and counts the number up — all on one shared clock so the number
     and the arc land together. Cards stagger by 110ms so the row reads left to
     right instead of flashing at once.

     Respects prefers-reduced-motion: final value, drawn instantly.
     ---------------------------------------------------------------------- */
  (function dials() {
    var cards = [].slice.call(document.querySelectorAll(".ring-card"));
    if (!cards.length) return;

    var R = 56;                          // must match the r in the markup
    var CIRC = 2 * Math.PI * R;          // 351.86

    /* Read the authored percentage out of the visible text — "82", "82%", " 82 ".
       Called ONCE per card, at snapshot time, never again while animating. */
    function readPct(card) {
      var el = card.querySelector(".ring-num");
      if (!el) return 0;
      var v = parseFloat(String(el.textContent).replace(/[^\d.\-]/g, ""));
      if (!isFinite(v)) return 0;
      return Math.max(0, Math.min(100, v));
    }

    /* The value every draw uses. It is snapshotted into data-pct rather than
       re-read from the DOM, because the count-up OWNS that text while it runs —
       it starts at "0" and climbs. Re-reading mid-count made the first dial draw
       itself at 0%: the arc froze empty while the number finished at 82. */
    function pctOf(card) {
      var v = parseFloat(card.dataset.pct);
      return isFinite(v) ? v : 0;
    }

    function prepare(card) {
      card.dataset.pct = readPct(card);
      card.style.setProperty("--p", 0);
      var arc = card.querySelector(".ring-progress");
      var halo = card.querySelector(".ring-halo");
      [arc, halo].forEach(function (el) {
        if (!el) return;
        el.style.setProperty("--circ", CIRC);
        el.style.strokeDasharray = CIRC;
        el.style.strokeDashoffset = CIRC;
      });
    }

    /* Land on the final state with no animation. */
    function settle(card) {
      var pct = pctOf(card);
      var arc = card.querySelector(".ring-progress");
      var halo = card.querySelector(".ring-halo");
      var head = card.querySelector(".ring-head");
      var num = card.querySelector(".ring-num");
      var off = CIRC - (CIRC * pct) / 100;
      if (arc) arc.style.strokeDashoffset = off;
      if (halo) halo.style.strokeDashoffset = off;
      if (head) head.style.transform = "rotate(" + pct * 3.6 + "deg)";
      if (num) num.textContent = String(Math.round(pct));
      card.style.setProperty("--p", pct);          // the lit segments, kind.css
      card.classList.add("is-filled");
    }

    /* Animate. The CSS transition drives the arc, the halo and the head; this
       only has to drive the number, on the same duration and the same easing so
       the digits arrive with the stroke. */
    function run(card, delay) {
      var pct = pctOf(card);
      var num = card.querySelector(".ring-num");

      setTimeout(function () {
        var arc = card.querySelector(".ring-progress");
        var halo = card.querySelector(".ring-halo");
        var head = card.querySelector(".ring-head");
        var off = CIRC - (CIRC * pct) / 100;
        if (arc) arc.style.strokeDashoffset = off;
        if (halo) halo.style.strokeDashoffset = off;
        if (head) head.style.transform = "rotate(" + pct * 3.6 + "deg)";
        card.classList.add("is-filled");

        if (!num) return;
        var DUR = 2000;
        var t0 = null;
        // ease-out-cubic. The analytic twin of --ease-dial's
        // cubic-bezier(0.33, 1, 0.68, 1), so the number and the arc land together.
        function ease(t) { return 1 - Math.pow(1 - t, 3); }
        function tick(ts) {
          if (t0 === null) t0 = ts;
          var t = Math.min(1, (ts - t0) / DUR);
          num.textContent = String(Math.round(pct * ease(t)));
          card.style.setProperty("--p", (pct * ease(t)).toFixed(1));
          if (t < 1) requestAnimationFrame(tick);
          else num.textContent = String(Math.round(pct));
        }
        num.textContent = "0";
        requestAnimationFrame(tick);
      }, delay);
    }

    /* An aria-label on the card carries the value for screen readers, since the
       number animates and the svg is aria-hidden. */
    function label(card) {
      var h = card.querySelector("h3");
      card.setAttribute("role", "img");
      card.setAttribute("aria-label",
        (h ? h.textContent.trim() + ": " : "") + Math.round(pctOf(card)) + " percent");
    }

    /* Nothing is snapshotted or animated until the CMS has had its say.
       cms.js may rewrite .ring-num with an admin-edited percentage, and it does
       so from an async fetch that can land at any point — including in the
       middle of a count-up. Rather than trying to reconcile a value that is
       changing underneath us, we simply wait: read the text once it is final,
       then the count-up can own it for good.

       cms.js dispatches cms:hydrated whether the request succeeded, failed or
       returned nothing, so this fires on a broken backend too. The timeout is
       the belt-and-braces case where cms.js is absent from the page entirely. */
    var started = false;
    function start() {
      if (started) return;
      started = true;

      cards.forEach(prepare);
      cards.forEach(label);

      if (!("IntersectionObserver" in window) || reduceMotion) {
        cards.forEach(settle);
        return;
      }
      var seen = [];
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          var card = entry.target;
          io.unobserve(card);
          // Stagger by position among the dials that have fired this pass.
          run(card, seen.length * 110);
          seen.push(card);
        });
      }, { threshold: 0.35 });
      cards.forEach(function (c) { io.observe(c); });
    }
    document.addEventListener("cms:hydrated", start);
    setTimeout(start, 1200);
  })();

  /* ----------------------------------------------------------------------
     Scroll reveal
     ---------------------------------------------------------------------- */
  (function reveal() {
    if (reduceMotion || !("IntersectionObserver" in window)) return;

    var lift = ".mvv-card, .ring-card, .press-card, .voice-card, .commit-card, " +
               ".hstat, .form-card, .trust-panel, .contact-info-card, .section-head, " +
               ".tier-card, .board-card, .story-grid > div, .contact-grid > div, " +
               ".hero-grid > div, .bank-details, .footprint-wrap > div";
    var fade = ".work-card";

    var i = 0;
    function markLift(el) {
      el.classList.add("reveal");
      el.style.transitionDelay = Math.min(i % 4, 3) * 0.07 + "s";
      i++;
    }
    document.querySelectorAll(lift).forEach(markLift);
    document.querySelectorAll(fade).forEach(function (el) {
      el.classList.add("reveal-fade");
    });

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1, rootMargin: "0px 0px -40px 0px" });

    document.querySelectorAll(".reveal, .reveal-fade").forEach(function (el) { io.observe(el); });

    /* The board cards are built from the API after this ran, so they have to be
       enrolled when they arrive or they would be the one section that appears
       with no animation. Note this only fires when reveal() got this far — under
       prefers-reduced-motion the function returned at the top and the new cards
       simply stay visible, which is the correct behaviour, not a missed case. */
    document.addEventListener("board:rendered", function () {
      var fresh = document.querySelectorAll(".board-card:not(.reveal)");
      i = 0;                                   // restart the stagger for the row
      fresh.forEach(function (el) { markLift(el); io.observe(el); });
    });

    // Same reasoning: press cards arrive from the API after this ran.
    document.addEventListener("press:rendered", function () {
      var fresh = document.querySelectorAll(".press-card:not(.reveal)");
      i = 0;
      fresh.forEach(function (el) { markLift(el); io.observe(el); });
    });
  })();

  /* ----------------------------------------------------------------------
     Volunteer login modal (placeholder until a portal exists)
     ---------------------------------------------------------------------- */
  (function modal() {
    var overlay = document.getElementById("loginModal");
    var open = document.getElementById("openLogin");
    var close = document.getElementById("closeLogin");
    if (!overlay || !open) return;

    var lastFocus = null;

    function setOpen(state) {
      overlay.classList.toggle("open", state);
      document.body.classList.toggle("nav-open", state);
      if (state) {
        lastFocus = document.activeElement;
        var field = overlay.querySelector("input");
        if (field) field.focus();
      } else if (lastFocus) {
        lastFocus.focus();
      }
    }

    open.addEventListener("click", function () { setOpen(true); });
    if (close) close.addEventListener("click", function () { setOpen(false); });
    overlay.addEventListener("click", function (e) {
      if (e.target === overlay) setOpen(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && overlay.classList.contains("open")) setOpen(false);
    });

    var form = document.getElementById("loginForm");
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var note = overlay.querySelector(".modal-note");
        if (note) {
          note.textContent =
            "The volunteer portal isn't connected yet, so this login can't sign you in. " +
            "Use the registration form below and our team will be in touch.";
          note.style.color = "var(--red-dark)";
        }
      });
    }
  })();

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

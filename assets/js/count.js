/* The headline numbers climb from 0 to their figure the first time they are
   seen, while the segments of the round gauge light up (--p, 0-100: a percentage
   stops at its own value, any other number fills the circle).
   The figure is always the one written in the page or edited in the admin. */
(function () {
  "use strict";
  var all = [].slice.call(document.querySelectorAll(".nums b, .pcs .num"));
  /* A round dial fills to its own number, also when that number was changed in the admin. */
  function dial(b) {
    var li = b.closest(".ring-card"), n = parseFloat(b.textContent);
    if (li && n >= 0) li.style.setProperty("--p", Math.min(100, n));
  }
  document.addEventListener("cms:hydrated", function () { all.forEach(dial); });
  // Not inside the admin's page editor: it reads these texts.
  if (!all.length || window !== window.top || !("IntersectionObserver" in window) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var TIME = 2200;
  /* "11,400+" -> before "", figure 11400, after "+". Null when there is no figure. */
  function read(text) {
    var m = /^(\D*)(\d[\d,]*(?:\.\d+)?)([\s\S]*)$/.exec(text.trim());
    if (!m) return null;
    var dec = (m[2].split(".")[1] || "").length;
    return { text: text, to: parseFloat(m[2].replace(/,/g, "")), show: function (v) {
      return m[1] + v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: m[2].indexOf(",") > -1 }) + m[3];
    } };
  }
  var items = all.map(function (b) { return { b: b, box: b.closest("li"), n: read(b.textContent), full: 100 }; })
    .filter(function (x) { return x.n && x.n.to > 0; });
  items.forEach(function (x) { x.full = parseFloat(x.box.style.getPropertyValue("--p")) || 100; put(x, x.n.show(0)); x.box.style.setProperty("--p", 0); });

  function put(x, text) { x.last = text; x.b.textContent = text; }
  /* The CMS wrote an edited figure over ours, early or late: use that one. */
  function edited(x) {
    if (x.b.textContent === x.last) return true;
    var n = read(x.b.textContent);
    if (n && n.to > 0) { x.n = n; if (x.box.classList.contains("ring-card")) x.full = Math.min(100, n.to); return true; }
    x.box.style.removeProperty("--p");
    return false;
  }

  function run(x, wait) {
    var from = null;
    setTimeout(function () {
      requestAnimationFrame(function step(now) {
        if (!edited(x)) return;
        if (from === null) from = now;
        var t = Math.min(1, (now - from) / TIME), e = 1 - Math.pow(1 - t, 3);
        put(x, t < 1 ? x.n.show(x.n.to * e) : x.n.text);
        x.box.style.setProperty("--p", (e * x.full).toFixed(1));
        if (t < 1) requestAnimationFrame(step); else x.box.classList.add("counted");
      });
    }, wait);
  }

  /* cms.js may write an edited figure over the 0, so wait for it, but not long. */
  var begun = false;
  function begin() {
    if (begun) return;
    begun = true;
    var io = new IntersectionObserver(function (seen) {
      var k = 0;
      seen.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target);
        run(items.filter(function (x) { return x.box === e.target; })[0], 160 * k++);
      });
    }, { threshold: 0.4 });
    items.forEach(function (x) {
      if (!edited(x)) return;
      if (x.b.textContent !== x.last) put(x, x.n.show(0));
      io.observe(x.box);
    });
  }
  if (document.querySelector("[data-cms]")) { document.addEventListener("cms:hydrated", begin); setTimeout(begin, 1200); }
  else begin();
})();

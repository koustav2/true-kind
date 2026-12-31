/* The donation form: one step at a time, the amounts each programme needs, and
   the gift shown beside it. The form works without this file. */
(function () {
  "use strict";
  var f = document.getElementById("donform"), a = document.getElementById("amount");
  if (!f || !a) return;
  function $(id) { return document.getElementById(id); }
  function all(sel, from) { return [].slice.call((from || f).querySelectorAll(sel)); }
  function rs(n) { return "₹" + n.toLocaleString("en-IN"); }

  var grid = f.querySelector(".amts"), fixed = a.readOnly, cards = [], shown = "", fromCard = false;

  /* What each programme needs. Every cost comes from the figures in
     server/config.js (₹500, 1,500, 3,000, 6,000 and 25,000), multiplied or
     divided. Environment has no published cost, so its lines say "Towards". */
  var NEEDS = {
    "Skill Development": [[500, "Learning materials for one participant"], [1500, "One trainee, one month of skills training"], [4500, "One trainee, three months of skills training"], [9000, "One trainee, six months of skills training"], [15000, "Ten trainees, one month of skills training"]],
    "Women's Empowerment": [[2500, "One tenth of the seed support for a women’s enterprise collective"], [5000, "One fifth of the seed support for a collective"], [12500, "Half of the seed support for a collective"], [25000, "Seed support for a women’s enterprise collective"]],
    "Digital Education": [[500, "Learning materials for one participant"], [3000, "A week of digital-literacy classes for a batch"], [6000, "Two weeks of digital-literacy classes for a batch"], [12000, "Four weeks of digital-literacy classes for a batch"]],
    "Health & Safety": [[1500, "A quarter of one community health camp"], [3000, "Half of one community health camp"], [6000, "One full community health camp"], [12000, "Two full community health camps"]],
    "Environment": [[500, "Towards saplings and planting"], [1500, "Towards a plantation drive"], [3000, "Towards waste segregation"], [6000, "Towards water-body restoration"]]
  };
  var GENERAL = grid ? all(".amt-card", grid).map(function (c) { return [+c.dataset.amt, c.querySelector("span").textContent]; }) : [];
  /* One unit and its cost, with its name for one and for many. */
  var UNIT = {
    "Skill Development": [1500, "one month of skills training for one trainee", " months of skills training for one trainee"],
    "Digital Education": [3000, "one week of digital-literacy classes for a batch", " weeks of digital-literacy classes for a batch"],
    "Health & Safety": [6000, "one full community health camp", " full community health camps"],
    "Women's Empowerment": [25000, "seed support for one women’s enterprise collective", " women’s enterprise collectives with seed support"]
  };

  function cause() { return f.querySelector('input[name="category"]:checked') || f.querySelector('input[name="category"]'); }
  function num() { return parseInt(a.value.replace(/\D/g, ""), 10) || 0; }
  function put(n) { a.value = n > 0 ? Math.min(n, 9999999).toLocaleString("en-IN") : ""; }
  function does(n, c) {
    var u = UNIT[c], k = u ? Math.floor(n / u[0]) : 0;
    if (!n) return "";
    if (k) return "Thank you! This is enough for " + (k > 1 ? k.toLocaleString("en-IN") + u[2] : u[1]) + ".";
    if (u) return "Thank you! This helps towards " + u[1] + " (" + rs(u[0]) + ").";
    return "Thank you! " + (c === "Environment" ? "This goes to our Environment work." : "This goes where it is needed most.");
  }

  /* The amounts change with the programme. */
  function fill() {
    var c = cause().value;
    if (c === shown) return;
    var pic = cause().parentNode.querySelector("img"), box = f.querySelector(".tk-pic");
    box.hidden = !pic;
    if (pic) box.firstElementChild.src = pic.src;
    if (grid) {
      var set = NEEDS[c] || GENERAL;
      if (shown && fromCard && !set.some(function (x) { return x[0] === num(); })) { a.value = ""; fromCard = false; }
      grid.textContent = "";
      cards = set.map(function (x) {
        var b = document.createElement("button"), h = document.createElement("b"), s = document.createElement("span");
        b.type = "button"; b.className = "amt-card"; b.dataset.amt = x[0];
        h.textContent = rs(x[0]); s.textContent = x[1];
        b.appendChild(h); b.appendChild(s);
        b.addEventListener("click", function () { put(x[0]); fromCard = true; paint(); });
        grid.appendChild(b);
        return b;
      });
      $("asay").textContent = (NEEDS[c] ? "What " + c + " needs. " : "What our programmes need. ") + "Tap a line to choose it.";
    }
    shown = c;
  }

  var STEPS = [100, 200, 500, 1000, 1500, 2000, 3000, 5000, 6000, 10000, 15000, 25000, 50000, 75000, 100000], sl = $("sl");
  function knob(n) {
    var i = 0;
    while (i < 14 && STEPS[i + 1] <= n) i++;
    sl.value = i;
    sl.setAttribute("aria-valuetext", n ? rs(n) : "No amount yet");
    sl.style.setProperty("--p", i / 14 * 100 + "%");
  }
  function paint() {
    fill();
    var n = num();
    knob(n);
    a.classList.toggle("long", a.value.length > 7);
    if (n && a.getAttribute("aria-invalid")) { a.removeAttribute("aria-invalid"); say(""); }
    $("does").textContent = does(n, cause().value);
    $("less").disabled = !n;
    f.querySelector('[data-sum="cause"]').textContent = cause().value;
    f.querySelector('[data-sum="amount"]').textContent = n ? rs(n) : "₹ 0";
    cards.forEach(function (c) { c.setAttribute("aria-pressed", String(+c.dataset.amt === n)); });
  }

  sl.addEventListener("input", function (e) { e.stopPropagation(); put(STEPS[+sl.value]); fromCard = false; paint(); });
  /* Commas while typing, with the cursor staying where it was. */
  a.addEventListener("input", function () {
    fromCard = false;
    var left = a.value.slice(a.selectionStart).replace(/\D/g, "").length;
    put(num());
    for (var i = a.value.length; left && i > 0; i--) if (/\d/.test(a.value[i - 1])) left--;
    while (i > 0 && !/\d/.test(a.value[i - 1])) i--;
    a.setSelectionRange(i, i);
  });
  function add(d) { if (!fixed) { put(Math.max(0, num() + d)); fromCard = false; paint(); } }
  $("less").addEventListener("click", function () { add(-100); });
  $("more").addEventListener("click", function () { add(100); });
  a.addEventListener("keydown", function (e) {
    var at = a.selectionStart;
    if (e.key === "Delete" && at === a.selectionEnd && a.value[at] === ",") a.setSelectionRange(at + 1, at + 1);
    if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); add(e.key === "ArrowUp" ? 100 : -100); }
  });

  /* A slip in the PAN is pointed out, but never stops a donation. */
  var pan = $("d-pan");                             // not on the member page
  if (pan) pan.addEventListener("change", function () {
    var v = pan.value = pan.value.toUpperCase().replace(/[\s-]/g, "");
    $("d-pan-say").textContent = !v || /^[A-Z]{5}\d{4}[A-Z]$/.test(v) ? "" : "Please check your PAN. It has 5 letters, 4 numbers and 1 letter.";
  });

  /* ---- one short step at a time ---- */
  var panes = all(".pane"), path = all(".path li"), at = 0;
  function say(x) { $("sd").textContent = x; }
  function wrong(k) {
    return all("input, select, textarea", panes[k]).filter(function (x) { return x === a ? num() < 1 : !x.checkValidity(); })[0];
  }
  function show(k, quiet) {
    at = k; say("");
    panes.forEach(function (p, n) { p.hidden = n !== k; });
    path.forEach(function (l, n) {
      var b = l.firstChild;
      l.className = n === k ? "now" : n < k ? "done" : "";
      b.firstChild.textContent = n < k ? "✓" : n + 1;
      if (n === k) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
    });
    $("prev").hidden = !k; $("next").hidden = k === 2; $("go").hidden = k !== 2;
    if (quiet) return;
    panes[k].querySelector("legend").focus({ preventScroll: true });
    var y = f.getBoundingClientRect().top;
    if (y < 0 || y > 300) scrollTo({ top: scrollY + y - 116, behavior: "smooth" });
  }
  function stop(b) {
    b.setAttribute("aria-invalid", "true"); b.focus();
    var l = f.querySelector('label[for="' + b.id + '"]');
    say(b === a ? "Please choose an amount first." : b.value && b.type === "email" ? "Please check the email address." : "Please fill in: " + (l ? l.textContent.replace(" *", "") : "this field") + ".");
  }
  /* Go to step k, or stop at the first thing missing on the way. */
  function to(k) {
    for (var n = 0; n < k; n++) {
      var b = wrong(n);
      if (b) { if (at !== n) show(n); stop(b); return; }
    }
    show(k);
  }
  f.addEventListener("input", function (e) {
    if (e.target.getAttribute("aria-invalid") && e.target !== a && e.target.checkValidity()) { e.target.removeAttribute("aria-invalid"); say(""); }
    paint();
  });
  f.addEventListener("change", paint);
  path.forEach(function (l, n) { l.firstChild.addEventListener("click", function () { if (n <= at) show(n); else to(n); }); });
  $("prev").addEventListener("click", function () { show(at - 1); });
  $("next").addEventListener("click", function () { to(at + 1); });
  f.addEventListener("submit", function (e) {
    if (at < 2) { e.preventDefault(); return to(at + 1); }
    for (var n = 0; n < 3; n++) {
      var b = wrong(n);
      if (b) { e.preventDefault(); if (n !== at) show(n); return stop(b); }
    }
    a.value = String(num());                       // the server reads plain digits
  });
  addEventListener("pageshow", function () { put(num()); paint(); });

  f.setAttribute("novalidate", "");
  a.removeAttribute("pattern");
  f.querySelector(".path").hidden = false;
  $("less").hidden = $("more").hidden = f.querySelector(".slide").hidden = fixed;
  put(num());
  paint();
  show(/[?&](category|amount)=/.test(location.search) && f.querySelectorAll('input[name="category"]').length > 1 ? 1 : 0, true);
})();

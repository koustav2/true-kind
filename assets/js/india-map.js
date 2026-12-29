/* The dotted map of India, on the Impact page and on the admin's Places screen.
   The dots are a picture (india-dots.svg, 73 x 73 squares); the pins are placed
   on it by latitude and longitude. TKMap.draw(box, places) can be called again
   with a changed list. Labels are moved to a free side of their pin; one that
   fits nowhere shows when its pin is pointed at. */
(function () {
  "use strict";
  var DEG = 25.9 / 10.4;                                  // squares for one degree, both ways
  function toMap(p) { return { x: (13.625 + (p.lon - 73.86) * DEG) / 73 * 100, y: (46.46 - (p.lat - 18.52) * DEG) / 73 * 100 }; }
  function toPlace(x, y) { return { lon: +((x * .73 - 13.625) / DEG + 73.86).toFixed(3), lat: +(18.52 - (y * .73 - 46.46) / DEG).toFixed(3) }; }

  function label(box) {
    var W = box.clientWidth, H = box.clientHeight, taken = [];
    if (!W) return;
    var pins = [].slice.call(box.querySelectorAll(".im-pin")).map(function (el) {
      var r = (el.classList.contains("main") ? 11 : 8) * (W < 600 && innerWidth <= 600 ? .65 : 1);
      return { el: el, t: el.querySelector("span"), x: parseFloat(el.style.left) * W / 100, y: parseFloat(el.style.top) * H / 100, r: r };
    });
    pins.forEach(function (p) { taken.push([p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r]); p.el.classList.remove("tight"); p.w = p.t.offsetWidth; p.h = p.t.offsetHeight; });
    pins.sort(function (a, b) { return b.r - a.r; });      // the main place chooses first
    /* Who chooses first decides who fits, so a few orders are tried and the one
       that shows the most names, closest to their pins, is kept. */
    var best = null, seed = 7, pad = W < 600 ? 7 : 11;
    for (var turn = 0; turn < 60 && !(best && best.cost === 0); turn++) {
      var order = pins.slice(), used = taken.slice(), got = { cost: 0, at: [] };
      for (var i = order.length - 1; turn && i > 0; i--) { seed = (seed * 16807) % 2147483647; var j = seed % (i + 1), t = order[i]; order[i] = order[j]; order[j] = t; }
      order.forEach(function (p) {
        var w = p.w, h = p.h, g = p.r + 5;
        var ways = [[-w / 2, -g - h], [g, -h / 2], [-g - w, -h / 2], [-w / 2, g], [g - 6, -g - h + 6], [-g - w + 6, -g - h + 6], [g - 6, g - 6], [-g - w + 6, g - 6], [-w * .2, -g - h], [-w * .8, -g - h], [-w * .2, g], [-w * .8, g]];
        var mine = null;
        for (var k = 0; k < ways.length; k++) {
          var o = ways[k], b = [p.x + o[0], p.y + o[1], p.x + o[0] + w, p.y + o[1] + h];
          if (b[0] < 0 || b[1] < 0 || b[2] > W || b[3] > H) continue;
          if (used.some(function (t) { return b[0] < t[2] + 2 && b[2] > t[0] - 2 && b[1] < t[3] + 2 && b[3] > t[1] - 2; })) continue;
          // Close to somebody else's pin it would read as that place's name.
          var near = pins.some(function (q) { return q !== p && b[0] < q.x + q.r + pad && b[2] > q.x - q.r - pad && b[1] < q.y + q.r + pad && b[3] > q.y - q.r - pad; });
          if (!mine || k + (near ? 40 : 0) < mine.c) mine = { c: k + (near ? 40 : 0), b: b, o: o };
        }
        if (mine) { used.push(mine.b); got.cost += mine.c; got.at.push([p, mine.o]); } else got.cost += p.el.classList.contains("main") ? 900 : 300;
      });
      if (!best || got.cost < best.cost) best = got;
    }
    pins.forEach(function (p) {
      var o = best.at.filter(function (x) { return x[0] === p; })[0];
      if (o) o = o[1];
      else { p.el.classList.add("tight"); o = [Math.max(-p.x, Math.min(W - p.x - p.w, -p.w / 2)), p.y - p.r - 5 - p.h < 0 ? p.r + 5 : -p.r - 5 - p.h]; }
      p.t.style.transform = "translate(" + o[0] + "px," + o[1] + "px)";
    });
  }

  function draw(box, places) {
    [].slice.call(box.querySelectorAll(".im-pin")).forEach(function (p) { p.remove(); });
    places.forEach(function (p) {
      var at = toMap(p), el = document.createElement("div"), t = document.createElement("span");
      el.className = "im-pin" + (p.main ? " main" : "") + (p.now ? " now" : ""); el.style.left = at.x + "%"; el.style.top = at.y + "%";
      if (p.id) el.dataset.id = p.id;
      t.textContent = p.name; el.appendChild(document.createElement("i")); el.appendChild(t); box.appendChild(el);
    });
    label(box);
    if (!box.tkWatch && window.ResizeObserver) { box.tkWatch = new ResizeObserver(function () { label(box); }); box.tkWatch.observe(box); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { label(box); });
  }
  window.TKMap = { draw: draw, toPlace: toPlace };
})();

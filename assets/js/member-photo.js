/* The profile photo: made small in the browser, then saved at once. On the first
   page of a new account (data-keep) it waits in the form for the Submit button. A phone photo
   of 5 MB becomes about 100 KB, which is plenty for the page and the ID card. */
(function () {
  "use strict";
  var form = document.getElementById("photoForm"), file = document.getElementById("ph-file"), say = document.getElementById("ph-say");
  if (!form || !file) return;
  var MOST = 900, KB = 250, keep = form.hasAttribute("data-keep"), has = file.hasAttribute("data-has");
  if (keep) form.addEventListener("submit", function (e) {
    var busy = form.hasAttribute("aria-busy");
    if (!busy && (has || form.elements.photo.value)) return;
    e.preventDefault();
    if (!busy) bad("Please add your photo.");
    file.focus(); form.scrollIntoView({ block: "start" });
  });
  function kb(n) { return n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB"; }
  function bad(t) { say.className = "m-say bad"; say.textContent = t; file.value = ""; form.removeAttribute("aria-busy"); }
  file.addEventListener("change", function () {
    var f = file.files[0], im = new Image();
    if (!f) return;
    form.setAttribute("aria-busy", "true");
    say.className = "m-sub"; say.textContent = "Making the photo smaller…";
    im.onerror = function () { bad("This file is not a photo we can read. Please choose a JPG or PNG."); };
    im.onload = function () {
      var k = Math.min(1, MOST / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"), x = c.getContext("2d"), q = .86, out;
      if (Math.min(im.naturalWidth, im.naturalHeight) < 120) return bad("This photo is very small. Please choose a bigger one.");
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      do { out = c.toDataURL("image/jpeg", q); q -= .1; } while (out.length * .75 > KB * 1024 && q > .4);
      URL.revokeObjectURL(im.src);
      form.elements.photo.value = out;
      if (keep) {
        var pic = form.querySelector(".pic"), img = new Image();
        img.src = out; img.alt = "Your photo"; pic.textContent = ""; pic.appendChild(img);
        form.querySelector('label[for="ph-file"]').textContent = "Change photo"; form.removeAttribute("aria-busy");
        say.textContent = "Your photo is ready: " + kb(f.size) + " is now " + kb(out.length * .75) + "."; return;
      }
      say.textContent = "Saving: " + kb(f.size) + " is now " + kb(out.length * .75) + ".";
      form.submit();
    };
    im.src = URL.createObjectURL(f);
  });
})();

/* Boxes that suggest words while you type (<input list="…">). The browser's own
   suggestion list cannot be styled, so this shows the same words in the list used
   by the dropdowns (select.css). Any other word can still be typed. Without this
   script the browser's own list appears. */
(function () {
  "use strict";
  if (!("popover" in HTMLElement.prototype)) return;
  function setUp(box, n) {
    var data = document.getElementById(box.getAttribute("list"));
    if (!data) return;
    var words = [].map.call(data.options, function (o) { return o.value; }).filter(Boolean), list = document.createElement("ul"), at = -1, picking = false;
    if (!words.length) return;
    list.className = "sg-list"; list.id = "sg-" + n; list.popover = "manual"; list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Suggestions");
    box.removeAttribute("list"); box.autocomplete = "off"; box.classList.add("sg-box");
    box.setAttribute("role", "combobox"); box.setAttribute("aria-autocomplete", "list"); box.setAttribute("aria-controls", list.id); box.setAttribute("aria-expanded", "false");
    box.after(list);

    function isOpen() { return list.matches(":popover-open"); }
    function place() {
      var r = box.getBoundingClientRect(), under = innerHeight - r.bottom - 16, over = r.top - 16, up = under < 180 && over > under;
      list.style.width = r.width + "px"; list.style.left = r.left + "px"; list.style.maxHeight = Math.min(300, up ? over : under) + "px";
      list.style.top = up ? "auto" : r.bottom + 6 + "px"; list.style.bottom = up ? innerHeight - r.top + 6 + "px" : "auto";
    }
    function shut() { if (isOpen()) list.hidePopover(); at = -1; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); }
    function mark(i) {
      at = i;
      [].forEach.call(list.children, function (li, k) { li.classList.toggle("on", k === at); if (k === at) { li.scrollIntoView({ block: "nearest" }); box.setAttribute("aria-activedescendant", li.id); } });
    }
    function open(all) {
      var typed = all ? "" : box.value.trim().toLowerCase(), fits = words.filter(function (w) { return w.toLowerCase().indexOf(typed) > -1; });
      list.textContent = ""; at = -1;
      if (!fits.length) return shut();
      fits.forEach(function (w, i) {
        var li = document.createElement("li"); li.id = list.id + "-" + i; li.textContent = w; li.setAttribute("role", "option");
        li.setAttribute("aria-selected", String(w === box.value)); list.appendChild(li);
      });
      if (!isOpen()) list.showPopover();
      place(); box.setAttribute("aria-expanded", "true"); box.removeAttribute("aria-activedescendant");
    }
    function pick(li) {
      picking = true; box.value = li.textContent;
      box.dispatchEvent(new Event("input", { bubbles: true })); box.dispatchEvent(new Event("change", { bubbles: true }));
      picking = false; shut(); box.focus();
    }
    box.addEventListener("click", function () { if (isOpen()) shut(); else open(true); });
    box.addEventListener("input", function () { if (!picking) open(false); });
    box.addEventListener("blur", shut);
    box.addEventListener("keydown", function (e) {
      var n = list.children.length;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!isOpen()) { open(true); n = list.children.length; } mark(e.key === "ArrowDown" ? (at + 1) % n : (at < 1 ? n : at) - 1); }
      else if (e.key === "Enter" && isOpen() && at > -1) { e.preventDefault(); pick(list.children[at]); }
      else if (e.key === "Escape" && isOpen()) { e.preventDefault(); e.stopPropagation(); shut(); }
    });
    list.addEventListener("mousedown", function (e) { e.preventDefault(); });
    list.addEventListener("click", function (e) { var li = e.target.closest("li"); if (li) pick(li); });
    addEventListener("resize", shut);
    document.addEventListener("scroll", function (e) { if (isOpen() && e.target !== list) place(); }, true);
  }
  function all() { [].forEach.call(document.querySelectorAll("input[list]"), setUp); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", all); else all();
})();

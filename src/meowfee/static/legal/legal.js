// Meowfee legal pages: small enhancements only. Every page works without this file.
// Follows the app's saved light/dark choice, highlights the section being read in the
// table of contents, shows a "back to top" button, and adds a print button.
(function () {
  var root = document.documentElement;
  root.classList.remove("no-js");
  root.classList.add("js");
  try {
    var t = JSON.parse(localStorage.getItem("meowfee.theme") || "{}");
    if (t.mode === "dark" || t.mode === "light") root.dataset.mode = t.mode;
  } catch (e) {}

  function ready() {
    var toc = document.querySelector(".toc");
    var now = document.querySelector(".toc .now");
    var links = Array.prototype.slice.call(document.querySelectorAll(".toc a[href^='#']"));
    var wide = window.matchMedia("(min-width: 960px)");
    var sync = function () { if (toc) toc.open = wide.matches; };
    sync();
    if (wide.addEventListener) wide.addEventListener("change", sync);

    links.forEach(function (a) {
      a.addEventListener("click", function () { if (!wide.matches && toc) toc.open = false; });
    });

    var sections = links.map(function (a) { return document.getElementById(a.getAttribute("href").slice(1)); })
      .filter(Boolean);
    var current = null;
    function mark() {
      var line = window.innerHeight * 0.3, pick = null;
      for (var i = 0; i < sections.length; i++) {
        if (sections[i].getBoundingClientRect().top - line <= 0) pick = sections[i];
      }
      if (pick === current) return;
      current = pick;
      links.forEach(function (a) {
        var on = pick && a.getAttribute("href") === "#" + pick.id;
        if (on) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
      // On phones the closed contents bar shows where you are: "Contents · 7. Location sharing"
      if (now) now.textContent = pick ? "· " + pick.querySelector("h2").textContent.replace(/^(\d+)/, "$1. ") : "";
    }
    var top = document.querySelector(".totop");
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(function () {
        ticking = false;
        mark();
        if (top) top.classList.toggle("show", window.scrollY > 600);
      });
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    onScroll();

    var print = document.querySelector("[data-print]");
    if (print) print.addEventListener("click", function () { window.print(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ready);
  else ready();
})();

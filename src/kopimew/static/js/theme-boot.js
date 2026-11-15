// Runs before first paint (plain script, not a module) so the saved theme
// applies without a flash of the default colours.
(function () {
  // Saved settings from before the rename (voi.*) move to kopimew.*, once.
  try {
    for (var i = localStorage.length - 1; i >= 0; i--) {
      var k = localStorage.key(i);
      if (k && k.indexOf("voi.") === 0) {
        var nk = "kopimew." + k.slice(4);
        if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k));
        localStorage.removeItem(k);
      }
    }
  } catch (e) {}
  try {
    var t = JSON.parse(localStorage.getItem("kopimew.theme") || "{}");
    var dark = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
    var mode = t.mode === "auto" ? (dark ? "dark" : "light") : t.mode === "dark" ? "dark" : "light";  // default: light
    document.documentElement.dataset.theme = t.theme || "kinari";
    document.documentElement.dataset.look = t.look || "calm";
    document.documentElement.dataset.mode = mode;
  } catch (e) {}
})();

// Runs before first paint (plain script, not a module) so the saved theme
// applies without a flash of the default colours.
(function () {
  // Saved settings from before the rename (voi.*) move to meowfee.*, once.
  try {
    for (var i = localStorage.length - 1; i >= 0; i--) {
      var k = localStorage.key(i);
      if (k && k.indexOf("voi.") === 0) {
        var nk = "meowfee." + k.slice(4);
        if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k));
        localStorage.removeItem(k);
      }
    }
  } catch (e) {}
  try {
    var t = JSON.parse(localStorage.getItem("meowfee.theme") || "{}");
    var root = document.documentElement;
    // In the Android app the system splash already showed the cat: the page's own splash is
    // just the page colour then (one launch screen, not two).
    try { if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) root.dataset.native = "1"; } catch (e) {}
    root.dataset.mode = t.mode === "dark" ? "dark" : "light";   // light unless you chose dark (no following the phone)
    // Personal appearance (same rules as themeSet in app/theme.js): the first value of each
    // list is the default and leaves no attribute.
    var opts = { font: ["auto", "readable", "easy"], textsize: ["m", "s", "l", "xl"], motion: ["auto", "reduce"], contrast: ["normal", "more"], hub: ["cards", "list"] };
    for (var a in opts) {
      var v = t[a === "textsize" ? "size" : a];
      if (opts[a].indexOf(v) > 0) root.dataset[a] = v;
    }
    // Today's holiday (app/seasons.js keeps this up to date), unless switched off.
    try {
      var sn = JSON.parse(localStorage.getItem("meowfee.season.now") || "null"), d = new Date();
      var today = d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
      if (t.season !== "off" && sn && sn.id && sn.day === today) root.dataset.season = sn.id;
    } catch (e) {}
    var paper = root.dataset.mode === "dark" ? "#181512" : "#F6F3EC";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = paper;
  } catch (e) {}
})();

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
    var dark = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
    var mode = t.mode === "auto" ? (dark ? "dark" : "light") : t.mode === "dark" ? "dark" : "light";  // default: light
    document.documentElement.dataset.theme = t.theme || "muji";
    document.documentElement.dataset.look = t.look || "calm";
    document.documentElement.dataset.mode = mode;
    // Personal appearance (same rules as themeSet in app/theme.js): the first value
    // of each list is the default and leaves no attribute.
    var opts = { icons: ["line", "soft", "emoji"], font: ["auto", "clean", "readable", "easy", "playful"], textsize: ["m", "s", "l", "xl"],
      density: ["comfy", "compact"], corners: ["round", "soft", "sharp"], motion: ["auto", "reduce"], contrast: ["normal", "more"], hub: ["cards", "list"],
      bg: ["auto", "plain", "dots", "grid", "lined", "gingham", "hearts", "stars", "stripes", "waves", "linen", "wood"] };
    for (var a in opts) {
      var v = t[a === "textsize" ? "size" : a];
      if (opts[a].indexOf(v) > 0) document.documentElement.dataset[a] = v;
    }
    document.documentElement.dataset.icons = opts.icons.indexOf(t.icons) >= 0 ? t.icons : "line";
    // The rounded calm font is the only one from Google Fonts: load it only when in use.
    if (t.look !== "cafe" && (!t.font || t.font === "auto")) {
      var l = document.createElement("link");
      l.id = "calm-fonts"; l.rel = "stylesheet";
      l.href = "https://fonts.googleapis.com/css2?family=Kiwi+Maru:wght@400;500&family=Zen+Maru+Gothic:wght@400;500;700&display=swap";
      document.head.appendChild(l);
    }
  } catch (e) {}
})();

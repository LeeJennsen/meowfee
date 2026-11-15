// Runs before first paint (plain script, not a module) so the saved theme
// applies without a flash of the default colours.
(function () {
  try {
    var t = JSON.parse(localStorage.getItem("voi.theme") || "{}");
    var dark = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches;
    var mode = t.mode === "auto" ? (dark ? "dark" : "light") : t.mode === "dark" ? "dark" : "light";  // default: light
    document.documentElement.dataset.theme = t.theme || "kinari";
    document.documentElement.dataset.look = t.look || "calm";
    document.documentElement.dataset.mode = mode;
  } catch (e) {}
})();

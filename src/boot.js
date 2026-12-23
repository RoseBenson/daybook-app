// Runs before the page paints, so the chosen theme is in place from the first frame. Nobody who has not chosen is ever
// switched to dark by their system setting: the default is light. The choice is kept by theme.js under the same key.
(function () {
  var t = "light";
  try {
    var s = JSON.parse(localStorage.getItem("daybook.theme") || "null");
    if (s && s.themeSet) t = s.contrast ? "contrast" : s.theme === "dark" ? "dark" : "light";
  } catch (e) { /* storage blocked: stay light */ }
  document.documentElement.dataset.theme = t;
  var m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute("content", t === "light" ? "#e8effd" : t === "dark" ? "#050b1d" : "#000000");
})();

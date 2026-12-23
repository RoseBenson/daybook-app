// Theme: Light is the default for everyone who has not chosen. The choice (and a themeSet flag, so "unchosen" is distinguishable
// from "chose light") lives in localStorage under its own key, apart from the venue records. High contrast sits on top of it.
const KEY = "daybook.theme";
const COLOURS = { light: "#e8effd", dark: "#050b1d", contrast: "#000000" };
export function getTheme() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s && s.themeSet) return { theme: s.theme === "dark" ? "dark" : "light", contrast: !!s.contrast, themeSet: true };
  } catch { /* storage blocked */ }
  return { theme: "light", contrast: false, themeSet: false };
}
export const effective = (t = getTheme()) => (t.contrast ? "contrast" : t.theme);
export function applyTheme(t = getTheme()) {
  const e = effective(t);
  document.documentElement.dataset.theme = e;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", COLOURS[e]);
}
export function setTheme(patch) {
  const next = { ...getTheme(), ...patch, themeSet: true };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* keep for this visit only */ }
  applyTheme(next);
  return next;
}

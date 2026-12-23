import * as C from "./core.js";
import { load, save, persistent } from "./store.js";
import { exampleData } from "./demo.js";
import { getTheme, setTheme } from "./theme.js?v=5";

const main = document.getElementById("main");
const live = document.getElementById("live");
let data = load();
let flash = "";
let animate = true; // entrance motion (dial sweep, count-up) runs when you arrive on a page, not every time a tick redraws it
let justDone = null; // the check that was just recorded, so only its tick animates
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---- tiny DOM helpers (text only, never HTML, so nothing typed by a user can run as code) ----
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  const late = {};
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v; // via the style object: the page's CSP forbids style attributes
    else if (k === "value" || k === "checked") late[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  for (const [k, v] of Object.entries(late)) el[k] = v;
  return el;
}
const NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs, ...kids) { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs ?? {})) el.setAttribute(k, v); el.append(...kids.flat().filter((k) => k != null).map((k) => (k.nodeType ? k : document.createTextNode(String(k))))); return el; }
// the hero gauge: a 270 degree dial with tick marks and a sweeping arc (pathLength 100 keeps the dash maths in percent)
function dial(pct, state) {
  const ticks = [];
  for (let i = 0; i <= 30; i++) {
    const a = ((135 + i * 9) * Math.PI) / 180, r1 = i % 5 === 0 ? 89 : 93, r2 = 98;
    ticks.push(`M${(100 + r1 * Math.cos(a)).toFixed(1)} ${(100 + r1 * Math.sin(a)).toFixed(1)}L${(100 + r2 * Math.cos(a)).toFixed(1)} ${(100 + r2 * Math.sin(a)).toFixed(1)}`);
  }
  const arc = { cx: 100, cy: 100, r: 78, pathLength: 100, transform: "rotate(135 100 100)" };
  return svg("svg", { viewBox: "0 0 200 200", class: "dial " + state, "aria-hidden": "true", focusable: "false" },
    svg("path", { d: ticks.join(""), class: "dial-ticks" }), svg("circle", { ...arc, class: "dial-bg", "stroke-dasharray": "75 100" }),
    svg("circle", { ...arc, class: "dial-fg" + (animate ? " sweep" : ""), "stroke-dasharray": `${(Math.max(0, Math.min(100, pct)) * 0.75).toFixed(2)} 100` }));
}
// a big numeral that counts up when you arrive on the page (not at all if you prefer reduced motion)
function numeral(to, cls = "num") {
  const el = h("span", { class: cls, "aria-hidden": "true" }, String(to));
  if (animate && !reduced() && to > 0) {
    const t0 = performance.now(), ms = 800; el.textContent = "0";
    const step = (now) => { const k = Math.min(1, (now - t0) / ms); el.textContent = String(Math.round(to * (1 - (1 - k) ** 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step); setTimeout(() => (el.textContent = String(to)), ms + 150);
  }
  return el;
}
// the readings recorded for a check, oldest first, newest 14
const history = (chk) => C.live(data).filter((x) => x.checkId === chk.id && x.value != null && Number.isFinite(Number(x.value))).sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? ""))).slice(-14);
// the part of the scale a reading may sit in, with some room either side so you can see how near the edge it is
function scale(chk, vals = []) {
  const { min, max } = chk, lim = [min, max].filter((x) => x != null), span = Math.max(6, Math.abs(lim[0] ?? 0) * 0.25);
  let lo = min != null ? min - (max != null ? (max - min) * 0.7 : span) : max - span * 2.2, hi = max != null ? max + (min != null ? (max - min) * 0.7 : span) : min + span * 2.2;
  for (const v of vals) { lo = Math.min(lo, v - 0.5); hi = Math.max(hi, v + 0.5); }
  return { lo, hi, pos: (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)) };
}
// the in-range band with a marker for the latest reading (decorative: the numbers and words are always beside it)
function band(chk, value) {
  const s = scale(chk, value != null ? [value] : []), from = chk.min != null ? s.pos(chk.min) : 0, to = chk.max != null ? s.pos(chk.max) : 100;
  const ok = value != null && C.evaluateReading(chk, value).ok;
  const el = h("div", { class: "band", "aria-hidden": "true" }, h("i", { class: "zone", style: `left:${from}%;width:${to - from}%` }), h("i", { class: "mk " + (value == null ? "none" : ok ? "ok" : "bad"), style: `left:${value == null ? 0 : s.pos(value)}%` }));
  el.update = (v) => { const m = el.querySelector(".mk"), good = Number.isFinite(v) && C.evaluateReading(chk, v).ok; m.className = "mk " + (!Number.isFinite(v) ? "none" : good ? "ok" : "bad"); m.style.left = (Number.isFinite(v) ? s.pos(v) : 0) + "%"; };
  return el;
}
// a small trend line of the last readings, with the allowed range shaded behind it
function spark(chk, rows) {
  const vals = rows.map((x) => Number(x.value)), s = scale(chk, vals), W = 140, H = 40, y = (v) => (H - 4 - (s.pos(v) / 100) * (H - 8)).toFixed(1), xs = (i) => (vals.length < 2 ? W / 2 : 4 + (i * (W - 8)) / (vals.length - 1)).toFixed(1);
  const top = chk.max != null ? +y(chk.max) : 2, bot = chk.min != null ? +y(chk.min) : H - 2;
  const last = vals.length - 1, lastOk = vals.length && C.evaluateReading(chk, vals[last]).ok;
  return svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "spark", "aria-hidden": "true", focusable: "false", preserveAspectRatio: "none" },
    svg("rect", { x: 0, y: top, width: W, height: Math.max(1, bot - top), class: "spark-zone" }),
    vals.length > 1 ? svg("polyline", { points: vals.map((v, i) => `${xs(i)},${y(v)}`).join(" "), class: "spark-line" }) : null,
    vals.length ? svg("line", { x1: xs(last), y1: y(vals[last]), x2: xs(last), y2: Number(y(vals[last])) + 0.01, class: "spark-dot " + (lastOk ? "ok" : "bad") }) : null);
}
const ICONS = {
  sun: "M10 6.2a3.8 3.8 0 100 7.6 3.8 3.8 0 000-7.6zM10 2v2M10 16v2M2 10h2M16 10h2M4.3 4.3l1.4 1.4M14.3 14.3l1.4 1.4M4.3 15.7l1.4-1.4M14.3 5.7l1.4-1.4",
  moon: "M16.5 11.6A6.8 6.8 0 018.4 3.5a6.8 6.8 0 108.1 8.1z",
  contrast: "M10 2.8a7.2 7.2 0 100 14.4 7.2 7.2 0 000-14.4zM10 2.8v14.4M10 5.5a4.5 4.5 0 010 9z",
  temp: "M8 11.5V4.8a2 2 0 114 0v6.7a3.4 3.4 0 11-4 0zM10 8v6",
  alert: "M10 3.5l7 12.5H3L10 3.5zM10 8.5v3.2M10 14v.01",
  "#/": "M3.5 5.5l1.7 1.7 3-3.2M3.5 11.5l1.7 1.7 3-3.2M11 6h6M11 12h6M3.5 17.5h13",
  "#/incidents": "M10 3.5l7 12.5H3L10 3.5zM10 8.5v3.2M10 14v.01",
  "#/documents": "M6 3h6l4 4v10H6V3zM12 3v4h4M8.5 11h5M8.5 14h5",
  "#/training": "M10 4a3 3 0 100 6 3 3 0 000-6zM4.5 17c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5",
  "#/report": "M4 16V8M9 16V4M14 16v-6M3 17.5h14",
  "#/settings": "M4 6h8M15 6h1M4 14h1M8 14h8M12 4v4M8 12v4",
  help: "M7.6 7.8a2.5 2.5 0 114 2c-.9.6-1.6 1.1-1.6 2.2M10 14.6v.01M10 2.8a7.2 7.2 0 100 14.4 7.2 7.2 0 000-14.4z", check: "M5 10.5l3.2 3.2L15 6.5", plus: "M10 4v12M4 10h12", x: "M5.5 5.5l9 9M14.5 5.5l-9 9",
};
const icon = (key) => svg("svg", { viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", "stroke-width": "1.7", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false" }, svg("path", { d: ICONS[key] }));

// replaceChildren, but skipping null and false so optional pieces do not show up as the word "null"
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false));
const say = (msg) => { live.textContent = ""; setTimeout(() => (live.textContent = msg), 30); };
const commit = () => save(data);
const nowIso = () => new Date().toISOString();
const nowHM = () => new Date().toTimeString().slice(0, 5);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const fmt = (iso) => { if (!iso) return ""; const d = new Date(iso + "T00:00:00"); const y = d.getFullYear() !== new Date().getFullYear(); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(y ? { year: "numeric" } : {}) }); };
const heading = (t) => h("h1", { tabindex: "-1" }, t);
const notice = (kind, ...kids) => h("div", { class: "notice " + kind, role: kind === "bad" ? "alert" : false }, ...kids);
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "venue";

// a labelled form control with its hint and error wired up for screen readers
function field(o, errors = {}) {
  const err = errors[o.errKey ?? o.id];
  const desc = [o.hint ? o.id + "-hint" : "", err ? o.id + "-err" : ""].filter(Boolean).join(" ") || false;
  const common = { id: o.id, name: o.id, "aria-describedby": desc, "aria-invalid": err ? "true" : false, "aria-required": o.required ? "true" : false, autocomplete: o.autocomplete ?? "off", list: o.list };
  let ctl;
  if (o.type === "textarea") ctl = h("textarea", { ...common, rows: o.rows ?? 3, value: o.value ?? "" });
  else if (o.type === "select") { ctl = h("select", common, ...o.options.map(([v, l]) => h("option", { value: v }, l))); ctl.value = o.value ?? ""; }
  else ctl = h("input", { ...common, type: o.type ?? "text", min: o.min, max: o.max, step: o.step, inputmode: o.inputmode, value: o.value ?? "" });
  return h("div", { class: "field" }, h("label", { for: o.id }, o.label, o.required ? h("span", { class: "sr" }, " (required)") : ""), o.hint && h("p", { class: "hint", id: o.id + "-hint" }, o.hint), ctl, err && h("p", { class: "err", id: o.id + "-err" }, err));
}
const errorSummary = (errors, root) => Object.keys(errors).length > 0 && h("div", { class: "notice bad", role: "alert", tabindex: "-1", id: "err-summary" }, h("p", {}, h("strong", {}, `Please fix ${plural(Object.keys(errors).length, "thing")}:`)),
  h("ul", {}, ...Object.entries(errors).map(([k, m]) => h("li", {}, h("a", { href: "#", onclick: (e) => { e.preventDefault(); (root ?? document).querySelector("#" + CSS.escape(k))?.focus(); } }, m)))));
const val = (root, id) => root.querySelector("#" + CSS.escape(id))?.value ?? "";

// ---- navigation ----------------------------------------------------------
const NAV = [["#/", "Today"], ["#/incidents", "Incidents"], ["#/documents", "Documents"], ["#/training", "Training"], ["#/report", "Report"], ["#/settings", "Settings"]];
// the Light / Dark switch is always in the header; High contrast sits beside it on wide screens and in the footer everywhere
function paintTools(current) {
  const th = getTheme(), pick = (k) => !th.contrast && th.theme === k;
  const setT = (patch, msg, key, box) => { setTheme(patch); paintTools(current); say(msg); document.getElementById(box)?.querySelector(`[data-k="${key}"]`)?.focus(); };
  const sw = (box) => h("div", { class: "themeswitch", role: "group", "aria-label": "Colour theme" }, [["light", "sun", "Light"], ["dark", "moon", "Dark"]].map(([k, ic, label]) => h("button", { class: "tsw", type: "button", "data-k": k, "aria-pressed": pick(k) ? "true" : "false", onclick: () => setT({ theme: k, contrast: false }, label + " theme on.", k, box) }, icon(ic), h("span", {}, label))));
  const hc = (box) => h("button", { class: "tbtn hcbtn", type: "button", title: "High contrast colours (black and yellow)", "data-k": "contrast", "aria-pressed": th.contrast ? "true" : "false", onclick: () => setT({ contrast: !th.contrast }, th.contrast ? "High contrast off." : "High contrast on.", "contrast", box) }, icon("contrast"), h("span", {}, "High contrast"));
  put(document.getElementById("tools"), sw("tools"), hc("tools"), h("a", { class: "tbtn helpbtn", href: "#/guide", "aria-label": "How to use Daybook", title: "How to use Daybook" }, icon("help"), h("span", {}, "How to use")));
  put(document.getElementById("foottools"), hc("foottools"));
}
function paintNav(current) {
  paintTools(current);
  const a = data.venue ? C.attention(data, C.today()) : null;
  const badge = { "#/": a?.overdue, "#/incidents": a?.openIncidents, "#/documents": a?.docs, "#/training": a?.training };
  document.getElementById("nav").replaceChildren(...NAV.map(([href, label]) => h("li", {}, h("a", { href, "aria-current": href === current ? "page" : false }, h("span", { class: "ni" }, icon(href)), h("span", { class: "nl" }, label),
    badge[href] ? h("span", { class: "pill" }, String(badge[href]), h("span", { class: "sr" }, href === "#/" ? " overdue" : href === "#/incidents" ? " open" : " expiring")) : null))));
}

// ---- welcome: set up the venue --------------------------------------------
function venueFields(v, errors) {
  return [
    field({ id: "name", label: "Venue name", value: v.name, required: true, autocomplete: "organization" }, errors),
    field({ id: "type", label: "What sort of place is it?", type: "select", value: v.type, hint: "This picks a starter list of checks. You can switch any check off or add your own afterwards.", options: [["", "Choose one"], ...C.VENUE_TYPES.map((t) => [t.id, t.label])] }, errors),
    h("fieldset", { "aria-describedby": errors.openDays ? "openDays-err" : false }, h("legend", {}, "Which days are you open?"), h("p", { class: "hint" }, "Daily checks only count on these days."),
      h("div", { class: "seg", id: "openDays" }, [1, 2, 3, 4, 5, 6, 0].map((n) => h("label", { class: "chip" }, h("input", { type: "checkbox", class: "sr", name: "openDays", value: String(n), checked: v.openDays.includes(n) }), h("span", {}, C.DAYS[n])))),
      errors.openDays && h("p", { class: "err", id: "openDays-err" }, errors.openDays)),
    field({ id: "responsible", label: "Responsible person (optional)", value: v.responsible, hint: "Whoever is in charge of health and safety. Shown on reports." }, errors),
    field({ id: "address", label: "Address (optional)", type: "textarea", rows: 2, value: v.address }, errors),
  ];
}
const readVenue = (root) => ({ name: val(root, "name"), type: val(root, "type"), responsible: val(root, "responsible"), address: val(root, "address"), openDays: [...root.querySelectorAll("input[name=openDays]:checked")].map((x) => Number(x.value)) });

function welcomeView() {
  let errors = {}, draft = { name: "", type: "", responsible: "", address: "", openDays: [1, 2, 3, 4, 5, 6, 0] };
  const wrap = h("div");
  function paint(focus) {
    const form = h("form", { class: "setup", novalidate: true, onsubmit: (e) => {
      e.preventDefault(); draft = readVenue(form);
      const r = C.startVenue(draft, C.today(), data);
      if (!r.ok) { errors = r.errors; paint("#err-summary"); say("The form needs a few changes."); return; }
      data = r.value; commit(); flash = "Your checks are ready. Start with today's list."; location.hash = "#/"; route(true);
    } }, ...venueFields(draft, errors), h("div", { class: "row" }, h("button", { class: "btn", type: "submit" }, "Create my checks")));
    put(wrap, h("p", { class: "eyebrow" }, "Welcome"), heading("Set up your venue"),
      h("p", { class: "lede" }, "Daybook gives you a ready-made daily routine: fire safety, food safety, cleaning and more. Tick things off, log temperatures, record incidents and print a report an inspector will understand."),
      errorSummary(errors, wrap) || null, form,
      h("div", { class: "card", style: "margin-top:1.4rem" }, h("h2", { style: "margin:0 0 .3rem;font-size:1.15rem" }, "Just looking?"), h("p", { class: "hint" }, "Load an invented pub with two weeks of history to see how it looks when it is in use."),
        h("button", { class: "btn ghost", type: "button", onclick: () => { data = exampleData(C.today()); commit(); flash = "Example venue loaded. Everything here is invented."; location.hash = "#/"; route(true); } }, "Load the example venue")),
      h("div", { class: "card", style: "margin-top:1rem" }, h("h2", { style: "margin:0 0 .3rem;font-size:1.15rem" }, "Already use Daybook?"), h("p", { class: "hint" }, "Restore a backup file to carry on where you left off, for example on a new device."),
        h("div", { class: "field" }, h("label", { for: "wfile" }, "Backup file"), h("input", { id: "wfile", type: "file", accept: "application/json,.json", onchange: async (e) => {
          const f = e.target.files[0]; if (!f) return; const r = f.size > 20e6 ? { ok: false, error: "That file is too large to be a Daybook backup." } : C.parseImport(await f.text());
          if (!r.ok) { flash = r.error; errors = { wfile: r.error }; return paint("#err-summary"); }
          data = C.mergeData(data, r.data).data; commit(); flash = "Backup restored."; location.hash = "#/"; route(true); } }))));
    if (focus) wrap.querySelector(focus)?.focus();
  }
  paint();
  return { title: "Welcome", node: wrap };
}

// ---- today ---------------------------------------------------------------
const AREA_ORDER = ["Fire safety", "Food safety", "Health and safety", "Cleaning", "Venue"];
function todayView() {
  const t = C.today(), a = C.attention(data, t), p = C.progress(data, t);
  const root = h("div");
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 100;
  const dateStr = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  root.append(h("p", { class: "eyebrow" }, dateStr), heading(data.venue.name));
  if (!persistent) root.append(notice("warn", h("p", {}, h("strong", {}, "This browser is blocking storage. "), "Records will be lost when you close the tab. Download a backup from ", h("a", { href: "#/settings" }, "Settings"), " after each session.")));
  if (flash) { root.append(notice("", h("p", {}, flash))); say(flash); flash = ""; }
  if (data.meta.example) root.append(h("div", { class: "callout" }, h("p", {}, "You are looking at an invented example venue, so you can see how Daybook works."), h("button", { class: "btn small", type: "button", onclick: () => { data = C.newData(); commit(); location.hash = "#/"; route(true); say("Example removed. Set up your own venue."); } }, "Remove the example and set up my venue")));
  const chips = [[a.overdue, "overdue", "#/", "bad", "checks"], [a.problems, "problem" + (a.problems === 1 ? "" : "s") + " this week", "#/report", "bad"], [a.docs, "document" + (a.docs === 1 ? "" : "s") + " expiring", "#/documents", "warn"], [a.training, "training expiring", "#/training", "warn"], [a.openIncidents, "open incident" + (a.openIncidents === 1 ? "" : "s"), "#/incidents", "warn"]].filter((c) => c[0]);
  const orderAll = C.sortTodayList(C.todayList(data, t)).filter((x) => x.status.state !== "closed");
  const tiles = orderAll.map((x) => h("span", { class: "tile " + (x.status.state === "done" ? "done" : x.status.state === "overdue" ? "overdue" : ""), "data-area": x.check.area, "aria-hidden": "true" }));
  const summary = p.total ? `${p.done} of ${p.total} checks done today` : "No checks due today";
  const state = a.overdue ? "bad" : p.total && p.left === 0 ? "ok" : p.total ? "warn" : "ok";
  const stateWord = a.overdue ? "Overdue items" : p.total && p.left === 0 ? "All clear" : p.total ? "Checks due" : "Quiet day";
  const hero = h("section", { class: "bx hero st-" + state, "aria-labelledby": "h-hero" },
    h("div", { class: "dialwrap" }, dial(pct, state), h("div", { class: "dialc", "aria-hidden": "true" }, numeral(p.total ? p.left : 0), h("span", { class: "cap" }, "left today"))),
    h("div", { class: "herotext" }, h("p", { class: "eyebrow" }, "Shift board"), h("h2", { id: "h-hero" }, p.total === 0 ? "Nothing is due today" : p.left === 0 ? "Everything for today is done" : `${plural(p.left, "check")} to do today`),
      h("p", { class: "state " + state }, h("i", { class: "led", "aria-hidden": "true" }), stateWord),
      h("p", { class: "herosub" }, p.total ? `${p.done} of ${p.total} done.${a.overdue ? ` ${plural(a.overdue, "check")} from an earlier day ${a.overdue === 1 ? "was" : "were"} missed.` : ""}` : "Enjoy the quiet. Records and documents are still on the other pages."),
      p.total ? h("div", { class: "tiles", role: "img", "aria-label": summary }, tiles) : null,
      p.total ? h("ul", { class: "legend", "aria-hidden": "true" }, h("li", {}, h("span", { class: "tile done" }), "done"), h("li", {}, h("span", { class: "tile" }), "to do"), h("li", {}, h("span", { class: "tile overdue" }), "missed")) : null,
      chips.length ? h("ul", { class: "chips", "aria-label": "Needs attention" }, chips.map(([n, label, href, kind]) => h("li", {}, h("a", { class: "chipl " + kind, href }, h("b", {}, String(n)), " ", label)))) : h("p", { class: "eyebrow quiet" }, "Nothing else needs attention")));
  // readings: latest value, in-range LED and a trend line for every temperature check
  const reads = data.checks.filter((c) => c.enabled && c.kind === "reading").map((chk) => ({ chk, hist: history(chk) }));
  const outCount = reads.filter((r) => r.hist.length && !C.evaluateReading(r.chk, Number(r.hist.at(-1).value)).ok).length;
  const temps = h("section", { class: "bx temps " + (outCount ? "st-bad" : "st-ok"), "aria-labelledby": "h-temps" },
    h("div", { class: "bxh" }, h("h2", { id: "h-temps" }, icon("temp"), "Temperatures"), reads.length ? h("span", { class: "badge " + (outCount ? "overdue" : "done") }, outCount ? `${outCount} out of range` : "All in range") : null),
    reads.length ? h("ul", { class: "trows" }, reads.map(({ chk, hist }) => {
      const last = hist.at(-1), v = last ? Number(last.value) : null, ok = last ? C.evaluateReading(chk, v).ok : null;
      return h("li", { class: "trow " + (last ? (ok ? "ok" : "bad") : "none") },
        h("div", { class: "tn" }, h("b", {}, chk.title), h("span", { class: "sub" }, `allowed ${C.limitsText(chk)}`)),
        h("div", { class: "tv" }, last ? h("span", { class: "reading" }, h("b", {}, String(v)), chk.unit ?? "") : h("span", { class: "reading none" }, "none"),
          h("span", { class: "tled" }, h("i", { class: "led", "aria-hidden": "true" }), last ? (ok ? "In range" : "Out of range") : "No reading yet"),
          last ? h("span", { class: "sub" }, last.date === t ? `today${last.time ? " " + last.time : ""}` : fmt(last.date)) : null),
        spark(chk, hist));
    })) : h("p", { class: "hint" }, "No temperature checks are switched on. Add one in Settings."));
  const overdueItems = orderAll.filter((x) => x.status.state === "overdue");
  const over = h("section", { class: "bx over " + (a.overdue ? "st-bad" : "st-ok"), "aria-labelledby": "h-over" },
    h("div", { class: "bxh" }, h("h2", { id: "h-over" }, icon("alert"), "Overdue")),
    h("div", { class: "bigrow" }, numeral(a.overdue), h("span", { class: "sr" }, plural(a.overdue, "check") + " overdue"), h("span", { class: "unit", "aria-hidden": "true" }, a.overdue === 1 ? "check" : "checks")),
    overdueItems.length ? h("ul", { class: "mini" }, overdueItems.slice(0, 3).map((x) => h("li", {}, h("span", {}, x.check.title), h("span", { class: "sub" }, x.status.label)))) : h("p", { class: "state ok" }, h("i", { class: "led", "aria-hidden": "true" }), "Nothing missed"),
    a.problems ? h("p", { class: "sub" }, h("a", { href: "#/report" }, plural(a.problems, "problem") + " found this week")) : null);
  const inc = h("section", { class: "bx inc " + (a.openIncidents ? "st-warn" : "st-ok"), "aria-labelledby": "h-inc" },
    h("div", { class: "bxh" }, h("h2", { id: "h-inc" }, icon("#/incidents"), "Incident book")),
    h("div", { class: "bigrow" }, numeral(a.openIncidents), h("span", { class: "sr" }, plural(a.openIncidents, "incident") + " open"), h("span", { class: "unit", "aria-hidden": "true" }, "open")),
    C.openIncidents(data).length ? h("ul", { class: "mini" }, C.openIncidents(data).slice(0, 2).map((i) => h("li", {}, h("a", { href: "#/incidents/" + i.id }, `${C.INCIDENT_KINDS[i.kind]}${i.location ? " · " + i.location : ""}`), h("span", { class: "sub" }, fmt(i.date))))) : h("p", { class: "state ok" }, h("i", { class: "led", "aria-hidden": "true" }), "None open"),
    h("a", { class: "tl", href: "#/incidents/new" }, icon("plus"), "Record an incident"));
  const cd = (st) => h("span", { class: "cd " + st.state }, st.days < 0 ? [h("b", {}, String(-st.days)), " days overdue"] : st.days === 0 ? h("b", {}, "Today") : [h("b", {}, String(st.days)), st.days === 1 ? " day left" : " days left"]);
  const expiry = (kind, title, ic, n) => {
    const R = REGISTERS[kind], items = C.sortByExpiry(data[kind], t).map((x) => [x, C.expiryStatus(x, t)]).filter(([, s]) => s.state !== "ok" && s.state !== "none").slice(0, 4);
    return h("section", { class: "bx exp " + (items.some(([, s]) => s.state === "expired") ? "st-bad" : items.length ? "st-warn" : "st-ok"), "aria-labelledby": "h-" + kind },
      h("div", { class: "bxh" }, h("h2", { id: "h-" + kind }, icon(ic), title), n ? h("span", { class: "badge " + (items.some(([, s]) => s.state === "expired") ? "overdue" : "due") }, `${n} expiring`) : null),
      items.length ? h("ul", { class: "xrows" }, items.map(([x, s]) => h("li", { class: "xrow " + s.state }, h("div", {}, h("a", { href: `#/${kind}/${x.id}` }, R.name(x)), h("span", { class: "sub" }, R.sub(x) + (R.sub(x) ? " · " : "") + s.label)), cd(s))))
        : h("p", { class: "state ok" }, h("i", { class: "led", "aria-hidden": "true" }), kind === "documents" ? (data.documents.length ? "Everything in date" : "No documents added yet") : (data.training.length ? "Everything in date" : "No training added yet")));
  };
  root.append(h("div", { class: "dash" }, hero, temps, over, inc, expiry("documents", "Certificates and licences", "#/documents", a.docs), expiry("training", "Training", "#/training", a.training)));
  if (!data.meta.guideSeen) root.append(h("div", { class: "callout" }, h("p", {}, "New here? A two-minute guide shows how Daybook works."), h("div", { class: "row" }, h("a", { class: "btn small", href: "#/guide" }, "Open the guide"), h("button", { class: "btn ghost small", type: "button", onclick: () => { data.meta.guideSeen = true; commit(); refresh(); } }, "Dismiss"))));
  const list = C.sortTodayList(C.todayList(data, t));
  const groups = new Map();
  for (const it of list.filter((x) => x.status.state !== "closed")) { const k = it.check.area; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(it); }
  const areas = [...groups.keys()].sort((x, y) => (AREA_ORDER.indexOf(x) + 1 || 99) - (AREA_ORDER.indexOf(y) + 1 || 99) || x.localeCompare(y));
  for (const area of areas) {
    const items = groups.get(area), left = items.filter((x) => ["due", "overdue"].includes(x.status.state)).length;
    root.append(h("section", { class: "group", "data-area": area, "aria-labelledby": "g-" + area.replace(/\W/g, "") }, h("h2", { id: "g-" + area.replace(/\W/g, "") }, h("span", { class: "tag" }, h("span", { class: "dot", "aria-hidden": "true" }), area), left ? h("span", { class: "badge due" }, `${left} to do`) : h("span", { class: "badge done" }, "All done")),
      h("ul", { class: "list" }, items.map((it) => checkCard(it, t)))));
  }
  const closed = list.filter((x) => x.status.state === "closed");
  if (closed.length) root.append(h("p", { class: "hint", style: "margin-top:1.4rem" }, `${plural(closed.length, "daily check")} not shown because you are closed today.`));
  if (!list.length) root.append(notice("", h("p", {}, "You have switched every check off. Turn some back on in "), h("a", { href: "#/settings" }, "Settings"), "."));
  return { title: "Today", node: root };
}

function checkCard(it, t) {
  const { check: chk, status: st } = it;
  let mode = null; // "record" | "undo"
  const li = h("li", { class: "card chk s-" + st.state, "data-id": chk.id, "data-area": chk.area });
  const stateBadge = { done: "done", due: "due", overdue: "overdue", soon: "soon" }[st.state];
  const lastText = st.last ? `Last: ${st.last.value != null ? `${st.last.value}${chk.unit ?? ""} · ` : ""}${st.last.by}${st.last.date === t ? (st.last.time ? " at " + st.last.time : " today") : ", " + fmt(st.last.date)}` : "Not recorded yet";
  function paint(focus) {
    const isDone = st.state === "done";
    const tick = h("button", { type: "button", class: "tickbtn" + (isDone ? (st.done?.result === "fail" ? " is-done is-bad" : " is-done") : "") + (isDone && justDone === chk.id ? " just" : ""), "aria-label": isDone ? `${chk.title}: done${st.done?.result === "fail" ? " with a problem" : ""}` : `Record ${chk.title}`, "aria-disabled": isDone ? "true" : false,
      onclick: () => { if (isDone) return; if (chk.kind === "tick" && data.meta.lastBy) { quickDone(); } else { mode = "record"; paint("#" + CSS.escape(chk.id + "-by") + ",#" + CSS.escape(chk.id + "-value")); } } }, icon(st.done?.result === "fail" ? "x" : "check"));
    const acts = h("div", { class: "row acts" },
      !isDone && chk.kind === "tick" && h("button", { class: "btn small", type: "button", onclick: () => (data.meta.lastBy ? quickDone() : ((mode = "record"), paint(`#${CSS.escape(chk.id + "-by")}`))) }, "Mark done"),
      !isDone && h("button", { class: "btn ghost small", type: "button", "aria-expanded": mode === "record" ? "true" : "false", onclick: () => { mode = mode === "record" ? null : "record"; paint(mode ? `#${CSS.escape(chk.id + "-by")}` : null); } }, chk.kind === "reading" ? "Enter reading" : "Record with details"),
      isDone && st.done && h("button", { class: "btn ghost small", type: "button", onclick: () => { mode = mode === "undo" ? null : "undo"; paint(mode ? `#${CSS.escape(chk.id + "-why")}` : null); } }, "Undo"));
    put(li, h("div", { class: "chkrow" }, tick, h("div", {}, h("h3", {}, chk.title), h("p", { class: "sub" }, `${C.FREQS[chk.freq]} · `, h("span", { class: "badge " + stateBadge }, st.label), chk.kind === "reading" ? ` · allowed ${C.limitsText(chk)}` : ""), h("p", { class: "sub" }, lastText), chk.kind === "reading" ? band(chk, st.last && st.last.value != null ? Number(st.last.value) : null) : null), acts),
      mode === "record" ? recordPanel(chk, t, () => { mode = null; justDone = chk.id; refresh(`[data-id="${CSS.escape(chk.id)}"] .tickbtn`); }, () => { mode = null; paint(); }) : null,
      mode === "undo" ? undoPanel(st.done, () => refresh(`[data-id="${CSS.escape(chk.id)}"] .tickbtn`), () => { mode = null; paint(); }) : null,
      chk.why && mode === "record" ? h("p", { class: "hint" }, chk.why, chk.link ? [" ", h("a", { href: chk.link, target: "_blank", rel: "noopener noreferrer" }, "Official guidance", h("span", { class: "sr" }, " (opens in a new tab)"))] : "") : null);
    if (focus) li.querySelector(focus)?.focus();
  }
  function quickDone() {
    const r = C.recordCompletion(data, { checkId: chk.id, by: data.meta.lastBy, time: nowHM() }, t, nowIso());
    if (!r.ok) { mode = "record"; return paint(`#${CSS.escape(chk.id + "-by")}`); }
    data = r.value; commit(); say(`${chk.title} recorded.`); justDone = chk.id; refresh(`[data-id="${CSS.escape(chk.id)}"] .tickbtn`);
  }
  paint();
  return li;
}

function recordPanel(chk, t, saved, cancel) {
  let errors = {}, draft = { by: data.meta.lastBy ?? "", time: nowHM(), result: "pass", value: "", note: "", action: "" };
  const box = h("div", { class: "panel" });
  const id = (k) => `${chk.id}-${k}`;
  function paint(focus) {
    const valueIn = chk.kind === "reading" ? h("div", { class: "field" }, h("label", { for: id("value") }, `Reading${chk.unit ? " (" + chk.unit + ")" : ""}`), h("p", { class: "hint", id: id("value-hint") }, `Allowed: ${C.limitsText(chk)}`),
      h("div", { class: "unit" }, h("input", { id: id("value"), type: "text", inputmode: "decimal", autocomplete: "off", value: draft.value, "aria-describedby": id("value-hint") + (errors.value ? " " + id("value-err") : "") + " " + id("rh"), "aria-invalid": errors.value ? "true" : false }), chk.unit && h("span", { "aria-hidden": "true" }, chk.unit)),
      h("p", { class: "rhint", id: id("rh"), role: "status" }), band(chk, null), errors.value && h("p", { class: "err", id: id("value-err") }, errors.value)) : null;
    const resultIn = chk.kind === "tick" ? h("fieldset", { class: "plain" }, h("legend", {}, "Result"), h("div", { class: "seg" }, [["pass", "All OK"], ["fail", "Problem found"]].map(([v, l]) => h("label", { class: "chip" }, h("input", { type: "radio", class: "sr", name: id("result"), value: v, checked: draft.result === v }), h("span", {}, l))))) : null;
    const action = h("div", { class: "field", id: id("actionwrap") }, h("label", { for: id("action") }, "What did you do about it?"), h("p", { class: "hint", id: id("action-hint") }, "Required, so there is a record of how the problem was dealt with."),
      h("textarea", { id: id("action"), rows: 2, value: draft.action, "aria-describedby": id("action-hint") + (errors.action ? " " + id("action-err") : ""), "aria-invalid": errors.action ? "true" : false }), errors.action && h("p", { class: "err", id: id("action-err") }, errors.action));
    const sync = () => {
      const failing = chk.kind === "reading" ? (() => { const raw = box.querySelector("#" + CSS.escape(id("value")))?.value.trim(); if (!raw) return null; const n = Number(raw); return Number.isFinite(n) ? !C.evaluateReading(chk, n).ok : null; })() : box.querySelector(`input[name="${CSS.escape(id("result"))}"]:checked`)?.value === "fail";
      action.hidden = !failing;
      const rh = box.querySelector("#" + CSS.escape(id("rh")));
      if (rh && chk.kind === "reading") { box.querySelector(".band")?.update(Number(box.querySelector("#" + CSS.escape(id("value"))).value.trim() || NaN)); const raw = box.querySelector("#" + CSS.escape(id("value"))).value.trim(); const n = Number(raw); if (!raw) { rh.textContent = ""; rh.className = "rhint"; } else if (!Number.isFinite(n)) { rh.textContent = "Enter a number."; rh.className = "rhint bad"; } else { const e = C.evaluateReading(chk, n); rh.textContent = e.ok ? "In range" : e.reason + ". Say what you did about it."; rh.className = "rhint " + (e.ok ? "ok" : "bad"); } }
    };
    put(box, 
      errorSummary(errors, box) || null,
      h("div", { class: "inl" }, h("div", { class: "field" }, h("label", { for: id("by") }, "Who did this?"), h("input", { id: id("by"), type: "text", autocomplete: "given-name", value: draft.by, "aria-required": "true", "aria-invalid": errors.by ? "true" : false, "aria-describedby": errors.by ? id("by-err") : false }), errors.by && h("p", { class: "err", id: id("by-err") }, errors.by)),
        h("div", { class: "field" }, h("label", { for: id("time") }, "Time"), h("input", { id: id("time"), type: "time", value: draft.time }))),
      valueIn, resultIn, action,
      h("div", { class: "field" }, h("label", { for: id("note") }, "Note (optional)"), h("textarea", { id: id("note"), rows: 2, value: draft.note })),
      h("div", { class: "row" }, h("button", { class: "btn small", type: "button", onclick: submit }, "Save record"), h("button", { class: "btn ghost small", type: "button", onclick: cancel }, "Cancel")));
    box.addEventListener("input", sync); box.addEventListener("change", sync); sync();
    box.onkeydown = (e) => { if (e.key === "Escape") cancel(); };
    if (focus) box.querySelector(focus)?.focus();
  }
  function submit() {
    draft = { by: val(box, id("by")), time: val(box, id("time")), value: chk.kind === "reading" ? val(box, id("value")) : "", result: box.querySelector(`input[name="${CSS.escape(id("result"))}"]:checked`)?.value ?? "pass", note: val(box, id("note")), action: val(box, id("action")) };
    const r = C.recordCompletion(data, { checkId: chk.id, ...draft }, t, nowIso());
    if (!r.ok) { errors = Object.fromEntries(Object.entries(r.errors).map(([k, m]) => [id(k) === id("by") || k === "by" ? id("by") : k === "value" ? id("value") : k === "action" ? id("action") : id(k), m])); paint("#err-summary"); say("The record needs a change."); return; }
    data = r.value; data.meta.lastBy = draft.by.trim(); commit(); say(`${chk.title} recorded.`); saved();
  }
  paint();
  return box;
}
function undoPanel(comp, saved, cancel) {
  let err = "";
  const box = h("div", { class: "panel" });
  function paint(focus) {
    put(box, h("p", { class: "hint" }, "The entry is kept in the record as removed, with your reason, so the history stays honest."),
      h("div", { class: "field" }, h("label", { for: "why-" + comp.id }, "Why are you removing it?"), h("input", { id: comp.id + "-why", type: "text", "aria-invalid": err ? "true" : false, "aria-describedby": err ? comp.id + "-whyerr" : false, onkeydown: (e) => { if (e.key === "Enter") go(); } }), err && h("p", { class: "err", id: comp.id + "-whyerr" }, err)),
      h("div", { class: "row" }, h("button", { class: "btn danger small", type: "button", onclick: go }, "Remove entry"), h("button", { class: "btn ghost small", type: "button", onclick: cancel }, "Keep it")));
    if (focus) box.querySelector(focus)?.focus();
  }
  function go() { const r = C.voidCompletion(data, comp.id, val(box, comp.id + "-why"), nowIso()); if (!r.ok) { err = r.errors.reason; return paint(`#${CSS.escape(comp.id + "-why")}`); } data = r.value; commit(); say("Entry removed."); saved(); }
  paint();
  return box;
}
// re-draw the current page without jumping back to the top, then put focus where the person was working
function refresh(focusSel) { const y = window.scrollY; route(false); window.scrollTo(0, y); if (focusSel) main.querySelector(focusSel)?.focus(); }

// ---- incidents -----------------------------------------------------------
function incidentsView() {
  const t = C.today();
  const list = [...data.incidents].sort((a, b) => (a.status === "closed") - (b.status === "closed") || (b.date + b.time).localeCompare(a.date + a.time));
  const root = h("div", {}, h("div", { class: "top2" }, h("div", {}, h("p", { class: "eyebrow" }, "Incident book"), heading("Incidents"), h("p", { class: "lede", style: "margin:0" }, "Record accidents, near misses and anything unusual while it is fresh. Close each one when it has been dealt with.")),
    h("a", { class: "btn", href: "#/incidents/new" }, icon("plus"), "Record an incident")));
  if (flash) { root.append(notice("", h("p", {}, flash))); say(flash); flash = ""; }
  if (!list.length) { root.append(h("div", { class: "card empty" }, h("h2", {}, "No incidents recorded"), h("p", { class: "lede", style: "margin-inline:auto" }, "That is a good thing. If something happens, record it here the same day."))); return { title: "Incidents", node: root }; }
  root.append(h("ul", { class: "list regs" }, list.map((i) => h("li", { class: "card reg item card-row status-" + (i.status === "closed" ? "done" : "soon") },
    h("div", { class: "main" }, h("h2", {}, h("a", { href: "#/incidents/" + i.id }, `${C.INCIDENT_KINDS[i.kind]}${i.location ? " · " + i.location : ""}`)), h("p", {}, `${fmt(i.date)}${i.time ? " at " + i.time : ""} · ${C.PERSON_TYPES[i.personType]} · ${C.SEVERITIES[i.severity]}`), h("p", {}, i.description.length > 140 ? i.description.slice(0, 140) + "…" : i.description)),
    h("span", { class: "badge " + (i.status === "closed" ? "done" : "due") }, i.status === "closed" ? "Closed" : "Open")))));
  return { title: "Incidents", node: root };
}
function incidentForm() {
  const t = C.today();
  let errors = {}, d = { date: t, time: nowHM(), kind: "", personType: "", person: "", location: "", description: "", severity: "", treatment: "", actionTaken: "", recordedBy: data.meta.lastBy ?? "" };
  const wrap = h("div");
  function paint(focus) {
    const form = h("form", { novalidate: true, onsubmit: (e) => {
      e.preventDefault(); d = Object.fromEntries(Object.keys(d).map((k) => [k, val(form, k)]));
      const r = C.validateIncident(d, t);
      if (!r.ok) { errors = r.errors; paint("#err-summary"); say("The form needs a few changes."); return; }
      const inc = { id: C.makeId(), ...r.value, status: "open" }; data = { ...data, incidents: [...data.incidents, inc], meta: { ...data.meta, lastBy: r.value.recordedBy } }; commit();
      flash = "Incident recorded."; location.hash = "#/incidents/" + inc.id;
    } },
      h("div", { class: "inl" }, field({ id: "date", label: "Date", type: "date", value: d.date, max: t, required: true }, errors), field({ id: "time", label: "Time (optional)", type: "time", value: d.time }, errors)),
      h("div", { class: "inl" }, field({ id: "kind", label: "What kind of incident?", type: "select", value: d.kind, required: true, options: [["", "Choose one"], ...Object.entries(C.INCIDENT_KINDS)] }, errors), field({ id: "location", label: "Where did it happen?", value: d.location }, errors)),
      h("div", { class: "inl" }, field({ id: "personType", label: "Who was involved?", type: "select", value: d.personType, required: true, options: [["", "Choose one"], ...Object.entries(C.PERSON_TYPES)] }, errors),
        field({ id: "person", label: "Their name (optional)", value: d.person, hint: "Only if you need it. Names are personal data." }, errors)),
      field({ id: "description", label: "What happened?", type: "textarea", rows: 4, value: d.description, required: true, hint: "Facts in plain words: what, where, how, who saw it." }, errors),
      field({ id: "severity", label: "Outcome", type: "select", value: d.severity, required: true, options: [["", "Choose one"], ...Object.entries(C.SEVERITIES)] }, errors),
      field({ id: "treatment", label: "First aid or treatment given (optional)", type: "textarea", rows: 2, value: d.treatment }, errors),
      field({ id: "actionTaken", label: "What was done straight away? (optional)", type: "textarea", rows: 2, value: d.actionTaken }, errors),
      field({ id: "recordedBy", label: "Recorded by", value: d.recordedBy, required: true }, errors),
      h("div", { class: "actions" }, h("button", { class: "btn", type: "submit" }, "Save incident"), h("a", { class: "btn ghost", href: "#/incidents" }, "Cancel")));
    put(wrap, h("p", {}, h("a", { href: "#/incidents" }, "← Incidents")), heading("Record an incident"), h("p", { class: "lede" }, "You can add the outcome and close it later."), ...(errorSummary(errors, wrap) ? [errorSummary(errors, wrap)] : []), form);
    if (focus) wrap.querySelector(focus)?.focus();
  }
  paint();
  return { title: "Record an incident", node: wrap };
}
function incidentDetail(inc) {
  const hint = C.reportableHint(inc);
  let err = "";
  const root = h("div");
  function paint(focus) {
    const closing = inc.status === "closed" ? h("section", { class: "card" }, h("h2", { style: "margin:0 0 .4rem;font-size:1.2rem" }, `Closed on ${fmt(inc.closedOn)}`), h("p", {}, inc.closing))
      : h("section", { class: "card" }, h("h2", { style: "margin:0 0 .4rem;font-size:1.2rem" }, "Close this incident"), h("p", { class: "hint" }, "When it has been dealt with and anything needed has changed."),
        h("div", { class: "field" }, h("label", { for: "closing" }, "How was it resolved?"), h("textarea", { id: "closing", rows: 3, "aria-invalid": err ? "true" : false, "aria-describedby": err ? "closing-err" : false }), err && h("p", { class: "err", id: "closing-err" }, err)),
        h("div", { class: "row", style: "margin-top:.8rem" }, h("button", { class: "btn small", type: "button", onclick: () => { const r = C.closeIncident(inc, val(root, "closing"), C.today()); if (!r.ok) { err = r.errors.closing; return paint("#closing"); } inc = r.value; data = { ...data, incidents: data.incidents.map((x) => (x.id === inc.id ? inc : x)) }; commit(); flash = "Incident closed."; say(flash); paint(); } }, "Close incident")));
    const fact = (t, v) => v && h("div", { class: "fact" }, h("dt", {}, t), h("dd", {}, v));
    root.replaceChildren(h("p", {}, h("a", { href: "#/incidents" }, "← Incidents")), heading(`${C.INCIDENT_KINDS[inc.kind]}${inc.location ? " · " + inc.location : ""}`),
      h("ul", { class: "meta" }, h("li", { class: "badge " + (inc.status === "closed" ? "done" : "due") }, inc.status === "closed" ? "Closed" : "Open"), h("li", { class: "badge" }, C.SEVERITIES[inc.severity])),
      flash && notice("", h("p", {}, flash)), hint && notice("warn", h("p", {}, h("strong", {}, "Check whether this needs reporting. "), hint, " ", h("a", { href: "https://www.hse.gov.uk/riddor/", target: "_blank", rel: "noopener noreferrer" }, "HSE: reporting accidents", h("span", { class: "sr" }, " (opens in a new tab)")))),
      h("section", { class: "card", style: "margin:1rem 0" }, h("dl", { class: "facts" }, fact("When", `${fmt(inc.date)}${inc.time ? " at " + inc.time : ""}`), fact("Who", `${C.PERSON_TYPES[inc.personType]}${inc.person ? ": " + inc.person : ""}`), fact("What happened", inc.description), fact("Treatment", inc.treatment), fact("Done straight away", inc.actionTaken), fact("Recorded by", inc.recordedBy))),
      closing, h("div", { class: "row noprint", style: "margin-top:1rem" }, h("button", { class: "btn ghost small", type: "button", onclick: () => window.print() }, "Print")));
    flash = ""; if (focus) root.querySelector(focus)?.focus();
  }
  paint();
  return { title: "Incident", node: root };
}

// ---- documents and training (the same shape: a register with expiry dates) ----
const REGISTERS = {
  documents: { title: "Documents", eyebrow: "Certificates and licences", lede: "Keep track of what expires. You will see warnings here and on the Today page before anything runs out.", add: "Add a document", empty: "No documents yet. Start with your fire risk assessment, gas and electrical certificates, insurance and licence.",
    name: (x) => x.name, sub: (x) => [x.category, x.issuer].filter(Boolean).join(" · "), validate: C.validateDocument,
    fields: (v, e) => [field({ id: "name", label: "Document", value: v.name, required: true, list: "doc-starters", hint: "Start typing for suggestions." }, e), h("datalist", { id: "doc-starters" }, C.DOC_STARTERS.map((s) => h("option", { value: s }))),
      h("div", { class: "inl" }, field({ id: "category", label: "Type", type: "select", value: v.category ?? "Other", options: C.DOC_CATEGORIES.map((c) => [c, c]) }, e), field({ id: "issuer", label: "Issued by (optional)", value: v.issuer }, e)),
      h("div", { class: "inl" }, field({ id: "issued", label: "Issue date (optional)", type: "date", value: v.issued }, e), field({ id: "expires", label: "Expiry or renewal date", type: "date", value: v.expires, hint: "Leave blank if it does not expire." }, e)),
      field({ id: "note", label: "Notes (optional)", type: "textarea", rows: 2, value: v.note }, e)],
    keys: ["name", "category", "issuer", "issued", "expires", "note"], blank: { name: "", category: "Other", issuer: "", issued: "", expires: "", note: "" } },
  training: { title: "Training", eyebrow: "People and skills", lede: "Who has done what, and when it needs refreshing. Fire marshal, first aid, food hygiene and the like.", add: "Add a training record", empty: "No training records yet. Add the courses your team has completed.",
    name: (x) => `${x.course}`, sub: (x) => x.person, validate: C.validateTraining,
    fields: (v, e) => [h("div", { class: "inl" }, field({ id: "person", label: "Person", value: v.person, required: true }, e), field({ id: "course", label: "Course or topic", value: v.course, required: true }, e)),
      h("div", { class: "inl" }, field({ id: "completed", label: "Completed on", type: "date", value: v.completed, required: true }, e), field({ id: "expires", label: "Refresh due (optional)", type: "date", value: v.expires }, e)),
      field({ id: "note", label: "Notes (optional)", type: "textarea", rows: 2, value: v.note }, e)],
    keys: ["person", "course", "completed", "expires", "note"], blank: { person: "", course: "", completed: "", expires: "", note: "" } },
};
function registerView(kind) {
  const R = REGISTERS[kind], t = C.today(), items = C.sortByExpiry(data[kind], t);
  const root = h("div", {}, h("div", { class: "top2" }, h("div", {}, h("p", { class: "eyebrow" }, R.eyebrow), heading(R.title), h("p", { class: "lede", style: "margin:0" }, R.lede)), h("a", { class: "btn", href: `#/${kind}/new` }, icon("plus"), R.add)));
  if (flash) { root.append(notice("", h("p", {}, flash))); say(flash); flash = ""; }
  if (!items.length) { root.append(h("div", { class: "card empty" }, h("h2", {}, "Nothing recorded"), h("p", { class: "lede", style: "margin-inline:auto" }, R.empty))); return { title: R.title, node: root }; }
  root.append(h("ul", { class: "list regs" }, items.map((x) => { const st = C.expiryStatus(x, t); return h("li", { class: "card reg item card-row status-" + ({ expired: "overdue", due: "soon", soon: "soon", ok: "done", none: "later" })[st.state] },
    h("div", { class: "main" }, h("h2", {}, h("a", { href: `#/${kind}/${x.id}` }, R.name(x))), h("p", {}, R.sub(x)), x.note && h("p", {}, x.note)), h("span", { class: "badge " + st.state }, st.label)); })));
  return { title: R.title, node: root };
}
function registerForm(kind, existing) {
  const R = REGISTERS[kind];
  let errors = {}, draft = existing ? { ...R.blank, ...existing } : { ...R.blank }, confirming = false;
  const wrap = h("div");
  function paint(focus) {
    const form = h("form", { novalidate: true, onsubmit: (e) => {
      e.preventDefault(); draft = Object.fromEntries(R.keys.map((k) => [k, val(form, k)]));
      const r = R.validate(draft);
      if (!r.ok) { errors = r.errors; paint("#err-summary"); say("The form needs a few changes."); return; }
      data = { ...data, [kind]: existing ? data[kind].map((x) => (x.id === existing.id ? { ...x, ...r.value } : x)) : [...data[kind], { id: C.makeId(), ...r.value }] }; commit();
      flash = existing ? "Changes saved." : "Added."; location.hash = "#/" + kind;
    } }, ...R.fields(draft, errors),
      h("div", { class: "actions" }, h("button", { class: "btn", type: "submit" }, existing ? "Save changes" : "Save"), h("a", { class: "btn ghost", href: "#/" + kind }, "Cancel"),
        existing && (confirming ? h("span", { class: "row", role: "group", "aria-label": "Confirm delete" }, h("strong", {}, "Delete this for good?"), h("button", { class: "btn danger small", type: "button", onclick: () => { data = { ...data, [kind]: data[kind].filter((x) => x.id !== existing.id) }; commit(); flash = "Deleted."; location.hash = "#/" + kind; } }, "Yes, delete"), h("button", { class: "btn ghost small", id: "keep", type: "button", onclick: () => { confirming = false; paint("#del"); } }, "Keep it"))
          : h("button", { class: "btn danger small", id: "del", type: "button", onclick: () => { confirming = true; paint("#keep"); } }, "Delete"))));
    put(wrap, h("p", {}, h("a", { href: "#/" + kind }, `← ${R.title}`)), heading(existing ? "Edit" : R.add), ...(errorSummary(errors, wrap) ? [errorSummary(errors, wrap)] : []), form);
    if (focus) wrap.querySelector(focus)?.focus();
  }
  paint();
  return { title: existing ? "Edit" : R.add, node: wrap };
}

// ---- report --------------------------------------------------------------
function reportView() {
  const t = C.today();
  const root = h("div", { class: "report" });
  let from = C.addDays(t, -29), to = t;
  const f = h("input", { id: "from", type: "date", value: from, max: t }), tt = h("input", { id: "to", type: "date", value: to, max: t });
  const out = h("div");
  const quick = (label, a, b) => h("button", { class: "btn ghost small", type: "button", onclick: () => { f.value = a; tt.value = b; paint(); } }, label);
  const paint = () => {
    from = f.value; to = tt.value;
    if (!C.isDate(from) || !C.isDate(to) || from > to) { put(out, notice("bad", h("p", {}, "Choose a start date that is on or before the end date."))); return; }
    const r = C.buildReport(data, from, to, t);
    const periodic = r.checks.filter((x) => x.mode === "periodic"), rolling = r.checks.filter((x) => x.mode === "rolling");
    put(out, 
      h("section", { class: "sec" }, h("p", { class: "eyebrow" }, "Compliance report"), h("h2", { style: "font-size:1.8rem;margin:0 0 .3rem" }, r.venue.name), h("p", { class: "hint" }, `${fmt(from)} to ${fmt(to)}${r.venue.address ? " · " + r.venue.address.replace(/\n/g, ", ") : ""}${r.venue.responsible ? " · Responsible person: " + r.venue.responsible : ""} · Generated ${fmt(t)}`)),
      h("section", { class: "card sec score", "aria-label": "Summary" }, r.overall === null ? h("p", {}, "No completed periods in this range yet.") : [h("b", {}, r.overall + "%"), h("p", { style: "margin:0" }, `of expected routine checks were recorded (${r.totalDone} of ${r.totalExpected}). Today is not counted until it has passed.`)],
        h("ul", { class: "meta" }, h("li", { class: "badge " + (r.problems.length ? "overdue" : "done") }, `${plural(r.problems.length, "problem")} found`), h("li", { class: "badge" }, `${plural(r.incidents.length, "incident")}`), r.voided ? h("li", { class: "badge" }, `${plural(r.voided, "entry")} removed`) : null)),
      h("section", { class: "sec" }, h("h2", {}, "Routine checks"), periodic.length ? h("div", { class: "card scroll", tabindex: "0", role: "region", "aria-label": "Routine checks table" }, h("table", {}, h("thead", {}, h("tr", {}, ["Check", "How often", "Done", "Missed", "Completion"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, periodic.map((x) => h("tr", {}, h("th", { scope: "row" }, x.check.title, h("div", { class: "hint" }, x.check.area)), h("td", {}, C.FREQS[x.check.freq]), h("td", {}, x.expected ? `${x.done} of ${x.expected}` : "None expected"),
          h("td", {}, x.missed.length ? h("details", {}, h("summary", {}, String(x.missed.length)), h("p", { class: "hint" }, x.missed.map(fmt).join(", "))) : "0"), h("td", {}, x.pct === null ? "" : h("span", { class: "pbar" }, h("span", { class: "bar2", "aria-hidden": "true" }, h("i", { style: `width:${x.pct}%` })), h("span", { class: "pct" }, x.pct + "%")))))))) : h("p", {}, "No routine checks are switched on.")),
      rolling.length ? h("section", { class: "sec" }, h("h2", {}, "Periodic checks"), h("div", { class: "card scroll", tabindex: "0", role: "region", "aria-label": "Periodic checks table" }, h("table", {}, h("thead", {}, h("tr", {}, ["Check", "How often", "Last done", "Next due", "Status"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, rolling.map((x) => h("tr", {}, h("th", { scope: "row" }, x.check.title), h("td", {}, C.FREQS[x.check.freq]), h("td", {}, x.last ? fmt(x.last) : "Never recorded"), h("td", {}, x.next ? fmt(x.next) : ""), h("td", {}, h("span", { class: "badge " + ({ done: "done", soon: "soon", due: "due", overdue: "overdue" })[x.state] }, { done: "In date", soon: "Due soon", due: "Due now", overdue: "Overdue" }[x.state])))))))) : null,
      h("section", { class: "sec" }, h("h2", {}, "Problems and what was done"), r.problems.length ? h("div", { class: "card scroll", tabindex: "0", role: "region", "aria-label": "Problems table" }, h("table", {}, h("thead", {}, h("tr", {}, ["Date", "Check", "Reading", "Action taken", "By"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, r.problems.map((x) => h("tr", {}, h("td", {}, fmt(x.date) + (x.time ? " " + x.time : "")), h("td", {}, x.title), h("td", {}, x.value != null ? x.value + x.unit : "Problem found"), h("td", {}, x.action), h("td", {}, x.by)))))) : h("p", {}, "No problems were recorded in this period.")),
      h("section", { class: "sec" }, h("h2", {}, "Incidents"), r.incidents.length ? h("div", { class: "card scroll", tabindex: "0", role: "region", "aria-label": "Incidents table" }, h("table", {}, h("thead", {}, h("tr", {}, ["Date", "What", "Outcome", "Status"].map((x) => h("th", { scope: "col" }, x)))),
        h("tbody", {}, r.incidents.map((i) => h("tr", {}, h("td", {}, fmt(i.date)), h("td", {}, `${C.INCIDENT_KINDS[i.kind]}: ${i.description}`), h("td", {}, C.SEVERITIES[i.severity]), h("td", {}, i.status === "closed" ? "Closed " + fmt(i.closedOn) : "Open")))))) : h("p", {}, "No incidents were recorded in this period.")),
      expiryTable("Certificates and licences", r.documents, (x) => [x.name, x.category]), expiryTable("Training", r.training, (x) => [x.course, x.person]));
  };
  const expiryTable = (title, rows, cols) => h("section", { class: "sec" }, h("h2", {}, title), rows.length ? h("div", { class: "card scroll", tabindex: "0", role: "region", "aria-label": title + " table" }, h("table", {}, h("thead", {}, h("tr", {}, ["Item", "Detail", "Status"].map((x) => h("th", { scope: "col" }, x)))),
    h("tbody", {}, rows.map((x) => h("tr", {}, h("th", { scope: "row" }, cols(x)[0]), h("td", {}, cols(x)[1]), h("td", {}, h("span", { class: "badge " + x.status.state }, x.status.label))))))) : h("p", {}, "None recorded."));
  root.append(h("div", { class: "top2 noprint" }, h("div", {}, h("p", { class: "eyebrow" }, "For inspectors, insurers and your own review"), heading("Report")),
    h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => window.print() }, "Print or save as PDF"), h("button", { class: "btn ghost", type: "button", onclick: () => download(`daybook-checks-${slug(data.venue.name)}-${from}-to-${to}.csv`, C.completionsCsv(data, from, to), "text/csv") }, "Download all entries (CSV)"))),
    h("div", { class: "card noprint", role: "group", "aria-label": "Date range" }, h("div", { class: "inl" }, h("div", { class: "field" }, h("label", { for: "from" }, "From"), f), h("div", { class: "field" }, h("label", { for: "to" }, "To"), tt)),
      h("div", { class: "row", style: "margin-top:.7rem" }, quick("Last 7 days", C.addDays(t, -6), t), quick("Last 30 days", C.addDays(t, -29), t), quick("This month", t.slice(0, 8) + "01", t), quick("Last 3 months", C.addMonths(t, -3), t))),
    out, h("div", { class: "sig printonly" }, h("div", {}, "Reviewed by (name)"), h("div", {}, "Signature and date")));
  f.addEventListener("change", paint); tt.addEventListener("change", paint);
  paint();
  return { title: "Report", node: root };
}

// ---- settings: venue, checks and your data -----------------------------------
function settingsView() {
  const t = C.today();
  let errors = {};
  const root = h("div", {}, h("p", { class: "eyebrow" }, "Settings"), heading("Venue, checks and your data"));
  if (flash) { root.append(notice("", h("p", {}, flash))); say(flash); flash = ""; }
  // venue details
  const vwrap = h("section", { class: "card setup", "aria-labelledby": "h-venue", style: "margin-top:1rem" });
  function paintVenue(focus) {
    const form = h("form", { novalidate: true, onsubmit: (e) => {
      e.preventDefault(); const r = C.validateVenue(readVenue(form));
      if (!r.ok) { errors = r.errors; paintVenue("#err-summary"); return; }
      data = { ...data, venue: { ...data.venue, ...r.value } }; commit(); flash = "Venue details saved."; route(false);
    } }, ...venueFields({ ...data.venue }, errors), h("div", { class: "row" }, h("button", { class: "btn small", type: "submit" }, "Save venue details")));
    put(vwrap, h("h2", { id: "h-venue", style: "margin:0 0 .8rem;font-size:1.25rem" }, "Venue"), ...(errorSummary(errors, vwrap) ? [errorSummary(errors, vwrap)] : []), form);
    if (focus) vwrap.querySelector(focus)?.focus();
  }
  paintVenue();
  // checks
  const byArea = {}; for (const c of data.checks) (byArea[c.area] ??= []).push(c);
  const checksSec = h("section", { class: "card", "aria-labelledby": "h-checks", style: "margin-top:1rem" }, h("div", { class: "top2", style: "margin:0 0 .5rem" }, h("h2", { id: "h-checks", style: "margin:0;font-size:1.25rem" }, "Checks"), h("a", { class: "btn small", href: "#/settings/check/new" }, icon("plus"), "Add your own")),
    h("p", { class: "hint" }, "Switch off anything that does not apply to you. Switched-off checks keep their history."),
    ...Object.keys(byArea).sort().map((area) => h("div", {}, h("h3", { style: "margin:1rem 0 .2rem;font-size:1rem;color:var(--gold-ink)" }, area), byArea[area].map((c) => h("div", { class: "togl" }, h("div", {}, h("p", { class: "t" }, c.title), h("p", { class: "hint" }, `${C.FREQS[c.freq]}${c.kind === "reading" ? " · reading " + C.limitsText(c) : ""}${c.custom ? " · your own" : ""}`)),
      h("div", { class: "row" }, h("label", { class: "chip" }, h("input", { type: "checkbox", class: "sr", checked: c.enabled, "aria-label": `${c.title}: in use`, onchange: (e) => { data = { ...data, checks: data.checks.map((x) => (x.id === c.id ? { ...x, enabled: e.target.checked } : x)) }; commit(); say(`${c.title} ${e.target.checked ? "switched on" : "switched off"}.`); } }), h("span", {}, "In use")), h("a", { class: "btn ghost small", href: "#/settings/check/" + c.id }, "Edit", h("span", { class: "sr" }, " " + c.title))))))));
  // appearance: Light is the default; the choice is remembered on this device
  const look = h("section", { class: "card", "aria-labelledby": "h-look", style: "margin-top:1rem" });
  const paintLook = (focusKey) => {
    const th = getTheme(), cur = th.contrast ? "contrast" : th.theme;
    const opt = ([k, ic, label, patch]) => h("button", { class: "btn small " + (cur === k ? "" : "ghost"), type: "button", "data-k": k, "aria-pressed": cur === k ? "true" : "false", onclick: () => { setTheme(patch); paintNav("#/settings"); paintLook(k); say(label + " theme on."); } }, icon(ic), label);
    put(look, h("h2", { id: "h-look", style: "margin:0 0 .4rem;font-size:1.25rem" }, "Appearance"), h("p", { class: "hint" }, "Light is the default. Dark is easier on the eyes in a dim cellar or office. High contrast is black and yellow. Printed reports are always black on white."),
      h("div", { class: "row", role: "group", "aria-label": "Colour theme" }, [["light", "sun", "Light", { theme: "light", contrast: false }], ["dark", "moon", "Dark", { theme: "dark", contrast: false }], ["contrast", "contrast", "High contrast", { contrast: true }]].map(opt)));
    if (focusKey) look.querySelector(`[data-k="${focusKey}"]`)?.focus();
  };
  paintLook();
  root.append(look, vwrap, checksSec);
  // data
  const hasEx = !!data.meta.example;
  const fileInput = h("input", { id: "file", type: "file", accept: "application/json,.json" });
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files[0]; if (!f) return;
    if (f.size > 20e6) { flash = "That file is too large to be a Daybook backup."; return route(false); }
    const r = C.parseImport(await f.text());
    if (!r.ok) { flash = r.error; return route(false); }
    const m = C.mergeData(data, r.data); data = m.data; commit();
    flash = `Restored: ${plural(m.added, "new record")} added${r.skipped ? `, ${plural(r.skipped, "damaged record")} skipped` : ""}. Nothing was deleted.`; route(false);
  });
  let confirming = false; const clearBox = h("div");
  const paintClear = () => clearBox.replaceChildren(confirming ? h("div", { class: "notice bad", role: "alert" }, h("p", {}, h("strong", {}, "Delete everything in this browser? This cannot be undone.")), h("div", { class: "row" }, h("button", { class: "btn danger", type: "button", onclick: () => { data = C.newData(); commit(); location.hash = "#/"; route(true); } }, "Yes, delete everything"), h("button", { class: "btn ghost", id: "keep", type: "button", onclick: () => { confirming = false; paintClear(); clearBox.querySelector("button")?.focus(); } }, "Keep my records")))
    : h("button", { class: "btn danger", type: "button", onclick: () => { confirming = true; paintClear(); clearBox.querySelector("#keep")?.focus(); } }, hasEx ? "Remove the example and start fresh" : "Delete everything"));
  paintClear();
  const last = data.meta.lastExport;
  root.append(h("section", { class: "card", "aria-labelledby": "h-data", style: "margin-top:1rem" }, h("h2", { id: "h-data", style: "margin:0 0 .4rem;font-size:1.25rem" }, "Your data"), h("p", { class: "hint" }, "Records live only in this browser. There is no account and no server, so a backup file is your safety net. Back up weekly, and move to a new device by restoring a backup."),
    h("p", {}, last ? `Last backup: ${fmt(last.slice(0, 10))}.` : "You have not made a backup yet."),
    h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => { download(`daybook-backup-${slug(data.venue.name)}-${t}.json`, C.exportJson(data, nowIso()), "application/json"); data = { ...data, meta: { ...data.meta, lastExport: nowIso() } }; commit(); flash = "Backup downloaded. Keep it somewhere safe."; route(false); } }, "Download backup")),
    h("div", { class: "field", style: "margin-top:1.2rem" }, h("label", { for: "file" }, "Restore from a backup"), h("p", { class: "hint" }, "Anything new in the file is added. Nothing here is overwritten or deleted."), fileInput),
    h("div", { style: "margin-top:1.4rem" }, clearBox)));
  return { title: "Settings", node: root };
}
function checkForm(existing) {
  let errors = {}, d = existing ? { ...existing } : { title: "", freq: "daily", area: "", kind: "tick", why: "", unit: "", min: "", max: "" };
  const wrap = h("div");
  function paint(focus) {
    const form = h("form", { class: "setup", novalidate: true, onsubmit: (e) => {
      e.preventDefault(); d = { title: val(form, "title"), freq: val(form, "freq"), area: val(form, "area"), kind: val(form, "kind"), why: val(form, "why"), unit: val(form, "unit"), min: val(form, "min"), max: val(form, "max") };
      const r = C.validateCheck(d);
      if (!r.ok) { errors = r.errors; paint("#err-summary"); say("The form needs a few changes."); return; }
      if (existing) data = { ...data, checks: data.checks.map((x) => (x.id === existing.id ? { ...x, ...r.value } : x)) };
      else data = { ...data, checks: [...data.checks, { id: "custom-" + C.makeId(), ...r.value, enabled: true, since: C.today(), custom: true }] };
      commit(); flash = existing ? "Check saved." : "Check added. It is on today's list."; location.hash = "#/settings";
    } },
      field({ id: "title", label: "What is checked?", value: d.title, required: true, hint: "For example: Cellar temperature, or Stage barriers secure." }, errors),
      h("div", { class: "inl" }, field({ id: "freq", label: "How often?", type: "select", value: d.freq, options: C.FREQ_ORDER.map((f) => [f, C.FREQS[f]]) }, errors), field({ id: "area", label: "Group (optional)", value: d.area, list: "areas", hint: "Checks are grouped by this on the Today page." }, errors)),
      h("datalist", { id: "areas" }, AREA_ORDER.map((a) => h("option", { value: a }))),
      field({ id: "kind", label: "What do you record?", type: "select", value: d.kind, options: [["tick", "A tick: all OK, or a problem"], ["reading", "A number, like a temperature"]] }, errors),
      h("div", { id: "readingfields" }, h("div", { class: "inl" }, field({ id: "unit", label: "Unit", value: d.unit, hint: "For example °C" }, errors), h("span")), h("div", { class: "inl" }, field({ id: "min", label: "Lowest allowed", type: "text", inputmode: "decimal", value: d.min ?? "" }, errors), field({ id: "max", label: "Highest allowed", type: "text", inputmode: "decimal", value: d.max ?? "" }, errors)), h("p", { class: "hint" }, "A reading outside these limits is flagged and needs an action recorded.")),
      field({ id: "why", label: "Why it matters (optional)", type: "textarea", rows: 2, value: d.why }, errors),
      h("div", { class: "actions" }, h("button", { class: "btn", type: "submit" }, existing ? "Save changes" : "Add check"), h("a", { class: "btn ghost", href: "#/settings" }, "Cancel")));
    const sync = () => { form.querySelector("#readingfields").hidden = val(form, "kind") !== "reading"; };
    form.addEventListener("change", sync); sync();
    put(wrap, h("p", {}, h("a", { href: "#/settings" }, "← Settings")), heading(existing ? "Edit check" : "Add your own check"), ...(errorSummary(errors, wrap) ? [errorSummary(errors, wrap)] : []), form);
    if (focus) wrap.querySelector(focus)?.focus();
  }
  paint();
  return { title: existing ? "Edit check" : "Add a check", node: wrap };
}

// ---- about ---------------------------------------------------------------
function aboutView() {
  const p = (...k) => h("p", {}, ...k);
  return { title: "About", node: h("div", {}, heading("About Daybook"), h("p", { class: "lede" }, "A simple daily record for small venues, so that safety checks happen, problems get dealt with, and you can show it."),
    h("h2", {}, "What it does"), h("ul", {}, h("li", {}, "A ready-made daily, weekly and periodic check list for your type of venue, with temperatures flagged when they go out of range."), h("li", {}, "An incident book, with a prompt to check whether something may need reporting."), h("li", {}, "A register of certificates, licences and training, with warnings before they expire."), h("li", {}, "A printable report showing what was done, what was missed and how problems were handled.")),
    h("h2", {}, "Privacy"), p("Everything stays in this browser. There is no account, no server and no tracking, and the page cannot make network requests. Download a backup from ", h("a", { href: "#/settings" }, "Settings"), " regularly, because clearing your browser data erases the records. Keep names and personal details in incident records to the minimum you need."),
    h("h2", {}, "Limits you should know about"), h("ul", {}, h("li", {}, "The starter checks are examples to get you going. They are not legal advice and not a substitute for your own risk assessments, your responsible person, your local authority or your insurer."), h("li", {}, "Reporting prompts are prompts only. Whether something must be reported depends on the facts and the current rules."), h("li", {}, "Records live on one device. Two devices have two separate sets of records until you restore a backup."), h("li", {}, "Anyone who can use this browser can change the records. Removed entries are kept with a reason, but this is not a tamper-proof audit trail.")),
    h("h2", {}, "Official guidance"), h("ul", {}, h("li", {}, h("a", { href: "https://www.gov.uk/workplace-fire-safety-your-responsibilities", target: "_blank", rel: "noopener noreferrer" }, "Fire safety: your responsibilities", h("span", { class: "sr" }, " (opens in a new tab)"))), h("li", {}, h("a", { href: "https://www.hse.gov.uk/riddor/", target: "_blank", rel: "noopener noreferrer" }, "HSE: reporting accidents and incidents", h("span", { class: "sr" }, " (opens in a new tab)"))), h("li", {}, h("a", { href: "https://www.food.gov.uk/business-guidance", target: "_blank", rel: "noopener noreferrer" }, "Food Standards Agency: guidance for businesses", h("span", { class: "sr" }, " (opens in a new tab)"))))) };
}

// ---- how to use: for people who have never seen the app ---------------------
const dotFor = (area) => h("span", { class: "dot", "aria-hidden": "true" });
function guideView() {
  const sec = (id, title, ...kids) => h("section", { "aria-labelledby": id }, h("h2", { id }, title), ...kids);
  const area = (a, title, text) => h("div", { class: "bt", "data-area": a }, dotFor(a), h("h3", {}, title), h("p", {}, text));
  const role = (who, title, ...items) => h("div", { class: "card role" }, h("span", { class: "who" }, who), h("h3", {}, title), h("ul", {}, items.map((i) => h("li", {}, i))));
  const rh = (when, title, ...items) => h("div", { class: "rh" }, h("span", { class: "when" }, when), h("h3", {}, title), h("ul", {}, items.map((i) => h("li", {}, i))));
  const faq = (q, ...a) => h("details", { class: "faq" }, h("summary", {}, q), ...a.map((t) => h("p", {}, t)));
  const root = h("div", {},
    h("section", { class: "g-hero", "aria-labelledby": "g-h1" },
      h("p", { class: "eyebrow" }, "How to use Daybook"),
      h("h1", { id: "g-h1", tabindex: "-1" }, "Your venue's safety routine, in one place."),
      h("p", {}, "Daybook is a digital log book for small venues. Each day it shows what needs checking, you tick it off or enter a reading, and it keeps the record so you can show an inspector, insurer or owner that it was done."),
      h("div", { class: "row" }, data.venue ? h("a", { class: "btn accent", href: "#/" }, "Go to today's list") : h("a", { class: "btn accent", href: "#/" }, "Set up your venue"), h("a", { class: "btn ghost", href: "#/guide/card" }, "Print the staff quick card"))),
    sec("g-what", "What it does",
      h("div", { class: "bento" },
        area("Fire safety", "Daily and weekly checks", "Ready-made lists for your type of venue: fire exits clear, alarm test, emergency lighting, extinguishers, and so on."),
        area("Food safety", "Temperature logs", "Enter a fridge or hot-hold reading. Daybook tells you straight away if it is out of range and asks what you did about it."),
        area("Health and safety", "Incident book", "Record accidents and near misses the same day, with a prompt to check whether something may need reporting."),
        area("Venue", "Certificates and training", "One register for licences, insurance, gas and electrical certificates and staff training, with warnings before they expire."),
        area("Cleaning", "Audit-ready report", "Print or save a report of what was done, what was missed and how problems were handled, for any date range."),
        area("", "Private by design", "No account, no server. Records stay in this browser on this device. You choose when to download a backup."))),
    sec("g-who", "Who it is for",
      h("div", { class: "roles" },
        role("Managers and owners", "Running the venue", "See what is overdue at a glance", "Set up checks and open days", "Print the report before an inspection"),
        role("Duty staff", "On shift", "Open Today, tick things off", "Type a temperature, get an instant verdict", "Record an incident in under a minute"),
        role("Responsible person", "Signing it off", "Review problems and how they were handled", "Close incidents with a note", "Keep certificates in date"),
        role("New starters", "First week", "Follow the Today list", "Print the staff card for the wall", "Ask before changing any settings"))),
    sec("g-start", "Get going in five steps",
      h("ol", { class: "steps5" },
        h("li", {}, h("div", {}, h("h3", {}, "Set up your venue"), h("p", {}, "Give it a name, pick the type of place and tick the days you are open. Daybook builds a starter check list from that."))),
        h("li", {}, h("div", {}, h("h3", {}, "Check your list in Settings"), h("p", {}, "Switch off checks that do not apply and add your own. The starter checks are examples, not a legal checklist."))),
        h("li", {}, h("div", {}, h("h3", {}, "Do the day's checks"), h("p", {}, "Open Today. Press the circle to mark a check done. For temperatures choose Enter reading and type the number."))),
        h("li", {}, h("div", {}, h("h3", {}, "Deal with problems"), h("p", {}, "If something fails, Daybook asks what you did about it. Record anything bigger in Incidents."))),
        h("li", {}, h("div", {}, h("h3", {}, "Report and back up"), h("p", {}, "Use Report for a printable summary. Download a backup from Settings every week or so.")))),
      h("div", { class: "frame", "data-name": "Today · example" }, h("div", { class: "card chk", "data-area": "Food safety" }, h("div", { class: "chkrow" }, h("span", { class: "tickbtn is-done", "aria-hidden": "true" }, icon("check")), h("div", {}, h("h3", {}, "Cellar fridge temperature"), h("p", { class: "sub" }, "Daily · allowed 0 to 5 °C"), h("p", { class: "sub" }, "Last: 3 °C · Sam at 08:10")), h("span", { class: "stamp" }, "In range"))),
        h("p", { class: "hint" }, "A finished check looks like this: a filled circle, the reading and who did it."))),
    sec("g-rhythm", "A typical rhythm",
      h("div", { class: "rhythm" },
        rh("Daily", "Opening and closing", "Fire exits clear", "Fridge and freezer temperatures", "Floors and toilets"),
        rh("Weekly", "Mondays", "Fire alarm test", "Emergency lighting look-over", "First aid kit"),
        rh("Monthly", "First of the month", "Extinguishers visual check", "Deep clean schedule", "Review open incidents"),
        rh("Quarterly", "Every three months", "Rolling from the last time it was done", "Daybook warns two weeks before"),
        rh("Six-monthly", "Twice a year", "Fire drill", "Staff briefing"),
        rh("Annual", "Once a year", "Certificates and licences", "Risk assessment review"))),
    sec("g-read", "What the labels mean",
      h("div", { class: "legendbox" },
        h("div", { class: "lg" }, h("span", { class: "badge done" }, "Done"), h("p", {}, "Recorded for this period.")),
        h("div", { class: "lg" }, h("span", { class: "badge due" }, "Due"), h("p", {}, "Needs doing today or this week.")),
        h("div", { class: "lg" }, h("span", { class: "badge overdue" }, "Overdue"), h("p", {}, "A past period was missed. Do it now and add a note.")),
        h("div", { class: "lg" }, h("span", { class: "badge soon" }, "Soon"), h("p", {}, "A rolling check or certificate is due within 14 days (60 and 30 for certificates).")))),
    sec("g-faq", "Questions people ask",
      faq("Where is my data?", "Only in this browser on this device. Nothing is uploaded. Clearing browser data deletes it, so download a backup from Settings."),
      faq("Can two people use it?", "Two people can share one device. Two devices keep separate records until you restore a backup on the other."),
      faq("I ticked the wrong thing.", "Press Undo on that check and give a reason. The entry stays in the history marked as removed, so the record stays honest."),
      faq("Does it keep me legally compliant?", "No. It helps you keep records. The starter checks are examples and the reporting prompts are prompts only. Check requirements with your local authority, insurer or a qualified adviser."),
      faq("A reading is out of range.", "Enter it anyway. Daybook flags it and asks what you did about it, because the record of the action matters as much as the number.")),
    h("div", { class: "row", style: "margin-top:1.6rem" }, h("a", { class: "btn", href: "#/" }, data.venue ? "Back to today" : "Set up your venue"), h("a", { class: "btn ghost", href: "#/about" }, "About and limits")));
  return { title: "How to use", node: root };
}
function cardView() {
  const steps = ["Open Daybook and go to Today.", "Press the circle next to each check when it is done.", "For temperatures press Enter reading and type the number.", "If anything fails, say what you did about it. Do not skip it.", "Anything unusual or anyone hurt: Incidents, then Record an incident, the same day.", "Told off, unsure or stuck? Ask the manager before changing settings."];
  return { title: "Staff quick card", node: h("div", {}, h("p", { class: "noprint" }, h("a", { href: "#/guide" }, "← Back to the guide")),
    h("div", { class: "qcard" }, h("p", { class: "eyebrow" }, data.venue ? data.venue.name : "Daybook"), h("h1", { tabindex: "-1" }, "Daily checks: quick card"), h("ol", {}, steps.map((s) => h("li", {}, s))), h("p", { class: "hint" }, "Daybook keeps a record that checks were done. It does not replace your risk assessments.")),
    h("p", { class: "noprint" }, h("button", { class: "btn", type: "button", onclick: () => window.print() }, "Print this card"))) };
}

// ---- routing -------------------------------------------------------------
let routed = false;
function route(moveFocus = true) {
  animate = moveFocus || !routed; routed = true;
  data = load();
  const parts = (location.hash.replace(/^#/, "") || "/").split("/").filter(Boolean);
  const [a, b, c] = parts;
  let view, current = "#/";
  const missing = () => ({ title: "Not found", node: h("div", {}, heading("Not found"), h("p", {}, "It may have been deleted, or it lives in another browser. "), h("a", { href: "#/" }, "Back to today")) });
  if (a === "about") { view = aboutView(); current = ""; }
  else if (a === "guide") { view = b === "card" ? cardView() : guideView(); current = ""; if (data.venue && !data.meta.guideSeen) { data.meta.guideSeen = true; commit(); } }
  else if (!data.venue) { view = welcomeView(); current = ""; }
  else if (!a) view = todayView();
  else if (a === "incidents") { current = "#/incidents"; view = b === "new" ? incidentForm() : b ? (data.incidents.find((x) => x.id === b) ? incidentDetail(data.incidents.find((x) => x.id === b)) : missing()) : incidentsView(); }
  else if (a === "documents" || a === "training") { current = "#/" + a; view = b === "new" ? registerForm(a) : b ? (data[a].find((x) => x.id === b) ? registerForm(a, data[a].find((x) => x.id === b)) : missing()) : registerView(a); }
  else if (a === "report") { current = "#/report"; view = reportView(); }
  else if (a === "settings") { current = "#/settings"; view = b === "check" ? (c === "new" ? checkForm(null) : data.checks.find((x) => x.id === c) ? checkForm(data.checks.find((x) => x.id === c)) : missing()) : settingsView(); }
  else view = missing();
  paintNav(current);
  if (animate) view.node.classList.add("enter");
  main.replaceChildren(view.node);
  justDone = null;
  document.title = `${view.title} · Daybook`;
  if (moveFocus) { window.scrollTo(0, 0); main.querySelector("h1")?.focus({ preventScroll: true }); }
}
window.addEventListener("hashchange", () => route(true));
route(false);

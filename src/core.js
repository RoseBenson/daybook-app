// Daybook core logic. No DOM and no storage, so it runs in the browser and in Node tests.
// The check lists here are STARTING POINTS for record keeping. They are not legal advice and are not a substitute for
// your own risk assessments or the advice of your responsible person, local authority or insurer.

// ---- dates -----------------------------------------------------------------
export const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
export const today = (now = new Date()) => new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const addMonths = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate(); d.setUTCDate(Math.min(day, last)); return d.toISOString().slice(0, 10); };
export const daysBetween = (a, b) => Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
export const dow = (iso) => new Date(iso + "T00:00:00Z").getUTCDay(); // 0 = Sunday
const monthStart = (iso) => iso.slice(0, 8) + "01";
const monthEnd = (iso) => addDays(addMonths(monthStart(iso), 1), -1);
const clip = (s, n) => String(s ?? "").trim().slice(0, n);
export const makeId = (rnd = Math.random, now = Date.now) => now().toString(36) + rnd().toString(36).slice(2, 8);
export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// ---- frequencies and periods -----------------------------------------------
export const FREQS = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", quarterly: "Every 3 months", sixmonthly: "Every 6 months", annual: "Every year" };
const ROLLING = { quarterly: 3, sixmonthly: 6, annual: 12 }; // measured from the last time it was done
const isRolling = (f) => f in ROLLING;
export const FREQ_ORDER = ["daily", "weekly", "monthly", "quarterly", "sixmonthly", "annual"];

// The calendar period a completion belongs to. Daily checks only apply on open days (null when closed).
export function periodOf(freq, iso, openDays = [0, 1, 2, 3, 4, 5, 6]) {
  if (freq === "daily") return openDays.includes(dow(iso)) ? { start: iso, end: iso } : null;
  if (freq === "weekly") { const back = (dow(iso) + 6) % 7; const start = addDays(iso, -back); return { start, end: addDays(start, 6) }; }
  if (freq === "monthly") return { start: monthStart(iso), end: monthEnd(iso) };
  return null;
}
function prevPeriod(freq, iso, openDays) {
  if (freq === "daily") { for (let i = 1; i <= 8; i++) { const d = addDays(iso, -i); const p = periodOf("daily", d, openDays); if (p) return p; } return null; }
  const cur = periodOf(freq, iso, openDays); return periodOf(freq, addDays(cur.start, -1), openDays);
}
export function periodsBetween(freq, from, to, openDays) {
  if (isRolling(freq)) return [];
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) { const p = periodOf(freq, d, openDays); if (p && p.start === d && p.end <= to) out.push(p); }
  return out;
}

// ---- starter check lists ---------------------------------------------------
const c = (id, title, freq, area, why, extra = {}) => ({ id, title, freq, area, why, kind: "tick", ...extra });
const r = (id, title, freq, area, why, unit, min, max, extra = {}) => ({ id, title, freq, area, why, kind: "reading", unit, min, max, ...extra });
const FIRE = "https://www.gov.uk/workplace-fire-safety-your-responsibilities";
const FSA = "https://www.food.gov.uk/business-guidance";
export const COMMON = [
  c("fire-exits", "Fire exits and escape routes clear and unlocked", "daily", "Fire safety", "Blocked or locked exits are one of the most common fire safety failures.", { link: FIRE }),
  c("fire-alarm", "Fire alarm test (one call point each week)", "weekly", "Fire safety", "Weekly tests show the alarm works and are expected to be recorded.", { link: FIRE }),
  c("emergency-lights", "Emergency lighting visual check", "monthly", "Fire safety", "Check lights are on and undamaged. A full duration test is usually done by a competent person.", { link: FIRE }),
  c("extinguishers", "Fire extinguishers in place and undamaged", "monthly", "Fire safety", "A quick visual check that each one is present, accessible and shows no damage."),
  c("fire-drill", "Fire drill or evacuation practice", "sixmonthly", "Fire safety", "Staff should know what to do. Record who took part and how long it took."),
  c("fra-review", "Fire risk assessment reviewed", "annual", "Fire safety", "Review whenever something changes and at least once a year.", { link: FIRE }),
  c("first-aid", "First aid kit stocked and in date", "monthly", "Health and safety", "Replace anything used or out of date."),
  c("walkways", "Floors and walkways clear, spills dealt with", "daily", "Health and safety", "Slips and trips are a leading cause of injury in venues."),
  c("accident-book", "Accident book reviewed for patterns", "monthly", "Health and safety", "Look for repeat locations or causes."),
  c("electrics", "Plugs, leads and portable equipment visually checked", "monthly", "Health and safety", "Look for damaged cables, scorching or loose plugs. Formal testing is separate."),
  c("water-flush", "Little-used taps and showers run through", "weekly", "Health and safety", "Flushing helps prevent stagnant water, which can encourage Legionella."),
  c("toilets", "Toilets cleaned and stocked", "daily", "Cleaning", "Soap, paper and hand drying available throughout opening."),
];
export const FOOD = [
  r("fridge", "Fridge temperature", "daily", "Food safety", "Keep chilled food at 5°C or below.", "°C", null, 5, { link: FSA }),
  r("freezer", "Freezer temperature", "daily", "Food safety", "Frozen food should be held at -18°C or colder.", "°C", null, -18, { link: FSA }),
  c("hand-wash", "Hand wash stations stocked and used only for hands", "daily", "Food safety", "Soap, paper towels and hot water.", { link: FSA }),
  c("cleaning-sched", "Kitchen cleaning schedule completed", "daily", "Food safety", "Surfaces, equipment and floors cleaned and signed off."),
  c("pest", "Pest check (droppings, damage, sightings)", "weekly", "Food safety", "Any sign should be reported to your pest contractor.", { link: FSA }),
  c("probe-cal", "Probe thermometer checked in iced water and boiling water", "monthly", "Food safety", "Ice water should read about 0°C and boiling water about 100°C."),
  c("allergens", "Allergen information up to date and matches the menu", "monthly", "Food safety", "Check recipes, suppliers and the menu for changes.", { link: FSA }),
];
export const HOT = [r("hot-hold", "Hot holding temperature (when serving)", "daily", "Food safety", "Hot food held for service should stay at 63°C or above.", "°C", 63, null, { link: FSA })];
export const GYM = [
  c("equipment", "Gym equipment inspected, damaged items taken out of use", "daily", "Venue", "Check cables, pins, benches and moving parts before opening."),
  c("defib", "Defibrillator present, charged and pads in date", "weekly", "Venue", "Check the status light and expiry dates."),
  c("pool-chem", "Changing rooms and showers checked", "daily", "Venue", "Floors safe, drains clear, no damage."),
];
export const HALL = [
  c("capacity", "Capacity for today's event confirmed against the licence", "daily", "Venue", "Never exceed the safe or licensed capacity."),
  c("marshals", "Event staff briefed on the emergency procedure", "daily", "Venue", "Before doors open, brief everyone who is working."),
  c("licence-display", "Premises licence summary on display", "monthly", "Venue", "Check the notice is displayed and current."),
];
export const SHOP = [c("stockroom", "Stockroom and delivery areas clear and tidy", "daily", "Venue", "Keep heavy items low and aisles clear.")];

export const VENUE_TYPES = [
  { id: "pub", label: "Pub or bar", lists: [COMMON, FOOD, HOT] },
  { id: "cafe", label: "Café or restaurant", lists: [COMMON, FOOD, HOT] },
  { id: "gym", label: "Gym or leisure", lists: [COMMON, GYM] },
  { id: "hall", label: "Event venue or hall", lists: [COMMON, HALL] },
  { id: "shop", label: "Shop or office", lists: [COMMON, SHOP] },
];
export const DOC_CATEGORIES = ["Fire safety", "Gas and electrical", "Food hygiene", "Insurance", "Licences", "Health and safety", "Other"];
export const DOC_STARTERS = ["Fire risk assessment", "Gas safety certificate", "Electrical installation condition report", "Portable appliance testing (PAT)", "Public liability insurance", "Employers' liability insurance", "Premises licence", "Food hygiene rating", "Legionella risk assessment"];

// ---- setting up a venue ----------------------------------------------------
export function newData() { return { venue: null, checks: [], completions: [], incidents: [], documents: [], training: [], meta: {} }; }
export function validateVenue(input) {
  const errors = {}, openDays = [...new Set((input.openDays ?? []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  const v = { name: clip(input.name, 120), type: input.type, address: clip(input.address, 300), responsible: clip(input.responsible, 120), openDays };
  if (!v.name) errors.name = "Enter the venue name.";
  if (!VENUE_TYPES.some((t) => t.id === v.type)) errors.type = "Choose the closest type.";
  if (!openDays.length) errors.openDays = "Choose at least one opening day.";
  return { ok: !Object.keys(errors).length, errors, value: v };
}
export function startVenue(input, todayIso, existing = newData()) {
  const r = validateVenue(input);
  if (!r.ok) return r;
  const type = VENUE_TYPES.find((t) => t.id === r.value.type);
  const checks = type.lists.flat().map((t) => ({ ...t, enabled: true, since: todayIso, custom: false }));
  return { ok: true, errors: {}, value: { ...existing, venue: { ...r.value, started: todayIso }, checks } };
}
export function validateCheck(input) {
  const errors = {};
  const v = { title: clip(input.title, 140), freq: input.freq, area: clip(input.area, 60) || "Other", kind: input.kind === "reading" ? "reading" : "tick", why: clip(input.why, 400), unit: clip(input.unit, 12), min: null, max: null };
  if (!v.title) errors.title = "Give the check a name.";
  if (!(v.freq in FREQS)) errors.freq = "Choose how often it is done.";
  if (v.kind === "reading") {
    const num = (x) => (x === "" || x == null ? null : Number(x));
    v.min = num(input.min); v.max = num(input.max);
    if ([v.min, v.max].some((x) => x !== null && !Number.isFinite(x))) errors.min = "Limits must be numbers.";
    else if (v.min !== null && v.max !== null && v.min > v.max) errors.min = "The lowest allowed value is above the highest.";
    else if (v.min === null && v.max === null) errors.min = "Give a lowest or highest allowed value, so out-of-range readings can be flagged.";
  }
  return { ok: !Object.keys(errors).length, errors, value: v };
}

// ---- completing checks -----------------------------------------------------
export function evaluateReading(check, value) {
  if (!Number.isFinite(value)) return { ok: false, reason: "Enter a number." };
  if (check.min !== null && check.min !== undefined && value < check.min) return { ok: false, reason: `Below the lowest allowed (${check.min}${check.unit ?? ""})` };
  if (check.max !== null && check.max !== undefined && value > check.max) return { ok: false, reason: `Above the highest allowed (${check.max}${check.unit ?? ""})` };
  return { ok: true, reason: "In range" };
}
export function limitsText(check) {
  const { min, max, unit = "" } = check;
  if (min != null && max != null) return `${min} to ${max}${unit}`;
  return min != null ? `${min}${unit} or above` : `${max}${unit} or below`;
}
// input: { checkId, date, time, by, result ("pass"|"fail"), value, note, action }
export function validateCompletion(data, input, todayIso) {
  const errors = {}, check = data.checks.find((x) => x.id === input.checkId);
  if (!check) return { ok: false, errors: { checkId: "That check no longer exists." } };
  const v = { checkId: check.id, date: input.date || todayIso, time: /^\d{2}:\d{2}$/.test(input.time ?? "") ? input.time : "", by: clip(input.by, 80), note: clip(input.note, 600), action: clip(input.action, 600), value: null, result: "pass" };
  if (!isDate(v.date) || v.date > todayIso) errors.date = "Use today or an earlier date.";
  if (!v.by) errors.by = "Say who did it.";
  if (check.kind === "reading") {
    const n = input.value === "" || input.value == null ? NaN : Number(input.value);
    if (!Number.isFinite(n)) errors.value = "Enter the reading.";
    else { v.value = n; v.result = evaluateReading(check, n).ok ? "pass" : "fail"; }
  } else v.result = input.result === "fail" ? "fail" : "pass";
  if (v.result === "fail" && !v.action && !errors.value) errors.action = "Say what you did about it.";
  return { ok: !Object.keys(errors).length, errors, value: v };
}
export function recordCompletion(data, input, todayIso, nowIso = new Date().toISOString(), id = makeId()) {
  const r = validateCompletion(data, input, todayIso);
  if (!r.ok) return r;
  return { ok: true, errors: {}, value: { ...data, completions: [...data.completions, { id, ...r.value, recorded: nowIso }] } };
}
export const live = (data) => data.completions.filter((x) => !x.voided);
export function voidCompletion(data, id, reason, nowIso = new Date().toISOString()) {
  const why = clip(reason, 300);
  if (!why) return { ok: false, errors: { reason: "Say why you are removing it." } };
  return { ok: true, errors: {}, value: { ...data, completions: data.completions.map((x) => (x.id === id ? { ...x, voided: { at: nowIso, reason: why } } : x)) } };
}

// ---- status of a check -----------------------------------------------------
const inPeriod = (comps, p) => comps.find((x) => x.date >= p.start && x.date <= p.end);
// state: done | due | overdue | soon | closed | off
export function checkStatus(check, data, todayIso) {
  if (!check.enabled) return { state: "off", label: "Not in use" };
  const open = data.venue?.openDays ?? [0, 1, 2, 3, 4, 5, 6];
  const comps = live(data).filter((x) => x.checkId === check.id).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const last = comps.at(-1) ?? null;
  if (isRolling(check.freq)) {
    if (!last) { const due = check.since; return todayIso > due ? { state: "overdue", label: "Never recorded", last, next: due } : { state: "due", label: "Due now", last, next: due }; }
    const next = addMonths(last.date, ROLLING[check.freq]), left = daysBetween(todayIso, next);
    if (left < 0) return { state: "overdue", label: `Overdue by ${-left} day${left === -1 ? "" : "s"}`, last, next };
    if (left <= 14) return { state: "soon", label: left === 0 ? "Due today" : `Due in ${left} day${left === 1 ? "" : "s"}`, last, next };
    return { state: "done", label: `Next due ${next}`, last, next };
  }
  const p = periodOf(check.freq, todayIso, open);
  if (!p) return { state: "closed", label: "Closed today", last };
  const doneNow = inPeriod(comps, p);
  if (doneNow) return { state: "done", label: "Done", last: doneNow, done: doneNow };
  const prev = prevPeriod(check.freq, todayIso, open);
  if (prev && prev.end >= check.since && !inPeriod(comps, prev)) return { state: "overdue", label: check.freq === "daily" ? `Missed ${prev.start}` : check.freq === "weekly" ? `Missed week of ${prev.start}` : `Missed ${prev.start.slice(0, 7)}`, last };
  return { state: "due", label: "Due", last };
}
export function todayList(data, todayIso) {
  return data.checks.map((chk) => ({ check: chk, status: checkStatus(chk, data, todayIso) })).filter((x) => x.status.state !== "off");
}
const ORDER = { overdue: 0, due: 1, soon: 2, done: 3, closed: 4 };
export const sortTodayList = (list) => [...list].sort((a, b) => ORDER[a.status.state] - ORDER[b.status.state] || FREQ_ORDER.indexOf(a.check.freq) - FREQ_ORDER.indexOf(b.check.freq) || a.check.title.localeCompare(b.check.title));
// how much of today's work is done: counts checks that are relevant today
export function progress(data, todayIso) {
  const rel = todayList(data, todayIso).filter((x) => ["done", "due", "overdue"].includes(x.status.state) && (x.check.freq === "daily" || x.status.state !== "done" || x.status.done?.date === todayIso));
  const done = rel.filter((x) => x.status.state === "done").length;
  return { done, total: rel.length, left: rel.length - done };
}

// ---- documents and training ------------------------------------------------
export function expiryStatus(item, todayIso) {
  if (!item.expires) return { state: "none", label: "No expiry date" };
  const days = daysBetween(todayIso, item.expires);
  if (days < 0) return { state: "expired", label: `Expired ${-days} day${days === -1 ? "" : "s"} ago`, days };
  if (days === 0) return { state: "due", label: "Expires today", days };
  if (days <= 30) return { state: "due", label: `Expires in ${days} day${days === 1 ? "" : "s"}`, days };
  if (days <= 60) return { state: "soon", label: `Expires in ${days} days`, days };
  return { state: "ok", label: `Valid until ${item.expires}`, days };
}
export function validateDocument(input) {
  const errors = {};
  const v = { name: clip(input.name, 140), category: DOC_CATEGORIES.includes(input.category) ? input.category : "Other", issuer: clip(input.issuer, 120), issued: String(input.issued ?? "").trim(), expires: String(input.expires ?? "").trim(), note: clip(input.note, 600) };
  if (!v.name) errors.name = "Name the document.";
  if (v.issued && !isDate(v.issued)) errors.issued = "Use a valid date.";
  if (v.expires && !isDate(v.expires)) errors.expires = "Use a valid date.";
  if (!errors.issued && !errors.expires && v.issued && v.expires && v.expires < v.issued) errors.expires = "The expiry date is before the issue date.";
  return { ok: !Object.keys(errors).length, errors, value: v };
}
export function validateTraining(input) {
  const errors = {};
  const v = { person: clip(input.person, 100), course: clip(input.course, 140), completed: String(input.completed ?? "").trim(), expires: String(input.expires ?? "").trim(), note: clip(input.note, 600) };
  if (!v.person) errors.person = "Enter the person's name.";
  if (!v.course) errors.course = "Enter the course or topic.";
  if (!isDate(v.completed)) errors.completed = "Choose the date it was completed.";
  if (v.expires && !isDate(v.expires)) errors.expires = "Use a valid date.";
  if (!errors.completed && !errors.expires && v.expires && v.expires < v.completed) errors.expires = "The expiry date is before the completion date.";
  return { ok: !Object.keys(errors).length, errors, value: v };
}
export const sortByExpiry = (list, todayIso) => [...list].sort((a, b) => { const rank = { expired: 0, due: 1, soon: 2, ok: 3, none: 4 }; const sa = expiryStatus(a, todayIso), sb = expiryStatus(b, todayIso); return rank[sa.state] - rank[sb.state] || (a.expires || "9").localeCompare(b.expires || "9"); });

// ---- incidents -------------------------------------------------------------
export const INCIDENT_KINDS = { accident: "Accident or injury", nearmiss: "Near miss", illness: "Illness", violence: "Violence or abuse", property: "Damage or property", other: "Other" };
export const PERSON_TYPES = { staff: "Staff member", visitor: "Customer or visitor", contractor: "Contractor", member: "Member or guest", other: "Someone else" };
export const SEVERITIES = { none: "No injury", firstaid: "First aid on site", medical: "Saw a doctor or went to hospital", serious: "Admitted to hospital or serious injury", fatal: "Died" };
export function validateIncident(input, todayIso) {
  const errors = {};
  const v = { date: String(input.date ?? "").trim(), time: /^\d{2}:\d{2}$/.test(input.time ?? "") ? input.time : "", kind: input.kind in INCIDENT_KINDS ? input.kind : "", personType: input.personType in PERSON_TYPES ? input.personType : "", person: clip(input.person, 100),
    location: clip(input.location, 120), description: clip(input.description, 3000), severity: input.severity in SEVERITIES ? input.severity : "", treatment: clip(input.treatment, 1000), actionTaken: clip(input.actionTaken, 2000), recordedBy: clip(input.recordedBy, 80) };
  if (!isDate(v.date) || v.date > todayIso) errors.date = "Use today or an earlier date.";
  if (!v.kind) errors.kind = "Choose what kind of incident it was.";
  if (!v.personType) errors.personType = "Say who was involved.";
  if (!v.description) errors.description = "Describe what happened, in plain words.";
  if (!v.severity) errors.severity = "Choose the outcome.";
  if (!v.recordedBy) errors.recordedBy = "Say who is recording this.";
  return { ok: !Object.keys(errors).length, errors, value: v };
}
// A prompt, not a decision: whether something must be reported depends on the facts and the current rules.
export function reportableHint(inc) {
  if (inc.severity === "serious" || inc.severity === "fatal") return "This may need reporting to the Health and Safety Executive (RIDDOR). Check the HSE guidance today, because some reports must be made without delay.";
  if (inc.severity === "medical" && inc.personType === "staff") return "If the person is off work or cannot do their usual duties for more than seven days, it may be reportable under RIDDOR. Check the HSE guidance.";
  if (inc.kind === "violence") return "Consider whether this should be reported to the police, and whether staff need support.";
  return "";
}
export function closeIncident(inc, note, dateIso) {
  const n = clip(note, 1000);
  if (!n) return { ok: false, errors: { closing: "Say how this was resolved or what changed." } };
  return { ok: true, errors: {}, value: { ...inc, status: "closed", closedOn: dateIso, closing: n } };
}
export const openIncidents = (data) => data.incidents.filter((i) => i.status !== "closed");

// ---- what needs attention --------------------------------------------------
export function attention(data, todayIso) {
  const list = todayList(data, todayIso);
  const count = (s) => list.filter((x) => x.status.state === s).length;
  const since = addDays(todayIso, -7);
  const problems = live(data).filter((x) => x.result === "fail" && x.date > since && x.date <= todayIso).length;
  const expiring = (arr) => arr.filter((x) => ["expired", "due"].includes(expiryStatus(x, todayIso).state));
  const docs = expiring(data.documents), train = expiring(data.training);
  return { overdue: count("overdue"), due: count("due"), problems, docs: docs.length, docsExpired: docs.filter((x) => expiryStatus(x, todayIso).state === "expired").length, training: train.length, openIncidents: openIncidents(data).length };
}
export const attentionTotal = (a) => a.overdue + a.problems + a.docs + a.training + a.openIncidents;

// ---- the report ------------------------------------------------------------
export function buildReport(data, from, to, todayIso) {
  const open = data.venue?.openDays;
  const comps = live(data);
  const lastFull = addDays(todayIso, -1);
  const upTo = to < lastFull ? to : lastFull; // today is not counted as missed until it has passed
  const checks = data.checks.filter((x) => x.enabled).map((chk) => {
    const mine = comps.filter((x) => x.checkId === chk.id);
    const inRange = mine.filter((x) => x.date >= from && x.date <= to);
    const base = { check: chk, completions: inRange.length, failures: inRange.filter((x) => x.result === "fail").length };
    if (isRolling(chk.freq)) { const st = checkStatus(chk, data, to < todayIso ? to : todayIso); return { ...base, mode: "rolling", last: st.last?.date ?? null, next: st.next ?? null, state: st.state }; }
    const start = from < chk.since ? chk.since : from;
    const periods = periodsBetween(chk.freq, start, upTo, open);
    const missed = periods.filter((p) => !inPeriod(mine, p));
    return { ...base, mode: "periodic", expected: periods.length, done: periods.length - missed.length, missed: missed.map((p) => p.start), pct: periods.length ? Math.round(((periods.length - missed.length) / periods.length) * 100) : null };
  });
  const scored = checks.filter((x) => x.mode === "periodic" && x.expected);
  const totalExpected = scored.reduce((n, x) => n + x.expected, 0), totalDone = scored.reduce((n, x) => n + x.done, 0);
  const byId = Object.fromEntries(data.checks.map((x) => [x.id, x]));
  const problems = comps.filter((x) => x.result === "fail" && x.date >= from && x.date <= to).sort((a, b) => a.date.localeCompare(b.date)).map((x) => ({ ...x, title: byId[x.checkId]?.title ?? "(removed check)", unit: byId[x.checkId]?.unit ?? "" }));
  return {
    venue: data.venue, from, to, generated: todayIso, checks, overall: totalExpected ? Math.round((totalDone / totalExpected) * 100) : null, totalExpected, totalDone, problems,
    incidents: data.incidents.filter((i) => i.date >= from && i.date <= to).sort((a, b) => a.date.localeCompare(b.date)),
    documents: sortByExpiry(data.documents, to).map((d) => ({ ...d, status: expiryStatus(d, to) })), training: sortByExpiry(data.training, to).map((t) => ({ ...t, status: expiryStatus(t, to) })),
    voided: data.completions.filter((x) => x.voided && x.date >= from && x.date <= to).length,
  };
}
const csvCell = (v) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// Spreadsheet formulas in a cell would run when opened in Excel, so any cell that starts with = + - @ is prefixed.
const safeCell = (v) => csvCell(typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? "'" + v : v);
export function completionsCsv(data, from, to) {
  const byId = Object.fromEntries(data.checks.map((x) => [x.id, x]));
  const rows = [["Date", "Time", "Check", "Area", "Frequency", "Result", "Reading", "Unit", "Done by", "Note", "Action taken"]];
  for (const x of live(data).filter((y) => y.date >= from && y.date <= to).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))) {
    const k = byId[x.checkId]; rows.push([x.date, x.time, k?.title ?? "(removed check)", k?.area ?? "", FREQS[k?.freq] ?? "", x.result === "fail" ? "Problem" : "OK", x.value ?? "", k?.unit ?? "", x.by, x.note, x.action]);
  }
  return rows.map((r2) => r2.map(safeCell).join(",")).join("\r\n") + "\r\n";
}

// ---- backup, restore, merge ------------------------------------------------
const COLLECTIONS = ["checks", "completions", "incidents", "documents", "training"];
export const exportJson = (data, nowIso = new Date().toISOString()) => JSON.stringify({ app: "daybook", version: 1, exported: nowIso, data }, null, 2);
export function parseImport(text) {
  let raw; try { raw = JSON.parse(text); } catch { return { ok: false, error: "That file is not valid JSON." }; }
  if (!raw || raw.app !== "daybook" || typeof raw.data !== "object" || !raw.data) return { ok: false, error: "That does not look like a Daybook backup." };
  const d = raw.data, out = newData();
  let skipped = 0;
  const venue = d.venue ? validateVenue(d.venue) : null;
  if (venue?.ok) out.venue = { ...venue.value, started: isDate(d.venue.started) ? d.venue.started : today() };
  for (const k of COLLECTIONS) for (const item of Array.isArray(d[k]) ? d[k] : []) {
    const ok = item && typeof item.id === "string" && item.id && cleanItem(k, item, out);
    if (!ok) skipped++;
  }
  out.meta = d.meta && typeof d.meta === "object" ? { lastBy: clip(d.meta.lastBy, 80), lastExport: typeof d.meta.lastExport === "string" ? d.meta.lastExport : undefined } : {};
  return { ok: true, data: out, skipped };
}
function cleanItem(kind, it, out) {
  const id = it.id.slice(0, 40);
  if (kind === "checks") {
    const v = validateCheck(it); if (!v.ok || !isDate(it.since)) return false;
    out.checks.push({ id, ...v.value, since: it.since, enabled: it.enabled !== false, custom: !!it.custom, ...(it.link && /^https?:\/\//.test(it.link) ? { link: String(it.link).slice(0, 300) } : {}) }); return true;
  }
  if (kind === "completions") {
    if (!isDate(it.date) || !it.checkId || !clip(it.by, 80) || !["pass", "fail"].includes(it.result)) return false;
    const v = { id, checkId: String(it.checkId).slice(0, 40), date: it.date, time: /^\d{2}:\d{2}$/.test(it.time ?? "") ? it.time : "", by: clip(it.by, 80), result: it.result, value: Number.isFinite(it.value) ? it.value : null, note: clip(it.note, 600), action: clip(it.action, 600), recorded: typeof it.recorded === "string" ? it.recorded : "" };
    if (it.voided?.reason) v.voided = { at: String(it.voided.at ?? ""), reason: clip(it.voided.reason, 300) };
    out.completions.push(v); return true;
  }
  if (kind === "incidents") {
    const v = validateIncident(it, "9999-12-31"); if (!v.ok) return false;
    out.incidents.push({ id, ...v.value, status: it.status === "closed" ? "closed" : "open", ...(it.status === "closed" ? { closedOn: isDate(it.closedOn) ? it.closedOn : v.value.date, closing: clip(it.closing, 1000) } : {}) }); return true;
  }
  const v = kind === "documents" ? validateDocument(it) : validateTraining(it); if (!v.ok) return false;
  out[kind].push({ id, ...v.value }); return true;
}
// Adds anything new from a backup. Nothing is ever deleted by an import.
export function mergeData(existing, incoming) {
  const out = { ...existing, venue: existing.venue ?? incoming.venue, meta: { ...incoming.meta, ...existing.meta } };
  let added = 0;
  for (const k of COLLECTIONS) { const ids = new Set(existing[k].map((x) => x.id)); const fresh = incoming[k].filter((x) => !ids.has(x.id)); out[k] = [...existing[k], ...fresh]; added += fresh.length; }
  return { data: out, added };
}

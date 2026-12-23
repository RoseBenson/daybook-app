// An invented venue with two weeks of history, so a new user can see how Daybook looks when it is in use.
import { startVenue, addDays, addMonths, dow, newData } from "./core.js";

export function exampleData(todayIso) {
  const since = addDays(todayIso, -14);
  let d = startVenue({ name: "The Fox and Hound (example)", type: "pub", address: "1 High Street, Exampletown", responsible: "Sam Taylor", openDays: [2, 3, 4, 5, 6, 0] }, since, newData()).value;
  let n = 0; const id = () => "ex-c" + ++n;
  const add = (checkId, date, extra = {}) => d.completions.push({ id: id(), checkId, date, time: extra.time ?? "09:10", by: extra.by ?? (n % 3 ? "Sam" : "Priya"), result: "pass", value: null, note: "", action: "", recorded: date + "T09:10:00.000Z", ...extra });
  const open = [2, 3, 4, 5, 6, 0];
  for (let i = 0; i < 14; i++) {
    const day = addDays(since, i); if (!open.includes(dow(day))) continue;
    const skipWalk = i === 6, skipHand = i === 3;
    for (const k of ["fire-exits", "toilets", "cleaning-sched"]) add(k, day);
    if (!skipWalk) add("walkways", day);
    if (!skipHand) add("hand-wash", day);
    const bad = i === 8;
    add("fridge", day, { value: bad ? 7.5 : 2 + (i % 3), result: bad ? "fail" : "pass", action: bad ? "Moved stock to the cellar fridge and called the engineer. Re-checked at 14:00: 3.5°C." : "", time: "08:45" });
    add("freezer", day, { value: -19 - (i % 3), time: "08:48" });
    add("hot-hold", day, { value: 66 + (i % 6), time: "12:20" });
  }
  if (open.includes(dow(todayIso))) { add("fire-exits", todayIso, { time: "08:30" }); add("toilets", todayIso, { time: "08:35" }); add("fridge", todayIso, { value: 3, time: "08:45" }); add("freezer", todayIso, { value: -20, time: "08:48" }); }
  for (const day of [addDays(since, 1), addDays(since, 8)]) { add("fire-alarm", day, { time: "10:05" }); add("pest", day); }
  add("first-aid", addDays(since, 4)); add("emergency-lights", addDays(since, 4)); add("extinguishers", addDays(since, 4)); add("probe-cal", addDays(since, 5)); add("allergens", addDays(since, 5)); add("accident-book", addDays(since, 5)); add("electrics", addDays(since, 5));
  add("water-flush", addDays(since, 2));
  add("fra-review", addDays(addMonths(todayIso, -12), 9), { by: "Sam", note: "Reviewed with the fire safety consultant." });
  add("fire-drill", addMonths(todayIso, -7), { by: "Priya", note: "All 9 staff out in 2 minutes 40 seconds." });
  d.incidents.push(
    { id: "ex-i1", date: addDays(todayIso, -3), time: "21:30", kind: "accident", personType: "visitor", person: "Customer (name not taken)", location: "Bar area", description: "A customer slipped on a wet patch near the bar after a spill and fell onto one knee.", severity: "firstaid", treatment: "Ice pack and a seat for 10 minutes. Declined further help.", actionTaken: "Floor dried and wet floor sign placed. Staff reminded to mop spills straight away.", recordedBy: "Priya", status: "open" },
    { id: "ex-i2", date: addDays(todayIso, -10), time: "18:05", kind: "nearmiss", personType: "staff", person: "", location: "Cellar", description: "A keg was left on the cellar stairs and nearly caused a trip.", severity: "none", treatment: "", actionTaken: "Keg moved. Handover note added to the cellar checklist.", recordedBy: "Sam", status: "closed", closedOn: addDays(todayIso, -9), closing: "Cellar checklist updated and staff briefed." });
  d.documents.push(
    { id: "ex-d1", name: "Fire risk assessment", category: "Fire safety", issuer: "Brightside Fire Consultants", issued: addDays(addMonths(todayIso, -12), 9), expires: addDays(todayIso, 25), note: "" },
    { id: "ex-d2", name: "Gas safety certificate", category: "Gas and electrical", issuer: "A. Plumber Ltd", issued: addMonths(addDays(todayIso, -12), -12), expires: addDays(todayIso, -12), note: "Renewal needs booking." },
    { id: "ex-d3", name: "Public liability insurance", category: "Insurance", issuer: "Example Insurance", issued: addDays(todayIso, -165), expires: addDays(todayIso, 200), note: "" },
    { id: "ex-d4", name: "Portable appliance testing (PAT)", category: "Gas and electrical", issuer: "Sparks Testing", issued: addDays(todayIso, -320), expires: addDays(todayIso, 45), note: "" },
    { id: "ex-d5", name: "Premises licence", category: "Licences", issuer: "Exampletown Council", issued: "2019-05-01", expires: "", note: "" });
  d.training.push(
    { id: "ex-t1", person: "Sam Taylor", course: "Level 2 Food Hygiene", completed: addDays(todayIso, -400), expires: addDays(todayIso, 330), note: "" },
    { id: "ex-t2", person: "Priya Nair", course: "Fire marshal", completed: addDays(todayIso, -350), expires: addDays(todayIso, 15), note: "" },
    { id: "ex-t3", person: "Priya Nair", course: "Emergency first aid at work", completed: addDays(todayIso, -800), expires: addDays(todayIso, -20), note: "Course booked for next month." });
  d.meta = { example: true, lastBy: "Sam" };
  return d;
}

// Browser storage. Everything stays in this browser's localStorage; nothing is sent anywhere.
import { newData, parseImport, exportJson } from "./core.js";

const KEY = "daybook.v1";
let memory = null; // used when the browser blocks storage, so the app still works for this visit
export let persistent = true;

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return newData();
    const r = parseImport(raw);
    return r.ok ? r.data : newData();
  } catch { return null; }
}
export function load() {
  if (memory) return memory;
  const s = read();
  if (s) return (memory = s);
  persistent = false;
  return (memory = newData());
}
export function save(data) {
  memory = data;
  if (!persistent) return false;
  try { localStorage.setItem(KEY, exportJson(data)); return true; } catch { persistent = false; return false; }
}

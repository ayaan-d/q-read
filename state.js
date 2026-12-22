"use strict";
// Everything the reader changes: settings, the place they stopped, bookmarks and surahs marked as read.
// It lives in this browser. account.js can also sync it, so each item keeps the time it was last changed
// and, when two devices differ, the newer change wins item by item.
const store = {
  get(k, d) { try { const v = localStorage.getItem("ipr:" + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  put(k, v) { try { localStorage.setItem("ipr:" + k, JSON.stringify(v)); } catch {} },
  set(k, v) {                    // a change made by the reader
    const times = this.get("times", {}); times[k] = Math.max(Date.now(), (times[k] || 0) + 1);
    this.put(k, v); this.put("times", times); onChange(k);
  },
  clear() { for (const k of Object.keys(localStorage)) if (k.startsWith("ipr:")) localStorage.removeItem(k); },
};
let onChange = () => {};         // account.js listens here
const SYNCED = ["theme", "optTj", "optTr", "optTl", "optWbw", "optPageWbw", "optWbwTr", "optWbwTl", "optTapSound", "optHoverTr", "optHoverTl", "optAuto", "optSize", "optPageSize", "last", "homeTab", "surahDesc", "juzDesc"];

// marks: id -> [time, 1 or 0]. "bm" holds bookmarks ("2:255" an ayah, "p49" a page), "done" surahs read ("67"), "jz" juz read ("30").
// A removed mark stays as 0, so another device doesn't bring it back.
const marks = {
  has: (kind, id) => store.get(kind, {})[id]?.[1] === 1,
  list: kind => Object.entries(store.get(kind, {})).filter(([, m]) => m[1] === 1).sort((a, b) => b[1][0] - a[1][0]).map(([id]) => id),
  set(kind, id, on) {
    const all = store.get(kind, {}); all[id] = [Math.max(Date.now(), (all[id]?.[0] || 0) + 1), on ? 1 : 0];
    store.put(kind, all); onChange(kind);
  },
  toggle(kind, id) { const on = !this.has(kind, id); this.set(kind, id, on); return on; },
};

// the whole state as one object, for syncing
function readState() {
  const times = store.get("times", {}), set = {};
  for (const k of SYNCED) { const v = store.get(k, null); if (v !== null) set[k] = [times[k] || 0, v]; }
  return { set, bm: store.get("bm", {}), done: store.get("done", {}), jz: store.get("jz", {}) };
}
function mergeState(a, b) {
  const out = {};
  for (const part of ["set", "bm", "done", "jz"]) {
    const x = a[part] || {}, y = b[part] || {}; out[part] = {};
    for (const k of [...new Set([...Object.keys(x), ...Object.keys(y)])].sort()) {
      const p = x[k], q = y[k];
      out[part][k] = !p ? q : !q ? p : p[0] !== q[0] ? (p[0] > q[0] ? p : q) : (JSON.stringify(p) >= JSON.stringify(q) ? p : q);
    }
  }
  return out;
}
function writeState(s) {
  const times = store.get("times", {});
  for (const k of SYNCED) if (s.set[k]) { times[k] = s.set[k][0]; store.put(k, s.set[k][1]); }
  store.put("times", times); store.put("bm", s.bm); store.put("done", s.done); store.put("jz", s.jz);
}

// before the first paint
{ const t = store.get("theme", "light"); if (t === "sepia" || t === "dark") document.documentElement.dataset.theme = t; }

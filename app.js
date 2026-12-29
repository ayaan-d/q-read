"use strict";
const WORD_BASE = "https://audio.qurancdn.com/wbw/";
const AYAH_BASE = "https://verses.quran.foundation/Alafasy/mp3/";
const BISMILLAH = "بِسْمِ اللّٰهِ الرَّحْمٰنِ الرَّحِیْمِ";
const LEGEND = [["ghunnah","Ghunnah"],["ikhafa","Ikhfa"],["ikhafa_shafawi","Ikhfa shafawi"],["idgham_ghunnah","Idgham with ghunnah"],["idgham_wo_ghunnah","Idgham without ghunnah"],["idgham_shafawi","Idgham shafawi"],["idgham_mutajanisayn","Idgham of similar letters"],["iqlab","Iqlab"],["qalaqah","Qalqalah"],["madda_normal","Madd (2)"],["madda_permissible","Madd (2, 4, 6)"],["madda_obligatory_mottasel","Madd muttasil"],["madda_obligatory_monfasel","Madd munfasil"],["madda_necessary","Madd lazim"],["silent","Silent / not read"]];

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(3, "0");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const main = $("main");
let index;
let mode = "home";               // "home", "list" (ayah by ayah) or "page" (reading view)
let surah = 0, page = 0;         // what is open in the list / the reading view

const getJSON = async url => { const r = await fetch(url); if (!r.ok) throw new Error(url + " " + r.status); return r.json(); };
const surahUrl = n => `data/${pad(n)}.json?v=${index.v}`;
const pagesUrl = () => `data/pages.json?v=${index.v}`;

// surahs already loaded: number -> its ayahs
const book = {};
async function load(n) {
  if (!book[n]) {
    const { a } = await getJSON(surahUrl(n));
    for (const x of a) x.w = x.x.filter(i => typeof i !== "string");
    book[n] = a;
  }
  return book[n];
}
let pages, startPage;            // startPage: "2:255" -> the page it begins on
async function loadPages() {
  if (pages) return;
  const p = await getJSON(pagesUrl()); startPage = {};
  p.forEach((pg, i) => { for (const line of pg.slice(1)) if (line.length) for (const [s, a, from] of line) if (!from) startPage[s + ":" + a] = i + 1; });
  pages = p;
}

// ---------- where the reader is ----------
// The address bar always shows the plain site address. The place ("#/2/255", "#/page/49") is kept in the browser's
// history entry instead, so refresh, back and forward still work. A link with a place in it opens there, then is tidied.
const plain = () => location.pathname + location.search;
const here = () => history.state?.at || "#/";
const setHere = at => { if (here() !== at) try { history.replaceState({ at }, "", plain()); } catch {} };   // browsers limit very fast changes
const adoptLink = () => { if (location.hash) history.replaceState({ at: location.hash }, "", plain()); };
const go = at => { if (here() !== at) history.pushState({ at }, "", plain()); route(); };
document.addEventListener("click", e => {
  const a = e.target.closest('a[href^="#/"]'); if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault(); go(a.getAttribute("href"));
});
addEventListener("popstate", () => { if (index) { adoptLink(); route(); } });

// ---------- screens ----------
const setTitle = (big, small) => { $("title").innerHTML = esc(big) + (small ? `<small>${esc(small)}</small>` : ""); };
const ICONS = { page: '<path d="M12 6c-2.5-1.6-5.5-1.8-8.500-1.700v13.500c3-.1 6 .1 8.500 1.700 2.500-1.600 5.500-1.800 8.500-1.700V4.300C17.500 4.200 14.500 4.400 12 6zM12 6v13.500"/>', list: '<path d="M4 6h16M4 12h16M4 18h10"/>' };
function setMode(m) {
  mode = m; endFlip();
  document.body.classList.toggle("paged", m === "page"); document.body.classList.remove("reading");
  $("home").hidden = m === "home"; $("openAccount").hidden = m !== "home"; $("jump").hidden = $("switch").hidden = m === "home"; $("turn").hidden = m !== "page";
  if (m === "home") return;
  const to = m === "page" ? "list" : "page";
  $("switch").innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[to]}</svg>`;
  $("switch").setAttribute("aria-label", to === "page" ? "Reading view" : "Ayah by ayah"); $("switch").title = to === "page" ? "Reading view" : "Ayah by ayah";
  $("jump").setAttribute("aria-label", m === "page" ? "Go to page" : "Go to ayah");
}
// "last" is where the reader is: [surah, ayah], plus the page in the reading view
const setLast = (s, a, p) => {
  const at = p ? [s, a, p] : [s, a]; if (String(store.get("last", "")) !== String(at)) store.set("last", at);
  setHere(p ? `#/page/${p}` : `#/${s}/${a}`);
  $("switch").href = mode === "page" ? `#/${s}/${a}` : `#/page/${s}:${a}`;
};
const loadFailed = (title, sub) => {
  surah = page = 0; setTitle(title, sub); $("jump").hidden = $("switch").hidden = $("turn").hidden = true; document.body.classList.remove("paged");
  main.innerHTML = `<p class="empty">This couldn't be loaded. If you're offline, it hasn't been saved yet.<br><br><button class="btn" id="retry">Try again</button></p>`;
  $("retry").onclick = route;
};
// "Al-Baqarah", "al baqara" and "baqarah" should all match
const fold = s => s.toLowerCase().normalize("NFD").replace(/ee/g, "i").replace(/oo/g, "u").replace(/[^a-z0-9\u0621-\u064a]/g, "").replace(/(.)\1+/g, "$1");

const BM = '<svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6.500 4h11v16.500L12 16.200 6.500 20.500z"/></svg>';
const TICK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.500l4.500 4.500L19 7.500"/></svg>';
const bmButton = (id, label) => `<button class="bmk" data-bm="${id}" aria-pressed="${marks.has("bm", id)}" aria-label="Bookmark ${label}">${BM}</button>`;
const tickButton = (kind, id, name) => `<button class="tick" data-${kind}="${id}" aria-pressed="${marks.has(kind, id)}" aria-label="${esc(name)} read" title="Mark as read"><span>${TICK}</span></button>`;
const doneButton = n => `<button class="btn done" data-done="${n}" aria-pressed="${marks.has("done", n)}" title="${esc(index.surahs[n - 1][1])}">${TICK}<span>Mark as read</span><span>Read</span></button>`;
const ARROW = { false: '<path d="M12 5v14M6 13l6 6 6-6"/>', true: '<path d="M12 19V5M6 11l6-6 6 6"/>' };
// a bookmark's address, surah and place; nothing for ids that don't exist
function bookmark(id) {
  const m = id.match(/^(?:p(\d+)|(\d+):(\d+))$/); if (!m) return;
  if (!m[1]) { const s = index.surahs[m[2] - 1]; return s && m[3] >= 1 && m[3] <= s[4] ? [`#/${m[2]}/${m[3]}`, s[1], `Ayah ${m[3]}`] : undefined; }
  const p = +m[1]; if (p < 1 || p > 610) return;
  if (!pages) return [`#/page/${p}`, `Page ${p}`, ""];
  const segs = pages[p - 1].slice(1).filter(l => l.length).flat(), names = [...new Set(segs.map(x => x[0]))].map(n => index.surahs[n - 1][1]);
  return [`#/page/${p}`, names.join(", "), `Page ${p} · from ayah ${segs[0][1]}`];
}

function drawBookmarks() {
  const ids = marks.list("bm"), list = ids.map(id => [id, bookmark(id)]).filter(x => x[1]), open = $("bookmarks").querySelector("details")?.open;
  $("bookmarks").innerHTML = list.length ? `<details ${open ? "open" : ""}><summary>Bookmarks <span>${list.length}</span></summary><ul>${list.map(([id, b]) => `<li><a href="${b[0]}">${esc(b[1])}<small>${b[2]}</small></a>${bmButton(id, esc(`${b[1]} ${b[2]}`))}</li>`).join("")}</ul></details>` : "";
  // the surahs on a page come from the page list, which may not be loaded yet
  if (!pages && ids.some(id => id[0] === "p")) loadPages().then(() => { if (mode === "home") drawBookmarks(); }, () => {});
}
const juzList = () => index.juz.map(([s, a, , name], i) => {       // each juz with its first and last surah and ayah
  const next = index.juz[i + 1], [es, ea] = !next ? [114, 6] : next[1] > 1 ? [next[0], next[1] - 1] : [next[0] - 1, index.surahs[next[0] - 2][4]];
  return { n: i + 1, s, a, es, ea, name };
});
const openJuz = new Set();       // juz whose surahs are showing
function showList(keep) {        // keep: redraw in place after a sync
  const find = keep ? $("find").value : "", y = keep ? scrollY : 0, open = keep && $("bookmarks").querySelector("details")?.open;
  surah = page = 0; setMode("home");
  setTitle("Quran"); document.title = "Quran";
  const last = store.get("last", null), ls = last && index.surahs[last[0] - 1];
  main.innerHTML = `<input class="find" id="find" type="search" autocomplete="off">
    ${ls ? `<a class="resume" href="#/${last[2] ? "page/" + +last[2] : last[0] + "/" + +last[1]}"><span>Continue reading</span><b>${esc(ls[1])} ${last[2] ? "· page " + +last[2] : last[0] + ":" + +last[1]}</b></a>` : ""}
    <div id="bookmarks">${open ? "<details open></details>" : ""}</div>
    <div class="tabs"><div class="seg" id="tabs" role="group" aria-label="List by"><button data-tab="surah">Surah</button><button data-tab="juz">Juz</button></div><button class="sort" id="sort"></button></div>
    <ul class="list" id="list"></ul>`;
  const juz = () => store.get("homeTab", "surah") === "juz", desc = () => store.get(juz() ? "juzDesc" : "surahDesc", false) === true;
  const order = list => desc() ? [...list].reverse() : list;
  const juzRows = q => order(juzList()).filter(j => !q || (/^\d+$/.test(q) ? String(j.n) === q : "juz" + j.n === q || index.surahs.slice(j.s - 1, j.es).some(s => [s[1], s[2], s[3]].some(t => fold(t).includes(q)))))
    .map(j => `<li${openJuz.has(j.n) ? ' class="open"' : ""}><a href="#/${j.s}/${j.a}"><span class="no">${j.n}</span><span class="nm">Juz ${j.n}<small><span class="nb">${esc(index.surahs[j.s - 1][1])} ${j.a} –</span> <span class="nb">${j.es === j.s ? "" : esc(index.surahs[j.es - 1][1]) + " "}${j.ea}</span></small></span><span class="an" lang="ar">${esc(j.name)}</span></a><button class="more" data-more="${j.n}" aria-expanded="${openJuz.has(j.n)}" aria-label="Surahs in juz ${j.n}" title="Surahs in this juz"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button>${tickButton("jz", j.n, "Juz " + j.n)}${openJuz.has(j.n) ? inJuz(j) : ""}</li>`).join("");
  const inJuz = j => `<ul>${index.surahs.slice(j.s - 1, j.es).map(s => {
    const a = s[0] === j.s ? j.a : 1, b = s[0] === j.es ? j.ea : s[4];
    return `<li><a href="#/${s[0]}/${a}"><span class="no">${s[0]}</span><span class="nm">${esc(s[1])}<small>${a === 1 && b === s[4] ? `${b} ayahs` : `Ayah ${a} – ${b}`}</small></span><span class="an" lang="ar">${esc(s[2])}</span></a>${tickButton("done", s[0], s[1])}</li>`;
  }).join("")}</ul>`;
  const draw = () => {
    const what = juz() ? "juz" : "surah", dir = desc() ? "Descending" : "Ascending";
    for (const b of $("tabs").children) b.setAttribute("aria-pressed", b.dataset.tab === what);
    $("sort").innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ARROW[desc()]}</svg>${dir}`;
    $("sort").setAttribute("aria-label", `${dir} order. Change order`);
    $("find").placeholder = juz() ? "Find a juz or surah, or go to 2:255" : "Find a surah, or go to 2:255"; $("find").setAttribute("aria-label", `Find a ${what}`);
    const raw = $("find").value.trim(), q = fold(raw), ref = raw.match(/^(\d{1,3})\s*[:\s]\s*(\d{1,3})$/);
    const refS = ref && index.surahs[ref[1] - 1], to = refS && +ref[2] >= 1 && +ref[2] <= refS[4] ? +ref[2] : 0;
    if (juz() && !ref) { $("list").innerHTML = juzRows(q) || `<li class="empty">No juz matches that.</li>`; return; }
    const hits = ref ? (to ? [refS] : []) : order(index.surahs).filter(s => !q || String(s[0]) === q || (!/^\d+$/.test(q) && [s[1], s[2], s[3]].some(t => fold(t).includes(q))));
    $("list").innerHTML = hits.map(s => `<li><a href="#/${s[0]}${to ? "/" + to : ""}"><span class="no">${s[0]}</span><span class="nm">${esc(s[1])}<small>${to ? "Go to ayah " + to : `${esc(s[3])} · ${s[4]} ayahs`}</small></span><span class="an" lang="ar">${esc(s[2])}</span></a>${tickButton("done", s[0], s[1])}</li>`).join("") || `<li class="empty">${ref ? "No such ayah." : "No surah matches that."}</li>`;
  };
  $("find").value = find;
  $("find").addEventListener("input", draw);
  $("tabs").addEventListener("click", e => { const t = e.target.closest("[data-tab]")?.dataset.tab; if (t && t !== (juz() ? "juz" : "surah")) { store.set("homeTab", t); draw(); } });
  $("list").addEventListener("click", e => {
    const n = +e.target.closest("[data-more]")?.dataset.more; if (!n) return;
    if (!openJuz.delete(n)) openJuz.add(n);
    draw(); $("list").querySelector(`[data-more="${n}"]`).focus({ preventScroll: true });
  });
  $("sort").addEventListener("click", () => { store.set(juz() ? "juzDesc" : "surahDesc", !desc()); draw(); });
  $("find").addEventListener("keydown", e => { if (e.key === "Enter") $("list").querySelector("a")?.click(); });
  draw(); drawBookmarks(); scrollTo(0, y);
}
// bookmark and "read" buttons, wherever they are
const showMarks = () => {
  for (const b of document.querySelectorAll("[data-bm]")) b.setAttribute("aria-pressed", marks.has("bm", b.dataset.bm));
  for (const kind of ["done", "jz"]) for (const b of document.querySelectorAll(`[data-${kind}]`)) b.setAttribute("aria-pressed", marks.has(kind, b.dataset[kind]));
};
// Ticking the last surah of a juz ticks the juz too, and unticking a surah of a complete juz unticks it.
// A juz ticked by hand before all its surahs are read is left alone.
function toggleSurah(n) {
  const full = j => index.surahs.slice(j.s - 1, j.es).every(s => marks.has("done", s[0]));
  const mine = juzList().filter(j => j.s <= n && n <= j.es), before = mine.map(full);
  marks.toggle("done", n);
  mine.forEach((j, i) => { const now = full(j); if (now !== before[i] && marks.has("jz", j.n) !== now) marks.set("jz", j.n, now); });
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-bm],[data-done],[data-jz]"); if (!b) return;
  if (b.dataset.bm) marks.toggle("bm", b.dataset.bm); else if (b.dataset.jz) marks.toggle("jz", b.dataset.jz); else toggleSurah(+b.dataset.done);
  showMarks(); if (mode === "home" && b.dataset.bm) drawBookmarks();
});

// The font draws many joined pairs (ya + noon, lam + alif...) as one glyph, and one glyph gets one colour.
// So where the colour changes inside a joined pair, a zero-width joiner splits the glyph and keeps the letters
// connected. Lam-alif and lillah keep their traditional shape: a madd on the alif colours the whole lam-alif.
const JOINS = /[^\s\p{M}\p{Co}اآأإٱدذرزوؤءةۃ]\p{M}*$/u, LAM = /ل\p{M}*$/u, LETTER = /^\p{Lo}/u;
// In Safari a joiner in a span of its own does the opposite: the letters on both sides come apart. There the joiner goes
// inside the pieces, on both sides of the split. A quick measurement tells which kind of browser this is.
let apart;
function joinerSplits() {
  if (apart === undefined) {
    const el = document.createElement("div"); el.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap;font:40px sans-serif";
    el.innerHTML = "<span>بب</span><br><span>ب<span>\u200d</span>ب</span>"; document.body.append(el);
    const [a, b] = [...el.children].filter(x => x.tagName === "SPAN").map(x => x.getBoundingClientRect().width); el.remove();
    apart = Math.abs(a - b) > 3;
  }
  return apart;
}
function joinRuns(rs) {
  rs.forEach((r, k) => {                     // lam-alif and lillah stay in one piece, or they would lose their shape
    const next = rs[k + 1], lam = next && r[1].match(LAM), alif = lam && next[1].match(/^[اآ]\p{M}*/u), allah = lam && /^ل\p{M}*ه/u.test(next[1]);
    if (!alif && !allah) return;
    if (allah || !r[0] && next[0].startsWith("madda")) { next[1] = lam[0] + next[1]; r[1] = r[1].slice(0, lam.index); }
    else { r[1] += alif[0]; next[1] = next[1].slice(alif[0].length); }
  });
  rs = rs.filter(r => r[1]);
  const ends = rs.map((r, k) => { const next = rs[k + 1]; return !!next && LETTER.test(next[1]) && next[1][0] !== "ء" && JOINS.test(r[1]); });
  return rs.map((r, k) => { const t = (ends[k - 1] ? "\u200d" : "") + esc(r[1]) + (ends[k] ? "\u200d" : ""); return r[0] ? `<span class="tj ${r[0]}">${t}</span>` : t; }).join("");
}
function runsHTML(runs) {
  const rs = runs.map(r => typeof r === "string" ? ["", r] : [index.rules[r[0]], r[1]]);
  if (rs.length > 1 && joinerSplits()) return joinRuns(rs);
  let out = "";
  rs.forEach((r, k) => {
    const next = rs[k + 1]; let zj = "";
    if (next && LETTER.test(next[1]) && next[1][0] !== "ء" && JOINS.test(r[1])) {
      const lam = r[1].match(LAM);
      if (!lam || !/^[لا]/.test(next[1])) zj = '<span class="zj">\u200d</span>';
      else if (!r[0] && next[1][0] === "ا" && next[0].startsWith("madda")) { next[1] = lam[0] + next[1]; r[1] = r[1].slice(0, lam.index); }
    }
    if (r[1]) out += (r[0] ? `<span class="tj ${r[0]}">${esc(r[1])}</span>` : esc(r[1])) + zj;
  });
  return out;
}
const wordHTML = (s, n, k, w) => `<span class="w${/[\u0615\u0617\u06d6-\u06dc\u06eb]$/.test(w[0].map(r => typeof r === "string" ? r : r[1]).join("")) ? " pw" : ""}" tabindex="0" role="button" data-k="${s}:${n}" data-w="${k}" aria-label="${esc(w[2])}: ${esc(w[1])}"><span class="wa">${runsHTML(w[0])}</span><span class="gl"><i>${esc(w[2])}</i><b>${esc(w[1])}</b></span></span>`;
const markHTML = m => `<span class="pm">${esc(m)}</span>`;
const endHTML = (s, a) => `<button class="end" data-play="${s}:${a.n}" aria-label="Play ayah ${a.n}">${esc(a.e)}</button>`;

function ayahHTML(s, a) {
  let wi = 0;
  const parts = [];              // a word and the pause marks after it stay together on one line
  for (const i of a.x) if (typeof i !== "string") parts.push(wordHTML(s, a.n, wi++, i)); else if (parts.length) parts[parts.length - 1] += " " + markHTML(i); else parts.push(markHTML(i));
  const last = parts.length - 1;
  return `<article class="ayah" id="a${a.n}">
    <div class="meta"><span class="key">${s}:${a.n}</span>${bmButton(`${s}:${a.n}`, `ayah ${a.n}`)}</div>
    <div class="ar" lang="ar">${parts.slice(0, last).map(x => x.includes('class="pm"') ? `<span class="tail">${x}</span>` : x).join(" ")} <span class="tail">${parts[last]} ${endHTML(s, a)}</span></div>
    <p class="tl">${esc(a.tl)}</p>
    <p class="tr">${esc(a.tr)}</p>
  </article>`;
}

// Ayahs get their real height only once drawn (and once the font is in), which moves everything below them.
// So keep putting the target back at the top until it stays there, unless the reader scrolls away.
let jumpId = 0;
for (const ev of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(ev, () => jumpId++, { passive: true });
async function goTo(n) {
  const el = $("a" + n), my = ++jumpId; if (!el) return;
  const put = () => el.scrollIntoView({ block: "start" });
  put(); await document.fonts.ready;
  for (let steady = 0, i = 0; steady < 6 && i < 60 && my === jumpId && el.isConnected; i++) {
    const y = el.getBoundingClientRect().top; put();
    steady = Math.abs(el.getBoundingClientRect().top - y) < 1 ? steady + 1 : 0;
    await new Promise(r => setTimeout(r, 30));
  }
}

let routeId = 0;
async function showSurah(n, ayah) {
  const my = ++routeId, s = index.surahs[n - 1];
  if (mode === "list" && surah === n) { goTo(ayah || 1); return; }
  stopAyah();
  let ayahs;
  try { ayahs = await load(n); }
  catch { if (my === routeId) { setMode("list"); loadFailed(s[1], `Surah ${n}`); } return; }
  if (my !== routeId) return;
  setMode("list"); surah = n; page = 0;
  setTitle(s[1], `${s[3]} · ${s[4]} ayahs`); document.title = `${s[1]} · Quran`;
  $("jump").innerHTML = ayahs.map(a => `<option value="${a.n}">Ayah ${a.n}</option>`).join("");
  const link = (k, label) => { const t = index.surahs[k - 1]; return t ? `<a href="#/${k}"><small>${label}</small>${esc(t[1])}</a>` : ""; };
  main.innerHTML = (n === 1 || n === 9 ? "" : `<div class="opening"><div class="ar" lang="ar">${BISMILLAH}</div></div>`) +
    ayahs.map(a => ayahHTML(n, a)).join("") + `<p class="finish">${doneButton(n)}</p><nav class="pager" aria-label="Other surahs">${link(n - 1, "Previous")}${link(n + 1, "Next")}</nav>`;
  if (ayah > 1) { $("jump").value = ayah; goTo(ayah); } else scrollTo(0, 0);
  setLast(n, ayah || 1);
}

// ---------- reading view ----------
function lineHTML(line) {
  if (line === 0) return `<div class="ln mid"><span>${BISMILLAH}</span></div>`;
  if (typeof line === "number") return `<div class="ln sura" data-s="${line}"><span>${esc("سورة " + index.surahs[line - 1][2])}</span></div>`;
  const out = [];
  for (const [s, n, from, to] of line) {
    const a = book[s][n - 1]; let k = -1, lead = "";
    for (const i of a.x) {                       // a word and the pause marks after it stay together
      if (typeof i === "string") { if (k < 0) lead += markHTML(i) + " "; else if (k >= from && k <= to) out[out.length - 1] += " " + markHTML(i); continue; }
      k++;
      if (k >= from && k <= to) out.push(lead + wordHTML(s, n, k, i));
      lead = "";
    }
    if (to === a.w.length) out.push(endHTML(s, a));
  }
  const [s, n, , to] = line.at(-1), ends = n === index.surahs[s - 1][4] && to === book[s][n - 1].w.length;
  if (ends) out.push(tickButton("done", s, index.surahs[s - 1][1]).replace("tick", "tick mini"));
  return `<div class="ln" data-t="${ends ? "end" : "full"}">${out.map(x => `<span>${x}</span>`).join(" ")}</div>`;
}

function fitPage() {
  const pg = main.querySelector(".pg"); if (!pg) return;
  const lines = [...pg.querySelectorAll(".ln")], box = getComputedStyle(main);
  pg.classList.remove("flow", "glossed");
  const W = Math.min(main.clientWidth - parseFloat(box.paddingLeft) * 2, 900), H = main.clientHeight, base = 40;
  for (const l of lines) if (l.dataset.t) l.classList.remove("mid");
  pg.classList.add("measure"); pg.style.setProperty("--pf", base + "px");
  // natural width of each line, measured on its own
  const wide = lines.map(l => { l.style.fontSize = ""; l.style.width = "max-content"; const w = l.getBoundingClientRect().width; l.style.width = ""; return w / base; });
  // one crowded line must not shrink the whole page: it gets smaller text of its own instead
  const max = Math.min(Math.max(...wide), 1.06 * ([...wide].sort((a, b) => b - a)[2] ?? Infinity)), opening = page <= 2;
  // 100% fits the screen. Larger text keeps the printed lines while they fit the width, then wraps.
  // Word by word never fits the printed lines, so it always wraps, in text that is easy to read.
  const glossed = wbwOn("optPageWbw"), fit = Math.min(W / max, H / 15 / 1.9, opening ? W / 11 : Infinity);
  const scale = pageSize.value / 100, size = (glossed ? Math.max(fit, 26) : fit) * scale;
  const flow = glossed || size * max > W + 1, row = flow ? size * 2.15 : Math.max(Math.min(H / 15, size * 2.4), size * 1.9);
  document.documentElement.style.setProperty("--pf", size + "px");
  pg.style.setProperty("--pf", size + "px"); pg.style.setProperty("--lh", row + "px"); pg.style.setProperty("--pw", (flow ? W : max * size) + "px");
  // short lines (the end of a surah, the two opening pages) are centred, the rest fill the width as in print
  // (wrapped text has no short lines; a title or bismillah too wide for the screen gets smaller)
  const most = flow ? W / size : max;
  lines.forEach((l, i) => { l.style.fontSize = !(flow && l.dataset.t) && wide[i] > most ? most / wide[i] + "em" : ""; if (!flow && l.dataset.t && (opening || (l.dataset.t === "end" && wide[i] < max * .8))) l.classList.add("mid"); });
  pg.classList.toggle("flow", flow); pg.classList.toggle("glossed", glossed); pg.classList.toggle("centred", opening); pg.classList.remove("measure");
  if (flow) pg.style.setProperty("--pw", Math.min(W, main.clientWidth - parseFloat(box.paddingLeft) * 2) + "px");      // a scrollbar may have appeared
}

let target = 0;                  // the page being turned to, so quick clicks add up even while one is loading
let targetS = 0;                 // the same for surahs
// p: a page number, or "2:255" to open where that ayah starts. d: 1 or -1 turns the page forwards or back.
async function showPage(p, d = 0) {
  const my = ++routeId, at = typeof p === "string" ? p.split(":").map(Number) : null; if (!at) target = p;
  try {
    await loadPages();
    if (my !== routeId) return;
    if (at) target = p = startPage[p] || 1;
    const need = new Set(pages[p - 1].slice(1).flatMap(l => l.length ? l.map(x => x[0]) : []));
    await Promise.all([...need].map(load));
  } catch { if (my === routeId) { stopAyah(); setMode("page"); loadFailed("Reading view", ""); } return; }
  await document.fonts.ready;
  if (my !== routeId) return;
  const wasReading = document.body.classList.contains("reading");
  if (mode !== "page") { stopAyah(); setMode("page"); $("jump").innerHTML = pages.map((_, i) => `<option value="${i + 1}">Page ${i + 1}</option>`).join(""); }
  const old = page && page !== p ? main.querySelector(".pg") : null, oldTop = main.scrollTop;
  surah = 0; page = p;
  const [juz, ...lines] = pages[p - 1], segs = lines.filter(l => l.length).flat();
  const first = at || segs.find(x => x[2] === 0) || segs[0], n = targetS = at ? at[0] : segs[0][0], s = index.surahs[n - 1];
  setTitle(s[1], `Juz ${juz}`); document.title = `${s[1]} · page ${p}`;
  $("jump").value = p; $("pageNo").textContent = p; $("bmPage").dataset.bm = "p" + p; $("bmPage").setAttribute("aria-pressed", marks.has("bm", "p" + p)); $("prevP").disabled = p === 1; $("nextP").disabled = p === pages.length; $("prevS").disabled = n === 1; $("nextS").disabled = n === 114;
  main.innerHTML = `<div class="pg" lang="ar">${lines.map(lineHTML).join(" ")}</div>`;
  document.body.classList.toggle("reading", !at && (wasReading || d !== 0));
  fitPage(); scrollTo(0, 0); main.scrollTop = 0; setLast(first[0], first[1], p); showPlaying();
  if (at) { setHere(`#/page/${at[0]}:${at[1]}`); showStart(...at); }
  flip(old && d, old, oldTop);
  // have the next page's surah ready
  const nextLine = pages[p]?.slice(1).filter(l => l.length).at(-1); if (nextLine) load(nextLine[0][0]).catch(() => {});
}
// scroll to where a surah (its title) or an ayah starts, for when the page is larger than the screen
function showStart(s, n) {
  const title = n === 1 && main.querySelector(`.sura[data-s="${s}"]`), el = title || main.querySelector(`.w[data-k="${s}:${n}"]`); if (!el) return;
  if (main.scrollHeight > main.clientHeight + 4) main.scrollTop += el.getBoundingClientRect().top - main.getBoundingClientRect().top - 6;
  if (title) title.classList.add("found");
}
// Turning a page, like a book bound on the right: the bottom left corner lifts and the paper curls over to the right,
// showing its back. The new page is already in place underneath, so the reader can carry on at once; quick turns are shorter.
let flipped = 0, flipId = 0;
const endFlip = () => { flipId++; document.querySelectorAll(".leaf").forEach(x => x.remove()); };
function flip(d, old, oldTop) {
  endFlip(); if (!d || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = performance.now(), ms = now - flipped < 1000 ? 380 : 950, my = flipId; flipped = now;
  const W = innerWidth, H = innerHeight, D = Math.ceil(Math.hypot(W, H)), curl = Math.min(W * .5, 260);
  const box = (cls, parent, w, h) => { const el = document.createElement("div"); el.className = cls; el.style.width = w + "px"; el.style.height = h + "px"; parent.append(el); return el; };
  const sheet = (cls, parent, pg, top) => { const el = box(cls, parent, W, H), m = document.createElement("div"); m.className = "leafmain"; m.append(pg); el.append(m); m.scrollTop = top; return el; };
  const leaf = document.createElement("div"); leaf.className = "leaf"; leaf.inert = true; document.body.append(leaf);
  const top = d > 0 ? oldTop : main.scrollTop, pg = d > 0 ? old : main.querySelector(".pg").cloneNode(true);
  if (d < 0) sheet("paper", leaf, old, oldTop);               // going back: the old page stays until the new one covers it
  // Everything is placed along the fold. "side" is the half of the screen to the right of it: it shows the part of the page
  // still lying flat, and over that the lifted part, mirrored in the fold.
  const shadow = box("foldshadow", leaf, 90, 2 * D), side = box("side", leaf, D, 2 * D);
  const flat = sheet("paper", side, pg, top), back = sheet("paper back", side, pg.cloneNode(true), top), round = box("round", back, curl, 2 * D);
  const mirror = new DOMMatrix([-1, 0, 0, 1, 0, 0]), move = (x, y) => new DOMMatrix([1, 0, 0, 1, x, y]);
  const draw = t => {                                         // t: 0 the page lies flat, 1 it has been turned
    const a = (30 - 24 * t) * Math.PI / 180, lean = Math.tan(a) * H / 2, x = -lean + (W + 2 * lean) * t;
    const fold = move(x, H / 2).multiply(new DOMMatrix([Math.cos(a), -Math.sin(a), Math.sin(a), Math.cos(a), 0, 0])), un = move(0, D).multiply(fold.inverse());
    const over = move(0, D).multiply(mirror).multiply(fold.inverse());
    side.style.transform = fold.multiply(move(0, -D)); shadow.style.transform = fold.multiply(move(-90, -D));
    flat.style.transform = un; back.style.transform = over; round.style.transform = over.inverse();
  };
  let start = 0;
  const frame = ts => {
    if (my !== flipId) return;
    start ||= ts; const k = Math.min(1, (ts - start) / ms), e = k < .5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k);
    if (k === 1) return endFlip();
    draw(d > 0 ? e : 1 - e); requestAnimationFrame(frame);
  };
  draw(d > 0 ? 0 : 1); requestAnimationFrame(frame);
}
// from surah to surah; opens each one where it starts
const turnSurah = d => {
  const s = targetS + d; follow = false; tip.classList.remove("show"); if (s < 1 || s > 114) return;
  targetS = s; target = startPage[s + ":1"]; return showPage(s + ":1", d);
};
$("nextS").onclick = () => turnSurah(1);
$("prevS").onclick = () => turnSurah(-1);
// the mushaf opens from the right, so the next page is on the left
const turn = d => { const p = target + d; follow = false; tip.classList.remove("show"); if (p >= 1 && p <= pages.length) return showPage(p, d); };
$("nextP").onclick = () => turn(1);
$("prevP").onclick = () => turn(-1);
addEventListener("resize", () => { if (mode === "page") fitPage(); });
addEventListener("keydown", e => {
  if (mode !== "page" || $("sheet").classList.contains("show") || e.target.matches("select,input") || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "ArrowLeft" || e.key === "PageDown") { e.preventDefault(); turn(1); }
  if (e.key === "ArrowDown" || e.key === "ArrowUp") main.scrollBy({ top: (e.key === "ArrowDown" ? 1 : -1) * 80 });
  if (e.key === "ArrowRight" || e.key === "PageUp") { e.preventDefault(); turn(-1); }
});
let touch = null;
main.addEventListener("touchstart", e => { touch = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
main.addEventListener("touchend", e => {
  if (mode !== "page" || !touch || (window.visualViewport?.scale ?? 1) > 1.05) return;
  const dx = e.changedTouches[0].clientX - touch[0], dy = e.changedTouches[0].clientY - touch[1]; touch = null;
  if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) { if (e.cancelable) e.preventDefault(); turn(dx > 0 ? 1 : -1); }
});

function route() {
  tip.classList.remove("show"); jumpId++;
  const at = here(), pm = at.match(/^#\/page\/(?:(\d{1,3}):)?(\d{1,3})$/);
  if (pm) {
    if (!pm[1]) return showPage(Math.min(610, Math.max(1, +pm[2])));
    if (index.surahs[pm[1] - 1]) return showPage(`${+pm[1]}:${Math.min(+pm[2] || 1, index.surahs[pm[1] - 1][4])}`);
  }
  const m = at.match(/^#\/(\d{1,3})(?:[/:](\d{1,3}))?$/), n = m && +m[1];
  if (n >= 1 && n <= 114) return showSurah(n, Math.min(+m[2] || 0, index.surahs[n - 1][4]));
  routeId++; stopAyah(); showList();
}

// remember the ayah at the top of the screen
let scrollTimer;
addEventListener("scroll", () => {
  tip.classList.remove("show");
  if (mode !== "list" || scrollTimer) return;
  scrollTimer = setTimeout(() => {
    scrollTimer = 0; if (mode !== "list" || !surah) return;
    const el = document.elementsFromPoint(innerWidth / 2, 110).map(x => x.closest(".ayah")).find(Boolean);
    if (el) { const a = +el.id.slice(1); $("jump").value = a; setLast(surah, a); }
  }, 250);
}, { passive: true });
$("jump").addEventListener("change", e => { const v = +e.target.value; if (mode === "page") { follow = false; showPage(v); } else goTo(v); });

// ---------- settings ----------
const rereads = [];              // put stored values back into the controls, after a sync
$("legend").innerHTML = LEGEND.map(([k, n]) => `<span style="--c:var(--${k})">${n}</span>`).join("");
const flag = (id, def, apply) => {
  const el = $(id), read = () => { el.checked = store.get(id, def); apply?.(el.checked); }; read(); rereads.push(read);
  el.addEventListener("change", () => { store.set(id, el.checked); apply?.(el.checked); });
  return el;
};
const bodyClass = (c, when) => on => document.body.classList.toggle(c, on === when);
flag("optTj", true, bodyClass("no-tj", false));
flag("optTr", true, bodyClass("no-tr", false));
flag("optTl", false, bodyClass("no-tl", false));
// word by word: on or off for each view, with the meaning, the transliteration or both
const wbwOn = id => store.get(id, false) && (store.get("optWbwTr", true) || store.get("optWbwTl", true));
const applyWbw = () => {
  document.body.classList.toggle("wbw", wbwOn("optWbw"));
  document.body.classList.toggle("no-gtr", !store.get("optWbwTr", true)); document.body.classList.toggle("no-gtl", !store.get("optWbwTl", true));
  showParts(); if (mode === "page") { applyPageSize(); showPlaying(); }
};
const showParts = () => { $("wbwParts").hidden = !store.get(mode === "page" ? "optPageWbw" : "optWbw", false); };
for (const [id, def] of [["optWbw", false], ["optPageWbw", false], ["optWbwTr", true], ["optWbwTl", true]]) flag(id, def, applyWbw);
for (const id of ["optTapSound", "optHoverTr", "optHoverTl"]) flag(id, true);
const auto = flag("optAuto", true);
const size = $("optSize"), applySize = () => document.documentElement.style.setProperty("--ar", size.value + "px");
const readSize = () => { size.value = store.get("optSize", innerWidth < 600 ? 28 : 34); applySize(); }; readSize(); rereads.push(readSize);
size.addEventListener("input", () => { applySize(); store.set("optSize", +size.value); });
const THEME_ICONS = { light: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.400 1.400M17 17l1.400 1.400M5.600 18.400l1.400-1.400M17 7l1.400-1.400"/>',
  sepia: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>', dark: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z"/>' };
const pageSize = $("optPageSize");
const applyPageSize = () => { $("pageSizeText").textContent = pageSize.value === "100" && !wbwOn("optPageWbw") ? "· fits the screen" : `· ${pageSize.value}%`; if (mode === "page") fitPage(); };
const readPageSize = () => { pageSize.value = store.get("optPageSize", 100); applyPageSize(); }; readPageSize(); rereads.push(readPageSize);
pageSize.addEventListener("input", () => { applyPageSize(); store.set("optPageSize", +pageSize.value); });
const setTheme = t => {
  $("themeBtn").innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${THEME_ICONS[t]}</svg>`;
  $("themeBtn").title = `Theme: ${t}`; $("themeBtn").setAttribute("aria-label", `Theme: ${t}. Change theme`);
  if (t === "light") document.documentElement.removeAttribute("data-theme"); else document.documentElement.dataset.theme = t;
  for (const b of $("optTheme").children) b.setAttribute("aria-pressed", b.dataset.t === t);
  document.querySelector("meta[name=theme-color]").content = { light: "#ffffff", sepia: "#f7f0e3", dark: "#121314" }[t];
};
const pickTheme = t => { setTheme(t); store.set("theme", t); };
$("optTheme").addEventListener("click", e => { const b = e.target.closest("button"); if (b) pickTheme(b.dataset.t); });
$("themeBtn").onclick = () => pickTheme({ light: "sepia", sepia: "dark", dark: "light" }[store.get("theme", "light")] || "light");
const readTheme = () => { const t = store.get("theme", "light"); setTheme(THEME_ICONS[t] ? t : "light"); }; readTheme(); rereads.push(readTheme);
// show what a sync brought in
const refresh = () => { rereads.forEach(f => f()); if (!index) return; if (mode === "home" && $("list")) showList(true); else showMarks(); };
const openSheet = open => {
  if (open === $("sheet").classList.contains("show")) return;
  showParts();
  for (const id of ["sheet", "scrim"]) $(id).classList.toggle("show", open);
  $("sheet").inert = !open; (open ? $("closeSettings") : $("openSettings")).focus();
};
$("openSettings").onclick = () => openSheet(true);
$("closeSettings").onclick = $("scrim").onclick = () => openSheet(false);
addEventListener("keydown", e => { if (e.key === "Escape") openSheet(false); });

// ---------- offline ----------
const allUrls = () => [pagesUrl(), ...index.surahs.map(s => surahUrl(s[0]))];
$("offBtn").onclick = async () => {
  const btn = $("offBtn"), text = $("offText"); btn.disabled = true;
  try {
    await navigator.serviceWorker.ready;
    const cache = await caches.open("data"), todo = allUrls(); let done = 0;
    const work = async () => {
      for (let url; url = todo.pop();) {
        if (!await cache.match(url)) await cache.add(url);
        text.textContent = `Downloading… ${Math.round(++done / allUrls().length * 100)}%`;
      }
    };
    await Promise.all([work(), work(), work(), work()]);
    text.textContent = "The whole Quran is saved on this device for reading without internet. Audio still needs internet."; btn.hidden = true;
  } catch { text.textContent = "Couldn't download everything. Check your connection and try again."; btn.disabled = false; }
};
async function initOffline() {
  if (!("serviceWorker" in navigator) || !("caches" in window)) { $("offText").textContent = "Offline reading isn't available here."; $("offBtn").hidden = true; return; }
  navigator.serviceWorker.register("sw.js").catch(() => {});
  const cache = await caches.open("data"), keys = await cache.keys();
  const old = keys.filter(r => !r.url.endsWith("?v=" + index.v));
  await Promise.all(old.map(r => cache.delete(r)));      // surahs from an earlier build
  if (keys.length - old.length >= allUrls().length) { $("offText").textContent = "The whole Quran is saved on this device for reading without internet. Audio still needs internet."; $("offBtn").hidden = true; }
}

// ---------- word audio + tooltip ----------
const wa = $("wordAudio"), aa = $("ayahAudio"), tip = $("tip");
let tipTimer;
const hideTip = () => tip.classList.remove("show");
const showTip = (html, x, y, ms) => {
  tip.innerHTML = html;
  tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x - tip.offsetWidth / 2)) + "px";
  tip.style.top = Math.max(68, y - tip.offsetHeight - 6) + "px";
  tip.classList.add("show"); clearTimeout(tipTimer); if (ms) tipTimer = setTimeout(hideTip, ms);
};
const audioFailed = () => showTip("Audio couldn't load. Check your internet connection.", innerWidth / 2, 140, 4000);
const unmark = () => main.querySelectorAll(".w.on").forEach(x => x.classList.remove("on"));
// the meaning and transliteration of a word, leaving out what word by word already shows under it. ms: 0 keeps it up
const showWordTip = (el, ms) => {
  const [s, n] = el.dataset.k.split(":"), w = book[s][n - 1].w[+el.dataset.w], under = wbwOn(mode === "page" ? "optPageWbw" : "optWbw");
  const want = (hover, part) => store.get(hover, true) && !(under && store.get(part, true));
  const html = (want("optHoverTl", "optWbwTl") ? `<i>${esc(w[2])}</i>` : "") + (want("optHoverTr", "optWbwTr") ? esc(w[1]) : ""), r = el.getBoundingClientRect();
  if (html) showTip(html, r.left + r.width / 2, r.top, ms); else hideTip();
};
const tapWord = (el, mouse) => { if (store.get("optTapSound", true)) playWord(el); showWordTip(el, mouse ? 0 : 1800); };
// with a mouse, pointing at a word is enough
let hoverTimer;
main.addEventListener("pointerover", e => {
  if (e.pointerType !== "mouse") return;
  const w = e.target.closest(".w"); clearTimeout(hoverTimer);
  if (w) hoverTimer = setTimeout(() => { if (w.isConnected && w.matches(":hover")) showWordTip(w, 0); }, 120);
});
main.addEventListener("pointerout", e => { if (e.pointerType === "mouse" && e.target.closest(".w") && !e.target.closest(".w").contains(e.relatedTarget)) { clearTimeout(hoverTimer); hideTip(); } });
main.addEventListener("scroll", hideTip, { passive: true });
const playWord = el => {
  const [s, n] = el.dataset.k.split(":"), k = +el.dataset.w;
  stopAyah(); unmark();
  wa.src = `${WORD_BASE}${pad(s)}_${pad(n)}_${pad(k + 1)}.mp3`;
  wa.play().catch(e => { if (e.name !== "AbortError") audioFailed(); });
  el.classList.add("on"); wa.onended = () => el.classList.remove("on");
};
main.addEventListener("click", e => {
  if (e.target.closest("[data-bm],[data-done]")) return;
  const end = e.target.closest("[data-play]");
  if (end) { const [s, n] = end.dataset.play.split(":").map(Number); cur && cur.s === s && cur.n === n && !aa.paused ? pauseAyah() : (follow = true, playAyah(s, n)); return; }
  const w = e.target.closest(".w"), does = ["optTapSound", "optHoverTr", "optHoverTl"].some(id => store.get(id, true));
  if (w && !(mode === "page" && (!does || besideWord(w, e)))) return tapWord(w, e.pointerType === "mouse");
  if (mode === "page") toggleControls();
});
const toggleControls = () => document.body.classList.toggle("reading");
// a word's box is much taller than its letters; in the reading view the space between the lines counts as empty
function besideWord(w, e) {
  if (!e.detail) return false;   // not a real tap (screen readers)
  if (e.target.closest(".gl")) return false;
  const r = (w.closest(".glossed") ? w.firstChild : w).getBoundingClientRect(), em = parseFloat(getComputedStyle(w).fontSize);
  return Math.abs(e.clientY - (r.top + r.height / 2)) > em * .6;
}
$("blank").onclick = toggleControls;                          // above and below the page
$("turn").addEventListener("click", e => { if (!e.target.closest("button")) toggleControls(); });
main.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("w")) { e.preventDefault(); tapWord(e.target); } });

// ---------- ayah audio with word highlighting ----------
let cur = null, onWord = -1;     // cur: the ayah being played, {s, n}
let follow = false;              // reading view: turn the page along with the recitation
const setPP = playing => { $("pp").innerHTML = playing ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M7 5v14l12-7z"/>'; $("toggleA").setAttribute("aria-label", playing ? "Pause" : "Play"); };
const wordEls = k => main.querySelectorAll(`.w[data-k="${cur.s}:${cur.n}"][data-w="${k}"]`);
const clearMarks = () => { main.querySelectorAll(".playing,.now").forEach(x => x.classList.remove("playing", "now")); unmark(); };
function showPlaying() {         // mark the ayah and word being recited on whatever is on screen
  if (!cur) return;
  clearMarks();
  const end = main.querySelector(`[data-play="${cur.s}:${cur.n}"]`);
  end?.classList.add("now"); end?.closest(".ayah")?.classList.add("playing");
  wordEls(onWord).forEach(x => x.classList.add("on"));
}
const pageOfWord = (s, n, k) => {
  for (let p = startPage[s + ":" + n]; p <= pages.length; p++)
    if (pages[p - 1].slice(1).some(l => l.length && l.some(x => x[0] === s && x[1] === n && x[2] <= k && k <= x[3]))) return p;
};
function playAyah(s, n) {
  wa.pause(); unmark();
  const src = `${AYAH_BASE}${pad(s)}${pad(n)}.mp3`, fresh = !cur || cur.s !== s || cur.n !== n;
  if (fresh) {
    cur = { s, n }; onWord = -1; showPlaying();
    const el = mode === "list" && $("a" + n);
    if (el) { jumpId++; el.scrollIntoView({ block: el.offsetHeight > innerHeight * .7 ? "start" : "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
  }
  if (aa.src !== src) aa.src = src;
  aa.play().catch(e => { if (e.name !== "AbortError") { audioFailed(); stopAyah(); } });
  $("nowPlaying").textContent = mode === "page" ? `${s}:${n}` : `Ayah ${n}`; $("player").classList.add("show"); setPP(true);
}
function pauseAyah() { aa.pause(); setPP(false); }
function stopAyah() { if (!aa.paused) aa.pause(); cur = null; onWord = -1; clearMarks(); $("player").classList.remove("show"); }
// the ayah d after the one playing; the reading view carries on into the next surah
async function step(d) {
  if (!cur) return;
  let { s, n } = cur; const was = cur; n += d;
  if (n < 1 || n > index.surahs[s - 1][4]) {
    s += d;
    if (mode !== "page" || !index.surahs[s - 1]) { if (d > 0) stopAyah(); return; }
    n = d > 0 ? 1 : index.surahs[s - 1][4];
  }
  if (mode === "page" && follow && startPage[s + ":" + n] !== page) await showPage(startPage[s + ":" + n], d);
  if (cur === was) playAyah(s, n);
}
aa.addEventListener("pause", () => { if (cur && !aa.ended) setPP(false); });
aa.addEventListener("playing", () => setPP(true));
aa.addEventListener("timeupdate", () => {
  if (!cur || !book[cur.s]) return;
  const ms = aa.currentTime * 1000, hit = book[cur.s][cur.n - 1].s.find(([, s, e]) => ms >= s && ms < e), k = hit ? hit[0] - 1 : -1;
  if (k === onWord) return;
  unmark(); onWord = k;
  const els = wordEls(k); els.forEach(x => x.classList.add("on"));
  if (mode === "page" && follow && els.length && main.scrollHeight > main.clientHeight + 4) els[0].scrollIntoView({ block: "nearest" });
  if (k >= 0 && !els.length && mode === "page" && follow) { const p = pageOfWord(cur.s, cur.n, k); if (p && p !== page) showPage(p, 1); }
});
aa.addEventListener("ended", () => { if (auto.checked) step(1); else stopAyah(); });
$("toggleA").onclick = () => { if (!cur) return; if (aa.paused) { follow = true; playAyah(cur.s, cur.n); } else pauseAyah(); };
$("prevA").onclick = () => { follow = true; step(-1); };
$("nextA").onclick = () => { follow = true; step(1); };
$("closeA").onclick = stopAyah;

// ---------- start ----------
(async () => {
  try { index = await getJSON("data/index.json"); }
  catch { main.innerHTML = '<p class="empty">The app couldn\'t load its data. Open it over http (see README.md), or check your connection.</p>'; return; }
  adoptLink(); route(); initOffline().catch(() => {});
})();

"use strict";
// Optional accounts. The password never leaves the browser: it makes one key to sign in with and another that
// unlocks the data key. The server stores only encrypted data (server/worker.js). Without an account nothing is sent.
const ITERATIONS = 600000;
const utf8 = s => new TextEncoder().encode(s);
const toB64 = buf => { let s = ""; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const fromB64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const seal = async (key, bytes, label) => {
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(label) }, key, bytes));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12); return toB64(out);
};
const unseal = (key, text, label) => { const b = fromB64(text); return crypto.subtle.decrypt({ name: "AES-GCM", iv: b.slice(0, 12), additionalData: utf8(label) }, key, b.slice(12)); };
// one secret -> a sign-in key for the server and a wrapping key that stays here
async function split(secret) {
  const k = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits", "deriveKey"]), how = info => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: utf8(info) });
  return { auth: toB64(await crypto.subtle.deriveBits(how("sign-in"), k, 256)), wrap: await crypto.subtle.deriveKey(how("wrap"), k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]) };
}
async function fromPassword(u, password) {
  const k = await crypto.subtle.importKey("raw", utf8(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return split(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: utf8("q-read/1/" + u), iterations: ITERATIONS }, k, 256));
}
// the server only knows an account by this scrambled form of its username
const ids = {};
const nameId = u => ids[u] ??= (async () => {
  const k = await crypto.subtle.importKey("raw", utf8(u), "PBKDF2", false, ["deriveBits"]);
  return toB64(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: utf8("q-read/1/username"), iterations: ITERATIONS }, k, 256));
})();
// recovery code: 160 random bits, without letters that look like each other
const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const newCode = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => ABC[b & 31]).join("").match(/.{4}/g).join("-");
const cleanCode = s => s.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, "");
const fromCode = (u, code) => split(utf8("q-read/1/" + u + "/" + cleanCode(code)));
const dataKey = raw => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
const wrapKey = (k, raw, u) => seal(k.wrap, raw, "key|" + u);
const unwrapKey = async (k, wrapped, u) => new Uint8Array(await unseal(k.wrap, wrapped, "key|" + u));
const lock = (key, state, u) => seal(key, utf8(JSON.stringify(state)), "data|" + u);
const unlock = async (key, blob, u) => JSON.parse(new TextDecoder().decode(await unseal(key, blob, "data|" + u)));

// the data key is kept in IndexedDB in a form that scripts can use but not read out
const keyStore = (how, ...args) => new Promise((ok, no) => {
  const open = indexedDB.open("q-read", 1);
  open.onupgradeneeded = () => open.result.createObjectStore("keys");
  open.onerror = () => no(open.error);
  open.onsuccess = () => {
    const db = open.result, tx = db.transaction("keys", how === "get" ? "readonly" : "readwrite"), r = tx.objectStore("keys")[how](...args);
    tx.oncomplete = () => { db.close(); ok(r.result); }; tx.onerror = tx.onabort = () => { db.close(); no(tx.error); };
  };
});

// ---------- talking to the server ----------
class ApiError extends Error { constructor(status, body) { super(body.error || "http " + status); this.status = status; this.body = body; } }
async function api(method, path, body, id) {        // id: whose data this is about, when signed in
  const text = body ? JSON.stringify(body) : undefined;
  const r = await fetch("/api/" + path, { method, credentials: "same-origin", cache: "no-store", keepalive: !!text && text.length < 60000, body: text, headers: { ...(text && { "content-type": "application/json" }), ...(id && { "x-user": id }) } });
  let out; try { out = await r.json(); } catch { throw new ApiError(r.ok || r.status === 404 || r.status === 405 ? 501 : r.status, {}); }     // no account server here
  if (!r.ok) throw new ApiError(r.status, out);
  return out;
}

// ---------- syncing ----------
// acct: {u, id, rev, dirty, out}. u: the username, only kept here. id: its scrambled form. dirty: there are changes to send. out: the session ended, sign in again.
const acct = () => store.get("acct", null);
const editAcct = (u, change) => { const a = acct(); if (a?.u === u) store.put("acct", { ...a, ...change }); };
let syncText = "", lastPull = 0, timer = 0, due = Infinity, queue = Promise.resolve();
const say = t => { syncText = t; if ($("syncText")) $("syncText").textContent = t; };
const syncIn = ms => { const at = Date.now() + ms; if (at >= due) return; due = at; clearTimeout(timer); timer = setTimeout(() => sync(), ms); };
// the place in the text changes with every scroll, so that waits; it is also sent when the app is closed or hidden
onChange = k => { const a = acct(); if (!a) return; editAcct(a.u, { dirty: true }); if (!a.out) syncIn(k === "last" ? 180000 : 6000); };

const same = (a, b) => JSON.stringify(mergeState(a, {})) === JSON.stringify(mergeState(b, {}));
// bring the account's copy into this browser; what is newer here still has to be sent
async function take(row, key, u) {
  const theirs = await unlock(key, row.blob, u);
  if (acct()?.u !== u) throw new Error("account changed");
  const mine = readState(), all = mergeState(mine, theirs), news = !same(all, mine);
  if (news) writeState(all);
  editAcct(u, { rev: row.rev, dirty: !same(all, theirs) });
  if (news) refresh();
}
async function doSync(pull) {
  clearTimeout(timer); due = Infinity;
  const { u, id, out } = acct() || {}; if (!u || out) return true;
  try {
    const key = await keyStore("get", u); if (!key) throw new ApiError(401, {});
    if (pull) { const row = await api("GET", "data?rev=" + acct().rev, null, id); lastPull = Date.now(); if (row.blob) await take(row, key, u); }
    for (let i = 0; i < 5 && acct()?.u === u && acct().dirty; i++) {
      const sent = readState(), { rev } = acct();
      try { const r = await api("PUT", "data", { rev, blob: await lock(key, sent, u) }, id); editAcct(u, { rev: r.rev, dirty: !same(sent, readState()) }); }
      catch (e) { if (e.status !== 409) throw e; await take(e.body, key, u); }
    }
    say("Synced"); return true;
  } catch (e) {
    if (e.status === 401) { editAcct(u, { out: true }); drawAccount(); }
    else { say(navigator.onLine === false ? "Offline. Changes will sync later." : "Couldn't sync. Will try again."); syncIn(300000); }
    return false;
  }
}
const sync = pull => queue = queue.then(() => doSync(pull));
addEventListener("online", () => sync(true));
document.addEventListener("visibilitychange", () => {
  if (!acct()) return;
  if (document.hidden) { if (acct().dirty) sync(); } else if (Date.now() - lastPull > 300000) sync(true);
});

// ---------- the account section in settings ----------
function drawAccount() {
  const a = acct();
  $("account").innerHTML = !a ? `<p>Keep your place, bookmarks, what you've read and settings on all your devices. No email needed.</p><div class="btns"><button class="btn main" data-do="create">Create account</button><button class="btn" data-do="signin">Sign in</button></div>`
    : a.out ? `<p>You've been signed out of <b>${esc(a.u)}</b>. Sign in again to keep syncing.</p><div class="btns"><button class="btn main" data-do="signin">Sign in</button><button class="btn" data-do="leave">Remove from this device</button></div>`
    : `<p>Signed in as <b>${esc(a.u)}</b> · <span id="syncText" role="status">${esc(syncText)}</span></p><div class="btns"><button class="btn" data-do="leave">Sign out</button><button class="btn" data-do="change">Change password</button><button class="btn" data-do="remove">Delete account</button></div>`;
}
$("account").addEventListener("click", e => { const d = e.target.closest("[data-do]")?.dataset.do; if (d) forms[d](); });

// a copy of the site without the account server (python http.server, GitHub Pages) says so instead of offering a form
let checked = false;
async function checkServer() {
  if (checked || acct()) return; checked = true;
  try { await api("GET", "data"); }
  catch (e) { if (e.status === 501) $("account").innerHTML = "<p>Accounts aren't available on this copy of the site. Everything is still saved on this device.</p>"; else if (e.status !== 401) checked = false; }
}
for (const id of ["openAccount", "openSettings"]) $(id).addEventListener("click", checkServer);
$("openAccount").addEventListener("click", () => { openSheet(true); $("sheet").scrollTop = 0; });

const box = $("acctDialog");
const NAME = '<label>Username<input name="u" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="24" required></label>';
const pass = (label, name, auto) => `<label>${label}<input name="${name}" type="password" autocomplete="${auto}" maxlength="200" required></label>`;
const SHOW = '<label><input type="checkbox" class="show"> Show password</label>';
const ERRORS = { wrong: "That username or password isn't right.", taken: "That username is taken. Try another.", "slow-down": "Too many tries. Wait a while, then try again.", "signed-out": "You've been signed out. Sign in again first." };
const explain = e => e.friendly || (e.status === 501 ? "Accounts aren't available on this server." : ERRORS[e.body?.error]) || (e instanceof TypeError ? "Couldn't reach the server. Check your connection." : "Something went wrong. Try again later.");
const oops = text => Object.assign(new Error(text), { friendly: text });
// submit() may return "stay" when it has already put another dialog in place
function dialog(title, body, button, submit, locked) {
  openSheet(false);
  box.innerHTML = `<form method="dialog"><h2 id="acctTitle">${title}</h2>${body}<p class="err" role="alert"></p><div class="btns">${locked ? "" : '<button class="btn" type="button" data-close>Cancel</button>'}<button class="btn main" type="submit">${button}</button></div></form>`;
  const form = box.querySelector("form"), err = box.querySelector(".err"), go = box.querySelector("[type=submit]"); let busy = false;
  form.onsubmit = async e => {
    e.preventDefault(); if (busy) return; busy = true; go.disabled = true; go.textContent = "One moment…"; err.textContent = "";
    try { if (await submit(Object.fromEntries(new FormData(form)), form) !== "stay") box.close(); }
    catch (x) { if (!x.friendly && !(x instanceof ApiError)) console.error(x); if (form.isConnected) err.textContent = explain(x); }
    finally { busy = false; if (form.isConnected) { go.disabled = false; go.textContent = button; } }
  };
  box.oncancel = e => { if (locked || busy) e.preventDefault(); };
  form.querySelector("[data-close]")?.addEventListener("click", () => { if (!busy) box.close(); });
  form.querySelector(".show")?.addEventListener("change", e => form.querySelectorAll("input[autocomplete$=password]").forEach(i => i.type = e.target.checked ? "text" : "password"));
  if (!box.open) box.showModal();
  form.querySelector("input:not([type=checkbox]):not([hidden])")?.focus();
}
box.addEventListener("close", () => { if (!box.open) box.innerHTML = ""; });

const cleanName = s => { const u = s.trim().toLowerCase(); if (!/^[a-z0-9_-]{3,24}$/.test(u)) throw oops("Usernames are 3 to 24 letters, numbers, - or _."); return u; };
const checkPassword = p => { if (p.length < 10) throw oops("Use at least 10 characters."); };
// one account per device at a time, so people sharing it never mix their data
const onlyMine = u => { const old = acct()?.u; if (old && old !== u) throw oops(`This device still holds the data of ${old}. Remove it in Settings first.`); };

// this browser now belongs to u
async function enter(u, raw, row, fresh) {
  const key = await dataKey(raw), before = acct(); await keyStore("put", key, u);
  // joining an account that exists: its settings win over this device's
  if (before?.u !== u && !fresh) { const { last } = store.get("times", {}); store.put("times", last ? { last } : {}); }
  store.put("acct", { u, id: await nameId(u), rev: row.rev, dirty: fresh });
  if (row.blob) await take(row, key, u);
  lastPull = Date.now(); drawAccount(); await sync();
}
const showCode = code => dialog("Save your recovery code", `<p>If you forget your password, this code is the only way back in. Nobody can reset it for you. Keep it somewhere safe, such as a password manager.</p><div class="code" id="code">${code.slice(0, 19)}<br>${code.slice(20)}</div><p><button class="btn" type="button" id="copyCode">Copy code</button></p><label><input type="checkbox" required> I've saved it</label>`, "Done", async () => {}, true);
box.addEventListener("click", async e => {
  if (e.target.id === "forgot") forms.forgot();
  if (e.target.id !== "copyCode") return;
  try { await navigator.clipboard.writeText($("code").innerText.trim().replace(/\s+/, "-")); e.target.textContent = "Copied"; } catch { e.target.textContent = "Select the code to copy it"; }
});

async function leaveDevice() { const u = acct()?.u; if (u) await keyStore("delete", u).catch(() => {}); store.clear(); history.replaceState(null, "", plain()); location.reload(); }
const forms = {
  create: () => dialog("Create account", `<p>Your bookmarks, progress and settings are encrypted on this device before they're saved.</p>${NAME}${pass("Password", "p", "new-password")}${SHOW}`, "Create account", async f => {
    const u = cleanName(f.u); checkPassword(f.p);
    const raw = crypto.getRandomValues(new Uint8Array(32)), code = newCode(), [k, r] = await Promise.all([fromPassword(u, f.p), fromCode(u, code)]);
    const row = await api("POST", "signup", { u: await nameId(u), auth: k.auth, wk: await wrapKey(k, raw, u), rauth: r.auth, rk: await wrapKey(r, raw, u), blob: await lock(await dataKey(raw), readState(), u) });
    showCode(code); await enter(u, raw, row, true); return "stay";
  }),
  signin: () => {
    const old = acct()?.u;
    dialog("Sign in", `${old ? "" : "<p>Bookmarks and checkmarks on this device will be added to your account.</p>"}${NAME}${pass("Password", "p", "current-password")}${SHOW}<p><button class="link" type="button" id="forgot">Forgot your password?</button></p>`, "Sign in", async f => {
      const u = cleanName(f.u); onlyMine(u);
      const k = await fromPassword(u, f.p), row = await api("POST", "login", { u: await nameId(u), auth: k.auth });
      await enter(u, await unwrapKey(k, row.wk, u), row, false);
    });
    if (old) box.querySelector("[name=u]").value = old;
  },
  forgot: () => dialog("Use your recovery code", `${NAME}<label>Recovery code<input name="c" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>${pass("New password", "p", "new-password")}${SHOW}`, "Set new password", async f => {
    const u = cleanName(f.u); onlyMine(u); checkPassword(f.p);
    if (cleanCode(f.c).length !== 32) throw oops("A recovery code has 32 letters and numbers.");
    const code = newCode(), [r, k, n] = await Promise.all([fromCode(u, f.c), fromPassword(u, f.p), fromCode(u, code)]);
    const wrong = e => { throw e.body?.error === "wrong" ? oops("That username or recovery code isn't right.") : e; };
    const row = await api("POST", "recover", { u: await nameId(u), rauth: r.auth }).catch(wrong), raw = await unwrapKey(r, row.rk, u);
    await api("POST", "reset", { u: await nameId(u), rauth: r.auth, newAuth: k.auth, wk: await wrapKey(k, raw, u), newRauth: n.auth, rk: await wrapKey(n, raw, u) }).catch(wrong);
    showCode(code); await enter(u, raw, row, false); return "stay";
  }),
  change: () => { const { u, id } = acct(); dialog("Change password", `<input name="u" autocomplete="username" value="${esc(u)}" hidden>${pass("Current password", "p", "current-password")}${pass("New password", "n", "new-password")}${SHOW}<p>Your other devices will need to sign in again. Your recovery code stays the same.</p>`, "Change password", async f => {
    checkPassword(f.n);
    const [k, n] = await Promise.all([fromPassword(u, f.p), fromPassword(u, f.n)]), { wk } = await api("GET", "key", null, id);
    const raw = await unwrapKey(k, wk, u).catch(() => { throw oops("The current password isn't right."); });
    await api("POST", "password", { auth: k.auth, newAuth: n.auth, wk: await wrapKey(n, raw, u) }, id);
  }); },
  leave: () => { const { out } = acct(); dialog(out ? "Remove from this device?" : "Sign out?", `<p>Your bookmarks, progress and settings will be removed from this device. ${out ? "Anything changed here since you were signed out will be lost. To keep it, sign in again instead." : "They stay in your account."}</p>`, out ? "Remove" : "Sign out", async (f, form) => {
    if (!out && !form.dataset.sure && (!await sync() || acct().dirty)) { form.dataset.sure = 1; throw oops("Your latest changes couldn't be saved to your account. Sign out again to leave without them."); }
    await api("POST", "logout", {}).catch(e => { if (!out && !form.dataset.sure) throw e; });
    await leaveDevice(); return "stay";
  }); },
  remove: () => { const { u, id } = acct(); dialog("Delete account?", `<p>This permanently deletes <b>${esc(u)}</b> and everything saved in it. It can't be undone. This device will be cleared too.</p><input name="u" autocomplete="username" value="${esc(u)}" hidden>${pass("Password", "p", "current-password")}`, "Delete account", async f => {
    await api("POST", "delete", { auth: (await fromPassword(u, f.p)).auth }, id).catch(e => { throw e.body?.error === "wrong" ? oops("That password isn't right.") : e; });
    await leaveDevice(); return "stay";
  }); },
};
if (!window.crypto?.subtle || !window.indexedDB) { checked = true; $("account").innerHTML = "<p>Accounts need a secure (https) address.</p>"; }
else { drawAccount(); if (acct()) sync(true); }

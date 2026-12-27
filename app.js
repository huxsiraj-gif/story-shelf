import * as pdfjs from "./lib/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = new URL("./lib/pdf.worker.min.mjs", location.href).href;

/* Dhivehi Vaahaka keeps everything on this device (IndexedDB): the PDFs, covers,
   bookmarks and reading log. Nothing is sent anywhere. */
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));

/* ================= Local copy (IndexedDB) ================= */
const DB_NAME = "story-shelf", DB_VER = 3;
let dbp;
function db(){
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = e => {
      const d = r.result, t = r.transaction, old = e.oldVersion;
      if (old < 1) { d.createObjectStore("stories", { keyPath: "id" }); d.createObjectStore("files", { keyPath: "id" }); }
      if (old < 3) d.createObjectStore("audio", { keyPath: "id" }).createIndex("story", "storyId"); // recorded readings, one per page
      if (old < 2) {
        const q = d.createObjectStore("queue", { keyPath: "key" });
        d.createObjectStore("marks", { keyPath: "id" }).createIndex("story", "storyId");
        d.createObjectStore("reads", { keyPath: "id" }).createIndex("story", "storyId");
        if (old === 1) {
          // Version 1 kept everything on this device only: carry it over and queue it for upload.
          let seq = 1; const enq = key => q.put({ key, seq: seq++, ver: 1 });
          const st = t.objectStore("stories");
          st.getAll().onsuccess = ev => ev.target.result.forEach(s => { s.uploaded = false; st.put(s); enq("story:" + s.id); });
          t.objectStore("bookmarks").getAll().onsuccess = ev => ev.target.result.forEach(b => { const id = uuid(); t.objectStore("marks").put({ ...b, id }); enq("bm:" + id); });
          t.objectStore("log").getAll().onsuccess = ev => ev.target.result.forEach(l => { const id = uuid(); t.objectStore("reads").put({ ...l, id }); enq("log:" + id); });
        }
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const wrap = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function tx(store, mode, fn){ const d = await db(); const t = d.transaction(store, mode); const out = await fn(t.objectStore(store)); await new Promise((res, rej) => { t.oncomplete = res; t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); return out; }
const all = s => tx(s, "readonly", o => wrap(o.getAll()));
const keys = s => tx(s, "readonly", o => wrap(o.getAllKeys()));
const count = s => tx(s, "readonly", o => wrap(o.count()));
const get = (s, k) => tx(s, "readonly", o => wrap(o.get(k)));
const put = (s, v) => tx(s, "readwrite", o => wrap(o.put(v)));
const del = (s, k) => tx(s, "readwrite", o => wrap(o.delete(k)));
const clear = s => tx(s, "readwrite", o => wrap(o.clear()));
const byStory = (s, storyId) => tx(s, "readonly", o => wrap(o.index("story").getAll(storyId)));
const patch = (s, id, ch) => tx(s, "readwrite", async o => { const v = await wrap(o.get(id)); if (!v) return null; Object.assign(v, ch); o.put(v); return v; });
async function delWhere(s, storyId){ return tx(s, "readwrite", async o => { const ks = await wrap(o.index("story").getAllKeys(storyId)); ks.forEach(k => o.delete(k)); }); }

/* ================= Small helpers ================= */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const pref = (k, d) => { try { const v = localStorage.getItem("ss-" + k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const setPref = (k, v) => { try { v == null ? localStorage.removeItem("ss-" + k) : localStorage.setItem("ss-" + k, JSON.stringify(v)); } catch {} };
const fmtSize = b => !b ? "0 KB" : b > 1073741824 ? (b / 1073741824).toFixed(1).replace(/\.0$/, "") + " GB" : b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";
const fmtDur = ms => { const m = Math.round(ms / 60000); if (m < 1) return "under 1 min"; if (m < 60) return m + " min"; return Math.floor(m / 60) + " h " + (m % 60 ? (m % 60) + " min" : ""); };
const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function fmtDay(t){ const d = new Date(t), n = new Date(); const k = x => x.toDateString(); if (k(d) === k(n)) return "Today"; n.setDate(n.getDate() - 1); if (k(d) === k(n)) return "Yesterday"; return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }); }
function ago(t){ if (!t) return "Not opened yet"; const s = (Date.now() - t) / 1000; if (s < 60) return "Just now"; if (s < 3600) return Math.floor(s / 60) + " min ago"; if (s < 86400) return Math.floor(s / 3600) + " h ago"; const d = Math.floor(s / 86400); return d === 1 ? "Yesterday" : d < 30 ? d + " days ago" : new Date(t).toLocaleDateString(); }
let toastT; function toast(msg){ window.gsAfter?.(); const t = $("#toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2600); }
const urls = new Map();
function coverURL(s){ if (!s.cover) return null; let u = urls.get(s.id); if (!u || u.blob !== s.cover) { if (u) URL.revokeObjectURL(u.url); u = { blob: s.cover, url: URL.createObjectURL(s.cover) }; urls.set(s.id, u); } return u.url; }
function coverHTML(s, cls = ""){ const u = coverURL(s); return u ? `<img class="${cls}" src="${u}" alt="" loading="lazy">` : `<div class="ph ${cls}">${esc(s.title)}</div>`; }
function ask(title, bodyHTML, okText = "OK", infoOnly = false){
  const d = $("#dlg"); $("#dlgTitle").textContent = title; $("#dlgBody").innerHTML = bodyHTML; $("#dlgOk").textContent = okText;
  $("#dlgCancel").classList.toggle("hidden", infoOnly);
  d.showModal(); const f = d.querySelector("input,textarea"); if (f) { f.focus(); f.select?.(); }
  return new Promise(res => d.addEventListener("close", () => res(d.returnValue === "ok" ? (f ? f.value : true) : null), { once: true }));
}

/* ================= Supabase (plain fetch, no library) ================= */
// Dhivehi Vaahaka's own Supabase project. The address and publishable key are public by design:
// every row and file is locked to its owner by row-level security.
const SB_URL = "https://kxwuhibzlhdfaytufksu.supabase.co", SB_KEY = "sb_publishable_ac1NB_PiDL6bAqJlCjlyyg_A-ijh2SL";
class NetErr extends Error {}
class AuthErr extends Error {}
class HttpErr extends Error { constructor(m, status, code){ super(m); this.status = status; this.code = code; } }
let SB = pref("sb", null); // { url, key, email, uid, at, rt, exp, needLogin }
if (SB && SB.url !== SB_URL) SB = null; // a login from the earlier test version belongs to another project
const saveSB = () => setPref("sb", SB);
async function http(url, opt = {}, ms = 30000){
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { return await fetch(url, { ...opt, signal: ac.signal }); }
  catch (e) { throw new NetErr(e.name === "AbortError" ? "The connection timed out" : "No connection"); }
  finally { clearTimeout(t); }
}
const sess = j => ({ at: j.access_token, rt: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000 - 60000 });
const authErr = (j, r, what) => new Error(j.error_description || j.msg || j.message || j.error || `${what} failed (${r.status})`);
async function signIn(email, pw){
  const r = await http(SB_URL + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw authErr(j, r, "Login");
  return { url: SB_URL, key: SB_KEY, email, uid: j.user.id, ...sess(j) };
}
// New account. If the project asks new users to confirm their email first, there is no session yet.
async function signUp(email, pw, name){
  // The confirmation email links back to this app (where the project allows it).
  const back = `?redirect_to=${encodeURIComponent(appLink())}`;
  const r = await http(SB_URL + "/auth/v1/signup" + back, { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email, password: pw, data: { name } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw authErr(j, r, "Creating the account");
  return j.access_token ? { url: SB_URL, key: SB_KEY, email, uid: j.user.id, ...sess(j) } : null;
}
async function token(force){
  if (!SB || SB.needLogin) throw new AuthErr("Not logged in");
  if (!force && SB.exp > Date.now()) return SB.at;
  const r = await http(SB.url + "/auth/v1/token?grant_type=refresh_token", { method: "POST", headers: { apikey: SB.key, "Content-Type": "application/json" }, body: JSON.stringify({ refresh_token: SB.rt }) });
  if (r.status >= 400 && r.status < 500) { SB.needLogin = true; saveSB(); setTimeout(renderGate); throw new AuthErr("Your login has expired. Please log in again."); }
  if (!r.ok) throw new NetErr("The server is busy");
  Object.assign(SB, sess(await r.json())); saveSB(); return SB.at;
}
// One call to Supabase with the login headers; on 401 it refreshes the login once and retries.
// Without a login (a visitor reading the public library) it calls as a guest, with the public key only.
async function sb(path, opt = {}, ms){
  if (!loggedIn()) return http(SB_URL + path, { ...opt, headers: { apikey: SB_KEY, ...(opt.headers || {}) } }, ms);
  for (let n = 0; ; n++) {
    const at = await token(n > 0);
    const r = await http(SB.url + path, { ...opt, headers: { apikey: SB.key, Authorization: "Bearer " + at, ...(opt.headers || {}) } }, ms);
    if (r.status !== 401 || n > 0) return r;
  }
}
const loggedIn = () => !!(SB && !SB.needLogin);
async function ok(r, what){
  if (r.ok) return r;
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403 && /jwt/i.test(j.message || "")) throw new AuthErr("Your login has expired. Please log in again.");
  throw new HttpErr(j.message || j.error || `${what} failed (${r.status})`, +j.statusCode || r.status, j.code);
}
const iso = t => t ? new Date(t).toISOString() : null;
const msOf = s => s ? Date.parse(s) : 0;
const rest = {
  async list(table, q = ""){ return (await ok(await sb(`/rest/v1/${table}?select=*${q}`), "Loading")).json(); },
  // Rows are keyed per account (user_id, id), so the same story can live in two accounts independently.
  async upsert(table, row){ await ok(await sb(`/rest/v1/${table}?on_conflict=user_id,id`, { method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(row) }), "Saving"); },
  async remove(table, filter){ await ok(await sb(`/rest/v1/${table}?${filter}`, { method: "DELETE" }), "Deleting"); },
};
const filePath = (id, ext) => `${SB.uid}/${id}.${ext}`;
async function upload(path, blob, type){ await ok(await sb(`/storage/v1/object/stories/${path}`, { method: "POST", headers: { "Content-Type": type, "x-upsert": "true" }, body: blob }, 600000), "Upload"); }
async function download(path){ return (await ok(await sb(`/storage/v1/object/authenticated/stories/${path}`, {}, 600000), "Download")).blob(); }
async function removeFiles(paths){ await ok(await sb(`/storage/v1/object/stories`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: paths }) }), "Deleting files"); }

/* ================= Sync queue ================= */
// Queue keys: "story:<id>", "bm:<id>", "log:<id>" mean "make the server match this item as it is on this device now"
// (deleted here → deleted there). "clear:<table>:<time>" removes everything older than <time>.
const TABLE = { story: "stories", bm: "story_bookmarks", log: "story_log" };
const STORE = { story: "stories", bm: "marks", log: "reads" };
// "Bookmarks & reading position": on "device" (the default) the account shares only the stories, so
// several people can share one account and still each keep their own bookmarks, page and reading log.
const personalOnDevice = () => isReader() || pref("personal", "device") === "device"; // the page each story is open at
// Bookmarks and the reading log belong to each person: a logged-in reader keeps theirs in their own account
// (the server only ever shows anyone their own rows); a visitor who isn't logged in keeps them on this phone.
const marksOnDevice = () => isReader() ? !loggedIn() : pref("personal", "device") === "device";
// Readers (accounts the owner added in Settings) read the owner's library but can't change it; the server
// enforces this, and the app hides the options. SB.reader = { ownerId, ownerEmail } while that is so.
// Everyone except the owner reads the owner's public library (no login needed), unless an account was added as a
// reader of another library.
const OWNER_UID = "1710f1ec-9b66-461b-9ad5-efc45b4aab1c", OWNER_NAME = "Hussain Siraj";
const isOwnerAdmin = () => !!(SB && SB.uid === OWNER_UID);
const readerOf = () => isOwnerAdmin() ? null : loggedIn() && SB.reader ? SB.reader : { ownerId: OWNER_UID, ownerEmail: OWNER_NAME };
const isReader = () => !!readerOf();
async function refreshRole(){
  const rows = await rest.list("library_readers");
  const mine = rows.find(r => r.reader_id === SB.uid);
  const was = JSON.stringify(SB.reader || null);
  SB.reader = mine ? { ownerId: mine.owner_id, ownerEmail: mine.owner_email } : null;
  SB.readers = rows.filter(r => r.owner_id === SB.uid).map(r => ({ id: r.reader_id, email: r.reader_email }));
  saveSB();
  if (was !== JSON.stringify(SB.reader)) applyRole();
}
// Owner admin (adding PDF stories, storage and backups) is only for the library owner's own account.
function applyRole(){
  const r = isReader();
  $("#adminBox").classList.toggle("hidden", !isOwnerAdmin());
  $("#addSection").classList.toggle("hidden", r);
  $("#restoreLabel").classList.toggle("hidden", r);
  $("#dirBtn").parentElement.classList.toggle("hidden", r);
  $("#libEmptyAdd").classList.toggle("hidden", r);
  $("#grp-stories").classList.toggle("hidden", r);
  $("#libEmpty p").textContent = r ? `No stories yet. ${readerOf().ownerEmail} hasn't added any.` : isOwnerAdmin() ? "Find Dhivehi stories and books in Discover, or add your own PDFs in Owner admin (Settings)." : "Find Dhivehi stories and books in Discover.";
}
// Files live in the owner's folder; a reader downloads from there.
// IDs come from this app (uuid-like). Anything else from the server or a backup file is ignored,
// so it can never reach a file path or the page's HTML.
const isDv = t => /[\u0780-\u07BF]/.test(t || ""); // a title written in Thaana
const okId = id => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id);
const num = (v, d = 0) => Number.isFinite(+v) ? +v : d;
const storyPath = (s, ext) => `${s.ownerId || SB.uid}/${s.id}.${ext}`;
const toRow = {
  // Columns left out of an upsert keep their stored value, so a phone keeping its reading position to itself
  // never overwrites another phone's.
  story: s => ({ id: s.id, title: s.title, pages: s.pages, size: s.size, added_at: iso(s.addedAt), dir: s.dir || null, category: s.category || null, updated_at: new Date().toISOString(),
    ...(personalOnDevice() ? {} : { last_page: s.lastPage, last_opened: iso(s.lastOpened) }) }),
  bm: m => ({ id: m.id, story_id: m.storyId, page: m.page, note: m.note || "", created_at: iso(m.createdAt) }),
  log: l => ({ id: l.id, story_id: l.storyId, title: l.title, started_at: iso(l.start), ended_at: iso(l.end), from_page: l.fromPage, to_page: l.toPage, pages_viewed: l.pagesViewed || 1 }),
};
const fromRow = {
  story: r => ({ id: r.id, title: String(r.title ?? ""), pages: num(r.pages, 1), size: num(r.size), addedAt: msOf(r.added_at), ...(r.dir === "rtl" || r.dir === "ltr" ? { dir: r.dir } : {}), category: typeof r.category === "string" ? r.category.slice(0, 40) : "", titleEn: typeof r.title_en === "string" ? r.title_en.slice(0, 200) : "", uploaded: true, ownerId: r.user_id,
    ...(personalOnDevice() ? {} : { lastPage: r.last_page, lastOpened: msOf(r.last_opened) }) }),
  bm: r => ({ id: r.id, storyId: r.story_id, page: num(r.page, 1), note: String(r.note ?? ""), createdAt: msOf(r.created_at) }),
  log: r => ({ id: r.id, storyId: r.story_id, title: r.title, start: msOf(r.started_at), end: msOf(r.ended_at), fromPage: num(r.from_page, 1), toPage: num(r.to_page, 1), pagesViewed: num(r.pages_viewed, 1) }),
};
const rowOk = {
  story: r => okId(r.id) && okId(r.user_id),
  bm: r => okId(r.id) && okId(r.story_id),
  log: r => okId(r.id) && okId(r.story_id),
};
let qseq = Date.now();
async function enqueue(key){
  if (!SB) return; // not logged in: nothing to send (logging in uploads what is missing)
  if (marksOnDevice() && /^(bm|log|clear):/.test(key)) return; // bookmarks and the log stay on this phone
  if (isReader() && /^(story|aud):/.test(key)) return; // only the owner changes the library
  await tx("queue", "readwrite", async o => { const e = await wrap(o.get(key)); o.put(e ? { ...e, ver: e.ver + 1 } : { key, seq: ++qseq, ver: 1 }); });
  soon();
}
let soonT; function soon(ms = 1500){ clearTimeout(soonT); soonT = setTimeout(sync, ms); setStatus(); }

async function pushOne(key){
  const [kind, id, extra] = key.split(":");
  if (kind === "clear") { await rest.remove(id, `${id === "story_log" ? "started_at" : "created_at"}=lte.${iso(+extra)}`); return; }
  if (kind === "aud") { await pushAudio(id, extra); return; }
  const local = await get(STORE[kind], id);
  if (!local) {
    await rest.remove(TABLE[kind], "id=eq." + encodeURIComponent(id));
    if (kind === "story") await removeFiles([filePath(id, "pdf"), filePath(id, "jpg"), ...await audioFiles(id)]);
    return;
  }
  if (kind === "story") {
    if (local.syncError) return; // kept on this device only
    if (!local.uploaded) {
      const f = await get("files", id);
      if (f) { setStatus(`Uploading “${local.title}”…`); await upload(filePath(id, "pdf"), f.blob, "application/pdf"); }
      if (local.cover) await upload(filePath(id, "jpg"), local.cover, "image/jpeg");
      await patch("stories", id, { uploaded: true });
    }
  }
  await rest.upsert(TABLE[kind], { user_id: SB.uid, ...toRow[kind](local) });
}
const retryLater = e => e instanceof NetErr || e instanceof AuthErr || (e instanceof HttpErr && (e.status >= 500 || e.status === 408 || e.status === 429));
async function flush(){
  const ops = (await all("queue")).sort((a, b) => a.seq - b.seq);
  for (const op of ops) {
    try { await pushOne(op.key); }
    catch (e) {
      if (retryLater(e)) throw e;
      // The server refused this change for good (e.g. file too large). Keep the local copy and tell the user.
      console.warn("Not synced:", op.key, e);
      const [kind, id] = op.key.split(":");
      if (kind === "story") {
        const msg = e.status === 413 ? "Too large to sync (Supabase allows up to 50 MB per file)" : e.message;
        const s = await patch("stories", id, { syncError: msg });
        toast(`“${s?.title || "Story"}” stays on this device only: ${msg}`);
      }
    }
    await tx("queue", "readwrite", async o => { const cur = await wrap(o.get(op.key)); if (cur && cur.ver === op.ver) o.delete(op.key); });
  }
}
// Bring server changes (made on other devices) into the local copy.
async function mergeInto(kind, rows){
  rows = rows.filter(rowOk[kind]);
  const pending = new Set(await keys("queue"));
  const removed = [];
  const n = await tx(STORE[kind], "readwrite", async o => {
    const locals = await wrap(o.getAll()), lm = new Map(locals.map(l => [l.id, l])), seen = new Set(); let n = 0;
    for (const r of rows) {
      seen.add(r.id);
      if (pending.has(kind + ":" + r.id)) continue;
      const m = fromRow[kind](r), cur = lm.get(r.id);
      if (cur && Object.keys(m).every(k => cur[k] === m[k])) continue;
      o.put({ ...(kind === "story" && !cur ? { lastPage: 1, lastOpened: 0 } : {}), ...(cur || {}), ...m }); n++; // a new book starts at page 1
    }
    for (const l of locals) if (!seen.has(l.id) && !pending.has(kind + ":" + l.id) && !l.syncError && (kind !== "story" || l.uploaded)) { o.delete(l.id); removed.push(l.id); n++; }
    return n;
  });
  if (kind === "story") for (const id of removed) { await del("files", id); await delWhere("marks", id); }
  return n;
}
// After logging in: send up whatever this device has that the account doesn't yet (an existing shelf,
// a restored backup). Stories are compared by id, so nothing is uploaded twice.
async function uploadMissing(){
  const [rs, rb, rl] = await Promise.all([rest.list("stories", "&select=id"), rest.list("story_bookmarks", "&select=id"), rest.list("story_log", "&select=id")]);
  const has = new Set([...rs, ...rb, ...rl].map(r => r.id));
  // A reader's phone never uploads into anyone's library, only the reader's own bookmarks and log.
  if (!isReader()) for (const st of await all("stories")) if (!has.has(st.id)) { await patch("stories", st.id, { uploaded: false, syncError: null }); await enqueue("story:" + st.id); }
  if (marksOnDevice()) return;
  for (const m of await all("marks")) if (!has.has(m.id)) await enqueue("bm:" + m.id);
  for (const r of await all("reads")) if (!has.has(r.id)) await enqueue("log:" + r.id);
}
async function pull(){
  const rs = await rest.list("stories");
  let n = await mergeInto("story", rs);
  if (!marksOnDevice()) {
    const [rb, rl] = await Promise.all([rest.list("story_bookmarks"), rest.list("story_log", "&order=started_at.desc&limit=2000")]);
    n += (await mergeInto("bm", rb)) + (await mergeInto("log", rl));
  }
  if (n) rerender();
  fetchCovers();
}
let coversBusy = false;
// Downloads missing covers six at a time, in shelf order (the ones at the top first), redrawing the shelf
// every few covers instead of after each one.
async function fetchCovers(){
  if (coversBusy || !SB && !isReader()) return; coversBusy = true;
  try {
    const todo = (await all("stories")).filter(s => !s.cover && s.uploaded && !s.noCover)
      .sort((a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt));
    let stop = false, got = 0;
    const worker = async () => {
      while (!stop && todo.length) {
        const s = todo.shift();
        try { const blob = await download(storyPath(s, "jpg")); await patch("stories", s.id, { cover: blob }); if (++got % 6 === 0) rerender(); }
        catch (e) { if (retryLater(e)) stop = true; else await patch("stories", s.id, { noCover: true }); }
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    if (got) rerender();
  } finally { coversBusy = false; }
}

let syncing = false, again = false, lastErr = "", lastSync = pref("lastSync", 0);
async function sync(){
  const guest = !loggedIn();
  if (guest && !isReader()) return setStatus();
  if (syncing) { again = true; return; }
  syncing = true; again = false; lastErr = ""; setStatus("Syncing…");
  try {
    if (!guest) { await refreshRole(); await flush(); }
    if (guest || !(await count("queue"))) { await pull(); lastSync = Date.now(); setPref("lastSync", lastSync); }
  } catch (e) {
    console.warn("Sync stopped:", e);
    lastErr = e instanceof NetErr ? "Offline" : e.message;
  } finally {
    syncing = false; setStatus();
    if (!R.story) rerender();
    if (view === "settings") { renderAccount(true); renderSettings(); }
    if (again) soon(300);
  }
}
async function setStatus(busyText){
  if (typeof updateSummaries === "function" && view === "settings") updateSummaries();
  const chip = $("#syncChip"); const waiting = await count("queue").catch(() => 0);
  let cls, txt;
  if (!SB && !isReader()) [cls, txt] = ["", "Sync off"];
  else if (SB?.needLogin && isOwnerAdmin()) [cls, txt] = ["bad", "Log in again"];
  else if (busyText || syncing) [cls, txt] = ["busy", busyText || "Syncing…"];
  else if (lastErr === "Offline" || !navigator.onLine) [cls, txt] = ["warn", waiting ? `Offline · ${waiting} waiting` : "Offline"];
  else if (lastErr) [cls, txt] = ["bad", "Sync problem"];
  else if (waiting) [cls, txt] = ["busy", `${waiting} waiting`];
  else [cls, txt] = ["ok", loggedIn() ? "Synced" : "Up to date"];
  chip.className = "chip sync " + cls; chip.querySelector("span").textContent = txt;
  chip.title = lastErr || txt; chip.setAttribute("aria-label", "Sync: " + txt);
  const st = $("#acctState"); if (st) { st.innerHTML = `<i></i>${esc(txt)}`; st.className = "chip " + cls; }
}
addEventListener("online", () => sync());
addEventListener("offline", () => setStatus());
document.addEventListener("visibilitychange", () => { if (!document.hidden) sync(); });

/* ================= Theme ================= */
function applyTheme(){ const t = pref("theme", null); if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
applyTheme();
$("#themeBtn").onclick = () => { const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; setPref("theme", dark ? "light" : "dark"); applyTheme(); };

/* ================= Navigation ================= */
let view = "library";
const RENDER = { library: () => renderLibrary(), discover: () => renderDiscover(), bookmarks: () => renderBookmarks(), history: () => renderHistory(), settings: () => renderSettings() };
function go(v){
  view = v;
  for (const s of Object.keys(RENDER)) $("#v-" + s).classList.toggle("hidden", s !== v);
  document.querySelectorAll("nav.tabs button").forEach(b => b.classList.toggle("on", b.dataset.go === (v === "history" ? "settings" : v))); // the log lives in Settings
  scrollTo(0, 0);
  RENDER[v]();
  if (v === "settings") { renderAccount(); renderInstall(); updateSummaries(); }
}
let rrT; function rerender(){ clearTimeout(rrT); rrT = setTimeout(() => RENDER[view](), 100); }
document.addEventListener("click", e => { const b = e.target.closest("[data-go]"); if (b) go(b.dataset.go); });

/* ================= Library ================= */
async function renderLibrary(){
  const stories = (await all("stories")).sort((a, b) => (b.lastOpened || b.addedAt) - (a.lastOpened || a.addedAt));
  const marks = await all("marks");
  const marked = new Set(marks.map(m => m.storyId));
  $("#libEmpty").classList.toggle("hidden", stories.length > 0);
  $("#shelfTitle").classList.toggle("hidden", !stories.length);
  $("#q").classList.toggle("hidden", stories.length < 6);
  const last = stories.find(s => s.lastOpened && s.lastPage < s.pages);
  $("#continueBox").innerHTML = (last ?`<div class="section-title" style="margin-top:4px">Continue reading</div>
    <button class="continue" data-open="${last.id}">${coverHTML(last)}<div class="meta"><small>Page ${last.lastPage} of ${last.pages}</small><h3 class="serif${isDv(last.title) ? " dvt" : ""}">${esc(last.title)}</h3>
    <div class="bar"><i style="width:${Math.round(last.lastPage / last.pages * 100)}%"></i></div></div></button>` : "");
  const q = $("#q").value.trim().toLowerCase();
  // Categories (such as Basthoora): chips to show one at a time, once any story has one.
  // Stories without a category are Vaahaka (the library's own stories).
  const cats = [...new Set(stories.map(s => s.category).filter(Boolean))].sort();
  if (libCat && libCat !== OTHER_CAT && !cats.includes(libCat)) libCat = "";
  const hasOther = stories.some(s => !s.category);
  if (libCat === OTHER_CAT && !hasOther) libCat = "";
  $("#libCats").classList.toggle("hidden", !cats.length);
  const order = c => { const i = STORY_CATS.indexOf(c); return i < 0 ? 99 : i; };
  cats.sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const nIn = v => stories.filter(s => !v || (v === OTHER_CAT ? !s.category : s.category === v)).length;
  $("#libCats").innerHTML = cats.length ? [["", "All stories"], ...(hasOther ? [[OTHER_CAT, "Vaahaka"]] : []), ...cats.map(c => [c, c])]
    .map(([v, t]) => `<button data-libcat="${esc(v)}" class="${v === libCat ? "on" : ""}" aria-pressed="${v === libCat}"><span class="ci">${catIcon(v)}</span><span class="ct"><b>${esc(t)}</b><small>${nIn(v)} ${nIn(v) === 1 ? "story" : "stories"}</small></span></button>`).join("") : "";
  const inCat = s => !libCat || (libCat === OTHER_CAT ? !s.category : s.category === libCat);
  $("#shelf").innerHTML = stories.filter(s => inCat(s) && (!q || s.title.toLowerCase().includes(q) || (s.titleEn || "").toLowerCase().includes(q) || s.title.includes(toThaana(q)))).map(s => {
    const pct = s.lastOpened ? Math.round(s.lastPage / s.pages * 100) : 0;
    return `<button class="book" data-open="${s.id}"><div class="cover">${coverHTML(s)}${marked.has(s.id) ? '<span class="mark"></span>' : ""}</div>
      <h3 class="serif${isDv(s.title) ? " dvt" : ""}">${esc(s.title)}</h3><p>${s.pages} ${s.pages === 1 ? "page" : "pages"} · ${pct >= 100 ? "Finished" : pct ? pct + "% read" : "New"}</p>
      <div class="bar"><i style="width:${pct}%"></i></div></button>`;
  }).join("");
}
$("#q").oninput = renderLibrary;
const OTHER_CAT = "~vaahaka"; // the chip for stories without a category ("Vaahaka")
const STORY_CATS = ["Kudakudhin Vaahaka", "Dheenee Foi"]; // categories the owner can give any story (besides Vaahaka)
const CAT_ICONS = {
  "": '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  [OTHER_CAT]: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  "Kudakudhin Vaahaka": '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
  "Dheenee Foi": '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
};
const catIcon = v => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${CAT_ICONS[v] || '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'}</svg>`;
let libCat = OTHER_CAT; // the Library always opens on the Vaahaka chip (the library's own stories)
$("#libCats").onclick = e => { const b = e.target.closest("[data-libcat]"); if (!b) return; libCat = b.dataset.libcat; renderLibrary(); };
document.addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) openStory(b.dataset.open, b.dataset.page ? +b.dataset.page : null); });

/* ================= Bookmarks page ================= */
async function renderBookmarks(){
  const [marks, stories] = await Promise.all([all("marks"), all("stories")]);
  const byId = Object.fromEntries(stories.map(s => [s.id, s]));
  renderRecordings(stories);
  const groups = {};
  for (const m of marks) if (byId[m.storyId]) (groups[m.storyId] ||= []).push(m);
  const ids = Object.keys(groups).sort((a, b) => Math.max(...groups[b].map(m => m.createdAt)) - Math.max(...groups[a].map(m => m.createdAt)));
  if (!ids.length) { $("#bmList").innerHTML = `<div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg><h2>No bookmarks yet</h2><p>While reading, tap the ribbon at the top to mark a page for later.</p></div>`; return; }
  $("#bmList").innerHTML = ids.map(id => {
    const s = byId[id];
    return `<div class="group-h"><h3 class="serif${isDv(s.title) ? " dvt" : ""}">${esc(s.title)}</h3><span class="pill">${groups[id].length}</span></div><div class="list">` +
      groups[id].sort((a, b) => a.page - b.page).map(m => bmItem(s, m)).join("") + `</div>`;
  }).join("");
}
// Recorded readings, by story: play one (the story opens sideways at that page and reads on) or delete it.
const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>';
function renderRecordings(stories){
  const owner = !isReader();
  const withRec = stories.filter(s => Object.keys(audList(s)).length)
    .sort((a, b) => Math.max(...Object.values(audList(b)).map(x => x.at || 0)) - Math.max(...Object.values(audList(a)).map(x => x.at || 0)));
  $("#recBox").classList.toggle("hidden", !withRec.length);
  $("#recList").innerHTML = withRec.map(s => {
    const pages = Object.keys(audList(s)).map(Number).sort((a, b) => a - b);
    return `<div class="group-h"><h3 class="serif${isDv(s.title) ? " dvt" : ""}">${esc(s.title)}</h3><button class="rec-all" data-recplay="${s.id}" data-page="${pages[0]}" aria-label="Play “${esc(s.title)}” from the first recorded page">${PLAY_ICON}Play all</button></div><div class="list">` +
      pages.map(n => { const a = audList(s)[n];
        return `<div class="item">${coverHTML(s, "thumb")}
        <div class="body"><b>Page ${n}</b><span>${a.dur ? `${Math.round(a.dur)}s · ` : ""}recorded ${ago(a.at).toLowerCase()}</span></div>
        <button class="rec-play" data-recplay="${s.id}" data-page="${n}" aria-label="Play page ${n}">${PLAY_ICON}</button>
        ${owner ? `<button class="icon-btn" data-recdel="${s.id}" data-page="${n}" aria-label="Delete the recording of page ${n}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>` : ""}</div>`; }).join("") + `</div>`;
  }).join("");
}
document.addEventListener("click", async e => {
  const p = e.target.closest("[data-recplay]"), d = e.target.closest("[data-recdel]");
  if (p) { openStory(p.dataset.recplay, +p.dataset.page, { listen: true, sideways: true }); return; }
  if (!d) return;
  if (isReader()) { toast("Only the library owner can delete recordings"); return; }
  const st = await get("stories", d.dataset.recdel), n = +d.dataset.page; if (!st) return;
  if (!await ask("Delete recording?", `<p style="margin:0">Your reading of page ${n} of “${esc(st.title)}” will be deleted.</p>`, "Delete")) return;
  await deleteRecording(st, n); renderBookmarks();
});
function bmItem(s, m, compact){
  return `<div class="item click" ${compact ? `data-jump="${m.page}"` : `data-open="${s.id}" data-page="${m.page}"`}>${compact ? "" : coverHTML(s, "thumb")}
    <div class="body"><b>Page ${m.page}</b><span>Saved ${ago(m.createdAt).toLowerCase()}</span>${m.note ? `<q>${esc(m.note)}</q>` : ""}</div>
    <button class="icon-btn" data-bmnote="${m.id}" aria-label="Edit note"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
    <button class="icon-btn" data-bmdel="${m.id}" aria-label="Remove bookmark"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button></div>`;
}
document.addEventListener("click", async e => {
  const d = e.target.closest("[data-bmdel]"), n = e.target.closest("[data-bmnote]");
  if (!d && !n) return;
  e.stopPropagation();
  if (d) { await del("marks", d.dataset.bmdel); enqueue("bm:" + d.dataset.bmdel); toast("Bookmark removed"); }
  else {
    const m = await get("marks", n.dataset.bmnote); if (!m) return;
    const v = await ask("Bookmark note", `<input type="text" maxlength="200" placeholder="e.g. The dragon appears" value="${esc(m.note || "")}">`, "Save");
    if (v == null) return;
    await patch("marks", m.id, { note: v.trim() }); enqueue("bm:" + m.id);
  }
  refreshAfterBm();
}, true);
async function refreshAfterBm(){ if (R.story) { await loadMarks(); syncRibbons(); updateMarkBtn(); renderDrawer(); } if (view === "bookmarks") renderBookmarks(); if (view === "library") renderLibrary(); }

/* ================= History / log ================= */
async function renderHistory(){
  const [log, stories] = await Promise.all([all("reads"), all("stories")]);
  const byId = Object.fromEntries(stories.map(s => [s.id, s]));
  log.sort((a, b) => b.start - a.start);
  const total = log.reduce((t, l) => t + (l.end - l.start), 0);
  const pages = log.reduce((t, l) => t + (l.pagesViewed || 0), 0);
  const weekAgo = Date.now() - 7 * 864e5;
  const days = new Set(log.filter(l => l.start > weekAgo).map(l => new Date(l.start).toDateString())).size;
  $("#histStats").innerHTML = `<div class="stat"><b>${fmtDur(total).replace("under 1 min", "0 min")}</b><small>Time reading</small></div>
    <div class="stat"><b>${pages}</b><small>Pages viewed</small></div><div class="stat"><b>${days}/7</b><small>Days this week</small></div>`;
  if (!log.length) { $("#histList").innerHTML = `<div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><h2>No reading yet</h2><p>Every time you open a story it is logged here.</p></div>`; return; }
  let html = "", lastDay = "";
  for (const l of log.slice(0, 300)) {
    const day = fmtDay(l.start);
    if (day !== lastDay) { if (lastDay) html += "</div>"; html += `<div class="day">${day}</div><div class="list">`; lastDay = day; }
    const s = byId[l.storyId];
    const pagesTxt = l.fromPage === l.toPage ? `page ${l.toPage}` : `pages ${l.fromPage} → ${l.toPage}`;
    html += `<div class="item ${s ? "click" : ""}" ${s ? `data-open="${s.id}" data-page="${l.toPage}"` : ""}>${s ? coverHTML(s, "thumb") : `<div class="ph thumb">?</div>`}
      <div class="body"><b>${esc(s ? s.title : l.title + " (removed)")}</b><span>${fmtTime(l.start)} · ${fmtDur(l.end - l.start)} · ${pagesTxt}</span></div>
      <span class="pill">${l.pagesViewed || 1} pg</span></div>`;
  }
  $("#histList").innerHTML = html + "</div>";
}

/* ================= Settings: account ================= */
function renderAccount(statusOnly){
  const box = $("#acct");
  const loggedIn = SB && !SB.needLogin;
  if (statusOnly && !loggedIn) return; // don't wipe a half-typed login form
  if (!loggedIn) {
    box.innerHTML = `<p style="margin:0 0 12px">${SB?.needLogin ? "Your login has expired. Log in again to keep syncing your bookmarks and reading log." : "You can read everything without an account. Log in (no password, just a code by email) to keep your bookmarks and reading log in your own profile, on any phone."}</p>
      <button class="btn" id="openLogin" style="width:100%">Log in or make a profile</button>`;
    $("#openLogin").onclick = openGate; renderGate(); return;
  }
  renderGate();
  box.innerHTML = `<div class="setrow"><div style="min-width:0"><b>${esc(SB.name || "Logged in")}</b> <a href="#" id="editName" style="font-size:13px;margin-inline-start:6px">Edit name</a><br><span style="color:var(--mute);font-size:14px;word-break:break-all">${esc(SB.email)}</span></div><span class="chip" id="acctState"><i></i></span></div>
    <p style="margin:6px 0 12px;font-size:13px;color:var(--mute)">${lastErr && lastErr !== "Offline" ? "Last problem: " + esc(lastErr) + "<br>" : ""}Last synced: ${lastSync ? ago(lastSync).toLowerCase() : "not yet"}</p>
    ${isReader() ? `<p style="border-top:1px solid var(--line);margin:4px 0 12px;padding-top:12px">You are reading <b>${esc(readerOf().ownerEmail)}</b>&#39;s library. Only they can add, change or delete stories. ${loggedIn() ? "Your bookmarks and reading log are kept in your own account, so you see them on any phone you log in on. Nobody else sees them." : "Your bookmarks and reading log stay on this phone. Log in to keep them in your own account."}</p>` : `
    <div class="setrow" style="border-top:1px solid var(--line);margin-top:4px;padding-top:12px"><span>Bookmarks &amp; reading position</span>
      <div class="seg" id="personalSeg"><button data-v="device">This phone only</button><button data-v="account">Shared</button></div></div>
    <p style="margin:2px 0 12px;font-size:13px;color:var(--mute)">${personalOnDevice()
      ? "The stories are shared by everyone using this account. Bookmarks, the page you are on and the reading log stay on this phone, so each person keeps their own."
      : "Bookmarks, the page you are on and the reading log are shared by every phone using this account."}</p>
    <div id="membersBox" style="border-top:1px solid var(--line);margin:0 0 12px;padding-top:12px"></div>
    <div style="border-top:1px solid var(--line);margin:0 0 12px;padding-top:12px"><b>Readers</b>
      <p style="margin:2px 0 8px;font-size:13px;color:var(--mute)">People you add can read all your stories with their own account, but can't add, change or delete them. They each keep their own bookmarks. Ask them to install the app and tap <b>Create account</b> first.</p>
      <div class="list" id="readerList">${(SB.readers || []).map(r => `<div class="item" style="padding:6px 10px"><div class="body"><b style="font-weight:500;word-break:break-all">${esc(r.email)}</b></div><button class="icon-btn" data-unshare="${r.id}" data-email="${esc(r.email)}" aria-label="Remove reader"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>`).join("") || `<p style="margin:0;font-size:13px;color:var(--mute)">No readers yet.</p>`}</div>
      <div style="display:flex;gap:8px;margin-top:8px"><input type="email" id="readerEmail" placeholder="Reader's email" autocomplete="off" style="flex:1"><button class="btn ghost" id="addReader">Add</button></div>
      <p id="readerMsg" style="margin:6px 0 0;font-size:13px;min-height:1em"></p></div>`}
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" id="syncNow">Sync now</button><button class="btn danger" id="logout">Log out</button></div>`;
  if (!isReader()) {
    $("#addReader").onclick = addReader;
    $("#readerEmail").onkeydown = e => { if (e.key === "Enter") addReader(); };
    $("#readerList").onclick = async e => {
      const b = e.target.closest("[data-unshare]"); if (!b) return;
      if (!await ask("Remove reader?", `<p style="margin:0">${esc(b.dataset.email)} will no longer see your stories. Their bookmarks stay on their phone.</p>`, "Remove")) return;
      try { await ok(await sb(`/rest/v1/library_readers?reader_id=eq.${encodeURIComponent(b.dataset.unshare)}`, { method: "DELETE" }), "Removing"); await refreshRole(); renderAccount(); toast("Reader removed"); }
      catch (err) { toast(err instanceof NetErr ? "No connection. Try again when online." : err.message); }
    };
  }
  if (!isReader()) $("#personalSeg").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === pref("personal", "device")));
  if (!isReader()) $("#personalSeg").onclick = async e => {
    const b = e.target.closest("button"); if (!b || b.dataset.v === pref("personal", "device")) return;
    setPref("personal", b.dataset.v); renderAccount();
    if (b.dataset.v === "account") {
      // Now shared: send this phone's bookmarks, log and reading positions up, then take in the account's.
      for (const m of await all("marks")) await enqueue("bm:" + m.id);
      for (const r of await all("reads")) await enqueue("log:" + r.id);
      for (const st of await all("stories")) await enqueue("story:" + st.id);
      toast("Bookmarks and reading position are now shared with your account");
    } else toast("Bookmarks and reading position now stay on this phone");
    sync();
  };
  $("#syncNow").onclick = () => sync();
  $("#logout").onclick = logout;
  $("#editName").onclick = async e => {
    e.preventDefault();
    const v = await ask("Your name", `<input type="text" id="nameIn" maxlength="60" autocomplete="name" value="${esc(SB.name || "")}" style="width:100%">`, "Save");
    if (!v || !v.trim()) return;
    try { await saveProfile(v); renderAccount(); toast("Name saved"); } catch (er) { toast(er instanceof NetErr ? "No connection. Try again when online." : er.message); }
  };
  if (!SB.name) loadProfile().then(n => { if (n) renderAccount(true); });
  if (isOwnerAdmin()) renderMembers();
  setStatus();
}
// Where Supabase's emails (confirmation, password reset) should bring the reader back to.
const appLink = () => /^https:/.test(location.href) && !inAndroidApp ? location.origin + location.pathname : "https://huxsiraj-gif.github.io/story-shelf/";
async function forgotPassword(){
  const email = $("#le").value.trim(), err = $("#lerr");
  if (!/^\S+@\S+\.\S+$/.test(email)) { err.style.color = "#c0392b"; err.textContent = "Type your email address first, then tap Forgot password."; $("#le").focus(); return; }
  err.style.color = "var(--mute)"; err.textContent = "Sending the reset email…";
  try {
    const r = await http(SB_URL + "/auth/v1/recover?redirect_to=" + encodeURIComponent(appLink()), { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); throw authErr(j, r, "Sending the email"); }
    setPref("lastEmail", email);
    err.textContent = `If ${email} has an account, a reset email is on its way. Open the link in it to choose a new password.`;
  } catch (e) { err.style.color = "#c0392b"; err.textContent = e instanceof NetErr ? "Could not connect. Check your internet connection." : e.message; }
}
// Opened from a reset email: the link carries a one-time login (#access_token=…&type=recovery).
async function handleAuthLink(){
  const h = new URLSearchParams(location.hash.slice(1));
  if (!h.has("access_token") && !h.has("error_description")) return;
  history.replaceState(null, "", location.pathname + location.search);
  if (h.get("error_description")) { toast(h.get("error_description").replace(/\+/g, " ") + ". Ask for a new email and try again."); return; }
  const at = h.get("access_token"), type = h.get("type");
  if (type !== "recovery") { // the sign-in link in the email (instead of typing the code)
    try {
      const r = await http(SB_URL + "/auth/v1/user", { headers: { apikey: SB_KEY, Authorization: "Bearer " + at } }); const u = await r.json();
      if (!r.ok) throw 0;
      await startSession({ url: SB_URL, key: SB_KEY, email: u.email, uid: u.id, ...sess({ access_token: at, refresh_token: h.get("refresh_token"), expires_in: +h.get("expires_in") || 3600 }) });
    } catch { toast("That link has expired. Ask for a new code."); renderGate(); }
    return;
  }
  const pw = await ask("Choose a new password", `<p style="margin:0 0 10px">At least 8 characters. Use a password only for this app.</p><input type="text" autocomplete="new-password" autocapitalize="off" spellcheck="false" placeholder="New password">`, "Save password");
  if (!pw) return;
  if (pw.length < 8) { toast("The password needs at least 8 characters. Open the email link again."); return; }
  try {
    const r = await http(SB_URL + "/auth/v1/user", { method: "PUT", headers: { apikey: SB_KEY, Authorization: "Bearer " + at, "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw authErr(j, r, "Saving the password");
    const ses = await signIn(j.email, pw);
    if (SB?.uid && SB.uid !== ses.uid) await wipeLocal();
    SB = ses; saveSB(); setPref("lastEmail", j.email); applyRole();
    toast("New password saved. You are logged in.");
    go("settings");
    try { await uploadMissing(); } catch {}
    sync();
  } catch (e) { toast(e instanceof NetErr ? "Could not connect. Open the email link again when you are online." : e.message); }
}

async function addReader(){
  const email = $("#readerEmail").value.trim().toLowerCase(), msg = $("#readerMsg");
  if (!/^\S+@\S+\.\S+$/.test(email)) { msg.style.color = "#c0392b"; msg.textContent = "Type the reader's email address."; return; }
  msg.style.color = "var(--mute)"; msg.textContent = "Adding…";
  try {
    const r = await sb("/rest/v1/rpc/add_reader", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reader_email: email }) });
    if (!r.ok) {
      const j = await r.json().catch(() => ({})), m = j.message || "";
      throw new Error(/no account/.test(m) ? `There is no account for ${email} yet. Ask them to install the app and tap Create account first.`
        : /own email/.test(m) ? "That is your own email." : /own library/.test(m) ? "That account already has its own stories, so it can't be a reader." : m || "Could not add the reader.");
    }
    await refreshRole(); renderAccount(); toast(`${email} can now read your stories`);
  } catch (e) { const m2 = $("#readerMsg"); if (m2) { m2.style.color = "#c0392b"; m2.textContent = e instanceof NetErr ? "No connection. Try again when online." : e.message; } }
}

/* ================= Sign-in screen ================= */
// Nobody sees the library without an account. Signing in needs no password: type your email, get a code by
// email, type the code. Someone new is then asked their name, which becomes their profile.
// (The owner can still use a password: "Use a password instead".)
let gateStep = "email", gateEmail = pref("lastEmail", ""), resendAt = 0, gateOpen = false;
// Logging in is optional for now: visitors read without an account; the sign-in card opens from Settings.
function openGate(){ gateOpen = true; gateStep = "email"; $("#gateBox").dataset.step = ""; renderGate(); }
function closeGate(){ gateOpen = false; $("#gate").classList.add("hidden"); }
const needsName = () => loggedIn() && !SB.name && !isOwnerAdmin();
function renderGate(){
  const g = $("#gate"); if (!g) return;
  if (loggedIn() && gateStep !== "name" || !loggedIn() && !gateOpen) { if (!g.classList.contains("hidden")) { g.classList.add("hidden"); gateOpen = false; if (loggedIn()) go("library"); } return; }
  if (!loggedIn() && gateStep === "name") gateStep = "email";
  const box = $("#gateBox");
  if (!g.classList.contains("hidden") && box.dataset.step === gateStep && box.firstChild) return; // keep what's being typed
  g.classList.remove("hidden"); box.dataset.step = gateStep;
  const closeBtn = gateStep === "name" ? "" : `<button class="icon-btn g-x" id="gx" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`;
  const err = `<p id="lerr" class="g-err"></p>`;
  const ICON = {"email": "<path d=\"M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z\"/><path d=\"M3.5 6l8.5 7 8.5-7\"/>", "code": "<rect x=\"4\" y=\"10\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 10V7a4 4 0 0 1 8 0v3\"/><circle cx=\"12\" cy=\"15\" r=\"1.4\"/>", "name": "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6\"/>", "password": "<circle cx=\"8\" cy=\"15\" r=\"4\"/><path d=\"M11 12l9-9M17 6l2 2M15 8l2 2\"/>"};
  const step = { email: 1, code: 2, name: 3 }[gateStep];
  const top = `<div class="g-badge"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[gateStep]}</svg></div>` +
    (step ? `<div class="g-steps" aria-label="Step ${step} of 3">${[1, 2, 3].map(n => `<i class="${n < step ? "done" : n === step ? "on" : ""}"></i>`).join("")}</div>` : `<div class="g-steps"></div>`);
  if (gateStep === "email") {
    box.innerHTML = closeBtn + top + `<h3>${SB?.needLogin ? "Log in again" : "Welcome"}</h3>
      <p class="gsub">${SB?.needLogin ? "Your login has expired." : "Keep your bookmarks and reading log in your own profile."} Type your email and we'll send you a code. No password needed.</p>
      <label class="g-in" for="le"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON.email}</svg><input id="le" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" aria-label="Email" value="${esc(SB?.email || gateEmail)}"></label>
      ${err}<button class="btn g-go" id="lgo">Send me a code</button>
      <p class="gswitch"><a href="#" id="lpwd">Use a password instead</a></p>`;
    $("#lgo").onclick = sendCode;
    $("#le").onkeydown = e => { if (e.key === "Enter") sendCode(); };
    $("#lpwd").onclick = e => { e.preventDefault(); gateStep = "password"; renderGate(); };
  } else if (gateStep === "code") {
    box.innerHTML = closeBtn + top + `<h3>Check your email</h3>
      <p class="gsub">We sent a code to<br><b>${esc(gateEmail)}</b><br>Type it here. (Look in Spam if it isn't in your inbox.)</p>
      <input id="lc" class="g-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="••••••" aria-label="Code from the email">
      ${err}<button class="btn g-go" id="lgo">Continue</button>
      <p class="gswitch"><a href="#" id="lresend">Send a new code</a> · <a href="#" id="lback">Change email</a></p>`;
    $("#lgo").onclick = checkCode;
    $("#lc").oninput = e => { e.target.value = e.target.value.replace(/\D/g, ""); };
    $("#lc").onkeydown = e => { if (e.key === "Enter") checkCode(); };
    $("#lresend").onclick = e => { e.preventDefault(); sendCode(true); };
    $("#lback").onclick = e => { e.preventDefault(); gateStep = "email"; renderGate(); };
  } else if (gateStep === "name") {
    box.innerHTML = closeBtn + top + `<h3>Make your profile</h3>
      <p class="gsub">What should we call you? Your bookmarks and reading log are kept in your profile, just for you.</p>
      <label class="g-in" for="ln"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICON.name}</svg><input id="ln" type="text" maxlength="60" autocomplete="name" placeholder="Your name" aria-label="Your name"></label>
      ${err}<button class="btn g-go" id="lgo">Start reading</button>`;
    const save = async () => {
      const v = $("#ln").value.trim(), er = $("#lerr"); if (!v) { er.textContent = "Type your name."; return; }
      er.style.color = "var(--mute)"; er.textContent = "Saving…";
      try { await saveProfile(v); gateStep = "email"; renderGate(); toast(`Welcome, ${v}`); renderAccount(true); }
      catch (e) { er.style.color = "#c0392b"; er.textContent = e instanceof NetErr ? "Could not connect. Check your internet connection." : e.message; }
    };
    $("#lgo").onclick = save; $("#ln").onkeydown = e => { if (e.key === "Enter") save(); };
  } else { // password (mainly for the owner)
    box.innerHTML = closeBtn + top + `<h3>Log in with a password</h3>
      <div class="field"><label for="le">Email</label><input id="le" type="email" autocomplete="username" value="${esc(SB?.email || gateEmail)}"></div>
      <div class="field"><label for="lp">Password</label><div class="pw"><input id="lp" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false"><button type="button" class="icon-btn" id="lpShow" aria-label="Show password" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button></div></div>
      <p style="margin:8px 0 0;text-align:right"><a href="#" id="lforgot">Forgot password?</a></p>
      ${err}<button class="btn g-go" id="lgo">Log in</button>
      <p class="gswitch"><a href="#" id="lback">Get a code by email instead</a></p>`;
    $("#lgo").onclick = () => login(false);
    $("#lp").onkeydown = e => { if (e.key === "Enter") login(false); };
    $("#lpShow").onclick = () => { const i = $("#lp"), show = i.type === "password"; i.type = show ? "text" : "password"; $("#lpShow").setAttribute("aria-pressed", show); $("#lpShow").classList.toggle("on", show); };
    $("#lforgot").onclick = e => { e.preventDefault(); forgotPassword(); };
    $("#lback").onclick = e => { e.preventDefault(); gateStep = "email"; renderGate(); };
  }
  $("#gx")?.addEventListener("click", closeGate);
  setTimeout(() => box.querySelector("input:not([value]):not([type=password]), input[value=''], #lc, #ln")?.focus(), 50);
}
async function sendCode(again){
  const email = again === true ? gateEmail : ($("#le")?.value || "").trim(), er = () => $("#lerr");
  if (!/^\S+@\S+\.\S+$/.test(email)) { er().textContent = "Type your email address."; return; }
  if (again === true && Date.now() < resendAt) { er().style.color = "var(--mute)"; er().textContent = `You can ask for a new code in ${Math.ceil((resendAt - Date.now()) / 1000)} seconds.`; return; }
  er().style.color = "var(--mute)"; er().textContent = "Sending…"; $("#lgo").disabled = true;
  try {
    const r = await http(SB_URL + "/auth/v1/otp?redirect_to=" + encodeURIComponent(appLink()), { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email, create_user: true }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw authErr(j, r, "Sending the code");
    gateEmail = email; setPref("lastEmail", email); resendAt = Date.now() + 60000;
    gateStep = "code"; renderGate();
    if (again === true) { const e2 = er(); e2.style.color = "var(--mute)"; e2.textContent = "A new code is on its way."; }
  } catch (e) {
    if ($("#lgo")) $("#lgo").disabled = false;
    const m = String(e.message || e), e2 = er(); e2.style.color = "#c0392b";
    e2.textContent = /rate|seconds|too many/i.test(m) ? "Too many codes asked for just now. Wait a minute and try again."
      : e instanceof NetErr ? "Could not connect. Check your internet connection." : m;
  }
}
async function checkCode(){
  const code = ($("#lc")?.value || "").trim(), er = $("#lerr");
  if (code.length < 6) { er.textContent = "Type the code from the email."; return; }
  if (checkCode.busy) return; checkCode.busy = true;
  er.style.color = "var(--mute)"; er.textContent = "Checking…";
  try {
    const r = await http(SB_URL + "/auth/v1/verify", { method: "POST", headers: { apikey: SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ type: "email", email: gateEmail, token: code }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw authErr(j, r, "Checking the code");
    await startSession({ url: SB_URL, key: SB_KEY, email: j.user?.email || gateEmail, uid: j.user.id, ...sess(j) });
  } catch (e) {
    const m = String(e.message || e); er.style.color = "#c0392b";
    er.textContent = /expired|invalid|otp/i.test(m) ? "That code is wrong or has expired. Check it, or send a new code."
      : e instanceof NetErr ? "Could not connect. Check your internet connection." : m;
  } finally { checkCode.busy = false; }
}
// After any kind of login: keep the session, get the profile (or ask for a name), then sync.
async function startSession(ses){
  if (SB?.uid && SB.uid !== ses.uid) await wipeLocal(); // a different person: don't mix their stories
  SB = ses; saveSB(); lastErr = ""; applyRole();
  try { await refreshRole(); } catch {}
  await loadProfile();
  gateStep = needsName() ? "name" : "email";
  renderGate(); renderAccount();
  if (!needsName()) toast(SB.name ? `Welcome, ${SB.name}` : "Logged in");
  try { await uploadMissing(); } catch (e) { console.warn(e); }
  sync();
}
// Each account's profile: just a name for now (story_profiles; each person sees only their own, the owner sees all).
async function loadProfile(){
  try {
    const [p] = await rest.list("story_profiles", `&id=eq.${SB.uid}`);
    if (p) { SB.name = p.name; saveSB(); return p.name; }
    const pending = pref("pendingName", ""); // named when the account was made, before the email was confirmed
    if (pending) { await saveProfile(pending); setPref("pendingName", null); return pending; }
  } catch (e) { console.warn(e); }
  return "";
}
async function saveProfile(name){
  name = String(name).trim().slice(0, 60); if (!name) return;
  await ok(await sb("/rest/v1/story_profiles?on_conflict=id", { method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ id: SB.uid, name, updated_at: new Date().toISOString() }) }), "Saving your name");
  SB.name = name; saveSB();
}
async function renderMembers(){
  const box = $("#membersBox"); if (!box) return;
  try {
    const rows = (await rest.list("story_profiles", "&order=created_at.desc")).filter(p => p.id !== OWNER_UID);
    box.innerHTML = `<b>Members</b> <small style="color:var(--mute)">${rows.length}</small>
      <p style="margin:2px 0 8px;font-size:13px;color:var(--mute)">People who have made an account. They can read every story; only you can change the library.</p>` +
      (rows.length ? rows.map(p => `<div class="setrow" style="padding:6px 0"><span>${esc(p.name)}</span><small style="color:var(--mute)">${new Date(p.created_at).toLocaleDateString()}</small></div>`).join("") : `<p style="margin:0;font-size:13px;color:var(--mute)">No one yet.</p>`);
  } catch { box.textContent = ""; }
}
async function login(){
  const email = $("#le").value.trim(), pw = $("#lp").value, err = $("#lerr");
  if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = "Enter your email address."; return; }
  if (pw.length < 6) { err.textContent = "Type your password."; return; }
  err.style.color = "var(--mute)"; err.textContent = "Logging in…";
  try { const ses = await signIn(email, pw); setPref("lastEmail", email); await startSession(ses); }
  catch (e) {
    const m = String(e.message || e); err.style.color = "#c0392b";
    err.textContent = /Invalid login|invalid_grant|credentials/i.test(m) ? "Wrong email or password."
      : e instanceof NetErr ? "Could not connect. Check your internet connection." : m;
  }
}
async function wipeLocal(){
  for (const s of ["stories", "marks", "reads", "queue"]) await clear(s);
  // Story PDFs go; fonts the reader added are a setting of this device and stay.
  for (const k of await keys("files")) if (!/^(font|bg):/.test(String(k))) await del("files", k);
  urls.forEach(u => URL.revokeObjectURL(u.url)); urls.clear();
}
async function logout(){
  const waiting = await count("queue");
  const msg = (waiting ? `<p style="margin:0 0 8px"><b>${waiting} change(s) have not reached Supabase yet and will be lost.</b></p>` : "") +
    `<p style="margin:0">Your stories will be removed from this device. Everything already synced stays safe in your account; log in again to get it back.</p>`;
  if (!await ask("Log out?", msg, "Log out")) return;
  if (SB?.at) fetch(SB.url + "/auth/v1/logout", { method: "POST", headers: { apikey: SB.key, Authorization: "Bearer " + SB.at } }).catch(() => {});
  SB = null; saveSB(); setPref("lastSync", null); lastSync = 0; lastErr = "";
  applyRole();
  await wipeLocal(); setStatus(); go("settings"); toast("Logged out");
}

/* ================= Settings: stories ================= */
async function renderSettings(){
  updateSummaries();
  const stories = (await all("stories")).sort((a, b) => b.addedAt - a.addedAt);
  const cached = new Set(await keys("files"));
  const state = s => cached.has(s.id) ? "" : `<br><span style="color:#c0392b">The PDF is missing from this device. Delete this story and add it again.</span>`;
  const reader = isReader();
  const tools = s => reader ? "" : `    <button class="icon-btn" data-dir="${s.id}" aria-label="Switch page direction" title="Switch page direction"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 7h13l-4-4M17 17H4l4 4"/></svg></button>
    <button class="icon-btn" data-setcat="${s.id}" aria-label="Category" title="Category"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg></button>
    <button class="icon-btn" data-rename="${s.id}" aria-label="Rename"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>
    <button class="icon-btn" data-remove="${s.id}" aria-label="Delete story"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button>`;
  $("#manageList").innerHTML = stories.length ? stories.map(s => `<div class="item">${coverHTML(s, "thumb")}
    <div class="body"><b>${esc(s.title)}</b><span>${esc(s.category || "Vaahaka")} · ${s.pages} pages · ${fmtSize(s.size)}${s.dir ? `<br>Pages turn ${dirLabel(s.dir)}` : ""}${state(s)}</span></div>${tools(s)}</div>`).join("")
    : `<p style="color:var(--mute);margin:0">${reader ? "No stories in the library yet." : "No stories yet. Add a PDF above."}</p>`;
  renderFontSetting();
  for (const [id, key, def] of [["#layoutSeg", "layout", "auto"], ["#animSeg", "anim", "on"], ["#fsSeg", "fs", "on"]])
    $(id).querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === pref(key, def)));
  const used = stories.filter(s => cached.has(s.id)).reduce((t, s) => t + s.size, 0);
  let txt = `${stories.length} ${stories.length === 1 ? "story" : "stories"}, ${fmtSize(used)} kept on this device for offline reading.`;
  try { const e = await navigator.storage?.estimate?.(); if (e?.quota) txt += ` About ${fmtSize(e.quota - e.usage)} free in this browser.`; } catch {}
  $("#storeInfo").textContent = txt;
  try { navigator.storage?.persist?.(); } catch {}
}
for (const [id, key] of [["#layoutSeg", "layout"], ["#animSeg", "anim"], ["#fsSeg", "fs"]])
  $(id).onclick = e => { const b = e.target.closest("button"); if (!b) return; setPref(key, b.dataset.v); renderSettings(); };

$("#file").onchange = e => { addFiles([...e.target.files]); e.target.value = ""; };
const drop = $("#drop");
["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => addFiles([...e.dataTransfer.files]));

async function addFiles(files, prog = $("#upProgress")){
  const pdfs = files.filter(f => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
  if (!pdfs.length) { toast("Please choose PDF files"); return 0; }
  let ok = 0;
  for (const [i, f] of pdfs.entries()) {
    prog.textContent = `Adding ${i + 1} of ${pdfs.length}: ${f.name}…`;
    try {
      const buf = await f.arrayBuffer();
      const task = pdfjs.getDocument({ data: buf.slice(0), wasmUrl: PDF_WASM }), doc = await task.promise;
      let title = f.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
      try { const m = await doc.getMetadata(); const t = m?.info?.Title?.trim(); if (t && t.length > 2 && !/^untitled|\.(docx?|pdf)$/i.test(t)) title = t; } catch {}
      const cover = await renderThumb(doc);
      const dir = await detectDir(doc);
      const id = uuid();
      await put("files", { id, blob: new Blob([buf], { type: "application/pdf" }) });
      await put("stories", { id, title, pages: doc.numPages, size: f.size, cover, addedAt: Date.now(), lastPage: 1, lastOpened: 0, dir, uploaded: false });
      await enqueue("story:" + id);
      task.destroy(); ok++;
    } catch (err) { console.error(err); toast(`Could not read ${f.name}`); }
  }
  prog.textContent = ok ? `Added ${ok} ${ok === 1 ? "story" : "stories"} to your shelf.` : "";
  if (view === "settings") renderSettings();
  return ok;
}

/* ================= Discover ================= */
// Other sites don't let a web page read them directly, so the "web" helper on our Supabase project fetches
// web PDFs (supabase/functions/web). The page itself may only talk to Supabase (see the CSP in index.html).
const WEB = SB_URL + "/functions/v1/web";
// Free Dhivehi books their authors or publishers shared online under a free licence. Add more here.
// Books from Dhivehi Bahuge Academy,
// and Dhivehi religious books shared online under a Creative Commons licence or in the public domain (archive.org).
const LIC_DBA = "Dhivehi Bahuge Academy";
const LIC_SARUNA = "From the MNU library (Saruna)";
const LIC_ILM = "From Ilm.mv";
const LIC_VIGANI = "Dhivehi books by Vigani";
const LIC_IA = "From the Internet Archive";
const FREE_BOOKS = [
  { title: "ދިވެހިބަހުގެ ގަވާއިދު", sub: "Dhivehi Bahuge Qawaaidhu: Dhivehi grammar, books 1–4 · 208 pages", lic: LIC_DBA, cat: "Grammar", size: 1888394,
    page: "https://archive.org/details/dhivehi_bahuge_qawaidhu",
    pdf: "https://archive.org/download/dhivehi_bahuge_qawaidhu/dhivehi_bahuge_qawaidhu.pdf" },
  { title: "ބަސްތޫރަ 1", sub: "Basthoora 1 (July 2014): new Dhivehi words for modern terms", lic: LIC_DBA, cat: "Basthoora", size: 133619,
    page: "https://archive.org/details/basthoora-1",
    pdf: "https://archive.org/download/basthoora-1/Basthoora-1-2014.pdf" },
  { title: "ބަސްތޫރަ 2", sub: "Basthoora 2 (January 2015): new Dhivehi words for modern terms", lic: LIC_DBA, cat: "Basthoora", size: 2428216,
    page: "https://archive.org/details/basthoora-2",
    pdf: "https://archive.org/download/basthoora-2/Basthoora-2-2015.pdf" },
  { title: "ބަސްތޫރަ 3", sub: "Basthoora 3 (February 2016): new Dhivehi words for modern terms", lic: LIC_DBA, cat: "Basthoora", size: 7299499,
    page: "https://archive.org/details/basthoora-3",
    pdf: "https://archive.org/download/basthoora-3/Basthoora-3-2016.pdf" },
  { title: "ބަސްތޫރަ 4", sub: "Basthoora 4 (February 2018): new Dhivehi words for modern terms", lic: LIC_DBA, cat: "Basthoora", size: 2251290,
    page: "https://archive.org/details/basthoora-4",
    pdf: "https://archive.org/download/basthoora-4/basthoora-4-2018.pdf" },
  { title: "ބަސްތޫރަ 5", sub: "Basthoora 5 (April 2018): new Dhivehi words for modern terms", lic: LIC_DBA, cat: "Basthoora", size: 3028075,
    page: "https://archive.org/details/basthoora-5-2018",
    pdf: "https://archive.org/download/basthoora-5-2018/basthoora-5-2018.pdf" },
  { title: "ބަސްތޫރަ 6", sub: "Basthoora 6 (February 2019): new Dhivehi words for modern terms", lic: LIC_DBA, cat: "Basthoora", size: 1477654,
    page: "https://archive.org/details/basthoora-6-2019",
    pdf: "https://archive.org/download/basthoora-6-2019/basthoora-6-2019.pdf" },
  { title: "ކީރިތި ޤުރުއާނުގެ މާނައިގެ ދިވެހި ތަރުޖަމާ", sub: "The meaning of the Holy Quran in Dhivehi · Islamic Foundation of Maldives", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 28216323,
    page: "https://archive.org/details/Keerithi-Quranuge-maanaige-dhivehi-tharujamaa",
    pdf: "https://archive.org/download/Keerithi-Quranuge-maanaige-dhivehi-tharujamaa/Quran_tharujama.pdf" },
  { title: "Thauleemu Dhiyaanaith", sub: "Religious education (1944) · Mohamed Jameel Didi", lic: "Public domain", cat: "Religious", size: 7181380,
    page: "https://archive.org/details/religious-education-thauleemu-dhiyaanaith",
    pdf: "https://archive.org/download/religious-education-thauleemu-dhiyaanaith/Religious%20Education%20%28Thauleemu%20Dhiyaanaith%29.pdf" },
  { title: "ހަލާކުކުރެއްވި އުންމަތްތަކުގެ ވާހަކަ", sub: "Halaaku kurehvi ummaih thakuge vaahaka: stories of the nations that were destroyed", lic: "Public domain (CC0)", cat: "Religious", size: 4695726,
    page: "https://archive.org/details/halaaku-kurehvi-ummaih-thakuge-vaahaka",
    pdf: "https://archive.org/download/halaaku-kurehvi-ummaih-thakuge-vaahaka/Halaaku%20kurehvi%20ummaih%20thakuge%20vaahaka_text.pdf" },
  { title: "ކިތާބުއްޞިޔާމް", sub: "Kitaabu al-Siyaam: fasting · Sheikh Mohamed Ibrahim, Naifaru", lic: "CC BY-NC-ND 4.0", cat: "Religious", size: 2504208,
    page: "https://archive.org/details/kitaabualsiyaam_201805",
    pdf: "https://archive.org/download/kitaabualsiyaam_201805/kitaabualsiyaam.pdf" },
  { title: "ކުތުބުއްސިއްތާއަށް މަގެއް", sub: "Kutubussithah ah Mageh: a guide to the six books of hadith · Mohamed Sinan", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 1364571,
    page: "https://archive.org/details/kutubussithah",
    pdf: "https://archive.org/download/kutubussithah/kutubussithah.pdf" },
  { title: "ހިދާޔަތުގެ މަގުވަނީ ރިސާލަތުގައެވެ", sub: "Hidhaayaiythuge maguvanee risaalaiythugaeve: from Ibn Taymiyyah's Majmoo' al-Fataawa, in Dhivehi", lic: "Public domain", cat: "Religious", size: 1387503,
    page: "https://archive.org/details/hidhaayai_risaalai",
    pdf: "https://archive.org/download/hidhaayai_risaalai/final_%DE%80%DE%A8%DE%8B%DE%A7%DE%94%DE%A6%DE%8C%DE%AA%DE%8E%DE%AC%20%DE%89%DE%A6%DE%8E%DE%AA%DE%88%DE%A6%DE%82%DE%A9%20%DE%83%DE%A8%DE%90%DE%A7%DE%8D%DE%A6%DE%8C%DE%AA%DE%8E%DE%A6%DE%87%DE%AC%DE%88%DE%AC.pdf" },
  { title: "Fithuru Zakaathuge Fiqh", sub: "A summary of the rules of Zakat al-Fitr", lic: "Public domain", cat: "Religious", size: 1318460,
    page: "https://archive.org/details/fithuru-zakaathuge-fiqh-galandhaaru",
    pdf: "https://archive.org/download/fithuru-zakaathuge-fiqh-galandhaaru/Fithuru_Zakaathuge_fiqh_Galandhaaru.pdf" },
  { title: "ދަރުމަ މަޖައްލާ", sub: "Dharuma Majallaa, December 2001 · the 27 scanned parts joined into one book (32 pages)", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 13264158,
    page: "https://archive.org/details/december-2001-001",
    pdf: "https://huxsiraj-gif.github.io/story-shelf/books/dharuma-majallaa-2001-12.pdf" },
  { title: "Heyobas", sub: "Dua book for children · Ustaadh Salmaan Rasheed · Tibyaan Publications", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 2996764,
    page: "https://archive.org/details/BookSet",
    pdf: "https://archive.org/download/BookSet/Heyobas%20-%20Dua%20Book.pdf" },
  { title: "Belief in Angels", sub: "Malaaikathunnah Eemaan Vun, for children · Tibyaan Publications", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 834848,
    page: "https://archive.org/details/BookSet",
    pdf: "https://archive.org/download/BookSet/Belief%20in%20Angels.pdf" },
  { title: "Seerah Book for Children", sub: "The life of the Prophet (peace be upon him), for children · Tibyaan Publications", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 696433,
    page: "https://archive.org/details/BookSet",
    pdf: "https://archive.org/download/BookSet/Seerah%20Book%20for%20Children.pdf" },
  { title: "Hadeeth Book for Children", sub: "Hadith for children · Tibyaan Publications", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 855736,
    page: "https://archive.org/details/BookSet",
    pdf: "https://archive.org/download/BookSet/Hadeeth%20Book%20for%20Children.pdf" },
  { title: "Children Ramadaan Book", sub: "Ramadan for children · Tibyaan Publications", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 1779909,
    page: "https://archive.org/details/BookSet",
    pdf: "https://archive.org/download/BookSet/Children%20Ramadaan%20Book.pdf" },
  { title: "Aqeedah Book for Children", sub: "Belief, for children · Tibyaan Publications", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 3561247,
    page: "https://archive.org/details/BookSet",
    pdf: "https://archive.org/download/BookSet/Aqeedah%20Book%20for%20Children.pdf" },
  { title: "Wudoo Kuraane Goi", sub: "How to do wudu · Tibyaan Publications", lic: "CC BY-NC-ND 3.0", cat: "Religious", size: 1657680,
    page: "https://archive.org/details/BookSet",
    pdf: "https://archive.org/download/BookSet/WudooKuraaneGoi.pdf" },
  { title: "Kokkoge Alif Ba (Book 1)", sub: "For children: the Arabic letters, in Dhivehi · Haamiim Ali", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 3795571,
    page: "https://archive.org/details/kokkoge-alifba-book1",
    pdf: "https://archive.org/download/kokkoge-alifba-book1/Kokkoge_Alif_Ba_One.pdf" },
  { title: "Alifubaa Masahkathu Karudhaas", sub: "Arabic letters practice book (level 1, book 1) · Arabi Bas Kiyavamaa", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 2677336,
    page: "https://archive.org/details/alifubaa-masahkathu-karudhaas-maruhalaa-1-ehvana-foiy",
    pdf: "https://archive.org/download/alifubaa-masahkathu-karudhaas-maruhalaa-1-ehvana-foiy/alifubaa-masahkathu-karudhaas-maruhalaa-1-ehvana-foiy.pdf" },
  { title: "Alifuba Reethikoh Liyamaa (1)", sub: "Writing the Arabic letters neatly · Arabi Bas Kiyavamaa", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 1874653,
    page: "https://archive.org/details/alifuba_reethikoh_liyamaa_book_1",
    pdf: "https://archive.org/download/alifuba_reethikoh_liyamaa_book_1/alifuba_reethikoh_liyamaa_book_1.pdf" },
  { title: "Arabi Bas Kiyavamaa 1", sub: "Learning Arabic, in Dhivehi · Arabi Bas Kiyavamaa team", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 3873662,
    page: "https://archive.org/details/arabi-bas-kiyavamaa-foiy-bai",
    pdf: "https://archive.org/download/arabi-bas-kiyavamaa-foiy-bai/arabi-bas-kiyavamaa-1-vana-bai-book-1.pdf" },
  { title: "Arabi Bas Kiyavamaa 2 (part 1)", sub: "Learning Arabic, in Dhivehi · Arabi Bas Kiyavamaa team", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 11646471,
    page: "https://archive.org/details/arabi-bas-kiyavamaa-foiy-bai",
    pdf: "https://archive.org/download/arabi-bas-kiyavamaa-foiy-bai/arabi-bas-kiyavamaa-2-vana-bai-book-1-2.pdf" },
  { title: "Arabi Bas Kiyavamaa 2 (part 2)", sub: "Learning Arabic, in Dhivehi · Arabi Bas Kiyavamaa team", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 15462493,
    page: "https://archive.org/details/arabi-bas-kiyavamaa-foiy-bai",
    pdf: "https://archive.org/download/arabi-bas-kiyavamaa-foiy-bai/arabi-bas-kiyavamaa-2-vana-bai-book-2-2.pdf" },
  { title: "Arabi Bas Kiyavamaa 3", sub: "Learning Arabic, in Dhivehi · Arabi Bas Kiyavamaa team", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 3763563,
    page: "https://archive.org/details/arabi-bas-kiyavamaa-foiy-bai",
    pdf: "https://archive.org/download/arabi-bas-kiyavamaa-foiy-bai/arabi-bas-kiyavamaa-3-vana-bai-book-3.pdf" },
  { title: "Arabi Bas Kiyavamaa 4", sub: "Learning Arabic, in Dhivehi · Arabi Bas Kiyavamaa team", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 3681123,
    page: "https://archive.org/details/arabi-bas-kiyavamaa-foiy-bai",
    pdf: "https://archive.org/download/arabi-bas-kiyavamaa-foiy-bai/arabi-bas-kiyavamaa-4-vana-bai-book-4.pdf" },
  { title: "Arabi Bas Kiyavamaa 5", sub: "Learning Arabic, in Dhivehi · Arabi Bas Kiyavamaa team", lic: "CC BY-NC-ND 3.0", cat: "Learning", size: 3646389,
    page: "https://archive.org/details/arabi-bas-kiyavamaa-foiy-bai",
    pdf: "https://archive.org/download/arabi-bas-kiyavamaa-foiy-bai/arabi-bas-kiyavamaa-5-vana-bai-book-5.pdf" },
  { title: "English – Dhivehi Dictionary", sub: "Word list, English to Dhivehi", lic: "CC BY-NC-ND 3.0", cat: "Dictionaries", size: 1063257,
    page: "https://archive.org/details/maldives_dictionary",
    pdf: "https://archive.org/download/maldives_dictionary/maldives_dictionary.pdf" },
  { title: "Dhivehi Law Dictionary", sub: "Legal terms explained in Dhivehi · ހުސްނުއްސުއޫދު", lic: "CC BY-NC-ND 4.0", cat: "Dictionaries", size: 12165652,
    page: "https://archive.org/details/dhivehi-law-dictionary",
    pdf: "https://archive.org/download/dhivehi-law-dictionary/dhivehi_law_dictionary.pdf" },
  { title: "Mu'jam Lisaan", sub: "Arabic – Dhivehi dictionary · Usthaz Iyaz Naseem", lic: "CC BY-NC-ND 3.0", cat: "Dictionaries", size: 493080,
    page: "https://archive.org/details/mujam_lisan",
    pdf: "https://archive.org/download/mujam_lisan/mujam_lisan.pdf" },
  { title: "އެވޭލާ މޫސުން", sub: "Eveylaa Moosun: the old Maldivian weather calendar · Maj. (Ret.) Ahmed Naeem", lic: "CC BY-NC-ND 4.0", cat: "General", size: 2559312,
    page: "https://archive.org/details/eveylaa-moosun-maj-ret-ahmed-naeem",
    pdf: "https://archive.org/download/eveylaa-moosun-maj-ret-ahmed-naeem/Eveylaa%20Moosun%20-%20Maj%20Ret%20Ahmed%20Naeem.pdf" },
  { title: "Sihhee Hadhiyaa", sub: "Health guide · Prof. Hassan Ugail", lic: "CC BY-NC-ND 3.0", cat: "General", size: 6684256,
    page: "https://archive.org/details/sihhee-hadhiyaa",
    pdf: "https://archive.org/download/sihhee-hadhiyaa/sihhee-hadhiyaa_text.pdf" },
  // Malas: books from the Academy's predecessor, kept by the MNU library (Saruna).
  { title: "ޙުސްނީ ނުވަތަ ކެހިވެރި ލޯބި", sub: "Malas 5 (1982): Husnee nuvatha kehiveri loabi · 136 pages", lic: LIC_SARUNA, cat: "Malas", size: 13738063,
    page: "https://saruna.mnu.edu.mv/handle/123456789/15946",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/3322feae-10fd-4b3b-b3d0-13ed54fd8218/content" },
  { title: "އޮށްޓަރު III", sub: "Malas 28 (1990): Oshtaru III · 158 pages", lic: LIC_SARUNA, cat: "Malas", size: 22993407,
    page: "https://saruna.mnu.edu.mv/handle/123456789/16185",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/cbbc57c0-b122-499b-b973-f88d33490543/content" },
  { title: "ބަނޑޭރި ޙަސަންމަނިކުފާނު ހެއްދެވި އަރުމާދު ރައިވަރުގެ ދޭހަ", sub: "Malas 74 (2003): Ban'deyri H'assan manikufaanu hehdhevi arumaadhu raivaruge dheyha · 62 pages", lic: LIC_SARUNA, cat: "Malas", size: 6640706,
    page: "https://saruna.mnu.edu.mv/handle/123456789/16167",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/0aaceb98-2b7a-4a36-9385-7f85802700c6/content" },
  { title: "ޑޭޒީމާ", sub: "Malas 76 (2003): Daisymaa · 195 pages", lic: LIC_SARUNA, cat: "Malas", size: 825639,
    page: "https://saruna.mnu.edu.mv/jspui/handle/123456789/555",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/550e340e-e9da-467d-8b76-0ee93e6e1502/content" },
  // Fiction: novels and story books from the MNU library (Saruna).
  { title: "ދެ ދޫންޏާއި ރާމާމަކުނު", sub: "Dhe dhoonyaai raamaa makunu · ⁨މުޙައްމަދު ޖަމީލު⁩ · 2024 · 16 pages", lic: LIC_SARUNA, cat: "Fiction", size: 45208704,
    page: "https://saruna.mnu.edu.mv/items/d297d962-cfec-48bf-be5e-e04e90f1ac11",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/d56d3582-1f9a-41de-9291-a3fed9c34fe1/content" },
  { title: "ނިމުތު", sub: "Nimuthu · ⁨ފަތުޙުﷲ އަޙްމަދު⁩ · 2024 · 30 pages", lic: LIC_SARUNA, cat: "Fiction", size: 1188626,
    page: "https://saruna.mnu.edu.mv/items/2f00829c-bed6-421b-9c05-c9a436b555bc",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/4d7beb78-563e-43ef-8ce9-767c88244303/content" },
  { title: "ރަންދާ", sub: "Randhaa · ⁨ފަތުޙުﷲ އަޙްމަދު⁩ · 2022 · 205 pages", lic: LIC_SARUNA, cat: "Fiction", size: 1054265,
    page: "https://saruna.mnu.edu.mv/items/dab74714-3038-41e4-8efe-0df018cae08c",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/499e5716-f3e4-42e2-b4fa-0264d96276ff/content" },
  { title: "ކޮސްމޯ", sub: "Kosmo · ⁨ފަތުހުﷲ އަހްމަދު⁩ · 2022 · 30 pages", lic: LIC_SARUNA, cat: "Fiction", size: 653875,
    page: "https://saruna.mnu.edu.mv/items/f49e2225-6368-4733-8588-3891ec0f6498",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/47a81def-b138-48d3-b752-d51fea307634/content" },
  { title: "ނަސީބު", sub: "⁨ފަތުހުﷲ އަހްމަދު⁩ · 2022 · 23 pages", lic: LIC_SARUNA, cat: "Fiction", size: 495384,
    page: "https://saruna.mnu.edu.mv/items/5aecae47-6ce3-467a-a249-0a085ae8b62a",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/faad00ad-4ee8-434e-a180-45e6b92613c3/content" },
  { title: "މާޒީން ހިތި", sub: "Maazeen hithi · ⁨ފަތުޙުﷲ އަޙްމަދު⁩ · 2022 · 146 pages", lic: LIC_SARUNA, cat: "Fiction", size: 1049560,
    page: "https://saruna.mnu.edu.mv/items/7822e375-572b-4518-823b-7b1f7f1f53e6",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/87b9bbe3-77aa-4cc6-a101-38e4e5e1d80a/content" },
  { title: "ގޮތް ހުސްވެފައި", sub: "⁨ފަތުހުﷲ އަހްމަދު⁩ · 2022 · 132 pages", lic: LIC_SARUNA, cat: "Fiction", size: 817029,
    page: "https://saruna.mnu.edu.mv/items/13f98643-9ea5-4721-a158-a23bdce0e2bc",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/c9e543c2-5791-411b-938c-455420eed7f6/content" },
  { title: "ސަނީ", sub: "Sanee · ⁨ފަތުޙުﷲ އަޙްމަދު⁩ · 2021 · 266 pages", lic: LIC_SARUNA, cat: "Fiction", size: 1019958,
    page: "https://saruna.mnu.edu.mv/items/1c5e7e51-833c-4c3b-9fc4-e30ebb1571ee",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/4b9c9cea-6570-412e-8d97-9c5736bc8486/content" },
  { title: "ތޫފާން", sub: "⁨ފަތުހުﷲ އަހްމަދު⁩ · 2021 · 172 pages", lic: LIC_SARUNA, cat: "Fiction", size: 901407,
    page: "https://saruna.mnu.edu.mv/items/02775ebd-1f81-4701-a2d7-5b81a4035fe3",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/e3e3c3e3-c27d-4040-b5d1-246758a1c0cc/content" },
  { title: "ކާޝް", sub: "⁨ފަތުހުﷲ އަހްމަދު⁩ · 2021 · 371 pages", lic: LIC_SARUNA, cat: "Fiction", size: 1637424,
    page: "https://saruna.mnu.edu.mv/items/0291ab93-9472-4bff-a32e-6f1a8531e77b",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/33296b56-5a1f-44f6-aef4-7ca3d0eda188/content" },
  { title: "ޒިލާ", sub: "Zilaa · ⁨ފަތުޙުﷲ އަޙްމަދު⁩ · 2020 · 144 pages", lic: LIC_SARUNA, cat: "Fiction", size: 1290053,
    page: "https://saruna.mnu.edu.mv/items/e30448b1-725f-4292-b472-51bcce751950",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/50c04216-5b82-46be-bf67-4356888187b0/content" },
  { title: "ބައްޕަ ޖަޕާނުން ގެނައި ރޮބޮޓްއާއި އެކު އައިޝަތު ހޭދަކުރި ހަފްތާ", sub: "Bappa japanun genai robot aaieku Aishathu hedhakuri haftha · ⁨މުހައްމަދު ޖަމީލު⁩ · 2020 · 23 pages", lic: LIC_SARUNA, cat: "Fiction", size: 3127734,
    page: "https://saruna.mnu.edu.mv/items/e9ccbcf4-5dd6-4095-ae2a-c959f895dffe",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/48a2e253-00ac-4084-a1b5-960a310cc930/content" },
  { title: "ގޭގަ ތިބެމާ!", sub: "Geyga thibemaa! · NEOC partners for COVID19 response · 2020 · 11 pages", lic: LIC_SARUNA, cat: "Fiction", size: 1469853,
    page: "https://saruna.mnu.edu.mv/items/4f00d6de-4292-4915-ba75-2bbb2b836535",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/97c9d4f4-f386-41fa-beef-fea2f6f0d1e3/content" },
  { title: "އަފްޒަލް", sub: "⁨ފަތުހުﷲ އަހްމަދު⁩ · 2020 · 202 pages", lic: LIC_SARUNA, cat: "Fiction", size: 894925,
    page: "https://saruna.mnu.edu.mv/items/a374e1e7-a4dc-48ed-ba57-93b24633aa27",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/c32f55f9-bcc1-4cb2-8bf6-b2f813bbe929/content" },
  { title: "ފަޅިކޭތަ", sub: "⁨ފަތުހުﷲ އަހްމަދު⁩ · 2020 · 88 pages", lic: LIC_SARUNA, cat: "Fiction", size: 551503,
    page: "https://saruna.mnu.edu.mv/items/8c29c245-03f9-491b-b530-e3d6bee5958c",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/867632ad-8960-4fb1-987b-344fee7acf62/content" },
  { title: "ކޯވިޑް 19", sub: "Covid 19 · NEOC partners for COVID19 response · 2020 · 29 pages", lic: LIC_SARUNA, cat: "Fiction", size: 3133231,
    page: "https://saruna.mnu.edu.mv/items/87173eec-0c11-4b27-a26d-93cd9301f890",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/98d5096e-7aa4-4640-9a31-cfa371c939ef/content" },
  { title: "އުއްމީދު", sub: "U'meedhu · ⁨ފަތުޙުﷲ އަޙްމަދު⁩ · 2020 · 23 pages", lic: LIC_SARUNA, cat: "Fiction", size: 339890,
    page: "https://saruna.mnu.edu.mv/items/682fec01-f448-4025-b3d9-97ef625b5804",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/92973051-97fa-46d4-bf9f-6a4089db38e6/content" },
  { title: "ވީ ގޮތް", sub: "Vee goiy · ⁨ޙަސަން ޝާކިރު މުޙައްމަދު⁩ · 2019 · 63 pages", lic: LIC_SARUNA, cat: "Fiction", size: 398431,
    page: "https://saruna.mnu.edu.mv/items/407af03c-a976-4d54-a5e5-83b0fca02a0d",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/6c73b10a-ccee-4914-bf67-1162f657a810/content" },
  { title: "ދެ ދޫންޏާއި ރާމާމަކުނު", sub: "Dhe dhoongnaai raamaamakunu · ⁨މުޙައްމަދު ޖަމީލު⁩ · 2019 · 14 pages", lic: LIC_SARUNA, cat: "Fiction", size: 3853920,
    page: "https://saruna.mnu.edu.mv/items/13779825-a073-48e1-aafa-01816e66d55e",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/488597e8-9a68-4e61-b901-ff269312c167/content" },
  { title: "ފުރާވަރަށްއަރާ އުމުރުފުރައިގެ ރަހުމަތްތެރިން/އެކުވެރިންގެ ނުފޫޒް", sub: "furaavarah araa umurufuraige rahmaiytherin/ekuveringe nufooz. · ⁨ފާތިމަތު ޝެހެޒިނީ, ފާތިމަތު ޝެހެޒިނީ⁩ · 2014 · 3 pages", lic: LIC_SARUNA, cat: "Fiction", size: 83053,
    page: "https://saruna.mnu.edu.mv/items/570c6639-2e4b-41bc-84c4-9ec27273f53d",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/10935577-2c5e-45bd-abc3-69cc1c15cd05/content" },
  { title: "Dhon Hiyala and Ali Fulhu : by Abdullah Sadiq", sub: "⁨ފަރީޝާ އަބްދުﷲ (ތަރުޖަމާކުރީ)، މައިކަލް އޮޝީއާ (ތަރުޖަމާކުރީ)⁩ · 2004 · 131 pages", lic: LIC_SARUNA, cat: "Fiction", size: 3145589,
    page: "https://saruna.mnu.edu.mv/items/873e571b-d7e3-40f4-a576-988a0af2cd45",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/b8f9aa99-82ed-43a9-a11c-7bf1476eb8c8/content" },
  { title: "މަކަރު", sub: "Makaru · ⁨އަންވަރު އިބްރާހީމް⁩ · 2000 · 7 pages", lic: LIC_SARUNA, cat: "Fiction", size: 776398,
    page: "https://saruna.mnu.edu.mv/items/d070c55e-b798-496a-8c9c-d2ed25f82eb0",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/5fd5a235-1359-49cc-96b1-43600713d6cf/content" },
  { title: "އިންތިޒާރުގައި", sub: "Inthizaarugai · ⁨އަންވަރު އިބްރާހީމް⁩ · 2000 · 5 pages", lic: LIC_SARUNA, cat: "Fiction", size: 814316,
    page: "https://saruna.mnu.edu.mv/items/fa52a98a-460d-41ac-a97b-b4806b76105e",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/7e22299e-1667-459c-914a-8bc767e69cb9/content" },
  { title: "ޝައްކު", sub: "Shakku · ⁨އަންވަރު އިބްރާހީމް⁩ · 2000 · 10 pages", lic: LIC_SARUNA, cat: "Fiction", size: 812399,
    page: "https://saruna.mnu.edu.mv/items/fbff1c41-6d19-4b0e-8c8c-23efb97238d8",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/62a2f775-3de0-476e-8390-5b1f2184d97b/content" },
  { title: "ހަގީގަތް", sub: "Haqeegaiy · ⁨އަންވަރު އިބްރާހީމް⁩ · 2000 · 10 pages", lic: LIC_SARUNA, cat: "Fiction", size: 849535,
    page: "https://saruna.mnu.edu.mv/items/45aaafab-d26c-4bd1-8f74-f08c9c4e2aea",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/12eeaa8b-ffb6-4b7a-b361-52213ce1437d/content" },
  { title: "ސިޓީއަކުން ފެނުޖެހުނު ހަތަރު އުދަރެސް", sub: "Sitee akun fenu jehunu hatharu udhares · ⁨އަންވަރު އިބްރާހީމް⁩ · 2000 · 10 pages", lic: LIC_SARUNA, cat: "Fiction", size: 804175,
    page: "https://saruna.mnu.edu.mv/items/6ff84800-0594-41ed-a5b7-5e1c1cd2d112",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/42112d9c-0f8e-4ad8-9114-4c0c1937228e/content" },
  { title: "ޖަޒުބާތު", sub: "Jazubaathu · ⁨އާމިނަތު ފާއިޒާ⁩ · 1997 · 63 pages", lic: LIC_SARUNA, cat: "Fiction", size: 344945,
    page: "https://saruna.mnu.edu.mv/items/3bb45871-f79c-40a7-ab9d-210141344a6a",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/76949bec-6e4a-485f-8759-9098e92d4cac/content" },
  { title: "ޕޯރޝިއާ - ފްރެންކްހާރޓް", sub: "Porshia - Frenkheart · ⁨އާމިނަތު ފާއިޒާ⁩ · 1988 · 11 pages", lic: LIC_SARUNA, cat: "Fiction", size: 100241,
    page: "https://saruna.mnu.edu.mv/items/0d58fe49-aa31-4b03-8921-30382a7da1a4",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/cdb27104-dca0-440e-a3a4-11c1f34261d0/content" },
  { title: "މަންމަ", sub: "Mamma · ⁨އިބްރާހީމް ނަޢީމް⁩ · 1980 · 95 pages", lic: LIC_SARUNA, cat: "Fiction", size: 32624798,
    page: "https://saruna.mnu.edu.mv/items/ace3cca4-9fd5-453b-b810-88346f001131",
    pdf: "https://saruna.mnu.edu.mv/server/api/core/bitstreams/1448b036-559f-4caa-8fc4-fce553731af5/content" },
  // E-books from Ilm.mv (Illuminate Laamu Movement). The PDFs are on their Google Drive.
  { title: "Alivoh", sub: "11 pages", lic: LIC_ILM, cat: "Religious", size: 2193540,
    page: "https://drive.google.com/file/d/1KO_NON0_F0a_N_nttEHneRd2efFMNpy0/view",
    pdf: "https://drive.usercontent.google.com/download?id=1KO_NON0_F0a_N_nttEHneRd2efFMNpy0&export=download&confirm=t" },
  { title: "މުޞީބާތްތަކާއި އިމްތިޙާންތަކުގެ 17 ފައިދާ", sub: "14 pages", lic: LIC_ILM, cat: "Religious", size: 1896905,
    page: "https://drive.google.com/file/d/1TF-t-zvlPJ3RUI-ybM0uD72ABhPCYw2g/view",
    pdf: "https://drive.usercontent.google.com/download?id=1TF-t-zvlPJ3RUI-ybM0uD72ABhPCYw2g&export=download&confirm=t" },
  { title: "މުހިއްމު 505", sub: "47 pages", lic: LIC_ILM, cat: "Religious", size: 1099844,
    page: "https://drive.google.com/file/d/17DfDpCZ6gSON2tbFQeg-H2UHBOp--0GX/view",
    pdf: "https://drive.usercontent.google.com/download?id=17DfDpCZ6gSON2tbFQeg-H2UHBOp--0GX&export=download&confirm=t" },
  { title: "Vithuri aa Gulhey 40 Suvaalaai Javaabu", sub: "32 pages", lic: LIC_ILM, cat: "Religious", size: 726344,
    page: "https://drive.google.com/file/d/1zuOE2eAVy9FD0Yk-3sQKtpvpGgHSa9Xi/view",
    pdf: "https://drive.usercontent.google.com/download?id=1zuOE2eAVy9FD0Yk-3sQKtpvpGgHSa9Xi&export=download&confirm=t" },
  { title: "Usool al-Thalaatha", sub: "42 pages", lic: LIC_ILM, cat: "Religious", size: 1866133,
    page: "https://drive.google.com/file/d/1anM9TqkClyvVkBW6ViXVrBmX5IJebZeK/view",
    pdf: "https://drive.usercontent.google.com/download?id=1anM9TqkClyvVkBW6ViXVrBmX5IJebZeK&export=download&confirm=t" },
  { title: "Surathul Faathiha ge Thafseeru", sub: "30 pages", lic: LIC_ILM, cat: "Religious", size: 4224549,
    page: "https://drive.google.com/file/d/1bc_ujux1c3RrZYE67oi8o3JfcSyc73aq/view",
    pdf: "https://drive.usercontent.google.com/download?id=1bc_ujux1c3RrZYE67oi8o3JfcSyc73aq&export=download&confirm=t" },
  { title: "Surathul Kahf ge Thafseeru", sub: "106 pages", lic: LIC_ILM, cat: "Religious", size: 8726426,
    page: "https://drive.google.com/file/d/1eJ6chpVjFDn4kloQaLWy-zT04NgsVxfO/view",
    pdf: "https://drive.usercontent.google.com/download?id=1eJ6chpVjFDn4kloQaLWy-zT04NgsVxfO&export=download&confirm=t" },
  { title: "Roadha Mahaai Roajja", sub: "56 pages", lic: LIC_ILM, cat: "Religious", size: 33401637,
    page: "https://drive.google.com/file/d/1Oa563FKAuRk63jO0jsB_DmCjQi2DePzJ/view",
    pdf: "https://drive.usercontent.google.com/download?id=1Oa563FKAuRk63jO0jsB_DmCjQi2DePzJ&export=download&confirm=t" },
  { title: "Roadhaiga Sunnaiy Vegenvaa Baeh Kankan", sub: "12 pages", lic: LIC_ILM, cat: "Religious", size: 4251728,
    page: "https://drive.google.com/file/d/1LHF4VSCcf_PJNBbRQS6mDkheaWEayHbC/view",
    pdf: "https://drive.usercontent.google.com/download?id=1LHF4VSCcf_PJNBbRQS6mDkheaWEayHbC&export=download&confirm=t" },
  { title: "Quran 80%", sub: "49 pages", lic: LIC_ILM, cat: "Religious", size: 1828623,
    page: "https://drive.google.com/file/d/1jVbBDfEhHn_sQvqr9qJXj_hiI8khAF3Y/view",
    pdf: "https://drive.usercontent.google.com/download?id=1jVbBDfEhHn_sQvqr9qJXj_hiI8khAF3Y&export=download&confirm=t" },
  { title: "Museebaaithakun Rakkatheri Vumah Foiy", sub: "14 pages", lic: LIC_ILM, cat: "Religious", size: 763036,
    page: "https://drive.google.com/file/d/1BEaiBBRxQjByZg77JUFcxAZis8P4b5KU/view",
    pdf: "https://drive.usercontent.google.com/download?id=1BEaiBBRxQjByZg77JUFcxAZis8P4b5KU&export=download&confirm=t" },
  { title: "Kithaabu al-Salaath", sub: "313 pages", lic: LIC_ILM, cat: "Religious", size: 3328434,
    page: "https://drive.google.com/file/d/1r-wqzN2Y_r2YPfL3TCGi_mRDoP0pHf-y/view",
    pdf: "https://drive.usercontent.google.com/download?id=1r-wqzN2Y_r2YPfL3TCGi_mRDoP0pHf-y&export=download&confirm=t" },
  { title: "Kithaabu al-Thahaara", sub: "109 pages", lic: LIC_ILM, cat: "Religious", size: 1138825,
    page: "https://drive.google.com/file/d/1XFD3Dq8ivOmUdFvZW7adepwBirBmUbYV/view",
    pdf: "https://drive.usercontent.google.com/download?id=1XFD3Dq8ivOmUdFvZW7adepwBirBmUbYV&export=download&confirm=t" },
  { title: "Imthihaan", sub: "37 pages", lic: LIC_ILM, cat: "Religious", size: 3891855,
    page: "https://drive.google.com/file/d/14USbCldpon3DU9WpX4-UmEv9Kc-UYhdg/view",
    pdf: "https://drive.usercontent.google.com/download?id=14USbCldpon3DU9WpX4-UmEv9Kc-UYhdg&export=download&confirm=t" },
  { title: "Hatharu Qavaaidh", sub: "13 pages", lic: LIC_ILM, cat: "Religious", size: 1986497,
    page: "https://drive.google.com/file/d/1xd9L98NKBroDvz98PwiQwg426iZpQtd6/view",
    pdf: "https://drive.usercontent.google.com/download?id=1xd9L98NKBroDvz98PwiQwg426iZpQtd6&export=download&confirm=t" },
  { title: "Hajju Dhuvahu Kurumah Hovaalevifaivaa Dhuaathah", sub: "28 pages", lic: LIC_ILM, cat: "Religious", size: 508093,
    page: "https://drive.google.com/file/d/1EnoLL2qaCfu6IrXYzsX11AyNjN7Uqx30/view",
    pdf: "https://drive.usercontent.google.com/download?id=1EnoLL2qaCfu6IrXYzsX11AyNjN7Uqx30&export=download&confirm=t" },
  { title: "Hajjaai Umrah Kuraane Goi", sub: "50 pages", lic: LIC_ILM, cat: "Religious", size: 19487312,
    page: "https://drive.google.com/file/d/1gZilvqWm1Bo4JwptKxvG3Hn_Xf_STHWO/view",
    pdf: "https://drive.usercontent.google.com/download?id=1gZilvqWm1Bo4JwptKxvG3Hn_Xf_STHWO&export=download&confirm=t" },
  { title: "Farudhu Namaadhuge Fahugai Kiyaa Zikuruthah", sub: "14 pages", lic: LIC_ILM, cat: "Religious", size: 2894830,
    page: "https://drive.google.com/file/d/15JwlPOzcN8A4VGeDlZ0nWnC1lK5laDbc/view",
    pdf: "https://drive.usercontent.google.com/download?id=15JwlPOzcN8A4VGeDlZ0nWnC1lK5laDbc&export=download&confirm=t" },
  { title: "29 Dhuaa", sub: "37 pages", lic: LIC_ILM, cat: "Religious", size: 5160255,
    page: "https://drive.google.com/file/d/118Ze-YCrkXHItyzp0d53BN4w2If0QRlv/view",
    pdf: "https://drive.usercontent.google.com/download?id=118Ze-YCrkXHItyzp0d53BN4w2If0QRlv&export=download&confirm=t" },
  { title: "Eemaankan", sub: "35 pages", lic: LIC_ILM, cat: "Religious", size: 1712083,
    page: "https://drive.google.com/file/d/1ZAxTDXdtVwnKYzy-KpHcDQLQaCDac03U/view",
    pdf: "https://drive.usercontent.google.com/download?id=1ZAxTDXdtVwnKYzy-KpHcDQLQaCDac03U&export=download&confirm=t" },
  { title: "Dhathi Undhagoo Vaguthuthakugai", sub: "20 pages", lic: LIC_ILM, cat: "Religious", size: 870321,
    page: "https://drive.google.com/file/d/1RbUXa5QdbItiW3K8K61YLYJ4j6A2ZKeF/view",
    pdf: "https://drive.usercontent.google.com/download?id=1RbUXa5QdbItiW3K8K61YLYJ4j6A2ZKeF&export=download&confirm=t" },
  { title: "Covid-19 fadha vabaathakaa gulhun huri baeh fiqhee mas'alathah", sub: "51 pages", lic: LIC_ILM, cat: "Religious", size: 4265319,
    page: "https://drive.google.com/file/d/1nZW8k0sgyO4D4nk6kK6vcKoCo_oOjKJL/view",
    pdf: "https://drive.usercontent.google.com/download?id=1nZW8k0sgyO4D4nk6kK6vcKoCo_oOjKJL&export=download&confirm=t" },
  { title: "Bid'a and misguidance", sub: "50 pages", lic: LIC_ILM, cat: "Religious", size: 1081745,
    page: "https://drive.google.com/file/d/1Jh2meMMa5Gbij3ZpHR3AUX3SotZT8fXS/view",
    pdf: "https://drive.usercontent.google.com/download?id=1Jh2meMMa5Gbij3ZpHR3AUX3SotZT8fXS&export=download&confirm=t" },
  { title: "Kithaabu al-Thauheedh", sub: "239 pages (B-005)", lic: LIC_ILM, cat: "Religious", size: 2938718,
    page: "https://drive.google.com/file/d/1THzdJyo52yZU-nx-3j5Q_XP-FJMDCzKa/view",
    pdf: "https://drive.usercontent.google.com/download?id=1THzdJyo52yZU-nx-3j5Q_XP-FJMDCzKa&export=download&confirm=t" },
  { title: "Thauheedhuge Khulaasaa", sub: "155 pages · Al Asr B04", lic: LIC_ILM, cat: "Religious", size: 8789345,
    page: "https://drive.google.com/file/d/1nVFfbajEARLxCdPzY44isvboS1YWxzxI/view",
    pdf: "https://drive.usercontent.google.com/download?id=1nVFfbajEARLxCdPzY44isvboS1YWxzxI&export=download&confirm=t" },
  { title: "Roadhaige Hukumthah", sub: "168 pages · Al Asr B03", lic: LIC_ILM, cat: "Religious", size: 6387548,
    page: "https://drive.google.com/file/d/132z67qBMxHCIY42eENRDeNhoz3z41Wgm/view",
    pdf: "https://drive.usercontent.google.com/download?id=132z67qBMxHCIY42eENRDeNhoz3z41Wgm&export=download&confirm=t" },
  { title: "Hisnul Muslim", sub: "160 pages · Sheikh Mohamed Ibrahim · Al Asr B02", lic: LIC_ILM, cat: "Religious", size: 5836142,
    page: "https://drive.google.com/file/d/1evW0B__ncldTA1hI40wM57-ouWHb39A6/view",
    pdf: "https://drive.usercontent.google.com/download?id=1evW0B__ncldTA1hI40wM57-ouWHb39A6&export=download&confirm=t" },
  { title: "Quran ge Dhuaa", sub: "41 pages · Al Asr B01", lic: LIC_ILM, cat: "Religious", size: 6811606,
    page: "https://drive.google.com/file/d/11MnyZND-ppOJ9oLGtTV-woW7IKd2hgUy/view",
    pdf: "https://drive.usercontent.google.com/download?id=11MnyZND-ppOJ9oLGtTV-woW7IKd2hgUy&export=download&confirm=t" },
  { title: "Allahge Rivethi Ismufulhuthah", sub: "116 pages", lic: LIC_ILM, cat: "Religious", size: 9507945,
    page: "https://drive.google.com/file/d/1JOSOMPoy6hltIJjfvhWHeeO12Yuuf9cQ/view",
    pdf: "https://drive.usercontent.google.com/download?id=1JOSOMPoy6hltIJjfvhWHeeO12Yuuf9cQ&export=download&confirm=t" },
  { title: "Kureege Beykalunnaa Mihaaruge Beykalun Medhugai Thumbulhi", sub: "55 pages · Al Asr", lic: LIC_ILM, cat: "Religious", size: 1145560,
    page: "https://drive.google.com/file/d/1k1Li4PQloWtsjHtswAhpJLylVnh00R1N/view",
    pdf: "https://drive.usercontent.google.com/download?id=1k1Li4PQloWtsjHtswAhpJLylVnh00R1N&export=download&confirm=t" },
  { title: "Akhlaaq", sub: "10 pages", lic: LIC_ILM, cat: "Religious", size: 792115,
    page: "https://drive.google.com/file/d/1SCjAdWtL-Tj100Kv-I2sEu926fIUAtLt/view",
    pdf: "https://drive.usercontent.google.com/download?id=1SCjAdWtL-Tj100Kv-I2sEu926fIUAtLt&export=download&confirm=t" },
  { title: "50 ދުޢާ", sub: "35 pages", lic: LIC_ILM, cat: "Religious", size: 736666,
    page: "https://drive.google.com/file/d/1ZyV2gtWd00fvLmv5X0IxlZisIk55V0i9/view",
    pdf: "https://drive.usercontent.google.com/download?id=1ZyV2gtWd00fvLmv5X0IxlZisIk55V0i9&export=download&confirm=t" },
  { title: "44 Benefits of the 10 Days of Dhul Hijjah", sub: "30 pages", lic: LIC_ILM, cat: "Religious", size: 1007767,
    page: "https://drive.google.com/file/d/1wQK6pX7E2ZMKuCjUd1KeN1E5bTUudHKw/view",
    pdf: "https://drive.usercontent.google.com/download?id=1wQK6pX7E2ZMKuCjUd1KeN1E5bTUudHKw&export=download&confirm=t" },
  { title: "Roadhaa Gulhey 6 Suvaalaai Javaabu", sub: "14 pages", lic: LIC_ILM, cat: "Religious", size: 1726014,
    page: "https://drive.google.com/file/d/1qni4HEmCM_oWyCsFrb9UUA0eHiFeaVOl/view",
    pdf: "https://drive.usercontent.google.com/download?id=1qni4HEmCM_oWyCsFrb9UUA0eHiFeaVOl&export=download&confirm=t" },
  // Classic Dhivehi stories, history and language books from "Dhivehi books by Vigani" on the Internet Archive.
  { title: "Dhon Hiyala aai Alifulhu", sub: "102 pages", lic: LIC_VIGANI, cat: "Classics", size: 2155697,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhohiyalaAaiAlifulhu_text.pdf" },
  { title: "Ishgee Bali", sub: "14 pages", lic: LIC_VIGANI, cat: "Classics", size: 2709027,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/IshgyBali.pdf" },
  { title: "Numaanu va Maryam", sub: "164 pages", lic: LIC_VIGANI, cat: "Classics", size: 4045849,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/NumaanuVaMaryam_text.pdf" },
  { title: "Rivaayathu Moosa va Zuleykha", sub: "73 pages", lic: LIC_VIGANI, cat: "Classics", size: 2148725,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/RivaayathuMoosaVaZuleykha_text.pdf" },
  { title: "Shaikh Zubair", sub: "214 pages", lic: LIC_VIGANI, cat: "Classics", size: 2494201,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/ShaikhZubair_text.pdf" },
  { title: "Kanzul Adhabu", sub: "190 pages", lic: LIC_VIGANI, cat: "Classics", size: 2693213,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/KanzulAdhabu_text.pdf" },
  { title: "Vaahaka Dhekkun-therikan", sub: "248 pages", lic: LIC_VIGANI, cat: "Classics", size: 3207213,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/Vaahakadekkunterikan_text.pdf" },
  { title: "Giyaamathu Naamaa", sub: "26 pages", lic: LIC_VIGANI, cat: "Classics", size: 510146,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/GiyaamathuNaamaa_text.pdf" },
  { title: "Dhonbandaarain", sub: "2 pages", lic: LIC_VIGANI, cat: "Classics", size: 125633,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/Dhonbandaarain.pdf" },
  { title: "Ibn Bathootha Dhivehi Raajjeygai", sub: "193 pages", lic: LIC_VIGANI, cat: "History", size: 4595475,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/IbnBathoothaDhivehiRaajjeygai_text.pdf" },
  { title: "Thiladhunmathee Dhathuruge Handhaan", sub: "35 pages", lic: LIC_VIGANI, cat: "History", size: 755975,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/ThiladhunmathyDhathurugeHandhaan_text.pdf" },
  { title: "Ali Rasgefaanu", sub: "2 pages", lic: LIC_VIGANI, cat: "History", size: 184683,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/AliRasgefaanu.pdf" },
  { title: "Bodu Thakurufaanu", sub: "4 pages", lic: LIC_VIGANI, cat: "History", size: 260939,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/BoduThakurufaanu.pdf" },
  { title: "Mohamed Thakurufaanu", sub: "2 pages", lic: LIC_VIGANI, cat: "History", size: 98217,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/MohamedThakurufaanu.pdf" },
  { title: "Dharumavantha Rasgefaanu", sub: "3 pages", lic: LIC_VIGANI, cat: "History", size: 114223,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DharumavanthaRasgefaanu.pdf" },
  { title: "Sultan Ghiyaasuddin", sub: "28 pages", lic: LIC_VIGANI, cat: "History", size: 1226582,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/Ghiyaasuddin.pdf" },
  { title: "Dhanbidhoo Lhoamaafaanu", sub: "41 pages", lic: LIC_VIGANI, cat: "History", size: 1629811,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhanbidhooLoamaafaanu.pdf" },
  { title: "Dhivehi Adheebun 1", sub: "40 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 989820,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhivehiAdheebun1_text.pdf" },
  { title: "Dhivehi Adheebun 2", sub: "37 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 1203111,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhivehiAdheebun2_text.pdf" },
  { title: "Dhivehi Adheebun 3", sub: "40 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 2004933,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhivehiAdheebun3_text.pdf" },
  { title: "Dhivehi Adheebun 4", sub: "47 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 1665698,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhivehiAdheebun4_text.pdf" },
  { title: "Dhivehi Akuru", sub: "31 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 862930,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhivehiAkuru_text.pdf" },
  { title: "Dhivehi Bas", sub: "24 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 641235,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhivehiBas_text.pdf" },
  { title: "Bahuge Hama Foiy", sub: "166 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 2469712,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/BahugeHamaFoiy_text.pdf" },
  { title: "Dhivehi Bas Dhivehi Kurun", sub: "73 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 1663653,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhiveibasDhivehikurun_text.pdf" },
  { title: "Dhivehi Bahaa Behey Baeh Suvaalu", sub: "4 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 300945,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/DhivehibahaaBeheyBaehSuvaalu.pdf" },
  { title: "A General Overview of the Dhivehi Language", sub: "80 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 11752055,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/GeneralOverviewOfDhivehiLanguage.pdf" },
  { title: "Liyuntheringe Bahdhalhuvun 2000", sub: "162 pages", lic: LIC_VIGANI, cat: "Dhivehi language", size: 6243439,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/LiyunteringeBahdahluvun2000.pdf" },
  { title: "Mohamed ibn Abdullah ﷺ", sub: "2 pages", lic: LIC_VIGANI, cat: "Religious", size: 96277,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/MohamedIbnAbdullah.pdf" },
  { title: "Umrah ge Arkaan Adhaa Kuraane Goi", sub: "37 pages", lic: LIC_VIGANI, cat: "Religious", size: 461201,
    page: "https://archive.org/details/DhivehiBooksByVigani",
    pdf: "https://archive.org/download/DhivehiBooksByVigani/UmurahGeAlhukanAdhaakuraaneyGoiy.pdf" },
  // Mainstream religious books in Dhivehi from the Internet Archive.
  { title: "Riyad al-Saliheen (Dhivehi translation)", sub: "1464 pages", lic: LIC_IA, cat: "Religious", size: 12344256,
    page: "https://archive.org/details/RiyadAlSaliheenDhivehiTranslation",
    pdf: "https://archive.org/download/RiyadAlSaliheenDhivehiTranslation/Riyad-al-Saliheen_Dhivehi-translation.pdf" },
  { title: "Siyarath (Dhivehi translation)", sub: "234 pages", lic: LIC_IA, cat: "Religious", size: 23125677,
    page: "https://archive.org/details/Siyarath",
    pdf: "https://archive.org/download/Siyarath/Siyarath_text.pdf" },
  { title: "Sunaamee aa Gulhifaiva Fun Hithaama", sub: "Sheikh Adam Naseem · 72 pages", lic: LIC_IA, cat: "Religious", size: 1270343,
    page: "https://archive.org/details/SunaameeAaGulhifaivaFunHithaama",
    pdf: "https://archive.org/download/SunaameeAaGulhifaivaFunHithaama/Sunaamee-aa-gulhifaiva-fun-hithaama_text.pdf" },
  // Other Dhivehi literature from the Internet Archive.
  { title: "Maldivian Poetry (Mukhtar Fahmy)", sub: "39 pages", lic: LIC_IA, cat: "Literature", size: 7606263,
    page: "https://archive.org/details/maldivianpoetrymukhtarfahmy",
    pdf: "https://archive.org/download/maldivianpoetrymukhtarfahmy/Maldivian%20Poetry%20MukhtarFahmy_text.pdf" },
  { title: "Safarunaamaa (Hussain Salahuddin)", sub: "145 pages", lic: LIC_IA, cat: "Literature", size: 2783159,
    page: "https://archive.org/details/safarunaamaa",
    pdf: "https://archive.org/download/safarunaamaa/%DE%90%DE%A6%DE%8A%DE%A6%DE%83%DE%AA%DE%82%DE%A7%DE%89%DE%A7_text.pdf" },
  { title: "Dhivehi Anhenunge Unufeyraan (Mohamed Shafiu)", sub: "101 pages", lic: LIC_IA, cat: "Literature", size: 5522190,
    page: "https://archive.org/details/DhivehiAnhenungeUnufeyraan",
    pdf: "https://archive.org/download/DhivehiAnhenungeUnufeyraan/Dhivehi-Anhenunge-Unufeyraan.pdf" },
  { title: "Maldivian Song Lyrics, Volume 1", sub: "77 pages", lic: LIC_IA, cat: "Literature", size: 2233542,
    page: "https://archive.org/details/maldiviansonglyricsvol1",
    pdf: "https://archive.org/download/maldiviansonglyricsvol1/Maldivian_songlyrics-Vol1_text.pdf" },
  { title: "Dhivehi Bahuge Hama Thah (Mohamed Rameez)", sub: "38 pages", lic: LIC_IA, cat: "Dhivehi language", size: 6925390,
    page: "https://archive.org/details/dhivehi-bahuge-hama-thah-mohamed-rameez",
    pdf: "https://archive.org/download/dhivehi-bahuge-hama-thah-mohamed-rameez/Dhivehi%20bahuge%20hama%20thah%20-%20Mohamed%20Rameez.pdf" },
  // Stories and a religious book from the Internet Archive.
  { title: "Kudakudhinge Vaahaka 1", sub: "Mohamed Shafiu · 57 pages", lic: LIC_IA, cat: "Stories", size: 3710819,
    page: "https://archive.org/details/KudakudhingeVaahaka1_759",
    pdf: "https://archive.org/download/KudakudhingeVaahaka1_759/KudakudhingeVaahaka1.pdf" },
  { title: "Ibraitheri Vaahaka 1", sub: "Mohamed Shafiu · 28 pages", lic: LIC_IA, cat: "Stories", size: 1111523,
    page: "https://archive.org/details/ibraitheri-vaahaka-1",
    pdf: "https://archive.org/download/ibraitheri-vaahaka-1/ibraitheri-vaahaka-1.pdf" },
  { title: "Ibraitheri Vaahaka 2", sub: "Mohamed Shafiu · 23 pages", lic: LIC_IA, cat: "Stories", size: 1259657,
    page: "https://archive.org/details/ibraitheri-vaahaka-2",
    pdf: "https://archive.org/download/ibraitheri-vaahaka-2/ibraitheri-vaahaka-2.pdf" },
  { title: "Uloomul Hadith", sub: "Ahmed Faruq Mohamed · 414 pages", lic: LIC_IA, cat: "Religious", size: 2718101,
    page: "https://archive.org/details/uloomul-hadith-dv-ahmed-faruq-mohamed",
    pdf: "https://archive.org/download/uloomul-hadith-dv-ahmed-faruq-mohamed/uloomul-hadith-dv-ahmed-faruq-mohamed.pdf" },
];
function renderDiscover(){ renderBooks(); }
const onlyOwner = () => `Only ${readerOf()?.ownerEmail || "the library owner"} can add stories to this library.`;

try { localStorage.removeItem("ss-news"); } catch {} // the news list was removed in 1.54

// Discover lists are in order of story name: Dhivehi names first, in alphabet order (ހ ށ ނ ރ ބ …, which is
// also Thaana's order in Unicode), then English ones A to Z. Quote marks and other signs at the start are skipped.
const nameKey = t => String(t || "").replace(/^[^\p{L}\p{N}]+/u, "");
const byName = (a, b) => {
  const x = nameKey(a), y = nameKey(b), tx = /^[\u0780-\u07BF]/.test(x), ty = /^[\u0780-\u07BF]/.test(y);
  if (tx !== ty) return tx ? -1 : 1;
  return tx ? (x < y ? -1 : x > y ? 1 : 0) : x.localeCompare(y, "en", { sensitivity: "base", numeric: true });
};
// A Discover story's button: Add, or Remove once it's on the shelf (readers of a shared library just see "On shelf").
const shelfBtn = (on, src, reader, add) => on ? (reader ? `<span class="btn ghost" aria-disabled="true">On shelf</span>` : `<button class="btn ghost" data-unshelf="${esc(src)}">Remove</button>`) : reader ? "" : add;
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-unshelf]"); if (!b || b.disabled) return;
  if (isReader()) { toast(onlyOwner()); return; }
  const s = (await all("stories")).find(x => x.src === b.dataset.unshelf); if (!s) { renderBooks(); return; }
  if (!await ask("Remove from your shelf?", `<p style="margin:0">“${esc(s.title)}” and its bookmarks will be removed. You can add it again from Discover any time.</p>`, "Remove")) return;
  b.disabled = true;
  await removeStory(s);
  toast(`“${s.title}” removed`); renderBooks(); sync();
});
// Discover's groups fold away: all start closed, and opening one closes the others.
const dsOpen = new Set();
const CHEV = '<svg class="chev" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M9 6l6 6-6 6"/></svg>';
const DS_ICONS = {
  Grammar: '<path d="M4 20l5-14h2l5 14M6.5 14h7"/><path d="M18 9v11"/>',
  Basthoora: '<path d="M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10z"/>',
  Religious: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  Learning: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c2 2 10 2 12 0v-5"/>',
  Fiction: '<path d="M12 6.5C10 5 7 4.5 3 5v13c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5z"/><path d="M12 6.5v13"/>',
  Classics: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
  Stories: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 10.5h7M8.5 13.5h4.5"/>',
  Literature: '<path d="M4 20c4-1 6-4 7-8l1-6 4-2-1 5c-1 5-5 9-11 11z"/><path d="M8 16l5-5"/>',
  History: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  "Dhivehi language": '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  Dictionaries: '<path d="M4 4h12a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2z"/><circle cx="11" cy="11" r="3"/><path d="M13.2 13.2L16 16"/>',
};
const dsIcon = c => `<span class="ico"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${DS_ICONS[c] || '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5v14z"/>'}</svg></span>`;
$("#v-discover").addEventListener("toggle", e => {
  const d = e.target; if (!d.matches?.("details[data-ds]")) return;
  if (d.open) {
    dsOpen.add(d.dataset.ds);
    document.querySelectorAll("#v-discover details[data-ds][open]").forEach(x => { if (x !== d) { x.open = false; dsOpen.delete(x.dataset.ds); } });
  } else dsOpen.delete(d.dataset.ds);
}, true);
document.querySelectorAll("#v-discover details[data-ds]").forEach(d => { d.open = false; });
async function renderBooks(){
  renderVK(); renderES(); renderLR(); renderNV(); renderFY(); renderSR(); renderIM(); renderSE();
  const have = new Set((await all("stories")).map(s => s.src).filter(Boolean)), r = isReader();
  const cats = [...new Set(FREE_BOOKS.map(b => b.cat))].filter(c => c !== "History"); // History has its own card
  $("#booksList").innerHTML = cats.map(c => {
    const list = FREE_BOOKS.map((b, i) => [b, i]).filter(([b]) => b.cat === c).sort(([p], [q]) => byName(p.title, q.title)), left = list.filter(([b]) => !have.has(b.pdf)).length;
    const on = list.length - left;
    return `<details class="grp ds" data-ds="b:${esc(c)}"${dsOpen.has("b:" + c) ? " open" : ""}><summary>${dsIcon(c)}
      <span class="ttl"><b>${esc(c)}</b><small>${list.length} ${list.length === 1 ? "book" : "books"}${on ? ` · ${on} on your shelf` : ""}</small></span>${CHEV}</summary>
      <div class="grp-body ds-body">${!r && list.length > 1 && left ? `<div class="ds-actions"><button class="btn ghost" data-bookcat="${esc(c)}">Add all ${left}</button></div>` : ""}
      <div class="list dlist">` + list.map(([b, i]) => `<div class="item book"><div class="body">
      <b dir="auto"${isDv(b.title) ? ' class="dvt"' : ' style="text-align:start"'}>${esc(b.title)}</b><span>${esc(b.sub)}<br>${esc(b.lic)} · ${fmtSize(b.size)}</span></div>
      ${shelfBtn(have.has(b.pdf), b.pdf, r, `<button class="btn" data-book="${i}">Add</button>`)}</div>`).join("") + `</div></div></details>`;
  }).join("") + (r ? `<p class="ds-small">${esc(onlyOwner())}</p>` : "");
}
// Vaahaka.com: its short stories and serials, made into PDFs and kept on this app's website.
// The list is in dict/vaahaka.json (f: file, t: title, a: writers, s: 1 for a serial, n: parts, y: year, z: bytes).
const VK_BASE = "https://huxsiraj-gif.github.io/story-shelf/books/vaahaka/", VK_CAT = "Vaahaka.com";
let VK = null, vkShow = 20, vkKind = "", vkQ = "";
// Search by title (Thaana, or typed on the phonetic keyboard in English letters) or by writer.
function storyMatch(b, q){ if (!q) return true; const t = fold(b.t), w = (b.a || "").toLowerCase(), lat = gsLatin(q); return t.toLowerCase().includes(fold(q).toLowerCase()) || t.includes(fold(toThaana(q))) || (lat && t.includes(fold(lat))) || w.includes(q.toLowerCase()); }
const ADD_BTN = (attr, v) => `<button class="btn" ${attr}="${esc(v)}">+ Add</button>`;
async function renderVK(){
  if (!VK) try { const r = await fetch("dict/vaahaka.json"); if (!r.ok) throw 0; VK = (await r.json()).sort((p, q) => byName(p.t, q.t)); }
    catch { $("#vkNote").textContent = "Couldn't load the Vaahaka.com list. Check your internet and try again."; return; }
  const r = isReader();
  const have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  if (!$("#vkKind").dataset.n) {
    const n = [VK.length, VK.filter(b => !b.s).length, VK.filter(b => b.s).length];
    $("#vkKind").querySelectorAll("button").forEach((x, i) => x.insertAdjacentHTML("beforeend", ` <small>${n[i].toLocaleString("en")}</small>`)); $("#vkKind").dataset.n = 1;
  }
  const list = VK.filter(b => (vkKind === "" || String(b.s) === vkKind) && storyMatch(b, vkQ));
  const vkOn = VK.filter(b => have.has(VK_BASE + b.f)).length;
  $("#vkSum").textContent = `${VK.length.toLocaleString("en")} short stories and serials${vkOn ? ` · ${vkOn} on your shelf` : ""}`;
  $("#vkNote").textContent = `${list.length} ${list.length === 1 ? "story" : "stories"}${r ? " · " + onlyOwner() : ""}`;
  $("#vkList").innerHTML = list.slice(0, vkShow).map(b => `<div class="item book vk"><div class="body"><b>${esc(b.t)}</b>
      <span><em class="tag">${b.s ? `Serial · ${b.n} parts` : "Short story"}</em>${esc(b.a)}${b.y ? " · " + esc(b.y) : ""} · ${fmtSize(b.z)}</span></div>
      ${shelfBtn(have.has(VK_BASE + b.f), VK_BASE + b.f, r, ADD_BTN("data-vk", b.f))}</div>`).join("");
  $("#vkMore").classList.toggle("hidden", list.length <= vkShow);
}
$("#vkKind").onclick = e => { const b = e.target.closest("button"); if (!b) return; vkKind = b.dataset.v; $("#vkKind").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); vkShow = 20; renderVK(); };
$("#vkMore").onclick = () => { vkShow += 20; renderVK(); };
let vkT; $("#vkQ").oninput = e => { clearTimeout(vkT); vkT = setTimeout(() => { vkQ = e.target.value.trim(); vkShow = 20; renderVK(); }, 200); };
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-vk]"); if (!b || b.disabled) return;
  const book = VK?.find(x => x.f === b.dataset.vk); if (!book) return;
  b.disabled = true; b.textContent = "Adding…";
  const note = document.createElement("div");
  const ok = await addFromWeb(VK_BASE + book.f, note, book.t, VK_CAT);
  toast(ok ? `“${book.t}” is on your shelf` : note.textContent || "Couldn't add that story");
  renderVK();
});
// Ilm.mv: its ibraththeri vaahaka (stories with a lesson), made into PDFs and kept on this app's website.
// The list is in dict/ilm.json (f: file, t: title, a: writer, y: year, z: bytes, p: pages), newest first.
const IM_BASE = "https://huxsiraj-gif.github.io/story-shelf/books/ilm/", IM_CAT = "Ilm.mv";
let IM = null, imShow = 20, imQ = "";
async function renderIM(){
  if (!IM) try { const r = await fetch("dict/ilm.json"); if (!r.ok) throw 0; IM = await r.json(); }
    catch { $("#imNote").textContent = "Couldn't load the Ilm.mv list. Check your internet and try again."; return; }
  const r = isReader(), have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  const list = IM.filter(b => storyMatch(b, imQ)), on = IM.filter(b => have.has(IM_BASE + b.f)).length;
  $("#imSum").textContent = `${IM.length} stories with a lesson${on ? ` · ${on} on your shelf` : ""}`;
  $("#imNote").textContent = `${list.length} ${list.length === 1 ? "story" : "stories"}${r ? " · " + onlyOwner() : ""}`;
  $("#imList").innerHTML = list.slice(0, imShow).map(b => `<div class="item book vk"><div class="body"><b>${esc(b.t)}</b>
      <span>${b.a ? esc(b.a) + " · " : ""}${b.y ? esc(b.y) + " · " : ""}${b.p} ${b.p === 1 ? "page" : "pages"}</span></div>
      ${shelfBtn(have.has(IM_BASE + b.f), IM_BASE + b.f, r, ADD_BTN("data-im", b.f))}</div>`).join("");
  $("#imMore").classList.toggle("hidden", list.length <= imShow);
}
$("#imMore").onclick = () => { imShow += 20; renderIM(); };
let imT; $("#imQ").oninput = e => { clearTimeout(imT); imT = setTimeout(() => { imQ = e.target.value.trim(); imShow = 20; renderIM(); }, 200); };
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-im]"); if (!b || b.disabled) return;
  const book = IM?.find(x => x.f === b.dataset.im); if (!book) return;
  b.disabled = true; b.textContent = "Adding…";
  const note = document.createElement("div");
  const ok = await addFromWeb(IM_BASE + book.f, note, book.t, IM_CAT);
  toast(ok ? `“${book.t}” is on your shelf` : note.textContent || "Couldn't add that story");
  renderIM();
});
// Faiythoora: short stories from the magazine of the Academy's predecessor, kept by the MNU library (Saruna)
// The list is in dict/faiythoora.json (b: Saruna file id, t: title, ta: title in
// English letters, a: writers, y: year, i: issue, p: pages, z: bytes, c: 1 if a cover is here, h: Saruna record).
// Saruna's PDFs come through the helper, which knows how to reach that site.
const FY_CAT = "Faiythoora", FY_FILE = "https://saruna.mnu.edu.mv/server/api/core/bitstreams/", FY_COV = "https://huxsiraj-gif.github.io/story-shelf/books/faiythoora/";
let FY = null, fyShow = 20, fyDec = "", fyQ = "";
async function renderFY(){
  if (!FY) try { const r = await fetch("dict/faiythoora.json"); if (!r.ok) throw 0; FY = (await r.json()).sort((p, q) => q.i - p.i || byName(p.t, q.t)); }
    catch { $("#fyNote").textContent = "Couldn't load the Faiythoora list. Check your internet and try again."; return; }
  const r = isReader(), dec = b => b.y ? b.y.slice(0, 3) + "0s" : "";
  if (!$("#fyDec").children.length) {
    const n = {}; for (const b of FY) n[dec(b)] = (n[dec(b)] || 0) + 1;
    $("#fyDec").innerHTML = `<button data-v="" class="on">All <small>${FY.length}</small></button>` + Object.keys(n).filter(Boolean).sort().map(d => `<button data-v="${d}">${d} <small>${n[d]}</small></button>`).join("");
  }
  const have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  const list = FY.filter(b => (!fyDec || dec(b) === fyDec) && (storyMatch(b, fyQ) || b.ta.toLowerCase().includes(fyQ.toLowerCase())));
  const on = FY.filter(b => have.has(FY_FILE + b.b + "/content")).length;
  $("#fySum").textContent = `${FY.length} short stories from the Academy's old magazine${on ? ` · ${on} on your shelf` : ""}`;
  $("#fyNote").textContent = `${list.length} ${list.length === 1 ? "story" : "stories"}${r ? " · " + onlyOwner() : ""}`;
  $("#fyList").innerHTML = list.slice(0, fyShow).map(b => `<div class="item book vk lr fy">
      ${b.c ? `<img class="lr-cov" loading="lazy" alt="" src="${FY_COV}${esc(b.b)}.webp">` : `<span class="lr-cov"></span>`}
      <div class="body"><b>${esc(b.t)}</b>
      ${b.a ? `<small class="lr-d fy-a">${esc(b.a)}</small>` : ""}<span>${b.i ? `<em class="tag">Issue ${b.i}</em>` : ""}${b.y ? esc(b.y) + " · " : ""}${b.p} ${b.p === 1 ? "page" : "pages"}</span></div>
      ${shelfBtn(have.has(FY_FILE + b.b + "/content"), FY_FILE + b.b + "/content", r, ADD_BTN("data-fy", b.b))}</div>`).join("");
  $("#fyMore").classList.toggle("hidden", list.length <= fyShow);
}
$("#fyDec").onclick = e => { const b = e.target.closest("button"); if (!b) return; fyDec = b.dataset.v; $("#fyDec").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); fyShow = 20; renderFY(); };
$("#fyMore").onclick = () => { fyShow += 20; renderFY(); };
let fyT; $("#fyQ").oninput = e => { clearTimeout(fyT); fyT = setTimeout(() => { fyQ = e.target.value.trim(); fyShow = 20; renderFY(); }, 200); };
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-fy]"); if (!b || b.disabled) return;
  const book = FY?.find(x => x.b === b.dataset.fy); if (!book) return;
  b.disabled = true; b.textContent = "Adding…";
  const note = document.createElement("div");
  const ok = await addFromWeb(FY_FILE + book.b + "/content", note, book.t, FY_CAT);
  toast(ok ? `“${book.t}” is on your shelf` : note.textContent || "Couldn't add that story");
  renderFY();
});
// Saruna: the rest of the MNU library's Fiction collection (books, stories from Jamaathuge Khabaru and
// other magazines). dict/saruna.json is like dict/faiythoora.json, plus g: its group.
const SR_CAT = "Saruna", SR_GROUPS = ["Short stories", "Jamaathuge Khabaru", "Other"], SR_COV = "https://huxsiraj-gif.github.io/story-shelf/books/saruna/";
let SR = null, srShow = 20, srGrp = "", srQ = "";
async function renderSR(){
  if (!SR) try { const r = await fetch("dict/saruna.json"); if (!r.ok) throw 0; SR = (await r.json()).sort((p, q) => SR_GROUPS.indexOf(p.g) - SR_GROUPS.indexOf(q.g) || (q.y || "").localeCompare(p.y || "") || byName(p.t, q.t)); }
    catch { $("#srNote").textContent = "Couldn't load the Saruna list. Check your internet and try again."; return; }
  const r = isReader();
  if (!$("#srGrp").children.length) {
    const n = {}; for (const b of SR) n[b.g] = (n[b.g] || 0) + 1;
    $("#srGrp").innerHTML = `<button data-v="" class="on">All <small>${SR.length}</small></button>` + SR_GROUPS.filter(g => n[g]).map(g => `<button data-v="${esc(g)}">${esc(g)} <small>${n[g]}</small></button>`).join("");
  }
  const have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  const list = SR.filter(b => (!srGrp || b.g === srGrp) && (storyMatch(b, srQ) || b.ta.toLowerCase().includes(srQ.toLowerCase())));
  const on = SR.filter(b => have.has(FY_FILE + b.b + "/content")).length;
  $("#srSum").textContent = `${SR.length} stories and more${on ? ` · ${on} on your shelf` : ""}`;
  $("#srNote").textContent = `${list.length} ${list.length === 1 ? "item" : "items"}${r ? " · " + onlyOwner() : ""}`;
  $("#srList").innerHTML = list.slice(0, srShow).map(b => `<div class="item book vk lr fy">
      ${b.c ? `<img class="lr-cov" loading="lazy" alt="" src="${SR_COV}${esc(b.b)}.webp">` : `<span class="lr-cov"></span>`}
      <div class="body"><b>${esc(b.t)}</b>
      ${b.a ? `<small class="lr-d fy-a">${esc(b.a)}</small>` : ""}<span><em class="tag">${esc(b.g === "Books" ? "Book" : b.g === "Short stories" ? "Story" : b.g)}</em>${b.y ? esc(b.y) + " · " : ""}${b.p} ${b.p === 1 ? "page" : "pages"}${b.z > 8e6 ? " · " + fmtSize(b.z) : ""}</span></div>
      ${shelfBtn(have.has(FY_FILE + b.b + "/content"), FY_FILE + b.b + "/content", r, ADD_BTN("data-sr", b.b))}</div>`).join("");
  $("#srMore").classList.toggle("hidden", list.length <= srShow);
}
$("#srGrp").onclick = e => { const b = e.target.closest("button"); if (!b) return; srGrp = b.dataset.v; $("#srGrp").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); srShow = 20; renderSR(); };
$("#srMore").onclick = () => { srShow += 20; renderSR(); };
let srT; $("#srQ").oninput = e => { clearTimeout(srT); srT = setTimeout(() => { srQ = e.target.value.trim(); srShow = 20; renderSR(); }, 200); };
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-sr]"); if (!b || b.disabled) return;
  const book = SR?.find(x => x.b === b.dataset.sr); if (!book) return;
  b.disabled = true; b.textContent = "Adding…";
  const note = document.createElement("div");
  const ok = await addFromWeb(FY_FILE + book.b + "/content", note, book.t, SR_CAT);
  toast(ok ? `“${book.t}” is on your shelf` : note.textContent || "Couldn't add that one");
  renderSR();
});
// Let's Read (The Asia Foundation): free Dhivehi children's picture books under Creative Commons licences.
// The list is in dict/letsread.json (t: title, d: blurb, l: reading level, p: pages, lic, c: 1 if books/letsread/<id>.webp exists, pdf, m: book id).
const LR_CAT = "Let's Read", LR_LANG = "5250369328250880", LR_COV = "https://huxsiraj-gif.github.io/story-shelf/books/letsread/";
let LR = null, lrShow = 20, lrLv = "", lrQ = "";
async function renderLR(){
  if (!LR) try { const r = await fetch("dict/letsread.json"); if (!r.ok) throw 0; LR = (await r.json()).sort((p, q) => byName(p.t, q.t)); }
    catch { $("#lrNote").textContent = "Couldn't load the Let's Read list. Check your internet and try again."; return; }
  const r = isReader();
  if (!$("#lrLv").children.length) {
    const n = {}; for (const b of LR) n[b.l] = (n[b.l] || 0) + 1;
    $("#lrLv").innerHTML = `<button data-v="" class="on">All <small>${LR.length}</small></button>` + Object.keys(n).sort().map(l => `<button data-v="${esc(l)}">Level ${esc(l)} <small>${n[l]}</small></button>`).join("");
  }
  const have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  const list = LR.filter(b => (!lrLv || b.l === lrLv) && storyMatch({ t: b.t + " " + b.d, a: "" }, lrQ));
  const on = LR.filter(b => have.has(b.pdf)).length;
  $("#lrSum").textContent = `${LR.length} children's picture books${on ? ` · ${on} on your shelf` : ""}`;
  $("#lrNote").textContent = `${list.length} ${list.length === 1 ? "book" : "books"}${r ? " · " + onlyOwner() : ""}`;
  $("#lrList").innerHTML = list.slice(0, lrShow).map(b => `<div class="item book vk lr">
      ${b.c ? `<img class="lr-cov" loading="lazy" alt="" src="${LR_COV}${esc(b.id)}.webp">` : `<span class="lr-cov"></span>`}
      <div class="body"><b>${esc(b.t)}</b>${b.d ? `<small class="lr-d">${esc(b.d)}</small>` : ""}
      <span><em class="tag">Level ${esc(b.l || "–")}</em>${b.p} pages · ${esc(b.lic)}</span></div>
      ${shelfBtn(have.has(b.pdf), b.pdf, r, ADD_BTN("data-lr", b.id))}</div>`).join("");
  $("#lrMore").classList.toggle("hidden", list.length <= lrShow);
}
$("#lrLv").onclick = e => { const b = e.target.closest("button"); if (!b) return; lrLv = b.dataset.v; $("#lrLv").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); lrShow = 20; renderLR(); };
$("#lrMore").onclick = () => { lrShow += 20; renderLR(); };
let lrT; $("#lrQ").oninput = e => { clearTimeout(lrT); lrT = setTimeout(() => { lrQ = e.target.value.trim(); lrShow = 20; renderLR(); }, 200); };
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-lr]"); if (!b || b.disabled) return;
  const book = LR?.find(x => x.id === b.dataset.lr); if (!book) return;
  b.disabled = true; b.textContent = "Adding…";
  const note = document.createElement("div");
  const ok = await addFromWeb(book.pdf, note, book.t, LR_CAT);
  toast(ok ? `“${book.t}” is on your shelf` : note.textContent || "Couldn't add that book");
  renderLR();
});
// Novelty Printers & Publishers: their e-books (Dhivehi Digest and others).
// The list is in dict/novelty.json (f: id, t: title, s: series, n: issue, p: pages, z: bytes, u: PDF path, c: 1 if a cover is here).
const NV_CAT = "History", NV_SITE = "https://books.novelty.com.mv", NV_COV = "https://huxsiraj-gif.github.io/story-shelf/books/novelty/";
const NV_SERIES = ["History", "Dhivehi Digest", "Ekieki Kankan Hingi Goiy", "Magey Italy Mudharris", "Binma", "Books", "Religion"];
let NV = null, nvShow = 20, nvSer = "", nvQ = "";
async function renderNV(){
  if (!NV) try { const r = await fetch("dict/novelty.json"); if (!r.ok) throw 0;
      // The History books from the Books list (Vigani) come first in this card.
      const hist = FREE_BOOKS.filter(b => b.cat === "History").map(b => ({ f: b.pdf, t: b.title, s: "History", n: 0, p: parseInt(b.sub) || 0, z: b.size, u: b.pdf, c: 0 }));
      NV = hist.concat(await r.json()).sort((p, q) => NV_SERIES.indexOf(p.s) - NV_SERIES.indexOf(q.s) || (p.s === "Dhivehi Digest" ? q.n - p.n : p.n - q.n) || byName(p.t, q.t)); }
    catch { $("#nvNote").textContent = "Couldn't load the list of history and old books. Check your internet and try again."; return; }
  const r = isReader();
  if (!$("#nvSer").children.length) {
    const n = {}; for (const b of NV) n[b.s] = (n[b.s] || 0) + 1;
    $("#nvSer").innerHTML = `<button data-v="" class="on">All <small>${NV.length}</small></button>` + NV_SERIES.filter(s => n[s]).map(s => `<button data-v="${esc(s)}">${esc(s)} <small>${n[s]}</small></button>`).join("");
  }
  const have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  const q = nvQ.toLowerCase();
  const list = NV.filter(b => (!nvSer || b.s === nvSer) && (!q || b.t.toLowerCase().includes(q) || String(b.n) === q));
  const nvUrl = b => b.u.startsWith("http") ? b.u : NV_SITE + b.u;
  const on = NV.filter(b => have.has(nvUrl(b))).length;
  $("#nvSum").textContent = `${NV.length} books: history, Dhivehi Digest and more${on ? ` · ${on} on your shelf` : ""}`;
  $("#nvNote").textContent = `${list.length} ${list.length === 1 ? "book" : "books"}${r ? " · " + onlyOwner() : ""}`;
  $("#nvList").innerHTML = list.slice(0, nvShow).map(b => `<div class="item book nv">
      ${b.c ? `<img class="nv-cov" loading="lazy" alt="" src="${NV_COV}${esc(b.f)}.webp">` : `<span class="nv-cov"></span>`}
      <div class="body"><b>${esc(b.t)}</b>
      <span>${b.s !== "Books" && b.s !== "History" && !b.t.startsWith(b.s) ? `<em class="tag">${esc(b.s)}</em>` : ""}${b.p} pages · ${fmtSize(b.z)}</span></div>
      ${shelfBtn(have.has(nvUrl(b)), nvUrl(b), r, ADD_BTN("data-nv", b.f))}</div>`).join("");
  $("#nvMore").classList.toggle("hidden", list.length <= nvShow);
}
$("#nvSer").onclick = e => { const b = e.target.closest("button"); if (!b) return; nvSer = b.dataset.v; $("#nvSer").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); nvShow = 20; renderNV(); };
$("#nvMore").onclick = () => { nvShow += 20; renderNV(); };
let nvT; $("#nvQ").oninput = e => { clearTimeout(nvT); nvT = setTimeout(() => { nvQ = e.target.value.trim(); nvShow = 20; renderNV(); }, 200); };
// The card was called "Novelty" until 2.26 and "Old books" until 2.41: move books added then to "History".
(async () => { if (isReader()) return; for (const st of await all("stories")) if (st.category === "Novelty" || st.category === "Old books") { await patch("stories", st.id, { category: NV_CAT }); await enqueue("story:" + st.id); } })().catch(() => {});
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-nv]"); if (!b || b.disabled) return;
  const book = NV?.find(x => x.f === b.dataset.nv); if (!book) return;
  b.disabled = true; b.textContent = "Adding…";
  const note = document.createElement("div");
  const ok = await addFromWeb(book.u.startsWith("http") ? book.u : NV_SITE + book.u, note, book.t, NV_CAT);
  toast(ok ? `“${book.t}” is on your shelf` : note.textContent || "Couldn't add that book");
  renderNV();
});
/* Esfiya.com stories are kept as compact text (books/esfiya/<id>.gz, about 75 MB for all of them, where PDFs
   would be 1.4 GB) and each one is made into a PDF on this phone when it's added (lib/esbook.js). */
const ES_BASE = "https://huxsiraj-gif.github.io/story-shelf/books/esfiya/", ES_CAT = "Esfiya.com";
const ES_CATS = ["Love", "Sorrow", "Funny", "Horror", "Religious", "True story", "Kids", "Poems", "Articles", "Creative writing", "Short story", "Other"];
let ES = null, esShow = 20, esCat = "", esQ = "";
async function renderES(){
  if (!ES) try { const r = await fetch("dict/esfiya.json"); if (!r.ok) throw 0; ES = (await r.json()).sort((p, q) => byName(p.t, q.t)); }
    catch { $("#esNote").textContent = "Couldn't load the Esfiya.com list. Check your internet and try again."; return; }
  const r = isReader();
  if (!$("#esCats").children.length) {
    const n = {}; for (const b of ES) n[b.c] = (n[b.c] || 0) + 1;
    const cats = ES_CATS.filter(c => n[c]).sort((a, b) => n[b] - n[a]);
    $("#esCats").innerHTML = `<button data-v="" class="on">All <small>${ES.length.toLocaleString("en")}</small></button>` + cats.map(c => `<button data-v="${esc(c)}">${esc(c)} <small>${n[c].toLocaleString("en")}</small></button>`).join("");
  }
  const have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  const list = ES.filter(b => (!esCat || b.c === esCat) && storyMatch(b, esQ));
  const esOn = ES.filter(b => have.has(ES_BASE + b.f + ".gz")).length;
  $("#esSum").textContent = `${ES.length.toLocaleString("en")} stories: love, horror, religious and more${esOn ? ` · ${esOn} on your shelf` : ""}`;
  $("#esNote").textContent = `${list.length} ${list.length === 1 ? "story" : "stories"}${r ? " · " + onlyOwner() : ""}`;
  $("#esList").innerHTML = list.slice(0, esShow).map(b => `<div class="item book vk"><div class="body"><b>${esc(b.t)}</b>
      <span><em class="tag">${esc(b.c)}</em>${b.a ? esc(b.a) + " · " : ""}${b.s ? `Serial, ${b.n} parts` : "Story"}${b.y ? " · " + esc(b.y) : ""}</span></div>
      ${shelfBtn(have.has(ES_BASE + b.f + ".gz"), ES_BASE + b.f + ".gz", r, ADD_BTN("data-es", b.f))}</div>`).join("");
  $("#esMore").classList.toggle("hidden", list.length <= esShow);
}
$("#esCats").onclick = e => { const b = e.target.closest("button"); if (!b) return; esCat = b.dataset.v; $("#esCats").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); esShow = 20; renderES(); };
$("#esMore").onclick = () => { esShow += 20; renderES(); };
let esT; $("#esQ").oninput = e => { clearTimeout(esT); esT = setTimeout(() => { esQ = e.target.value.trim(); esShow = 20; renderES(); }, 200); };
// The PDF maker (pdf-lib, fontkit and the fonts) is loaded the first time a story is added.
let esKit = null;
// The app version goes on the address, so a browser never mixes a new page with an old cached script.
const loadScript = (src, fresh) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src + "?v=" + APP_VER + (fresh ? "&t=" + Date.now() : ""); s.onload = ok; s.onerror = no; document.head.append(s); });
function esLoad(){
  return esKit ||= (async () => {
    if (!window.PDFLib) await loadScript("lib/pdf-lib.min.js");
    if (!window.fontkit) await loadScript("lib/fontkit.min.js");
    if (!window.EsBook) await loadScript("lib/esbook.js");
    const fonts = {};
    await Promise.all(["T", "TB", "L", "LB", "A"].map(async k => { const r = await fetch(`fonts/es-${k}.ttf`); if (!r.ok) throw 0; fonts[k] = new Uint8Array(await r.arrayBuffer()); }));
    return fonts;
  })().catch(e => { esKit = null; throw e; });
}
async function addFromEsfiya(book, prog){
  if (isReader()) { prog.textContent = onlyOwner(); return false; }
  if (!navigator.onLine) { prog.textContent = "You're offline. Connect to the internet and try again."; return false; }
  const url = ES_BASE + book.f + ".gz";
  let story;
  try {
    const r = await fetch(url); if (!r.ok) throw 0;
    const u = new Uint8Array(await r.arrayBuffer());
    const text = u[0] === 0x1f && u[1] === 0x8b ? await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text() : new TextDecoder().decode(u);
    story = JSON.parse(text);
  } catch { prog.textContent = "Couldn't download that story. Check your internet and try again."; return false; }
  let blob;
  prog.textContent = "Making the PDF…"; prog.dispatchEvent(new Event("progress"));
  try { const fonts = await esLoad(); blob = new Blob([await EsBook.make(story, fonts)], { type: "application/pdf" }); }
  catch (e) { console.error(e); prog.textContent = "Couldn't make the PDF for that story."; return false; }
  return addPdf(blob, (book.t || "Story") + ".pdf", prog, url, book.t, ES_CAT);
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-es]"); if (!b || b.disabled) return;
  const book = ES?.find(x => x.f === b.dataset.es); if (!book) return;
  b.disabled = true; b.textContent = "Downloading…";
  const note = document.createElement("div");
  note.addEventListener("progress", () => { b.textContent = "Making PDF…"; });
  const ok = await addFromEsfiya(book, note);
  toast(ok ? `“${book.t}” is on your shelf` : note.textContent || "Couldn't add that story");
  renderES();
});
// Sense Magazine: its free health articles, listed here and opened on sensemv.com (Sense asks readers to sign in there).
// The list is in dict/sense.json (s: slug, t: title, x: summary, c: topic, a: writer, d: date, m: minutes to read), newest first.
const SE_SITE = "https://sensemv.com/article/";
let SE = null, seShow = 20, seCat = "", seQ = "";
const seLink = b => `<a class="btn ghost se-open" href="${SE_SITE + encodeURIComponent(b.s)}" target="_blank" rel="noopener">Read<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a>`;
const seDate = d => { try { return new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); } catch { return d; } };
async function renderSE(){
  if (!SE) try { const r = await fetch("dict/sense.json"); if (!r.ok) throw 0; SE = await r.json(); }
    catch { $("#seNote").textContent = "Couldn't load the Sense list. Check your internet and try again."; return; }
  if (!$("#seCat").children.length) {
    const n = {}; for (const b of SE) n[b.c] = (n[b.c] || 0) + 1;
    $("#seCat").innerHTML = `<button data-v="" class="on">All <small>${SE.length.toLocaleString("en")}</small></button>` + Object.keys(n).filter(Boolean).sort((p, q) => n[q] - n[p]).map(c => `<button data-v="${esc(c)}"><span class="dvt">${esc(c)}</span> <small>${n[c]}</small></button>`).join("");
  }
  const list = SE.filter(b => (!seCat || b.c === seCat) && (storyMatch(b, seQ) || storyMatch({ t: b.x + " " + b.c }, seQ)));
  $("#seSum").textContent = `${SE.length.toLocaleString("en")} free health articles`;
  $("#seNote").textContent = `${list.length.toLocaleString("en")} ${list.length === 1 ? "article" : "articles"}`;
  $("#seList").innerHTML = list.slice(0, seShow).map(b => `<div class="item book vk"><div class="body"><b>${esc(b.t)}</b>
      ${b.x ? `<small class="se-x">${esc(b.x)}</small>` : ""}<span><em class="tag">${esc(b.c)}</em><bdi>${esc(b.a)}</bdi>${b.a ? " · " : ""}<bdi>${seDate(b.d)}</bdi>${b.m ? ` · <bdi>${b.m} min</bdi>` : ""}</span></div>
      ${seLink(b)}</div>`).join("");
  $("#seMore").classList.toggle("hidden", list.length <= seShow);
}
$("#seCat").onclick = e => { const b = e.target.closest("button"); if (!b) return; seCat = b.dataset.v; $("#seCat").querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); seShow = 20; renderSE(); };
$("#seMore").onclick = () => { seShow += 20; renderSE(); };
let seT; $("#seQ").oninput = e => { clearTimeout(seT); seT = setTimeout(() => { seQ = e.target.value.trim(); seShow = 20; renderSE(); }, 200); };
// One search over every Discover collection: type a title or writer and see matches from all of them together.
// Each result keeps its collection's own Add button, so adding works just as it does inside the groups.
const GS_SRC = [
  { k: "vk", name: "Vaahaka.com", kind: "Stories", list: () => VK, url: b => VK_BASE + b.f, btn: b => ADD_BTN("data-vk", b.f), meta: b => [b.a, b.s ? `Serial · ${b.n} parts` : "Short story", b.y] },
  { k: "es", name: "Esfiya.com", kind: "Stories", list: () => ES, url: b => ES_BASE + b.f + ".gz", btn: b => ADD_BTN("data-es", b.f), meta: b => [b.c, b.a, b.y] },
  { k: "im", name: "Ilm.mv", kind: "Stories", list: () => IM, url: b => IM_BASE + b.f, btn: b => ADD_BTN("data-im", b.f), meta: b => [b.a, b.y, b.p + " pages"] },
  { k: "fy", name: "Faiythoora", kind: "Stories", list: () => FY, url: b => FY_FILE + b.b + "/content", btn: b => ADD_BTN("data-fy", b.b), meta: b => [b.a, b.i && "Issue " + b.i, b.y], alt: b => b.ta },
  { k: "sr", name: "Saruna", kind: "Stories", list: () => SR, url: b => FY_FILE + b.b + "/content", btn: b => ADD_BTN("data-sr", b.b), meta: b => [b.a, b.g, b.y], alt: b => b.ta },
  { k: "lr", name: "Let's Read", kind: "Books", list: () => LR, url: b => b.pdf, btn: b => ADD_BTN("data-lr", b.id), meta: b => ["Level " + b.l, b.p + " pages"], alt: b => b.d },
  { k: "nv", name: "History", kind: "Books", list: () => NV, url: b => b.u.startsWith("http") ? b.u : NV_SITE + b.u, btn: b => ADD_BTN("data-nv", b.f), meta: b => [b.s !== "Books" && b.s, b.p + " pages"] },
  { k: "se", name: "Sense", kind: "Articles", list: () => SE, link: seLink, meta: b => [b.c, b.a, seDate(b.d)], alt: b => b.x + " " + b.c },
  { k: "bk", name: "Books", kind: "Books", list: () => FREE_BOOKS.map((b, i) => ({ t: b.title, a: b.sub, i, cat: b.cat, pdf: b.pdf, lic: b.lic })), alt: b => b.lic, url: b => b.pdf, btn: b => `<button class="btn" data-book="${b.i}">Add</button>`, meta: b => [b.cat, b.a] },
];
let gsQ = "", gsKind = "", gsShow = 30, gsLoaded = null, gsT;
// Dhivehi written in English letters ("vaahaka", "hith", "dhivehi") to Thaana, so such a search finds Thaana titles too.
const GS_CON = { th: "ތ", dh: "ދ", sh: "ށ", lh: "ޅ", ch: "ޗ", gn: "ޏ", ny: "ޏ", zh: "ޜ", h: "ހ", n: "ނ", r: "ރ", b: "ބ", k: "ކ", v: "ވ", w: "ވ", m: "މ", f: "ފ", l: "ލ", g: "ގ", s: "ސ", d: "ޑ", z: "ޒ", t: "ޓ", y: "ޔ", p: "ޕ", j: "ޖ", q: "ޤ", c: "ކ", x: "ކްސ" };
const GS_VOW = { aa: "ާ", ee: "ީ", oo: "ޫ", ey: "ޭ", oa: "ޯ", ai: "ައި", au: "ައު", a: "ަ", i: "ި", u: "ު", e: "ެ", o: "ޮ" };
function gsLatin(q){
  if (!/[a-z]/i.test(q)) return "";
  return q.toLowerCase().split(/(\s+)/).map(w => {
    let out = "", i = 0, lastCon = false;
    const take = map => { for (const n of [2, 1]) { const k = w.slice(i, i + n); if (n <= k.length && map[k]) { i += n; return map[k]; } } return null; };
    while (i < w.length) {
      const v = take(GS_VOW);
      if (v) { out += (lastCon ? "" : "އ") + v; lastCon = false; continue; }
      const c = take(GS_CON);
      if (c) { if (lastCon) out += "ް"; out += c; lastCon = true; continue; }
      if (lastCon) out += "ް"; out += w[i++]; lastCon = false;
    }
    return lastCon ? out + "ް" : out;
  }).join("");
}
const gsNorm = t => fold(String(t || "")).toLowerCase();
// 0: the title starts with it, 1: a word in the title does, 2: the title has it, 3: the writer or other details have it.
function gsScore(b, src, qs){
  const t = gsNorm(b.t), other = gsNorm([b.a, src.alt?.(b)].join(" "));
  let best = 9;
  for (const q of qs) {
    if (!q) continue;
    const s = t.startsWith(q) ? 0 : (" " + t).includes(" " + q) ? 1 : t.includes(q) ? 2 : other.includes(q) ? 3 : 9;
    if (s < best) best = s;
  }
  return best;
}
const gsMark = (text, qs) => {
  const raw = String(text || ""), low = gsNorm(raw);
  for (const q of qs) { const i = q ? low.indexOf(q) : -1; if (i >= 0 && low.length === raw.length) return esc(raw.slice(0, i)) + "<mark>" + esc(raw.slice(i, i + q.length)) + "</mark>" + esc(raw.slice(i + q.length)); }
  return esc(raw);
};
async function gsRender(){
  const on = gsQ.length > 0;
  $("#gsBox").classList.toggle("hidden", !on); $("#dsMain").classList.toggle("hidden", on);
  $("#gsTip").classList.toggle("hidden", on); $("#gsX").classList.toggle("hidden", !on);
  if (!on) return;
  if (!GS_SRC.every(s => s.list())) {
    $("#gsNote").textContent = "Searching…"; $("#gsList").innerHTML = ""; $("#gsKind").innerHTML = "";
    await (gsLoaded ||= Promise.allSettled([renderVK(), renderES(), renderIM(), renderFY(), renderSR(), renderLR(), renderNV(), renderSE()]));
    if (!gsQ) return gsRender();
  }
  const qs = [...new Set([gsNorm(gsQ), gsNorm(toThaana(gsQ)), gsNorm(gsLatin(gsQ))])].filter(Boolean);
  const r = isReader(), have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  let hits = [];
  for (const src of GS_SRC) for (const b of src.list() || []) { const sc = gsScore(b, src, qs); if (sc < 9) hits.push({ b, src, sc }); }
  const n = { Stories: 0, Books: 0, Articles: 0 }; for (const h of hits) n[h.src.kind]++;
  $("#gsKind").innerHTML = [["", "All", hits.length], ["Stories", "Stories", n.Stories], ["Books", "Books", n.Books], ["Articles", "Articles", n.Articles]]
    .map(([v, l, c]) => `<button data-v="${v}"${v === gsKind ? ' class="on"' : ""}>${l} <small>${c.toLocaleString("en")}</small></button>`).join("");
  if (gsKind) hits = hits.filter(h => h.src.kind === gsKind);
  hits.sort((p, q) => p.sc - q.sc || byName(p.b.t, q.b.t));
  $("#gsNote").textContent = hits.length ? `${hits.length.toLocaleString("en")} ${hits.length === 1 ? "match" : "matches"} for “${gsQ}”${r ? " · " + onlyOwner() : ""}`
    : `Nothing found for “${gsQ}”. Try fewer letters, or another spelling.`;
  $("#gsList").innerHTML = hits.slice(0, gsShow).map(({ b, src }) => `<div class="item book vk"><div class="body"><b>${gsMark(b.t, qs)}</b>
      <span><em class="gs-src">${esc(src.name)}</em>${src.meta(b).filter(Boolean).map(x => `<bdi>${gsMark(x, qs)}</bdi>`).join(" · ")}</span></div>
      ${src.link ? src.link(b) : shelfBtn(have.has(src.url(b)), src.url(b), r, src.btn(b))}</div>`).join("");
  $("#gsMore").classList.toggle("hidden", hits.length <= gsShow);
}
$("#gsQ").addEventListener("input", e => { clearTimeout(gsT); gsT = setTimeout(() => { gsQ = e.target.value.trim(); gsShow = 30; gsRender(); }, 180); });
$("#gsQ").addEventListener("keydown", e => { if (e.key === "Enter") e.target.blur(); if (e.key === "Escape") { e.target.value = ""; gsQ = ""; gsRender(); } });
$("#gsX").onclick = () => { $("#gsQ").value = ""; gsQ = ""; gsKind = ""; gsRender(); $("#gsQ").focus(); };
$("#gsKind").onclick = e => { const b = e.target.closest("button"); if (!b) return; gsKind = b.dataset.v; gsShow = 30; gsRender(); };
$("#gsMore").onclick = () => { gsShow += 30; gsRender(); };
// Adding or removing ends with a message; refresh the results then so their buttons show the new state.
window.gsAfter = () => { if (gsQ) setTimeout(gsRender, 50); };
try { localStorage.removeItem("ss-kids"); } catch {} // the children's storybooks list was removed in 1.51
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-book]"); if (!b || b.disabled) return;
  const book = FREE_BOOKS[+b.dataset.book];
  if (!book) return;
  b.disabled = true; b.textContent = "Adding…";
  const note = document.createElement("div");
  const ok = await addFromWeb(book.pdf, note, book.title, book.cat);
  toast(ok ? `“${book.title}” is on your shelf` : note.textContent || "Couldn't add that book");
  renderBooks();
});
// "Add all": every book of that category not yet on the shelf, one after another.
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-bookcat]"); if (!b || b.disabled) return;
  const cat = b.dataset.bookcat, have = new Set((await all("stories")).map(s => s.src).filter(Boolean));
  const todo = FREE_BOOKS.filter(x => x.cat === cat && !have.has(x.pdf));
  b.disabled = true; let added = 0, n = 0;
  for (const book of todo) {
    b.textContent = `Adding ${++n} of ${todo.length}…`;
    if (await addFromWeb(book.pdf, document.createElement("div"), book.title, book.cat)) added++;
  }
  toast(added === todo.length ? `${added} ${cat} books are on your shelf` : `${added} of ${todo.length} added. Check your internet and tap Add all again.`);
  renderBooks();
});
// Downloads a PDF from the web and puts it on the shelf like a chosen file.
const adding = new Set(); // addresses being downloaded now, so a quick second tap doesn't add a book twice
async function addFromWeb(url, prog, title, category){
  if (isReader()) { prog.textContent = onlyOwner(); return false; }
  const already = () => { prog.textContent = `“${title || "That book"}” is already on your shelf`; return false; };
  if (adding.has(url)) return already();
  adding.add(url); // before any waiting, so a second tap sees it
  try {
    if ((await all("stories")).some(s => s.src === url)) return already();
    return await addFromWebNow(url, prog, title, category);
  } finally { adding.delete(url); }
}
async function addFromWebNow(url, prog, title, category){
  if (!navigator.onLine) { prog.textContent = "You're offline. Connect to the internet and try again."; return false; }
  prog.textContent = "Downloading…";
  let blob, name = "";
  try {
    const r = await fetch(WEB + "?pdf=" + encodeURIComponent(url));
    if (!r.ok) { let m = ""; try { m = (await r.json()).error; } catch {} prog.textContent = m || "Couldn't download that link."; return false; }
    blob = await r.blob();
    try { name = decodeURIComponent(r.headers.get("X-File-Name") || ""); } catch {}
  } catch { prog.textContent = "Couldn't download that link. Check your internet and try again."; return false; }
  if (!name) { try { name = decodeURIComponent(new URL(url).pathname.split("/").pop() || ""); } catch {} }
  if (!/\.pdf$/i.test(name)) name = (name || "Story") + ".pdf";
  return addPdf(blob, name, prog, url, title, category);
}
// Puts a downloaded or made PDF on the shelf like a chosen file, remembering where it came from.
async function addPdf(blob, name, prog, url, title, category){
  if (title) name = title + ".pdf";
  const before = new Set((await all("stories")).map(s => s.id));
  const ok = await addFiles([new File([blob], name, { type: "application/pdf" })], prog);
  if (ok) for (const s of await all("stories")) if (!before.has(s.id)) {
    await patch("stories", s.id, { src: url, ...(title ? { title } : {}), ...(category ? { category } : {}) });
    if (title || category) await enqueue("story:" + s.id); // send the title and category with the story
  }
  return ok > 0;
}
/* Page direction: Dhivehi books turn right to left, English ones left to right.
   Thaana text means Dhivehi; clear English text means English. Anything else (scanned pages,
   PDFs made with the older Dhivehi fonts, which store Thaana as Latin letters) counts as Dhivehi. */
async function detectDir(doc){
  let thaana = 0, english = 0;
  try {
    for (let n = 1; n <= Math.min(doc.numPages, 4); n++) {
      const text = (await (await doc.getPage(n)).getTextContent()).items.map(i => i.str).join(" ");
      thaana += (text.match(/[\u0780-\u07BF]/g) || []).length;
      english += (text.toLowerCase().match(/\b(the|and|was|of|to|in|is|it|he|she|they|his|her|a|said|upon)\b/g) || []).length;
    }
  } catch {}
  if (thaana > 5) return "rtl";
  return english >= 8 ? "ltr" : "rtl";
}
const dirLabel = d => d === "ltr" ? "left to right (English)" : "right to left (Dhivehi)";

async function renderThumb(doc){
  const page = await doc.getPage(1);
  const v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: 360 / v1.width });
  const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return new Promise(r => c.toBlob(r, "image/jpeg", .82));
}
document.addEventListener("click", async e => {
  if (isReader() && e.target.closest("[data-dir],[data-rename],[data-remove],[data-setcat]")) { toast("Only the library owner can change stories"); return; }
  const dv = e.target.closest("[data-dir]");
  if (dv) {
    const st = await get("stories", dv.dataset.dir); const dir = st.dir === "ltr" ? "rtl" : "ltr";
    await patch("stories", st.id, { dir }); enqueue("story:" + st.id); toast(`“${st.title}”: pages now turn ${dirLabel(dir)}`); renderSettings(); return;
  }
  const rn = e.target.closest("[data-rename]"), rm = e.target.closest("[data-remove]"), sc = e.target.closest("[data-setcat]");
  if (sc) {
    // Category: Vaahaka (no category), Kudakudhin Vaahaka or Dheenee Foi; a story from Discover can keep its own.
    const s = await get("stories", sc.dataset.setcat), cur = s.category || "";
    const opts = [["", "Vaahaka"], ...STORY_CATS.map(c => [c, c]), ...(cur && !STORY_CATS.includes(cur) ? [[cur, cur + " (now)"]] : [])];
    const ok = await ask("Category", `<p style="margin:0 0 10px">“${esc(s.title)}”</p><select id="catPick" class="sel" style="width:100%">${opts.map(([v, t]) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`, "Save");
    const v = $("#catPick")?.value ?? cur;
    if (ok && v !== cur) { await patch("stories", s.id, { category: v || null }); enqueue("story:" + s.id); toast(`Moved to ${v || "Vaahaka"}`); renderSettings(); sync(); }
  } else if (rn) {
    const s = await get("stories", rn.dataset.rename);
    const v = await ask("Rename story", `<input type="text" maxlength="120" value="${esc(s.title)}">`, "Save");
    if (v && v.trim()) { await patch("stories", s.id, { title: v.trim() }); enqueue("story:" + s.id); renderSettings(); }
  } else if (rm) {
    const s = await get("stories", rm.dataset.remove);
    if (!await ask("Delete story?", `<p style="margin:0">“${esc(s.title)}” and its bookmarks will be deleted. Its reading log entries stay.</p>`, "Delete")) return;
    await removeStory(s);
    toast("Story deleted"); renderSettings();
  }
});
// Deletes a story with its PDF, bookmarks and recordings (reading log entries stay), here and in the cloud.
async function removeStory(s){
  if (isReader()) return; // only the owner deletes stories
  await del("stories", s.id); await del("files", s.id); await delWhere("marks", s.id); await delWhere("audio", s.id);
  enqueue("story:" + s.id);
  const u = urls.get(s.id); if (u) URL.revokeObjectURL(u.url); urls.delete(s.id);
}
$("#clearLog").onclick = async () => { if (await ask("Clear reading log?", "<p style='margin:0'>All reading history will be removed. Stories and bookmarks stay.</p>", "Clear")) { await clear("reads"); enqueue("clear:story_log:" + Date.now()); toast("Reading log cleared"); } };
$("#clearBm").onclick = async () => { if (await ask("Remove all bookmarks?", "<p style='margin:0'>Every bookmark in every story will be removed.</p>", "Remove")) { await clear("marks"); enqueue("clear:story_bookmarks:" + Date.now()); toast("Bookmarks removed"); } };

/* ================= Reader ================= */
const R = { story: null, doc: null, task: null, page: 1, two: false, busy: false, session: null, marks: [], zoom: 1 };
const reader = $("#reader"), spread = $("#spread");

/* ----- Full screen while reading ----- */
// The Android app hides the phone's status and navigation bars itself (VaahakaApp bridge);
// browsers use the Fullscreen API where they have it (not on iPhone, where the installed app is already full screen).
const appBridge = window.VaahakaApp;
let fsOn = false;
function setFullscreen(on){
  fsOn = on;
  if (appBridge?.setFullscreen) { try { appBridge.setFullscreen(on); } catch {} }
  else if (on && document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {});
  else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  updateFullBtn();
}
function updateFullBtn(){
  const on = appBridge ? fsOn : !!document.fullscreenElement;
  $("#rFull").innerHTML = (on
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>') + `<span>${on ? "Exit full" : "Full screen"}</span>`;
  $("#rFull").setAttribute("aria-label", on ? "Leave full screen" : "Full screen");
}
// Only the Android app goes full screen. A browser asked to go full screen shows its own notice with the
// website's address ("… github.io – To exit full screen …"), which can't be hidden, so the website doesn't ask.
const canFullscreen = () => !!appBridge;
$("#fsRow").classList.toggle("hidden", !appBridge);
document.addEventListener("fullscreenchange", () => { fsOn = !!document.fullscreenElement; updateFullBtn(); });
$("#rFull").onclick = () => setFullscreen(!(appBridge ? fsOn : !!document.fullscreenElement));
/* ----- Rotate: read sideways ----- */
// A website can't turn the phone's screen by itself, so the reading view is turned on the screen instead,
// and the phone is then held sideways to read. Where the phone does allow it, the screen itself is turned.
// If the phone turns its own screen (auto-rotate), the turned view steps aside by itself.
const turned = () => reader.classList.contains("turned");
const viewW = () => turned() ? innerHeight : innerWidth, viewH = () => turned() ? innerWidth : innerHeight;
// Screen point -> point in the reading view, and an element's box in the reading view.
const lp = (x, y) => turned() ? { x: y, y: innerWidth - x } : { x, y };
function lr(el){
  const r = el.getBoundingClientRect();
  return turned() ? { left: r.top, top: innerWidth - r.right, width: r.height, height: r.width, right: r.bottom, bottom: innerWidth - r.left } : r;
}
let turnLocked = false;
function applyTurn(){
  const want = pref("turn", "") === "1", on = want && !turnLocked && innerHeight > innerWidth;
  reader.classList.toggle("turned", on); document.body.classList.toggle("turned", on && !reader.classList.contains("hidden"));
  reader.style.setProperty("--tw", innerHeight + "px"); reader.style.setProperty("--th", innerWidth + "px");
  const b = $("#rTurn");
  b.classList.toggle("on", want);
  b.querySelector("span").textContent = want ? "Upright" : "Rotate";
  b.setAttribute("aria-label", want ? "Back to upright reading" : "Rotate: read sideways");
  // Already sideways by itself and not asked to turn: nothing to rotate.
  b.classList.toggle("hidden", !want && innerWidth > innerHeight);
}
// Turns the screen to landscape: the Android app (1.21 and later) does it itself; browsers can only when in full screen.
async function lockLandscape(){
  if (window.VaahakaApp?.setLandscape) {
    VaahakaApp.setLandscape(true);
    for (let i = 0; i < 20 && innerWidth <= innerHeight; i++) await new Promise(r => setTimeout(r, 75));
    return;
  }
  await Promise.race([screen.orientation.lock("landscape"), new Promise((_, no) => setTimeout(no, 900))]);
}
function unlockScreen(){
  try { window.VaahakaApp?.setLandscape?.(false); } catch {}
  try { screen.orientation.unlock(); } catch {}
}
async function setTurn(want){
  setPref("turn", want ? "1" : "");
  if (want && (window.VaahakaApp?.setLandscape || screen.orientation?.lock)) {
    try {
      await lockLandscape();
      await new Promise(r => setTimeout(r, 500));
      turnLocked = innerWidth > innerHeight; // only if the screen really turned
      if (!turnLocked) unlockScreen();
    } catch { turnLocked = false; }
  } else if (!want && turnLocked) { unlockScreen(); turnLocked = false; }
  applyTurn(); closeWordPop();
  if (R.doc) { if (R.fitW) onScroll(true); await draw(); }
  showBars(true);
  if (want && turned()) toast("Turn your phone sideways to read");
}
$("#rTurn").onclick = () => setTurn(pref("turn", "") !== "1");
// Controls float over the page and tuck away while reading; tapping the middle of the page brings them back.
let barsT;
function showBars(autoHide){
  reader.classList.remove("immersive"); clearTimeout(barsT);
  if (autoHide) barsT = setTimeout(() => { if (!$("#drawer").classList.contains("open")) reader.classList.add("immersive"); }, 4000);
}

async function openStory(id, page, opt = {}){
  // Ask for full screen straight away, while the tap that opened the book still counts as the reader's own action.
  if (pref("fs", "on") === "on" && canFullscreen()) setFullscreen(true);
  $("#rFull").classList.toggle("hidden", !canFullscreen());
  const s = await get("stories", id);
  if (!s) { setFullscreen(false); toast("Story not found"); return; }
  R.story = s; R.page = page || s.lastPage || 1; R.zoomKey = null; R.frac = 0; R.fitW = false; stopScroll();
  reader.classList.remove("hidden", "immersive"); document.body.style.overflow = "hidden";
  // Playing a recording from the Bookmarks page reads sideways (landscape); the reader's own Rotate choice comes back after.
  R.turnBefore = null;
  if (opt.sideways && pref("turn", "") !== "1") { R.turnBefore = ""; await setTurn(true); }
  else if (pref("turn", "") === "1" && window.VaahakaApp?.setLandscape) await setTurn(true); // the app can turn the screen itself
  else applyTurn();
  $("#rTitle").textContent = s.title; $("#rTitle").classList.toggle("dv-title", isDv(s.title)); $("#rLoading").textContent = "Opening book…"; $("#rLoading").classList.remove("hidden"); spread.classList.add("hidden");
  $("#rSlider").max = s.pages;
  history.pushState({ reader: true }, "");
  let f = await get("files", id);
  if (!f) {
    $("#rLoading").textContent = `Downloading “${s.title}” (${fmtSize(s.size)})…`;
    try {
      if (!s.uploaded || !loggedIn() && !isReader()) throw new Error(SB ? "this story's PDF is not on this device" : "log in on the Settings page to download it");
      f = { id, blob: await download(storyPath(s, "pdf")) };
      await put("files", f);
    } catch (e) {
      toast("Could not open the story: " + (e instanceof NetErr ? "no connection" : e.message));
      if (R.story?.id === id) closeReader();
      return;
    }
    if (R.story?.id !== id) return; // closed while downloading
  }
  pageText.clear(); pageMode.clear();
  R.task = pdfjs.getDocument({ data: await f.blob.arrayBuffer(), wasmUrl: PDF_WASM }); R.doc = await R.task.promise;
  if (!s.dir) { s.dir = await detectDir(R.doc); await patch("stories", id, { dir: s.dir }); enqueue("story:" + id); } // stories added before directions existed
  setDir(s.dir);
  R.session = { id: uuid(), storyId: s.id, title: s.title, start: Date.now(), end: Date.now(), fromPage: R.page, toPage: R.page, seen: new Set(), saved: false };
  s.lastOpened = Date.now(); await patch("stories", id, { lastOpened: s.lastOpened });
  await loadMarks(); audioOpen(); await draw(); $("#rLoading").classList.add("hidden");
  setTextView(pref("textView", "") === "1");
  showBars(true);
  if (opt.listen) { listen(true); return; }
  const hints = pref("wordHints", 0);
  if (hints < 3) { setPref("wordHints", hints + 1); setTimeout(() => R.story && toast(R.rtl ? "Press and hold a word to see its meaning from Radheef" : R.fitW ? "Scroll down to read. Bookmark and Tools are at the right edge" : "Bookmark and Tools stay in the corner while you read"), 4300); }
}
function setDir(dir){
  R.rtl = dir !== "ltr";
  reader.classList.toggle("rtl", R.rtl);
  $("#dirBtn").innerHTML = `<span>Pages turn ${dirLabel(dir)}</span><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 7h13l-4-4M17 17H4l4 4"/></svg>`;
}
$("#dirBtn").onclick = async () => {
  if (!R.story) return;
  R.story.dir = R.rtl ? "ltr" : "rtl";
  await patch("stories", R.story.id, { dir: R.story.dir }); enqueue("story:" + R.story.id);
  setDir(R.story.dir); draw();
  toast(`Pages now turn ${dirLabel(R.story.dir)}`);
};

async function closeReader(fromPop){
  $("#toast").classList.remove("show"); // a reading hint shouldn't linger on the shelf
  if (!R.story) return;
  audioStop(true);
  await saveSession(); R.session = null;
  R.task?.destroy(); R.task = null; R.doc = null; R.story = null;
  clearTimeout(barsT); setFullscreen(false);
  reader.classList.add("hidden"); $("#drawer").classList.remove("open"); document.body.style.overflow = "";
  document.body.classList.remove("turned"); if (turnLocked) { unlockScreen(); turnLocked = false; }
  if (R.turnBefore != null) { setPref("turn", R.turnBefore); R.turnBefore = null; applyTurn(); }
  closeWordPop(); stopScroll(); spread.innerHTML = ""; TV.on = false; TV.key = ""; $("#textView").classList.add("hidden"); reader.classList.remove("text-mode"); $("#tvBody").innerHTML = "";
  if (!fromPop) history.back();
  go(view);
  sync();
}
async function saveSession(){
  const S = R.session; if (!S) return;
  S.end = Date.now();
  if (S.end - S.start < 3000 && S.seen.size <= 1 && !S.saved) return; // ignore accidental taps
  await put("reads", { id: S.id, storyId: S.storyId, title: S.title, start: S.start, end: S.end, fromPage: S.fromPage, toPage: S.toPage, pagesViewed: S.seen.size });
  S.saved = true;
  await enqueue("log:" + S.id);
}
addEventListener("popstate", () => { if (R.story) closeReader(true); });
/* ================= Solitaire ================= */
// The game opens over everything on its own table, full screen in the Android app (like a book), and can be
// played sideways: the phone's screen is turned where it allows that, otherwise the table is turned on the screen
// (the same way as the reader). Its code (lib/solitaire.js) is loaded the first time the game is opened.
const game = $("#game");
let gameTurnLocked = false;
const gameWantTurn = () => pref("solTurn", "") === "1";
const gameTurned = () => game.classList.contains("turned");
function applyGameTurn(){
  const on = gameWantTurn() && !gameTurnLocked && innerHeight > innerWidth && !game.classList.contains("hidden");
  game.classList.toggle("turned", on); document.body.classList.toggle("turned", on);
  game.style.setProperty("--tw", innerHeight + "px"); game.style.setProperty("--th", innerWidth + "px");
}
async function setGameTurn(want){
  setPref("solTurn", want ? "1" : "");
  if (want && (window.VaahakaApp?.setLandscape || screen.orientation?.lock)) {
    try {
      await lockLandscape();
      await new Promise(r => setTimeout(r, 500));
      gameTurnLocked = innerWidth > innerHeight;
      if (!gameTurnLocked) unlockScreen();
    } catch { gameTurnLocked = false; }
  } else if (!want && gameTurnLocked) { unlockScreen(); gameTurnLocked = false; }
  applyGameTurn(); curMod()?.render();
  if (want && gameTurned()) toast("Turn your phone sideways to play");
}
// The game on the table (Shai Digu moved to its own app in 1.89).
const GAMES = { sol: { g: "Solitaire", src: "lib/solitaire.js", build: 4, root: "#solRoot" } };
let curGame = "sol";
const curMod = () => window[GAMES[curGame].g];
async function openSolitaire(){ return openGame("sol"); }
async function openGame(kind){
  curGame = kind; const G = GAMES[kind];
  Object.entries(GAMES).forEach(([k, v]) => $(v.root).classList.toggle("hidden", k !== kind));
  if (pref("fs", "on") === "on" && canFullscreen()) setFullscreen(true);
  game.classList.remove("hidden"); document.body.style.overflow = "hidden";
  history.pushState({ game: true }, "");
  if (gameWantTurn()) await setGameTurn(true); else applyGameTurn();
  try { await loadGame(kind); }
  catch { $(G.root).innerHTML = `<p style="padding:24px">Couldn't load the game. Check your internet and try again.</p>`; return; }
  curMod().show($(G.root), {
    toast, close: () => closeSolitaire(),
    turn: () => setGameTurn(!gameWantTurn()), wantTurn: gameWantTurn, turned: gameTurned,
    canFull: canFullscreen, isFull: () => fsOn, full: () => setFullscreen(!fsOn),
    sb: { url: SB_URL, key: SB_KEY },
  });
  if (kind === "sol" && !pref("solTip", "")) { setPref("solTip", "1"); setTimeout(() => toast("Tap a card to move it, or drag it. Tap the pack for more cards."), 600); }
}
// The game's code must be the version this app was made with. A stale copy kept by the phone's browser is
// thrown away and fetched again straight from the server.
async function loadGame(kind){
  const { g, src, build } = GAMES[kind];
  if (window[g]?.build === build) return;
  window[g] = undefined; await loadScript(src);
  if (window[g]?.build === build) return;
  window[g] = undefined; await loadScript(src, true);
  if (window[g]?.build !== build) throw new Error("old game code");
}
function closeSolitaire(fromPop){
  if (game.classList.contains("hidden")) return;
  curMod()?.hide();
  game.classList.add("hidden"); game.classList.remove("turned"); document.body.classList.remove("turned"); document.body.style.overflow = "";
  if (gameTurnLocked) { unlockScreen(); gameTurnLocked = false; }
  setFullscreen(false);
  if (!fromPop) history.back();
}
$("#openSol").onclick = openSolitaire;
addEventListener("popstate", () => { if (!game.classList.contains("hidden")) closeSolitaire(true); });
addEventListener("resize", () => { if (!game.classList.contains("hidden")) { applyGameTurn(); setTimeout(() => curMod()?.render(), 80); } });

document.addEventListener("visibilitychange", () => { if (document.hidden && R.session) saveSession().then(() => sync()); });
addEventListener("pagehide", () => { if (R.session) saveSession(); });

// A phone turned sideways: wide and short.
const phoneSideways = () => viewW() > viewH() && viewH() < 600;
function isTwo(){
  const l = pref("layout", "auto");
  if (l === "single") return false;
  if (l === "double") return viewW() > 560;
  return viewW() > viewH() && viewW() >= 820 && !phoneSideways(); // a sideways phone shows one page at a time
}
// One page across the whole width (a sideways phone): it is taller than the screen and scrolls up and down.
const fitWidth = () => !R.two && phoneSideways();
const scrolls = () => R.zoom > 1 || R.fitW;
// Sideways, the pages flow one after another and scroll up and down ("scroll view"), and the text size
// is chosen with the zoom buttons (it can also go smaller than the full width). It has its own zoom setting.
const minZoom = () => (R.fitW ? 0.5 : 1);
function loadZoom(){ const k = R.fitW ? "zoomSide" : "zoom"; if (R.zoomKey !== k) { R.zoomKey = k; R.zoom = clampZoom(+pref(k, R.fitW ? 0.75 : 1) || 1); } }
// In two-page mode page 1 (the cover) is alone on the right, then 2-3, 4-5 …
const spreadStart = p => (R.two ? (p <= 1 ? 1 : p - ((p - 2) % 2)) : p);
function pagesOf(start){ if (!R.two) return [start]; if (start === 1) return [null, 1]; return [start, start + 1 <= R.story.pages ? start + 1 : null]; }

async function renderCanvas(n, w, h){
  const page = await R.doc.getPage(n);
  const v1 = page.getViewport({ scale: 1 });
  const scale = Math.min(w / v1.width, h / v1.height);
  // Sharp text, but within the canvas size phones allow when zoomed in.
  const dpr = Math.max(1, Math.min(devicePixelRatio || 1, 2.5, Math.sqrt(16e6 / Math.max(1, w * h))));
  const vp = page.getViewport({ scale: scale * dpr });
  const c = document.createElement("canvas");
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  c.style.width = Math.floor(vp.width / dpr) + "px"; c.style.height = Math.floor(vp.height / dpr) + "px";
  await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
  return c;
}
async function pageSize(){
  const st = $("#stage"), cs = getComputedStyle(st), zoomed = st.classList.contains("zoomed"); // cs is live
  const sl = st.scrollLeft, stp = st.scrollTop;
  if (zoomed) st.classList.remove("zoomed"); // measure the fit-to-screen size
  const done = () => { if (zoomed) { st.classList.add("zoomed"); st.scrollLeft = sl; st.scrollTop = stp; } };
  const W = st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), H = st.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  done();
  const v = (await R.doc.getPage(Math.min(R.page, R.story.pages))).getViewport({ scale: 1 });
  const ratio = v.width / v.height;
  let w = R.two ? W / 2 : W, h = w / ratio;
  if (h > H) { h = H; w = h * ratio; }
  return { w: Math.floor(w * R.zoom), h: Math.floor(h * R.zoom) };
}
async function buildPages(start){
  const { w, h } = await pageSize();
  const list = pagesOf(start);
  const els = await Promise.all(list.map(async (n, i) => {
    const d = document.createElement("div");
    // Dhivehi spreads are mirrored (row-reverse): the first page of a pair sits on the right.
    const onLeft = R.rtl ? i === 1 : i === 0;
    d.className = "page " + (R.two ? (onLeft ? "left" : "right") : "single");
    d.style.width = w + "px"; d.style.height = h + "px";
    if (n) { d.dataset.n = n; d.appendChild(await renderCanvas(n, w, h)); if (R.marks.some(m => m.page === n)) d.insertAdjacentHTML("beforeend", '<span class="rib"></span>'); }
    else d.style.background = "transparent";
    return d;
  }));
  return { els, w, h };
}
async function draw(dir){
  if (!R.doc) return;
  if (dir) closeWordPop();
  R.two = isTwo(); R.fitW = fitWidth(); loadZoom();
  placeZoomBar();
  if (R.fitW) return drawScroll();
  stopScroll();
  R.page = Math.max(1, Math.min(R.story.pages, spreadStart(R.page)));
  const anim = dir && !scrolls() && pref("anim", "on") === "on" && !matchMedia("(prefers-reduced-motion: reduce)").matches;
  const old = anim ? [...spread.children] : null;
  const { els, w } = await buildPages(R.page);
  if (!R.story) return; // closed while drawing
  spread.className = "spread " + (R.two ? "two" : "one");
  if (anim && old.length) {
    // The page being turned: the outgoing page lies on top and rotates away.
    const turning = dir > 0 ? old[old.length - 1] : old[0];
    const flip = document.createElement("div");
    // Which way the page swings on screen: forward swings left in English books, right in Dhivehi ones.
    const swing = R.rtl ? -dir : dir;
    flip.className = "flip " + (swing > 0 ? "fwd" : "back");
    flip.style.width = w + "px";
    if (R.two) flip.style[swing > 0 ? "left" : "right"] = w + "px"; else flip.style.left = "0";
    if (turning?.firstChild) flip.appendChild(turning.firstChild);
    if (R.two && turning?.dataset.n == null) flip.style.background = "transparent";
    spread.replaceChildren(...els, flip);
    setTimeout(() => flip.remove(), 560);
  } else spread.replaceChildren(...els);
  spread.classList.remove("hidden");
  $("#stage").classList.toggle("zoomed", scrolls());
  if (dir && scrolls()) $("#stage").scrollTop = 0; // a new page starts at its top
  showZoom();
  // Track progress
  const visible = pagesOf(R.page).filter(Boolean);
  const top = Math.max(...visible);
  visible.forEach(n => R.session?.seen.add(n));
  if (R.session) R.session.toPage = top;
  $("#rSlider").value = R.page;
  $("#rPg").textContent = visible.length > 1 ? `${visible[0]}–${visible[1]} / ${R.story.pages}` : `${visible[0]} / ${R.story.pages}`;
  $("#rPrev").disabled = R.page <= 1; $("#rNext").disabled = top >= R.story.pages;
  updateMarkBtn();
  R.story.lastPage = top;
  const sid = R.story.id;
  patch("stories", sid, { lastPage: top, lastOpened: Date.now() }).then(() => { if (!personalOnDevice()) enqueue("story:" + sid); });
  // Pre-load next page so turning feels instant
  const nx = top + 1; if (nx <= R.story.pages) R.doc.getPage(nx);
}
/* ----- Scroll view (a phone turned sideways) ----- */
let scrollObs = null, scrollGen = 0, quietUntil = 0;
function stageWidth(){
  const st = $("#stage"), zoomed = st.classList.contains("zoomed"), sl = st.scrollLeft, stp = st.scrollTop;
  if (zoomed) st.classList.remove("zoomed");
  const cs = getComputedStyle(st), W = st.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (zoomed) { st.classList.add("zoomed"); st.scrollLeft = sl; st.scrollTop = stp; }
  return W;
}
function stopScroll(){ scrollObs?.disconnect(); scrollObs = null; scrollGen++; $("#stage").classList.remove("scrollview"); }
async function drawScroll(){
  const st = $("#stage"), gen = ++scrollGen;
  scrollObs?.disconnect();
  const v = (await R.doc.getPage(1)).getViewport({ scale: 1 });
  if (gen !== scrollGen || !R.story) return;
  const w = Math.floor(stageWidth() * R.zoom), h0 = Math.floor(w * v.height / v.width);
  const els = [];
  for (let n = 1; n <= R.story.pages; n++) {
    const d = document.createElement("div");
    d.className = "page single"; d.dataset.n = n; d.style.width = w + "px"; d.style.height = h0 + "px";
    if (R.marks.some(m => m.page === n)) d.insertAdjacentHTML("beforeend", '<span class="rib"></span>');
    els.push(d);
  }
  spread.className = "spread scroll"; spread.replaceChildren(...els); spread.classList.remove("hidden");
  st.classList.add("zoomed", "scrollview"); $("#rLoading").classList.add("hidden");
  showZoom();
  // Draw the pages near the screen; let go of the ones far away (phones have little memory for big pages).
  const near = new Set();
  scrollObs = new IntersectionObserver(entries => {
    for (const en of entries) {
      const d = en.target, n = +d.dataset.n;
      if (en.isIntersecting) { near.add(n); if (!d.querySelector("canvas") && !d.dataset.busy) paintPage(d, n, w, gen); }
      else { near.delete(n); d.querySelector("canvas")?.remove(); }
    }
  }, { root: st, rootMargin: "120% 0px" });
  els.forEach(d => scrollObs.observe(d));
  goToPage(R.page, R.frac || 0);
  onScroll(true);
}
async function paintPage(d, n, w, gen){
  d.dataset.busy = 1;
  try {
    const c = await renderCanvas(n, w, w * 20);
    if (gen !== scrollGen || !d.isConnected) return;
    const st = $("#stage"), above = d.offsetTop < st.scrollTop, oldH = d.offsetHeight;
    d.style.height = c.style.height; d.prepend(c);
    if (above) st.scrollTop += d.offsetHeight - oldH; // a page above changed height: keep the text in place
  } catch (e) { console.warn(e); } finally { delete d.dataset.busy; }
}
// Scrolls so page n is at the top of the screen (frac: how far down that page, 0–1).
function goToPage(n, frac = 0){
  const st = $("#stage"), d = spread.children[n - 1]; if (!d) return;
  quietUntil = Date.now() + 500;
  st.scrollTop = d.offsetTop - parseFloat(getComputedStyle(st).paddingTop) + frac * d.offsetHeight;
}
// Which page is being read: the one at the top third of the screen.
let scrollRaf = 0, lastTop = 0, saveT;
function onScroll(force){
  if (!R.fitW || !R.story || !scrollObs || !spread.children.length || spread.classList.contains("hidden")) return;
  const st = $("#stage"), y = st.scrollTop + st.clientHeight * 0.3;
  let n = 1; for (const d of spread.children) { if (d.offsetTop <= y) n = +d.dataset.n; else break; }
  const d = spread.children[n - 1];
  R.frac = d ? Math.max(0, Math.min(1, (st.scrollTop + parseFloat(getComputedStyle(st).paddingTop) - d.offsetTop) / d.offsetHeight)) : 0;
  // Hide the controls while reading down the page.
  if (Date.now() > quietUntil && Math.abs(st.scrollTop - lastTop) > 40 && !$("#drawer").classList.contains("open")) reader.classList.add("immersive");
  lastTop = st.scrollTop;
  if (!force && n === R.page && R.session?.seen.has(n)) return;
  R.page = n; R.session?.seen.add(n); if (R.session) R.session.toPage = n;
  $("#rSlider").value = n; $("#rPg").textContent = `${n} / ${R.story.pages}`;
  $("#rPrev").disabled = n <= 1; $("#rNext").disabled = n >= R.story.pages;
  updateMarkBtn();
  R.story.lastPage = n;
  clearTimeout(saveT); const sid = R.story.id;
  saveT = setTimeout(() => patch("stories", sid, { lastPage: n, lastOpened: Date.now() }).then(() => { if (!personalOnDevice()) enqueue("story:" + sid); }), 800);
}
$("#stage").addEventListener("scroll", () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; onScroll(); }); }, { passive: true });
// Taps and keys move one screen at a time, keeping a couple of lines from the last screen.
function screenStep(dir){
  const st = $("#stage"), max = st.scrollHeight - st.clientHeight;
  if (dir > 0 && st.scrollTop >= max - 2) { toast("The end"); return; }
  if (dir < 0 && st.scrollTop <= 2) { toast("This is the first page"); return; }
  quietUntil = Date.now() + 600;
  st.scrollBy({ top: dir * (st.clientHeight - 48), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
// In the scroll view the zoom buttons sit in the bottom bar, out of the text's way.
function placeZoomBar(){
  const z = $("#zoomBar"), bot = $(".bar-bot");
  if (R.fitW && z.parentElement !== bot) bot.insertBefore(z, $("#rPg"));
  else if (!R.fitW && z.parentElement === bot) reader.insertBefore(z, bot);
  z.classList.toggle("inbar", R.fitW);
}

async function turn(dir, byScreen){
  if (R.fitW) { if (byScreen) screenStep(dir); else { const n = R.page + dir; if (n < 1 || n > R.story.pages) toast(dir > 0 ? "The end" : "This is the first page"); else goToPage(n); } return; }
  if (R.busy || !R.doc) return;
  const step = R.two ? (dir > 0 ? (R.page === 1 ? 1 : 2) : (R.page <= 3 ? R.page - 1 : 2)) : 1;
  const next = R.page + dir * step;
  if (next < 1 || next > R.story.pages) { toast(dir > 0 ? "The end" : "This is the first page"); return; }
  R.busy = true; R.page = next;
  try { await draw(dir); } finally { setTimeout(() => R.busy = false, 120); }
}
async function jump(p){ if (R.fitW) { goToPage(p); return; } const dir = p > R.page ? 1 : -1; R.page = p; await draw(dir); }

$("#rPrev").onclick = () => turn(-1);
$("#rNext").onclick = () => turn(1);
$("#tapL").onclick = () => turn(R.rtl ? 1 : -1);
$("#tapR").onclick = () => turn(R.rtl ? -1 : 1);
$("#tapM").onclick = () => reader.classList.contains("immersive") ? showBars(false) : reader.classList.add("immersive");
$("#rClose").onclick = () => closeReader();
$("#rSlider").oninput = e => { const p = +e.target.value; $("#rPg").textContent = `${p} / ${R.story.pages}`; };
$("#rSlider").onchange = e => jump(+e.target.value);
addEventListener("keydown", e => {
  if (!R.story || $("#dlg").open || $("#rdlg").open || e.target.closest?.("input,textarea")) return;
  if (e.key === "PageDown" || e.key === " ") { e.preventDefault(); turn(1, true); }
  else if (e.key === "PageUp") { e.preventDefault(); turn(-1, true); }
  else if (R.fitW && (e.key === "ArrowDown" || e.key === "ArrowUp")) return; // the browser scrolls a little
  else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); turn((e.key === "ArrowLeft") === R.rtl ? 1 : -1, true); }
  else if (e.key === "Escape" && !$("#wordPop").classList.contains("hidden")) closeWordPop();
  else if (e.key === "Escape") { $("#drawer").classList.contains("open") ? $("#drawer").classList.remove("open") : closeReader(); }
  else if (e.key.toLowerCase() === "b") toggleMark();
  else if (e.key === "+" || e.key === "=") $("#zIn").click();
  else if (e.key === "-") $("#zOut").click();
  else if (e.key === "0") setZoom(R.fitW ? 0.75 : 1);
});
// Swipe to turn
let sx = null, sy = 0;
let sl0 = 0;
$("#stage").addEventListener("touchstart", e => {
  if (e.touches.length > 1) { sx = null; return; }
  ({ x: sx, y: sy } = lp(e.touches[0].clientX, e.touches[0].clientY)); sl0 = $("#stage").scrollLeft;
}, { passive: true });
$("#stage").addEventListener("touchend", e => {
  if (sx == null || pinch) return; const q = lp(e.changedTouches[0].clientX, e.changedTouches[0].clientY), dx = q.x - sx, dy = q.y - sy; sx = null;
  if (!(Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5)) return;
  if (scrolls()) {
    // Zoomed in: a swipe first moves across the page; it turns the page only from the page's edge.
    const st = $("#stage"), max = st.scrollWidth - st.clientWidth;
    const atEdge = max <= 2 || (dx < 0 ? sl0 >= max - 2 : sl0 <= 2);
    if (!atEdge) return;
  }
  if (e.cancelable) e.preventDefault(); turn((dx < 0) !== R.rtl ? 1 : -1);
});

/* ----- Zoom and page colour ----- */
const ZOOMS = [0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
const clampZoom = z => Math.min(4, Math.max(minZoom(), Math.round(z * 100) / 100));
function showZoom(){
  $("#zPct").textContent = Math.round(R.zoom * 100) + "%"; $("#zOut").disabled = R.zoom <= minZoom(); $("#zIn").disabled = R.zoom >= 4;
  $("#zPct").setAttribute("aria-label", R.fitW ? "Text size; tap to reset" : "Fit the whole page");
  $("#zOut").setAttribute("aria-label", R.fitW ? "Smaller text" : "Zoom out"); $("#zIn").setAttribute("aria-label", R.fitW ? "Bigger text" : "Zoom in");
}
// Changes the zoom keeping the point (cx, cy) on screen (default: the middle) where it was.
async function setZoom(z, cx, cy){
  z = clampZoom(z); if (!R.doc || z === R.zoom) return;
  if (R.fitW) { // keep reading the same line
    onScroll(); R.zoom = z; setPref(R.zoomKey, z); await drawScroll(); showBars(true); return;
  }
  const st = $("#stage"), r = lr(st);
  cx ??= r.left + r.width / 2; cy ??= r.top + r.height / 2;
  const sp = lr(spread), fx = (cx - sp.left) / sp.width, fy = (cy - sp.top) / sp.height;
  R.zoom = z; setPref(R.zoomKey || "zoom", z);
  await draw();
  const sp2 = lr(spread);
  st.scrollLeft += sp2.left + fx * sp2.width - cx;
  st.scrollTop += sp2.top + fy * sp2.height - cy;
  showBars(true);
}
$("#zIn").onclick = () => setZoom(ZOOMS.find(z => z > R.zoom + 0.01) ?? 4);
$("#zOut").onclick = () => setZoom([...ZOOMS].reverse().find(z => z < R.zoom - 0.01) ?? minZoom());
$("#zPct").onclick = () => setZoom(R.fitW ? 0.75 : R.zoom > 1 ? 1 : 2);
// Tapping a zoomed page: left / right third turns the page, the middle shows or hides the controls.
$("#stage").addEventListener("click", e => {
  if (!scrolls() || !R.doc || e.target.closest(".tapzone")) return;
  // While the tools are showing, one tap anywhere on the page hides them.
  if (!reader.classList.contains("immersive")) { if (!$("#drawer").classList.contains("open")) { clearTimeout(barsT); reader.classList.add("immersive"); } return; }
  const r = lr($("#stage")), x = (lp(e.clientX, e.clientY).x - r.left) / r.width;
  if (x < 0.25) turn(R.rtl ? 1 : -1, true); else if (x > 0.75) turn(R.rtl ? -1 : 1, true);
  else reader.classList.contains("immersive") ? showBars(false) : reader.classList.add("immersive");
});
// Pinch with two fingers to zoom: the page follows the fingers, then is drawn again sharply.
let pinch = null;
const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
$("#stage").addEventListener("touchstart", e => {
  if (e.touches.length !== 2 || !R.doc) return;
  const t = e.touches, { x: cx, y: cy } = lp((t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2), sp = lr(spread);
  pinch = { d0: dist(t), cx, cy, k: 1 };
  spread.style.transformOrigin = `${cx - sp.left}px ${cy - sp.top}px`;
}, { passive: true });
$("#stage").addEventListener("touchmove", e => {
  if (!pinch || e.touches.length !== 2) return;
  e.preventDefault();
  pinch.k = clampZoom(R.zoom * dist(e.touches) / pinch.d0) / R.zoom;
  spread.style.transform = `scale(${pinch.k})`;
}, { passive: false });
$("#stage").addEventListener("touchend", e => {
  if (!pinch || e.touches.length) return;
  const { k, cx, cy } = pinch;
  spread.style.transform = ""; spread.style.transformOrigin = "";
  setTimeout(() => { pinch = null; }, 50);
  if (Math.abs(k - 1) > 0.03) setZoom(R.zoom * k, cx, cy);
});
const TONES = { normal: "Normal", sepia: "Sepia", night: "Night" };
function setTone(t){
  if (!TONES[t]) t = "normal";
  reader.classList.remove("tone-normal", "tone-sepia", "tone-night"); reader.classList.add("tone-" + t);
  $("#zTone").innerHTML = `<i></i>${TONES[t]}`; $("#zTone").setAttribute("aria-label", `Page colour: ${TONES[t]}. Tap to change`);
}
$("#zTone").onclick = () => { const k = Object.keys(TONES), t = k[(k.indexOf(pref("tone", "normal")) + 1) % k.length]; setPref("tone", t); setTone(t); showBars(true); };
setTone(pref("tone", "normal"));
let rt; addEventListener("resize", () => { if (!R.doc) return; applyTurn(); if (R.fitW) onScroll(); clearTimeout(rt); rt = setTimeout(() => draw(), 200); });

/* ----- Press and hold a word: its meaning from Radheef ----- */
// The pages are drawn as pictures, but most PDFs also carry their text. The word under the finger is found
// from that text: Unicode Thaana as it is, or old "A_" Thaana fonts (stored as English letters) turned into Thaana.
const THAANA = /[\u0780-\u07B1]/;
const isFili = c => c >= "\u07A6" && c <= "\u07B0";
// Old fonts keep a Dhivehi line in screen order (left to right): put the letters back in reading order.
const clustersReversed = w => { const out = []; for (const c of w) { if (isFili(c) && out.length) out[out.length - 1] += c; else out.push(c); } return out.reverse().join(""); };
const pageText = new Map();
async function textOf(n){
  if (!pageText.has(n)) pageText.set(n, R.doc.getPage(n).then(p => p.getTextContent()).catch(() => ({ items: [] })));
  return pageText.get(n);
}
// Dhivehi PDFs store their text in many ways: whole lines, single letters, letters backwards, or no widths.
// So the words are found from the ink on the drawn page, and the letters under each word are gathered from the text.
function itemClusters(it, v, legacy){
  let s = (legacy ? toThaana(it.str) : it.str).replace(/[^\u0780-\u07B1 ]/g, "");
  const t = pdfjs.Util.transform(v.transform, it.transform), fh = Math.hypot(t[2], t[3]) || 10, left = t[4];
  // A full stop, comma and the like ends a word too.
  if (!s.trim()) return !legacy && /[^\s]/.test(it.str) && !/[A-Za-z0-9]/.test(it.str) ? [{ c: null, x: left + (it.width || 0) * v.scale / 2 }] : [];
  // A vowel sign on its own: it belongs to the letter it sits on.
  // (a space after it marks the end of the word, just left of that letter)
  if (!legacy && [...s.trim()].every(isFili)) return [{ c: s.trim(), x: left, fili: true }, ...(/\s$/.test(s) ? [{ c: null, x: left - fh * 0.25 }] : [])];
  // Vowel sign written before its letter means the text runs in screen order (left to right).
  // Decided over all the words: in screen order words start with a vowel sign; in reading order they end with one.
  const toks = s.trim().split(/\s+/), startF = toks.filter(w => isFili(w[0])).length, endF = toks.filter(w => isFili(w[w.length - 1])).length;
  const filiFirst = !legacy && (startF > endF || (startF === endF && isFili(s.trim()[0]))), cl = []; let hold = "";
  for (const c of s) {
    if (c === " ") { hold = ""; cl.push(null); }
    else if (isFili(c)) { if (filiFirst) hold += c; else if (cl.length && cl[cl.length - 1]) cl[cl.length - 1] += c; }
    else { cl.push(c + (filiFirst ? hold : "")); hold = ""; }
  }
  // Letters share the width; a space sits between the letters on either side of it.
  const m = cl.filter(Boolean).length || 1, w = (it.width || 0) * v.scale > 1 ? it.width * v.scale : m * fh * 0.5, ltr = legacy || filiFirst;
  const at = f => ltr ? left + f * w : left + w - f * w, step = ltr ? fh * 0.2 : -fh * 0.2;
  let i = 0;
  return cl.map(c => {
    if (!c) { const x = i === 0 ? at(0) - step : i >= m ? at(1) + step : at(i / m); return { c, x }; }
    const x = at((i + 0.5) / m), half = w / m / 2; i++;
    return { c, x, l: x - half, r: x + half };
  });
}
// Thaana as Word (and most programs) writes it: the letters of a line are drawn left to right, each vowel sign
// just before its letter. The PDF reader turns every piece of text around into reading order, which can leave
// a word's last vowel sign on the next word, or even on the next line. So each piece is turned back into drawing
// order, the whole page is read as one stream, and every vowel sign goes onto the letter drawn after it.
// A few programs put the vowel sign after its letter instead; Radheef decides which way the page reads better.
function pageStream(items, v){
  const out = [], spans = [];
  for (const it of items) {
    if (!it.str) continue;
    const t = pdfjs.Util.transform(v.transform, it.transform), fh = Math.hypot(t[2], t[3]) || 10;
    const rtl = it.dir === "rtl" && THAANA.test(it.str);
    // A moved vowel sign at the start of a piece comes with a space that isn't a real word gap.
    // Some Word PDFs map the "ު" sign to a space; a space between two Thaana letters is that lost sign.
    const str = rtl ? it.str.replace(/([\u0780-\u07A5]) (?=[\u0780-\u07A5])/g, "$1\u07AA") : it.str;
    const chars = [...(rtl ? str.replace(/^([\u07A6-\u07B0])\s+(?=[\u0780-\u07A5\u07B1])/, "$1") : str)]; if (rtl) chars.reverse();
    const wt = c => isFili(c) ? 0 : /\s/.test(c) ? 0.5 : 1, tot = chars.reduce((a, c) => a + wt(c), 0) || 1;
    const w = (it.width || 0) * v.scale > 1 ? it.width * v.scale : 0; // a piece with no width sits at its spot
    if (w > 0 && /[\u0780-\u07A5\u07B1]/.test(it.str)) spans.push({ l: t[4], r: t[4] + w, base: t[5], fh });
    let acc = 0;
    for (const c of chars) { const k = wt(c); out.push({ c, x: t[4] + (acc + k / 2) / tot * w, hw: k / tot * w / 2, base: t[5], fh }); acc += k; }
  }
  // Pieces of a line with a visible gap between them are separate words, even with no space stored.
  const lines = [];
  for (const sp of spans.sort((a, b) => a.base - b.base)) {
    const ln = lines.find(L => Math.abs(L.base - sp.base) < sp.fh * 0.5);
    ln ? ln.list.push(sp) : lines.push({ base: sp.base, list: [sp] });
  }
  for (const L of lines) {
    L.list.sort((a, b) => a.l - b.l);
    for (let i = 1; i < L.list.length; i++) {
      const a = L.list[i - 1], b = L.list[i];
      if (b.l - Math.max(a.r, ...L.list.slice(0, i).map(o => o.r)) > a.fh * 0.55) out.push({ c: " ", x: (a.r + b.l) / 2, hw: 0, base: L.base, fh: a.fh });
    }
  }
  return out;
}
function streamClusters(st, markFirst){
  const res = []; let pend = "", last = null;
  st.forEach((g, q) => {
    if (isFili(g.c)) { if (markFirst) pend += g.c; else if (last) last.c += g.c; return; }
    if (THAANA.test(g.c)) { last = { c: g.c + (markFirst ? pend : ""), x: g.x, l: g.x - g.hw, r: g.x + g.hw, base: g.base, fh: g.fh, ii: 0, q }; pend = ""; res.push(last); return; }
    if (/[\u0000-\u001f]/.test(g.c)) return;
    res.push({ c: null, x: g.x, base: g.base, fh: g.fh, ii: 0, q }); // a space, full stop or number ends a word
  });
  return res;
}
const pageMode = new Map();
function pageClusters(n, items, v){
  const st = pageStream(items, v);
  if (!pageMode.has(n)) {
    // Words in drawing order, read back right to left; the way more of them are real words wins.
    const score = markFirst => {
      const words = []; let cur = [];
      for (const o of streamClusters(st, markFirst)) { if (o.c) cur.push(o.c); else { if (cur.length > 1) words.push(cur.reverse().join("")); cur = []; } }
      return RDB ? words.slice(0, 150).filter(w => RDB.exact.has(fold(w))).length : 0;
    };
    pageMode.set(n, score(false) > score(true) ? false : true);
  }
  return streamClusters(st, pageMode.get(n));
}
// Columns of ink across one line of the drawn page, grouped into words.
function inkWords(cv, rect, top, bottom, fh, spaces, want = 0, bounds = null){
  try {
    const k = cv.width / rect.width, y0 = Math.max(0, Math.floor(top * k)), y1 = Math.min(cv.height, Math.ceil(bottom * k)), W = cv.width, H = y1 - y0;
    if (H < 2) return null;
    const px = cv.getContext("2d").getImageData(0, y0, W, H).data, lum = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) lum[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
    const sorted = Uint8Array.from(lum).sort(), bg = sorted[sorted.length >> 1];
    const ink = (x, y) => Math.abs(lum[y * W + x] - bg) > 70;
    const runs = []; let a = -1;
    for (let x = 0; x <= W; x++) {
      let on = false; if (x < W) for (let y = 0; y < H; y++) if (ink(x, y)) { on = true; break; }
      if (on && a < 0) a = x; else if (!on && a >= 0) { runs.push([a, x]); a = -1; }
    }
    if (!runs.length || runs.length > 400) return null;
    // A word gap is clearly wider than the gaps between letters; a space in the text also marks one.
    const gaps = runs.slice(1).map((r, i) => ({ l: runs[i][1] / k, r: r[0] / k, w: (r[0] - runs[i][1]) / k }));
    const brk = gaps.map(g => g.w >= fh * 0.6);
    if (want >= 1 && gaps.length >= want - 1) {
      // The text says how many words the line has and roughly where each one ends:
      // the line breaks at the real gap nearest each word end (wider gaps preferred), or else at the widest gaps.
      brk.fill(false);
      if (bounds?.length === want - 1) {
        const pairs = [];
        bounds.forEach((x, bi) => gaps.forEach((g, gi) => { if (g.w < fh * 0.06) return; const dd = x < g.l ? g.l - x : x > g.r ? x - g.r : 0; if (dd < fh * 1.5) pairs.push({ bi, gi, cost: dd - Math.min(g.w, fh * 0.4) * 0.5 }); }));
        pairs.sort((p, q) => p.cost - q.cost);
        const usedB = new Set(), usedG = new Set();
        for (const o of pairs) if (!usedB.has(o.bi) && !usedG.has(o.gi)) { usedB.add(o.bi); usedG.add(o.gi); brk[o.gi] = true; }
        let left = want - 1 - usedB.size;
        if (left > 0) gaps.map((g, i) => [g.w, i]).filter(([, i]) => !brk[i]).sort((p, q) => q[0] - p[0]).slice(0, left).forEach(([, i]) => { brk[i] = true; });
      } else gaps.map((g, i) => [g.w, i]).sort((p, q) => q[0] - p[0]).slice(0, want - 1).forEach(([, i]) => { brk[i] = true; });
    } else if (spaces.length) {
      // Each space in the text takes its own real gap in the ink nearby: word gaps are the wider ones.
      const pairs = [];
      spaces.forEach((x, si) => gaps.forEach((g, gi) => { if (g.w < fh * 0.08) return; const dd = x < g.l ? g.l - x : x > g.r ? x - g.r : 0; if (dd <= fh * 1.2) pairs.push({ si, gi, dd, w: g.w }); }));
      pairs.sort((p, q) => q.w - p.w || p.dd - q.dd);
      const usedS = new Set(), usedG = new Set();
      for (const o of pairs) if (!usedS.has(o.si) && !usedG.has(o.gi)) { usedS.add(o.si); usedG.add(o.gi); brk[o.gi] = true; }
    } else {
      // No spaces stored: a word gap is clearly wider than the gaps between letters.
      const g = gaps.map(o => o.w).sort((p, q) => p - q), minT = fh * 0.18; let th = fh * 0.33, jump = 0;
      for (let i = 0; i + 1 < g.length; i++) if (g[i + 1] >= minT && g[i + 1] - g[i] > jump) { jump = g[i + 1] - g[i]; th = (g[i] + g[i + 1]) / 2; }
      th = Math.max(minT, Math.min(fh * 0.7, th));
      gaps.forEach((o, i) => { if (o.w >= th) brk[i] = true; });
    }
    const words = []; let cur = [runs[0][0], runs[0][1]];
    runs.slice(1).forEach((r, i) => { if (brk[i]) { words.push(cur); cur = [r[0], r[1]]; } else cur[1] = r[1]; });
    words.push(cur);
    return words.map(([l, r]) => {
      let t = H, b = 0; for (let y = 0; y < H; y++) for (let x = l; x < r; x++) if (ink(x, y)) { if (y < t) t = y; if (y > b) b = y; break; }
      return { l: l / k, r: r / k, t: (y0 + t) / k, b: (y0 + b + 1) / k };
    });
  } catch { return null; }
}
async function wordAt(x, y){
  const d = document.elementsFromPoint(x, y).map(e => e.closest?.(".page[data-n]")).find(Boolean);
  const cv = d?.querySelector("canvas"); if (!cv) return null;
  const n = +d.dataset.n, rect = lr(cv), q = lp(x, y), px = q.x - rect.left, py = q.y - rect.top;
  const page = await R.doc.getPage(n), v1 = page.getViewport({ scale: 1 }), v = page.getViewport({ scale: rect.width / v1.width });
  const allItems = (await textOf(n)).items, items = allItems.filter(it => it.str && it.str.trim());
  if (!items.length) return { n, d, none: true, hasText: false };
  // The line under the finger: Thaana first, then old-font text in a Dhivehi story.
  const thaana = items.some(it => THAANA.test(it.str)), latin = items.some(it => /[A-Za-z]/.test(it.str));
  const legacy = !thaana && latin && R.rtl;
  let best = null;
  for (const it of items) {
    if (!(thaana ? THAANA.test(it.str) : /[A-Za-z]/.test(it.str))) continue;
    const t = pdfjs.Util.transform(v.transform, it.transform), fh = Math.hypot(t[2], t[3]) || 10;
    const top = t[5] - fh * 0.95, bottom = t[5] + fh * 0.4;
    const dy = py < top ? top - py : py > bottom ? py - bottom : 0, mid = Math.abs(py - (t[5] - fh * 0.3));
    const score = dy * 4 + mid;
    if (!best || score < best.score) best = { score, dy, base: t[5], fh };
  }
  if (!best || best.dy > best.fh * 0.6) return { n, d, none: true, hasText: true };
  if (!thaana && !legacy) return { n, d, english: true };
  const { base, fh } = best;
  const line = items.filter(it => { const t = pdfjs.Util.transform(v.transform, it.transform); return Math.abs(t[5] - base) < fh * 0.5; });
  let all, cl;
  // Pages drawn one letter per piece (Chrome-made PDFs) keep each vowel sign next to its letter.
  const th = items.filter(it => /[\u0780-\u07B1]/.test(it.str)), perGlyph = th.length > 8 && th.filter(it => [...it.str.trim()].length <= 2).length > th.length * 0.7;
  if (thaana && !perGlyph) {
    // Unicode Thaana: rebuilt from the page's drawing order (see pageClusters).
    cl = pageClusters(n, allItems, v).filter(o => Math.abs(o.base - base) < fh * 0.5);
    all = [];
  } else {
    all = line.flatMap((it, ii) => itemClusters(it, v, legacy).map((o, q) => Object.assign(o, { ii, q }))); cl = all.filter(o => !o.fili);
  }
  for (const f of all.filter(o => o.fili)) {
    // A letter carries one vowel sign, which the PDF places near the letter's left edge.
    const cost = o => (/[\u07A6-\u07B0]/.test(o.c) ? 100 : 0) + (f.x >= o.l - 1 && f.x <= o.r + 1 ? 0 : 20) + Math.abs(f.x - (o.l + (o.r - o.l) * 0.25));
    const on = cl.filter(o => o.c).sort((p, q) => cost(p) - cost(q))[0];
    if (on) on.c += f.c;
  }
  const letters = cl.filter(o => o.c), spaces = cl.filter(o => !o.c).map(o => o.x);
  if (!letters.length) return { n, d, none: true, hasText: true };
  const tokens = []; { let cur = null; for (const o of [...cl].sort((p, q) => q.x - p.x)) { if (!o.c) { cur = null; continue; } if (!cur) tokens.push(cur = []); cur.push(o); } }
  // Where each word ends, from the text: halfway between one word's left edge and the next word's right edge.
  const edge = (t, side) => side === "l" ? Math.min(...t.map(o => o.l ?? o.x)) : Math.max(...t.map(o => o.r ?? o.x));
  const bounds = tokens.slice(1).map((t, i) => (edge(tokens[i], "l") + edge(t, "r")) / 2);
  let boxes = inkWords(cv, rect, base - fh * 1.05, base + fh * 0.5, fh, spaces, thaana ? tokens.length : 0, thaana ? bounds : null);
  const inked = !!boxes?.length;
  if (!inked) {
    // No ink to go by: split the letters at the spaces.
    boxes = []; let cur = null;
    [...cl].sort((p, q) => q.x - p.x).forEach(o => { if (!o.c) { cur = null; return; } if (!cur) boxes.push(cur = { l: o.x, r: o.x, t: base - fh * 0.85, b: base + fh * 0.35 }); cur.l = Math.min(cur.l, o.x - fh * 0.25); cur.r = Math.max(cur.r, o.x + fh * 0.25); });
  }
  // Best case: the text has as many words as the printed line, so they pair up in reading order.
  // (Where a PDF keeps a whole line as one piece, a letter's spot is only an estimate and can drift into the next word.)
  let paired = null;
  if (inked && tokens.length) {
    let bs = [...boxes].sort((p, q) => q.r - p.r);
    if (bs.length !== tokens.length) bs = bs.filter(b => b.r - b.l >= fh * 0.4); // a lone comma or dash
    if (bs.length === tokens.length) paired = bs.map((box, i) => ({ box, word: tokens[i].map(o => o.c).join("") }));
  }
  const list = paired || byPlace();
  function byPlace(){
  const pad = fh * 0.12, groups = boxes.map(() => []);
  for (const o of letters) {
    let bi = boxes.findIndex(b => o.x >= b.l - pad && o.x <= b.r + pad);
    if (bi < 0) bi = boxes.reduce((m, b, i) => { const dd = Math.min(Math.abs(o.x - b.l), Math.abs(o.x - b.r)); return dd < m.d ? { d: dd, i } : m; }, { d: fh, i: -1 }).i;
    if (bi >= 0) groups[bi].push(o);
  }
  // Reading order: right to left. Where the ink shows no gap but the text has a space, the word is split there too.
  const gapIn = (a, b) => a.ii === b.ii && cl.some(o => !o.c && o.ii === a.ii && o.q > Math.min(a.q, b.q) && o.q < Math.max(a.q, b.q));
  const list = [];
  boxes.forEach((box, i) => {
    const ls = groups[i].sort((p, q) => q.x - p.x); let cur = [], r = box.r;
    ls.forEach((o, j) => {
      if (j && gapIn(ls[j - 1], o)) { const cut = ((ls[j - 1].l ?? ls[j - 1].x) + (o.r ?? o.x)) / 2; list.push({ box: { ...box, l: cut, r }, word: cur.map(c => c.c).join("") }); cur = []; r = cut; }
      cur.push(o);
    });
    if (cur.length) list.push({ box: { ...box, r }, word: cur.map(c => c.c).join("") });
  });
  return list.sort((p, q) => q.box.r - p.box.r);
  }
  if (!list.length) return { n, d, none: true, hasText: true };
  let k = list.findIndex(o => px >= o.box.l - 2 && px <= o.box.r + 2);
  // Next to a word is fine; out past the end of a line is not.
  if (k < 0) k = list.reduce((m, o, i) => { const dd = Math.min(Math.abs(px - o.box.l), Math.abs(px - o.box.r)); return dd < m.d ? { d: dd, i } : m; }, { d: fh * 0.7, i: -1 }).i;
  if (k < 0) return { n, d, none: true, hasText: true };
  return { n, d, cv, rect, k, list, legacy };
}
// For old fonts both letter orders are tried; the one Radheef knows wins.
function bestForm(word, legacy){
  const r = searchRadheef(word);
  if (r && (r.exact.length || r.stem.length)) return word;
  // Letters that came out backwards: the turned-around word is used only if Radheef knows it exactly.
  const back = clustersReversed(word), rb = back !== word && searchRadheef(back);
  if (rb && (rb.exact.length || (legacy && rb.stem.length))) return back;
  return word;
}
function highlightWord(hit, i){
  document.querySelectorAll(".word-hl").forEach(e => e.remove());
  if (!hit?.list) return;
  const b = hit.list[i].box, crect = lr(hit.cv), prect = lr(hit.d);
  const el = document.createElement("div"); el.className = "word-hl";
  Object.assign(el.style, { left: (crect.left - prect.left + b.l - 3) + "px", top: (crect.top - prect.top + b.t - 3) + "px", width: (b.r - b.l + 6) + "px", height: (b.b - b.t + 6) + "px" });
  hit.d.appendChild(el);
}
let wpHit = null;
// The meaning of a word, shown in the panel.
function renderMeaning(word){
  $("#wpWord").textContent = word; $("#wpMore").dataset.w = word;
  const r = searchRadheef(word);
  let html = "";
  if (r?.exact.length) html = r.exact.map(entryHTML).join("");
  else if (r?.stem.length) html = `<div class="wp-label">Closest match</div>` + r.stem.map(entryHTML).join("");
  else if (r?.starts.length) html = `<div class="wp-label">Words that start like this</div>` + r.starts.slice(0, 4).map(entryHTML).join("");
  else html = `<div class="wp-miss"><b>Not found in Radheef</b>If the word above doesn't match the page, correct it and search again.<br><button type="button" class="btn" data-fix>Correct the word</button></div>`;
  $("#wpBody").innerHTML = html; $("#wpBody").scrollTop = 0;
  remember(word);
}
function showMeaning(i){
  const hit = wpHit, word = bestForm(hit.list[i].word, hit.legacy);
  highlightWord(hit, i); endFix();
  renderMeaning(word);
  // The words around it, in case the finger landed next to the one wanted.
  const from = Math.max(0, i - 3), to = Math.min(hit.list.length, i + 4);
  $("#wpNear").innerHTML = hit.list.slice(from, to).map((o, j) => o.word ? `<button type="button" class="pill dv${from + j === i ? " on" : ""}" data-wi="${from + j}">${esc(bestForm(o.word, hit.legacy))}</button>` : "").join("");
  $("#wpNearLbl").classList.toggle("hidden", to - from < 2);
  $("#wordPop").classList.remove("hidden");
}
// Correct the word: the PDF's text can be wrong, so the reader can type the word as it is printed.
function startFix(){
  const w = $("#wpWord").textContent;
  $("#wordPop").classList.add("fixing"); $("#wpIn").value = w;
  $("#wpIn").focus(); try { $("#wpIn").setSelectionRange(0, w.length); } catch {}
}
function endFix(){ $("#wordPop").classList.remove("fixing"); $("#wpIn").blur(); }
$("#wpEdit").onclick = startFix;
$("#wpWord").onclick = startFix;
$("#wpBody").addEventListener("click", e => { if (e.target.closest("[data-fix]")) startFix(); });
$("#wpIn").addEventListener("input", e => {
  if (!phonOn()) return;
  const el = e.target, pos = el.selectionStart, v = toThaana(el.value);
  if (v !== el.value) { el.value = v; el.setSelectionRange(pos, pos); }
});
$("#wpIn").addEventListener("keydown", e => { if (e.key === "Escape") { e.preventDefault(); endFix(); } });
$("#wpFix").addEventListener("submit", e => {
  e.preventDefault();
  const w = $("#wpIn").value.trim(); if (!w) { $("#wpIn").focus(); return; }
  endFix(); renderMeaning(w);
  $("#wpNear").querySelectorAll(".pill.on").forEach(b => b.classList.remove("on"));
});
function closeWordPop(){ endFix(); $("#wordPop").classList.add("hidden"); document.querySelectorAll(".word-hl").forEach(e => e.remove()); wpHit = null; }
async function lookUpAt(x, y){
  if (!R.doc) return;
  await loadRadheef().catch(() => {}); // also helps read the page's letters the right way round
  const hit = await wordAt(x, y).catch(e => { console.warn(e); return null; });
  if (!hit) return;
  if (hit.none) { toast(hit.hasText ? "No word there. Press and hold right on a word." : "This page is a picture with no text, so words can't be looked up here. Use Radheef to type the word."); return; }
  if (hit.english) { toast("Radheef has Dhivehi words only"); return; }
  try { await loadRadheef(); } catch { toast("Radheef could not be loaded. Connect to the internet once and try again."); return; }
  $("#toast").classList.remove("show"); clearTimeout(toastT);
  wpHit = hit; showMeaning(hit.k);
  if (navigator.vibrate) try { navigator.vibrate(12); } catch {}
}
$("#wpNear").addEventListener("click", e => { const b = e.target.closest("[data-wi]"); if (b && wpHit) showMeaning(+b.dataset.wi); });
$("#wpClose").onclick = closeWordPop;
$("#wpMore").onclick = () => { const w = $("#wpMore").dataset.w; closeWordPop(); openRadheef(); showWord(w); };
// Press and hold (under half a second). A finger always wobbles a little, and the page may scroll a few
// pixels under it, so only a clear move (a swipe or scroll) cancels the press.
let lpT = null, lpX = 0, lpY = 0, lpX0 = 0, lpY0 = 0, lpS = 0, lpEat = false;
const LP_MOVE = 16, stageEl = $("#stage");
stageEl.addEventListener("pointerdown", e => {
  lpEat = false;
  if (!R.doc || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
  clearTimeout(lpT); lpX = lpX0 = e.clientX; lpY = lpY0 = e.clientY; lpS = stageEl.scrollTop + stageEl.scrollLeft;
  lpT = setTimeout(() => { lpT = null; if (pinch) return; lpEat = true; lookUpAt(lpX, lpY); }, 450);
});
const lpCancel = () => { clearTimeout(lpT); lpT = null; };
const lpMove = (x, y) => { if (!lpT) return; lpX = x; lpY = y; if (Math.hypot(x - lpX0, y - lpY0) > LP_MOVE) lpCancel(); };
stageEl.addEventListener("pointermove", e => { if (e.isPrimary) lpMove(e.clientX, e.clientY); });
// Touch moves keep coming even after the browser has started to pan, unlike pointer moves.
stageEl.addEventListener("touchmove", e => { if (e.touches.length > 1) lpCancel(); else lpMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
stageEl.addEventListener("touchstart", e => { if (e.touches.length > 1) lpCancel(); }, { passive: true });
["pointerup", "touchend"].forEach(t => stageEl.addEventListener(t, lpCancel));
stageEl.addEventListener("scroll", () => { if (lpT && Math.abs(stageEl.scrollTop + stageEl.scrollLeft - lpS) > LP_MOVE) lpCancel(); }, { passive: true });
$("#stage").addEventListener("contextmenu", e => e.preventDefault());
// The tap that ends a press-and-hold must not also turn the page or toggle the controls.
// A tap on the page while the meaning is showing just closes it.
reader.addEventListener("click", e => {
  if (!e.target.closest("#stage")) return;
  if (lpEat) { lpEat = false; e.stopImmediatePropagation(); e.preventDefault(); return; }
  if (!$("#wordPop").classList.contains("hidden")) { e.stopImmediatePropagation(); e.preventDefault(); closeWordPop(); }
}, true);


/* ----- Read aloud: recorded readings, one per page -----
   The library owner records a page in the reader (Listen → Record); children tap Listen and the story is read
   to them, turning the pages by itself. Recordings stay on this device ("audio" store) and, when logged in, go to
   the account next to the PDF (<owner>/<story>.a<page>.<ext>) with a list of them (<story>.audio.json), so the
   owner's other phones and the people reading the library get them too. */
const AU = { on: false, run: 0, el: null, url: "", rec: null, stream: null, chunks: [], t0: 0, tick: 0, page: 0, shown: "" };
const AUD_TYPES = [["audio/webm;codecs=opus", "webm"], ["audio/mp4", "m4a"], ["audio/webm", "webm"], ["audio/ogg;codecs=opus", "ogg"]];
const audKey = (sid, n) => `${sid}:${n}`;
const audList = st => st?.audio || {};
const canRecord = () => !isReader() && !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
async function audioFiles(sid){
  // Every recording file of a story in this account (to delete them with the story).
  try {
    const r = await ok(await sb(`/storage/v1/object/list/stories`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefix: SB.uid, search: sid + ".a", limit: 1000 }) }), "Listing files");
    return (await r.json()).map(f => `${SB.uid}/${f.name}`).filter(p => p.startsWith(`${SB.uid}/${sid}.a`));
  } catch { return []; }
}
async function pushAudio(sid, n){
  const st = await get("stories", sid); if (!st || st.syncError) return;
  const a = audList(st)[n], c = a && await get("audio", audKey(sid, n));
  if (a && c) await upload(filePath(sid, `a${n}.${a.ext}`), c.blob, a.type);
  else { const old = (await audioFiles(sid)).filter(p => new RegExp(`\\.a${n}\\.[a-z0-9]+$`).test(p)); if (old.length) await removeFiles(old); }
  const list = JSON.stringify({ v: 1, pages: audList(st) });
  await upload(filePath(sid, "audio.json"), new Blob([list], { type: "application/json" }), "application/json");
}
// The account's list of recordings for this story; recordings that changed are fetched again when played.
async function refreshAudioList(st){
  if (!loggedIn() && !isReader() || !(st.uploaded || st.ownerId) || !navigator.onLine) return;
  if ((await keys("queue")).some(k => String(k).startsWith(`aud:${st.id}:`))) return; // this phone's own changes aren't sent yet
  let pages;
  try { pages = JSON.parse(await (await download(storyPath(st, "audio.json"))).text())?.pages || {}; }
  catch (e) { if (e instanceof HttpErr && (e.status === 400 || e.status === 404)) pages = {}; else return; }
  const mine = audList(st);
  if (JSON.stringify(pages) === JSON.stringify(mine)) return;
  for (const [n, a] of Object.entries(mine)) if (!pages[n] || pages[n].at !== a.at) await del("audio", audKey(st.id, n));
  st.audio = pages; await patch("stories", st.id, { audio: pages });
  if (R.story?.id === st.id) { R.story.audio = pages; audioUI(); }
}
async function clipBlob(st, n){
  const a = audList(st)[n]; if (!a) return null;
  const c = await get("audio", audKey(st.id, n));
  if (c && c.at === a.at) return c.blob;
  if (!loggedIn() && !isReader()) return null;
  try { const blob = await download(storyPath(st, `a${n}.${a.ext}`)); await put("audio", { id: audKey(st.id, n), storyId: st.id, page: +n, at: a.at, blob }); return blob; }
  catch { return null; }
}
const shownPages = () => (R.fitW ? [R.page] : pagesOf(R.page).filter(Boolean));
function audioOpen(){
  audioStop(true);
  AU.page = 0; AU.shown = "";
  $("#audBar").classList.add("hidden");
  audioUI();
  if (R.story) refreshAudioList(R.story);
}
function audioUI(){
  const st = R.story; if (!st) return;
  const has = Object.keys(audList(st)).length > 0, owner = !isReader();
  $("#rAud").classList.toggle("hidden", !has && !owner);
  $("#rAud").classList.toggle("on", AU.on);
  $("#rAud span").textContent = AU.on ? "Stop" : has ? "Listen" : "Record";
  $("#rAud").setAttribute("aria-label", AU.on ? "Stop reading aloud" : has ? "Listen to this story" : "Record yourself reading this story");
  $("#abListen").textContent = AU.on ? "Stop" : "Listen";
  $("#abListen").disabled = !has;
  $("#abRecRow").classList.toggle("hidden", !owner);
  const pg = shownPages(); if (!pg.includes(AU.page)) AU.page = pg[0] || R.page;
  const a = audList(st)[AU.page];
  $("#abPage").textContent = `Page ${AU.page}${pg.length > 1 ? " ⇄" : ""}`;
  $("#abPage").disabled = pg.length < 2;
  $("#abPlay").disabled = !a || !!AU.rec; $("#abDel").disabled = !a || !!AU.rec;
  const n = Object.keys(audList(st)).length;
  $("#abNote").textContent = AU.rec ? `Recording page ${AU.page}… ${Math.floor((Date.now() - AU.t0) / 1000)}s`
    : !owner ? "" : a ? `Page ${AU.page} is recorded${a.dur ? ` (${Math.round(a.dur)}s)` : ""}. ${n} of ${st.pages} pages.`
    : `${n} of ${st.pages} pages recorded.`;
}
// Called on every page change (from updateMarkBtn).
function audioOnPage(){
  if (!R.story) return;
  if (TV.on) renderTextView();
  const key = shownPages().join(",");
  if (key === AU.shown) { audioUI(); return; }
  AU.shown = key;
  if (AU.rec) stopRecording(); // a page turn ends the recording, which is kept for the page it was made on
  audioUI();
  if (AU.on) playFromHere();
}
function stopPlayback(){ AU.run++; if (AU.el) { AU.el.pause(); AU.el = null; } if (AU.url) { URL.revokeObjectURL(AU.url); AU.url = ""; } }
function audioStop(quiet){ stopPlayback(); AU.on = false; if (AU.rec) stopRecording(true); if (!quiet) audioUI(); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function playClip(st, n, run){
  const blob = await clipBlob(st, n); if (!blob || run !== AU.run) return false;
  if (AU.url) URL.revokeObjectURL(AU.url);
  AU.url = URL.createObjectURL(blob); AU.el = new Audio(AU.url);
  await new Promise(res => { AU.el.onended = AU.el.onerror = res; AU.el.play().catch(res); });
  return true;
}
// Reads the pages on screen, then turns the page and carries on until the end of the story.
async function playFromHere(){
  stopPlayback(); const run = AU.run, st = R.story; if (!st || !AU.on) return;
  let played = false;
  for (const n of shownPages()) { if (run !== AU.run) return; if (audList(st)[n]) played = (await playClip(st, n, run)) || played; }
  if (run !== AU.run || !AU.on) return;
  const last = Math.max(...shownPages());
  if (last >= st.pages) { AU.on = false; audioUI(); toast("The end"); return; }
  if (!Object.keys(audList(st)).some(n => +n > last)) { AU.on = false; audioUI(); toast("No more recorded pages"); return; }
  await sleep(played ? 900 : 4000); // pages without a recording stay a few seconds for the pictures
  if (run === AU.run && AU.on) turn(1);
}
function listen(on){
  if (!R.story) return;
  if (on && !Object.keys(audList(R.story)).length) { toast("No pages are recorded yet"); return; }
  AU.on = on; audioUI();
  if (on) { reader.classList.add("immersive"); playFromHere(); } else stopPlayback();
}
$("#rAud").onclick = () => {
  if (AU.on) { listen(false); return; }
  if (isReader()) { listen(true); return; }
  $("#audBar").classList.toggle("hidden"); audioUI();
};
$("#abClose").onclick = () => { if (AU.rec) stopRecording(); $("#audBar").classList.add("hidden"); };
$("#abListen").onclick = () => { $("#audBar").classList.add("hidden"); listen(!AU.on); };
$("#abPage").onclick = () => { const pg = shownPages(); if (pg.length > 1 && !AU.rec) { AU.page = pg[(pg.indexOf(AU.page) + 1) % pg.length]; audioUI(); } };
$("#abPlay").onclick = async () => { if (!R.story) return; AU.on = false; stopPlayback(); await playClip(R.story, AU.page, AU.run); };
$("#abDel").onclick = async () => {
  const st = R.story, n = AU.page; if (!st || !audList(st)[n]) return;
  if (!await ask("Delete recording?", `<p style="margin:0">Your reading of page ${n} will be deleted.</p>`, "Delete")) return;
  stopPlayback(); await deleteRecording(st, n); audioUI();
};
async function deleteRecording(st, n){
  await del("audio", audKey(st.id, n));
  const list = { ...audList(st) }; delete list[n]; st.audio = list; await patch("stories", st.id, { audio: list });
  if (R.story?.id === st.id) R.story.audio = list;
  enqueue(`aud:${st.id}:${n}`); toast(`Recording of page ${n} deleted`);
}
$("#abRec").onclick = () => (AU.rec ? stopRecording() : startRecording());
async function startRecording(){
  if (!R.story || AU.rec) return;
  if (!canRecord()) { toast("This browser can't record sound"); return; }
  stopPlayback(); AU.on = false;
  try { AU.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch {
    if (inAndroidApp && !window.VaahakaApp?.canRecord) ask("Update the app", `<p style="margin:0">Recording needs the newest Android app. <a href="https://huxsiraj-gif.github.io/story-shelf/dhivehi-vaahaka.apk" target="_blank" rel="noopener">Download it here</a>, install it over this one, then tap Record again. Your stories and recordings stay.</p>`, "OK", true);
    else if (inAndroidApp) ask("Allow the microphone", `<p style="margin:0">Tap Record again and choose <b>Allow</b>. If Android doesn't ask, open the phone's <b>Settings → Apps → Dhivehi Vaahaka → Permissions → Microphone</b> and allow it.</p>`, "OK", true);
    else toast("Allow the microphone to record your reading");
    return;
  }
  const [type, ext] = AUD_TYPES.find(([t]) => MediaRecorder.isTypeSupported(t)) || ["", "webm"];
  const rec = new MediaRecorder(AU.stream, type ? { mimeType: type } : {});
  const sid = R.story.id, n = AU.page; AU.chunks = [];
  rec.ondataavailable = e => { if (e.data?.size) AU.chunks.push(e.data); };
  rec.onstop = async () => {
    const dur = (Date.now() - AU.t0) / 1000, base = (rec.mimeType || type || "audio/webm").split(";")[0];
    AU.stream?.getTracks().forEach(t => t.stop()); AU.stream = null; AU.rec = null; clearInterval(AU.tick);
    $("#abRec").classList.remove("going"); $("#abRec b").textContent = "Record";
    if (rec.discard || dur < 0.8 || !AU.chunks.length) { audioUI(); return; }
    const blob = new Blob(AU.chunks, { type: base }), at = Date.now();
    await put("audio", { id: audKey(sid, n), storyId: sid, page: n, at, blob });
    const st = await get("stories", sid); if (!st) return;
    st.audio = { ...audList(st), [n]: { at, ext: base === "audio/mp4" ? "m4a" : base === "audio/ogg" ? "ogg" : ext, type: base, dur: Math.round(dur * 10) / 10 } };
    await patch("stories", sid, { audio: st.audio });
    if (R.story?.id === sid) R.story.audio = st.audio;
    enqueue(`aud:${sid}:${n}`);
    toast(`Page ${n} recorded`); audioUI();
  };
  AU.rec = rec; AU.t0 = Date.now(); rec.start(1000);
  $("#abRec").classList.add("going"); $("#abRec b").textContent = "Stop";
  AU.tick = setInterval(audioUI, 500); audioUI();
}
function stopRecording(discard){ const r = AU.rec; if (!r) return; r.discard = !!discard; try { r.stop(); } catch {} }

/* ----- Text view: the page's words in the app's Dhivehi font -----
   The PDF's text is rebuilt line by line (the same way Radheef finds words: letters put back in drawing
   order with each vowel sign on its letter), then read right to left and set as paragraphs. Pages that
   are only pictures say so. Page turns, bookmarks and recordings work as usual. */
const TV = { on: false, key: "" };
const isLatinRun = c => /[A-Za-z0-9]/.test(c);
async function pageTextBlocks(n){
  const page = await R.doc.getPage(n), v = page.getViewport({ scale: 1 });
  const items = (await textOf(n)).items.filter(it => it.str);
  const thaana = items.some(it => THAANA.test(it.str)), latin = items.some(it => /[A-Za-z]/.test(it.str));
  if (!thaana && !(latin && R.rtl)) return latin ? { english: items.map(it => it.str).join(" ") } : { blocks: [] };
  // Letters (with their vowel signs) and other characters, each at its place on the page.
  let cl = [];
  if (thaana) {
    const st = pageStream(items, v), markFirst = pageMode.has(n) ? pageMode.get(n) : true; let pend = "";
    for (const g of st) {
      if (isFili(g.c)) { if (markFirst) pend += g.c; else if (cl.length && cl[cl.length - 1].t) cl[cl.length - 1].c += g.c; continue; }
      if (/[\u0000-\u001f]/.test(g.c)) continue;
      const t = THAANA.test(g.c);
      cl.push({ c: g.c + (t && markFirst ? pend : ""), t, x: g.x, base: g.base, fh: g.fh }); if (t) pend = "";
    }
  } else {
    // Old "A_" fonts: English letters in screen order.
    for (const it of items) { const t = pdfjs.Util.transform(v.transform, it.transform), fh = Math.hypot(t[2], t[3]) || 10, w = it.width || fh * it.str.length * 0.5;
      [...toThaana(it.str)].forEach((c, i, a) => cl.push({ c, t: THAANA.test(c), x: t[4] + (i + 0.5) / a.length * w, base: t[5], fh, legacy: true })); }
  }
  // Lines: characters sharing a baseline, read right to left; numbers and English words keep their own order.
  const lines = [];
  for (const o of cl.sort((a, b) => a.base - b.base)) {
    const L = lines.find(L => Math.abs(L.base - o.base) < Math.max(L.fh, o.fh) * 0.5);
    L ? (L.list.push(o), L.fh = Math.max(L.fh, o.fh)) : lines.push({ base: o.base, fh: o.fh, list: [o] });
  }
  const out = lines.sort((a, b) => a.base - b.base).map(L => {
    const seq = L.list.sort((a, b) => b.x - a.x).map(o => o.c);
    if (L.list[0]?.legacy) for (let i = 0; i < seq.length; i++) if (isFili(seq[i]) && i + 1 < seq.length) { [seq[i], seq[i + 1]] = [seq[i + 1], seq[i]]; i++; }
    const txt = []; let run = [];
    const flush = () => { if (run.length) { txt.push(...run.reverse()); run = []; } };
    for (const c of seq) { if (isLatinRun(c) || (run.length && /[.,:\/-]/.test(c))) run.push(c); else { flush(); txt.push(c); } }
    flush();
    const s = txt.join("").replace(/\s+/g, " ").trim();
    const xs = L.list.map(o => o.x);
    return { s, base: L.base, fh: L.fh, l: Math.min(...xs), r: Math.max(...xs) };
  }).filter(L => L.s && /[^\s.\-–—_•·]/.test(L.s));
  if (!out.length) return { blocks: [] };
  // Paragraphs: a bigger gap, or a line that stops short of the left margin, ends one; big type is a heading.
  const fhs = out.map(L => L.fh).sort((a, b) => a - b), mfh = fhs[fhs.length >> 1];
  const gaps = out.slice(1).map((L, i) => L.base - out[i].base).sort((a, b) => a - b), mgap = gaps[gaps.length >> 1] || mfh * 1.6;
  const minL = Math.min(...out.map(L => L.l)), maxR = Math.max(...out.map(L => L.r)), width = maxR - minL || 1;
  const blocks = []; let cur = null;
  out.forEach((L, i) => {
    const head = L.fh > mfh * 1.25 && L.s.length < 80;
    const prev = out[i - 1];
    const brk = !cur || head || cur.head || (prev && (L.base - prev.base > mgap * 1.45 || (prev.l - minL) > width * 0.18));
    if (brk) { cur = { head, s: L.s }; blocks.push(cur); } else cur.s += " " + L.s;
  });
  return { blocks };
}
async function renderTextView(){
  if (!TV.on || !R.doc || !R.story) return;
  const pages = shownPages(), key = R.story.id + ":" + pages.join(",");
  if (key === TV.key) return; TV.key = key;
  const parts = [];
  for (const n of pages) {
    let r; try { r = await pageTextBlocks(n); } catch { r = { blocks: [] }; }
    if (TV.key !== key) return; // the page changed meanwhile
    if (pages.length > 1) parts.push(`<div class="tv-page">Page ${n}</div>`);
    parts.push(r.english ? `<p dir="ltr" style="text-align:left">${esc(r.english)}</p>`
      : r.blocks.length ? r.blocks.map(b => { const t = esc(b.s.replace(/([.،؟!])(?=[\u0780-\u07B1])/g, "$1 ")); return b.head ? `<h3>${t}</h3>` : `<p>${t}</p>`; }).join("")
      : `<div class="tv-none">Page ${n} has no text, only pictures.<br>Tap <b>Text</b> at the top to see the page.</div>`);
  }
  $("#tvBody").innerHTML = parts.join("");
  $("#textView").scrollTop = 0;
}
function setTextView(on){
  TV.on = on; TV.key = ""; setPref("textView", on ? "1" : "");
  $("#textView").classList.toggle("hidden", !on);
  reader.classList.toggle("text-mode", on);
  $("#rText").classList.toggle("on", on); $("#rText").setAttribute("aria-pressed", String(on));
  if (on) { closeWordPop(); renderTextView(); }
}
const tvDefault = () => innerWidth >= 600 ? 24 : 21;
function applyTextSize(){ const z = pref("textSize", tvDefault()); $("#textView").style.setProperty("--tv-size", z + "px"); $("#tvSizeNum").textContent = z; }
applyTextSize();
$("#rText").onclick = () => { setTextView(!TV.on); showBars(true); };
$("#tvBigger").onclick = e => { e.stopPropagation(); setPref("textSize", Math.min(40, pref("textSize", tvDefault()) + 1)); applyTextSize(); };
$("#tvSmaller").onclick = e => { e.stopPropagation(); setPref("textSize", Math.max(15, pref("textSize", tvDefault()) - 1)); applyTextSize(); };
// Taps: the side edges turn the page, the middle shows or hides the bars. A sideways swipe turns too.
$("#textView").addEventListener("click", e => {
  if (e.target.closest("button") || getSelection()?.toString()) return;
  const w = innerWidth, x = e.clientX;
  if (x < w * 0.18) turn(R.rtl ? 1 : -1); else if (x > w * 0.82) turn(R.rtl ? -1 : 1);
  else reader.classList.contains("immersive") ? showBars(false) : reader.classList.add("immersive");
});
let tvx = null, tvy = 0;
$("#textView").addEventListener("touchstart", e => { if (e.touches.length === 1) { tvx = e.touches[0].clientX; tvy = e.touches[0].clientY; } else tvx = null; }, { passive: true });
$("#textView").addEventListener("touchend", e => {
  if (tvx == null) return; const dx = e.changedTouches[0].clientX - tvx, dy = e.changedTouches[0].clientY - tvy; tvx = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.8) turn((dx < 0) !== R.rtl ? 1 : -1);
});
/* ----- Bookmarks inside the reader ----- */
async function loadMarks(){ R.marks = R.story ? await byStory("marks", R.story.id) : []; }
function markPage(){ const v = pagesOf(R.page).filter(Boolean); return v.find(n => R.marks.some(m => m.page === n)) ?? v[0]; }
function updateMarkBtn(){
  const on = pagesOf(R.page).some(n => n && R.marks.some(m => m.page === n));
  for (const b of [$("#rMark"), $("#qMark")]) {
    b.classList.toggle("on", on);
    b.querySelector("path").setAttribute("fill", on ? "currentColor" : "none");
    b.setAttribute("aria-label", on ? "Remove bookmark" : "Bookmark this page");
  }
  $("#rMark span").textContent = on ? "Marked" : "Bookmark";
  audioOnPage();
}
async function toggleMark(){
  if (!R.story) return;
  const p = markPage(); const ex = R.marks.find(m => m.page === p);
  if (ex) { await del("marks", ex.id); enqueue("bm:" + ex.id); toast(`Bookmark on page ${p} removed`); }
  else { const id = uuid(); await put("marks", { id, storyId: R.story.id, page: p, note: "", createdAt: Date.now() }); enqueue("bm:" + id); toast(`Page ${p} bookmarked`); }
  await loadMarks(); syncRibbons(); updateMarkBtn(); renderDrawer();
}
function syncRibbons(){
  spread.querySelectorAll(".page[data-n]").forEach(d => { const has = R.marks.some(m => m.page === +d.dataset.n); const r = d.querySelector(".rib"); if (has && !r) d.insertAdjacentHTML("beforeend", '<span class="rib"></span>'); if (!has && r) r.remove(); });
}
$("#rMark").onclick = toggleMark;
function renderDrawer(){
  if (!R.story) return;
  const ms = [...R.marks].sort((a, b) => a.page - b.page);
  $("#drawerList").innerHTML = ms.length ? ms.map(m => bmItem(R.story, m, true)).join("")
    : `<p style="color:var(--mute);text-align:center;padding:24px 8px">No bookmarks in this story yet.<br>Tap the ribbon icon to mark the current page.</p>`;
}
$("#rMarks").onclick = () => { renderDrawer(); $("#drawer").classList.add("open"); };
// The corner buttons shown while the bars are hidden.
$("#qMark").onclick = () => toggleMark();
$("#qTools").onclick = () => showBars(false); // stay until the page is tapped
$("#drawerClose").onclick = () => $("#drawer").classList.remove("open");
$("#drawerList").addEventListener("click", e => {
  const j = e.target.closest("[data-jump]");
  if (j && !e.target.closest("button")) { $("#drawer").classList.remove("open"); jump(+j.dataset.jump); }
});

/* ================= Backup & restore ================= */
// File layout: "VAAHAKA-BACKUP1\n", the header's length as 12 digits, the header (JSON), then the files
// (PDFs, covers, fonts) one after another. The header gives each file's offset and size in that last part,
// so restoring reads one file at a time instead of loading the whole backup into memory.
const BK_MAGIC = "VAAHAKA-BACKUP1\n";
const BK_PREFS = ["theme", "layout", "anim", "fs", "rdRecent", "rdPhon", "dvFont"];
async function buildBackup(){
  const [stories, marks, reads, files] = await Promise.all([all("stories"), all("marks"), all("reads"), all("files")]);
  const parts = []; let offset = 0;
  const add = blob => { const ref = { offset, size: blob.size, type: blob.type || "" }; parts.push(blob); offset += blob.size; return ref; };
  const byId = new Map(files.map(f => [f.id, f]));
  const header = { app: "Dhivehi Vaahaka", version: 1, created: Date.now(), stories: [], marks, reads, fonts: [], prefs: {} };
  for (const s of stories) {
    const { cover, ...meta } = s; const f = byId.get(s.id);
    header.stories.push({ ...meta, pdf: f ? add(f.blob) : null, cover: cover ? add(cover) : null });
  }
  for (const f of files) if (/^(font|bg):/.test(String(f.id))) header.fonts.push({ id: f.id, name: f.name, data: add(f.blob) });
  for (const k of BK_PREFS) { const v = pref(k, undefined); if (v !== undefined) header.prefs[k] = v; }
  const json = new TextEncoder().encode(JSON.stringify(header));
  return { blob: new Blob([BK_MAGIC, String(json.length).padStart(12, "0"), json, ...parts], { type: "application/octet-stream" }), count: stories.length };
}
const blobToBase64 = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
async function saveBackupFile(blob, name, progress){
  if (appBridge?.startSave) {
    // Android app: it asks where to save, then the file is handed over in pieces.
    const ok = await new Promise(res => { window.__saveReady = res; appBridge.startSave(name); });
    if (!ok) return false;
    const CH = 1 << 20;
    for (let i = 0; i < blob.size; i += CH) {
      if (!appBridge.writeChunk(await blobToBase64(blob.slice(i, i + CH)))) { appBridge.finishSave(); throw new Error("write failed"); }
      progress(Math.min(100, Math.round((i + CH) / blob.size * 100)));
    }
    return appBridge.finishSave();
  }
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
$("#backupBtn").onclick = async () => {
  const info = $("#backupInfo"), btn = $("#backupBtn"); btn.disabled = true;
  try {
    info.textContent = "Preparing the backup…";
    const { blob, count } = await buildBackup();
    const d = new Date(), name = `dhivehi-vaahaka-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.vaahaka`;
    const saved = await saveBackupFile(blob, name, pct => { info.textContent = `Saving the backup… ${pct}%`; });
    info.textContent = saved ? `Backup saved: ${name} (${count} ${count === 1 ? "story" : "stories"}, ${fmtSize(blob.size)}). Keep this file safe.` : "Backup not saved.";
  } catch (e) { console.error(e); info.textContent = "The backup could not be saved. Please try again."; }
  finally { btn.disabled = false; }
};
async function restoreBackup(file){
  const head = await file.slice(0, BK_MAGIC.length + 12).text();
  if (!head.startsWith(BK_MAGIC)) throw new Error("not a backup");
  const len = parseInt(head.slice(BK_MAGIC.length), 10), start = BK_MAGIC.length + 12;
  const header = JSON.parse(await file.slice(start, start + len).text());
  const base = start + len, part = (ref, type) => ref ? new Blob([file.slice(base + ref.offset, base + ref.offset + ref.size)], { type: type || ref.type }) : null;
  const have = new Set(await keys("stories")); let added = 0, skipped = 0;
  for (const s of header.stories || []) {
    if (!okId(s?.id)) continue;
    if (have.has(s.id)) { skipped++; continue; }
    const { pdf, cover, ...meta } = s;
    if (pdf) await put("files", { id: s.id, blob: part(pdf, "application/pdf") });
    const { uploaded, syncError, noCover, ...rest } = meta;
    await put("stories", { ...rest, uploaded: false, cover: part(cover, "image/jpeg") });
    await enqueue("story:" + s.id);
    added++;
  }
  for (const m of header.marks || []) if (okId(m?.id) && okId(m.storyId) && !(await get("marks", m.id))) { await put("marks", m); await enqueue("bm:" + m.id); }
  for (const r of header.reads || []) if (okId(r?.id) && okId(r.storyId) && !(await get("reads", r.id))) { await put("reads", r); await enqueue("log:" + r.id); }
  for (const f of header.fonts || []) if (!(await get("files", f.id))) await put("files", { id: f.id, name: f.name, blob: part(f.data, f.id.startsWith("bg:") ? "image/jpeg" : "font/ttf") });
  for (const [k, v] of Object.entries(header.prefs || {})) if (pref(k, undefined) === undefined) setPref(k, v);
  return { added, skipped, marks: (header.marks || []).length };
}
$("#restoreFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const info = $("#backupInfo"); info.textContent = "Restoring…";
  try {
    const r = await restoreBackup(f);
    info.textContent = r.added ? `Restored ${r.added} ${r.added === 1 ? "story" : "stories"}${r.skipped ? ` (${r.skipped} already here)` : ""}, with their bookmarks and reading log.`
      : `Nothing new to restore: ${r.skipped ? `all ${r.skipped} stories in this backup are already here` : "this backup has no stories"}.`;
    toast("Backup restored"); applyTheme(); applyDvFont(); dropBgPhoto(); renderSettings();
  } catch (err) { if (err.message !== "not a backup") console.error(err); info.textContent = err.message === "not a backup" ? "That file is not a Dhivehi Vaahaka backup." : "The backup could not be restored."; }
};

/* ================= Dhivehi font ================= */
// A font the reader adds is kept in the "files" store as "font:<name>" and used only for Thaana letters
// (unicodeRange), so English text and numbers keep the normal font.
const DV_RANGE = "U+0780-07BF, U+060C, U+061B, U+061F, U+FDF2, U+200C-200F";
const fontsLoaded = new Set();
// More Dhivehi fonts from dhivehi.mv, cut down to the Thaana letters; each loads only when chosen.
const DV_LIB = [["bolhu-regular", "Bolhu"], ["dam-hiyani", "DAM Hiyani"], ["dam-kalhi", "DAM Kalhi"], ["dam-kathivalhi", "DAM Kathivalhi"], ["dam-madheeh", "DAM Madheeh"], ["dhivehi", "Dhivehi"], ["faagathidheli-regular", "Faagathi Dheli"], ["faagathineon-regular", "Faagathi Neon"], ["faarupunk-regular", "Faaru Punk"], ["fanara-regular", "Fanara"], ["fanaragolhi-regular", "Fanara Golhi"], ["faruma", "Faruma"], ["fiyuzu-regular", "Fiyuzu"], ["gurafiku-regular", "Gurafiku"], ["haluvidhaa-regular", "Haluvidhaa"], ["hawwa-regular", "Hawwa"], ["kanafala", "Kanafala"], ["kolhu-regular", "Kolhu"], ["lcdthaana-regular", "LCD Thaana"], ["masnooeemono-regular", "Masnooee Mono"], ["motarudhigu-regular", "Motaru Dhigu"], ["motarusquare-regular", "Motaru Square"], ["mv-amaan-xp", "Mv Amaan XP"], ["mv-boli", "MV Boli"], ["mv-eamaan-xp", "Mv Eamaan XP"], ["mv-elaaf-lite", "Mv Elaaf Lite"], ["mv-elaaf-normal", "Mv Elaaf Normal"], ["mv-galan-normal", "Mv Galan Normal"], ["mv-groupx-avas-akuru", "Mv GroupX Avas"], ["mv-iyyu-formal", "Mv Iyyu Formal"], ["mv-iyyu-nala", "Mv Iyyu Nala"], ["mv-iyyu-normal", "Mv Iyyu Normal"], ["mv-lady-luck", "Mv Lady Luck"], ["mv-mag-round-bold", "Mv MAG Round"], ["mv-mag-round-hbold", "Mv MAG Round Hollow"], ["mv-mag-round-xbold", "Mv MAG Round XBold"], ["midhilibold", "MV Midhili"], ["mv-prathama-dva", "MV Prathama Dva"], ["mv-prathama-ek", "MV Prathama Ek"], ["mv-prathama-tin", "MV Prathama Tin"], ["mv-sehga-fubaru-fancy", "Mv Sehga FB"], ["mv-sehga-old", "Mv Sehga Old"], ["mvtyper", "MV Typewriter"], ["mv-waheed", "MV Waheed"], ["sangusuruhee-2-0", "Sangu Suruhee"], ["theras-regular", "Theras"], ["zaanathedhu-regular", "Zaana Thedhu"]]; // fonts/dv/<id>.woff2 (see fonts/dv/LICENSE.txt)
const LIB = "@lib:";
const NOTO = "@noto", FASEYHA = "@faseyha", BUILTIN = { [NOTO]: `"Thaana"`, [FASEYHA]: `"Faseyha", "Thaana"` };
// Loads a font face once; the same face serves the app's text and the previews in the font list.
async function ensureFont(fam, src){
  if (fontsLoaded.has(fam)) return;
  const ff = new FontFace(fam, src, { unicodeRange: DV_RANGE }); await ff.load(); document.fonts.add(ff); fontsLoaded.add(fam);
}
const libFam = id => "DVL " + id;
async function applyDvFont(){
  const name = pref("dvFont", "");
  // "" = Thaana Noor (the app's own Dhivehi font, set in the page's CSS); "@faseyha" = MV Faseyha; "@noto" = Noto Sans Thaana;
  // "@lib:<id>" = one of the fonts in fonts/dv; else a font added on this device.
  // "@noor" was the Thaana Noor choice before it became the default.
  if (name === "@noor") { setPref("dvFont", ""); document.documentElement.style.removeProperty("--dv"); return; }
  if (BUILTIN[name]) { document.documentElement.style.setProperty("--dv", BUILTIN[name]); return; }
  if (name.startsWith(LIB)) {
    const f = DV_LIB.find(x => x[0] === name.slice(LIB.length));
    if (!f) { setPref("dvFont", ""); document.documentElement.style.removeProperty("--dv"); return; }
    try { await ensureFont(libFam(f[0]), `url(fonts/dv/${f[0]}.woff2)`); document.documentElement.style.setProperty("--dv", `"${libFam(f[0])}", "Thaana Noor", "Thaana"`); }
    catch { document.documentElement.style.removeProperty("--dv"); toast(`${f[1]} could not be loaded; using the built-in font`); }
    return;
  }
  const rec = name && await get("files", "font:" + name).catch(() => null);
  if (!rec) { if (name) setPref("dvFont", ""); document.documentElement.style.removeProperty("--dv"); return; }
  try { await ensureFont("DV " + name, await rec.blob.arrayBuffer()); document.documentElement.style.setProperty("--dv", `"DV ${name}", "Thaana Noor", "Thaana"`); }
  catch { document.documentElement.style.removeProperty("--dv"); toast(`${name} could not be loaded; using the built-in font`); }
}
// The font list: each row shows its own font. A row's font downloads when the row scrolls into view.
const FONT_SAMPLE = "ދިވެހި ވާހަކަ";
let fontObs = null;
async function renderFontSetting(){
  const fonts = (await all("files")).filter(f => String(f.id).startsWith("font:"));
  let cur = pref("dvFont", "");
  if (!(BUILTIN[cur] || DV_LIB.some(f => LIB + f[0] === cur) || fonts.some(f => f.name === cur))) cur = "";
  const tick = `<svg class="fl-tick" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>`;
  const row = (v, name, fam, load) => `<button type="button" class="fl-row${v === cur ? " on" : ""}" role="option" aria-selected="${v === cur}" data-v="${esc(v)}"${load ? ` data-load="${esc(load)}"` : ""}>`
    + `<span class="fl-name">${esc(name)}</span><span class="fl-sample" lang="dv" style="font-family:${esc(fam)}, 'Thaana'">${FONT_SAMPLE}</span>${tick}</button>`;
  $("#fontList").innerHTML = `<div class="fl-group">Main</div>`
    + row("", "Thaana Noor (default)", `"Thaana Noor"`) + row(FASEYHA, "MV Faseyha", `"Faseyha"`) + row(NOTO, "Noto Sans Thaana", `"Thaana"`)
    + `<div class="fl-group">More Dhivehi fonts</div>` + DV_LIB.map(f => row(LIB + f[0], f[1], `"${libFam(f[0])}"`, "lib")).join("")
    + (fonts.length ? `<div class="fl-group">Added on this device</div>` + fonts.map(f => row(f.name, f.name, `"DV ${f.name}"`, "dev")).join("") : "");
  $("#dvFont").innerHTML = [...$("#fontList").querySelectorAll(".fl-row")].map(b => `<option value="${esc(b.dataset.v)}"></option>`).join("");
  $("#dvFont").value = cur;
  $("#fontRemove").classList.toggle("hidden", !cur || !!BUILTIN[cur] || cur.startsWith(LIB));
  fontObs?.disconnect();
  fontObs = "IntersectionObserver" in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { fontObs.unobserve(e.target); loadRowFont(e.target); } }), { root: $("#fontList"), rootMargin: "120px 0px" }) : null;
  $("#fontList").querySelectorAll(".fl-row[data-load]").forEach(b => fontObs ? fontObs.observe(b) : loadRowFont(b));
}
// Opening Appearance brings the chosen font into view in the list.
function showChosenFont(){ const L = $("#fontList"), on = L.querySelector(".fl-row.on"); if (on && L.offsetParent) L.scrollTop = on.offsetTop - L.clientHeight / 2 + on.offsetHeight / 2; }
$("#grp-look").addEventListener("toggle", e => { if (e.target.open) showChosenFont(); });
async function loadRowFont(b){
  const v = b.dataset.v;
  try {
    if (b.dataset.load === "lib") { const id = v.slice(LIB.length); await ensureFont(libFam(id), `url(fonts/dv/${id}.woff2)`); }
    else { const rec = await get("files", "font:" + v); if (rec) await ensureFont("DV " + v, await rec.blob.arrayBuffer()); }
  } catch { b.querySelector(".fl-sample").style.opacity = ".35"; }
}
async function chooseFont(v){ setPref("dvFont", v); await applyDvFont(); renderFontSetting(); updateSummaries(); }
$("#fontList").onclick = e => { const b = e.target.closest(".fl-row"); if (b) chooseFont(b.dataset.v); };
$("#dvFont").onchange = e => chooseFont(e.target.value);
$("#fontFile").onchange = async e => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  if (!/\.(ttf|otf|woff2?)$/i.test(f.name)) { toast("Choose a font file (.ttf or .otf)"); return; }
  if (f.size > 10e6) { toast("That file is too big for a font"); return; }
  const buf = await f.arrayBuffer();
  try { await new FontFace("Font check", buf.slice(0)).load(); } catch { toast("That file is not a font this app can use"); return; }
  const name = f.name.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 40) || "My font";
  await put("files", { id: "font:" + name, name, blob: new Blob([buf], { type: "font/ttf" }) });
  fontsLoaded.delete("DV " + name);
  setPref("dvFont", name); await applyDvFont(); renderFontSetting();
  toast(`Dhivehi text now uses ${name}. If it looks unchanged, the font may not be a Unicode Thaana font.`);
};
$("#fontRemove").onclick = async () => {
  const n = $("#dvFont").value; if (!n) return;
  if (!await ask("Remove font?", `<p style="margin:0">${esc(n)} will be removed from this device and the built-in font used again.</p>`, "Remove")) return;
  await del("files", "font:" + n); setPref("dvFont", ""); await applyDvFont(); renderFontSetting();
};
// 2.17: everyone starts again in Thaana Noor once, whatever font was picked before; a font picked after this stays.
if (pref("fontNoorStart", "") !== "1") { setPref("dvFont", ""); setPref("fontNoorStart", "1"); }
applyDvFont();

/* ================= Radheef (Dhivehi dictionary) ================= */
// The whole Radheef (Dhivehi Language Academy) ships with the app in
// dict/radheef.json. It loads the first time the box opens and then works offline.
// The common phonetic Thaana keyboard layout: English letters typed in the box become Thaana.
const PHONETIC = { q:"ް", w:"އ", e:"ެ", r:"ރ", t:"ތ", y:"ޔ", u:"ު", i:"ި", o:"ޮ", p:"ޕ", a:"ަ", s:"ސ", d:"ދ", f:"ފ", g:"ގ", h:"ހ", j:"ޖ", k:"ކ", l:"ލ", z:"ޒ", c:"ޗ", v:"ވ", b:"ބ", n:"ނ", m:"މ",
  Q:"ޤ", W:"ޢ", E:"ޭ", R:"ޜ", T:"ޓ", Y:"ޠ", U:"ޫ", I:"ީ", O:"ޯ", A:"ާ", S:"ށ", D:"ޑ", G:"ޣ", H:"ޙ", J:"ޛ", K:"ޚ", L:"ޅ", Z:"ޡ", X:"ޘ", C:"ޝ", V:"ޥ", B:"ޞ", N:"ޏ", M:"ޟ" };
const toThaana = t => t.replace(/[A-Za-z]/g, ch => PHONETIC[ch] || ch);
// Dhivehi Language Academy (2024): dotted Arabic letters are written with their plain Dhivehi twin,
// so a search matches either spelling. ޚ ޣ ޝ are Dhivehi sounds and stay as they are.
const FOLD = { "ޘ":"ސ", "ޛ":"ޒ", "ޟ":"ޒ", "ޡ":"ޒ", "ޥ":"ވ", "ޜ":"ޝ", "ޙ":"ހ", "ޞ":"ސ", "ޠ":"ތ", "ޢ":"އ", "ޤ":"ގ" };
const fold = t => t.normalize("NFC").replace(/[\u200B-\u200F\u0640]/g, "").replace(/[ޘޛޟޡޥޜޙޞޠޢޤ]/g, c => FOLD[c]).trim();
const WORDCLASS = { "ނ":"ނަން", "މ":"މަޞްދަރު", "ނއ":"ނަން އިތުރު", "ކއ":"ކަން އިތުރު", "ބދ":"ބަހުރުވަ", "(ބދ":"ބަހުރުވަ" };
let RDB = null, rdbLoading = null;
function loadRadheef(){
  return rdbLoading ||= fetch("dict/radheef.json").then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }).then(d => {
    const items = d.entries.map(([hw, wc, senses]) => ({ hw, wc, senses, key: fold(hw) }));
    items.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    const exact = new Map();
    for (const it of items) { const l = exact.get(it.key); if (l) l.push(it); else exact.set(it.key, [it]); }
    return (RDB = { items, exact, keys: items.map(i => i.key) });
  }).catch(e => { rdbLoading = null; throw e; });
}
function searchRadheef(q){
  const k = fold(q);
  if (!k) return null;
  const exact = RDB.exact.get(k) || [];
  // A word with an ending (ވާހަކައެއް, ގޭގައި…): show the longest dictionary word it starts with.
  let lo = 0, hi = RDB.keys.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (RDB.keys[m] < k) lo = m + 1; else hi = m; }
  const starts = [], seen = new Set();
  for (let i = lo; i < RDB.keys.length && starts.length < 40; i++) {
    const key = RDB.keys[i]; if (!key.startsWith(k)) break;
    if (key !== k && !seen.has(RDB.items[i].hw)) { seen.add(RDB.items[i].hw); starts.push(RDB.items[i]); }
  }
  // Only when nothing matches what has been typed so far, so half-typed words aren't cluttered.
  let stem = [];
  if (!exact.length && !starts.length) for (let n = k.length - 1; n >= 2; n--) { const hit = RDB.exact.get(k.slice(0, n)); if (hit) { stem = hit; break; } }
  return { k, exact, stem, starts };
}
const entryHTML = e => `<div class="rd-entry"><div class="rd-hw">${esc(e.hw)}${WORDCLASS[e.wc] || e.wc ? `<span class="rd-wc">${esc(WORDCLASS[e.wc] || e.wc)}</span>` : ""}</div>
  <ol class="rd-senses">${e.senses.map(x => `<li>${esc(x)}</li>`).join("")}</ol></div>`;
function remember(word){ setPref("rdRecent", [word, ...pref("rdRecent", []).filter(w => w !== word)].slice(0, 12)); }
async function renderRadheef(){
  const box = $("#rdResults"), q = $("#rdWord").value;
  $("#rdClear").classList.toggle("hidden", !q);
  if (!q.trim()) {
    const recent = pref("rdRecent", []), chips = ws => `<div class="rd-recent">${ws.map(w => `<button type="button" class="pill dv" data-rd="${esc(w)}">${esc(w)}</button>`).join("")}</div>`;
    box.innerHTML = `<div class="rd-start">
      ${recent.length ? `<h4>Recent words</h4>${chips(recent)}` : ""}
      <h4>Try</h4>${chips(["ވާހަކަ", "ލޯބި", "ފޮތް", "ރަދީފު", "އުފާ"])}
      <p>Type a Dhivehi word to see its meaning${RDB ? ` · ${RDB.items.length.toLocaleString()} words, works offline` : ""}.</p></div>`;
    return;
  }
  if (!RDB) {
    box.innerHTML = `<p class="rd-note">Opening Radheef…</p>`;
    try { await loadRadheef(); } catch { box.innerHTML = `<p class="rd-note">Radheef could not be loaded. Connect to the internet once and try again.</p>`; return; }
    if ($("#rdWord").value !== q) return; // typing moved on
  }
  const r = searchRadheef(q); if (!r) return;
  let html = "";
  if (r.exact.length) html += r.exact.map(entryHTML).join("");
  else if (r.stem.length) html += `<div class="rd-label">Closest word in Radheef</div>` + r.stem.map(entryHTML).join("");
  if (r.starts.length) html += `<div class="rd-label">${r.exact.length || r.stem.length ? "More words" : "Words starting with"} <span class="dv">${esc(q.trim())}</span></div>` +
    r.starts.map(e => `<button type="button" class="rd-row" data-rdhw="${esc(e.hw)}"><b>${esc(e.hw)}</b><span>${esc(e.senses[0])}</span></button>`).join("");
  if (!html) html = `<p class="rd-note">No word found in Radheef. Check the spelling, or try the word without its ending.</p>`;
  box.innerHTML = html; box.scrollTop = 0;
}
let rdT;
// "ABC → ތ": English letters typed in the box turn into Thaana (phonetic keyboard layout).
const phonOn = () => pref("rdPhon", true);
function renderPhon(){
  $("#rdPhon").setAttribute("aria-pressed", phonOn());
  $("#rdTip").innerHTML = phonOn() ? `Type English, get Thaana: <b>divehi</b> → <span class="dv">ދިވެހި</span>` : "Off: use a Dhivehi keyboard";
}
function openRadheef(){
  $("#rdWord").value = ""; renderPhon();
  $("#rdlg").showModal(); renderRadheef(); setTimeout(() => $("#rdWord").focus(), 60);
  loadRadheef().then(() => { if (!$("#rdWord").value.trim()) renderRadheef(); }).catch(() => {});
}
function showWord(w){ $("#rdWord").value = w; remember(w); renderRadheef(); }
// Radheef's own website, for anything beyond the dictionary text (it has no per-word link, so the word is copied).
$("#navDict").onclick = openRadheef;
$("#rDict").onclick = openRadheef;
$("#rdWord").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const w = e.target.value.trim(); if (w) { remember(w); renderRadheef(); } } });
$("#rdWord").addEventListener("input", e => {
  if (phonOn()) {
    const el = e.target, pos = el.selectionStart, v = toThaana(el.value);
    if (v !== el.value) { el.value = v; el.setSelectionRange(pos, pos); } // one letter in, one letter out: the cursor stays put
  }
  clearTimeout(rdT); rdT = setTimeout(renderRadheef, 120);
});
$("#rdPhon").onclick = () => { setPref("rdPhon", !phonOn()); renderPhon(); $("#rdWord").focus(); };
$("#rdClear").onclick = () => { $("#rdWord").value = ""; renderRadheef(); $("#rdWord").focus(); };
$("#rdResults").addEventListener("click", e => {
  const r = e.target.closest("[data-rd]"), h = e.target.closest("[data-rdhw]");
  if (r) showWord(r.dataset.rd); else if (h) showWord(h.dataset.rdhw);
});

/* ================= Install as an app ================= */
const INSTALL_URL = "https://huxsiraj-gif.github.io/story-shelf/?install";
let installPrompt = null;
const inAndroidApp = / StoryShelfApp\//.test(navigator.userAgent);
const isStandalone = () => inAndroidApp || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isAndroid = /android/i.test(navigator.userAgent);
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const SHARE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 15V3M8 7l4-4 4 4M5 12v8h14v-8"/></svg>';
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installPrompt = e; renderInstall(); });
addEventListener("appinstalled", () => { installPrompt = null; toast("Dhivehi Vaahaka is installed. Open it from your home screen."); renderInstall(); });
function installHelp(){
  return isIOS
    ? `<ol class="steps"><li>Tap the <b>Share</b> button ${SHARE_ICON} in Safari's toolbar.</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>. Dhivehi Vaahaka appears on your home screen.</li></ol>`
    : `<ol class="steps"><li>Open your browser's menu (<b>⋮</b> or <b>…</b>).</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Confirm. Dhivehi Vaahaka appears with your other apps.</li></ol>`;
}
async function install(){
  if (installPrompt) { installPrompt.prompt(); await installPrompt.userChoice.catch(() => {}); installPrompt = null; renderInstall(); return; }
  await ask("Install Dhivehi Vaahaka", installHelp(), "Got it", true);
}
function renderInstall(){
  const standalone = isStandalone();
  $("#installBtn").classList.toggle("hidden", standalone || !(installPrompt || isIOS));
  const box = $("#installCard"); if (!box) return;
  const here = standalone ? `<p style="margin:0 0 6px"><b>✓ Installed.</b> You are using the Dhivehi Vaahaka app.</p>`
    : `<p style="margin:0 0 10px">Put Dhivehi Vaahaka on your home screen so it opens like any other app, full screen and offline too.</p>
       ${installPrompt ? `<button class="btn" id="installNow">Install on this device</button>` : installHelp()}
       ${isAndroid ? `<p style="margin:12px 0 0;font-size:14px">Prefer an app file? <a href="dhivehi-vaahaka.apk" download>Download the Android app (APK)</a></p>` : ""}`;
  box.innerHTML = `${here}
    <div class="install-card" style="margin-top:14px;border-top:1px solid var(--line);padding-top:14px">
      <img class="qr" src="install-qr.svg" alt="QR code for the install link">
      <div class="txt"><b>Install on another phone or tablet</b>
        <p style="margin:4px 0 10px;font-size:14px;color:var(--mute)">Scan this code with the phone's camera, or send it the link.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" id="copyLink">Copy link</button>${navigator.share ? '<button class="btn ghost" id="shareLink">Share link</button>' : ""}</div></div>
    </div>`;
  $("#installNow")?.addEventListener("click", install);
  $("#copyLink").onclick = async () => { try { await navigator.clipboard.writeText(INSTALL_URL); toast("Link copied"); } catch { await ask("Install link", `<input type="text" readonly value="${INSTALL_URL}">`, "Done", true); } };
  $("#shareLink")?.addEventListener("click", () => navigator.share({ title: "Dhivehi Vaahaka", text: "Dhivehi Vaahaka: read stories like a book", url: INSTALL_URL }).catch(() => {}));
}
$("#installBtn").onclick = install;

/* ================= Title fits the header ================= */
// Phones with large text settings or narrow screens: shrink the title until it fits instead of cutting it off.
function fitTitle(){
  const h = document.querySelector("header.top h1"); if (!h) return;
  h.style.fontSize = "";
  let size = parseFloat(getComputedStyle(h).fontSize);
  // Measure the text's exact width (scrollWidth rounds, and a fraction of a pixel is enough to show "…").
  const r = document.createRange(); r.selectNodeContents(h);
  const fits = () => r.getBoundingClientRect().width <= h.getBoundingClientRect().width + 0.05;
  while (!fits() && size > 12) { size -= 0.5; h.style.fontSize = size + "px"; }
}
addEventListener("resize", fitTitle);
document.fonts?.ready.then(fitTitle);
new MutationObserver(fitTitle).observe($("#installBtn"), { attributes: true, attributeFilter: ["class"] });
fitTitle();

/* ================= Version ================= */
// One version for the website and the Android app (android/AndroidManifest.xml versionName matches).
// PDF.js decoders for JPEG 2000 and JBIG2 page images (used by many scanned books).
const PDF_WASM = new URL("lib/wasm/", location.href).href;
const APP_VER = "2.47";
$("#appVer").textContent = `Dhivehi Vaahaka v${APP_VER} · ${inAndroidApp ? "Android app" : "web app"}`;

/* ================= Married date (About) ================= */
// 10-12-2003, day first: 10 December 2003. The years are counted up to today, so they go up by themselves.
{
  const wed = new Date(2003, 11, 10), now = new Date();
  let years = now.getFullYear() - wed.getFullYear();
  if (now < new Date(now.getFullYear(), 11, 10)) years--; // this year's anniversary is still to come
  const isDay = now.getMonth() === 11 && now.getDate() === 10;
  $("#married").innerHTML = `Married on 10 December 2003 · <b>${years} ${years === 1 ? "year" : "years"} together</b>${isDay ? " · Happy anniversary ♥" : ""}`;
}

/* ================= Settings sections ================= */
// Every section starts closed when the app opens, each showing a one-line summary; tap one to open it.
// About is always open (it can't be closed).
document.querySelectorAll("details.grp[data-grp]").forEach(d => { d.open = d.dataset.grp === "about"; }); // Settings groups (Discover remembers its own)
$("#grp-about summary").addEventListener("click", e => e.preventDefault());
try { localStorage.removeItem("ss-openGrps"); } catch {}
let sumT;
function updateSummaries(){ clearTimeout(sumT); sumT = setTimeout(writeSummaries, 60); }
async function writeSummaries(){
  const set = (k, t) => { const e = $("#sum-" + k); if (e) e.textContent = t; };
  const chip = $("#syncChip")?.getAttribute("aria-label")?.replace(/^Sync: /, "") || "";
  set("account", !SB ? "Not logged in" : SB.needLogin ? "Log in again" : isReader() ? `Reading ${readerOf().ownerEmail}'s library` : `${SB.email} · ${chip}`);
  set("install", isStandalone() ? "Installed" : "Add to your home screen");
  const stories = await all("stories").catch(() => []), files = new Set(await keys("files").catch(() => []));
  set("stories", `${stories.length} ${stories.length === 1 ? "story" : "stories"}`);
  set("look", `${({ "": "Thaana Noor font", [FASEYHA]: "Faseyha font", [NOTO]: "Noto font" })[pref("dvFont", "")] || (DV_LIB.find(f => LIB + f[0] === pref("dvFont", "")) || [])[1] || pref("dvFont", "")} · ${{ auto: "auto", light: "light", dark: "dark" }[pref("theme", "auto")] || "auto"} theme`);
  set("reading", `${{ auto: "Auto layout", single: "One page", double: "Two pages" }[pref("layout", "auto")]}${appBridge ? ` · full screen ${pref("fs", "on")}` : ""}`);
  const kept = stories.filter(st => files.has(st.id)).reduce((t, st) => t + (st.size || 0), 0);
  set("storage", `${fmtSize(kept)} on this phone · backups`);
  set("about", `Version ${APP_VER}`);
}

/* ================= Updates ================= */
// Website: a page left open notices a newer version.json and offers to restart into it.
// Android app: it downloads new versions itself (Updater.java) and calls __appUpdated / __apkUpdate.
const newerVer = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };
function showUpdate(text, label, action){
  const bar = $("#updBar"); bar.querySelector("span").textContent = text;
  $("#updGo").textContent = label; $("#updGo").onclick = action;
  bar.classList.remove("hidden");
}
$("#updClose").onclick = () => $("#updBar").classList.add("hidden");
window.__appUpdated = v => showUpdate(`Dhivehi Vaahaka v${v} is ready.`, "Restart", () => location.reload());
window.__apkUpdate = (url, v) => {
  if (pref("apkNotice", "") === v) return; // shown once per version
  setPref("apkNotice", v);
  showUpdate("A new Android app is available.", "Download", () => { const a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove(); $("#updBar").classList.add("hidden"); });
};
let webCheckAt = 0;
async function checkWebUpdate(){
  if (inAndroidApp || !navigator.onLine || Date.now() - webCheckAt < 10 * 60 * 1000) return;
  webCheckAt = Date.now();
  try {
    const j = await (await fetch("version.json?t=" + Date.now(), { cache: "no-store" })).json();
    if (newerVer(j.version, APP_VER)) showUpdate(`Dhivehi Vaahaka v${j.version} is available.`, "Update", () => location.reload());
  } catch {}
}
checkWebUpdate();
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkWebUpdate(); });

/* ================= No background photo ================= */
// The app used to show a photo behind the pages. It was removed (1.27): forget any photo a phone saved.
// (The photo itself, brand/background.jpg, is still shown small and round on the opening screen.)
function dropBgPhoto(){ del("files", "bg:photo").catch(() => {}); try { localStorage.removeItem("ss-bgStrength"); } catch {} }
dropBgPhoto();

/* ================= Opening screen ================= */
{
  // The status bar is teal while it shows (the Android app from 1.23, its navigation bar from 1.24, and browsers that colour their bar), then goes back to normal.
  const sp = $("#splash"), hide = () => {
    if (sp.classList.contains("out")) return;
    sp.classList.add("out"); setTimeout(() => sp.remove(), 600);
    $("#themeSplash")?.remove();
    try { window.VaahakaApp?.openingDone?.(); } catch {}
  };
  sp.addEventListener("click", hide);
  setTimeout(hide, 1800);
}

/* ================= Start ================= */
go("library");
renderGate();
if (loggedIn() && !SB.name && !isOwnerAdmin()) loadProfile().then(() => { if (needsName()) { gateStep = "name"; renderGate(); } });
renderInstall();
// Opened from the install link or QR code: show how to install (once the browser has had a moment to offer its prompt).
if (new URLSearchParams(location.search).has("install")) {
  history.replaceState(null, "", location.pathname);
  if (!isStandalone()) setTimeout(() => { if (!installPrompt || isIOS) go("settings"); install(); }, 1200);
}
applyRole();
setStatus();
sync();
handleAuthLink();
addEventListener("hashchange", handleAuthLink); // the email link can also land in an already-open app
// The Android app carries its own files, so only the website needs the offline service worker.
if ("serviceWorker" in navigator && !inAndroidApp) navigator.serviceWorker.register("sw.js").catch(() => {});

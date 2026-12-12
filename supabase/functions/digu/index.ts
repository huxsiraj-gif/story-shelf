// Digu online tables: friends play together with a 6-digit code.
// This server holds the deck and every hand; each phone is sent only its own cards.
// Players are guests: a name and a private seat key kept on their phone (only its SHA-256 is stored).
// The digu_tables table is locked (RLS on, no policies): only this function, with the service key, reads or writes it.
//   POST { a: "create", name, n: 2|3|4, rounds: 3|5|7|10|0 }   → { code, seat, key, view }
//   POST { a: "join", code, name }                              → { code, seat, key, view }
//   POST { a: "state"|"ready"|"start"|"draw"|"throw"|"digu"|"next"|"again"|"leave", code, key, ... } → { view }
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey, authorization, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const BONUS = 50, BOT_MS = 900, AWAY_MS = 45000, ONLINE_MS = 12000;
const BOT_NAMES = ["Ali", "Mariyam", "Ibrahim", "Aisha", "Hassan"];
const SUITS = ["♠", "♥", "♦", "♣"], RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];

// ---------- Cards and groups (the same rules as the phone game) ----------
type Card = { id: number; s: number; r: number };
const card = (id: number): Card => ({ id, s: Math.floor(id / 13), r: id % 13 + 1 });
const cname = (id: number) => { const c = card(id); return RANKS[c.r] + SUITS[c.s]; };
const value = (id: number) => { const r = id % 13 + 1; return r > 10 ? 10 : r; };
function melds(hand: number[]) {
  const out: number[][] = [], cs = hand.map(card);
  for (let r = 1; r <= 13; r++) {
    const g = cs.filter(c => c.r === r).map(c => c.id);
    if (g.length >= 3) { if (g.length === 4) { out.push(g); for (let k = 0; k < 4; k++) out.push(g.filter((_, j) => j !== k)); } else out.push(g); }
  }
  for (let s = 0; s < 4; s++) {
    const at = (r: number) => { const rr = r === 14 ? 1 : r; const c = cs.find(c => c.s === s && c.r === rr); return c ? c.id : null; };
    for (let L = 3; L <= 4; L++) for (let st = 1; st + L - 1 <= 14; st++) {
      const ids: number[] = []; for (let r = st; r < st + L; r++) { const id = at(r); if (id === null) break; ids.push(id); }
      if (ids.length === L) out.push(ids);
    }
  }
  return out;
}
function cover(hand: number[]) {
  const ms = melds(hand); let best = { used: [] as number[][], left: hand.slice(), pts: hand.reduce((a, id) => a + value(id), 0) };
  (function go(i: number, used: number[][], taken: Set<number>) {
    const left = hand.filter(id => !taken.has(id)), pts = left.reduce((a, id) => a + value(id), 0);
    if (left.length < best.left.length || (left.length === best.left.length && pts < best.pts)) best = { used: used.slice(), left, pts };
    if (used.length >= 3) return;
    for (let k = i; k < ms.length; k++) {
      if (ms[k].some(id => taken.has(id))) continue;
      ms[k].forEach(id => taken.add(id)); used.push(ms[k]);
      go(k + 1, used, taken);
      used.pop(); ms[k].forEach(id => taken.delete(id));
    }
  })(0, [], new Set());
  return best;
}
const isDigu = (hand: number[]) => hand.length === 10 && cover(hand).left.length === 0;
function worth(hand: number[]) {
  const c = cover(hand); let near = 0; const left = c.left.map(card);
  for (let a = 0; a < left.length; a++) for (let b = a + 1; b < left.length; b++) {
    const x = left[a], y = left[b];
    if (x.r === y.r) near += 3;
    else if (x.s === y.s) { const d = Math.abs(x.r - y.r); if (d === 1 || d === 12) near += 2.5; else if (d === 2 || d === 11) near += 1.5; }
  }
  return (10 - c.left.length) * 10 + near - c.pts * 0.15;
}
const helps = (id: number, avoid: number[]) => { const c = card(id); return avoid.some(a => { const x = card(a); return x.r === c.r || (x.s === c.s && Math.abs(x.r - c.r) <= 2); }); };
function bestThrow(hand11: number[], keep: number | null, avoid: number[]) {
  let best: { id: number; w?: number; digu?: boolean } | null = null;
  for (const id of hand11) {
    if (id === keep) continue;
    const rest = hand11.filter(x => x !== id);
    if (isDigu(rest)) return { id, digu: true };
    const w = worth(rest) + value(id) * 0.05 - (helps(id, avoid) ? 2 : 0);
    if (!best || w > (best.w as number)) best = { id, w };
  }
  return best!;
}

// ---------- Table state ----------
type Seat = { name: string; h: string; bot: boolean; ready: boolean; seen: number; left?: boolean } | null;
type S = {
  n: number; rounds: number; round: number; status: "lobby" | "play" | "closed"; created: number;
  seats: Seat[]; score: number[]; hands: number[][]; disc: number[]; stock: number[];
  turn: number; phase: "draw" | "throw" | "over"; took: number | null; picked: number[][]; last: number;
  over: null | { w: number; rows: { p: number; left: number; groups: number[][]; rest: number[] }[]; delta: number[]; final: boolean };
  msg: string; ev: number;
};
const side = (s: S, p: number) => s.n === 4 ? p % 2 : p;   // 4 players: teams of two across the table
const hostOf = (s: S) => Math.max(0, s.seats.findIndex(x => x && !x.bot && !x.left));
const sides = (s: S) => s.n === 4 ? 2 : s.n;
const clean = (v: unknown) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
async function sha(t: string) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join(""); }
const newKey = () => [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");

function deal(s: S) {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) { const j = rnd(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  s.round++;
  s.hands = s.seats.map(() => deck.splice(0, 10));
  s.disc = [deck.pop()!]; s.stock = deck;
  s.turn = (s.round - 1) % s.n; s.phase = "draw"; s.took = null; s.over = null; s.picked = s.seats.map(() => []);
  s.msg = `${s.seats[s.turn]!.name} starts round ${s.round}`; s.last = Date.now(); s.ev++;
}
function refill(s: S) {
  if (s.stock.length) return true;
  if (s.disc.length < 2) return false;
  const top = s.disc.pop()!; s.stock = s.disc; s.disc = [top];
  for (let i = s.stock.length - 1; i > 0; i--) { const j = rnd(i + 1); [s.stock[i], s.stock[j]] = [s.stock[j], s.stock[i]]; }
  return true;
}
function endRound(s: S, w: number, thrown?: number) {
  if (w >= 0 && thrown != null) { const h = s.hands[w]; h.splice(h.indexOf(thrown), 1); s.disc.push(thrown); }
  const rows = s.hands.map((h, p) => { const c = cover(h); return { p, left: p === w ? 0 : c.pts, groups: c.used, rest: c.left }; });
  const delta = Array(sides(s)).fill(0);
  if (w >= 0) {
    const ws = side(s, w); delta[ws] = BONUS;
    rows.forEach(r => { const sd = side(s, r.p); if (sd !== ws) delta[sd] -= r.left; });
  }
  delta.forEach((d, i) => s.score[i] += d);
  s.over = { w, rows, delta, final: !!s.rounds && s.round >= s.rounds }; s.phase = "over"; s.last = Date.now(); s.ev++;
  s.msg = w >= 0 ? `${s.seats[w]!.name} called Digu!` : "No more cards — a draw";
}
function draw(s: S, p: number, fromDisc: boolean) {
  let id: number;
  if (fromDisc && s.disc.length) { id = s.disc.pop()!; s.took = id; s.picked[p].push(id); s.msg = `${s.seats[p]!.name} took ${cname(id)} from the discard pile`; }
  else { if (!refill(s)) { endRound(s, -1); return null; } id = s.stock.pop()!; s.took = null; s.msg = `${s.seats[p]!.name} took a card from the pack`; }
  s.hands[p].push(id); s.phase = "throw"; s.last = Date.now(); s.ev++;
  return id;
}
function throwCard(s: S, p: number, id: number) {
  const h = s.hands[p]; h.splice(h.indexOf(id), 1); s.disc.push(id);
  s.took = null; s.phase = "draw"; s.turn = (p + 1) % s.n; s.last = Date.now(); s.ev++;
  s.msg = `${s.seats[p]!.name} threw ${cname(id)}`;
}
// One move for a computer player, or for a person who has been away too long.
function autoStep(s: S, p: number, away: boolean) {
  const h = s.hands[p], nm = s.seats[p]!.name;
  if (s.phase === "draw") {
    const top = s.disc[s.disc.length - 1]; let take = false;
    if (top != null) { const b = bestThrow([...h, top], top, []); take = !!b.digu || (b.w ?? 0) > worth(h) + 2; }
    draw(s, p, take); if (away && s.phase === "throw") s.msg = `${nm} is away — played for them: ` + s.msg.replace(nm + " ", "");
    return;
  }
  const nx = (p + 1) % s.n, avoid = side(s, nx) !== side(s, p) ? s.picked[nx] : [];
  const b = bestThrow(h, s.took, avoid);
  if (b.digu) { endRound(s, p, b.id); return; }
  throwCard(s, p, b.id); if (away) s.msg = `${nm} is away — played for them`;
}
// Moves that happen on their own: computer players (one move per call, so phones can show each), away players.
function advance(s: S) {
  if (s.status !== "play" || s.phase === "over") return false;
  const p = s.turn, st = s.seats[p]!, now = Date.now();
  if (st.bot && now - s.last >= BOT_MS) { autoStep(s, p, false); return true; }
  if (!st.bot && now - s.last >= AWAY_MS) { autoStep(s, p, true); return true; }
  return false;
}

function view(s: S, code: string, v: number, me: number) {
  const now = Date.now();
  return {
    code, v, n: s.n, rounds: s.rounds, round: s.round, status: s.status, you: me, host: hostOf(s),
    seats: s.seats.map((x, i) => x ? { name: x.name, bot: x.bot, ready: x.bot || x.ready || i === hostOf(s), online: x.bot || now - x.seen < ONLINE_MS, left: !!x.left, count: s.hands[i]?.length ?? 0, side: side(s, i) } : null),
    score: s.score, hand: s.hands[me] ?? [], top: s.disc.length ? s.disc[s.disc.length - 1] : null, stock: s.stock.length,
    turn: s.turn, phase: s.phase, took: s.turn === me ? s.took : null, msg: s.msg, ev: s.ev, over: s.over,
    nextPicked: s.status === "play" ? s.picked[(me + 1) % s.n] ?? [] : [], awayIn: s.status === "play" && s.phase !== "over" && !s.seats[s.turn]?.bot ? Math.max(0, AWAY_MS - (now - s.last)) : null,
  };
}

async function read(code: string) {
  const { data, error } = await db.from("digu_tables").select("v,state").eq("code", code).maybeSingle();
  if (error) throw new Error("Server busy, try again");
  return data as { v: number; state: S } | null;
}
async function write(code: string, v: number, s: S) {
  const { data, error } = await db.from("digu_tables").update({ state: s, v: v + 1, updated_at: new Date().toISOString() }).eq("code", code).eq("v", v).select("v");
  if (error) throw new Error("Server busy, try again");
  return data && data.length ? v + 1 : null;
}
class Oops extends Error {}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const a = String(b.a || "");
  try {
    if (a === "create") {
      const name = clean(b.name); if (!name) throw new Oops("Type your name first");
      const n = [2, 3, 4].includes(Number(b.n)) ? Number(b.n) : 4, rounds = [3, 5, 7, 10, 0].includes(Number(b.rounds)) ? Number(b.rounds) : 5;
      await db.from("digu_tables").delete().lt("updated_at", new Date(Date.now() - 86400000).toISOString()); // tidy up old tables
      const key = newKey(), h = await sha(key), now = Date.now();
      const s: S = { n, rounds, round: 0, status: "lobby", created: now, seats: Array(n).fill(null), score: Array(n === 4 ? 2 : n).fill(0), hands: [], disc: [], stock: [], turn: 0, phase: "draw", took: null, picked: [], last: now, over: null, msg: "", ev: 0 };
      s.seats[0] = { name, h, bot: false, ready: true, seen: now };
      for (let i = 0; i < 8; i++) {
        const code = String(100000 + rnd(900000));
        const { error } = await db.from("digu_tables").insert({ code, v: 0, state: s });
        if (!error) return json({ code, seat: 0, key, view: view(s, code, 0, 0) });
      }
      throw new Error("Couldn't make a table, try again");
    }
    const code = String(b.code || "").replace(/\D/g, "").slice(0, 6);
    if (code.length !== 6) throw new Oops("The code has 6 numbers");
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = await read(code);
      if (!row || row.state.status === "closed") throw new Oops(a === "join" ? "No table with that code" : "This table has closed");
      const s = row.state, now = Date.now();
      if (a === "join") {
        const name = clean(b.name); if (!name) throw new Oops("Type your name first");
        if (s.status !== "lobby") throw new Oops("That game has already started");
        const free = s.seats.findIndex(x => !x); if (free < 0) throw new Oops("That table is full");
        const key = newKey();
        s.seats[free] = { name, h: await sha(key), bot: false, ready: false, seen: now };
        const nv = await write(code, row.v, s); if (nv == null) continue;
        return json({ code, seat: free, key, view: view(s, code, nv, free) });
      }
      const h = await sha(String(b.key || "")), me = s.seats.findIndex(x => x && !x.bot && x.h === h);
      if (me < 0) throw new Oops("You're not at this table");
      const seat = s.seats[me]!; let changed = now - seat.seen > 4000; seat.seen = now;
      const host = me === hostOf(s);
      if (a === "state") { if (advance(s)) changed = true; }
      else if (a === "ready") { if (s.status === "lobby") { seat.ready = !!b.ready; changed = true; } }
      else if (a === "start") {
        if (!host) throw new Oops("Only the table's host can start");
        if (s.status !== "lobby") throw new Oops("Already started");
        if (s.seats.some((x, i) => x && !x.bot && i && !x.ready)) throw new Oops("Wait until everyone is ready");
        const used = new Set(s.seats.filter(Boolean).map(x => x!.name)); let k = 0;
        s.seats = s.seats.map(x => { if (x) return x; while (used.has(BOT_NAMES[k])) k++; const nm = BOT_NAMES[k++] || "Bot"; used.add(nm); return { name: nm, h: "", bot: true, ready: true, seen: now }; });
        s.status = "play"; deal(s); changed = true;
      }
      else if (a === "draw") {
        if (s.status !== "play" || s.turn !== me || s.phase !== "draw") throw new Oops("Not your turn to take a card");
        draw(s, me, b.from === "disc"); changed = true;
      }
      else if (a === "throw" || a === "digu") {
        const id = Number(b.card);
        if (s.status !== "play" || s.turn !== me || s.phase !== "throw") throw new Oops("Not your turn to throw");
        if (!s.hands[me].includes(id)) throw new Oops("That card isn't in your hand");
        if (id === s.took) throw new Oops("You can't throw away the card you just took");
        if (a === "digu") { if (!isDigu(s.hands[me].filter(x => x !== id))) throw new Oops("Not yet — your 10 cards must make groups of 3 · 3 · 4"); endRound(s, me, id); }
        else throwCard(s, me, id);
        changed = true;
      }
      else if (a === "next") {
        if (!host) throw new Oops("Waiting for the host to start the next round");
        if (s.phase !== "over" || s.over?.final) throw new Oops("Not now");
        deal(s); changed = true;
      }
      else if (a === "again") {
        if (!host) throw new Oops("Waiting for the host");
        if (!s.over?.final) throw new Oops("Not now");
        s.round = 0; s.score = s.score.map(() => 0); deal(s); changed = true;
      }
      else if (a === "leave") {
        if (s.status === "lobby") { if (host) s.status = "closed"; else s.seats[me] = null; }
        else if (s.seats.every((x, i) => i === me || !x || x.bot || x.left)) s.status = "closed"; // the last person to leave closes it
        else { seat.bot = true; seat.left = true; seat.name = seat.name + " (left)"; } // their seat plays on as a computer player; the next person becomes host
        s.ev++; s.msg = `${seat.name.replace(" (left)", "")} left the table`;
        const nv = await write(code, row.v, s); if (nv == null) continue;
        return json({ ok: true });
      }
      else throw new Oops("Unknown request");
      let v = row.v;
      if (changed) { const nv = await write(code, row.v, s); if (nv == null) continue; v = nv; }
      return json({ view: view(s, code, v, me) });
    }
    throw new Error("Busy table, try again");
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Something went wrong" }, e instanceof Oops ? 400 : 500);
  }
});

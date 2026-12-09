/* Solitaire (Klondike) for a break between stories.
   Tap a card to send it to the best place, or drag it. Tap the pack to turn cards over (one or three at a time).
   Undo, a timer and a move count; the game in progress is kept on this device, and so are the win counts. */
(function () {
  const SUITS = ["♠", "♥", "♦", "♣"], RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const isRed = s => s === 1 || s === 2;
  const KEY = "ss-sol", SKEY = "ss-sol-stats";
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

  let G = null, hist = [], root = null, board = null, area = null, opts = {}, L = null;
  const els = new Map(), slots = {};
  let tick = null, finishing = false, newArm = 0;

  // ---------- Game rules ----------
  function deal(draw) {
    const deck = [];
    for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) deck.push({ id: s * 13 + r - 1, s, r, up: false });
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const tab = [];
    for (let c = 0; c < 7; c++) { tab.push(deck.splice(0, c + 1)); tab[c][c].up = true; }
    G = { stock: deck, waste: [], found: [[], [], [], []], tab, draw, moves: 0, time: 0, won: false, counted: false };
    hist = []; finishing = false;
    save();
  }
  const pile = p => p.t === "stock" ? G.stock : p.t === "waste" ? G.waste : p.t === "found" ? G.found[p.i] : G.tab[p.i];
  const same = (a, b) => a.t === b.t && (a.i ?? -1) === (b.i ?? -1);
  function canTab(card, col) {
    const top = col[col.length - 1];
    return top ? top.up && isRed(top.s) !== isRed(card.s) && top.r === card.r + 1 : card.r === 13;
  }
  function canFound(card, f) {
    const top = f[f.length - 1];
    return top ? top.s === card.s && card.r === top.r + 1 : card.r === 1 && G.found.indexOf(f) === card.s; // each suit has its own place
  }
  function snapshot() { hist.push(JSON.stringify(G)); if (hist.length > 300) hist.shift(); }
  function started() {
    if (G.counted) return;
    G.counted = true;
    const st = load(SKEY, { played: 0, won: 0, best: 0 }); st.played++; store(SKEY, st);
  }
  function after() {
    for (const col of G.tab) { const t = col[col.length - 1]; if (t && !t.up) t.up = true; }
    G.moves++; started();
    if (G.found.every(f => f.length === 13) && !G.won) {
      G.won = true;
      const st = load(SKEY, { played: 0, won: 0, best: 0 }); st.won++; if (!st.best || G.time < st.best) st.best = G.time; store(SKEY, st);
    }
    save(); render();
  }
  function move(from, idx, to) {
    snapshot();
    const cards = pile(from).splice(idx);
    pile(to).push(...cards);
    after();
  }
  function turnStock() {
    if (!G.stock.length && !G.waste.length) return;
    snapshot();
    if (!G.stock.length) { G.stock = G.waste.reverse().map(c => ({ ...c, up: false })); G.waste = []; }
    else for (let n = Math.min(G.draw, G.stock.length); n > 0; n--) { const c = G.stock.pop(); c.up = true; G.waste.push(c); }
    after();
  }
  // The best place for a card (and those on it): its foundation first, then a column.
  function bestTarget(from, idx) {
    const cards = pile(from).slice(idx), card = cards[0];
    if (cards.length === 1 && from.t !== "found") {
      const fi = G.found.findIndex(f => f.length && f[0].s === card.s);
      if (fi >= 0 && canFound(card, G.found[fi])) return { t: "found", i: fi };
      if (card.r === 1 && !G.found[card.s].length) return { t: "found", i: card.s };
    }
    const cols = [...G.tab.keys()].filter(i => !(from.t === "tab" && from.i === i));
    const ok = cols.filter(i => canTab(card, G.tab[i]));
    // Prefer a column with cards; an empty one only for a king that isn't already at the bottom of its column.
    const filled = ok.find(i => G.tab[i].length);
    if (filled != null) return { t: "tab", i: filled };
    const empty = ok.find(i => !G.tab[i].length);
    if (empty != null && !(from.t === "tab" && idx === 0)) return { t: "tab", i: empty };
    return null;
  }
  function legal(from, idx, to) {
    const src = pile(from), cards = src.slice(idx), card = cards[0];
    if (!card || !card.up || same(from, to)) return false;
    if (from.t !== "tab" && idx !== src.length - 1) return false;
    if (to.t === "found") return cards.length === 1 && canFound(card, G.found[to.i]);
    if (to.t === "tab") return canTab(card, G.tab[to.i]);
    return false;
  }
  const canFinish = () => !G.won && !G.stock.length && !G.waste.length && G.tab.every(c => c.every(x => x.up));
  function finish() {
    if (finishing) return; finishing = true;
    const step = () => {
      if (!G || G.won || !root || !root.isConnected) { finishing = false; return; }
      let best = null;
      G.tab.forEach((col, i) => { const c = col[col.length - 1]; if (c) { const fi = G.found.findIndex(f => canFound(c, f) && (f.length ? f[0].s === c.s : true)); if (fi >= 0 && (!best || c.r < best.r)) best = { r: c.r, from: { t: "tab", i }, idx: col.length - 1, to: { t: "found", i: fi } }; } });
      if (!best) { finishing = false; return; }
      move(best.from, best.idx, best.to);
      setTimeout(step, 110);
    };
    step();
  }
  function where(id) {
    const look = (arr, p) => { const k = arr.findIndex(c => c.id === id); return k >= 0 ? { p, idx: k } : null; };
    return look(G.stock, { t: "stock" }) || look(G.waste, { t: "waste" }) || G.found.map((f, i) => look(f, { t: "found", i })).find(Boolean) || G.tab.map((c, i) => look(c, { t: "tab", i })).find(Boolean);
  }

  // ---------- Drawing ----------
  function layout() {
    // Cards as wide as seven columns allow (up to a comfortable size on tablets), centred.
    // Cards as wide as seven columns allow, but small enough that the top row and a good part of the
    // columns fit the table's height (this matters sideways), centred.
    const W = board.clientWidth || 360, H = (area.clientHeight - (parseFloat(getComputedStyle(area).paddingTop) || 0) - (parseFloat(getComputedStyle(area).paddingBottom) || 0)) || 600, gap = Math.max(3, W * 0.01);
    const cw = Math.min(120, (W - gap * 6) / 7, (H - 8) / (1.4 * 3.1)), ch = cw * 1.4;
    const left = (W - (cw * 7 + gap * 6)) / 2, ty = ch + gap * 4, x = i => left + i * (cw + gap);
    const avail = Math.max(ch * 2, H - 24 - ty - ch);
    return { W, gap, cw, ch, ty, x, left, avail };
  }
  function face(c) {
    // Rank and suit in two corners; a big suit in the middle, or a framed letter on J, Q and K.
    const corner = `${RANKS[c.r]}<i>${SUITS[c.s]}</i>`;
    const mid = c.r > 10 ? `<span class="cf"><b>${RANKS[c.r]}</b><i>${SUITS[c.s]}</i></span>` : `<span class="cs${c.r === 1 ? " ace" : ""}">${SUITS[c.s]}</span>`;
    return `<span class="cr">${corner}</span>${mid}<span class="cr br">${corner}</span>`;
  }
  function cardEl(c) {
    let e = els.get(c.id);
    if (!e) { e = document.createElement("div"); e.className = "sol-card"; e.dataset.id = c.id; e.innerHTML = face(c); board.append(e); els.set(c.id, e); }
    return e;
  }
  function place(e, x, y, z) { e.style.transform = `translate(${x}px,${y}px)`; e.style.zIndex = z; }
  function colOffsets(col) {
    const { ch, avail } = L;
    let down = ch * 0.12, up = ch * 0.34;
    const nd = col.filter(c => !c.up).length, nu = Math.max(0, col.length - nd - 1);
    const need = nd * down + nu * up;
    if (need > avail) up = Math.max(ch * 0.29, (avail - nd * down) / Math.max(1, nu));
    return { down, up };
  }
  function render() {
    if (!board) return;
    L = layout();
    const { cw, ch, ty, x, gap } = L;
    board.style.setProperty("--cw", cw + "px"); board.style.setProperty("--ch", ch + "px");
    place(slots.stock, x(0), 0, 0); slots.stock.classList.toggle("empty", !G.stock.length);
    slots.stock.innerHTML = G.stock.length ? "" : (G.waste.length ? "↻" : "");
    G.found.forEach((f, i) => place(slots["f" + i], x(3 + i), 0, 0));
    G.tab.forEach((c, i) => place(slots["t" + i], x(i), ty, 0));
    G.stock.forEach((c, k) => { const e = cardEl(c); e.className = "sol-card down"; place(e, x(0), 0, 10 + k); });
    const fanN = G.draw === 3 ? 3 : 1, wf = G.waste.length - fanN;
    G.waste.forEach((c, k) => { const e = cardEl(c); e.className = "sol-card" + (isRed(c.s) ? " red" : ""); const off = k > wf ? (k - Math.max(wf, 0)) * cw * 0.3 : 0; place(e, x(1) + Math.min(off, cw * 0.62), 0, 100 + k); });
    G.found.forEach((f, i) => f.forEach((c, k) => { const e = cardEl(c); e.className = "sol-card" + (isRed(c.s) ? " red" : ""); place(e, x(3 + i), 0, 200 + k); }));
    let bottom = ty + ch;
    G.tab.forEach((col, i) => {
      const o = colOffsets(col); let y = ty;
      col.forEach((c, k) => {
        const e = cardEl(c); e.className = "sol-card" + (c.up ? "" : " down") + (isRed(c.s) ? " red" : "");
        place(e, x(i), y, 300 + k); y += c.up ? o.up : o.down;
      });
      if (col.length) bottom = Math.max(bottom, y - (col[col.length - 1].up ? o.up : o.down) + ch);
    });
    board.style.height = bottom + gap * 2 + "px";
    bar();
  }
  const clock = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  function bar() {
    root.querySelector(".sol-moves").textContent = `${G.moves} ${G.moves === 1 ? "move" : "moves"}`;
    root.querySelector(".sol-time").textContent = clock(G.time);
    root.querySelector("[data-sol=hint]").disabled = G.won;
    root.querySelector("[data-sol=undo]").disabled = !hist.length || G.won;
    root.querySelector("[data-sol=draw] span").textContent = `Draw ${load("ss-sol-draw", 1)}`;
    const turned = !!opts.turned?.(), full = !!opts.isFull?.();
    root.querySelector("[data-sol=turn] span").textContent = opts.wantTurn?.() ? "Upright" : "Sideways";
    root.querySelector("[data-sol=turn]").classList.toggle("on", !!opts.wantTurn?.());
    const fb = root.querySelector("[data-sol=full]"); fb.classList.toggle("hidden", !opts.canFull?.());
    fb.querySelector("span").textContent = full ? "Exit full" : "Full screen";
    void turned;
    root.querySelector("[data-sol=finish]").classList.toggle("hidden", !canFinish() || finishing);
    const win = root.querySelector(".sol-win");
    win.classList.toggle("hidden", !G.won);
    if (G.won) {
      const st = load(SKEY, { played: 0, won: 0, best: 0 });
      win.querySelector("p").textContent = `${G.moves} moves in ${clock(G.time)} · You've won ${st.won} of ${st.played} games${st.best ? ` · Best time ${clock(st.best)}` : ""}`;
    }
  }
  // Hint: a good next move, lit up for a moment.
  function findHint() {
    const tops = [];
    if (G.waste.length) tops.push({ p: { t: "waste" }, idx: G.waste.length - 1 });
    G.tab.forEach((col, i) => { if (col.length) tops.push({ p: { t: "tab", i }, idx: col.length - 1 }); });
    for (const c of tops) { const card = pile(c.p)[c.idx], fi = G.found.findIndex(f => canFound(card, f)); if (fi >= 0) return { ...c, to: { t: "found", i: fi } }; }
    // Move a run that uncovers a face-down card (or frees a column for a king).
    for (let i = 0; i < 7; i++) {
      const col = G.tab[i], k = col.findIndex(c => c.up); if (k < 0) continue;
      const card = col[k]; if (k === 0 && card.r === 13) continue;
      for (let j = 0; j < 7; j++) if (j !== i && G.tab[j].length && canTab(card, G.tab[j])) return { p: { t: "tab", i }, idx: k, to: { t: "tab", i: j } };
      if (card.r === 13 && k > 0) { const j = G.tab.findIndex(c => !c.length); if (j >= 0) return { p: { t: "tab", i }, idx: k, to: { t: "tab", i: j } }; }
    }
    if (G.waste.length) { const card = G.waste[G.waste.length - 1]; for (let j = 0; j < 7; j++) if (canTab(card, G.tab[j])) return { p: { t: "waste" }, idx: G.waste.length - 1, to: { t: "tab", i: j } }; }
    if (G.stock.length || G.waste.length) return { stock: true };
    return null;
  }
  let hintT = null;
  function hint() {
    if (G.won) return;
    clearTimeout(hintT); board.querySelectorAll(".hint").forEach(e => e.classList.remove("hint"));
    const h = findHint();
    if (!h) { opts.toast?.("No moves left. Try Undo or start a new game."); return; }
    const lit = [];
    if (h.stock) { lit.push(G.stock.length ? els.get(G.stock[G.stock.length - 1].id) : slots.stock); opts.toast?.("Tap the pack for more cards"); }
    else {
      pile(h.p).slice(h.idx).forEach(c => lit.push(els.get(c.id)));
      const dest = pile(h.to); lit.push(dest.length ? els.get(dest[dest.length - 1].id) : slots[(h.to.t === "found" ? "f" : "t") + h.to.i]);
    }
    lit.forEach(e => e && e.classList.add("hint"));
    hintT = setTimeout(() => lit.forEach(e => e && e.classList.remove("hint")), 1800);
  }
  function shake(id) { const e = els.get(id); if (!e) return; e.classList.remove("shake"); void e.offsetWidth; e.classList.add("shake"); }

  // ---------- Touch: tap or drag ----------
  let ptr = null;
  function down(e) {
    if (G.won || finishing) return;
    const ce = e.target.closest(".sol-card"), se = e.target.closest(".sol-slot");
    if (!ce) { if (se === slots.stock) turnStock(); return; }
    const w = where(+ce.dataset.id); if (!w) return;
    if (w.p.t === "stock") { turnStock(); return; }
    const src = pile(w.p), card = src[w.idx];
    if (!card.up) return;
    if (w.p.t !== "tab" && w.idx !== src.length - 1) return;
    e.preventDefault();
    ptr = { id: e.pointerId, x: e.clientX, y: e.clientY, w, cards: src.slice(w.idx).map(c => els.get(c.id)), drag: false, start: null };
    try { ce.setPointerCapture(e.pointerId); } catch {}
  }
  function moveP(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    const [dx, dy] = delta(e);
    if (!ptr.drag) {
      if (Math.hypot(dx, dy) < 6) return;
      ptr.drag = true;
      ptr.start = ptr.cards.map(el => { const m = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(el.style.transform); return [+m[1], +m[2]]; });
      ptr.cards.forEach((el, k) => { el.classList.add("drag"); el.style.zIndex = 1000 + k; });
    }
    ptr.cards.forEach((el, k) => { el.style.transform = `translate(${ptr.start[k][0] + dx}px,${ptr.start[k][1] + dy}px)`; });
  }
  // Finger movement on the screen → movement on the table (which is turned a quarter round when sideways).
  function delta(e) { const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y; return opts.turned?.() ? [dy, -dx] : [dx, dy]; }
  function up(e) {
    if (!ptr || e.pointerId !== ptr.id) return;
    const [ddx, ddy] = delta(e); const p = ptr; ptr = null;
    p.cards.forEach(el => el.classList.remove("drag"));
    if (!p.drag) { // a tap
      const to = bestTarget(p.w.p, p.w.idx);
      if (to) move(p.w.p, p.w.idx, to); else { shake(pile(p.w.p)[p.w.idx].id); render(); }
      return;
    }
    // Dropped: the place under the middle of the moved card.
    const { cw, ch, ty } = L;
    const cx = p.start[0][0] + ddx + cw / 2, cy = p.start[0][1] + ddy + ch / 2;
    const col = Math.max(0, Math.min(6, Math.floor((cx - L.left + L.gap / 2) / (cw + L.gap))));
    let to = null;
    if (cy < ty - L.gap) { if (col >= 3) to = { t: "found", i: col - 3 }; }
    else to = { t: "tab", i: col };
    if (to && legal(p.w.p, p.w.idx, to)) move(p.w.p, p.w.idx, to);
    else render();
  }

  // ---------- Screen ----------
  const I = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  function build() {
    root.innerHTML = `<div class="sol-top">
        <button class="sb" data-sol="back" aria-label="Close the game">${I('<path d="M15 18l-6-6 6-6"/>')}</button>
        <div class="sol-title"><b>Solitaire</b><span class="sol-pills"><span class="sol-pill sol-moves"></span><span class="sol-pill sol-time"></span></span></div>
        <button class="sb" data-sol="turn">${I('<rect x="3" y="7" width="18" height="11" rx="2"/><path d="M8 3h8"/>')}<span></span></button>
        <button class="sb" data-sol="full">${I('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}<span></span></button>
      </div>
      <div class="sol-area"><div class="sol-board"></div></div>
      <div class="sol-dock">
        <button class="db" data-sol="undo">${I('<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>')}<span>Undo</span></button>
        <button class="db" data-sol="hint">${I('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>')}<span>Hint</span></button>
        <button class="db" data-sol="draw" title="Cards turned over from the pack (from the next game)">${I('<rect x="4" y="6" width="10" height="14" rx="2"/><path d="M8 3h9a2 2 0 0 1 2 2v12"/>')}<span></span></button>
        <button class="db accent" data-sol="new">${I('<path d="M12 5v14M5 12h14"/>')}<span>New</span></button>
      </div>
      <button class="sol-finish hidden" data-sol="finish">Finish: put all the cards up</button>
      <div class="sol-win hidden"><div><div class="sol-trophy">🏆</div><h3 class="sol-h">You won!</h3><p></p><button class="btn" data-sol="new2">Play again</button></div></div>`;
    area = root.querySelector(".sol-area");
    board = root.querySelector(".sol-board");
    els.clear();
    slots.stock = Object.assign(document.createElement("div"), { className: "sol-slot stock" });
    board.append(slots.stock);
    for (let i = 0; i < 4; i++) { const s = document.createElement("div"); s.className = "sol-slot"; s.textContent = SUITS[i]; if (isRed(i)) s.classList.add("red"); board.append(s); slots["f" + i] = s; }
    for (let i = 0; i < 7; i++) { const s = document.createElement("div"); s.className = "sol-slot"; s.textContent = "K"; board.append(s); slots["t" + i] = s; }
    board.addEventListener("pointerdown", down);
    board.addEventListener("pointermove", moveP);
    board.addEventListener("pointerup", up);
    board.addEventListener("pointercancel", e => { if (ptr && e.pointerId === ptr.id) { ptr = null; render(); } });
    board.addEventListener("contextmenu", e => e.preventDefault());
    root.addEventListener("click", e => {
      const b = e.target.closest("[data-sol]"); if (!b) return;
      const a = b.dataset.sol;
      if (a === "back") opts.close?.();
      if (a === "turn") opts.turn?.();
      if (a === "full") { opts.full?.(); setTimeout(bar, 300); }
      if (a === "undo" && hist.length && !G.won) { G = JSON.parse(hist.pop()); save(); render(); }
      if (a === "draw") {
        const d = load("ss-sol-draw", 1) === 1 ? 3 : 1; store("ss-sol-draw", d);
        if (!G.moves) { deal(d); render(); } else opts.toast?.(`Draw ${d} starts with the next game`);
        bar();
      }
      if (a === "new2") { deal(load("ss-sol-draw", 1)); render(); }
      if (a === "new") {
        const lbl = b.querySelector("span");
        if (G.moves && !G.won && Date.now() - newArm > 3000) { newArm = Date.now(); lbl.textContent = "Again?"; opts.toast?.("Tap New again to start a new game"); setTimeout(() => { lbl.textContent = "New"; }, 3000); return; }
        newArm = 0; lbl.textContent = "New"; deal(load("ss-sol-draw", 1)); render();
      }
      if (a === "finish") { finish(); bar(); }
      if (a === "hint") hint();
    });
    addEventListener("resize", () => { if (root?.isConnected && root.offsetParent !== null) setTimeout(render, 60); });
  }
  function save() { store(KEY, G); }

  function show(el, o = {}) {
    opts = o;
    if (root !== el) { root = el; build(); }
    if (!G) { const s = load(KEY, null); if (s && s.tab && !s.won) { G = s; hist = []; } else deal(load("ss-sol-draw", 1)); }
    render();
    clearInterval(tick);
    tick = setInterval(() => {
      if (!root.isConnected || root.offsetParent === null) { clearInterval(tick); return; }
      if (document.hidden || G.won || !G.moves) return;
      G.time++; if (G.time % 5 === 0) save(); bar();
    }, 1000);
  }
  function hide() { clearInterval(tick); if (G) save(); }
  // build: must match SOL_BUILD in app.js; the app refetches a copy that doesn't.
  window.Solitaire = { build: 4, show, hide, render: () => { if (board && G) render(); } };
})();

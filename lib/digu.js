/* Shai Digu: the Maldivian rummy card game, against three computer players.
   Each player holds 10 cards. On your turn take one card (from the pack or the discard pile), then throw one away.
   Call Digu when your 10 cards make three groups: 3 · 3 · 4. A group is three or four cards of the same number,
   or a run of one suit in order (A-2-3 … Q-K-A). Every player plays for themselves: whoever calls Digu takes
   the round bonus, and each other player loses the points left in their hand.
   The game in progress is kept on this device. */
(function () {
  const SUITS = ["♠", "♥", "♦", "♣"], RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const NAMES = ["You", "Humaid", "Layaan", "Shai"];
  const QUICK = ["Hi 👋", "Good luck!", "Nice one!", "So close!", "Hurry up 😄", "Well played", "Good game", "Thanks!"]; // chat quick phrases
  const BOTS = ["Maain", "Humaid", "Layaan", "Nanna", "Onbe", "Shai", "Sahaa"]; // computer players: three are picked for each new game
  const pickBots = () => BOTS.slice().sort(() => Math.random() - .5).slice(0, 3);
  // Turn alert: a buzz and a soft chime when it becomes your turn (saved per phone).
  let alertOn = (() => { try { return localStorage.getItem("ss-digu-alert") !== "0"; } catch { return true; } })();
  let actx = null;
  function wakeSound() { // audio can only start after a tap
    if (actx) { if (actx.state === "suspended") actx.resume().catch(() => {}); return; }
    try { const A = window.AudioContext || window.webkitAudioContext; if (A) actx = new A(); } catch {}
  }
  function chime() {
    if (!actx || actx.state !== "running") return;
    const t0 = actx.currentTime;
    [[784, 0], [1175, 0.13]].forEach(([f, d]) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(0.18, t0 + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.32);
      o.connect(g).connect(actx.destination); o.start(t0 + d); o.stop(t0 + d + 0.35);
    });
  }
  function buzz() {
    try { if (window.VaahakaApp?.vibrate) { window.VaahakaApp.vibrate(70); setTimeout(() => window.VaahakaApp.vibrate(70), 140); return; } } catch {}
    try { navigator.vibrate?.([70, 70, 70]); } catch {}
  }
  function yourTurn() {
    const area = root?.querySelector(".dg-area");
    if (area) { area.classList.remove("yt"); void area.offsetWidth; area.classList.add("yt"); clearTimeout(yourTurn.t); yourTurn.t = setTimeout(() => area.classList.remove("yt"), 1700); }
    if (!alertOn) return;
    buzz(); chime();
  }
  // Simple drawn faces for each player (our own artwork).
  const FACE = (() => {
    const eyes = '<circle cx="17" cy="18.2" r=".95" fill="#2b1d12"/><circle cx="23" cy="18.2" r=".95" fill="#2b1d12"/><path d="M17.6 21.6c1.4 1.2 3.4 1.2 4.8 0" fill="none" stroke="#7a3b26" stroke-width="1.1" stroke-linecap="round"/>';
    const body = (shirt, skin) => `<path d="M5 41c1-8.5 7.2-12.5 15-12.5S34 32.5 35 41z" fill="${shirt}"/><path d="M17 23h6v6.2c-1 1-2 1.5-3 1.5s-2-.5-3-1.5z" fill="${skin}" opacity=".85"/>`;
    const head = skin => `<ellipse cx="20" cy="17.6" rx="7.4" ry="8" fill="${skin}"/><ellipse cx="12.7" cy="18.4" rx="1.3" ry="1.9" fill="${skin}"/><ellipse cx="27.3" cy="18.4" rx="1.3" ry="1.9" fill="${skin}"/>`;
    const wrap = x => `<svg class="dg-face" viewBox="4 3.5 32 32" aria-hidden="true">${x}</svg>`;
    const eyesLow = eyes.replace(/18\.2/g, "19").replace("21.6c1.4 1.2 3.4 1.2 4.8 0", "22.2c1.4 1.2 3.4 1.2 4.8 0");
    const man = (shirt, skin, top) => wrap(body(shirt, skin) + head(skin) + top + eyes);
    const hijab = (dress, scarf, inner, skin, extra = "") => wrap(`<path d="M4.5 41c1.2-8.2 6.6-12.6 15.5-12.6S34.3 32.8 35.5 41z" fill="${dress}"/><path d="M10 19.5C10 12 14.4 7 20 7s10 5 10 12.5v5.5c-1.8 4.6-5.6 7-10 7s-8.2-2.4-10-7z" fill="${scarf}"/><ellipse cx="20" cy="18.6" rx="6.6" ry="7.4" fill="${skin}"/><path d="M12.8 17.2c.8-5 3.6-7.4 7.2-7.4s6.4 2.4 7.2 7.4c-1.8-2-4.2-3-7.2-3s-5.4 1-7.2 3z" fill="${inner}"/>` + extra + eyesLow);
    const you = wrap(body("#1f7a8c", "#c58b62") + head("#d39a6e") + '<path d="M12.4 17c-.4-6 3.1-9.6 7.6-9.6 4.8 0 8.2 3.4 7.6 9.4-1-2.6-2.4-4.3-4.6-4.9-2.2 1.6-6.4 2.1-9.2 1.4-.8 1-1.2 2.2-1.4 3.7z" fill="#1b1410"/>' + eyes);
    // One look per computer player: [face, ring colour]
    const looks = {
      // Maain: short hair and a beard
      Maain: [man("#2f6fb3", "#c4875c", '<path d="M12.6 16.4c-.2-5.8 3.2-9 7.4-9s7.6 3.2 7.4 9c-.9-2.4-2.6-3.6-7.4-3.6s-6.5 1.2-7.4 3.6z" fill="#17110d"/><path d="M12.8 18.6c.6 5.6 3.8 8.6 7.2 8.6s6.6-3 7.2-8.6c-.8 1.8-2 2.4-3 2.4-1 1.2-2.6 1.6-4.2 1.6s-3.2-.4-4.2-1.6c-1 0-2.2-.6-3-2.4z" fill="#241a14"/>'), "#3b82c4"],
      // Humaid: a cap
      Humaid: [man("#2b5b78", "#b5784e", '<path d="M12.4 15.6c0-5.2 3.4-8.4 7.6-8.4s7.6 3.2 7.6 8.4z" fill="#2d3a4a"/><path d="M11.2 15.2h17.6c1.4 0 1.4 2.2 0 2.2H11.2c-1.4 0-1.4-2.2 0-2.2z" fill="#1f2935"/><circle cx="20" cy="7.6" r="1" fill="#f3c95c"/>'), "#c27a2c"],
      // Layaan: curly hair and glasses
      Layaan: [man("#3f8a4f", "#d09466", '<g fill="#1a1310"><circle cx="13.4" cy="13.4" r="2.6"/><circle cx="16.4" cy="10.6" r="2.9"/><circle cx="20" cy="9.5" r="3.1"/><circle cx="23.6" cy="10.6" r="2.9"/><circle cx="26.6" cy="13.4" r="2.6"/></g><g fill="none" stroke="#2a2a2a" stroke-width=".9"><circle cx="17" cy="18.2" r="2.2"/><circle cx="23" cy="18.2" r="2.2"/><path d="M19.2 18.2h1.6"/></g>'), "#4a9a5a"],
      // Onbe: side-parted hair and a moustache
      Onbe: [man("#a8433a", "#a96a44", '<path d="M12.4 16.6c-.3-5.6 3-9.2 7.8-9.2 4.4 0 7.6 3 7.4 8.6-1.2-2.8-3.4-4.6-6.4-4.8-1.6 1.8-5.6 2.6-8.8 5.4z" fill="#14100c"/><path d="M16.6 20.7c1.3-1 2.4-1 3.4-.2 1-.8 2.1-.8 3.4.2-1 1-2.3 1.1-3.4.4-1.1.7-2.4.6-3.4-.4z" fill="#1c1410"/>'), "#b5473c"],
      // Nanna: a rose headscarf
      Nanna: [hijab("#9c3f78", "#c2569a", "#a8427f", "#dca37a"), "#3a9a78"],
      // Sahaa: a teal headscarf with a gold pin
      Sahaa: [hijab("#1f6f66", "#2a9d8f", "#23867a", "#c98d62", '<circle cx="27.6" cy="25.4" r="1.2" fill="#f3c95c"/><circle cx="27.6" cy="25.4" r=".5" fill="#fff6d8"/>'), "#8a5cc2"],
      // Shai: a navy headscarf with a cream trim
      Shai: [hijab("#263b5c", "#34507a", "#2c4468", "#e0ac84", '<path d="M12.6 19.4c.5-6.2 3.5-9.8 7.4-9.8s6.9 3.6 7.4 9.8" fill="none" stroke="#eadcb4" stroke-width=".9"/><circle cx="16" cy="21.6" r="1.1" fill="#e48a7a" opacity=".45"/><circle cx="24" cy="21.6" r="1.1" fill="#e48a7a" opacity=".45"/>'), "#c9a23a"],
    };
    return { you, looks };
  })();
  const isRed = s => s === 1 || s === 2;
  const KEY = "ss-digu";
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const card = id => ({ id, s: Math.floor(id / 13), r: id % 13 + 1 });
  const name = id => { const c = card(id); return RANKS[c.r] + SUITS[c.s]; };
  const BONUS = 50;
  const signed = n => n > 0 ? "+" + n : n < 0 ? "−" + -n : "0";
  const value = id => { const r = id % 13 + 1; return r > 10 ? 10 : r; };

  let D = null, root = null, opts = {}, sel = null, sortMode = "group", timer = null, newArm = 0, popId = null, paused = false, fresh = false, roundsPick = 5;
  let ON = null, localD = null, pollT = null, busy = false, onScreen = null, joinCode = "", playersPick = 4; // online friends table
  const ROUND_OPTS = [3, 5, 7, 10, 0]; // 0 = no limit

  // ---------- Groups ----------
  // Every group of 3 or 4 cards that can be made from these cards (as arrays of card ids).
  function melds(hand) {
    const out = [], cs = hand.map(card);
    for (let r = 1; r <= 13; r++) {
      const g = cs.filter(c => c.r === r).map(c => c.id);
      if (g.length >= 3) { if (g.length === 4) { out.push(g); for (let k = 0; k < 4; k++) out.push(g.filter((_, j) => j !== k)); } else out.push(g); }
    }
    for (let s = 0; s < 4; s++) {
      const at = r => { const rr = r === 14 ? 1 : r; const c = cs.find(c => c.s === s && c.r === rr); return c ? c.id : null; };
      for (let L = 3; L <= 4; L++) for (let st = 1; st + L - 1 <= 14; st++) {
        const ids = []; for (let r = st; r < st + L; r++) { const id = at(r); if (id === null) break; ids.push(id); }
        if (ids.length === L) out.push(ids);
      }
    }
    return out;
  }
  // The groups that cover the most cards (fewest points left over).
  function cover(hand) {
    const ms = melds(hand); let best = { used: [], left: hand.slice(), pts: hand.reduce((a, id) => a + value(id), 0) };
    (function go(i, used, taken) {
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
  const isDigu = hand => hand.length === 10 && cover(hand).left.length === 0;
  // How good a 10-card hand is (for the computer players).
  function worth(hand) {
    const c = cover(hand); let near = 0;
    const left = c.left.map(card);
    for (let a = 0; a < left.length; a++) for (let b = a + 1; b < left.length; b++) {
      const x = left[a], y = left[b];
      if (x.r === y.r) near += 3;
      else if (x.s === y.s) { const d = Math.abs(x.r - y.r); if (d === 1 || d === 12) near += 2.5; else if (d === 2 || d === 11) near += 1.5; }
    }
    return (10 - c.left.length) * 10 + near - c.pts * 0.15;
  }
  // From 11 cards: the card to throw, and whether the 10 left make Digu.
  // avoid: cards the next player (always an opponent) took from the discard pile, seen by everyone.
  // A card near those would likely help them, so it is kept back when there is a choice.
  function helps(id, avoid) {
    const c = card(id);
    return (avoid || []).some(a => { const x = card(a); return x.r === c.r || (x.s === c.s && Math.abs(x.r - c.r) <= 2); });
  }
  function bestThrow(hand11, keep, avoid) {
    let best = null;
    for (const id of hand11) {
      if (id === keep) continue;
      const rest = hand11.filter(x => x !== id);
      if (isDigu(rest)) return { id, digu: true };
      const w = worth(rest) + value(id) * 0.05 - (helps(id, avoid) ? 2 : 0);
      if (!best || w > best.w) best = { id, w };
    }
    return best;
  }
  function diguThrow(hand11, keep) {
    for (const id of hand11) if (id !== keep && isDigu(hand11.filter(x => x !== id))) return id;
    return null;
  }

  // ---------- Rounds ----------
  function newGame(n = roundsPick) { D = { v: 4, ind: [0, 0, 0, 0], round: 0, wins: [0, 0, 0, 0], rounds: n, bn: pickBots() }; deal(); }
  function deal() {
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    D.round++;
    D.hands = [0, 1, 2, 3].map(() => deck.splice(0, 10));
    D.disc = [deck.pop()]; D.stock = deck;
    D.turn = (D.round - 1) % 4; D.phase = "draw"; D.took = null; D.over = null; D.picked = [[], [], [], []];
    D.msg = D.turn === 0 ? "Your turn — take a card from the pack or the discard pile" : `${nm(D.turn)} starts this round`;
    sel = null; popId = null; save();
  }
  function refill() {
    if (D.stock.length) return true;
    if (D.disc.length < 2) return false;
    const top = D.disc.pop(); D.stock = D.disc; D.disc = [top];
    for (let i = D.stock.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [D.stock[i], D.stock[j]] = [D.stock[j], D.stock[i]]; }
    opts.toast?.("The discard pile was shuffled into a new pack");
    return true;
  }
  function draw(p, fromDisc) {
    let id;
    if (fromDisc) { id = D.disc.pop(); D.took = id; (D.picked ||= [[], [], [], []])[p].push(id); }
    else { if (!refill()) { endRound(-1); return null; } id = D.stock.pop(); D.took = null; }
    D.hands[p].push(id); D.phase = "throw";
    return id;
  }
  function throwCard(p, id) {
    const h = D.hands[p]; h.splice(h.indexOf(id), 1); D.disc.push(id);
    D.took = null; D.phase = "draw"; D.turn = (p + 1) % 4;
  }
  function endRound(w, thrown) {
    if (w >= 0 && thrown != null) { const h = D.hands[w]; h.splice(h.indexOf(thrown), 1); D.disc.push(thrown); }
    const rows = D.hands.map((h, p) => { const c = cover(h); return { p, left: p === w ? 0 : c.pts, groups: c.used, rest: c.left }; });
    // The winner takes the round bonus; everyone else loses the points left in their hand.
    const delta = rows.map(r => w < 0 ? 0 : r.p === w ? BONUS : -r.left);
    if (w >= 0) D.wins[w]++;
    delta.forEach((d, p) => D.ind[p] += d);
    D.over = { w, rows, deltaRel: delta, final: !!D.rounds && D.round >= D.rounds }; D.phase = "over"; save();
    if (D.over.final) localRecord(D.ind[0] > Math.max(...D.ind.slice(1)));
  }

  // ---------- Computer players ----------
  function botStep() {
    if (paused || ON) { timer = null; return; }
    clearTimeout(timer); timer = null;
    if (!D || D.over || D.turn === 0 || !root?.isConnected) return;
    const p = D.turn, h = D.hands[p];
    if (D.phase === "draw") {
      const top = D.disc[D.disc.length - 1];
      let take = false;
      if (top != null) { const b = bestThrow([...h, top], top); take = b.digu || (b.w ?? 0) > worth(h) + 2; }
      const id = draw(p, take); if (id === null) { render(); return; }
      D.msg = take ? `${nm(p)} took ${name(id)} from the discard pile` : `${nm(p)} took a card from the pack`;
      save(); render(); timer = setTimeout(botStep, 850); return;
    }
    const b = bestThrow(h, D.took, D.picked?.[(p + 1) % 4]);
    if (b.digu) { D.msg = `${nm(p)} called Digu!`; endRound(p, b.id); render(); return; }
    throwCard(p, b.id); popId = b.id;
    D.msg = D.turn === 0 ? `${nm(p)} threw ${name(b.id)} — your turn: take a card` : `${nm(p)} threw ${name(b.id)}`;
    save(); render();
    if (D.turn !== 0) timer = setTimeout(botStep, 750); else yourTurn();
  }
  function kick() { if (!ON && !paused && !timer && D && !D.over && D.turn !== 0) timer = setTimeout(botStep, 700); }

  // ---------- You ----------
  function youDraw(fromDisc) {
    if (D.turn !== 0 || D.phase !== "draw" || D.over) return;
    if (fromDisc && !D.disc.length) return;
    if (ON) { sel = null; act("draw", { from: fromDisc ? "disc" : "stock" }); return; }
    const id = draw(0, fromDisc); if (id === null) { render(); return; }
    popId = id; sel = null;
    D.msg = diguThrow(D.hands[0], D.took) != null ? "You can call Digu! Pick the card to throw, then tap Digu" : "Now throw a card away: tap it, then tap Throw";
    save(); render();
  }
  function youThrow(id) {
    if (D.turn !== 0 || D.phase !== "throw" || D.over) return;
    if (id == null) { opts.toast?.("Tap a card in your hand first"); return; }
    if (id === D.took) { opts.toast?.("You can't throw away the card you just took"); return; }
    if (ON) { sel = null; act("throw", { card: id }); return; }
    throwCard(0, id); popId = id; sel = null; D.msg = ""; save(); render(); kick();
  }
  function youDigu() {
    if (D.turn !== 0 || D.phase !== "throw" || D.over) return;
    let id = sel != null && sel !== D.took && isDigu(D.hands[0].filter(x => x !== sel)) ? sel : diguThrow(D.hands[0], D.took);
    if (id == null) { opts.toast?.("Not yet — your 10 cards must make groups of 3 · 3 · 4"); return; }
    if (ON) { sel = null; act("digu", { card: id }); return; }
    D.msg = "You called Digu!"; endRound(0, id); render();
  }

  // ---------- Who sits where (the phone game, or an online table seen from your seat) ----------
  const nP = () => D?.n || 4;
  const nm = p => p === 0 ? "You" : D?.names ? D.names[p] : D?.bn?.[p - 1] || NAMES[p];
  const SEAT_C = ["#1e5e7a", "#3b82c4", "#3a9a78", "#c27a2c", "#8a5cc2"];
  const initial = s => (String(s || "?").trim()[0] || "?").toUpperCase();
  // Your face, each computer player's own drawn face, or a person's initial at an online table
  function avatar(p, extra = "") {
    if (p === 0 && !D?.names) return `<span class="dg-av" style="--c:${SEAT_C[0]}">${FACE.you}${extra}</span>`;
    const bot = !D?.names || (D.bot[p] && !/\(left\)/.test(D.names[p])), L = bot && FACE.looks[nm(p)];
    if (L) return `<span class="dg-av" style="--c:${L[1]}">${L[0]}${extra}</span>`;
    return `<span class="dg-av dg-ini" style="--c:${SEAT_C[((D?.abs?.[p] ?? p) % 5)]}"><em>${initial(nm(p))}</em>${extra}</span>`;
  }
  const scoreLine = () => `You <b>${signed(D.ind[0])}</b> · Best other <b>${signed(Math.max(...D.ind.slice(1)))}</b>`;

  // ---------- Screen ----------
  const I = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  function face(id, cls = "") {
    const c = card(id), corner = `${RANKS[c.r]}<i>${SUITS[c.s]}</i>`;
    const mid = `<span class="cs${c.r === 1 ? " ace" : ""}">${SUITS[c.s]}</span>`;
    return `<div class="sol-card dg-c${isRed(c.s) ? " red" : ""}${c.r > 10 ? " pic" : ""}${cls}" data-id="${id}"><span class="cr">${corner}</span>${mid}<span class="cr br">${corner}</span></div>`;
  }
  function ordered() {
    const h = D.hands[0].slice();
    if (sortMode === "suit") return h.sort((a, b) => a - b);
    if (sortMode === "rank") return h.sort((a, b) => (a % 13) - (b % 13) || a - b);
    const c = cover(h), out = [];
    c.used.forEach(g => out.push(...g.slice().sort((a, b) => (a % 13) - (b % 13) || a - b)));
    return out.concat(c.left.sort((a, b) => a - b));
  }
  function build() {
    root.innerHTML = `<div class="sol-top">
        <button class="sb" data-dg="back" aria-label="Close the game">${I('<path d="M15 18l-6-6 6-6"/>')}</button>
        <div class="sol-title"><b>Shai Digu</b><span class="sol-pills"><span class="sol-pill dg-round"></span><span class="sol-pill dg-score"></span></span></div>
        <button class="sb dg-bell" data-dg="alert"></button>
        <button class="sb" data-dg="help" aria-label="How to play">${I('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>')}</button>
        <button class="sb" data-dg="menu" aria-label="Game menu: new game or leave">${I('<path d="M4 6h16M4 12h16M4 18h16"/>')}<span>Menu</span></button>
        <button class="sb" data-dg="turn">${I('<rect x="3" y="7" width="18" height="11" rx="2"/><path d="M8 3h8"/>')}<span></span></button>
        <button class="sb" data-dg="full">${I('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>')}<span></span></button>
      </div>
      <div class="dg-area">
        <div class="dg-table"><div class="dg-yt" aria-live="polite">Your turn</div><div class="dg-opps"></div><div class="dg-mid"></div><div class="dg-info"><div class="dg-steps"></div><div class="dg-msg"></div></div></div>
        <div class="dg-me"></div>
        <div class="dg-hand"></div>
        <div class="dg-ctrl">
          <button class="dg-btn" data-dg="sort">${I('<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>')}<span></span></button>
          <button class="dg-btn" data-dg="throw">${I('<path d="M12 19V5M5 12l7-7 7 7"/>')}<span>Throw</span></button>
          <button class="dg-digu" data-dg="digu"><b>DIGU!</b><small>3 · 3 · 4</small></button>
        </div>
      </div>
      <div class="sol-win dg-over hidden"><div></div></div>
      <div class="sol-win dg-menu hidden"><div class="dg-howto dg-menubox"></div></div>
      <div class="sol-win dg-online hidden"><div></div></div>
      <div class="dg-chat hidden" data-dg="chatx"><div class="dg-cpanel" role="dialog" aria-label="Table chat">
        <div class="dg-chead"><b>Table chat</b><small class="dg-csub"></small><button class="dg-x" data-dg="chatx" aria-label="Close chat">${I('<path d="M6 6l12 12M18 6 6 18"/>')}</button></div>
        <div class="dg-clist" aria-live="polite"></div>
        <div class="dg-quick">${QUICK.map(t => `<button data-dg="cq" data-t="${t}">${t}</button>`).join("")}</div>
        <div class="dg-cform"><input class="dg-cin" maxlength="120" placeholder="Message the table" enterkeyhint="send" autocomplete="off" aria-label="Message"><button class="btn" data-dg="csend" aria-label="Send">${I('<path d="M4 12 20 4l-4 16-4-7z"/><path d="M12 13 20 4"/>')}</button></div>
      </div></div>
      <div class="sol-win dg-confirm hidden"><div class="dg-howto dg-cbox"></div></div>
      <div class="sol-win dg-help hidden"><div class="dg-howto">
        <small class="dg-kick">How to play</small>
        <h3>Make 3 · 3 · 4 and call Digu first</h3>
        <p class="dg-lead">Ten cards each, no jokers. Every player plays for themselves. Against the computer you play three of <b>Maain</b>, <b>Humaid</b>, <b>Layaan</b>, <b>Nanna</b>, <b>Onbe</b>, <b>Shai</b> and <b>Sahaa</b>.</p>
        <div class="dg-ex"><figure><div class="dg-grp">${[15,16,17].map(id => face(id)).join("")}</div><figcaption>Run of 3</figcaption></figure><figure><div class="dg-grp">${[8,21,47].map(id => face(id)).join("")}</div><figcaption>Set of 3</figcaption></figure><figure><div class="dg-grp">${[10,11,12,0].map(id => face(id)).join("")}</div><figcaption>Run of 4</figcaption></figure></div>
        <ol class="dg-steps3">
          <li><b>Take &amp; throw</b><span>Take a card from the pack or the discard pile, then throw one card away.</span></li>
          <li><b>Build 3 · 3 · 4</b><span>A run is one suit in order (A-2-3 … Q-K-A). A set is the same number. Green dots show cards already in a group.</span></li>
          <li><b>Call Digu!</b><span>When all 10 cards are in groups, tap the gold button. Whoever calls it gets +${BONUS}, and every other player loses the points left in their hand (J Q K = 10, A = 1).</span></li>
        </ol>
        <button class="btn" data-dg="helpok">Let's play</button></div></div>`;
    root.addEventListener("pointerdown", wakeSound, { passive: true });
    root.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.classList?.contains("dg-cin")) { e.preventDefault(); chatSend(e.target.value, e.target); } });
    root.addEventListener("click", e => {
      const b = e.target.closest("[data-dg]");
      if (b?.dataset.dg === "alert") {
        alertOn = !alertOn; try { localStorage.setItem("ss-digu-alert", alertOn ? "1" : "0"); } catch {}
        opts.toast?.(alertOn ? "Turn alert on — buzz and sound when it's your turn" : "Turn alert off"); if (alertOn) { wakeSound(); buzz(); setTimeout(chime, 30); }
        render(); return;
      }
      if (b) {
        const a = b.dataset.dg;
        if (a === "chatx") { if (e.target === b || b.tagName === "BUTTON") chatOpen(false); return; }
        if (a === "chat") { chatOpen(true); return; }
        if (a === "cq") { chatSend(b.dataset.t); return; }
        if (a === "csend") { const inp = root.querySelector(".dg-cin"); chatSend(inp.value, inp); return; }
        if (a === "cno" || a === "cyes") { root.querySelector(".dg-confirm").classList.add("hidden"); const f = confirmOk; confirmOk = null; if (a === "cyes") f?.(); return; }
        if (/^(o|players$|key$|share$)/.test(a)) { onlineClick(a, b); return; }
        if (ON && (a === "next" || a === "again")) { act(a); return; }
        if (ON && a === "resume") { closeMenu(true); return; }
        if (ON && a === "leave") { closeMenu(true); opts.close?.(); return; }
        if (a === "back") opts.close?.();
        if (a === "turn") opts.turn?.();
        if (a === "full") { opts.full?.(); setTimeout(render, 300); }
        if (a === "help") root.querySelector(".dg-help").classList.remove("hidden");
        if (a === "helpok") root.querySelector(".dg-help").classList.add("hidden");
        if (a === "sort") { sortMode = { group: "suit", suit: "rank", rank: "group" }[sortMode]; store("ss-digu-sort", sortMode); render(); }
        if (a === "throw") youThrow(sel);
        if (a === "digu") youDigu();
        if (a === "stock") youDraw(false);
        if (a === "disc") { if (D.phase === "throw" && D.turn === 0) youThrow(sel); else youDraw(true); }
        if (a === "next" && !D.over?.final) { deal(); render(); kick(); }
        if (a === "again") { newGame(D.rounds || 0); save(); render(); kick(); }
        if (a === "rounds") { roundsPick = +b.dataset.n; store("ss-digu-rounds", roundsPick); root.querySelectorAll(".dg-rounds button").forEach(x => x.setAttribute("aria-checked", String(+x.dataset.n === roundsPick))); }
        if (a === "menu") openMenu();
        if (a === "resume") closeMenu();
        if (a === "new") {
          if (played() && !b.dataset.sure) { askConfirm("Start a new game?", `This game's scores go back to 0. The new game has ${roundsPick ? roundsPick + " rounds" : "no round limit"}.`, "New game", () => { b.dataset.sure = "1"; b.click(); }); return; }
          newArm = 0; fresh = false; clearTimeout(timer); timer = null; newGame(); save(); closeMenu(); render();
          if (!load("ss-digu-help", 0)) { store("ss-digu-help", 1); root.querySelector(".dg-help").classList.remove("hidden"); }
        }
        if (a === "leave") { if (D) save(); closeMenu(true); opts.close?.(); }
        return;
      }
      const c = e.target.closest(".dg-hand .dg-c");
      if (c) {
        const id = +c.dataset.id;
        if (D.turn === 0 && D.phase === "throw" && sel === id) { youThrow(id); return; }
        sel = sel === id ? null : id; render();
        if (D.turn === 0 && D.phase === "draw") opts.toast?.("First take a card from the pack or the discard pile");
      }
    });
    addEventListener("resize", () => { if (root?.isConnected && root.offsetParent !== null) setTimeout(render, 60); });
  }
  function render() {
    if (!root || !D) return;
    const area = root.querySelector(".dg-area"), handEl = root.querySelector(".dg-hand");
    const W = area.clientWidth, H = area.clientHeight, wide = W > H * 1.25;
    area.classList.toggle("wide", wide);
    const n = D.hands[0].length, step = 0.56, cs = getComputedStyle(area), inner = W - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
      HW = wide ? Math.max(200, inner - 330) : inner, st = wide ? step : 0.47; // the hand never sets the width: it is fitted to the screen
    const hw = Math.max(34, Math.min(100, (HW - 24) / (1.35 + (n - 1) * st), (H * (wide ? 0.3 : 0.22)) / 1.4));
    const pw = Math.max(40, Math.min(108, W * (wide ? 0.12 : 0.26), (H * (wide ? 0.23 : 0.2)) / 1.4));
    area.style.setProperty("--hw", hw + "px"); area.style.setProperty("--ov", (st - 1).toFixed(2)); area.style.setProperty("--pw", pw + "px");
    const my = D.turn === 0 && !D.over;
    // Other players, round the top of the table
    const opps = Array.from({ length: nP() - 1 }, (_, i) => i + 1);
    root.querySelector(".dg-opps").innerHTML = opps.map(p => `<div class="dg-seat${D.turn === p && !D.over ? " on" : ""}${D.away?.[p] ? " away" : ""}">
      ${avatar(p, `<span class="dg-n" title="Cards in hand">${D.hands[p].length}</span>`)}
      ${ON ? bubble(p) : ""}<b>${esc(nm(p))}</b><small>${D.away?.[p] ? "Offline" : `${signed(D.ind[p])} pts`}${D.names && D.bot[p] && !/\(left\)/.test(D.names[p]) ? " · computer" : ""}</small></div>`).join("");
    // Pack and discard pile
    const top = D.disc[D.disc.length - 1];
    root.querySelector(".dg-mid").innerHTML = `
      <div class="dg-pile"><button class="dg-slot${my && D.phase === "draw" ? " can" : ""}" data-dg="stock" aria-label="Take a card from the pack">
        ${D.stock.length ? `${D.stock.length > 2 ? '<div class="sol-card down dg-under2"></div>' : ""}${D.stock.length > 1 ? '<div class="sol-card down dg-under"></div>' : ""}<div class="sol-card down"></div>` : ""}</button><small>Pack · ${D.stock.length}</small></div>
      <div class="dg-pile"><button class="dg-slot${my ? " can" : ""}" data-dg="disc" aria-label="Discard pile">
        ${top != null ? face(top, popId === top ? " pop" : "") : ""}</button><small>Discard</small></div>`;
    root.querySelector(".dg-steps").innerHTML = `<span class="${my && D.phase === "draw" ? "on" : ""}">1 · Take</span><i>→</i><span class="${my && D.phase === "throw" ? "on" : ""}">2 · Throw</span>`;
    root.querySelector(".dg-msg").textContent = D.msg || (my ? (D.phase === "draw" ? "Your turn — take a card from the pack or the discard pile" : "Throw a card away") : `${nm(D.turn)} is playing…`);
    // You
    root.querySelector(".dg-me").innerHTML = `<div class="dg-seat me${my ? " on" : ""}">${D.names ? avatar(0, '<span class="dg-you">You</span>') : `<span class="dg-av">${FACE.you}<span class="dg-you">You</span></span>`}
      <span class="dg-who"><small class="dg-st">${my ? (D.awayIn != null && D.awayIn < 20000 ? `Your turn · ${Math.ceil(D.awayIn / 1000)}s` : "Your turn") : "Waiting"}</small><b>You ${signed(D.ind[0])}</b></span>${ON ? bubble(0) : ""}</div>${ON ? chatBtn("dg-chatb") : ""}`;
    // Your hand, fanned
    const inG = new Set(cover(D.hands[0]).used.flat()), ord = ordered(), mid = (ord.length - 1) / 2;
    handEl.innerHTML = ord.map((id, k) => face(id, (sel === id ? " sel" : "") + (inG.has(id) ? " in" : "") + (popId === id && D.hands[0].includes(id) ? " pop" : "") + (D.took === id ? " took" : ""))
      .replace('class="sol-card', `style="--r:${((k - mid) * 2.6).toFixed(1)}deg;--y:${(((k - mid) ** 2) * hw * 0.008).toFixed(1)}px" class="sol-card`)).join("");
    // Buttons
    root.querySelector(".dg-round").textContent = `${ON ? `#${ON.code} · ` : ""}Round ${D.round}${D.rounds ? ` of ${D.rounds}` : ""}`;
    const bell = root.querySelector("[data-dg=alert]");
    bell.innerHTML = alertOn ? I('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>') : I('<path d="M8.7 3A6 6 0 0 1 18 8c0 3.1.6 5.2 1.3 6.6M17 17H3s3-2 3-9c0-.9.2-1.8.6-2.6"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0M2 2l20 20"/>');
    bell.setAttribute("aria-label", alertOn ? "Turn alert is on. Tap to turn it off" : "Turn alert is off. Tap to turn it on");
    bell.classList.toggle("off", !alertOn);
    root.querySelector(".dg-score").innerHTML = scoreLine();
    root.querySelector("[data-dg=sort] span").textContent = { group: "Groups", suit: "Suit", rank: "Number" }[sortMode];
    root.querySelector("[data-dg=throw]").disabled = !(my && D.phase === "throw" && sel != null);
    const can = my && D.phase === "throw" && diguThrow(D.hands[0], D.took) != null;
    const dg = root.querySelector("[data-dg=digu]"); dg.disabled = !can; dg.classList.toggle("ready", can);
    root.querySelector("[data-dg=turn] span").textContent = opts.wantTurn?.() ? "Upright" : "Sideways";
    root.querySelector("[data-dg=turn]").classList.toggle("on", !!opts.wantTurn?.());
    const fb = root.querySelector("[data-dg=full]"); fb.classList.toggle("hidden", !opts.canFull?.());
    fb.querySelector("span").textContent = opts.isFull?.() ? "Exit full" : "Full screen";
    // Shrink the piles (and then the hand) until the table fits above your cards, whatever the screen or text size.
    const tbl = root.querySelector(".dg-table");
    let p2 = pw, h2 = hw;
    for (let k = 0; k < 10 && tbl.scrollHeight > tbl.clientHeight + 1; k++) {
      if (p2 > 44) { p2 *= 0.88; area.style.setProperty("--pw", p2 + "px"); }
      else if (h2 > 40) { h2 *= 0.9; area.style.setProperty("--hw", h2 + "px"); }
      else break;
    }
    // End of round
    const ov = root.querySelector(".dg-over");
    ov.classList.toggle("hidden", !D.over);
    if (D.over) ov.firstElementChild.innerHTML = overHTML();
    // Online: a ring round the player whose turn it is runs down until the computer moves for them
    if (D.names && D.awayIn != null && !D.over) root.querySelectorAll(".dg-seat.on .dg-av").forEach(e => { e.classList.add("tm"); e.style.setProperty("--t", Math.max(0, Math.min(1, D.awayIn / 45000)).toFixed(3)); e.classList.toggle("low", D.awayIn < 12000); });
    popId = null;
  }
  function save() { if (!ON) store(KEY, D); }
  // The end-of-round sheet: every player on their own.
  function overHTML() {
    const o = D.over, w = o.w, fin = o.final, host = !ON || ON.view.host === ON.view.you;
    const groups = w >= 0 && o.rows[w] ? o.rows[w].groups.map(g => `<div class="dg-grp">${g.map(id => face(id)).join("")}</div>`).join("") : "";
    let lead, rows, head, finHead;
    const best = Math.max(...D.ind), top = D.ind.map((v, p) => v === best ? p : -1).filter(p => p >= 0);
    lead = top.length > 1 ? 0 : top[0] === 0 ? 1 : -1;
    rows = D.ind.map((v, p) => `<tr class="${w === p ? "w" : ""}"><td>${esc(nm(p))}</td><td>${signed(o.deltaRel?.[p] ?? 0)}</td><td><b>${signed(v)}</b></td></tr>`).join("");
    head = w === 0 ? "Digu! You win the round" : w > 0 ? `${esc(nm(w))} called Digu` : "No more cards — a draw";
    finHead = top.length > 1 ? "The match is a draw" : top[0] === 0 ? "You win the match!" : `${esc(nm(top[0]))} wins the match`;
    const losers = w >= 0 ? o.rows.filter(r => r.p !== w) : [];
    const btns = fin
      ? (host ? `<div class="dg-mrow"><button class="btn" data-dg="again">${ON ? "Play again" : "New game"}</button><button class="dg-btn" data-dg="${ON ? "oleave" : "leave"}">Leave</button></div>` : `<p class="dg-left">Waiting for the host to start again…</p><button class="dg-btn" data-dg="oleave">Leave table</button>`)
      : (host ? `<button class="btn" data-dg="next">${D.rounds && D.round + 1 === D.rounds ? "Last round" : "Next round"}</button>` : `<p class="dg-left">Waiting for the host to deal the next round…</p>`);
    return `<div class="sol-trophy">${fin ? (lead > 0 ? "🏆" : lead < 0 ? "🃏" : "🤝") : w === 0 ? "🏆" : w > 0 ? "🃏" : "🤝"}</div>
        ${fin ? `<small class="dg-kick">Match over · ${D.rounds} rounds</small><h3 class="sol-h dg-final">${finHead}</h3><p class="dg-left">Last round: ${w === 0 ? "you called Digu" : w > 0 ? `${esc(nm(w))} called Digu` : "no more cards, a draw"}</p>` : `<small class="dg-kick">Round ${D.round}${D.rounds ? ` of ${D.rounds}` : ""}</small><h3 class="sol-h">${head}</h3>`}
        ${groups ? `<div class="dg-show">${groups}</div>` : ""}
        <table class="dg-tbl"><tr><th></th><th>This round</th><th>${fin ? "Final" : "Total"}</th></tr>${rows}</table>
        ${losers.length ? `<p class="dg-left">Left in hand: ${losers.map(r => `${esc(nm(r.p))} ${r.left}`).join(" · ")}</p>` : ""}
        ${btns}`;
  }
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  // A game worth carrying on: anything played beyond a fresh deal.
  function inProgress() { return !!D && !fresh; }
  function played() { return !!D && (D.round > 1 || D.ind.some(Boolean) || D.hands[0].length !== 10 || D.disc.length > 1 || !!D.over); }
  function openMenu() {
    paused = true; clearTimeout(timer); timer = null; newArm = 0;
    const box = root.querySelector(".dg-menubox"), go = inProgress();
    const who = p => avatar(p);
    const saved = load(OKEY, null);
    if (ON) {
      box.innerHTML = `<small class="dg-kick">Friends table #${ON.code}</small><h3>Paused? Not quite</h3>
        <p class="dg-lead">The table plays on while this menu is open. If you're away for 45 seconds on your turn, the computer moves for you.</p>
        <button class="btn dg-mbtn" data-dg="resume"><b>Back to the table</b></button>
        <div class="dg-mrow"><button class="dg-btn" data-dg="help">${I('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>')}<span>How to play</span></button>
        <button class="dg-btn" data-dg="oleave">${I('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>')}<span>Leave table</span></button></div>`;
      root.querySelector(".dg-menu").classList.remove("hidden"); return;
    }
    box.innerHTML = `<small class="dg-kick">Shai Digu</small>
      <h3>Every player for themselves</h3>
      <div class="dg-four">${[0, 1, 2, 3].map(p => `<div>${who(p)}<small>${esc(nm(p))}</small></div>`).join("")}</div>
      ${go ? `<button class="btn dg-mbtn" data-dg="resume"><b>Continue</b><small>Round ${D.round}${D.rounds ? ` of ${D.rounds}` : ""} · You ${signed(D.ind[0])} · Best other ${signed(Math.max(...D.ind.slice(1)))}</small></button>` : ""}
      <div class="dg-rlabel">Rounds in a new game</div>
      <div class="dg-rounds" role="radiogroup" aria-label="Rounds in a new game">${ROUND_OPTS.map(n => `<button role="radio" aria-checked="${n === roundsPick}" data-dg="rounds" data-n="${n}">${n || "∞"}</button>`).join("")}</div>
      <button class="btn dg-mbtn${go ? " alt" : ""}" data-dg="new"><b>New game</b><small>${go ? "Scores start again from 0" : "Deal ten cards each"}</small></button>
      <div class="dg-friends"><div class="dg-rlabel">Play with friends</div>
        ${ME ? `<button class="dg-pchip" data-dg="oprofile"><span class="dg-av dg-ini" style="--c:${SEAT_C[(ME.tag || "A").charCodeAt(0) % 5]}"><em>${initial(ME.name)}</em></span><span><b>${esc(ME.name)}</b><small>Friend code ${ME.tag}</small></span>${I('<path d="M9 18l6-6-6-6"/>')}</button>` : ""}
        ${(FR?.invites || []).slice(0, 2).map(x => `<div class="dg-inv">${I('<path d="M4 4h16v16H4z"/><path d="M4 7l8 6 8-6"/>')}<span><b>${esc(x.from)}</b> invited you to a table</span><button class="dg-sbtn go" data-dg="ojoininv" data-code="${x.code}">Join</button></div>`).join("")}
        ${saved ? `<button class="btn dg-mbtn" data-dg="oresume"><b>Back to table ${saved.code}</b><small>Rejoin your friends</small></button>` : ""}
        <div class="dg-mrow"><button class="dg-btn dg-fbtn" data-dg="ocreate-open">${I('<path d="M12 5v14M5 12h14"/>')}<span>Create table</span></button>
        <button class="dg-btn dg-fbtn" data-dg="ojoin-open">${I(KEYI)}<span>Join with code</span></button></div>
        <button class="dg-btn dg-wide" data-dg="ofriends">${I('<circle cx="9" cy="8" r="4"/><path d="M2 21c.8-3.8 3.6-6 7-6s6.2 2.2 7 6M16 4.5a4 4 0 0 1 0 7M22 21c-.5-2.6-2-4.4-4-5.3"/>')}<span>Friends</span>${badge() ? `<i class="dg-badge">${badge()}</i>` : ""}</button></div>
      <div class="dg-mrow"><button class="dg-btn" data-dg="help">${I('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>')}<span>How to play</span></button>
      <button class="dg-btn" data-dg="leave">${I('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>')}<span>Leave game</span></button></div>`;
    root.querySelector(".dg-menu").classList.remove("hidden");
  }
  function closeMenu(stay) { root.querySelector(".dg-menu").classList.add("hidden"); if (!stay) { paused = false; kick(); } }


  // ---------- Profile and friends ----------
  // A guest profile: id + private key on this phone, a name and a friend code others type to add you.
  const MKEY = "ss-digu-me", LSTAT = "ss-digu-local";
  let ME = load(MKEY, null), FR = null, frT = null, backTo = "menu", s_after = "";
  const meArgs = () => ME ? { pid: ME.pid, pkey: ME.pkey } : {};
  async function ensureProfile(name) {
    name = clean(name); if (!name) return null;
    if (ME && ME.name === name) return ME;
    try {
      const j = await api("profile", { name, ...meArgs() });
      ME = { pid: j.pid, pkey: j.pkey || ME?.pkey, tag: j.tag, name: j.name }; store(MKEY, ME); store(NKEY, name);
    } catch (e) { if (/profile wasn't found/.test(e.message)) { ME = null; store(MKEY, null); return ensureProfile(name); } throw e; }
    return ME;
  }
  async function refreshFriends(a = "me", extra = {}) {
    if (!ME) return null;
    try { FR = await api(a, { ...meArgs(), ...extra }); ME.name = FR.me.name; ME.tag = FR.me.tag; store(MKEY, ME); }
    catch (e) { if (/profile wasn't found/.test(e.message)) { ME = null; store(MKEY, null); } if (a !== "me") opts.toast?.(e.message); return null; }
    if (onScreen === "friends") showOnline("friends");
    if (onScreen === "profile") showOnline("profile");
    const m = root?.querySelector(".dg-menu"); if (m && !m.classList.contains("hidden") && !ON) openMenu();
    return FR;
  }
  function friendsTick() { clearTimeout(frT); frT = null; if (!root?.isConnected || root.offsetParent === null || !ME) return; refreshFriends(); frT = setTimeout(friendsTick, 25000); }
  const ago = t => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? `Seen ${Math.max(1, m)} min ago` : m < 1440 ? `Seen ${Math.round(m / 60)} h ago` : `Seen ${Math.round(m / 1440)} d ago`; };
  const badge = () => FR ? FR.requests.length + FR.invites.length : 0;
  function localRecord(win) { const r = load(LSTAT, { matches: 0, wins: 0 }); r.matches++; if (win) r.wins++; store(LSTAT, r); }
  function personRow(f, btns, sub) {
    return `<div class="dg-frow"><span class="dg-av dg-ini" style="--c:${SEAT_C[(f.tag || f.name).charCodeAt(0) % 5]}"><em>${initial(f.name)}</em>${f.online ? '<span class="dg-on"></span>' : ""}</span>
      <span class="dg-fwho"><b>${esc(f.name)}</b><small class="${f.online ? "on" : ""}">${sub ?? (f.online ? "Online now" : f.seen ? ago(f.seen) : "")}</small></span>${btns}</div>`;
  }
  // ---------- Online friends table ----------
  // The table lives on the Digu server (Supabase function "digu"); this phone keeps only its seat key.
  const OKEY = "ss-digu-online", NKEY = "ss-digu-name";
  async function api(a, extra = {}) {
    const sb = opts.sb; if (!sb) throw new Error("Online play isn't available here");
    let r;
    try { r = await fetch(sb.url + "/functions/v1/digu", { method: "POST", headers: { "content-type": "application/json", apikey: sb.key }, body: JSON.stringify({ a, ...extra }) }); }
    catch { throw new Error("No internet — check your connection"); }
    const j = await r.json().catch(() => ({ error: "The server didn't answer, try again" }));
    if (!r.ok || j.error) { const e = new Error(j.error || "Something went wrong"); e.gone = /closed|not at this table|No table/.test(j.error || ""); throw e; }
    return j;
  }
  const seatArgs = () => ({ code: ON.code, key: ON.key });
  async function act(a, extra = {}) {
    if (!ON || busy) return; busy = true;
    try { const j = await api(a, { ...seatArgs(), ...extra }); if (j.view) applyView(j.view); }
    catch (e) { if (e.gone) dropTable(e.message); else opts.toast?.(e.message); }
    finally { busy = false; }
  }
  // ---------- Table chat ----------
  // Messages travel in every view; a bubble shows over whoever just spoke, and the chat button counts what you haven't read.
  const BUB_MS = 4500;
  let bubbles = {}, bubT = null, chatIsOpen = false;
  const chatList = () => ON?.view?.chat || [];
  const unread = () => chatList().filter(m => m.i > (ON?.seen ?? 0) && m.p !== ON.view.you).length;
  const chatBtn = cls => { const u = unread(); return `<button class="${cls}" data-dg="chat" aria-label="Table chat${u ? `, ${u} new` : ""}">${I('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/>')}<span>Chat</span>${u ? `<i class="dg-badge">${u > 9 ? "9+" : u}</i>` : ""}</button>`; };
  function markRead() {
    const l = chatList(); if (!ON || !l.length) return;
    ON.seen = l[l.length - 1].i; const t = load(OKEY, null); if (t && t.code === ON.code) store(OKEY, { ...t, seen: ON.seen });
  }
  function chatIn(v) {
    const l = v.chat || [], last = l.length ? l[l.length - 1].i : 0;
    if (ON.lastI == null) { ON.lastI = last; if (ON.seen == null) ON.seen = last; return; } // what was said before you arrived counts as read
    const fresh = l.filter(m => m.i > ON.lastI); ON.lastI = Math.max(ON.lastI, last);
    if (!fresh.length) return;
    const now = Date.now();
    fresh.forEach(m => { bubbles[(m.p - v.you + v.n) % v.n] = { t: m.t, until: now + BUB_MS }; });
    clearTimeout(bubT); bubT = setTimeout(() => { bubbles = {}; if (ON?.view?.status === "play") render(); }, BUB_MS + 50);
    if (chatIsOpen) { markRead(); drawChat(); }
    else if (fresh.some(m => m.p !== v.you)) buzzSoft();
  }
  function buzzSoft() { if (!alertOn) return; try { if (window.Bridge?.vibrate) window.Bridge.vibrate(25); else navigator.vibrate?.(25); } catch {} }
  const bubble = r => { const b = bubbles[r]; return b && b.until > Date.now() ? `<span class="dg-bub">${esc(b.t)}</span>` : ""; };
  function drawChat() {
    const box = root.querySelector(".dg-clist"); if (!box || !ON?.view) return;
    const v = ON.view, l = chatList();
    root.querySelector(".dg-csub").textContent = `Table ${ON.code}`;
    let prev = null;
    box.innerHTML = l.length ? l.map(m => {
      const mine = m.p === v.you, same = prev && prev.p === m.p && prev.name === m.name; prev = m;
      return `<div class="dg-cm${mine ? " me" : ""}${same ? " same" : ""}">${mine || same ? "" : `<small>${esc(m.name)}</small>`}<span>${esc(m.t)}</span></div>`;
    }).join("") : `<p class="dg-cempty">Say hi to the table 👋<br><small>Only people at this table see these messages.</small></p>`;
    box.scrollTop = box.scrollHeight;
  }
  function chatOpen(on) {
    chatIsOpen = !!on && !!ON;
    root.querySelector(".dg-chat").classList.toggle("hidden", !chatIsOpen);
    if (chatIsOpen) { markRead(); drawChat(); }
    if (!ON) return;
    if (ON.view?.status === "lobby") { if (onScreen === "lobby") showOnline("lobby"); } else render();
  }
  async function chatSend(text, inp) {
    text = String(text || "").trim(); if (!text || !ON) return;
    if (inp) inp.value = "";
    try { const j = await api("chat", { ...seatArgs(), text }); if (j.view && ON) applyView(j.view); }
    catch (e) { if (inp && !inp.value) inp.value = text; opts.toast?.(e.message); }
  }
  // Turn the server's view (seats numbered round the table) into the same shape the phone game draws, with you at seat 0.
  function fromView(v) {
    const n = v.n, me = v.you, abs = r => (r + me) % n, rel = a => (a - me + n) % n;
    const seats = Array.from({ length: n }, (_, r) => v.seats[abs(r)]);
    const d = { online: true, n, round: v.round, rounds: v.rounds, abs: seats.map((_, r) => abs(r)),
      names: seats.map(x => x?.name || ""), bot: seats.map(x => !!x?.bot), away: seats.map(x => !!x && !x.online),
      hands: seats.map((x, r) => r === 0 ? v.hand.slice() : Array(x?.count || 0).fill(-1)),
      disc: v.top != null ? [v.top] : [], stock: Array(v.stock).fill(-1), turn: rel(v.turn), phase: v.phase, took: v.took,
      ind: seats.map((_, r) => v.score[abs(r)] ?? 0), awayIn: v.awayIn, over: null, msg: "" };
    if (v.over) {
      const o = v.over, rows = Array.from({ length: n }, (_, r) => o.rows.find(x => x.p === abs(r))).map((x, r) => ({ ...x, p: r }));
      d.over = { w: o.w >= 0 ? rel(o.w) : -1, rows, final: o.final, deltaRel: rows.map((_, r) => o.delta[abs(r)] ?? 0) };
    }
    // What happened, said from your side of the table
    const myName = v.seats[me]?.name || "";
    let m = v.msg || "";
    if (myName && m.startsWith(myName + " ")) m = "You " + m.slice(myName.length + 1).replace(/^starts/, "start").replace(/^is away/, "were away");
    if (d.turn === 0 && v.phase === "draw" && !v.over) m = (m && !/^You /.test(m) ? m + " — " : "") + "your turn: take a card";
    if (d.turn === 0 && v.phase === "throw") m = d.hands[0].length && diguThrow(d.hands[0], d.took) != null ? "You can call Digu! Pick the card to throw, then tap Digu" : "Now throw a card away: tap it, then tap Throw";
    d.msg = m;
    return d;
  }
  function applyView(v) {
    if (ON.view && v.v < ON.v) return; // an older answer arriving late
    const prev = ON.view; ON.view = v; ON.v = v.v;
    chatIn(v);
    if (chatIsOpen) drawChat();
    if (v.status === "lobby") { if (!/^(friends|profile|setup)$/.test(onScreen)) showOnline("lobby"); return; }
    if (/^(lobby|wait|friends|profile|setup)$/.test(onScreen || "")) hideOnline();
    const wasMine = prev && prev.status === "play" && prev.turn === prev.you && prev.phase !== "over";
    const top0 = prev?.top;
    D = fromView(v);
    if (v.top != null && v.top !== top0) popId = v.top;
    if (sel != null && !D.hands[0].includes(sel)) sel = null;
    render();
    if (v.status === "play" && v.turn === v.you && v.phase === "draw" && !wasMine && !v.over) yourTurn();
  }
  async function poll() {
    clearTimeout(pollT); pollT = null;
    if (!ON || !root?.isConnected || root.offsetParent === null) return;
    if (!busy && document.visibilityState !== "hidden") {
      try { const j = await api("state", seatArgs()); if (ON && j.view && (j.view.v > ON.v || !ON.view || j.view.awayIn != null)) applyView(j.view); }
      catch (e) { if (e.gone) { dropTable(e.message); return; } }
    }
    if (ON) pollT = setTimeout(poll, onScreen === "lobby" ? 1500 : 1100);
  }
  function enterTable(j) {
    ON = { code: j.code, seat: j.seat, key: j.key, v: -1, view: null, seen: j.seen ?? null, lastI: null };
    store(OKEY, { code: j.code, seat: j.seat, key: j.key, ...(j.seen != null ? { seen: j.seen } : {}) });
    bubbles = {};
    if (!localD && D && !D.online) localD = D;
    paused = true; clearTimeout(timer); timer = null;
    root.querySelector(".dg-menu").classList.add("hidden");
    applyView(j.view); poll();
  }
  function dropTable(why) {
    clearTimeout(pollT); pollT = null; chatOpen(false); ON = null; store(OKEY, null); hideOnline(); bubbles = {};
    D = localD || D; if (D?.online) { D = null; newGame(); fresh = true; } localD = null;
    if (why) opts.toast?.(why);
    render(); openMenu();
  }
  async function resumeTable() {
    const t = load(OKEY, null); if (!t) return;
    showOnline("wait");
    try { const j = await api("state", { code: t.code, key: t.key }); enterTable({ ...t, view: j.view }); }
    catch (e) { hideOnline(); store(OKEY, null); opts.toast?.(e.gone ? "That table has closed" : e.message); openMenu(); }
  }
  // Sheets: create a table, join with a code, the lobby
  const KEYI = '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3 21 2M16 7l3 3M19 4l2 2"/>';
  function showOnline(kind) {
    onScreen = kind;
    const el = root.querySelector(".dg-online"), box = el.firstElementChild;
    el.classList.remove("hidden"); box.className = "dg-howto dg-obox dg-o-" + kind;
    const name = esc(ME?.name || load(NKEY, ""));
    const nameField = `<label class="dg-field"><span>Your name</span><input class="dg-name" maxlength="16" autocomplete="nickname" placeholder="Name your friends will see" value="${name}"></label>`;
    if (kind === "wait") { box.innerHTML = `<small class="dg-kick">Friends table</small><h3>Connecting…</h3>`; return; }
    const backBtn = `<button class="dg-x" data-dg="oback" aria-label="Back">${I('<path d="M15 18l-6-6 6-6"/>')}</button>`;
    if (kind === "setup") {
      box.innerHTML = `${backBtn}<small class="dg-kick">Your profile</small><h3>What should friends call you?</h3>
        ${nameField}<p class="dg-note">${I('<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/>')}<span>You get a friend code. Share it so friends can add you, and see when they're online. Your profile stays on this phone: no email or password.</span></p>
        <button class="btn dg-mbtn" data-dg="osetup"><b>Continue</b></button>`;
      return;
    }
    if (kind === "profile") {
      const st = FR?.me?.stats || {}, lr = load(LSTAT, { matches: 0, wins: 0 });
      const rate = st.matches ? Math.round(100 * st.wins / st.matches) + "%" : "–";
      const tile = (v, l, c = "") => `<div class="dg-tile ${c}"><b>${v}</b><small>${l}</small></div>`;
      box.innerHTML = `${backBtn}<small class="dg-kick">Your profile</small>
        <div class="dg-pcard"><span class="dg-av dg-ini big" style="--c:${SEAT_C[(ME.tag || "A").charCodeAt(0) % 5]}"><em>${initial(ME.name)}</em></span>
          <div class="dg-pinfo">${nameField}</div></div>
        <div class="dg-lcode"><span>Friend code</span><b>${ME.tag}</b><button class="dg-btn" data-dg="oshareme">${I('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>')}<span>Share</span></button></div>
        <div class="dg-rlabel">With friends</div>
        <div class="dg-tiles">${tile(st.matches || 0, "Matches")}${tile(st.wins || 0, "Wins")}${tile(rate, "Win rate", "g")}${tile(st.digus || 0, "Digu calls")}</div>
        <div class="dg-rlabel">Against the computer</div>
        <div class="dg-tiles two">${tile(lr.matches, "Matches")}${tile(lr.wins, "Wins")}</div>
        <button class="btn dg-mbtn" data-dg="osavename"><b>Save name</b></button>`;
      return;
    }
    if (kind === "friends") {
      const f = FR || { friends: [], requests: [], sent: [], invites: [] };
      const canInvite = ON?.view?.status === "lobby";
      const sec = (t, rows) => rows.length ? `<div class="dg-rlabel">${t}</div><div class="dg-flist">${rows.join("")}</div>` : "";
      box.innerHTML = `${backBtn}<small class="dg-kick">Shai Digu</small><h3>Friends</h3>
        <div class="dg-addf"><input class="dg-ftag" maxlength="6" placeholder="Friend code" autocapitalize="characters" autocomplete="off" spellcheck="false"><button class="btn" data-dg="oadd">Add</button></div>
        <p class="dg-mycode">Your friend code: <b>${ME.tag}</b> <button class="dg-link" data-dg="oshareme">Share</button></p>
        ${sec("Invites", f.invites.map(x => personRow({ name: x.from, tag: x.code }, `<button class="dg-sbtn" data-dg="odismiss" data-id="${x.id}" aria-label="Dismiss">✕</button><button class="dg-sbtn go" data-dg="ojoininv" data-code="${x.code}">Join</button>`, `Invited you to a table of ${x.n}`)))}
        ${sec("Requests", f.requests.map(x => personRow(x, `<button class="dg-sbtn" data-dg="oanswer" data-id="${x.id}" data-ok="">Decline</button><button class="dg-sbtn go" data-dg="oanswer" data-id="${x.id}" data-ok="1">Accept</button>`, "Sent you a friend request")))}
        ${f.friends.length ? sec("Friends", f.friends.map(x => personRow(x, `${canInvite ? `<button class="dg-sbtn go" data-dg="oinvite" data-id="${x.id}">Invite</button>` : ""}<button class="dg-sbtn ic" data-dg="ounfriend" data-id="${x.id}" data-name="${esc(x.name)}" aria-label="Remove ${esc(x.name)}">${I('<circle cx="9" cy="8" r="4"/><path d="M2 21c.8-3.8 3.6-6 7-6s6.2 2.2 7 6M16 11h6"/>')}</button>`)))
          : `<p class="dg-note small">No friends yet. Ask a friend for their code and add it above.</p>`}
        ${sec("Sent", f.sent.map(x => personRow(x, `<button class="dg-sbtn" data-dg="oanswer" data-id="${x.id}" data-ok="">Cancel</button>`, "Waiting for them to accept")))}`;
      return;
    }
    if (kind === "create") {
      box.innerHTML = `<button class="dg-x" data-dg="oback" aria-label="Back">${I('<path d="M15 18l-6-6 6-6"/>')}</button>
        <small class="dg-kick">Play with friends</small><h3>Create a table</h3>
        ${nameField}
        <div class="dg-opt"><span>Players</span><div class="dg-seg" role="radiogroup" aria-label="Players">${[2, 3, 4].map(n => `<button role="radio" aria-checked="${n === playersPick}" data-dg="players" data-n="${n}">${n}</button>`).join("")}</div></div>
        <div class="dg-opt"><span>Rounds</span><div class="dg-seg" role="radiogroup" aria-label="Rounds">${ROUND_OPTS.map(n => `<button role="radio" aria-checked="${n === roundsPick}" data-dg="orounds" data-n="${n}">${n || "∞"}</button>`).join("")}</div></div>
        <p class="dg-note">${I(KEYI)}<span>You get a 6-digit code to share. Seats nobody takes are played by the computer. Each player plays for themselves.</span></p>
        <button class="btn dg-mbtn" data-dg="ocreate"><b>Create table</b></button>`;
      return;
    }
    if (kind === "join") {
      box.innerHTML = `<button class="dg-x" data-dg="oback" aria-label="Back">${I('<path d="M15 18l-6-6 6-6"/>')}</button>
        <small class="dg-kick">Play with friends</small><h3>Join with a code</h3>
        <div class="dg-jl">${nameField}
        <div class="dg-code" aria-label="Table code">${Array.from({ length: 6 }, (_, i) => `<span class="${i === joinCode.length ? "at" : ""}">${joinCode[i] || ""}</span>`).join("")}</div>
        <button class="btn dg-mbtn" data-dg="ojoin" ${joinCode.length === 6 ? "" : "disabled"}><b>Join table</b></button></div>
        <div class="dg-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => `<button data-dg="key" data-k="${k}">${k}</button>`).join("")}<button data-dg="key" data-k="paste" aria-label="Paste code">${I('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>')}</button><button data-dg="key" data-k="0">0</button><button data-dg="key" data-k="del" aria-label="Delete">${I('<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><path d="M18 9l-6 6M12 9l6 6"/>')}</button></div>`;
      return;
    }
    // lobby
    const v = ON.view, n = v.n, isHost = v.host === v.you, joined = v.seats.filter(Boolean).length;
    const notReady = v.seats.some((x, i) => x && !x.bot && !x.ready);
    const seatCard = (x, i) => x ? `<div class="dg-lseat${i === v.you ? " me" : ""}">
        <span class="dg-av dg-ini" style="--c:${SEAT_C[i % 5]}"><em>${initial(x.name)}</em>${x.online ? "" : '<span class="dg-off" title="Offline"></span>'}</span>
        <b>${esc(x.name)}${i === v.you ? " <small>(you)</small>" : ""}</b>
        <small class="${x.ready ? "ok" : ""}">${i === v.host ? "Host" : x.ready ? "Ready" : "Not ready"}</small>
</div>`
      : `<div class="dg-lseat empty"><span class="dg-av dg-ini"><em>···</em></span><b>Waiting…</b><small>Empty seat</small></div>`;
    const empty = n - joined;
    box.innerHTML = `<small class="dg-kick">Friends table · ${v.rounds ? v.rounds + " rounds" : "no round limit"}</small>
      <div class="dg-lcode"><span>Table code</span><b>${ON.code.slice(0, 3)} ${ON.code.slice(3)}</b><button class="dg-btn" data-dg="share">${I('<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>')}<span>Share</span></button></div>
      <div class="dg-lseats n${n}">${v.seats.map(seatCard).join("")}</div>
      <p class="dg-lstat"><i class="dot"></i>${joined} of ${n} at the table${empty ? ` · ${isHost ? "start now and the computer plays the empty seat" + (empty > 1 ? "s" : "") : "waiting for more players"}` : ""}</p>
      <div class="dg-mrow">
        ${isHost ? `<button class="btn dg-mbtn" data-dg="ostart" ${notReady ? "disabled" : ""}><b>${notReady ? "Waiting for ready…" : "Start match"}</b></button>`
          : `<button class="btn dg-mbtn${v.seats[v.you]?.ready ? " alt" : ""}" data-dg="oready"><b>${v.seats[v.you]?.ready ? "Ready ✓" : "I'm ready"}</b></button>`}
        ${chatBtn("dg-btn dg-lchat")}
        <button class="dg-btn" data-dg="oleave">${I('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>')}<span>Leave</span></button></div>
      ${empty && ME ? `<button class="dg-btn dg-wide" data-dg="ofriends">${I('<circle cx="9" cy="8" r="4"/><path d="M2 21c.8-3.8 3.6-6 7-6s6.2 2.2 7 6M19 8v6M16 11h6"/>')}<span>Invite friends</span></button>` : ""}`;
  }
  function hideOnline() { onScreen = null; root?.querySelector(".dg-online")?.classList.add("hidden"); }
  const readName = () => { const v = clean(root.querySelector(".dg-name")?.value); if (v) store(NKEY, v); return v; };
  const clean = v => String(v ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
  async function onlineClick(a, b) {
    if (a === "oback") { if (backTo === "lobby" && ON?.view?.status === "lobby") { backTo = "menu"; showOnline("lobby"); } else { hideOnline(); openMenu(); } return true; }
    if (a === "ofriends" || a === "oprofile") {
      backTo = onScreen === "lobby" ? "lobby" : "menu";
      if (!ME) { showOnline("setup"); s_after = a; return true; }
      showOnline(a === "ofriends" ? "friends" : "profile"); refreshFriends(); return true;
    }
    if (a === "osetup") {
      const name = readName(); if (!name) { opts.toast?.("Type your name first"); return true; }
      b.disabled = true;
      try { await ensureProfile(name); await refreshFriends(); showOnline(s_after === "oprofile" ? "profile" : "friends"); friendsTick(); } catch (e) { opts.toast?.(e.message); b.disabled = false; }
      return true;
    }
    if (a === "osavename") { const name = readName(); if (!name) { opts.toast?.("Type your name first"); return true; } try { await ensureProfile(name); opts.toast?.("Saved"); await refreshFriends(); } catch (e) { opts.toast?.(e.message); } return true; }
    if (a === "oshareme") {
      const text = `Add me on Shai Digu in Dhivehi Vaahaka. My friend code: ${ME.tag}`;
      try { if (navigator.share) { await navigator.share({ text }); return true; } } catch { return true; }
      try { await navigator.clipboard.writeText(ME.tag); opts.toast?.("Friend code copied"); } catch { opts.toast?.(`Your friend code: ${ME.tag}`); }
      return true;
    }
    if (a === "oadd") {
      const tag = (root.querySelector(".dg-ftag")?.value || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (tag.length !== 6) { opts.toast?.("A friend code has 6 letters and numbers"); return true; }
      const r = await refreshFriends("add", { tag }); if (r) opts.toast?.("Friend request sent"); return true;
    }
    if (a === "oanswer") { await refreshFriends("answer", { id: b.dataset.id, ok: !!b.dataset.ok }); return true; }
    if (a === "odismiss") { await refreshFriends("dismiss", { id: b.dataset.id }); return true; }
    if (a === "ounfriend") { askConfirm(`Remove ${b.dataset.name}?`, "You'll need each other's friend code to be friends again.", "Remove", () => { if (FR) { FR.friends = FR.friends.filter(x => x.id !== b.dataset.id); showOnline("friends"); } refreshFriends("unfriend", { id: b.dataset.id }); }, "Cancel"); return true; }
    if (a === "oinvite") { const r = await refreshFriends("invite", { id: b.dataset.id, code: ON?.code }); if (r) opts.toast?.("Invite sent"); return true; }
    if (a === "ojoininv") {
      if (ON) { opts.toast?.("Leave your table first"); return true; }
      const name = ME?.name || load(NKEY, ""); if (busy) return true; busy = true;
      try { const j = await api("join", { name, code: b.dataset.code, ...meArgs() }); busy = false; hideOnline(); enterTable(j); }
      catch (e) { opts.toast?.(e.message); refreshFriends(); } finally { busy = false; }
      return true;
    }
    if (a === "ocreate-open") { joinCode = ""; showOnline("create"); return true; }
    if (a === "ojoin-open") { joinCode = ""; showOnline("join"); return true; }
    if (a === "oresume") { resumeTable(); return true; }
    if (a === "players") { readName(); playersPick = +b.dataset.n; store("ss-digu-players", playersPick); showOnline("create"); return true; }
    if (a === "orounds") { readName(); roundsPick = +b.dataset.n; store("ss-digu-rounds", roundsPick); showOnline("create"); return true; }
    if (a === "key") {
      readName(); const k = b.dataset.k;
      if (k === "del") joinCode = joinCode.slice(0, -1);
      else if (k === "paste") { try { const t = (await navigator.clipboard.readText()).replace(/\D/g, ""); if (t.length >= 6) joinCode = t.slice(0, 6); else opts.toast?.("No 6-digit code to paste"); } catch { opts.toast?.("Type the code with the numbers"); } }
      else if (joinCode.length < 6) joinCode += k;
      showOnline("join"); return true;
    }
    if (a === "ocreate" || a === "ojoin") {
      const name = readName(); if (!name) { opts.toast?.("Type your name first"); root.querySelector(".dg-name")?.focus(); return true; }
      if (busy) return true; busy = true; b.disabled = true;
      try { await ensureProfile(name).catch(() => null); const j = await api(a === "ocreate" ? "create" : "join", a === "ocreate" ? { name, n: playersPick, rounds: roundsPick, ...meArgs() } : { name, code: joinCode, ...meArgs() }); busy = false; enterTable(j); friendsTick(); }
      catch (e) { opts.toast?.(e.message); b.disabled = false; }
      finally { busy = false; }
      return true;
    }
    if (a === "share") {
      const text = `Join my Shai Digu table in Dhivehi Vaahaka. Table code: ${ON.code}`;
      try { if (navigator.share) { await navigator.share({ text }); return true; } } catch { return true; }
      try { await navigator.clipboard.writeText(ON.code); opts.toast?.("Code copied — send it to your friends"); } catch { opts.toast?.(`Table code: ${ON.code}`); }
      return true;
    }
    if (a === "oready") { act("ready", { ready: !ON.view.seats[ON.view.you]?.ready }); return true; }
    if (a === "ostart") { act("start"); return true; }
    if (a === "oleave") {
      if (!ON) return true;
      const go = () => { const t = seatArgs(); api("leave", t).catch(() => {}); root.querySelector(".dg-over").classList.add("hidden"); dropTable("You left the table"); };
      const v = ON.view;
      if (v?.status === "lobby") askConfirm("Leave the table?", v.host === v.you ? "The table closes for everyone, and its code stops working." : "Your seat is freed for someone else. You can join again with the code.", "Leave", go);
      else if (v?.over?.final) go();
      else askConfirm("Leave the match?", "The computer plays your seat for the rest of the match, and you can't come back to this table.", "Leave", go);
      return true;
    }
    return false;
  }
  // A small "are you sure?" sheet
  let confirmOk = null;
  function askConfirm(title, body, ok, fn, no = "Keep playing") {
    confirmOk = fn;
    const el = root.querySelector(".dg-confirm");
    el.firstElementChild.innerHTML = `<h3>${title}</h3><p class="dg-lead">${body}</p><div class="dg-mrow"><button class="dg-btn" data-dg="cno"><span>${no}</span></button><button class="btn dg-danger" data-dg="cyes">${ok}</button></div>`;
    el.classList.remove("hidden");
  }
  function show(el, o = {}) {
    opts = o;
    sortMode = load("ss-digu-sort", "group");
    roundsPick = +load("ss-digu-rounds", 5); if (!ROUND_OPTS.includes(roundsPick)) roundsPick = 5;
    if (root !== el) { root = el; build(); }
    if (!D) { const s = load(KEY, null); if (s && s.hands && s.ind && s.v === 4) { D = s; D.bn ||= pickBots(); } else { newGame(); fresh = true; } } // only a v4 save (each player on their own) is carried on
    playersPick = +load("ss-digu-players", 4); if (![2, 3, 4].includes(playersPick)) playersPick = 4;
    render();
    if (ON) { poll(); friendsTick(); if (ON.view?.status === "lobby") showOnline("lobby"); return; } // back to the friends table
    openMenu(); // every visit opens on the menu: carry on, or start a new game
    friendsTick();
  }
  function hide() { clearTimeout(timer); timer = null; clearTimeout(pollT); pollT = null; clearTimeout(frT); frT = null; if (D) save(); }
  // build: must match DIGU_BUILD in app.js; the app refetches a copy that doesn't.
  window.Digu = { build: 18, show, hide, render: () => { if (root && D) render(); }, _t: { melds, cover, isDigu, worth, bestThrow } };
})();

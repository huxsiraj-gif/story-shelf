/* Digu: the Maldivian rummy card game, against three computer players.
   Each player holds 10 cards. On your turn take one card (from the pack or the discard pile), then throw one away.
   Call Digu when your 10 cards make three groups: 3 · 3 · 4. A group is three or four cards of the same number,
   or a run of one suit in order (A-2-3 … Q-K-A). Two teams of two: you and Mariyam (across the table) against
   Ali and Ibrahim. When anyone calls Digu their team takes the round bonus, and the other team loses the points
   left in both its players' hands.
   The game in progress is kept on this device. */
(function () {
  const SUITS = ["♠", "♥", "♦", "♣"], RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
  const NAMES = ["You", "Ali", "Mariyam", "Ibrahim"];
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
    return [
      // You
      wrap(body("#1f7a8c", "#c58b62") + head("#d39a6e") + '<path d="M12.4 17c-.4-6 3.1-9.6 7.6-9.6 4.8 0 8.2 3.4 7.6 9.4-1-2.6-2.4-4.3-4.6-4.9-2.2 1.6-6.4 2.1-9.2 1.4-.8 1-1.2 2.2-1.4 3.7z" fill="#1b1410"/>' + eyes),
      // Ali: short hair and a beard
      wrap(body("#2f6fb3", "#b97a52") + head("#c4875c") + '<path d="M12.6 16.4c-.2-5.8 3.2-9 7.4-9s7.6 3.2 7.4 9c-.9-2.4-2.6-3.6-7.4-3.6s-6.5 1.2-7.4 3.6z" fill="#17110d"/><path d="M12.8 18.6c.6 5.6 3.8 8.6 7.2 8.6s6.6-3 7.2-8.6c-.8 1.8-2 2.4-3 2.4-1 1.2-2.6 1.6-4.2 1.6s-3.2-.4-4.2-1.6c-1 0-2.2-.6-3-2.4z" fill="#241a14"/>' + eyes),
      // Mariyam: hijab
      wrap('<path d="M4.5 41c1.2-8.2 6.6-12.6 15.5-12.6S34.3 32.8 35.5 41z" fill="#9c3f78"/><path d="M10 19.5C10 12 14.4 7 20 7s10 5 10 12.5v5.5c-1.8 4.6-5.6 7-10 7s-8.2-2.4-10-7z" fill="#c2569a"/>' + '<ellipse cx="20" cy="18.6" rx="6.6" ry="7.4" fill="#dca37a"/><path d="M12.8 17.2c.8-5 3.6-7.4 7.2-7.4s6.4 2.4 7.2 7.4c-1.8-2-4.2-3-7.2-3s-5.4 1-7.2 3z" fill="#a8427f"/>' + eyes.replace(/18\.2/g, "19").replace("21.6c1.4 1.2 3.4 1.2 4.8 0", "22.2c1.4 1.2 3.4 1.2 4.8 0")),
      // Ibrahim: cap
      wrap(body("#c9772a", "#a86c45") + head("#b5784e") + '<path d="M12.4 15.6c0-5.2 3.4-8.4 7.6-8.4s7.6 3.2 7.6 8.4z" fill="#2d3a4a"/><path d="M11.2 15.2h17.6c1.4 0 1.4 2.2 0 2.2H11.2c-1.4 0-1.4-2.2 0-2.2z" fill="#1f2935"/><circle cx="20" cy="7.6" r="1" fill="#f3c95c"/>' + eyes),
    ];
  })();
  const isRed = s => s === 1 || s === 2;
  const KEY = "ss-digu";
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const card = id => ({ id, s: Math.floor(id / 13), r: id % 13 + 1 });
  const name = id => { const c = card(id); return RANKS[c.r] + SUITS[c.s]; };
  const BONUS = 50;
  const team = p => p % 2; // 0: you and Mariyam (seats 0 and 2) · 1: Ali and Ibrahim (seats 1 and 3)
  const TEAMS = ["Your team", "Other team"], MATES = ["You & Mariyam", "Ali & Ibrahim"];
  const signed = n => n > 0 ? "+" + n : n < 0 ? "−" + -n : "0";
  const value = id => { const r = id % 13 + 1; return r > 10 ? 10 : r; };

  let D = null, root = null, opts = {}, sel = null, sortMode = "group", timer = null, newArm = 0, popId = null, paused = false, fresh = false, roundsPick = 5;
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
  // avoid: cards the next player (always on the other team) took from the discard pile, seen by everyone.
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
  function newGame(n = roundsPick) { D = { v: 3, teams: [0, 0], round: 0, wins: [0, 0], rounds: n }; deal(); }
  function deal() {
    const deck = Array.from({ length: 52 }, (_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    D.round++;
    D.hands = [0, 1, 2, 3].map(() => deck.splice(0, 10));
    D.disc = [deck.pop()]; D.stock = deck;
    D.turn = (D.round - 1) % 4; D.phase = "draw"; D.took = null; D.over = null; D.picked = [[], [], [], []];
    D.msg = D.turn === 0 ? "Your turn — take a card from the pack or the discard pile" : `${NAMES[D.turn]} starts this round`;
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
    // Winning team: the bonus. Losing team: minus the points left in both its players' hands.
    const delta = [0, 0];
    if (w >= 0) { const wt = team(w), lt = 1 - wt; delta[wt] = BONUS; delta[lt] = -rows.filter(r => team(r.p) === lt).reduce((a, r) => a + r.left, 0); D.wins[wt]++; }
    D.teams[0] += delta[0]; D.teams[1] += delta[1];
    D.over = { w, rows, delta, final: !!D.rounds && D.round >= D.rounds }; D.phase = "over"; save();
  }

  // ---------- Computer players ----------
  function botStep() {
    if (paused) { timer = null; return; }
    clearTimeout(timer); timer = null;
    if (!D || D.over || D.turn === 0 || !root?.isConnected) return;
    const p = D.turn, h = D.hands[p];
    if (D.phase === "draw") {
      const top = D.disc[D.disc.length - 1];
      let take = false;
      if (top != null) { const b = bestThrow([...h, top], top); take = b.digu || (b.w ?? 0) > worth(h) + 2; }
      const id = draw(p, take); if (id === null) { render(); return; }
      D.msg = take ? `${NAMES[p]} took ${name(id)} from the discard pile` : `${NAMES[p]} took a card from the pack`;
      save(); render(); timer = setTimeout(botStep, 850); return;
    }
    const b = bestThrow(h, D.took, D.picked?.[(p + 1) % 4]);
    if (b.digu) { D.msg = `${NAMES[p]} called Digu!`; endRound(p, b.id); render(); return; }
    throwCard(p, b.id); popId = b.id;
    D.msg = D.turn === 0 ? `${NAMES[p]} threw ${name(b.id)} — your turn: take a card` : `${NAMES[p]} threw ${name(b.id)}`;
    save(); render();
    if (D.turn !== 0) timer = setTimeout(botStep, 750); else yourTurn();
  }
  function kick() { if (!paused && !timer && D && !D.over && D.turn !== 0) timer = setTimeout(botStep, 700); }

  // ---------- You ----------
  function youDraw(fromDisc) {
    if (D.turn !== 0 || D.phase !== "draw" || D.over) return;
    if (fromDisc && !D.disc.length) return;
    const id = draw(0, fromDisc); if (id === null) { render(); return; }
    popId = id; sel = null;
    D.msg = diguThrow(D.hands[0], D.took) != null ? "You can call Digu! Pick the card to throw, then tap Digu" : "Now throw a card away: tap it, then tap Throw";
    save(); render();
  }
  function youThrow(id) {
    if (D.turn !== 0 || D.phase !== "throw" || D.over) return;
    if (id == null) { opts.toast?.("Tap a card in your hand first"); return; }
    if (id === D.took) { opts.toast?.("You can't throw away the card you just took"); return; }
    throwCard(0, id); popId = id; sel = null; D.msg = ""; save(); render(); kick();
  }
  function youDigu() {
    if (D.turn !== 0 || D.phase !== "throw" || D.over) return;
    let id = sel != null && sel !== D.took && isDigu(D.hands[0].filter(x => x !== sel)) ? sel : diguThrow(D.hands[0], D.took);
    if (id == null) { opts.toast?.("Not yet — your 10 cards must make groups of 3 · 3 · 4"); return; }
    D.msg = "You called Digu!"; endRound(0, id); render();
  }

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
        <div class="sol-title"><b>Digu</b><span class="sol-pills"><span class="sol-pill dg-round"></span><span class="sol-pill dg-score"></span></span></div>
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
      <div class="sol-win dg-help hidden"><div class="dg-howto">
        <small class="dg-kick">How to play</small>
        <h3>Make 3 · 3 · 4 and call Digu first</h3>
        <p class="dg-lead">Ten cards each, no jokers. Two teams of two: you and <b>Mariyam</b> (across the table) against <b>Ali</b> and <b>Ibrahim</b>. The others are computer players.</p>
        <div class="dg-ex"><figure><div class="dg-grp">${[15,16,17].map(id => face(id)).join("")}</div><figcaption>Run of 3</figcaption></figure><figure><div class="dg-grp">${[8,21,47].map(id => face(id)).join("")}</div><figcaption>Set of 3</figcaption></figure><figure><div class="dg-grp">${[10,11,12,0].map(id => face(id)).join("")}</div><figcaption>Run of 4</figcaption></figure></div>
        <ol class="dg-steps3">
          <li><b>Take &amp; throw</b><span>Take a card from the pack or the discard pile, then throw one card away.</span></li>
          <li><b>Build 3 · 3 · 4</b><span>A run is one suit in order (A-2-3 … Q-K-A). A set is the same number. Green dots show cards already in a group.</span></li>
          <li><b>Call Digu!</b><span>When all 10 cards are in groups, tap the gold button. When you or your partner calls it, your team gets +${BONUS} and the other team loses the points left in both their hands (J Q K = 10, A = 1).</span></li>
        </ol>
        <button class="btn" data-dg="helpok">Let's play</button></div></div>`;
    root.addEventListener("pointerdown", wakeSound, { passive: true });
    root.addEventListener("click", e => {
      const b = e.target.closest("[data-dg]");
      if (b?.dataset.dg === "alert") {
        alertOn = !alertOn; try { localStorage.setItem("ss-digu-alert", alertOn ? "1" : "0"); } catch {}
        opts.toast?.(alertOn ? "Turn alert on — buzz and sound when it's your turn" : "Turn alert off"); if (alertOn) { wakeSound(); buzz(); setTimeout(chime, 30); }
        render(); return;
      }
      if (b) {
        const a = b.dataset.dg;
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
          if (played() && Date.now() - newArm > 3000) { newArm = Date.now(); b.querySelector("b").textContent = "Tap again to start over"; opts.toast?.("Scores go back to 0 — tap New game again"); return; }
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
    const COLORS = ["", "#3b82c4", "#3a9a78", "#c27a2c"];
    root.querySelector(".dg-opps").innerHTML = [1, 2, 3].map(p => `<div class="dg-seat t${team(p)}${D.turn === p && !D.over ? " on" : ""}" style="--c:${COLORS[p]}">
      <span class="dg-av" style="--c:${COLORS[p]}">${FACE[p]}<span class="dg-n" title="Cards in hand">${D.hands[p].length}</span></span>
      <b>${NAMES[p]} <i class="${team(p) ? "rival" : "mate"}">${team(p) ? "RIVAL" : "PARTNER"}</i></b><small>${team(p) ? "Other team" : "Your team"}</small></div>`).join("");
    // Pack and discard pile
    const top = D.disc[D.disc.length - 1];
    root.querySelector(".dg-mid").innerHTML = `
      <div class="dg-pile"><button class="dg-slot${my && D.phase === "draw" ? " can" : ""}" data-dg="stock" aria-label="Take a card from the pack">
        ${D.stock.length ? `${D.stock.length > 2 ? '<div class="sol-card down dg-under2"></div>' : ""}${D.stock.length > 1 ? '<div class="sol-card down dg-under"></div>' : ""}<div class="sol-card down"></div>` : ""}</button><small>Pack · ${D.stock.length}</small></div>
      <div class="dg-pile"><button class="dg-slot${my ? " can" : ""}" data-dg="disc" aria-label="Discard pile">
        ${top != null ? face(top, popId === top ? " pop" : "") : ""}</button><small>Discard</small></div>`;
    root.querySelector(".dg-steps").innerHTML = `<span class="${my && D.phase === "draw" ? "on" : ""}">1 · Take</span><i>→</i><span class="${my && D.phase === "throw" ? "on" : ""}">2 · Throw</span>`;
    root.querySelector(".dg-msg").textContent = D.msg || (my ? (D.phase === "draw" ? "Your turn — take a card from the pack or the discard pile" : "Throw a card away") : `${NAMES[D.turn]} is playing…`);
    // You
    root.querySelector(".dg-me").innerHTML = `<div class="dg-seat me${my ? " on" : ""}"><span class="dg-av">${FACE[0]}<span class="dg-you">You</span></span>
      <span class="dg-who"><small class="dg-st">${my ? "Your turn" : "Waiting"}</small><b>Team ${signed(D.teams[0])}</b></span></div>`;
    // Your hand, fanned
    const inG = new Set(cover(D.hands[0]).used.flat()), ord = ordered(), mid = (ord.length - 1) / 2;
    handEl.innerHTML = ord.map((id, k) => face(id, (sel === id ? " sel" : "") + (inG.has(id) ? " in" : "") + (popId === id && D.hands[0].includes(id) ? " pop" : "") + (D.took === id ? " took" : ""))
      .replace('class="sol-card', `style="--r:${((k - mid) * 2.6).toFixed(1)}deg;--y:${(((k - mid) ** 2) * hw * 0.008).toFixed(1)}px" class="sol-card`)).join("");
    // Buttons
    root.querySelector(".dg-round").textContent = `Round ${D.round}${D.rounds ? ` of ${D.rounds}` : ""}`;
    const bell = root.querySelector("[data-dg=alert]");
    bell.innerHTML = alertOn ? I('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>') : I('<path d="M8.7 3A6 6 0 0 1 18 8c0 3.1.6 5.2 1.3 6.6M17 17H3s3-2 3-9c0-.9.2-1.8.6-2.6"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0M2 2l20 20"/>');
    bell.setAttribute("aria-label", alertOn ? "Turn alert is on. Tap to turn it off" : "Turn alert is off. Tap to turn it on");
    bell.classList.toggle("off", !alertOn);
    root.querySelector(".dg-score").innerHTML = `Us <b>${signed(D.teams[0])}</b> · Them <b>${signed(D.teams[1])}</b>`;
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
    if (D.over) {
      const o = D.over, w = o.w;
      const groups = w >= 0 ? o.rows[w].groups.map(g => `<div class="dg-grp">${g.map(id => face(id)).join("")}</div>`).join("") : "";
      const fin = o.final, lead = Math.sign(D.teams[0] - D.teams[1]);
      ov.firstElementChild.innerHTML = `<div class="sol-trophy">${fin ? (lead > 0 ? "🏆" : lead < 0 ? "🃏" : "🤝") : w === 0 ? "🏆" : w > 0 ? "🃏" : "🤝"}</div>
        ${fin ? `<small class="dg-kick">Match over · ${D.rounds} rounds</small><h3 class="sol-h dg-final">${lead > 0 ? "Your team wins the match!" : lead < 0 ? "The other team wins the match" : "The match is a draw"}</h3><p class="dg-left">Last round: ${w === 0 ? "you called Digu" : w > 0 ? `${NAMES[w]} called Digu` : "no more cards, a draw"}</p>` : `<small class="dg-kick">Round ${D.round}${D.rounds ? ` of ${D.rounds}` : ""}</small>`}
        <h3 class="sol-h${fin ? " hidden" : ""}">${w === 0 ? "Digu! Your team wins the round" : w === 2 ? "Mariyam called Digu — your team wins!" : w > 0 ? `${NAMES[w]} called Digu — the other team wins` : "No more cards — a draw"}</h3>
        ${groups ? `<div class="dg-show">${groups}</div>` : ""}
        <table class="dg-tbl"><tr><th></th><th>This round</th><th>${fin ? "Final" : "Total"}</th></tr>${[0, 1].map(t => `<tr class="${w >= 0 && team(w) === t ? "w" : ""}"><td>${TEAMS[t]}<small>${MATES[t]}</small></td><td>${signed(o.delta?.[t] ?? 0)}</td><td><b>${signed(D.teams[t])}</b></td></tr>`).join("")}</table>
        ${w >= 0 ? `<p class="dg-left">Left in hand: ${o.rows.filter(r => team(r.p) !== team(w)).map(r => `${NAMES[r.p]} ${r.left}`).join(" · ")}</p>` : ""}
        ${fin ? `<div class="dg-mrow"><button class="btn" data-dg="again">New game</button><button class="dg-btn" data-dg="leave">Leave</button></div>` : `<button class="btn" data-dg="next">${D.rounds && D.round + 1 === D.rounds ? "Last round" : "Next round"}</button>`}`;
    }
    popId = null;
  }
  function save() { store(KEY, D); }

  // A game worth carrying on: anything played beyond a fresh deal.
  function inProgress() { return !!D && !fresh; }
  function played() { return !!D && (D.round > 1 || D.teams[0] || D.teams[1] || D.hands[0].length !== 10 || D.disc.length > 1 || !!D.over); }
  function openMenu() {
    paused = true; clearTimeout(timer); timer = null; newArm = 0;
    const box = root.querySelector(".dg-menubox"), go = inProgress();
    const who = p => `<span class="dg-av" style="--c:${["#1e5e7a", "#3b82c4", "#3a9a78", "#c27a2c"][p]}">${FACE[p]}</span>`;
    box.innerHTML = `<small class="dg-kick">Digu</small>
      <h3>Teams of two</h3>
      <div class="dg-vs"><div>${who(0)}${who(2)}<small>You &amp; Mariyam</small></div><b>VS</b><div>${who(1)}${who(3)}<small>Ali &amp; Ibrahim</small></div></div>
      ${go ? `<button class="btn dg-mbtn" data-dg="resume"><b>Continue</b><small>Round ${D.round}${D.rounds ? ` of ${D.rounds}` : ""} · Us ${signed(D.teams[0])} · Them ${signed(D.teams[1])}</small></button>` : ""}
      <div class="dg-rlabel">Rounds in a new game</div>
      <div class="dg-rounds" role="radiogroup" aria-label="Rounds in a new game">${ROUND_OPTS.map(n => `<button role="radio" aria-checked="${n === roundsPick}" data-dg="rounds" data-n="${n}">${n || "∞"}</button>`).join("")}</div>
      <button class="btn dg-mbtn${go ? " alt" : ""}" data-dg="new"><b>New game</b><small>${go ? "Scores start again from 0" : "Deal ten cards each"}</small></button>
      <div class="dg-mrow"><button class="dg-btn" data-dg="help">${I('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>')}<span>How to play</span></button>
      <button class="dg-btn" data-dg="leave">${I('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>')}<span>Leave game</span></button></div>`;
    root.querySelector(".dg-menu").classList.remove("hidden");
  }
  function closeMenu(stay) { root.querySelector(".dg-menu").classList.add("hidden"); if (!stay) { paused = false; kick(); } }
  function show(el, o = {}) {
    opts = o;
    sortMode = load("ss-digu-sort", "group");
    roundsPick = +load("ss-digu-rounds", 5); if (!ROUND_OPTS.includes(roundsPick)) roundsPick = 5;
    if (root !== el) { root = el; build(); }
    if (!D) { const s = load(KEY, null); if (s && s.hands && s.teams && s.v === 3) D = s; else { newGame(); fresh = true; } } // only a v3 save (teams of two) is carried on
    render(); openMenu(); // every visit opens on the menu: carry on, or start a new game
  }
  function hide() { clearTimeout(timer); timer = null; if (D) save(); }
  // build: must match DIGU_BUILD in app.js; the app refetches a copy that doesn't.
  window.Digu = { build: 12, show, hide, render: () => { if (root && D) render(); }, _t: { melds, cover, isDigu, worth, bestThrow } };
})();

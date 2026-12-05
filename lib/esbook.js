/* Makes a story PDF on the phone from plain text (used for Esfiya.com stories, which are stored as
   compact text instead of PDFs). Needs the pdf-lib and fontkit scripts loaded first (globals PDFLib, fontkit).
   Pages are A5, Dhivehi text right to left, justified; Thaana is shaped by fontkit (fili placed with the
   font's own mark positions) and drawn glyph by glyph, the same way Chromium's PDFs do, so the reader's
   text selection and word lookup work. Latin letters, digits and quote marks come from Noto Sans,
   Arabic quotations from Noto Sans Arabic.
   story = { t: title, a: writer, y: years, src: "Esfiya.com", e: [[heading, [paragraph, …]], …] } */
(function (g) {
  const MM = 72 / 25.4, PW = 148 * MM, PH = 210 * MM, MX = 14 * MM, MT = 16 * MM, MB = 16 * MM;
  const TXT = [0.165, 0.125, 0.094], ACC = [0.478, 0.239, 0.078], MUTE = [0.478, 0.416, 0.353], BRD = [0.627, 0.322, 0.114], COV = [0.353, 0.165, 0.047];
  const isArabic = c => (c >= 0x600 && c <= 0x6FF) || c === 0xFDF2 || c === 0xFDFA || c === 0xFDFD;
  const isRTL = c => (c >= 0x780 && c <= 0x7BF) || isArabic(c);
  const isLatinLetter = c => (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || (c >= 0xC0 && c <= 0x24F);
  const isDigit = c => c >= 0x30 && c <= 0x39;
  const MIRROR = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<", "«": "»", "»": "«" };
  const hex4 = n => n.toString(16).padStart(4, "0");
  const num = n => (Math.round(n * 1000) / 1000).toString();

  async function make(story, fontBytes) {
    const { PDFDocument, PDFName } = g.PDFLib;
    const doc = await PDFDocument.create();
    doc.registerFontkit(g.fontkit);
    doc.setTitle(story.t || "Story"); if (story.a) doc.setAuthor(story.a);
    doc.setCreator("Dhivehi Vaahaka"); doc.setProducer("Dhivehi Vaahaka"); doc.setLanguage("dv");

    // Fonts: fontkit objects for shaping, pdf-lib fonts (embedded whole, glyph ids = CIDs) for drawing.
    const F = {};
    async function font(key) {
      if (F[key]) return F[key];
      const fk = g.fontkit.create(fontBytes[key]);
      F[key] = { key, fk, upm: fk.unitsPerEm, pdf: null, name: "F" + key, cache: new Map() };
      return F[key];
    }
    for (const k of Object.keys(fontBytes)) await font(k);
    const used = new Set();
    const pick = (c, bold) => {
      const T = F[bold ? "TB" : "T"], L = F[bold ? "LB" : "L"];
      if (T.fk.hasGlyphForCodePoint(c)) return T;
      if (isArabic(c) && F.A && F.A.fk.hasGlyphForCodePoint(c)) return F.A;
      if (L.fk.hasGlyphForCodePoint(c)) return L;
      return null;
    };

    // Shape one font run → glyphs in visual order with positions in font units.
    function shape(f, text, rtlCtx) {
      const k = (rtlCtx ? "r" : "l") + text;
      let s = f.cache.get(k); if (s) return s;
      const run = f.fk.layout(text);
      let gl = run.glyphs.map((gg, i) => ({ id: gg.id, w: gg.advanceWidth, xa: run.positions[i].xAdvance, xo: run.positions[i].xOffset, yo: run.positions[i].yOffset }));
      const strong = [...text].some(ch => isLatinLetter(ch.codePointAt(0)) || isDigit(ch.codePointAt(0)) || isRTL(ch.codePointAt(0)));
      if (run.direction !== "rtl" && rtlCtx && !strong) gl = gl.reverse(); // quote marks and dots inside Dhivehi text
      s = { f, gl, width: gl.reduce((a, x) => a + x.xa, 0) / f.upm };
      f.cache.set(k, s); used.add(f.key);
      return s;
    }

    // A word → runs (one per font / digit group) in visual order; width in ems.
    function word(text, bold) {
      const cps = [...text].map(ch => ch.codePointAt(0)).filter(c => !(c >= 0x200B && c <= 0x200F) && c !== 0xFEFF);
      let dir = "rtl";
      for (const c of cps) { if (isRTL(c)) { dir = "rtl"; break; } if (isLatinLetter(c)) { dir = "ltr"; break; } }
      const runs = []; let cur = null;
      for (const c of cps) {
        const f = pick(c, bold); if (!f) continue;
        const digit = isDigit(c) || isLatinLetter(c);
        let ch = String.fromCodePoint(c);
        if (dir === "rtl" && MIRROR[ch]) ch = MIRROR[ch];
        if (cur && cur.f === f && cur.digit === digit) cur.text += ch;
        else { cur = { f, digit, text: ch }; runs.push(cur); }
      }
      const shaped = runs.map(r => shape(r.f, r.text, dir === "rtl"));
      if (dir === "rtl") shaped.reverse();
      return { dir, runs: shaped, w: shaped.reduce((a, r) => a + r.width, 0) };
    }

    // Break a paragraph into lines no wider than maxW (ems), then lay each line out right to left.
    function lines(text, size, maxW, bold) {
      const spRun = shape(F[bold ? "TB" : "T"], " ", true), space = spRun.width;
      const words = text.split(/\s+/).filter(Boolean).map(w => word(w, bold)).filter(w => w.runs.length);
      const out = []; let line = [], lw = 0;
      const limit = maxW / size;
      for (const w of words) {
        const add = (line.length ? space : 0) + w.w;
        if (line.length && lw + add > limit) { out.push({ words: line, w: lw }); line = [w]; lw = w.w; }
        else { line.push(w); lw += add; }
      }
      if (line.length) out.push({ words: line, w: lw, last: true });
      return { lines: out, space, spRun };
    }

    // Visual order of a line's words: Dhivehi words go right to left; a stretch of English words reads left to right.
    function visual(words) {
      const items = [];
      for (const w of words) {
        const prev = items[items.length - 1];
        if (w.dir === "ltr" && prev && prev.ltr) prev.words.push(w); else items.push({ ltr: w.dir === "ltr", words: [w] });
      }
      return items;
    }

    // Pages and drawing.
    let page = null, ops = [], y = 0;
    const pages = [];
    function newPage() {
      flush();
      page = doc.addPage([PW, PH]); pages.push(page); ops = []; y = PH - MT;
    }
    function flush() {
      if (!page) return;
      const ref = doc.context.register(doc.context.flateStream(ops.join("\n")));
      page.node.addContentStream(ref);
    }
    function color(c) { ops.push(`${c.map(num).join(" ")} rg`); }

    // Draw one laid-out line with its right edge at xr (or centred when centre is set).
    function drawLine(L, size, xr, base, { justify = false, maxW = 0, space, spRun, centre = null } = {}) {
      const gap = space * size;
      let extra = 0;
      if (justify && L.words.length > 1) { extra = (maxW - L.w * size) / (L.words.length - 1); if (extra > gap * 2.5) extra = 0; }
      const total = L.w * size + extra * (L.words.length - 1);
      let x = centre != null ? centre + total / 2 : xr; // right edge, moving left
      // Glyphs are collected word by word from the right, then written out strictly left to right across
      // the line (as Chromium does), so PDF readers turn the line back into Dhivehi in the right order.
      const groups = []; let glyphs = [];
      const put = (r, xLeft) => {
        let pen = xLeft; const k = size / r.f.upm;
        for (const gg of r.gl) { glyphs.push([r.f, gg.id, pen + gg.xo * k, base + gg.yo * k]); pen += gg.xa * k; }
      };
      const group = () => { if (glyphs.length) groups.push(glyphs); glyphs = []; };
      const items = visual(L.words);
      items.forEach((it, i) => {
        if (it.ltr) {
          const w = it.words.reduce((a, wd) => a + wd.w * size, 0) + (gap + extra) * (it.words.length - 1);
          let xl = x - w;
          it.words.forEach((wd, j) => {
            let p = xl; for (const r of wd.runs) { put(r, p); p += r.width * size; }
            if (j < it.words.length - 1) put(spRun, p + extra / 2); // a real space, so the text reads as separate words
            xl += wd.w * size + gap + extra;
          });
          x -= w; group();
        } else {
          const wd = it.words[0]; let p = x - wd.w * size;
          for (const r of wd.runs) { put(r, p); p += r.width * size; }
          x -= wd.w * size; group();
        }
        if (i < items.length - 1) { put(spRun, x - gap - extra / 2); x -= gap + extra; group(); }
      });
      glyphs = groups.reverse().flat();
      if (!glyphs.length) return;
      ops.push("BT"); let cf = null, px = 0, py = 0;
      for (const [f, gid, gx, gy] of glyphs) {
        if (cf !== f) { ops.push(`/${f.name} ${num(size)} Tf`); cf = f; }
        ops.push(`${num(gx - px)} ${num(gy - py)} Td <${hex4(gid)}> Tj`); px = gx; py = gy;
      }
      ops.push("ET");
    }

    const W = PW - 2 * MX;
    function para(text, { size = 13.5, lh = 1.95, bold = false, c = TXT, after = 0.55, justify = true, keep = 1 } = {}) {
      const { lines: ls, space, spRun } = lines(text, size, W, bold);
      if (!ls.length) return;
      const step = size * lh;
      if (y - step * Math.min(keep, ls.length) < MB) newPage();
      color(c);
      ls.forEach((L, i) => {
        if (y - step < MB) { newPage(); color(c); }
        y -= step;
        drawLine(L, size, PW - MX, y + step * 0.32, { justify: justify && !L.last, maxW: W, space, spRun });
      });
      y -= size * after;
    }

    // Cover page.
    newPage();
    const r = 4 * MM, bx = MX, by = MT, bw = PW - 2 * MX, bh = PH - MT - MB, k = 0.5523 * r, lw = 1.2 * MM;
    ops.push(`${num(lw)} w ${BRD.map(num).join(" ")} RG`,
      `${num(bx + r)} ${num(by)} m ${num(bx + bw - r)} ${num(by)} l ${num(bx + bw - r + k)} ${num(by)} ${num(bx + bw)} ${num(by + r - k)} ${num(bx + bw)} ${num(by + r)} c`,
      `${num(bx + bw)} ${num(by + bh - r)} l ${num(bx + bw)} ${num(by + bh - r + k)} ${num(bx + bw - r + k)} ${num(by + bh)} ${num(bx + bw - r)} ${num(by + bh)} c`,
      `${num(bx + r)} ${num(by + bh)} l ${num(bx + r - k)} ${num(by + bh)} ${num(bx)} ${num(by + bh - r + k)} ${num(bx)} ${num(by + bh - r)} c`,
      `${num(bx)} ${num(by + r)} l ${num(bx)} ${num(by + r - k)} ${num(bx + r - k)} ${num(by)} ${num(bx + r)} ${num(by)} c S`);
    const cw = bw - 20 * MM, cx = PW / 2;
    const block = [];
    const addC = (text, size, bold, c, lh, gapAfter) => { if (!text) return; const { lines: ls, space, spRun } = lines(text, size, cw, bold); block.push({ ls, space, spRun, size, c, lh, gapAfter }); };
    addC(story.t || "", 28, true, COV, 1.5, 6 * MM);
    addC(story.a || "", 15, false, TXT, 1.6, 10 * MM);
    addC(story.m || "", 11, false, MUTE, 1.7, 2 * MM);
    addC(story.src || "", 10, false, MUTE, 1.6, 0);
    const bhT = block.reduce((a, b) => a + b.ls.length * b.size * b.lh + b.gapAfter, 0);
    let cy = PH / 2 + bhT / 2;
    for (const b of block) {
      color(b.c);
      for (const L of b.ls) { cy -= b.size * b.lh; drawLine(L, b.size, 0, cy + b.size * b.lh * 0.3, { space: b.space, spRun: b.spRun, centre: cx }); }
      cy -= b.gapAfter;
    }

    // Story text.
    newPage();
    const eps = story.e || [];
    eps.forEach(([h, ps], i) => {
      if (h) { if (i) y -= 14.5 * 1.0; para(h, { size: 14.5, lh: 1.7, bold: true, c: ACC, after: 0.5, justify: false, keep: 3 }); }
      for (const p of ps) para(p);
    });
    flush();

    // Embed only the fonts that were used, and point every page at them.
    for (const key of used) {
      const f = F[key];
      f.pdf = await doc.embedFont(fontBytes[key], { subset: false });
    }
    for (const p of pages) for (const key of used) p.node.setFontDictionary(PDFName.of(F[key].name), F[key].pdf.ref);
    return doc.save();
  }

  g.EsBook = { make };
})(typeof window !== "undefined" ? window : globalThis);

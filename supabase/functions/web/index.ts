// Story Shelf helper: fetches things the app can't fetch itself because other sites don't allow it.
//   GET ?news=1      → latest Dhivehi news headlines (title, link, time, source) as JSON
//   GET ?pdf=<url>   → the PDF at that web address (or the first PDF linked from that page)
//   GET ?kids=1      → free Dhivehi children's storybooks: Let's Read (The Asia Foundation, Creative Commons, downloadable)
//                      and Room to Read's Literacy Cloud (read online only: they don't allow downloads)
//   GET ?img=<url>   → a book cover picture from Let's Read or Literacy Cloud
// Nothing is stored here; each request is passed straight through.

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey, authorization, content-type" };
const UA = "Mozilla/5.0 (compatible; StoryShelf/1.0)";
const MAX_PDF = 40 * 1024 * 1024;

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", ...extra } });

const unxml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").trim();
const tag = (s: string, t: string) => { const m = s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? unxml(m[1]) : ""; };

type Item = { title: string; url: string; time: string; source: string };

async function psm(): Promise<Item[]> {
  const x = await (await fetch("https://psmnews.mv/feed", { headers: { "User-Agent": UA } })).text();
  return [...x.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => ({
    title: tag(e, "title"), url: (e.match(/<link[^>]*href="([^"]+)"/) || [])[1] || "", time: tag(e, "updated"), source: "PSM News",
  }));
}
async function mihaaru(): Promise<Item[]> {
  const x = await (await fetch("https://mihaaru.com/sitemap-news.xml", { headers: { "User-Agent": UA } })).text();
  return [...x.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, e]) => ({
    title: tag(e, "news:title"), url: tag(e, "loc"), time: tag(e, "news:publication_date"), source: "Mihaaru",
  }));
}

async function news() {
  const got = await Promise.allSettled([psm(), mihaaru()]);
  // Each source newest first (at most 20), then taken in turn so one busy site doesn't fill the list.
  const lists = got.map(g => (g.status === "fulfilled" ? g.value : [])
    .filter(i => i.title && /^https:\/\//.test(i.url))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 20));
  const items: Item[] = [];
  for (let k = 0; k < 20; k++) for (const l of lists) if (l[k]) items.push(l[k]);
  return json({ items, failed: got.filter(g => g.status === "rejected").length }, 200, { "Cache-Control": "public, max-age=600" });
}

// Let's Read (letsreadasia.org): every Dhivehi book with a Creative Commons licence and a PDF to download.
const LR_DHIVEHI = "5250369328250880";
type Book = { id: string; title: string; desc: string; level: string; pages: number; lic: string; cover: string; pdf: string; page: string; origin?: string };
async function kids() {
  const got = await Promise.allSettled([roomToRead(), letsRead()]);
  const books = got.flatMap(g => g.status === "fulfilled" ? g.value : []);
  if (!books.length) throw new Error("No storybooks right now.");
  return json({ books, failed: got.filter(g => g.status === "rejected").length }, 200, { "Cache-Control": "public, max-age=86400" });
}
// Room to Read: no PDF and no download; the app links to the book on literacycloud.org.
async function roomToRead(): Promise<Book[]> {
  const r = await fetch("https://literacycloud.org/api/v1/books-search?languages%5B%5D=Dhivehi&per_page=100", { headers: { "User-Agent": UA, "Accept": "application/json" } });
  if (!r.ok) throw new Error(`Literacy Cloud answered ${r.status}`);
  return ((await r.json()).data || []).filter((b: any) => b?.slug && b?.title).map((b: any) => ({
    id: "rtr-" + b.id, title: String(b.title).trim(), desc: String(b.description || "").replace(/\s+/g, " ").trim().slice(0, 240),
    level: String(b.level ?? ""), pages: 0, lic: "Room to Read", cover: b.coverImage?.sizes?.[2]?.url || b.coverImage?.sizes?.[0]?.url || "",
    pdf: "", page: `https://literacycloud.org/stories/${b.slug}`,
  }));
}
async function letsRead(): Promise<Book[]> {
  const all: any[] = [];
  for (let c = 0; c < 20; c++) {
    const r = await fetch(`https://letsreadasia.org/api/book/elastic/search/?lId=${LR_DHIVEHI}&limit=50&cursor=${c}`, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error(`Let's Read answered ${r.status}`);
    const got = (await r.json()).other || [];
    all.push(...got);
    if (got.length < 50) break;
  }
  const seen = new Set<string>();
  const books: Book[] = [];
  for (const b of all) {
    const pdf = b?.pdfUrl?.potraitUrl, lic = String(b?.license || "");
    if (!pdf || !/^CC-/.test(lic) || seen.has(b.id) || String(b?.language?.id) !== LR_DHIVEHI) continue;
    seen.add(b.id);
    books.push({
      id: b.id, title: String(b.name || "").trim(), desc: String(b.description || "").replace(/\s+/g, " ").trim().slice(0, 240),
      level: String(b.readingLevel ?? ""), pages: Number(b.totalPages) || 0,
      lic: lic.replace(/^CC-/, "CC ").replace(/-(\d+(?:\.\d+)?)$/, " $1"),
      cover: b.thumborCoverImageUrl || b.coverImageUrl || "", pdf,
      page: `https://reader.letsreadasia.org/book/${b.masterBookId || b.id}?bookLang=${LR_DHIVEHI}`,
      origin: String(b.countryOfOrigin || ""), // where the story was first written ("Maldives" for Dhivehi originals)
    });
  }
  return books;
}
// Cover pictures, only from Let's Read's and Literacy Cloud's own image servers.
const IMG_HOSTS = ["letsread-images.hamropatro.com", "storage.googleapis.com", "lh3.googleusercontent.com", "djuc8g2q9bu2u.cloudfront.net"];
async function img(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { return json({ error: "Bad address" }, 400); }
  if (url.protocol !== "https:" || !IMG_HOSTS.includes(url.hostname)) return json({ error: "Not allowed" }, 403);
  const r = await fetch(url, { headers: { "User-Agent": UA } });
  const type = r.headers.get("content-type") || "";
  if (!r.ok || !/^image\//.test(type)) return json({ error: "No picture" }, 502);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > 3 * 1024 * 1024) return json({ error: "Too big" }, 413);
  return new Response(buf, { headers: { ...CORS, "Content-Type": type, "Cache-Control": "public, max-age=604800" } });
}

// Only ordinary public web addresses; never this server's own network.
function safe(u: URL) {
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const [a, b] = h.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128) || a >= 224) return false;
  }
  if (h.startsWith("[")) return false;
  return true;
}

async function get(url: URL): Promise<Response> {
  for (let i = 0; i < 6; i++) {
    if (!safe(url)) throw new Error("That address can't be used.");
    const r = await fetch(url, { headers: { "User-Agent": UA }, redirect: "manual" });
    const to = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && to) { url = new URL(to, url); continue; }
    return r;
  }
  throw new Error("Too many redirects.");
}

async function pdf(raw: string) {
  let url: URL;
  try { url = new URL(raw); } catch { return json({ error: "That isn't a web address." }, 400); }
  try {
    let r = await get(url);
    if (!r.ok) return json({ error: `The site answered ${r.status}.` }, 502);
    let type = r.headers.get("content-type") || "";
    if (/html/.test(type)) {
      // A book's web page: use the first PDF it links to.
      const html = (await r.text()).slice(0, 2_000_000);
      const m = [...html.matchAll(/href="([^"]+\.pdf(?:\?[^"]*)?)"/gi)][0];
      if (!m) return json({ error: "No PDF found at that link." }, 415);
      url = new URL(unxml(m[1]), r.url || url);
      r = await get(url);
      if (!r.ok) return json({ error: `The site answered ${r.status}.` }, 502);
      type = r.headers.get("content-type") || "";
    }
    const len = Number(r.headers.get("content-length") || 0);
    if (len > MAX_PDF) return json({ error: "That PDF is too big (over 40 MB)." }, 413);
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > MAX_PDF) return json({ error: "That PDF is too big (over 40 MB)." }, 413);
    if (String.fromCharCode(...buf.slice(0, 5)) !== "%PDF-") return json({ error: "That link isn't a PDF." }, 415);
    const name = decodeURIComponent(url.pathname.split("/").pop() || "story.pdf").replace(/[^\p{L}\p{N} ._()-]/gu, "").slice(0, 120) || "story.pdf";
    return new Response(buf, { headers: { ...CORS, "Content-Type": "application/pdf", "X-File-Name": encodeURIComponent(name), "Access-Control-Expose-Headers": "X-File-Name" } });
  } catch (e) {
    return json({ error: (e as Error).message || "Couldn't get that link." }, 502);
  }
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method !== "GET") return json({ error: "GET only" }, 405);
  const q = new URL(req.url).searchParams;
  if (q.has("news")) return news();
  if (q.get("pdf")) return pdf(q.get("pdf")!);
  if (q.has("kids")) { try { return await kids(); } catch (e) { return json({ error: (e as Error).message }, 502); } }
  if (q.get("img")) { try { return await img(q.get("img")!); } catch { return json({ error: "No picture" }, 502); } }
  return json({ error: "Nothing asked for." }, 400);
});

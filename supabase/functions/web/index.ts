// Story Shelf helper: fetches things the app can't fetch itself because other sites don't allow it.
//   GET ?news=1      → latest Dhivehi news headlines (title, link, time, source) as JSON
//   GET ?pdf=<url>   → the PDF at that web address (or the first PDF linked from that page)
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
  return json({ error: "Nothing asked for." }, 400);
});

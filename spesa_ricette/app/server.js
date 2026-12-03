// Spesa Ricette — server dell'add-on Home Assistant
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { collectAll } = require("./lib/collect");
const { generate, storeCatalog, norm } = require("./lib/recipes");
const { STORES } = require("./lib/base");

const DATA = process.env.DATA_DIR || "/data";
const PORT = +process.env.PORT || 8095;
const PUB = path.join(__dirname, "public");
const VERSION = require("./package.json").version;

function options() {
  const def = { anthropic_api_key: "", model: "claude-haiku-5-5", access_code: "", update_hour: 4, migros: true, openfoodfacts: true, max_off_pages: 20 };
  try { return { ...def, ...JSON.parse(fs.readFileSync(path.join(DATA, "options.json"), "utf8")) }; } catch (e) { return def; }
}
let cfg = options();
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8")); } catch (e) { return d; } };
const writeJSON = (f, v) => { fs.writeFileSync(path.join(DATA, f + ".tmp"), JSON.stringify(v)); fs.renameSync(path.join(DATA, f + ".tmp"), path.join(DATA, f)); };
let db = readJSON("products.json", { stores: {} });

// ---------- raccolta programmata ----------
let running = false, progress = "";
async function refresh() {
  if (running) return;
  running = true; progress = "Avvio…";
  try { db = await collectAll(DATA, cfg, p => progress = p); progress = ""; }
  catch (e) { progress = "Errore: " + e.message; console.error(e); }
  finally { running = false; }
}
setInterval(() => {
  const now = new Date();
  const last = db.lastRun ? new Date(db.lastRun) : null;
  if (now.getHours() === +cfg.update_hour && (!last || now - last > 20 * 3600e3)) refresh();
}, 60e3);
if (!db.lastRun) setTimeout(refresh, 20e3);

// ---------- http ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".json": "application/json" };
const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "SAMEORIGIN" };
function send(res, code, body, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", ...SEC });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function authed(req) {
  if (!cfg.access_code) return true;
  const got = Buffer.from(String(req.headers["x-access-code"] || ""));
  const want = Buffer.from(String(cfg.access_code));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
function body(req) {
  return new Promise((ok, ko) => { let b = ""; req.on("data", c => { b += c; if (b.length > 1e5) req.destroy(); }); req.on("end", () => { try { ok(JSON.parse(b || "{}")); } catch (e) { ko(e); } }); });
}
const clamp = (v, a, b, d) => Math.min(b, Math.max(a, Number.isFinite(+v) ? +v : d));

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  try {
    if (u.pathname.startsWith("/api/")) {
      if (u.pathname === "/api/ping") return send(res, 200, { ok: true, version: VERSION, needCode: !!cfg.access_code });
      if (!authed(req)) return send(res, 401, { error: "Codice d'accesso errato" });
      if (u.pathname === "/api/status") {
        return send(res, 200, { version: VERSION, running, progress, lastRun: db.lastRun || null, claude: !!cfg.anthropic_api_key,
          stores: STORES.map(s => ({ id: s.id, name: s.name, sub: s.sub, count: db.stores?.[s.id]?.products?.length || 0, sources: db.stores?.[s.id]?.sources || {}, errors: db.stores?.[s.id]?.errors || [], updated: db.stores?.[s.id]?.updated || null })) });
      }
      if (u.pathname === "/api/catalog") { const c = storeCatalog(u.searchParams.get("store"), db); return send(res, 200, { items: c.items, liveCount: c.liveCount }); }
      if (u.pathname === "/api/search") {
        const q = norm(u.searchParams.get("q")).trim(), s = u.searchParams.get("store");
        if (q.length < 2) return send(res, 200, { items: [] });
        const items = (db.stores?.[s]?.products || []).filter(p => norm(p.name).includes(q)).slice(0, 80);
        return send(res, 200, { items });
      }
      if (u.pathname === "/api/refresh" && req.method === "POST") { refresh(); return send(res, 202, { started: true }); }
      if (u.pathname === "/api/last") return send(res, 200, readJSON("last.json", null));
      if (u.pathname === "/api/recipes" && req.method === "POST") {
        const b = await body(req);
        const o = { store: STORES.some(s => s.id === b.store) ? b.store : "migros", meals: clamp(b.meals, 1, 14, 5), ppl: clamp(b.ppl, 1, 8, 2), time: clamp(b.time, 10, 90, 45),
          budget: clamp(b.budget, 0, 2000, 0), diet: ["all", "veg", "vegan"].includes(b.diet) ? b.diet : "all", excl: String(b.excl || "").slice(0, 200), wish: String(b.wish || "").slice(0, 300) };
        const out = await generate(o, db, cfg);
        out.options = o; out.created = new Date().toISOString();
        writeJSON("last.json", out);
        return send(res, 200, out);
      }
      return send(res, 404, { error: "Non trovato" });
    }
    // file statici
    let f = path.normalize(path.join(PUB, u.pathname === "/" ? "index.html" : u.pathname));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUB, "index.html");
    res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": f.endsWith("sw.js") ? "no-cache" : "public, max-age=300", ...SEC });
    fs.createReadStream(f).pipe(res);
  } catch (e) { console.error(e); send(res, 500, { error: e.message }); }
});
server.listen(PORT, () => console.log(`Spesa Ricette ${VERSION} in ascolto sulla porta ${PORT}. Claude: ${cfg.anthropic_api_key ? "sì" : "no (ricette di riserva)"}. Codice d'accesso: ${cfg.access_code ? "sì" : "no"}`));

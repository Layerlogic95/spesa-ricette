// Raccolta prodotti: Migros (prezzi veri, API del sito usata in modo non ufficiale)
// e Open Food Facts (banca dati aperta: nomi e marche dei prodotti per catena, senza prezzi).
const fs = require("fs");
const path = require("path");
const { BASE, STORES } = require("./base");

const sleep = ms => new Promise(r => setTimeout(r, ms));
const UA = "SpesaRicette/1.0 (Home Assistant add-on; uso personale)";

function log(...a) { console.log(new Date().toISOString(), "[raccolta]", ...a); }

// ---------- utilità ----------
async function getJSON(url, opts = {}, ms = 30000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal, headers: { "User-Agent": UA, accept: "application/json", ...(opts.headers || {}) } });
    if (!r.ok) throw new Error(`HTTP ${r.status} da ${new URL(url).host}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

// Cerca in un oggetto annidato il primo numero sotto una chiave che contiene "price"
function deepPrice(o, depth = 0, inPrice = false) {
  if (!o || typeof o !== "object" || depth > 6) return null;
  for (const [k, v] of Object.entries(o)) {
    const p = inPrice || /price/i.test(k);
    if (p && typeof v === "number" && v > 0 && v < 1000 && /value|amount|price/i.test(k)) return v;
    if (p && typeof v === "string" && /^\d+(\.\d+)?$/.test(v) && /value|amount/i.test(k)) return +v;
  }
  for (const [k, v] of Object.entries(o)) {
    if (/unitPrice|perUnit|basePrice/i.test(k)) continue; // prezzo al kg: non è il prezzo della confezione
    if (v && typeof v === "object") { const x = deepPrice(v, depth + 1, inPrice || /price/i.test(k)); if (x) return x; }
  }
  return null;
}
const str = v => (typeof v === "string" ? v : v && typeof v === "object" ? (v.name || v.text || v.value || "") : "");

// ---------- Migros ----------
const MIGROS_QUERIES = [
  ...BASE.map(b => b[1]), ...BASE.map(b => b[7][0]),
  "verdura", "frutta", "insalata", "formaggio", "formaggio fresco", "carne di manzo", "carne di maiale", "pollo",
  "pesce", "salumi", "pasta", "riso", "legumi", "surgelati verdura", "sughi pronti", "spezie", "erbe aromatiche",
  "yogurt", "pane", "uova", "tofu", "piatti pronti", "farina", "olio", "aceto", "brodo", "conserve"
];

async function collectMigros(maxPerQuery = 40, queries = MIGROS_QUERIES, debug = null) {
  const { MigrosAPI } = require("migros-api-wrapper");
  const api = new MigrosAPI();
  await api.account.oauth2.loginGuestToken();
  const ids = new Set();
  for (const q of queries) {
    try {
      const r = await api.products.productSearch.searchProduct({ query: q, language: "it", regionId: "national" });
      const list = r?.productIds || r?.products?.map(p => p.id || p.uid) || [];
      list.slice(0, maxPerQuery).forEach(id => ids.add(id));
    } catch (e) { log("Migros ricerca", q, "->", e.message); }
    await sleep(700);
  }
  log("Migros: id trovati", ids.size);
  const out = [], all = [...ids];
  for (let i = 0; i < all.length; i += 30) {
    try {
      const cards = await api.products.productDisplay.getProductCards({ productFilter: { uids: all.slice(i, i + 30) } });
      const arr = Array.isArray(cards) ? cards : cards?.productCards || cards?.products || [];
      if (debug && !debug.card) debug.card = arr[0] || cards;
      for (const c of arr) {
        const name = str(c.name) || str(c.title);
        if (!name) continue;
        const op = c.offer?.price || {};
        if (c.offer?.isVariableWeight) continue; // prezzo al peso: non è il prezzo di una confezione
        const price = op.effectiveValue ?? op.advertisedValue ?? deepPrice(c.offer || c);
        out.push({
          id: "mg-" + (c.migrosId || c.uid || c.id || name),
          name: [str(c.brand) || str(c.brandLine), name].filter(Boolean).join(" ").trim(),
          pack: str(c.offer?.quantity) || str(c.versioning?.quantity) || str(c.productInformation?.mainInformation?.quantity) || "",
          price: price ? Math.round(price * 100) / 100 : null,
          src: "migros.ch"
        });
      }
    } catch (e) { log("Migros schede ->", e.message); }
    await sleep(700);
  }
  return out;
}

// ---------- Open Food Facts ----------
async function collectOFF(store, maxPages = 20) {
  const out = [], seen = new Set();
  for (const tag of store.off) {
    for (let page = 1; page <= maxPages; page++) {
      const url = `https://world.openfoodfacts.org/api/v2/search?countries_tags=en:switzerland&stores_tags=${encodeURIComponent(tag)}` +
        `&page_size=100&page=${page}&fields=code,product_name,product_name_it,product_name_de,product_name_fr,brands,quantity`;
      let r;
      try { r = await getJSON(url); } catch (e) { log("OFF", tag, page, "->", e.message); break; }
      const prods = r.products || [];
      for (const p of prods) {
        const name = p.product_name_it || p.product_name || p.product_name_de || p.product_name_fr;
        if (!name || seen.has(p.code)) continue;
        seen.add(p.code);
        const brand = (p.brands || "").split(",")[0].trim();
        out.push({ id: "off-" + p.code, name: (brand && !name.toLowerCase().includes(brand.toLowerCase()) ? brand + " " : "") + name, pack: p.quantity || "", price: null, src: "openfoodfacts.org" });
      }
      if (prods.length < 100) break;
      await sleep(6500); // Open Food Facts chiede massimo 10 ricerche al minuto
    }
  }
  return out;
}

// ---------- raccolta completa ----------
async function collectAll(dataDir, opt, onProgress = () => {}) {
  const file = path.join(dataDir, "products.json");
  let db = { stores: {} };
  try { db = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) {}
  db.stores = db.stores || {};
  for (const s of STORES) {
    const prev = db.stores[s.id] || {};
    const rec = { updated: new Date().toISOString(), products: [], sources: {}, errors: [] };
    if (s.id === "migros" && opt.migros) {
      onProgress(`Migros: prezzi da migros.ch…`);
      try { const p = await collectMigros(); rec.products.push(...p); rec.sources["migros.ch"] = p.length; }
      catch (e) { rec.errors.push("migros.ch: " + e.message); log("Migros errore", e.message); }
    }
    if (opt.openfoodfacts) {
      onProgress(`${s.name}: prodotti da Open Food Facts…`);
      try { const p = await collectOFF(s, opt.max_off_pages); rec.products.push(...p); rec.sources["openfoodfacts.org"] = p.length; }
      catch (e) { rec.errors.push("openfoodfacts.org: " + e.message); }
    }
    // Se questa volta non è arrivato niente, tengo i dati della volta prima
    if (!rec.products.length && prev.products?.length) { rec.products = prev.products; rec.sources = prev.sources; rec.updated = prev.updated; rec.errors.push("Raccolta fallita: tengo i dati precedenti"); }
    db.stores[s.id] = rec;
    fs.writeFileSync(file + ".tmp", JSON.stringify(db));
    fs.renameSync(file + ".tmp", file);
    log(s.name, "prodotti:", rec.products.length, rec.errors.join(" | "));
  }
  db.lastRun = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(db));
  return db;
}

module.exports = { collectAll, collectMigros, collectOFF, deepPrice };

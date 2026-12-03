const { BASE, NOT, STORES, TEMPLATES } = require("./base");

const norm = s => " " + String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ") + " ";
const r05 = x => Math.round(x * 20) / 20;

// Per ogni ingrediente base sceglie il prodotto reale del negozio (il più economico con prezzo),
// altrimenti usa il prodotto base con prezzo stimato.
function storeCatalog(storeId, db) {
  const s = STORES.find(x => x.id === storeId) || STORES[0];
  const live = (db?.stores?.[s.id]?.products || []).map(p => ({ ...p, n: norm(p.name) }));
  const out = [];
  for (const [id, name, cat, pack, price, bt, tag, kw] of BASE) {
    const est = r05(price * s.k);
    // parole lunghe: ovunque nel nome (composti tedeschi); parole corte: solo a inizio parola
    const keys = kw.map(k => norm(k).trim()).map(k => k.length >= 6 ? k : " " + k);
    const hits = live.filter(p => keys.some(k => p.n.includes(k)) && !NOT.some(x => p.n.includes(x) && !keys.some(k => k.includes(x.trim()))));
    const priced = hits.filter(p => p.price).sort((a, b) => a.price - b.price);
    // prezzo reale plausibile: tra un terzo e 3 volte la stima
    const good = priced.find(p => p.price > est / 3 && p.price < est * 3);
    const pick = good || hits[0];
    if (!pick && s.miss.includes(id)) continue;
    out.push(pick
      ? { id, name: pick.name, cat, pack: pick.pack || pack, price: good ? good.price : est, real: !!good, src: pick.src, tag }
      : { id, name: (s.b[bt] ? s.b[bt] + " " : "") + name, cat, pack, price: est, real: false, src: "stima", tag });
  }
  return { store: s, items: out, liveCount: live.length };
}

function buildPrompt(s, items, o) {
  return `Sei un cuoco svizzero pratico. Crea esattamente ${o.meals} ricette diverse (pasti principali) per ${o.ppl} persone, usando SOLO prodotti del supermercato ${s.name} elencati qui sotto, più acqua, sale e pepe (già in casa).
Vincoli: alimentazione = ${o.diet === "all" ? "nessun vincolo" : o.diet === "veg" ? "vegetariana" : "vegana"}; tempo massimo per ricetta ${o.time >= 90 ? "libero" : o.time + " minuti"}; ${o.budget ? "spesa totale entro circa CHF " + o.budget + ";" : ""} ${o.excl ? "evita: " + o.excl + ";" : ""} ${o.wish ? "desideri: " + o.wish + ";" : ""}
Riutilizza gli stessi prodotti in più ricette per ridurre sprechi e costi. Varia le cucine. Scrivi in italiano.
Prodotti (id | nome | confezione | CHF):
${items.map(p => `${p.id} | ${p.name} | ${p.pack} | ${p.price.toFixed(2)}`).join("\n")}
Rispondi SOLO con JSON valido, senza testo attorno:
{"recipes":[{"title":"...","minutes":30,"diet":"vegan|veg|all","ingredients":[{"id":"id dalla lista","amount":"quantità per ${o.ppl} persone, es. 300 g","packs":0.6}],"steps":["...","..."]}]}
"packs" = frazione della confezione usata da questa ricetta. Usa solo id presenti nella lista. 3-6 passaggi brevi per ricetta.`;
}

async function askClaude(prompt, key, model) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model, max_tokens: 8000, messages: [{ role: "user", content: prompt }] })
  });
  const j = await r.json();
  if (!r.ok) throw new Error(j?.error?.message || "Errore Claude " + r.status);
  const t = (j.content || []).map(c => c.text || "").join("");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0) throw new Error("Risposta di Claude non leggibile");
  return JSON.parse(t.slice(a, b + 1));
}

const okDiet = (d, t) => d === "all" || (d === "veg" ? t !== "all" : t === "vegan");

function localRecipes(items, o) {
  const have = new Set(items.map(p => p.id));
  const ex = (o.excl || "").toLowerCase().split(/[,;]+/).map(x => x.trim()).filter(Boolean);
  const byId = Object.fromEntries(items.map(p => [p.id, p]));
  let pool = TEMPLATES.filter(t => okDiet(o.diet, t[2]) && t[1] <= o.time && t[3].every(u => have.has(u[0])) &&
    !ex.some(x => t[0].toLowerCase().includes(x) || t[3].some(u => byId[u[0]].name.toLowerCase().includes(x))));
  pool = pool.sort(() => Math.random() - 0.5);
  const recipes = [];
  for (let i = 0; i < o.meals && pool.length; i++) {
    const t = pool[i % pool.length];
    recipes.push({ title: t[0], minutes: t[1], diet: t[2], steps: t[4],
      ingredients: t[3].map(([id, f]) => ({ id, amount: Math.round(f * o.ppl * 100) + "% della confezione (" + byId[id].pack + ")", packs: f * o.ppl })) });
  }
  return { recipes, short: pool.length < o.meals };
}

async function generate(o, db, cfg) {
  const { store, items, liveCount } = storeCatalog(o.store, db);
  let res, mode = "local", warning = "";
  if (cfg.anthropic_api_key) {
    try { res = await askClaude(buildPrompt(store, items, o), cfg.anthropic_api_key, cfg.model || "claude-haiku-5-5"); mode = "claude"; }
    catch (e) { warning = "Claude non ha risposto (" + e.message + "): uso le ricette di riserva."; }
  }
  if (!res || !Array.isArray(res.recipes)) res = localRecipes(items, o);
  const byId = Object.fromEntries(items.map(p => [p.id, p]));
  const recipes = res.recipes.map(r => ({ ...r, ingredients: (r.ingredients || []).filter(i => byId[i.id]) })).filter(r => r.ingredients.length);
  const need = {};
  recipes.forEach(r => r.ingredients.forEach(x => need[x.id] = (need[x.id] || 0) + (+x.packs || 0.5)));
  const list = Object.entries(need).map(([id, f]) => ({ ...byId[id], qty: Math.max(1, Math.ceil(f - 0.05)) }));
  const total = Math.round(list.reduce((a, l) => a + l.qty * l.price, 0) * 100) / 100;
  if (res.short) warning += " Con questi filtri ho trovato meno ricette di quelle richieste.";
  return { store: { id: store.id, name: store.name }, mode, warning: warning.trim(), recipes, list, total, liveCount, catalog: items };
}

module.exports = { generate, storeCatalog, norm };

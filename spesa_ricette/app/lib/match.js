// Abbina un ingrediente base al prodotto vero più adatto di un negozio.
const norm = s => " " + String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ") + " ";
const toks = s => norm(s).trim().split(" ").filter(Boolean);

// "teste" di parole composte che cambiano il prodotto (Zitronen-SAFT non sono limoni)
const BAD = ["suppe", "sauce", "salsa", "saft", "succo", "jus", "brei", "mark", "waffeln", "waffel", "chips", "salat", "kerne", "kern", "quadrati",
  "tortelloni", "ravioli", "snack", "riegel", "drink", "getrank", "glace", "gelato", "kuchen", "torte", "quetschbeutel", "cracker", "crackers",
  "sirup", "dressing", "aufstrich", "streich", "chip", "biscotti", "kekse", "gummi", "bonbon", "schokolade", "dessert", "pudding", "konfitüre", "konfiture",
  "smoothie", "shake", "katzen", "hunde", "duschgel", "shampoo", "creme", "suppen", "auflauf", "lasagne", "pizza", "burger", "nuggets", "wrap", "sandwich",
  "fond", "paste", "mask", "maske", "sheet", "cake", "baguette", "borek", "stengeli", "blevita", "gebak", "geback", "cookie", "muffin", "lotion", "seife", "spray", "tee", "kapseln", "duft", "kerze"];

function qty(s) {
  const t = String(s || "").toLowerCase().replace(",", ".");
  let m = t.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|dl|l)\b/);
  let mult = 1, v, u;
  if (m) { mult = +m[1]; v = +m[2]; u = m[3]; }
  else if ((m = t.match(/(\d+(?:\.\d+)?)\s*(kg|g|ml|cl|dl|l)\b/))) { v = +m[1]; u = m[2]; }
  else if ((m = t.match(/(\d+)\s*(stuck|stück|pz|pezzi|pce|pcs|st|vaso|rotolo|dadi|wurfel)/))) return { v: +m[1], u: "pc" };
  else return null;
  const f = { kg: [1000, "g"], g: [1, "g"], l: [1000, "ml"], dl: [100, "ml"], cl: [10, "ml"], ml: [1, "ml"] }[u];
  return { v: v * mult * f[0], u: f[1] };
}

// ritorna il miglior prodotto e il suo punteggio (più basso = meglio), o null
function bestMatch(base, products, allKeys, est) {
  const [id, , , pack, , , , kw] = base;
  const keys = kw.map(k => norm(k).trim());
  const own = new Set(keys);
  const bq = qty(pack);
  let best = null;
  for (const p of products) {
    const tk = p.tk || (p.tk = toks(p.name));
    const n = p.n || (p.n = norm(p.name));
    let hit = null, at = -1;
    for (const k of keys) {
      if (k.includes(" ")) { if (n.includes(" " + k)) { hit = 0; at = -2; break; } continue; }
      tk.forEach((t, i) => {
        let sc = null;
        if (t === k) sc = 0;
        else if (t.startsWith(k) && t.length - k.length <= 2) sc = 0.3;          // plurale: tomate/tomaten
        else if (k.length >= 5 && t.endsWith(k)) sc = 0.8;                       // composto: rinds-hackfleisch
        if (sc !== null && (hit === null || sc < hit)) { hit = sc; at = i; }
      });
    }
    if (hit === null) continue;
    let score = hit, bad = false;
    tk.forEach((t, i) => {
      if (i === at) return;
      if (BAD.some(b => t === b || (b.length >= 4 && t.endsWith(b))) && !own.has(t)) bad = true;
      if (allKeys.has(t) && !own.has(t)) score += 1.5;                           // contiene un altro ingrediente: piatto pronto
    });
    if (at >= 0 && BAD.some(b => b.length >= 4 && tk[at].endsWith(b) && !keys.some(k => k.endsWith(b)))) bad = true;
    if (bad) continue;
    const q = qty(p.pack || p.name);
    score += q && bq && q.u === bq.u ? Math.min(3, Math.abs(Math.log(q.v / bq.v))) : 0.7;
    score += p.price ? 0.5 * Math.min(3, Math.abs(Math.log(p.price / est))) : 2;
    score += Math.max(0, tk.length - 5) * 0.15;
    if (!best || score < best.score) best = { p, score };
  }
  return best && best.score < 3.5 ? best : null;
}

module.exports = { norm, qty, bestMatch, toks };

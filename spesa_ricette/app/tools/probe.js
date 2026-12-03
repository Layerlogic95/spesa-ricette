// Prova veloce delle fonti dati (usata dai test automatici su GitHub).
// Scrive i risultati come annotazioni "::notice::" di GitHub Actions.
const { collectMigros, collectOFF } = require("../lib/collect");
const { STORES } = require("../lib/base");
const note = (t, m) => console.log(`::notice title=${t}::${String(m).replace(/\r?\n/g, " ").slice(0, 900)}`);

(async () => {
  let fail = 0;
  try {
    const dbg = {};
    const p = await collectMigros(10, ["spaghetti", "mozzarella", "pomodori"], dbg);
    const priced = p.filter(x => x.price);
    note("Migros", `${p.length} prodotti, ${priced.length} con prezzo. Esempi: ` + p.slice(0, 6).map(x => `${x.name} ${x.pack} ${x.price ?? "?"}`).join(" | "));
    const c = dbg.card || {};
    note("Migros chiavi", Object.keys(c).join(", "));
    const off = JSON.stringify(c.offer || null);
    for (let i = 0; i < Math.min(off.length, 3600); i += 850) note("Migros offer " + i, off.slice(i, i + 850));
    for (const k of Object.keys(c)) if (/price|quant|size|unit/i.test(k)) note("Migros campo " + k, JSON.stringify(c[k]).slice(0, 850));
    if (!priced.length) fail++;
  } catch (e) { note("Migros ERRORE", e.stack || e.message); fail++; }
  if (process.argv[2] === "full") {
    const { storeCatalog } = require("../lib/recipes");
    const t = Date.now();
    const p = await collectMigros();
    note("Migros completo", `${p.length} prodotti, ${p.filter(x => x.price).length} con prezzo, in ${Math.round((Date.now() - t) / 1000)} s`);
    try { require("fs").writeFileSync("/out/migros.json", JSON.stringify(p)); } catch (e) {}
    const c = storeCatalog("migros", { stores: { migros: { products: p } } });
    const real = c.items.filter(i => i.real), miss = c.items.filter(i => !i.real);
    const lines = real.map(i => `${i.id}=${i.name} ${i.pack} ${i.price}`);
    for (let i = 0; i < lines.length; i += 12) note("Abbinati " + i, lines.slice(i, i + 12).join(" | "));
    note("Senza prezzo vero", miss.map(i => i.id).join(", "));
    return;
  }
  for (const id of ["coop", "lidl"]) {
    try {
      const p = await collectOFF(STORES.find(s => s.id === id), 1);
      note("OpenFoodFacts " + id, `${p.length} prodotti. Esempi: ` + p.slice(0, 6).map(x => `${x.name} ${x.pack}`).join(" | "));
      if (!p.length) fail++;
    } catch (e) { note("OpenFoodFacts ERRORE " + id, e.message); fail++; }
  }
  console.log("fonti con problemi:", fail);
})();

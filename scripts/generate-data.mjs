// Generates public/ref/<surah>.json (words per ayah) from @tilawa/core's
// ref-v3.json asset, and src/surahs.ts metadata cross-checked against it.
// Run once when upgrading @tilawa/core: node scripts/generate-data.mjs
import { readFileSync, writeFileSync } from "node:fs";
const ref = JSON.parse(readFileSync(new URL("../node_modules/@tilawa/core/assets/ref-v3.json", import.meta.url), "utf8"));
const chapters = JSON.parse(readFileSync(new URL("./chapters.json", import.meta.url), "utf8")).chapters;
const bySurah = new Map();
for (const a of ref.ayahs) {
  if (!bySurah.has(a.s)) bySurah.set(a.s, []);
  bySurah.get(a.s)[a.a - 1] = a.w;
}
let meta = [];
for (const c of chapters) {
  const ayahs = bySurah.get(c.id);
  if (!ayahs || ayahs.length !== c.verses_count || ayahs.some((w) => !w?.length))
    throw new Error(`mismatch surah ${c.id}: ref=${ayahs?.length} meta=${c.verses_count}`);
  writeFileSync(new URL(`../public/ref/${c.id}.json`, import.meta.url),
    JSON.stringify({ surah: c.id, ayahs }));
  meta.push({ n: c.id, name: c.name_simple, arabic: c.name_arabic, meaning: c.translated_name.name, ayahs: c.verses_count });
}
writeFileSync(new URL("../src/surahs.ts", import.meta.url),
  `// Surah metadata (names: quran.com API, Indonesian; ayah counts cross-checked\n// against @tilawa/core ref-v3 by scripts/generate-data.mjs).\nexport interface SurahMeta { n: number; name: string; arabic: string; meaning: string; ayahs: number }\nexport const SURAHS: SurahMeta[] = ${JSON.stringify(meta, null, 1)};\n`);
console.log("ok", meta.length, "surahs");

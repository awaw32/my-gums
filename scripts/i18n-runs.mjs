// يستخرج مقاطع النص العربي من الواجهة ويطبع ما ليس في القاموس الإنجليزي بعد.
// الاستعمال: node scripts/i18n-runs.mjs [--all]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import EN from "../js/i18n-en.js";
import { RUN_RE } from "../js/i18n.js";

const files = ["index.html"];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".js") && !p.endsWith("i18n-en.js")) files.push(p);
  }
};
walk("js");
walk("server");

const strip = (s, p) => p.endsWith(".js")
  ? s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/[^\n]*$/gm, "")
  : s.replace(/<!--[\s\S]*?-->/g, "");

const seen = new Map();
for (const f of files) {
  for (const m of strip(readFileSync(f, "utf8"), f).matchAll(RUN_RE)) if (!seen.has(m[0])) seen.set(m[0], f);
}
const all = process.argv.includes("--all");
const missing = [...seen].filter(([r]) => all || !(r in EN));
console.log(JSON.stringify(Object.fromEntries(missing), null, 0));
console.error(`${seen.size} مقطعًا، ينقص القاموس ${[...seen].filter(([r]) => !(r in EN)).length}`);

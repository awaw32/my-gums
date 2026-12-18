#!/usr/bin/env node
// ═══════════════════════════════════════════════════════════════════
//  🗺️ خريطة رسائل WebSocket الحيّة: أين تُرسل كل رسالة وأين تُعالج، بأرقام الأسطر الحالية.
//  تُقرأ من الكود نفسه في كل تشغيل، فلا تقدم أبدًا (بعكس أرقام أسطر مكتوبة في مستند).
//
//  node scripts/codemap.mjs                 كل الأنواع (ملخص)
//  node scripts/codemap.mjs party           الأنواع التي فيها «party» بالتفصيل
//  node scripts/codemap.mjs --files دعوة    ملفات يذكر رأسها الكلمة (عربي أو إنجليزي)
//
//  الأعمدة:  C→S أرسلها العميل · S أين يعالجها الخادم · S→C ردّ الخادم · C أين يعالجها العميل
//  الخريطة الوصفية للميزات: docs/CODEMAP.md
// ═══════════════════════════════════════════════════════════════════
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const DIRS = ["js", "server"];
const SKIP = /node_modules|i18n-en\.js$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (SKIP.test(p)) continue;
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(m?js)$/.test(name)) out.push(p);
  }
  return out;
}

const files = DIRS.flatMap((d) => walk(join(ROOT, d))).concat([join(ROOT, "server.js")]);
/** type -> { send: [], handle: [], reply: [], recv: [] } */
const map = new Map();
const add = (type, kind, where) => {
  if (!/^[a-z][a-z0-9_]{2,40}$/.test(type)) return;
  if (!map.has(type)) map.set(type, { send: [], handle: [], reply: [], recv: [] });
  const list = map.get(type)[kind];
  if (!list.includes(where)) list.push(where);
};

for (const f of files) {
  const rel = relative(ROOT, f).replace(/\\/g, "/");
  const server = rel.startsWith("server");
  const lines = readFileSync(f, "utf8").split("\n");
  lines.forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    for (const m of line.matchAll(/msg\.type === ["']([a-z0-9_]+)["']/g)) add(m[1], server ? "handle" : "recv", at);
    for (const m of line.matchAll(/type:\s*["']([a-z0-9_]+)["']/g)) add(m[1], server ? "reply" : "send", at);
    if (!server) for (const m of line.matchAll(/case\s+["']([a-z0-9_]+)["']\s*:/g)) {
      if (/network-sync|world-social|world-party|voice-chat|monster-sync|map-events|horde-coop|raid-client/.test(rel)) add(m[1], "recv", at);
    }
    // مجموعات الأنواع على الخادم: new Set(["a", "b"]) في سطر يذكر MSG_TYPES
    if (server && /MSG_TYPES|_TYPES\s*=/.test(line)) for (const m of line.matchAll(/["']([a-z0-9_]+)["']/g)) add(m[1], "handle", at);
  });
}

const args = process.argv.slice(2);
if (args[0] === "--files") {
  const q = (args[1] || "").toLowerCase();
  for (const f of files) {
    const head = readFileSync(f, "utf8").split("\n").slice(0, 25).join("\n");
    if (!q || head.toLowerCase().includes(q) || f.toLowerCase().includes(q)) {
      const first = head.split("\n").map((l) => l.replace(/^\s*(\/\/|\*|\/\*\*)\s*/, "").trim()).find((l) => l && !/^[═─=*/]+$/.test(l) && !/^(@|"use strict"|import |export |const |require\(|server\/|js\/)/.test(l)) || "";
      console.log(`${relative(ROOT, f)}  —  ${first.slice(0, 110)}`);
    }
  }
  process.exit(0);
}

const q = (args[0] || "").toLowerCase();
const types = [...map.keys()].filter((t) => !q || t.includes(q)).sort();
const real = types.filter((t) => { const v = map.get(t); return v.handle.length || v.recv.length; });
for (const t of real) {
  const v = map.get(t);
  if (!q) {
    const s = v.handle[0] || v.recv[0];
    console.log(`${t.padEnd(30)} ${s}`);
    continue;
  }
  console.log(`\n■ ${t}`);
  if (v.send.length) console.log(`  C→S  ${v.send.join("  ")}`);
  if (v.handle.length) console.log(`  S    ${v.handle.join("  ")}`);
  if (v.reply.length) console.log(`  S→C  ${v.reply.join("  ")}`);
  if (v.recv.length) console.log(`  C    ${v.recv.join("  ")}`);
}
if (!real.length) console.log(q ? `لا رسالة فيها «${q}». جرّب: node scripts/codemap.mjs --files ${q}` : "لا شيء");

/**
 * 🛡️ اختبار توازن: كل دالة يستدعيها main.js على مدير يجب أن تكون موجودة فعلاً.
 *
 * السبب: كوميت e83f7d5 استدعى `village.getLandsState()` وهي دالة لا وجود لها في
 * js/village.js — لم يفشل أي اختبار، لكن كل عملية حفظ كانت تُرمي
 * `TypeError: r.getLandsState is not a function` ويضيع تقدم اللاعب بصمت.
 * الفحص هنا ثابت (نصّي) وسريع، ويغطي المديرين الأساسيين.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8");

/** أسماء الدوال المعرَّفة داخل ملف (class methods · prototype · Object literal · تعيين) */
function definedMethods(src) {
  const names = new Set();
  const re = /(?:^|\n)\s*(?:async\s+)?(?:static\s+)?(?:get\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{/g;
  let m;
  while ((m = re.exec(src))) names.add(m[1]);
  const re2 = /(?:prototype|this)\.([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>)/g;
  while ((m = re2.exec(src))) names.add(m[1]);
  const re3 = /^\s*([A-Za-z_$][\w$]*)\s*:\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>)/gm;
  while ((m = re3.exec(src))) names.add(m[1]);
  return names;
}

const MANAGERS = {
  village: "js/village.js",
  economy: "js/economy.js",
  army: "js/army.js",
  upgradeTree: "js/upgrade-tree.js",
  oasisManager: "js/oasis-manager.js",
  prestige: "js/prestige.js",
  achievements: "js/achievements.js",
  dailyLogin: "js/daily-login.js",
  inventory: "js/inventory.js",
  events: "js/events.js",
  tutorial: "js/tutorial.js",
  hero: "js/hero.js",
  loadoutManager: "js/loadout-manager.js",
  tradeMarket: "js/trade-market.js",
  reputation: "js/reputation-manager.js",
};

describe("🛡️ main.js لا يستدعي دوال غير موجودة على المديرين", () => {
  // نتجاهل التعليقات حتى لا تُحسب أسماء مذكورة شرحاً كاستدعاءات
  const main = read("js/main.js")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\n)\s*\/\/.*$/gm, "$1");

  for (const [obj, file] of Object.entries(MANAGERS)) {
    it(`${obj}: كل ${obj}.xxx( ) موجودة في ${file}`, () => {
      const defined = definedMethods(read(file));
      const called = new Set();
      const re = new RegExp(`(?<![\\w$.])${obj}\\.(\\w+)\\s*\\(`, "g");
      let m;
      while ((m = re.exec(main))) called.add(m[1]);
      const missing = [...called].filter((fn) => !defined.has(fn));
      expect(missing, `main.js يستدعي دوال غير معرَّفة على ${obj}: ${missing.join(", ")}`)
        .toEqual([]);
    });
  }
});

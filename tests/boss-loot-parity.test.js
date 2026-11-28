import { describe, it, expect } from "vitest";
import { getEpicBossLootTable, rollEpicBossLoot } from "../js/combat/epic-bosses.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 🏺 تطابق جداول الغنائم بين العميل والخادم.
 * الخادم هو الحاكم على غنائم مشاهد الشبكة، والعميل يحسم غنائم الحملة المحلية؛
 * أي انحراف بين الجدولين يعني مكافأة مختلفة لنفس الزعيم.
 */
const BOSS_IDS = ["wadi_boss", "palace_boss", "mountain_boss", "plains_boss", "final_boss"];

function parseServerTable() {
  const src = readFileSync(join(process.cwd(), "server", "logic", "combatResolver.js"), "utf8");
  const start = src.indexOf("const BOSS_LOOT_TABLE = {");
  const end = src.indexOf("};", start);
  const body = src.slice(start, end);
  const table = {};
  const lineRe = /^\s*(\w+):\s*\{(.*)\},\s*$/gm;
  let m;
  while ((m = lineRe.exec(body)) !== null) {
    const [, id, fields] = m;
    const entry = {};
    // القيم قد تكون نطاقًا [min, max] يحوي فاصلة — لذا تُطابَق أنماط كاملة
    const pairRe = /(\w+):\s*(\[[^\]]*\]|-?\d+)/g;
    let pair;
    while ((pair = pairRe.exec(fields)) !== null) {
      const [, k, v] = pair;
      entry[k] = v.startsWith("[")
        ? v.slice(1, -1).split(",").map(n => parseInt(n.trim(), 10))
        : parseInt(v, 10);
    }
    table[id] = entry;
  }
  return table;
}

describe("🏺 غنائم الزعماء", () => {
  it("كل زعيم موجود في الطرفين", () => {
    const server = parseServerTable();
    for (const id of BOSS_IDS) {
      expect(server[id], `الخادم ينقصه ${id}`).toBeTruthy();
      expect(getEpicBossLootTable(id), `العميل ينقصه ${id}`).toBeTruthy();
    }
  });

  it("النطاقات والقيم الثابتة متطابقة بين العميل والخادم", () => {
    const server = parseServerTable();
    for (const id of BOSS_IDS) {
      const client = getEpicBossLootTable(id);
      for (const [k, v] of Object.entries(server[id])) {
        expect(client[k], `${id}.${k} غير موجود على العميل`).toBeDefined();
        expect(client[k], `${id}.${k} مختلف`).toEqual(v);
      }
    }
  });

  it("كل زعيم يُسقط جوهرة صحراوية (اقتصاد الجواهر النادرة)", () => {
    for (const id of BOSS_IDS) {
      const loot = rollEpicBossLoot(id);
      expect(loot.desertGem).toBeGreaterThanOrEqual(1);
    }
  });

  it("الغنائم الموزّعة داخل النطاق المعلن", () => {
    for (const id of BOSS_IDS) {
      const table = getEpicBossLootTable(id);
      for (let i = 0; i < 40; i++) {
        const loot = rollEpicBossLoot(id);
        for (const [k, range] of Object.entries(table)) {
          if (k === "guaranteed") continue;
          if (Array.isArray(range)) {
            expect(loot[k]).toBeGreaterThanOrEqual(range[0]);
            expect(loot[k]).toBeLessThanOrEqual(range[1]);
          } else {
            expect(loot[k]).toBe(range);
          }
        }
      }
    }
  });

  it("zعيم غير معروف لا يمنح غنائم", () => {
    const loot = rollEpicBossLoot("nope_boss");
    expect(loot.cash + loot.gold + loot.artifacts + loot.desertGem).toBe(0);
  });
});

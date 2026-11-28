import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { rollHuntLoot } from "../js/loot.js";

/**
 * 🐺 حراسة جدول غنائم الصيد: كل مفتاح في HUNT_LOOT يجب أن يكون معرّف وحش
 * حقيقيًا في js/enemies.js — وإلا لن تُسقط الجلود/النحاس/الأعشاب أبدًا.
 */
const src = readFileSync(join(process.cwd(), "js", "enemies.js"), "utf8");
const realIds = new Set([...src.matchAll(/id:\s*"([a-z_]+)"/g)].map(m => m[1]));

const lootSrc = readFileSync(join(process.cwd(), "js", "loot.js"), "utf8");
const block = lootSrc.slice(lootSrc.indexOf("const HUNT_LOOT = {"), lootSrc.indexOf("};", lootSrc.indexOf("const HUNT_LOOT = {")));
const keys = [...block.matchAll(/^\s+([a-z_]+):\s*\{/gm)].map(m => m[1]);

describe("🐺 معرّفات غنائم الصيد", () => {
  it("كل الوحوش المعلنة موجودة فعليًا في js/enemies.js", () => {
    const unknown = keys.filter(k => !realIds.has(k));
    expect(unknown).toEqual([]);
  });

  it("الجدول غير فارغ ويغطي زعماء الفصول الخمسة", () => {
    expect(keys.length).toBeGreaterThan(10);
    for (const boss of ["wadi_boss", "palace_boss", "mountain_boss", "plains_boss", "final_boss"]) {
      expect(keys).toContain(boss);
    }
  });

  it("وحش معروف يُسقط مادة، ووحش غير معروف لا يُسقط شيئًا", () => {
    expect(rollHuntLoot("desert_wolf").leather).toBe(1);
    expect(rollHuntLoot("iron_knight").copper).toBe(2);
    expect(rollHuntLoot("total_nonsense")).toEqual({ leather: 0, copper: 0, herbs: 0 });
  });
});

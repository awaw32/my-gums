import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { KINGDOM_BUILDING_DEFS, computeKingdomBuildingCost, canUpgradeKingdomBuilding, kingdomBuildingsPower } from "../js/kingdom-buildings.js";

/**
 * 🏛️ تطابق جدول مباني المملكة بين العميل والخادم.
 * العميل يخصم التكلفة محليًا ويحسب القوة، والخادم يخصم فعلًا — أي انحراف
 * في costScale أو baseCost يعني خصمًا مزدوجًا أو مجانًا.
 */
function parseServerDefs() {
  const src = readFileSync(join(process.cwd(), "server", "db", "buildings.js"), "utf8");
  const start = src.indexOf("const BUILDING_DEFS = {");
  const end = src.indexOf("\n};", start);
  const body = src.slice(start, end);
  const defs = {};
  const blockRe = /^\s{2}(\w+):\s*\{([\s\S]*?)^\s{2}\},?$/gm;
  let m;
  while ((m = blockRe.exec(body)) !== null) {
    const [, id, inner] = m;
    const def = { id };
    const name = inner.match(/name:\s*"([^"]+)"/);
    if (name) def.name = name[1];
    const maxLevel = inner.match(/maxLevel:\s*(\d+)/);
    if (maxLevel) def.maxLevel = parseInt(maxLevel[1], 10);
    const costScale = inner.match(/costScale:\s*([\d.]+)/);
    if (costScale) def.costScale = parseFloat(costScale[1]);
    const base = inner.match(/baseCost:\s*\{([^}]*)\}/);
    if (base) {
      def.baseCost = {};
      for (const part of base[1].split(",")) {
        const [k, v] = part.split(":").map(s => s && s.trim());
        if (k && v) def.baseCost[k] = parseInt(v, 10);
      }
    }
    defs[id] = def;
  }
  return defs;
}

describe("🏛️ مباني المملكة", () => {
  it("نفس المباني الخمسة في الطرفين", () => {
    const server = parseServerDefs();
    expect(Object.keys(server).sort()).toEqual(Object.keys(KINGDOM_BUILDING_DEFS).sort());
  });

  it("الاسم والأقصى ومعامل التكلفة والتكلفة الأساسية متطابقة", () => {
    const server = parseServerDefs();
    for (const [id, def] of Object.entries(server)) {
      const client = KINGDOM_BUILDING_DEFS[id];
      expect(client.name).toBe(def.name);
      expect(client.maxLevel).toBe(def.maxLevel);
      expect(client.costScale).toBe(def.costScale);
      expect(client.baseCost).toEqual(def.baseCost);
    }
  });

  it("التكلفة تتضاعف تصاعديًا مع المستوى", () => {
    const c0 = computeKingdomBuildingCost("chiefPalace", 0);
    const c3 = computeKingdomBuildingCost("chiefPalace", 3);
    expect(c3.cash).toBeGreaterThan(c0.cash);
    expect(c3.gold).toBeGreaterThan(c0.gold);
  });

  it("لا تُرقّى مباني غير بيت الزعيم فوق مستواه", () => {
    const economy = { canAfford: () => true };
    const res = canUpgradeKingdomBuilding({ chiefPalace: 0 }, economy, "troopBarracks");
    expect(res.allowed).toBe(false);
    expect(res.reason).toContain("بيت الزعيم");
  });

  it("بيت الزعيم نفسه يُرقّى بلا شرط المستوى", () => {
    const economy = { canAfford: () => true };
    expect(canUpgradeKingdomBuilding({}, economy, "chiefPalace").allowed).toBe(true);
  });

  it("القوة تنمو مع مجموع المستويات", () => {
    expect(kingdomBuildingsPower({})).toBe(0);
    expect(kingdomBuildingsPower({ chiefPalace: 2, resourceDepot: 1 })).toBeGreaterThan(0);
  });
});

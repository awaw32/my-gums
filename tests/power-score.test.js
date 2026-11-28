import { describe, it, expect } from "vitest";
import { computePowerBreakdown, computePowerRaw, computePowerScore, POWER_SCALE_K, CHAPTER_POWER_TARGETS } from "../js/power-score.js";

function makeCtx(over = {}) {
  return {
    economy: { level: 1, knowledgeLevel: 1, buildings: {}, ...(over.economy || {}) },
    village: { getPower: () => 25 },
    army: { unitPower: 10, trainingLevel: 1, weapons: [], getEquippedWeaponPower: () => 0 },
    hero: { powerContribution: 2 },
    allianceManager: { level: 1 },
    upgradeTree: { levels: {} },
    researchTree: { research: {} },
    prestige: { level: 0 },
    equippedWeapon: null,
    ...over,
  };
}

describe("💪 القوة الموحّدة (UPS)", () => {
  it("تُرجع مكوّنات مفصّلة مع مجموع يساوي مجموع القيم", () => {
    const bd = computePowerBreakdown(makeCtx());
    expect(bd.components.length).toBeGreaterThanOrEqual(8);
    const sum = bd.components.reduce((s, c) => s + c.value, 0);
    expect(bd.raw).toBeCloseTo(sum, 6);
  });

  it("اللاعب الجديد يقارب أرضية الخادم (≈5,700 وليس 23)", () => {
    const score = computePowerScore(makeCtx());
    expect(score).toBeGreaterThan(4000);
    expect(score).toBeLessThan(8000);
  });

  it("كل ترقية ترفع القوة بشكل رتيب", () => {
    const base = computePowerRaw(makeCtx());
    const better = computePowerRaw(makeCtx({ economy: { level: 10, knowledgeLevel: 3, buildings: { chiefPalace: 2 } } }));
    expect(better).toBeGreaterThan(base);
  });

  it("عقوبة PvP تخفض القوة ولا ترفعها أبدًا", () => {
    const ctx = makeCtx();
    expect(computePowerScore(ctx, 0.5)).toBeLessThan(computePowerScore(ctx, 1));
    expect(computePowerScore(ctx, 2)).toBe(computePowerScore(ctx, 1));
  });

  it("معامل المقياس 36 مطابق بين power-score وeconomy", async () => {
    const eco = await import("../js/economy.js");
    expect(eco.POWER_SCALE_K).toBe(POWER_SCALE_K);
  });

  it("أهداف القوة لكل فصل تصاعدية", () => {
    const t = Object.values(CHAPTER_POWER_TARGETS);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1]);
  });
});

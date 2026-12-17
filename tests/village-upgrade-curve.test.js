import { describe, it, expect } from "vitest";
import { STORY_VILLAGES } from "../js/story.js";
import { computeVillageUpgradeCost, durationAt, GOLD_VALUE, DUR_START, DUR_END } from "../js/village-costs.js";

/**
 * 🏗️ منحنى ترقية مباني القرى: التكلفة تُقاس بدقائق من دخل القرية، فتكبر مع
 * اللاعب بسلاسة بلا قفزات ولا جدار (كانت أول ترقية في السهول 68,750 نقد =
 * ساعة من دخل المبنى).
 */
const value = (c) => (c.cash || 0) + GOLD_VALUE * (c.gold || 0);
const incomePerMin = (v, lvl) =>
  v.buildings.reduce((s, b) => s + (b.production.cash || 0) + GOLD_VALUE * (b.production.gold || 0), 0) * 12 * (1 + lvl * 0.1);

/** متوسط قيمة ترقية مباني القرية عند مستوى */
const avgCost = (v, lvl) =>
  v.buildings.reduce((s, b) => s + value(computeVillageUpgradeCost(STORY_VILLAGES, v.id, b.id, lvl)), 0) / v.buildings.length;

const journey = () => {
  const rows = [];
  for (const v of STORY_VILLAGES) {
    const max = Math.max(...v.buildings.map((b) => b.maxLevel));
    for (let l = 1; l < max; l++) rows.push({ v, l, avg: avgCost(v, l) });
  }
  return rows;
};

describe("🏗️ منحنى ترقية مباني القرى", () => {
  it("متوسط الترقية يصعد خطوة بخطوة في الرحلة كلها، وكل قفزة أقل من ×1.6", () => {
    const rows = journey();
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i].avg / rows[i - 1].avg;
      expect(r, `${rows[i].v.id} L${rows[i].l}`).toBeGreaterThan(0.97);
      expect(r, `${rows[i].v.id} L${rows[i].l}`).toBeLessThan(1.6);
    }
  });

  it("جولة ترقية للمباني الخمسة = 4 إلى 14 دقيقة من دخل القرية", () => {
    expect(durationAt(1, 95)).toBeCloseTo(DUR_START);
    expect(durationAt(95, 95)).toBeCloseTo(DUR_END);
    for (const { v, l, avg } of journey()) {
      const minutes = (avg * v.buildings.length) / incomePerMin(v, l);
      expect(minutes, `${v.id} L${l}`).toBeLessThanOrEqual(DUR_END * 1.05);
      expect(minutes, `${v.id} L${l}`).toBeGreaterThan(1);
    }
  });

  it("أول ترقية في السهول أرخص من نصف الرقم القديم، وأول الوادي كما هو", () => {
    const plains = computeVillageUpgradeCost(STORY_VILLAGES, "plains", "b4", 1);
    expect(plains.cash).toBeLessThan(68750 / 2);
    const wadi = computeVillageUpgradeCost(STORY_VILLAGES, "wadi", "b1", 1);
    expect(wadi.cash).toBe(110);
  });

  it("المخطوطات والمطارق كما كانت (الأساس × (1 + 0.1 × المستوى))", () => {
    const lib = computeVillageUpgradeCost(STORY_VILLAGES, "palace_ruins", "b1", 3);
    expect(lib.scrolls).toBe(Math.floor(5 * 1.3));
    const wadiTent = computeVillageUpgradeCost(STORY_VILLAGES, "wadi", "b1", 3);
    expect(wadiTent.scrolls).toBeUndefined();
  });
});

import { describe, it, expect } from "vitest";
import { GameVillage } from "../js/village.js";
import { computeLandsGuide } from "../js/ui/lands-guide.js";

function econ(res = {}, { level = 1, power = 0 } = {}) {
  return {
    resources: { ...res },
    level,
    power,
    canAfford(t, c) { return (this.resources[t] || 0) >= c; },
    spend(t, c) { if (!this.canAfford(t, c)) return false; this.resources[t] -= c; return true; },
  };
}

describe("🧭 ماذا تبقّى لك — خطوات القرية", () => {
  it("قرية جديدة: 3 خطوات بالترتيب بناء ← ترقية ← انتقال، والأولى تذكر الشرط الناقص", () => {
    const e = econ({}, { power: 0 });
    const v = new GameVillage(e);
    const steps = computeLandsGuide({ village: v, economy: e });
    expect(steps.map(s => s.key)).toEqual(["build", "upgrade", "move"]);
    expect(steps.map(s => s.step)).toEqual([1, 2, 3]);
    expect(steps[0].need).toMatch(/القوة/);
    expect(steps[1].locked).toBe(true);
    expect(steps[2].locked).toBe(true);
    // المستوى الإجمالي يُحسب من كل المباني (كان 0/1 لأن غير المبنية لا تُعد)
    const totalMax = v.buildings.reduce((s, b) => s + b.maxLevel, 0);
    expect(steps[1].val).toBe(`0/${totalMax}`);
  });

  it("مربع البناء يختفي بعد بناء كل المباني، والترقية تشير لأقل مبنى مستوى", () => {
    const e = econ({}, { power: 1e9 });
    const v = new GameVillage(e);
    v.buildings.forEach((b, i) => { b.state = "ready"; b.level = i === 2 ? 1 : 3; });
    const steps = computeLandsGuide({ village: v, economy: e });
    expect(steps[0].key).toBe("upgrade");
    expect(steps[0].action.id).toBe(v.buildings[2].id);
    expect(steps[0].need).toMatch(/ينقصك/);
    expect(steps[0].step).toBe(1);
  });

  it("جاهز للترقية عند توفر التكلفة، وجاهز للانتقال عند تحقق كل الشروط", () => {
    const rich = Object.fromEntries(["gold", "cash", "gems", "hammers", "scrolls", "food", "artifacts", "desertGem", "water", "wood"].map(k => [k, 1e9]));
    const e = econ(rich, { power: 1e9, level: 99 });
    const v = new GameVillage(e);
    v.buildings.forEach(b => { b.state = "ready"; b.level = 1; });
    const steps = computeLandsGuide({ village: v, economy: e });
    const up = steps.find(s => s.key === "upgrade");
    const mv = steps.find(s => s.key === "move");
    expect(up.ready).toBe(true);
    expect(mv.ready).toBe(v.canMoveToNext());
    expect(mv.ready).toBe(true);
  });

  it("المبنى الوحيد المبني بلغ أقصاه: الترقية تطلب بناء التالي لا «ابنِ مبنى أولًا»", () => {
    const e = econ({}, { power: 0 });
    const v = new GameVillage(e);
    v.buildings[0].state = "ready";
    v.buildings[0].level = v.buildings[0].maxLevel;
    const up = computeLandsGuide({ village: v, economy: e }).find(s => s.key === "upgrade");
    expect(up.need).toMatch(/ابنِ التالي/);
    const mv = computeLandsGuide({ village: v, economy: e }).find(s => s.key === "move");
    expect(mv.val).toBe("🔒");
    expect(mv.pct).toBe(0);
  });

  it("كل المباني بالحد الأقصى: يختفي مربع الترقية", () => {
    const e = econ({}, { power: 1e9 });
    const v = new GameVillage(e);
    v.buildings.forEach(b => { b.state = "ready"; b.level = b.maxLevel; });
    const steps = computeLandsGuide({ village: v, economy: e });
    expect(steps.map(s => s.key)).toEqual(["move"]);
  });

  it("زعيم الفصل غير المهزوم يمنع الانتقال ويُذكر بالاسم", () => {
    const rich = { gold: 1e9, cash: 1e9, gems: 1e9, hammers: 1e9 };
    const e = econ(rich, { power: 1e9, level: 99 });
    const v = new GameVillage(e);
    v.buildings.forEach(b => { b.state = "ready"; b.level = 1; });
    const story = {
      currentChapterData: { id: 1, village: v.currentVillageId, bossId: "wadi_boss" },
      bossDefeated: {},
      currentBoss: { name: "ملك الوادي" },
      isBossPending() { return true; },
    };
    const mv = computeLandsGuide({ village: v, economy: e, storyManager: story }).find(s => s.key === "move");
    expect(mv.ready).toBe(false);
    expect(mv.need).toMatch(/ملك الوادي/);
    expect(mv.action.type).toBe("campaign");
  });
});

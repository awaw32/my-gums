import { describe, it, expect } from "vitest";
import { computeKillXp, totalXpForLevel, estimateKillsBetween } from "../js/progression.js";
import { getXpForLevel } from "../js/economy.js";

describe("📈 تقدّم الخبرة", () => {
  it("خبرة القتل تنمو مع مستوى اللاعب", () => {
    const l1 = computeKillXp({ playerLevel: 1 });
    const l10 = computeKillXp({ playerLevel: 10 });
    expect(l1).toBe(10);
    expect(l10).toBeGreaterThan(l1);
  });

  it("الزعيم يمنح خبرة مضاعفة ×10", () => {
    const normal = computeKillXp({ playerLevel: 5 });
    const boss = computeKillXp({ playerLevel: 5, isBoss: true });
    expect(boss).toBe(normal * 10);
  });

  it("مكافأة الخبرة من البحوث تُطبَّق", () => {
    const base = computeKillXp({ playerLevel: 5 });
    const boosted = computeKillXp({ playerLevel: 5, researchEffects: { xpBonusPercent: 50 } });
    expect(boosted).toBe(Math.round(base * 1.5));
  });

  it("estimateKillsBetween يُرجع عددًا موجبًا وينقص مع خبرة أعلى", () => {
    const few = estimateKillsBetween(1, 3, getXpForLevel);
    const many = estimateKillsBetween(1, 20, getXpForLevel);
    expect(few).toBeGreaterThan(0);
    expect(many).toBeGreaterThan(few);
  });

  it("totalXpForLevel تصاعدية", () => {
    expect(totalXpForLevel(2, getXpForLevel)).toBeGreaterThan(totalXpForLevel(1, getXpForLevel));
  });
});

import { describe, it, expect, beforeEach } from "vitest";
import { OasisManager } from "../js/oasis-manager.js";

/**
 * 🌴 احتلال الواحات — كانت الواجهة تنادي `captureOasis` غير الموجودة وتمرّر
 * فهرس البطاقة بدل المعرّف، فكان الزر يفشل دائمًا برسالة «قوة غير كافية».
 */
function makeEconomy(over = {}) {
  const res = { gold: 10000, water: 500, cash: 0, ...over };
  return {
    power: 200000,
    resources: res,
    get gold() { return this.resources.gold; },
    set gold(v) { this.resources.gold = v; },
    get water() { return this.resources.water; },
    set water(v) { this.resources.water = v; },
    canAfford(k, v) { return (this.resources[k] || 0) >= v; },
    spend(k, v) { if ((this.resources[k] || 0) < v) return false; this.resources[k] -= v; return true; },
    addRaw(k, v) { this.resources[k] = (this.resources[k] || 0) + v; },
    addXp() {},
  };
}

describe("🌴 مدير الواحات", () => {
  let economy, oases;
  beforeEach(() => {
    economy = makeEconomy();
    oases = new OasisManager(economy);
  });

  it("captureOasis تقبل معرّف الواحة", () => {
    expect(oases.captureOasis(2)).toBe(true);
    expect(oases.getState().find(o => o.id === 2).captured).toBe(true);
  });

  it("الغلاف captureOasis يعيد false لمعرّف غير موجود بدل الانهيار", () => {
    // الواجهة كانت تمرّر فهرس البطاقة (0..4) فلا يطابق أي معرّف — الآن تمرّر
    // المعرّف، ويبقى الغلاف آمنًا لأي قيمة غريبة
    expect(oases.captureOasis(0)).toBe(false);
    expect(oases.captureOasis(99)).toBe(false);
    expect(oases.getState().filter(o => o.captured).length).toBe(1);
  });

  it("الاحتلال يخصم الذهب والماء معًا", () => {
    const before = { gold: economy.gold, water: economy.water };
    oases.captureOasis(3);
    expect(economy.gold).toBe(before.gold - 1000);
    expect(economy.water).toBe(before.water - 60);
  });

  it("بلا ماء كافٍ لا احتلال ويُذكر السبب بدقة", () => {
    economy.water = 10;
    expect(oases.captureOasis(4)).toBe(false);
    const reason = oases.getBlockReason(4);
    expect(reason.code).toBe("water");
    expect(reason.text).toContain("💧");
  });

  it("بقوة غير كافية يُذكر السبب قوة", () => {
    economy.power = 100;
    expect(oases.getBlockReason(5).code).toBe("power");
    expect(oases.captureOasis(5)).toBe(false);
  });

  it("واحة البداية محتلة ابتداءً ولا تُحتَل مرتين", () => {
    expect(oases.getState().find(o => o.id === 1).captured).toBe(true);
    expect(oases.getBlockReason(1).code).toBe("captured");
    expect(oases.captureOasis(1)).toBe(false);
  });

  it("الواحات المحتلة تنتج أعشابًا مع الوقت", () => {
    oases.captureOasis(2);
    const herbs = economy.resources.herbs || 0;
    for (let i = 0; i < 120; i++) oases.tick(1);
    expect(economy.resources.herbs).toBeGreaterThan(herbs);
  });
});

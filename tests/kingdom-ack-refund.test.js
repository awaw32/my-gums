import { describe, it, expect } from "vitest";
import { KingdomBuildings, KINGDOM_BUILDING_DEFS, ACK_TIMEOUT_MS, computeKingdomBuildingCost } from "../js/kingdom-buildings.js";

function fakeEconomy(balances = { cash: 1e9, gold: 1e9, hammers: 1e9, scrolls: 1e9 }) {
  const res = { ...balances };
  return {
    res,
    buildings: {},
    canAfford: (t, a) => (res[t] || 0) >= a,
    spend(t, a) { if ((res[t] || 0) < a) return false; res[t] -= a; return true; },
    addRaw(t, a) { res[t] = (res[t] || 0) + a; },
  };
}

describe("مباني المملكة — استرداد المبلغ عند فقدان تأكيد الخادم", () => {
  it("يخصم فور الطلب ويسجّل الطلب معلّقًا", () => {
    const eco = fakeEconomy();
    const kb = new KingdomBuildings({ economy: eco, networkSync: { send: () => {} } });
    const before = eco.res.cash;
    const cost = computeKingdomBuildingCost("chiefPalace", 0);
    const r = kb.requestUpgrade("chiefPalace");
    expect(r.allowed).toBe(true);
    expect(eco.res.cash).toBe(before - cost.cash);
    expect(kb._pending.chiefPalace.cost.cash).toBe(cost.cash);
    expect(kb.getLevel("chiefPalace")).toBe(0);
  });

  it("يطبّق الترقية عند وصول ack ناجح ولا يردّ شيئًا", () => {
    const eco = fakeEconomy();
    const kb = new KingdomBuildings({ economy: eco, networkSync: { send: () => {} } });
    const before = eco.res.cash;
    kb.requestUpgrade("chiefPalace");
    kb.onAck({ buildingId: "chiefPalace", ok: true, newLevel: 1 });
    expect(kb.getLevel("chiefPalace")).toBe(1);
    expect(kb._pending.chiefPalace).toBe(undefined);
    expect(eco.res.cash).toBeLessThan(before);
  });

  it("يردّ المبلغ كاملًا إذا رفض الخادم", () => {
    const eco = fakeEconomy();
    const kb = new KingdomBuildings({ economy: eco, networkSync: { send: () => {} } });
    const before = eco.res.cash;
    kb.requestUpgrade("chiefPalace");
    kb.onAck({ buildingId: "chiefPalace", ok: false, reason: "تحتاج 500 cash" });
    expect(kb.getLevel("chiefPalace")).toBe(0);
    expect(eco.res.cash).toBe(before);
  });

  it("يردّ المبلغ إذا لم يصل أي تأكيد خلال المهلة", () => {
    const eco = fakeEconomy();
    let t = 1_000_000;
    const realNow = Date.now;
    Date.now = () => t;
    try {
      const kb = new KingdomBuildings({ economy: eco, networkSync: { send: () => {} } });
      const before = eco.res.cash;
      let notified = null;
      kb.onAckTimeout = (id) => { notified = id; };
      kb.requestUpgrade("chiefPalace");
      expect(eco.res.cash).toBeLessThan(before);
      // قبل المهلة: لا استرداد
      t += ACK_TIMEOUT_MS - 1000;
      kb.tick(1);
      expect(kb._pending.chiefPalace).toBeTruthy();
      // بعد المهلة: استرداد كامل + إشعار
      t += 2000;
      kb.tick(1);
      expect(kb._pending.chiefPalace).toBe(undefined);
      expect(eco.res.cash).toBe(before);
      expect(notified).toBe("chiefPalace");
    } finally {
      Date.now = realNow;
    }
  });

  it("لا يسترد طلبًا وُصل تأكيده قبل المهلة", () => {
    const eco = fakeEconomy();
    let t = 5_000_000;
    const realNow = Date.now;
    Date.now = () => t;
    try {
      const kb = new KingdomBuildings({ economy: eco, networkSync: { send: () => {} } });
      kb.requestUpgrade("chiefPalace");
      kb.onAck({ buildingId: "chiefPalace", ok: true, newLevel: 1 });
      t += ACK_TIMEOUT_MS * 3;
      const cashAfter = eco.res.cash;
      kb.tick(1);
      expect(eco.res.cash).toBe(cashAfter);
      expect(kb.getLevel("chiefPalace")).toBe(1);
    } finally {
      Date.now = realNow;
    }
  });

  it("بلا شبكة يطبّق الترقية محليًا ولا يترك طلبًا معلّقًا", () => {
    const eco = fakeEconomy();
    const kb = new KingdomBuildings({ economy: eco, networkSync: null });
    kb.requestUpgrade("chiefPalace");
    expect(kb.getLevel("chiefPalace")).toBe(1);
    expect(kb._pending.chiefPalace).toBe(undefined);
  });

  it("كل مبنى معرّف له سقف مستوى وتكلفة صاعدة", () => {
    for (const [id, def] of Object.entries(KINGDOM_BUILDING_DEFS)) {
      expect(def.maxLevel).toBeGreaterThan(0);
      const c0 = computeKingdomBuildingCost(id, 0).cash;
      const c1 = computeKingdomBuildingCost(id, 1).cash;
      expect(c1).toBeGreaterThan(c0);
    }
  });
});

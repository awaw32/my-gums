import { describe, it, expect, beforeEach } from "vitest";
import {
  Investments,
  INVESTMENT_DEFS,
  INVESTMENT_IDS,
  computeInvestmentCost,
  investmentPaybackHours,
  investmentLockReason,
  CAP_HOURS,
  INVESTMENT_POWER_PER_LEVEL,
} from "../js/investments.js";

/** اقتصاد وهمي بأرصدة كبيرة */
function fakeEconomy(balances = { cash: 1e9, gold: 1e9, food: 1e9, water: 1e9, salt: 1e9 }) {
  const res = { ...balances };
  return {
    res,
    canAfford: (type, amt) => (res[type] || 0) >= amt,
    spend(type, amt) {
      if ((res[type] || 0) < amt) return false;
      res[type] -= amt;
      return true;
    },
    addRaw(type, amt) {
      res[type] = (res[type] || 0) + amt;
    },
  };
}

let T;
function makeInvestments(eco, ctx = { palaceLevel: 10, playerLevel: 50 }) {
  T = 1_700_000_000_000;
  return new Investments({ economy: eco, now: () => T, context: () => ctx });
}

describe("investments — التعريفات", () => {
  it("كل أصل يحمل حقولًا مطلوبة صحيحة", () => {
    for (const id of INVESTMENT_IDS) {
      const d = INVESTMENT_DEFS[id];
      expect(d.id).toBe(id);
      expect(d.name.length).toBeGreaterThan(2);
      expect(d.maxLevel).toBeGreaterThan(0);
      expect(d.scale).toBeGreaterThan(1);
      expect(d.baseCost.cash).toBeGreaterThan(0);
      expect(d.hourly.cash).toBeGreaterThan(0);
    }
  });

  it("التكلفة تتزايد مع المستوى — لا مستوى أرخص من سابقه", () => {
    for (const id of INVESTMENT_IDS) {
      let prev = 0;
      for (let lvl = 0; lvl < INVESTMENT_DEFS[id].maxLevel; lvl++) {
        const c = computeInvestmentCost(id, lvl).cash;
        expect(c).toBeGreaterThan(prev);
        prev = c;
      }
    }
  });

  it("العائد يبقى مربحًا — الاسترداد عند أول مستوى أقل من 24 ساعة", () => {
    for (const id of INVESTMENT_IDS) {
      expect(investmentPaybackHours(id, 1)).toBeLessThan(24);
    }
  });
});

describe("investments — الترقية", () => {
  it("يرفض الترقية عند نقص النقد ويذكر السبب", () => {
    const eco = fakeEconomy({ cash: 0, gold: 1e9 });
    const inv = makeInvestments(eco);
    const r = inv.invest("caravan");
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("نقد");
    expect(inv.getLevel("caravan")).toBe(0);
  });

  it("يخصم التكلفة ويرفع المستوى", () => {
    const eco = fakeEconomy();
    const inv = makeInvestments(eco);
    const cost = inv.costOf("caravan");
    const before = eco.res.cash;
    const r = inv.invest("caravan");
    expect(r.ok).toBe(true);
    expect(inv.getLevel("caravan")).toBe(1);
    expect(eco.res.cash).toBe(before - cost.cash);
    expect(inv.totalInvested).toBe(cost.cash);
  });

  it("يحترم شرط بيت الزعيم", () => {
    const eco = fakeEconomy();
    const inv = makeInvestments(eco, { palaceLevel: 0, playerLevel: 50 });
    expect(inv.invest("well").ok).toBe(false);
    expect(inv.blockReason("well")).toContain("بيت الزعيم");
  });

  it("يحترم شرط مستوى اللاعب للسمسرة", () => {
    const inv = makeInvestments(fakeEconomy(), { palaceLevel: 9, playerLevel: 3 });
    expect(inv.blockReason("brokerage")).toContain("المستوى 10");
  });

  it("يتوقف عند أقصى مستوى", () => {
    const eco = fakeEconomy();
    const inv = makeInvestments(eco);
    const max = INVESTMENT_DEFS.caravan.maxLevel;
    for (let i = 0; i < max; i++) expect(inv.invest("caravan").ok).toBe(true);
    expect(inv.getLevel("caravan")).toBe(max);
    const r = inv.invest("caravan");
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("أقصى مستوى");
  });
});

describe("investments — التجميع والسقف", () => {
  it("لا يجمع شيئًا قبل أي إنتاج", () => {
    const inv = makeInvestments(fakeEconomy());
    expect(inv.collect("caravan").ok).toBe(false);
    expect(inv.collectAll().count).toBe(0);
  });

  it("يُنتج بمعدل الساعة المعلن", () => {
    const eco = fakeEconomy();
    const inv = makeInvestments(eco);
    inv.invest("caravan"); // 200/ساعة
    inv.accrue(3600);
    const gained = inv.collect("caravan");
    expect(gained.ok).toBe(true);
    expect(gained.gained.cash).toBe(200);
    expect(eco.res.cash).toBeGreaterThanOrEqual(1e9 - 1200 + 200);
  });

  it("يقيّد التراكم بسقف الساعات (لا كنز لا نهائي)", () => {
    const inv = makeInvestments(fakeEconomy());
    inv.invest("caravan");
    inv.accrue(CAP_HOURS * 3600 * 10); // عشرة أضعاف السقف
    const gained = inv.collect("caravan");
    expect(gained.gained.cash).toBe(200 * CAP_HOURS);
  });

  it("يحتفظ بالكسور ولا يهدرها", () => {
    const inv = makeInvestments(fakeEconomy());
    inv.invest("caravan");
    inv.accrue(9); // 200/3600*9 = 0.5 نقد
    expect(inv.collect("caravan").ok).toBe(false); // أقل من 1
    inv.accrue(9); // = 1.0
    expect(inv.collect("caravan").gained.cash).toBe(1);
  });

  it("يجمع كل الأصول ويجمع مبالغها", () => {
    const inv = makeInvestments(fakeEconomy());
    inv.invest("caravan");
    inv.invest("well");
    inv.accrue(3600);
    const r = inv.collectAll();
    expect(r.count).toBe(2);
    expect(r.gained.cash).toBe(200 + 120);
    expect(r.gained.water).toBe(6);
  });

  it("ينتج موارد الأصول الثانوية (ملح/غذاء/ذهب)", () => {
    const inv = makeInvestments(fakeEconomy());
    inv.invest("saltMine");
    inv.invest("brokerage");
    inv.accrue(3600);
    const r = inv.collectAll().gained;
    expect(r.salt).toBe(4);
    expect(r.gold).toBe(25);
  });

  it("يعلن الامتلاء عند بلوغ السقف", () => {
    const inv = makeInvestments(fakeEconomy());
    inv.invest("caravan");
    expect(inv.isFull("caravan")).toBe(false);
    inv.accrue(CAP_HOURS * 3600);
    expect(inv.isFull("caravan")).toBe(true);
  });
});

describe("investments — الغياب والحفظ", () => {
  it("يحتسب فترة الغياب بسقفها", () => {
    const eco = fakeEconomy();
    const inv = makeInvestments(eco);
    inv.invest("caravan");
    const start = T;
    T = start + CAP_HOURS * 3600 * 1000 * 3; // غياب ثلاثة أضعاف السقف
    const hours = inv.accrueOffline();
    expect(hours).toBe(CAP_HOURS);
    expect(Math.floor(inv.collect("caravan").gained.cash)).toBe(200 * CAP_HOURS);
  });

  it("لا يمنح شيئًا إن رجعت ساعة الجهاز للخلف", () => {
    const inv = makeInvestments(fakeEconomy());
    inv.invest("caravan");
    const start = T;
    T = start - 5 * 3600 * 1000;
    expect(inv.accrueOffline()).toBe(0);
    expect(inv.collect("caravan").ok).toBe(false);
    expect(inv.lastTs).toBe(T);
  });

  it("الحفظ والاسترجاع يعيدان الحالة كما هي", () => {
    const eco = fakeEconomy();
    const inv = makeInvestments(eco);
    inv.invest("caravan");
    inv.invest("caravan");
    inv.invest("saltMine");
    inv.accrue(600);
    const saved = JSON.parse(JSON.stringify(inv.getSaveData()));

    const inv2 = new Investments({ economy: fakeEconomy(), now: () => T, context: () => ({ palaceLevel: 10, playerLevel: 50 }) });
    inv2.loadState(saved);
    expect(inv2.getLevel("caravan")).toBe(2);
    expect(inv2.getLevel("saltMine")).toBe(1);
    expect(inv2.totalInvested).toBe(inv.totalInvested);
    expect(inv2.getHourly()).toEqual(inv.getHourly());
  });

  it("يتجاهل بيانات محفوظة تالفة أو مزيّفة المستوى", () => {
    const inv = new Investments({ economy: fakeEconomy(), now: () => T, context: () => ({}) });
    inv.loadState({ levels: { caravan: 9999, hack: 50 }, pending: { caravan: { cash: 1e12 } }, lastTs: "x" });
    expect(inv.getLevel("caravan")).toBe(INVESTMENT_DEFS.caravan.maxLevel);
    expect(inv.levels.hack).toBe(undefined);
    // الخزنة مقيّدة بالسقف
    expect(inv.pending.caravan.cash).toBeLessThanOrEqual(200 * INVESTMENT_DEFS.caravan.maxLevel * CAP_HOURS);
  });
});

describe("investments — القوة", () => {
  it("كل مستوى يضيف وزنًا ثابتًا للقوة", () => {
    const inv = makeInvestments(fakeEconomy());
    expect(inv.getPower()).toBe(0);
    inv.invest("caravan");
    expect(inv.getPower()).toBe(INVESTMENT_POWER_PER_LEVEL);
    inv.invest("well");
    expect(inv.getPower()).toBe(2 * INVESTMENT_POWER_PER_LEVEL);
  });
});

describe("investments — التوازن", () => {
  it("لا أصل بلا مصرف: عائده النقدي يغطي تكلفته في نهاية اللعبة بأقل من 200 ساعة", () => {
    for (const id of INVESTMENT_IDS) {
      const lastLevel = INVESTMENT_DEFS[id].maxLevel;
      expect(investmentPaybackHours(id, lastLevel)).toBeLessThan(200);
    }
  });

  it("شرط الترقية يُذكر بوضوح لكل أصل مقفل", () => {
    const reason = investmentLockReason("brokerage", { palaceLevel: 0, playerLevel: 1 });
    expect(reason).toContain("بيت الزعيم");
    expect(investmentLockReason("caravan", {})).toBe(null);
  });
});


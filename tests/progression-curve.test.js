import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { OASIS_DATA, OASIS_PAYOUT_SEC, OasisManager } from "../js/oasis-manager.js";
import { ALLIANCE_RAIDS } from "../js/alliance-manager.js";

const require = createRequire(import.meta.url);
const { OASIS_CAPTURE_DATA } = require("../server/validation/player.js");
const { levelScale, materialScale, scaleBundle } = require("../server/logic/rewardScale.js");
const { ALLIANCE_RAID_REWARDS } = require("../server/logic/pveModeRewards.js");
const { createWorldBoss, rewardForRank, FREE_ATTACKS_PER_DAY } = require("../server/logic/retention/worldBoss.js");
const { createDailyQuests } = require("../server/logic/retention/dailyQuests.js");
const { tierRewards } = require("../server/logic/season-pass.js");
const { rollReward } = require("../server/logic/rewards.js");
const { createMemoryStateStore } = require("../server/db/globalState.js");

/**
 * ⚖️ منحنى التدرّج: كل مصدر دخل يتبع مرحلة اللاعب، فلا يصعب على الضعيف ولا
 * يسهل على القوي. حرس القرى (مقياس القوة الموحد): الوادي 5K-14K، الأطلال
 * 20K-80K، الجبل 90K-230K، السهول 300K-640K، العرش 750K-1.25M.
 */
describe("🌴 سلّم الواحات", () => {
  it("ثماني واحات تصعد بانتظام في القوة والكلفة والدخل", () => {
    expect(OASIS_DATA.length).toBe(8);
    for (let i = 1; i < OASIS_DATA.length; i++) {
      const a = OASIS_DATA[i - 1];
      const b = OASIS_DATA[i];
      expect(b.capturePower).toBeGreaterThan(a.capturePower);
      expect(b.goldCost).toBeGreaterThan(a.goldCost);
      expect(b.income).toBeGreaterThan(a.income);
      expect(b.captureWater).toBeGreaterThanOrEqual(a.captureWater);
      // لا قفزة قوة أكبر من 3.5× بين واحتين متتاليتين (لا فجوة تحبط اللاعب)
      if (a.capturePower > 0) expect(b.capturePower / a.capturePower).toBeLessThanOrEqual(3.5);
    }
  });

  it("السلّم يغطي كل مراحل القوة حتى العرش", () => {
    const powers = OASIS_DATA.map(o => o.capturePower);
    const inRange = (lo, hi) => powers.some(p => p >= lo && p <= hi);
    expect(inRange(5000, 14000)).toBe(true); // الوادي
    expect(inRange(20000, 80000)).toBe(true); // الأطلال
    expect(inRange(90000, 230000)).toBe(true); // الجبل
    expect(inRange(300000, 640000)).toBe(true); // السهول
    expect(inRange(750000, 1250000)).toBe(true); // العرش
  });

  it("جدول الخادم مطابق للعميل (قوة/ذهب/ماء/دخل)", () => {
    for (const o of OASIS_DATA) {
      const d = OASIS_CAPTURE_DATA[o.id];
      expect(d).toBeTruthy();
      expect(d.capturePower).toBe(o.capturePower);
      expect(d.cost).toBe(o.goldCost);
      expect(d.water).toBe(o.captureWater);
      expect(d.income).toBe(o.income);
    }
    expect(Object.keys(OASIS_CAPTURE_DATA).length).toBe(OASIS_DATA.length);
  });

  it("الدخل يُدفع لكل دورة 15 ثانية لا لكل ثانية", () => {
    const res = { gold: 0, herbs: 0 };
    const economy = { power: 0, resources: res, get gold() { return res.gold; }, addRaw(k, v) { res[k] = (res[k] || 0) + v; } };
    const m = new OasisManager(economy);
    for (let i = 0; i < 60; i++) m.tick(1); // دقيقة كاملة بواحة البداية وحدها
    expect(OASIS_PAYOUT_SEC).toBe(15);
    expect(res.gold).toBe(OASIS_DATA[0].income * 4);
  });

  it("كل الواحات معًا أقل من دخل ذهب قرى العرش (لا تطغى على البناء)", () => {
    const perHour = OASIS_DATA.reduce((s, o) => s + o.income, 0) * 3600 / OASIS_PAYOUT_SEC;
    expect(perHour).toBeLessThan(1370000 * 0.5);
    // وما يملكه لاعب منتصف اللعبة (حتى الواحة 5) أقل من ذهب قرية الجبل في الساعة
    const mid = OASIS_DATA.filter(o => o.id <= 5).reduce((s, o) => s + o.income, 0) * 3600 / OASIS_PAYOUT_SEC;
    expect(mid).toBeLessThan(54000);
  });

  it("كلفة الواحة ≤ ساعتين من دخلها فلا تصبح عبئًا على الضعيف", () => {
    for (const o of OASIS_DATA.filter(x => x.goldCost > 0)) {
      const hourly = o.income * 3600 / OASIS_PAYOUT_SEC;
      expect(o.goldCost).toBeLessThanOrEqual(hourly * 2);
    }
  });
});

describe("⚖️ مقياس المكافآت حسب المستوى", () => {
  it("يصعد بنعومة ولا يقفز", () => {
    expect(levelScale(1)).toBe(1);
    let prev = levelScale(1);
    for (let lv = 2; lv <= 100; lv++) {
      const cur = levelScale(lv);
      expect(cur).toBeGreaterThan(prev);
      expect(cur / prev).toBeLessThan(1.12); // لا قفزة أكبر من 12% بين مستويين
      prev = cur;
    }
    expect(levelScale(100)).toBeCloseTo(80, 5);
    expect(levelScale(500)).toBe(levelScale(100));
  });

  it("المواد أبطأ من الذهب، والجواهر لا تتضخم", () => {
    expect(materialScale(100)).toBeCloseTo(4, 5);
    const b = scaleBundle({ gold: 400, scrolls: 2, gems: 15, items: { bandage: 2 } }, 50);
    expect(b.gold).toBeGreaterThan(400 * 15);
    expect(b.scrolls).toBeGreaterThan(2);
    expect(b.scrolls).toBeLessThan(10);
    expect(b.gems).toBe(15);
    expect(b.items).toEqual({ bandage: 2 });
  });

  it("مهام اليوم تُعرض وتُمنح بمقياس مستوى اللاعب", () => {
    const memStore = new Map([["lo", { username: "lo", level: 1, gold: 0 }], ["hi", { username: "hi", level: 50, gold: 0 }]]);
    const dq = createDailyQuests({ memStore, markDirty: () => {} });
    const lo = dq.getState("lo").quests.find(q => q.id === "gift");
    const hi = dq.getState("hi").quests.find(q => q.id === "gift");
    expect(hi.reward.gold).toBeGreaterThan(lo.reward.gold * 10);
    dq.record("hi", "daily_login");
    const r = dq.claim("hi", "gift");
    expect(r.ok).toBe(true);
    expect(r.granted.gold).toBe(hi.reward.gold);
  });

  it("تذكرة الموسم والهدية تتدرجان مع المستوى", () => {
    expect(tierRewards(1, 0, 40).free.gold).toBeGreaterThan(tierRewards(1, 0, 1).free.gold * 5);
    expect(tierRewards(5, 0, 40).free.gems).toBe(tierRewards(5, 0, 1).free.gems);
    // أقل رمية عند 60 = 50 × levelScale(60) ≈ 1383؛ كان الحد 1500 فيفشل الاختبار عشوائيًا
    expect(rollReward(60).gold).toBeGreaterThan(150 * 5);
    expect(rollReward(1).gold).toBeLessThanOrEqual(150);
  });
});

describe("🐉 الزعيم العالمي", () => {
  it("صحته تتبع مجموع قوة النشطين لا عددهم", () => {
    const mk = (power) => {
      const memStore = new Map();
      for (let i = 0; i < 20; i++) memStore.set("p" + i, { username: "p" + i, army_power: power, last_active: Date.now() });
      const wb = createWorldBoss({ memStore, markDirty: () => {}, stateStore: createMemoryStateStore() });
      wb.tick();
      return wb.getBoss().maxHp;
    };
    const weak = mk(20000);
    const strong = mk(1000000);
    expect(strong).toBeGreaterThan(weak * 10);
    // لا يسقط الزعيم بأقل من ربع الضربات المجانية الأسبوعية لكل النشطين
    expect(strong).toBeGreaterThanOrEqual(20 * 1000000 * FREE_ATTACKS_PER_DAY * 7 * 0.25 - 1);
  });

  it("مكافأة المشاركة من عدد الضربات، فالضعيف المجتهد لا يُظلم", () => {
    // نفس عدد الضربات (10) بقوتين مختلفتين جدًا ← نفس الذهب عند نفس المستوى
    const weak = rewardForRank(50, 100, 10 * 20000, true, 10, 20000);
    const strong = rewardForRank(50, 100, 10 * 1000000, true, 10, 1000000);
    expect(weak.gold).toBe(strong.gold);
    // والذهب يتدرج مع المستوى
    expect(rewardForRank(50, 100, 0, true, 60, 0).gold).toBeGreaterThan(rewardForRank(50, 100, 0, true, 1, 0).gold * 10);
  });
});

describe("🎯 غارات التحالف", () => {
  it("جدول الخادم مطابق للعميل (قوة ومكافأة)", () => {
    expect(ALLIANCE_RAID_REWARDS.length).toBe(ALLIANCE_RAIDS.length);
    ALLIANCE_RAIDS.forEach((r, i) => {
      const { powerReq, ...bundle } = ALLIANCE_RAID_REWARDS[i];
      expect(powerReq).toBe(r.powerReq);
      expect(bundle).toEqual(r.reward);
    });
  });
});

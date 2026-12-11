import { describe, it, expect } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { createPveModeRewards, rollChestReward, CHEST_DAILY_LIMITS } = require("../server/logic/pveModeRewards.js");

function setup(level = 1) {
  const store = new Map([["u", { level, cash: 0, gold: 0, artifacts: 0, desertGem: 0 }]]);
  const memStore = { get: (k) => store.get(k), set: (k, v) => store.set(k, v) };
  const r = createPveModeRewards({ memStore, getDefaultPlayer: () => ({}), markDirty: () => {} });
  return { r, store };
}

describe("صناديق الكنز على الخادم", () => {
  it("الخادم يحسب المكافأة ويضيفها لبيانات اللاعب", () => {
    const { r, store } = setup(5);
    const res = r.claimChest("u", { context: "world" }, () => 0.5);
    expect(res.ok).toBe(true);
    expect(res.reward.cash).toBeGreaterThan(0);
    expect(store.get("u").cash).toBe(res.reward.cash);
    expect(store.get("u").gold).toBe(res.reward.gold);
  });

  it("يرفض صندوقين متتاليين بسرعة", () => {
    const { r } = setup();
    expect(r.claimChest("u", {}).ok).toBe(true);
    expect(r.claimChest("u", {}).reason).toBe("too_frequent");
  });

  it("يتوقف عند الحد اليومي", () => {
    const { r, store } = setup();
    const p = store.get("u");
    p.pveDailyRewards = { resetAt: Date.now() + 1e6, totals: {}, chests: { world: CHEST_DAILY_LIMITS.world }, lastChestAt: 0 };
    expect(r.claimChest("u", { context: "world" }).reason).toBe("daily_cap_reached");
  });

  it("عمق الكهف مقصوص، والسياق المجهول يُعامل كعالم مفتوح", () => {
    const deep = rollChestReward("cave", 1, 999, () => 0.99);
    const max = rollChestReward("cave", 1, 10, () => 0.99);
    expect(deep.reward.cash).toBe(max.reward.cash);
    const { r } = setup();
    expect(r.claimChest("u", { context: "hack" }).context).toBe("world");
  });

  it("الجوهرة النادرة يقررها الخادم في الكهف فقط", () => {
    expect(rollChestReward("cave", 1, 1, () => 0.01).rareItem).toBe(true);
    expect(rollChestReward("world", 1, 1, () => 0.01).rareItem).toBe(false);
  });
});

const { MODE_CHALLENGES } = require("../server/logic/pveModeRewards.js");
import { CHALLENGE_POOL } from "../js/mode-progress.js";

describe("تحديات الأنماط اليومية على الخادم", () => {
  it("كل تحدٍّ في العميل له مكافأة في الخادم", () => {
    for (const pool of Object.values(CHALLENGE_POOL)) {
      for (const c of pool) expect(MODE_CHALLENGES[c.id]).toBeDefined();
    }
  });
  it("يُستلم التحدي مرة واحدة، و3 تحديات كحد أقصى يوميًا", () => {
    const { r, store } = setup();
    const a = r.claimChallenge("u", "horde_wave_5");
    expect(a.ok).toBe(true);
    expect(store.get("u").gold).toBe(MODE_CHALLENGES.horde_wave_5.gold);
    expect(r.claimChallenge("u", "horde_wave_5").reason).toBe("already_claimed");
    expect(r.claimChallenge("u", "cave_depth_2").ok).toBe(true);
    expect(r.claimChallenge("u", "ext_trips_4").ok).toBe(true);
    expect(r.claimChallenge("u", "cave_rare_1").reason).toBe("daily_cap_reached");
    expect(r.claimChallenge("u", "hack").reason).toBe("unknown_challenge");
  });
});

describe("أفضل رقم في الأنماط على الخادم", () => {
  it("يسجل أعلى موجة بعد فحص المعقولية ولا ينزل", () => {
    const { r, store } = setup();
    r.claimModeReward("u", "horde", { wave: 7, kills: 20, gold: 10 });
    expect(store.get("u").modeBests.horde).toBe(7);
    store.get("u").pveDailyRewards.lastClaimByMode.horde = 0;
    r.claimModeReward("u", "horde", { wave: 3, kills: 5, gold: 10 });
    expect(store.get("u").modeBests.horde).toBe(7);
    expect(r.claimModeReward("u", "horde", { wave: 999 }).reason).toBe("implausible_data");
    expect(store.get("u").modeBests.horde).toBe(7);
  });
});

const { WAR_SEASON_TIERS } = require("../server/logic/pveModeRewards.js");

describe("جولة مكتملة تُحتسب مرة (تغذّي تذكرة الموسم ومهام اليوم)", () => {
  it("تسليم أثناء الجولة لا يُحتسب جولة، وطلب النهاية يُحتسب", () => {
    const { r, store } = setup();
    const a = r.claimModeReward("u", "extraction", { gold: 10, deposited: 500, final: false });
    expect(a.runCounted).toBe(false);
    store.get("u").pveDailyRewards.lastClaimByMode.extraction = 0;
    const b = r.claimModeReward("u", "horde", { gold: 10, wave: 5, kills: 20 });
    expect(b.runCounted).toBe(true);
  });
});

describe("تسوية موسم الحرب القديم بعد دمجه في تذكرة الموسم", () => {
  it("كل مرحلة بلغها اللاعب ولم يستلمها تُمنح مرة واحدة", () => {
    const { r, store } = setup();
    expect(r.settleWarSeason("u")).toBeNull();
    const key = Math.floor(Date.now() / (30 * 24 * 60 * 60 * 1000));
    store.get("u").warSeason = { key, points: WAR_SEASON_TIERS[1].points, claimed: [0] };
    const g = r.settleWarSeason("u");
    expect(g).toEqual(WAR_SEASON_TIERS[1].reward);
    expect(store.get("u").warSeason.claimed).toEqual([0, 1]);
    expect(r.settleWarSeason("u")).toBeNull();
  });
  it("موسم انتهى لا يُسوّى", () => {
    const { r, store } = setup();
    store.get("u").warSeason = { key: 1, points: 99999, claimed: [] };
    expect(r.settleWarSeason("u")).toBeNull();
  });
});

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

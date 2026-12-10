import { describe, it, expect } from "vitest";
import { createPveModeRewards, rollRareChest, RARE_CHEST_DAILY_MAX } from "../server/logic/pveModeRewards.js";

function env(rand) {
  const memStore = new Map();
  const manager = createPveModeRewards({
    memStore, getDefaultPlayer: (u) => ({ username: u, gold: 0, scrolls: 0 }), markDirty() {}, rand,
  });
  return { memStore, manager };
}

describe("🎁 صندوق نادر نهاية الجولة", () => {
  it("لا يظهر غالبًا (الفرصة 8%)", () => {
    expect(rollRareChest(() => 0.5)).toBeNull();
    expect(rollRareChest(() => 0.01)).toMatchObject({ item: "heal_potion" });
  });

  it("يضيف الجرعة لمخزون اللاعب على الخادم ويبلغ العميل", () => {
    const { memStore, manager } = env(() => 0.01);
    const r = manager.claimModeReward("p1", "horde", { gold: 100, wave: 5, kills: 20 });
    expect(r.ok).toBe(true);
    expect(r.rareChest).toMatchObject({ item: "heal_potion", count: 1 });
    expect(memStore.get("p1").inventory.items.heal_potion.count).toBe(1);
  });

  it("لا يُمنح على طلب غير نهائي ولا لجولة استلمت نهايتها", () => {
    const { manager } = env(() => 0.01);
    expect(manager.claimModeReward("p1", "horde", { gold: 50, wave: 2, kills: 5, final: false }).rareChest).toBeNull();
    const run = { mode: "cave", startedAt: Date.now() - 10 * 60000, finalClaimed: true };
    expect(manager.claimModeReward("p2", "cave", { gold: 50, depth: 1 }, run).rareChest ?? null).toBeNull();
  });

  it(`بحد ${RARE_CHEST_DAILY_MAX} صناديق في اليوم`, () => {
    const { memStore, manager } = env(() => 0.01);
    let got = 0;
    for (const mode of ["horde", "cave", "extraction", "horde"]) {
      const pd = memStore.get("p1");
      if (pd?.pveDailyRewards?.lastClaimByMode) pd.pveDailyRewards.lastClaimByMode = {};
      const payload = mode === "horde" ? { gold: 10, wave: 2, kills: 5 } : mode === "cave" ? { gold: 10, depth: 1 } : { gold: 10, deposited: 10 };
      if (manager.claimModeReward("p1", mode, payload).rareChest) got++;
    }
    expect(got).toBe(RARE_CHEST_DAILY_MAX);
  });
});

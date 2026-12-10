import { describe, it, expect } from "vitest";
import { createMarketManager, NPC_BUY_DAILY_CASH } from "../server/logic/market-manager.js";

function env() {
  const memStore = new Map();
  const manager = createMarketManager({ worldClients: new Map(), memStore, getDefaultPlayer: (u) => ({ username: u, cash: 0 }), markDirty() {} });
  return { memStore, manager };
}
const give = (m, u, id, count) => m.set(u, { username: u, cash: 0, inventory: { items: { [id]: { count, level: 1 } } } });

describe("🐪 التاجر يشتري", () => {
  it("يشتري بـ 60% من السعر المقترح ويخصم القطعة على الخادم", () => {
    const { memStore, manager } = env();
    give(memStore, "p1", "heal_potion", 3);
    const r = manager.sellToMerchant("p1", "heal_potion", 2);
    expect(r).toMatchObject({ ok: true, quantity: 2, unitPrice: 18, cash: 36 });
    expect(memStore.get("p1").cash).toBe(36);
    expect(memStore.get("p1").inventory.items.heal_potion.count).toBe(1);
  });
  it("يرفض ما لا يملكه اللاعب وما ليس في السوق", () => {
    const { memStore, manager } = env();
    give(memStore, "p1", "heal_potion", 1);
    expect(manager.sellToMerchant("p1", "heal_potion", 2).reason).toBe("not_owned");
    expect(manager.sellToMerchant("p1", "gold", 1).reason).toBe("unknown_item");
    expect(memStore.get("p1").cash).toBe(0);
  });
  it("له حد يومي من المال لكل لاعب", () => {
    const { memStore, manager } = env();
    give(memStore, "p1", "power_gem", 50); // 800 × 0.6 = 480 للوحدة
    const r = manager.sellToMerchant("p1", "power_gem", 50);
    expect(r.ok).toBe(true);
    expect(r.cash).toBeLessThanOrEqual(NPC_BUY_DAILY_CASH);
    expect(r.limited).toBe(true);
    expect(manager.sellToMerchant("p1", "power_gem", 1).reason).toBe("merchant_daily_limit");
  });
});

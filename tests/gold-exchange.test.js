import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import * as client from "../js/gold-exchange.js";
const require = createRequire(import.meta.url);
const server = require("../server/logic/market-manager.js");

function mgr(player) {
  const store = new Map([["ali", player]]);
  const m = server.createMarketManager({ worldClients: new Map(), memStore: store, getDefaultPlayer: () => ({}), markDirty: () => {} });
  return { m, store };
}

describe("gold exchange", () => {
  it("client and server use the same packs and prices", () => {
    expect(server.GOLD_PACK_GROWTH).toBe(client.GOLD_PACK_GROWTH);
    expect(server.GOLD_PACK_DAILY_MAX).toBe(client.GOLD_PACK_DAILY_MAX);
    for (const [id, p] of Object.entries(server.GOLD_PACKS)) {
      expect(client.GOLD_PACKS[id].amount).toBe(p.amount);
      expect(client.GOLD_PACKS[id].baseGold).toBe(p.baseGold);
      for (const [lvl, n] of [[1, 0], [40, 3], [110, 29]]) expect(client.goldPackPrice(id, lvl, n)).toBe(server.goldPackPrice(id, lvl, n));
    }
  });

  it("price grows with each pack today and with player level", () => {
    expect(client.goldPackPrice("scrolls", 1, 1)).toBeGreaterThan(client.goldPackPrice("scrolls", 1, 0));
    expect(client.goldPackPrice("scrolls", 40, 0)).toBeGreaterThan(client.goldPackPrice("scrolls", 1, 0));
    expect(client.goldPackPrice("nope", 1, 0)).toBeNull();
  });

  it("server spends gold, grants the pack, raises the next price and caps the day", () => {
    const { m, store } = mgr({ level: 40, gold: 10_000_000, scrolls: 9 });
    const first = m.buyGoldPack("ali", "scrolls", 0);
    expect(first.ok).toBe(true);
    expect(store.get("ali").scrolls).toBe(19);
    expect(store.get("ali").gold).toBe(10_000_000 - first.spentGold);
    expect(first.nextPrice).toBeGreaterThan(first.spentGold);
    for (let i = 1; i < server.GOLD_PACK_DAILY_MAX; i++) expect(m.buyGoldPack("ali", "scrolls", 0).ok).toBe(true);
    expect(m.buyGoldPack("ali", "scrolls", 0).reason).toBe("daily_cap_reached");
    // اليوم التالي يعود السعر والحد
    const next = m.buyGoldPack("ali", "scrolls", 86_400_000);
    expect(next.ok).toBe(true);
    expect(next.spentGold).toBe(first.spentGold);
    expect(m.goldPackInfo("ali", 86_400_000).items.hammers.bought).toBe(0);
  });

  it("refuses without enough gold or for unknown items", () => {
    const { m, store } = mgr({ level: 1, gold: 10, scrolls: 0 });
    expect(m.buyGoldPack("ali", "scrolls").reason).toBe("insufficient_gold");
    expect(m.buyGoldPack("ali", "gems").reason).toBe("invalid_item");
    expect(store.get("ali").gold).toBe(10);
  });
});

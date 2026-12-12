import { describe, it, expect, beforeEach } from "vitest";
import { coinCount, burstDrop, updateLootFx, onDropCollected, chestBurst, drawDropCoins, drawLootFly } from "../js/combat/loot-fx.js";
import { RECIPES } from "../js/audio/combat-synth.js";

function ctxStub() {
  const noop = () => {};
  return new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === "createLinearGradient" ? () => ({ addColorStop: noop }) : noop), set: (t, k, v) => { t[k] = v; return true; } });
}

let world;
beforeEach(() => { world = { leader: { x: 0, y: 0 }, drops: [], worldFx: [] }; });

describe("monster loot burst", () => {
  it("bigger loot shows more coins (3..7) and never changes the value", () => {
    expect(coinCount(5, 0)).toBe(3);
    expect(coinCount(100000, 5000)).toBe(7);
    const d = burstDrop({ x: 10, y: 10, money: 40, gold: 6, life: 25 });
    expect(d.money).toBe(40);
    expect(d.gold).toBe(6);
    expect(d.coins.some((c) => c.kind === "gold")).toBe(true);
  });

  it("coins fly out, bounce twice and settle on the ground", () => {
    const d = burstDrop({ x: 500, y: 500, money: 50, gold: 0 });
    world.drops.push(d);
    for (let i = 0; i < 180; i++) updateLootFx(world, 1 / 60);
    expect(d.coins.every((c) => c.bounces >= 2 && c.z === 0)).toBe(true);
    expect(d.coins.some((c) => Math.hypot(c.ox, c.oy) > 5)).toBe(true);
    expect(drawDropCoins(ctxStub(), d)).toBe(true);
  });

  it("the magnet pulls loot toward a nearby leader after the burst, not before", () => {
    const d = burstDrop({ x: 100, y: 0, money: 10, gold: 0 });
    world.drops.push(d);
    updateLootFx(world, 0.2);
    expect(d.x).toBe(100);
    for (let i = 0; i < 60; i++) updateLootFx(world, 1 / 60);
    expect(d.x).toBeLessThan(60);
    const far = burstDrop({ x: 400, y: 0, money: 10 });
    world.drops.push(far);
    for (let i = 0; i < 60; i++) updateLootFx(world, 1 / 60);
    expect(far.x).toBe(400);
  });

  it("collected coins fly to the leader and then disappear", () => {
    const d = burstDrop({ x: 30, y: 0, money: 30, gold: 2 });
    const n = onDropCollected(world, d);
    expect(n).toBe(d.coins.length);
    drawLootFly(world, ctxStub(), 0);
    for (let i = 0; i < 120; i++) updateLootFx(world, 1 / 60);
    expect(world._lootFly).toHaveLength(0);
  });
});

describe("chest burst", () => {
  it("flies what the server granted, and a gem adds the rare beam", () => {
    const n = chestBurst(world, 50, 50, { cash: 200, gold: 40, artifacts: 2, desertGem: 1 });
    expect(n).toBeGreaterThan(5);
    expect(world._lootFly.some((f) => f.kind === "desertGem" && f.big)).toBe(true);
    expect(world._lootBeams).toHaveLength(1);
    const plain = { leader: { x: 0, y: 0 }, worldFx: [] };
    chestBurst(plain, 0, 0, { cash: 60 });
    expect(plain._lootBeams).toBeUndefined();
    expect(plain._lootFly.every((f) => f.kind === "cash")).toBe(true);
  });

  it("has the sounds it needs", () => {
    for (const k of ["coin", "gem", "chest", "chest-rare"]) expect(RECIPES[k]).toBeTypeOf("function");
  });
});

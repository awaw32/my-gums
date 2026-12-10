import { describe, it, expect } from "vitest";
import { injectMonstersMethods } from "../js/world-monsters.js";

function FakeWorld() {}
injectMonstersMethods(FakeWorld);

const mk = (mode, power = 6000) => {
  const w = new FakeWorld();
  w.economy = { level: 2, power };
  w.army = { weapons: [], unitLevel: 1 };
  w.leader = { maxHp: 120 };
  w._activeMode = mode ? {} : null;
  return w;
};

describe("إحساس القتال في الأنماط", () => {
  it("وحش النمط يتحمل 3 ضربات على الأقل ويضرب بقوة محسوسة", () => {
    const w = mk(true);
    const m = w.createMonster("a", 0, 0);
    expect(m.hp).toBeGreaterThanOrEqual(w._modeHitDamage() * 3);
    expect(m.damage).toBeGreaterThanOrEqual(5);
  });
  it("وحوش العالم المفتوح (من الخادم) لا تتغير", () => {
    const open = mk(false).createMonster("a", 0, 0);
    const mode = mk(true).createMonster("a", 0, 0);
    expect(open.hp).toBeLessThan(mode.hp);
  });
  it("وحوش البداية في init تُضبط أيضًا", () => {
    const w = mk(false);
    w._modeInitializing = true;
    expect(w.createMonster("a", 0, 0).hp).toBeGreaterThanOrEqual(w._modeHitDamage() * 3);
  });
});

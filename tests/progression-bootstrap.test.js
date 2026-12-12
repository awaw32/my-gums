import { describe, it, expect } from "vitest";
import { STORY_VILLAGES, STORY_REWARDS } from "../js/story.js";
import { WEAPON_DATA } from "../js/army.js";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { rollChestReward } = require("../server/logic/pveModeRewards.js");

const SPECIAL = ["scrolls", "hammers", "copper", "leather"];

describe("village progression has no bootstrap trap", () => {
  it("every special resource a village's buildings cost is produced before you need it", () => {
    const produced = new Set();
    for (const v of STORY_VILLAGES) {
      // ما ينتجه مبنى في هذه القرية لا يطلب المورد نفسه عند البناء
      const localProducers = new Set();
      for (const b of v.buildings) {
        for (const r of Object.keys(b.production || {})) if (!(b.cost || {})[r]) localProducers.add(r);
      }
      for (const b of v.buildings) {
        for (const r of Object.keys(b.cost || {})) {
          if (!SPECIAL.includes(r)) continue;
          expect(produced.has(r) || localProducers.has(r), `${v.id}/${b.id} needs ${r} with no earlier source`).toBe(true);
        }
      }
      for (const b of v.buildings) for (const r of Object.keys(b.production || {})) produced.add(r);
    }
  });

  it("the first village already trickles scrolls and hammers", () => {
    const wadi = STORY_VILLAGES[0];
    const prod = wadi.buildings.flatMap((b) => Object.keys(b.production || {}));
    expect(prod).toContain("scrolls");
    expect(prod).toContain("hammers");
  });

  it("finishing a village gives a travel kit of scrolls and hammers for the next one", () => {
    for (const id of ["wadi", "palace_ruins", "mountain"]) {
      expect(STORY_REWARDS.village_complete[id].scrolls).toBeGreaterThan(0);
      expect(STORY_REWARDS.village_complete[id].hammers).toBeGreaterThan(0);
    }
  });
});

describe("strong weapons come later", () => {
  it("each weapon needs a higher chief-house level and costs clearly more than the last", () => {
    for (let i = 1; i < WEAPON_DATA.length; i++) {
      const a = WEAPON_DATA[i - 1], b = WEAPON_DATA[i];
      expect(b.requireLevel).toBeGreaterThan(a.requireLevel);
      expect(b.cashPrice / a.cashPrice).toBeGreaterThanOrEqual(2.5);
    }
    expect(WEAPON_DATA.at(-1).requireLevel).toBeGreaterThanOrEqual(20);
  });
});

describe("world chests", () => {
  it("can give scrolls and hammers", () => {
    const lucky = rollChestReward("world", 10, 1, () => 0.1);
    expect(lucky.reward.scrolls).toBeGreaterThan(0);
    expect(lucky.reward.hammers).toBeGreaterThan(0);
    const unlucky = rollChestReward("world", 10, 1, () => 0.99);
    expect(unlucky.reward.scrolls).toBe(0);
    expect(unlucky.reward.hammers).toBe(0);
  });
});

describe("server weapon purchase gate", () => {
  const { validateWeaponsChange } = require("../server/validation/player.js");
  const buy = (existing) => validateWeaponsChange(
    { cash: 100000, weapons: [], ...existing },
    { cash: 100000 - 30000, weapons: [{ id: "w5", level: 1, owned: true }] },
  );
  it("counts the kingdom chief house, like the client does", () => {
    expect(buy({ landsState: { b1: { level: 3 } } }).ok).toBe(false);
    expect(buy({ landsState: { b1: { level: 3 } }, buildings: { chiefPalace: 15 } }).ok).toBe(true);
    expect(buy({ landsState: { b1: { level: 15 } } }).ok).toBe(true);
  });
});

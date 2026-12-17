import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { grantMapMaterials, grantModeMaterials, DAILY_CAP } = require("../server/logic/monsterMaterials.js");
const { createModeKills } = require("../server/logic/serverGems.js");
const { villages } = require("../server/logic/storyRewardsData.json");

const always = () => 0; // كل فرصة تنجح، وأصغر كمية
const never = () => 0.999;

describe("🔨📜 الوحوش تُسقط مواد البناء", () => {
  it("وحش الخريطة العادي يُسقط مطارق ومخطوطات وتُضاف للاعب", () => {
    const p = { level: 1, hammers: 0, scrolls: 0 };
    const got = grantMapMaterials(p, { isBoss: false }, { rand: always, now: 0 });
    expect(got.hammers).toBeGreaterThan(0);
    expect(got.scrolls).toBeGreaterThan(0);
    expect(p.hammers).toBe(got.hammers);
    expect(p.scrolls).toBe(got.scrolls);
  });

  it("الفرصة قد تفشل للوحش العادي، والزعيم مضمون وأكثر", () => {
    const p = { level: 1 };
    expect(grantMapMaterials(p, { isBoss: false }, { rand: never, now: 0 })).toEqual({ hammers: 0, scrolls: 0 });
    const boss = grantMapMaterials({ level: 1 }, { isBoss: true }, { rand: never, now: 0 });
    expect(boss.hammers).toBeGreaterThanOrEqual(4);
    expect(boss.scrolls).toBeGreaterThanOrEqual(2);
  });

  it("الكمية تكبر مع مستوى اللاعب", () => {
    const low = grantMapMaterials({ level: 1 }, { isBoss: true }, { rand: always, now: 0 });
    const high = grantMapMaterials({ level: 100 }, { isBoss: true }, { rand: always, now: 0 });
    expect(high.hammers).toBeGreaterThan(low.hammers);
  });

  it("سقف يومي للخريطة، ويتجدد في اليوم التالي", () => {
    const p = { level: 1 };
    let total = 0;
    for (let i = 0; i < 500; i++) total += grantMapMaterials(p, { isBoss: true }, { rand: always, now: 0 }).hammers;
    expect(total).toBe(DAILY_CAP.map.hammers);
    const next = grantMapMaterials(p, { isBoss: true }, { rand: always, now: 86400000 });
    expect(next.hammers).toBeGreaterThan(0);
  });

  it("قتلى الأنماط تُسقط مطارق عبر pve_kills وتعود في granted", () => {
    const store = new Map([["u", { level: 1, hammers: 0, scrolls: 0, gems: 0 }]]);
    const mk = createModeKills({ memStore: store, rand: always, now: () => 60000 });
    const run = { mode: "horde", startedAt: 0, kills: 0 };
    const r = mk.record("u", run, "horde", 10);
    expect(r.granted.hammers).toBe(10);
    expect(store.get("u").hammers).toBe(10);
    expect(grantModeMaterials(store.get("u"), 1000, { rand: always, now: 60000 }).hammers).toBe(DAILY_CAP.mode.hammers - 10);
  });

  it("صيد يوم نشط (3 قتلى/دقيقة لساعتين) يغطي ترقية مبنى في الأطلال والجبل", () => {
    const p = { level: 20 };
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let h = 0;
    for (let i = 0; i < 360; i++) h += grantMapMaterials(p, { isBoss: false }, { rand, now: 0 }).hammers;
    const mountainB1 = villages.find((v) => v.id === "mountain").buildings.find((b) => b.id === "b1").upgradeCost.hammers;
    expect(h).toBeGreaterThanOrEqual(mountainB1);
  });
});

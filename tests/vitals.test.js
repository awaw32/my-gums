// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { choosePower } from "../js/ui/power-pick.js";
import { WorldMap } from "../js/world.js";
import { GameEconomy } from "../js/economy.js";
import { GameArmy } from "../js/army.js";
import { InventoryManager } from "../js/inventory.js";
import { LoadoutManager } from "../js/loadout-manager.js";
import { computePlayerMaxHp } from "../js/combat-engine.js";
import { applyMonsterAttacks } from "../js/map-events.js";
import { getBuildingEffects } from "../server/db/buildings.js";
import { computePlayerStats } from "../server/logic/formulas.js";
import {
  syncVitals, heroMaxHp, hitBasis, capOpenHit, healHero, healSquad, healAmount, canHeal, regenVitals, starve,
  soldierHpScale, heroDodges, shownHp, OPEN_MONSTER_MAX_HIT,
} from "../js/vitals.js";

globalThis.Image ??= class { set src(_) { /* لا صور */ } };
globalThis.ImageResolver ??= { src: () => "" };

function world({ level = 1, unit = 1, train = 1, yard = 1, barracks = 0, hero = 1, prestige = 0 } = {}) {
  const e = new GameEconomy();
  e.level = level; e.armyYardLevel = yard; e.buildings = { troopBarracks: barracks };
  const w = new WorldMap(e, "me", "", new GameArmy(e));
  w.army.unitLevel = unit; w.army.trainingLevel = train;
  w._hero = { level: hero, defense: 0 };
  w._prestige = { level: prestige };
  w._sendWS = () => {};
  w.enterWorldMap = () => {};
  w.MAP_OBSTACLES = [];
  w.leader.x = 300; w.leader.y = 300; // خارج الواحة
  w.initArmyUnits(8);
  syncVitals(w);
  return w;
}
const hit = (w, m) => { w.monsters = [m]; m.attackCD = 0; w._monsterAI(0.05, false); };

describe("❤️ دم البطل مع الترقيات", () => {
  it("كل ترقية ترفع دم البطل في العالم المفتوح فورًا", () => {
    const w = world();
    for (const up of [() => w.economy.level++, () => w.army.unitLevel++, () => w.army.trainingLevel++,
      () => w.economy.armyYardLevel++, () => w._hero.level++, () => w._prestige.level++]) {
      const before = w.leader.maxHp;
      up();
      w.updateLeader(0.05);
      expect(w.leader.maxHp).toBeGreaterThan(before);
    }
  });

  it("الترقية تحفظ نسبة الدم ولا تشفي الجريح", () => {
    const w = world();
    w.leader.hp = w.leader.maxHp / 2;
    w.economy.level = 40;
    syncVitals(w);
    expect(w.leader.hp / w.leader.maxHp).toBeCloseTo(0.5);
  });

  it("صحة الجوال والخادم متطابقة", () => {
    const o = { level: 37, unitLevel: 20, trainingLevel: 9, prestigeLevel: 2, armyYardLevel: 6, hero: { level: 14 }, buildings: { troopBarracks: 7 } };
    const s = computePlayerStats({ ...o, army_power: 5000 });
    expect(s.heroMaxHp).toBe(computePlayerMaxHp({ playerLevel: 37, unitLevel: 20, trainingLevel: 9, prestigeLevel: 2, armyYardLevel: 6, heroLevel: 14 }));
    expect(s.maxHp - s.heroMaxHp).toBe(getBuildingEffects("troopBarracks", 7).hpBonus); // جيش الثكنات في PvP فقط
  });

  it("الأنماط الثلاثة تأخذ دم التطوير ×2، والعودة تعيد دم العالم المفتوح", () => {
    for (const mode of ["horde", "cave", "extraction"]) {
      const w = world({ level: 20, unit: 10, hero: 8 });
      const open = w.leader.maxHp;
      w.switchToMode(mode);
      expect(w.leader.maxHp).toBe(open * 2);
      expect(w.leader.hp).toBe(w.leader.maxHp);
      w.leader.hp = 10;
      w.exitCurrentMode();
      syncVitals(w);
      expect(w.leader.maxHp).toBe(open);
      expect(w.leader.hp).toBe(open);
    }
  });

  it("المعركة الملكية متكافئة: 120 وجنود بلا ترقيات، ثم يعود دم التطوير", () => {
    const w = world({ level: 50, unit: 40, train: 15, barracks: 10, hero: 20 });
    const open = w.leader.maxHp, soldier = w.armyUnits[0].maxHp;
    w.initBR(2000, 600); w.startBRMatch();
    w.updateLeader(0.05);
    expect([w.leader.maxHp, w.armyUnits[0].maxHp]).toEqual([120, 40]);
    expect(canHeal(w)).toBe(false);
    w.mode = "campaign";
    syncVitals(w);
    expect([w.leader.maxHp, w.armyUnits[0].maxHp]).toEqual([open, soldier]);
  });
});

describe("🪖 دم الجنود", () => {
  it("مستوى الجنود والتدريب والثكنات يزيدون دمهم", () => {
    const w = world();
    expect(w.armyUnits[0].maxHp).toBe(40);
    w.army.unitLevel = 11; w.army.trainingLevel = 5; w.economy.buildings.troopBarracks = 4;
    syncVitals(w);
    expect(w.armyUnits[0].maxHp).toBe(Math.round(40 * soldierHpScale({ unitLevel: 11, trainingLevel: 5, barracks: 4 })));
    expect(w.armyUnits[0].maxHp).toBe(72);
    expect(w.armyUnits[0].hp).toBe(72);
  });

  it("الهجوم الشامل يصيب الجنود، ودفاع الترقيات يحميهم", () => {
    const w = world();
    w._aoeDamageAll(50, null);
    expect(w.armyUnits[0].hp).toBe(25);
    const s = world();
    s.armyUnits[0].defBonus = 100;
    s._aoeDamageAll(50, null);
    expect(s.armyUnits[0].hp).toBe(32.5);
  });
});

describe("🐺 الضربات", () => {
  it("تابع مستدعى بلا قدرة يضرب فعلًا", () => {
    const w = world();
    w.armyUnits = [];
    const m = w.createMonster("x", 310, 300);
    m.ability = null;
    hit(w, m);
    expect(w.leader.hp).toBeLessThan(w.leader.maxHp);
  });

  it("السم يخصم ضرره المكتوب", () => {
    const w = world();
    const hp = w.leader.hp;
    w._poisonEffects = [{ target: w.leader, dps: 5, duration: 3, timer: 3 }];
    for (let i = 0; i < 70; i++) w._updatePoisonEffects(0.05);
    expect(hp - w.leader.hp).toBeGreaterThan(14);
    expect(hp - w.leader.hp).toBeLessThan(16);
  });

  it("لا موت من ضربة واحدة في العالم المفتوح", () => {
    const w = world();
    expect(capOpenHit(w, {}, 9999)).toBe(Math.ceil(w.leader.maxHp * OPEN_MONSTER_MAX_HIT));
    w.netSync = { username: "me" };
    w.armyUnits = [];
    w.monsters = [{ id: 1, x: 310, y: 300, alive: true, isMapBoss: true, isBoss: true, radius: 20 }];
    applyMonsterAttacks(w, [[1, 5000, ["me"], "slam", 200]]);
    expect(w.leader.hp).toBeGreaterThan(w.leader.maxHp * 0.6);
  });

  it("الدرع والتدريب في الأنماط يزيدان عدد الضربات المحتملة", () => {
    const hits = (o) => { const w = world({ level: 30, ...o }); w.switchToMode("horde"); return w.leader.maxHp / hitBasis(w); };
    expect(hits({ unit: 28, train: 10, yard: 5, hero: 16 })).toBeGreaterThan(hits({}) * 1.3);
  });

  it("بحث التفادي يعمل بنسبته ولا يعمل في المعركة الملكية", () => {
    const w = { economy: { researchDodge: 20 } };
    expect([heroDodges(w, () => 0.19), heroDodges(w, () => 0.21)]).toEqual([true, false]);
    expect(heroDodges({ ...w, mode: "battle_royale" }, () => 0)).toBe(false);
  });
});

describe("💚 العلاج والدفاع", () => {
  it("العلاج يكبر مع الدم ولا يُهدر على دم كامل أو بطل ساقط", () => {
    expect([healAmount(133, 30), healAmount(240, 30), healAmount(960, 30)]).toEqual([30, 30, 120]);
    const w = world();
    expect(healHero(w, 50)).toBe(0);
    w.leader.hp = 1; w._teamDown = {};
    expect(healHero(w, 50)).toBe(0);
    w._teamDown = null;
    expect(healHero(w, 50)).toBe(50);
    w.leader.hp = 0;
    expect(healHero(w, 50)).toBe(0); // الجرعة لا تُحيي ميتًا
  });

  it("الاستراحة تشفي الجنود الأحياء ولا تعيد الموتى ولا ترفع ساقط الحشد", () => {
    const w = world();
    w.leader.hp = 50; w.armyUnits[0].hp = 10; w.armyUnits[1].hp = 0;
    healSquad(w, 0.1);
    expect([w.armyUnits[0].hp, w.armyUnits[1].hp]).toEqual([14, 0]);
    expect(w.leader.hp).toBe(63);
    w._activeMode = { _coopDown: true };
    w.leader.hp = 1;
    healSquad(w, 0.3);
    expect(w.leader.hp).toBe(1);
  });

  it("درع الشنطة يبقى طوال النمط ويزول بعده", () => {
    const w = world();
    const inv = new InventoryManager(w.economy);
    inv.items.desert_shield = { count: 1, level: 1 };
    const lm = new LoadoutManager(w.economy, inv, w.army);
    lm.setMode("extraction");
    lm.equippedItems = ["desert_shield"];
    w.switchToMode("extraction");
    lm._applyItemEffects(w);
    for (let i = 0; i < 5; i++) w.updateLeader(0.05);
    expect(w.leader.upgradeDef).toBeGreaterThanOrEqual(20);
    w.exitCurrentMode();
    w.updateLeader(0.05);
    expect(w.leader.upgradeDef).toBe(0);
  });

  it("الواحة تشفي بسرعة وخارجها ببطء", () => {
    const w = world();
    w.leader.hp = 50;
    regenVitals(w, 1);
    expect(w.leader.hp).toBeLessThan(51);
    w.leader.x = w.W / 2; w.leader.y = w.H / 2;
    regenVitals(w, 10);
    expect(w.leader.hp).toBeGreaterThan(95);
  });

  it("الجوع يُضعف البطل ولا يقتله، ونصف نقطة دم حيّ لا ميت", () => {
    const w = world();
    w.leader.hp = 1.2;
    for (let i = 0; i < 5; i++) starve(w);
    expect(w.leader.hp).toBe(1);
    expect([shownHp({ hp: 0.4 }), shownHp({ hp: 0 })]).toEqual([1, 0]);
  });
});

describe("🔦 الكهف", () => {
  it("قتل آخر وحش بالضرب الفعلي يفتح الطابق التالي بدم كامل", () => {
    const w = world();
    w.switchToMode("cave");
    w.leader.hp = 60;
    for (const m of [...w.monsters]) { m.ability = null; w.damageMonster(m, 1e9); }
    for (let i = 0; i < 40; i++) w._activeMode.update(0.05);
    expect(w._activeMode._caveDepth).toBe(1); // ينتظر اختيار قوة من ثلاث
    choosePower(w._activeMode, 0);
    expect(w._activeMode._caveDepth).toBe(2);
    expect(w.leader.hp).toBe(heroMaxHp(w));
  });
});

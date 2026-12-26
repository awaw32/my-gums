// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { WorldMap } from "../js/world.js";
import { GameEconomy } from "../js/economy.js";
import { GameArmy } from "../js/army.js";
import { GameHero } from "../js/hero.js";
import { InventoryManager } from "../js/inventory.js";
import { LoadoutManager } from "../js/loadout-manager.js";
import { PrestigeManager } from "../js/prestige.js";
import { computePlayerDamage, monsterHitBasis, openMonsterHits, typicalPower, PRESTIGE_PVE_MULT } from "../js/combat-engine.js";
import { heroHit, heroPveDamage, heroBuffMult, armyBuffMult, soldierHit, heroMonsterBasis, POWER_STRIKE_MULT, RALLY_MULT } from "../js/damage.js";
import { fitWorldMonster } from "../js/map-events.js";
import { applyMonsterPositions } from "../js/monster-sync.js";
import { getBossForVillage } from "../js/enemies.js";
import formulas from "../server/logic/formulas.js";
import mc from "../server/logic/monsterCombat.js";
import { positionsMessage } from "../server/logic/monsterSync.js";

globalThis.Image ??= class { set src(_) { /* لا صور */ } };
globalThis.ImageResolver ??= { src: () => "" };

function world({ level = 1, unit = 1, train = 1, power = typicalPower(level), prestige = 0, weapon = "w1", stars = 1 } = {}) {
  const e = new GameEconomy();
  e.level = level;
  Object.defineProperty(e, "power", { get: () => power, set() {}, configurable: true });
  const w = new WorldMap(e, "me", "", new GameArmy(e));
  w.army.unitLevel = unit; w.army.trainingLevel = train;
  w.army.weapons = [{ id: weapon, level: stars, owned: true }];
  w._equippedWeapon = weapon;
  w._hero = new GameHero();
  w._prestige = { level: prestige };
  w._sendWS = () => {};
  w.enterWorldMap = () => {};
  w.MAP_OBSTACLES = [];
  w.leader.x = 300; w.leader.y = 300;
  w.initArmyUnits(8);
  return w;
}
const target = (o = {}) => ({ id: "t", x: 310, y: 300, radius: 14, hp: 1e12, maxHp: 1e12, alive: true, damage: 1, ...o });
/** ضرر ضربة بلا حظ: Math.random = 0.99 يمنع الحرجة والقدرات */
function strike(w) {
  const real = Math.random; Math.random = () => 0.99;
  try { const m = target(); w.monsters = [m]; w._leaderStrike(m); return m.maxHp - m.hp; } finally { Math.random = real; }
}

describe("⚔️ ضربة البطل", () => {
  it("الجوال والخادم يحسبان الضربة نفسها ومقياس الوحوش نفسه", () => {
    for (const [level, power, unit, prestige, id, stars] of [[1, 5700, 1, 0, "w1", 1], [30, 60000, 20, 2, "w4", 3], [60, 155000, 60, 5, "w6", 5]]) {
      const c = computePlayerDamage({ equippedWeapon: id, weapons: [{ id, level: stars }], playerLevel: level, unitLevel: unit, prestigeLevel: prestige, armyPower: power, upgradeTree: { getEffect: () => 185 } });
      const s = formulas.computePlayerStats({ level, army_power: power, unitLevel: unit, prestigeLevel: prestige, equippedWeapon: id, weapons: [{ id, level: stars }], upgrades: { army: 4 } });
      expect(s.totalDamage).toBe(c.totalDamage);
      expect(s.monsterBasis).toBeCloseTo(monsterHitBasis({ ...c, prestigeLevel: prestige, level }), 6);
      expect(s.pveMult).toBe(PRESTIGE_PVE_MULT[prestige]);
    }
    for (const l of [1, 20, 60]) for (const b of [true, false]) expect(formulas.openMonsterHits(l, b)).toBe(openMonsterHits(l, b));
  });

  it("أقوى سلاح يزيد الضربة بوضوح عند كل مستوى قوة، والمبتدئ لا يتغير عليه شيء", () => {
    for (const level of [1, 30, 90]) {
      const gain = heroHit(world({ level, weapon: "w6", stars: 5 })).totalDamage / heroHit(world({ level, weapon: "", stars: 0 })).totalDamage;
      expect(gain).toBeGreaterThan(1.2);
    }
    const { totalDamage, coreDamage } = heroHit(world());
    expect(totalDamage - coreDamage).toBeLessThanOrEqual(7);
  });

  it("مضاعف الميلاد مطابق لما تعرضه شاشته ويصل للضربة، ولا يعمل في الملكية", () => {
    const pm = new PrestigeManager(new GameEconomy(), {}, { weapons: [] });
    for (let l = 1; l <= 5; l++) expect(PRESTIGE_PVE_MULT[l]).toBe(pm.getBonusForLevel(l).dmgMult);
    const w = world({ level: 20, prestige: 2 });
    expect(strike(w) / heroHit(w).totalDamage).toBeCloseTo(2, 2);
    w.mode = "battle_royale";
    expect(heroPveDamage(w)).toBe(heroHit(w).totalDamage);
  });
});

describe("🗡️ ما يزيد الضرر مؤقتًا", () => {
  const bag = (w, id) => { const inv = new InventoryManager(w.economy); inv.items[id] = { count: 2, level: 1 }; return inv; };

  it("السيفان والخوذة يزيدان الضرر فعلًا ثم ينتهيان", () => {
    for (const [id, pct] of [["fire_sword", 1.4], ["iron_sword", 1.6]]) {
      const w = world(); const before = strike(w);
      expect(bag(w, id).useItem(id, w)).toBe(true);
      w.updateLeader(0.05); // إعادة حساب البونصات كل إطار كانت تمحوه
      expect(strike(w) / before).toBeCloseTo(pct, 1);
      w._gearBuffs[id].until = 0;
      expect(strike(w)).toBe(before);
    }
    const w = world(); const before = soldierHit(w, w.armyUnits[0]);
    bag(w, "power_helmet").useItem("power_helmet", w);
    w.updateLeader(0.05);
    expect(soldierHit(w, w.armyUnits[0]) / before).toBeCloseTo(1.3);
  });

  it("المعركة الملكية: لا يعمل العتاد ولا يُستهلك", () => {
    const w = world(); w.mode = "battle_royale";
    const inv = bag(w, "fire_sword");
    expect(inv.useItem("fire_sword", w)).toBe(false);
    expect(inv.items.fire_sword.count).toBe(2);
  });

  it("عتاد الشنطة المجهز يعمل طوال النمط فقط", () => {
    const w = world();
    const inv = bag(w, "iron_sword");
    const lm = new LoadoutManager(w.economy, inv, w.army);
    lm.bagLevel = 5; lm.setMode("horde"); lm.equippedItems.push("iron_sword");
    lm.applyToWorld(w, "horde");
    expect(heroBuffMult(w)).toBe(1);
    w._activeMode = {};
    expect(heroBuffMult(w)).toBeCloseTo(1.6);
  });

  it("«ضربة قوية» و«نداء الحرب» تعملان ثم تنتهيان، ولا ترفعان رقم القوة", () => {
    const w = world(); const h = w._hero;
    for (let i = 0; i < 60 && h.level < 20; i++) h.addXp(h.xpToNext);
    const pow = h.powerContribution;
    h.useAbility("powerStrike"); h.useAbility("rally");
    expect(heroBuffMult(w)).toBeCloseTo(POWER_STRIKE_MULT);
    expect(armyBuffMult(w)).toBeCloseTo(RALLY_MULT);
    expect(h.powerContribution).toBe(pow);
    h.tick(8.1); expect(heroBuffMult(w)).toBe(1); // كانت تبقى مفعّلة للأبد
    h.tick(2); expect(armyBuffMult(w)).toBe(1);
  });
});

describe("🪖 ضرر الجنود", () => {
  it("يكبر مع القوة ومستوى الجنود والتدريب", () => {
    const hit = (o) => { const w = world(o); return soldierHit(w, w.armyUnits[0]); };
    expect(hit({ level: 60 })).toBeGreaterThan(hit({ level: 1 }) * 10);
    expect(hit({ level: 30, unit: 30 })).toBeGreaterThan(hit({ level: 30 }) * 1.25);
    expect(hit({ level: 30, train: 20 })).toBeGreaterThan(hit({ level: 30 }) * 1.25);
  });

  it("الجيش كاملًا بكل زياداته تحت نصيبه في سقف الخادم", () => {
    const w = world({ level: 60, unit: 100, train: 20, weapon: "w6", stars: 5 });
    const { totalDamage } = heroHit(w);
    const cap = mc.dpsCapFromStats({ totalDamage, critMultiplier: 1 }, 60);
    let dps = 0;
    for (const u of w.armyUnits) dps += soldierHit(w, u) * 1.8 * RALLY_MULT / (u.cd || 0.6);
    expect(dps).toBeLessThan(cap);
  });
});

describe("🐺 صحة الوحوش", () => {
  it("كل تطوير يقلل الضربات ولا يجعلها ضربة واحدة عند المستوى المعتاد", () => {
    const hits = (w) => heroMonsterBasis(w) * 4 / heroPveDamage(w);
    const plain = hits(world({ level: 40, weapon: "w1" }));
    expect(hits(world({ level: 40, weapon: "w6", stars: 5 }))).toBeLessThan(plain);
    expect(hits(world({ level: 40, weapon: "w1", power: typicalPower(40) * 3 }))).toBeLessThan(plain);
    expect(hits(world({ level: 40, weapon: "w6", stars: 5 }))).toBeGreaterThan(2);
  });

  it("زعيم القصة لا يموت من أول ضربة", () => {
    const w = world();
    expect(w.createMonster("c_boss", 0, 0, getBossForVillage("wadi")).hp).toBeGreaterThan(heroPveDamage(w) * 6);
  });

  it("مرحلة الزعيم تُفعّل مرة واحدة ولا يتضاعف ضرره مع كل ضربة", () => {
    const w = world();
    const b = w.createMonster("c_boss", 320, 300, getBossForVillage("wadi"));
    w.monsters = [b];
    b.hp = b.maxHp * 0.5;
    w._checkBossPhase(b); const once = b.damage;
    w._checkBossPhase(b); w._checkBossPhase(b);
    expect(b.damage).toBe(once);
  });

  it("وحش العالم يُضبط على من بدأ القتال، ولا يُعاد ضبطه وسط القتال", () => {
    const m = { alive: true, hp: 35, maxHp: 35 };
    expect(mc.fitMonster(m, 582, 2)).toBe(true);
    expect(m.hp).toBe(1164);
    mc.applyDamage(m, "a", 100);
    expect(mc.fitMonster(m, 15000, 4)).toBe(false);
    expect(positionsMessage([{ id: 1, x: 0, y: 0, ...m }]).p[0][5]).toBe(1164);
    expect(mc.fitMonster({ alive: true, hp: 9, maxHp: 9, isMapBoss: true }, 582, 2)).toBe(false);
  });

  it("الجوال لا يقبل صحة الخادم القديمة قبل أن يصله الضبط، فلا يموت الوحش عنده", () => {
    const w = world();
    w.netSync = { isConnected: true, username: "me" };
    const m = target({ id: 3, hp: 35, maxHp: 35, _srv: true });
    w.monsters = [m];
    const now = performance.now();
    expect(fitWorldMonster(w, m, now)).toBe(true);
    const max = m.maxHp;
    m.hp -= 500; m._selfHitAt = now;
    applyMonsterPositions(w, [[3, 310, 300, 35, 1]], 0, now + 50);
    expect(m.hp).toBe(max - 500);
    applyMonsterPositions(w, [[3, 310, 300, max - 480, 1, max]], 0, now + 100);
    expect(m.hp).toBe(max - 500);
    expect(m.maxHp).toBe(max);
    applyMonsterPositions(w, [[3, 310, 300, 200, 1, max]], 0, now + 2000);
    expect(m.hp).toBe(200);
  });
});

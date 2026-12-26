/**
 * ⚔️ محاكي قوة الأسلحة: ضربة البطل الحقيقية (WorldMap._leaderStrike) على وحوش بصحة
 * كل وضع، مع سقف ضرر الخادم الحقيقي. يقيس زمن إسقاط وحش واحد وثلاثة متقاربين.
 *
 *   node scripts/weapon-sim.mjs                          الأرقام الحالية
 *   node scripts/weapon-sim.mjs --set=w4:1,w6:1          تجربة فرص أخرى (1 = مع كل ضربة)، و w5:0.3:1.2 تغيّر المضاعف أيضًا
 *   node scripts/weapon-sim.mjs --level=25 --stars=3 --power=40000
 *
 * لا يحسب ضرر الجيش ولا الضربة القاضية ولا الوقت الذي يمشيه القريب بين الأهداف.
 */
import { createRequire } from "module";
import { JSDOM } from "jsdom";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const RUNS = Number(arg("runs", 400));
const LEVEL = Number(arg("level", 20)), STARS = Number(arg("stars", 2)), POWER = Number(arg("power", 30000));

let T = 1_700_000_000_000;
Date.now = () => T;
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
for (const k of ["window", "document", "localStorage", "HTMLElement"]) globalThis[k] = k === "window" ? dom.window : dom.window[k];
globalThis.requestAnimationFrame = () => 0;
globalThis.Image = class { set src(_) { /* لا صور في المحاكي */ } };
globalThis.ImageResolver = { src: () => "" };
let seed = 1;
Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

const require = createRequire(import.meta.url);
const { computePlayerStats } = require("../server/logic/formulas.js");
const { createDamageLedger, dpsCapFromStats } = require("../server/logic/monsterCombat.js");
const { modeMonsterHp } = require("../server/logic/modeMonsters.js");
const { WEAPON_DEFS } = require("../server/db/databaseHelper.js");
const { WEAPON_ABILITIES } = await import("../js/combat/weapon-abilities.js");
const { bowZoneFor } = await import("../js/combat/bow-zone.js");
const { getEnemyForLevel, calculateEnemyPower } = await import("../js/enemies.js");
const { WorldMap } = await import("../js/world.js");
const { GameEconomy } = await import("../js/economy.js");
const { GameArmy } = await import("../js/army.js");

for (const pair of arg("set", "").split(",").filter(Boolean)) {
  const [id, c, mult] = pair.split(":");
  WEAPON_ABILITIES[id].active.chance = Number(c);
  if (mult) WEAPON_ABILITIES[id].active.multiplier = Number(mult);
}

function clearTime(weapon, hp, count) {
  const player = { level: LEVEL, army_power: POWER, unitLevel: 1, equippedWeapon: weapon, weapons: [{ id: weapon, level: STARS }] };
  const stats = computePlayerStats(player);
  const w = new WorldMap(new GameEconomy(), "me", "", new GameArmy(new GameEconomy()));
  w.economy.level = LEVEL;
  Object.defineProperty(w.economy, "power", { get: () => POWER, set() {} });
  w.army.weapons = player.weapons;
  w._equippedWeapon = weapon;
  const h = w.leader, zone = bowZoneFor(weapon, STARS);
  let sec = 0;
  for (let i = 0; i < RUNS; i++) {
    const ledger = createDamageLedger({ getCap: () => dpsCapFromStats(stats, LEVEL), now: () => T });
    w.monsters = Array.from({ length: count }, (_, k) => ({ id: k, x: h.x + 20 + k * 12, y: h.y + k * 14, radius: 14, hp, maxHp: hp, alive: true, _aggroTimer: 9 }));
    w.damageMonster = (m, dmg) => {
      if (!m.alive) return;
      m.hp -= ledger.take("me", Math.min(dmg, m.hp));
      if (m.hp <= 0) m.alive = false;
    };
    const start = T;
    for (;;) {
      const target = w.monsters.find((m) => m.alive);
      if (!target) break;
      h.hp = h.maxHp; // بلا غضب: نقارن السلاح وحده
      if (zone) w._bowVolley(zone, target); else w._leaderStrike(target);
      w.worldFx.length = 0;
      if (w.monsters.some((m) => m.alive)) T += h.attackInterval * 1000;
    }
    sec += (T - start) / 1000 + h.attackInterval;
    T += 60_000;
  }
  return sec / RUNS;
}

const dmgOf = (id) => computePlayerStats({ level: LEVEL, army_power: POWER, unitLevel: 1, equippedWeapon: id, weapons: [{ id, level: STARS }] }).totalDamage;
const wild = calculateEnemyPower(getEnemyForLevel(LEVEL), LEVEL).hp;
console.log(`المستوى ${LEVEL} · ${STARS}⭐ · قوة ${POWER} · وحش العالم المفتوح ${wild} صحة · الزمن بالثواني`);
for (const { id, name, cashPrice } of WEAPON_DEFS) {
  const mode = modeMonsterHp(wild, LEVEL, dmgOf(id)), boss = modeMonsterHp(wild, LEVEL, dmgOf(id), true);
  const f = (hp, n) => clearTime(id, hp, n).toFixed(1).padStart(5);
  console.log(`${id} ${name.padEnd(11)} ${String(cashPrice).padStart(6)}  عالم ${f(wild, 1)} · غارة/حشد وحش ${f(mode, 1)} ثلاثة ${f(mode, 3)} · زعيم ${f(boss, 1)}`);
}
process.exit(0); // وحدات الخادم تُبقي مؤقتات قاعدة البيانات

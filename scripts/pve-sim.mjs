/**
 * 🌊🕯️ محاكي الحشد الفردي والكهف: كود اللعبة الحقيقي بزمن مُسرَّع ولاعب آلي، لقياس
 * إلى أي موجة أو طابق يصل اللاعب حسب مستواه، ومع قوى «اختر قوة من ثلاث» أو بدونها.
 *
 *   node scripts/pve-sim.mjs --mode=horde --runs=20
 *   node scripts/pve-sim.mjs --mode=cave --powers=off,random,smart
 *
 * play: kite (يبتعد لحظات بعد كل 12% يخسرها من دمه ثم يعود، كلاعب منتبه) · stand (يقف ويضرب)
 * powers: off (بلا قوى) · random (يختار عشوائيًا) · smart (يفضّل الأنفع للبقاء وما يرفع قوة عنده)
 */
import { JSDOM } from "jsdom";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const RUNS = Number(arg("runs", 20));
const MODES = arg("mode", "horde,cave").split(",");
const POWERS = arg("powers", "off,random,smart").split(",");
const KITE = arg("play", "kite") === "kite";
const ONLY = arg("profile", "");

let T = 1_700_000_000_000;
Date.now = () => T;
const dom = new JSDOM("<!doctype html><body></body>", { url: "http://localhost/" });
for (const k of ["window", "document", "localStorage", "HTMLElement"]) globalThis[k] = k === "window" ? dom.window : dom.window[k];
globalThis.requestAnimationFrame = () => 0;
globalThis.Image = class { set src(_) { /* لا صور في المحاكي */ } };
globalThis.ImageResolver = { src: () => "" };
performance.now = () => T - 1_699_999_000_000;
let seed = 1;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
Math.random = rand;

const { WorldMap } = await import("../js/world.js");
const { GameEconomy } = await import("../js/economy.js");
const { GameArmy } = await import("../js/army.js");
const { updateWeaponUlt, castWeaponUlt, ultBlock, inUltArea, currentUlt } = await import("../js/combat/weapon-ult.js");
const { initCollisionGrid, computePath } = await import("../js/pathfinding.js");
const { rankOf } = await import("../js/modes/run-powers.js");
const { choosePower } = await import("../js/ui/power-pick.js");

const PROFILES = [
  { id: "L5 سيف 2⭐", level: 5, w: "w1", stars: 2, unit: 2, power: 8000 },
  { id: "L15 رمح 3⭐", level: 15, w: "w3", stars: 3, unit: 6, power: 22000 },
  { id: "L30 قوس 3⭐", level: 30, w: "w2", stars: 3, unit: 10, power: 50000 },
  { id: "L60 فأس 5⭐", level: 60, w: "w6", stars: 5, unit: 20, power: 150000 },
];

/** أثر كل قوة على البقاء كما يقدّره لاعب جيد (الأعلى أولًا) */
const SMART = { genie: 9, blood: 8, storm: 7, shield: 7, haste: 6, fist: 6, heart: 6, fire: 5, cactus: 5, banner: 5, horn: 4, falcon: 4, gazelle: 3, zeal: 3, pouch: 0 };

function choose(w, mode, style) {
  const o = mode.powers.offer;
  if (style === "random") return choosePower(mode, Math.floor(rand() * o.length));
  const score = (id) => SMART[id] + rankOf(mode.powers, id) * 1.5;
  return choosePower(mode, o.reduce((best, id, i) => (score(id) > score(o[best]) ? i : best), 0));
}

function play(pf, modeName, style, s) {
  seed = (s * 7919 + 17) >>> 0;
  document.body.innerHTML = "";
  const eco = new GameEconomy();
  const w = new WorldMap(eco, "me", "", new GameArmy(eco));
  w.username = "me";
  w.economy.level = pf.level;
  Object.defineProperty(w.economy, "power", { get: () => pf.power, set() {}, configurable: true });
  w.army.unitLevel = pf.unit;
  w.army.weapons = [{ id: pf.w, level: pf.stars }];
  w._equippedWeapon = pf.w;
  w._weaponStarLevel = pf.stars;
  w.enterWorldMap = () => {};
  w._sendWS = () => {};
  w.netSync = null;
  w.switchToMode(modeName);
  initCollisionGrid(w.W, w.H);
  const mode = w._activeMode;
  if (style === "off") mode.powers = null;
  const start = T;
  const dt = 0.05;
  let think = 0, retreat = 0, hpMark = w.leader.hp;
  const over = () => (modeName === "horde" ? mode._hordeOver : !mode._caveActive || mode._caveVictoryAchieved);
  const goto = (x, y) => { w.leader.fighting = null; w.leader.path = computePath(w.leader.x, w.leader.y, x, y); w.leader.pathIdx = 0; };
  while (!over() && T - start < 3_000_000) {
    T += 50;
    w.updateLeader(dt); w.updateArmy(dt); w.updateMonstersAI(dt);
    w._updateWeaponEffects(dt);
    updateWeaponUlt(w, dt); w.updateFx(dt); w._updatePoisonEffects(dt);
    w._updateComboTimer(dt);
    w.checkWipe();
    if (over()) break;
    mode.update(dt);
    w.worldFx.length = 0;
    if (mode.powers?.offer) choose(w, mode, style);
    think -= dt;
    if (think > 0) continue;
    think = 0.35;
    const l = w.leader;
    const alive = w.monsters.filter((x) => x.alive).map((x) => ({ x, d: Math.hypot(x.x - l.x, x.y - l.y) })).sort((a, b) => a.d - b.d);
    if (ultBlock(w, T) === null && alive.some(({ x }) => inUltArea(currentUlt(w), l.x, l.y, x))) castWeaponUlt(w, T);
    if (KITE && alive[0] && (retreat > 0 || (hpMark - l.hp > l.maxHp * 0.12 && alive[0].d < 130))) {
      if (retreat <= 0) retreat = 1.6;
      retreat -= 0.35;
      hpMark = l.hp;
      // يدور حول وسط الساحة مبتعدًا عن مركز المهاجمين
      const near = alive.slice(0, 5);
      const cx = near.reduce((a, n) => a + n.x.x, 0) / near.length, cy = near.reduce((a, n) => a + n.x.y, 0) / near.length;
      const a = Math.atan2(l.y - cy, l.x - cx) + 0.5;
      goto(Math.max(120, Math.min(w.W - 120, l.x + Math.cos(a) * 260)), Math.max(120, Math.min(w.H - 120, l.y + Math.sin(a) * 260)));
      continue;
    }
    hpMark = Math.max(hpMark, l.hp);
    if (!l.fighting?.alive && alive[0]) { if (alive[0].d < 170) w.engageMonster(alive[0].x); else goto(alive[0].x.x, alive[0].x.y); }
  }
  if (T - start >= 3_000_000) { const m = w.monsters.filter((x) => x.alive); STUCK.push({ pf: pf.id, s, n: m.length, m: m.slice(0, 2).map((x) => [x.name, x.x | 0, x.y | 0, x.hp | 0, x._phaseTimer]), l: [w.leader.x | 0, w.leader.y | 0, w.leader.hp | 0, !!w.leader.fighting] }); }
  const reached = modeName === "horde" ? mode._wave : mode._caveDepth;
  const won = w.leader.hp > 0 && (modeName === "horde" ? reached >= mode._maxWave : mode._caveVictoryAchieved);
  return { reached, won, sec: (T - start) / 1000 };
}

const STUCK = [];
const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
for (const m of MODES) for (const style of POWERS) {
  console.log(`\n== ${m} · powers=${style} ==`);
  for (const pf of PROFILES.filter((p) => p.id.includes(ONLY))) {
    const rows = [];
    for (let s = 1; s <= RUNS; s++) rows.push(play(pf, m, style, s));
    const r = rows.map((x) => x.reached).sort((a, b) => a - b);
    console.log(`${pf.id.padEnd(14)} وصل ${avg(r).toFixed(1)} (${r[0]}–${r[r.length - 1]})  فوز ${Math.round(avg(rows.map((x) => +x.won)) * 100)}%  زمن الجولة ${Math.round(avg(rows.map((x) => x.sec)))}ث`);
  }
}
if (STUCK.length) console.log('جولات عالقة', JSON.stringify(STUCK));
process.exit(0);

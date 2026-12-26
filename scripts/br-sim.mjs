/**
 * 👑 محاكي المعركة الملكية: كود اللعبة الحقيقي (WorldMap في js/ والخصوم الآليون في
 * server/) بزمن مُسرَّع ولاعب آلي، لقياس الصعوبة حسب مستوى اللاعب وسلاحه.
 *
 *   node scripts/br-sim.mjs            جدول كل المستويات
 *   node scripts/br-sim.mjs --runs=100 --style=fighter
 *
 * أساليب اللعب: careful (يهرب حين ينزف ويعود) · fighter (يطارد أقرب خصم) · idle (يقف في الوسط)
 */
import { createRequire } from "module";
import { JSDOM } from "jsdom";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const RUNS = Number(arg("runs", 40));
/** أول بذرة: لتقسيم تشغيل طويل على عمليات متوازية */
const FROM = Number(arg("from", 1));
const STYLES = arg("style", "careful,fighter,idle").split(",");
const ONLY = arg("profile", "");

// ── زمن مُسرَّع وعشوائية ثابتة ──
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

const require = createRequire(import.meta.url);
const rv = require("../server/logic/brRivals.js");
const { createBrMatches } = require("../server/logic/brMatch.js");
const { createModeMonsters } = require("../server/logic/modeMonsters.js");
const { createDamageLedger, dpsCapFromStats } = require("../server/logic/monsterCombat.js");
const { createUltCaster } = require("../server/logic/weaponUlt.js");
const { computePlayerStats } = require("../server/logic/formulas.js");
const { WorldMap } = await import("../js/world.js");
const { GameEconomy } = await import("../js/economy.js");
const { GameArmy } = await import("../js/army.js");
const { applyMonsterRoster, applyMonsterPositions, applyModeKill } = await import("../js/monster-sync.js");
const { applyMonsterAttacks, flushMonsterDamage } = await import("../js/map-events.js");
const { updateWeaponUlt, castWeaponUlt, ultBlock, inUltArea, currentUlt, handleUltMessage } = await import("../js/combat/weapon-ult.js");
const { initCollisionGrid, markObstacle, computePath } = await import("../js/pathfinding.js");

// تجربة أرقام أخرى دون تعديل اللعبة: --hits=15,19 --damage=9,13
for (const [k, range] of [["hits", rv.HITS], ["damage", rv.DAMAGE]]) if (arg(k, "")) arg(k, "").split(",").forEach((v, i) => { range[i] = Number(v); });

/** لاعبون نموذجيون: المستوى، السلاح ونجومه، ووحدات الجيش */
const PROFILES = [
  { id: "L1 سيف", level: 1, w: "w1", stars: 1, unit: 1, power: 5000 },
  { id: "L5 سيف 2⭐", level: 5, w: "w1", stars: 2, unit: 2, power: 8000 },
  { id: "L10 قوس 2⭐", level: 10, w: "w2", stars: 2, unit: 4, power: 14000 },
  { id: "L15 رمح 3⭐", level: 15, w: "w3", stars: 3, unit: 6, power: 22000 },
  { id: "L25 دمشقي 3⭐", level: 25, w: "w4", stars: 3, unit: 10, power: 40000 },
  { id: "L40 قوس ناري 4⭐", level: 40, w: "w5", stars: 4, unit: 15, power: 80000 },
  { id: "L60 فأس 5⭐", level: 60, w: "w6", stars: 5, unit: 20, power: 150000 },
];

function play(pf, style, s) {
  seed = (s * 7919 + 17) >>> 0;
  const player = { username: "me", level: pf.level, army_power: pf.power, unitLevel: pf.unit, trainingLevel: 1, equippedWeapon: pf.w, weapons: [{ id: pf.w, level: pf.stars }] };
  const stats = computePlayerStats(player);
  const clients = new Map();
  const br = createBrMatches({ now: () => T });
  const w = new WorldMap(new GameEconomy(), "me", "", new GameArmy(new GameEconomy()));
  const inbox = [];
  const c = { username: "me", mode: "battle_royale", x: 0, y: 0, ws: { readyState: 1, send: (x) => inbox.push(JSON.parse(x)) } };
  clients.set("me", c);
  const m0 = { end: null, rivals: 0, hits: 0, leaderDmg: 0, by: null };
  let match;
  const mm = createModeMonsters({
    worldClients: clients, now: () => T, rand,
    statsOf: () => ({ level: pf.level, dmg: stats.totalDamage, strike: rv.strikeFactor?.(pf.w, stats) }),
    ledger: createDamageLedger({ getCap: () => dpsCapFromStats(stats, pf.level), now: () => T }),
    keyOf: () => (match && !match.ended && match.alive.has("me") ? `br:${match.id}` : null),
    brMatch: () => match,
    onKill: (inst, m, by) => {
      if (m.tag !== "rival") return;
      const r = br.eliminateRival(match.id, m.name, by);
      if (r.ok) inbox.push({ type: "br_player_eliminated", playerId: m.name, by, kills: br.killsOf("me") });
      if (r.ended) inbox.push(br.resultMsg(match));
    },
  });
  const ults = createUltCaster({
    arenaOf: () => { const inst = mm.instanceOf("me"); return inst && { monsters: inst.monsters, hit: (m, d, t) => mm.hit(c, m.id, d, t, { free: true }) }; },
    onHits: (_c, msg) => inbox.push(msg),
  });

  // ── الجوال ──
  w.netSync = { isConnected: true, username: "me" };
  w.username = "me";
  w.economy.level = pf.level;
  Object.defineProperty(w.economy, "power", { get: () => pf.power, set() {}, configurable: true });
  w.army.unitLevel = pf.unit;
  w.army.weapons = [{ id: pf.w, level: pf.stars }];
  w._equippedWeapon = pf.w;
  w._weaponStarLevel = pf.stars;
  w._sendWS = (msg) => {
    if (msg.type === "mode_mon_dmg") for (const [id, d] of msg.h) mm.hit(c, id, d, T);
    else if (msg.type === "mode_mon_killed") { const mon = mm.instanceOf("me")?.monsters.find((x) => x.id === msg.id); if (mon?.alive) mm.hit(c, msg.id, mon.hp, T); }
    else if (msg.type === "weapon_ult") ults.cast(c, { weaponId: pf.w, stars: pf.stars, heroDamage: stats.totalDamage }, T);
    else if (msg.type === "br_player_eliminated") { m0.by = msg.by; br.eliminate("me", msg.by); w.matchEnded = true; }
  };
  w.initBR(2000, 600);
  initCollisionGrid(w.W, w.H);
  for (const o of w.MAP_OBSTACLES || []) markObstacle(o.x, o.y, o.r);
  w.startBRMatch();
  c.x = w.leader.x; c.y = w.leader.y;
  match = br.start("m", ["me"], 600, rv.rivalNames(["me"], rv.BR_FILL, rand));
  w._activeBrMatchId = "m";
  const start = T;
  const dt = 0.05;
  let think = 0;
  const goto = (x, y) => { w.leader.fighting = null; w.leader.path = computePath(w.leader.x, w.leader.y, x, y); w.leader.pathIdx = 0; };
  while (!w.matchEnded && T - start < 600_000) {
    T += 50;
    ults.step(T);
    mm.step(dt, T);
    for (const msg of inbox.splice(0)) {
      if (msg.type === "mode_monsters") applyMonsterRoster(w, msg.list, msg.t, performance.now(), msg.k);
      else if (msg.type === "mode_mon_pos") applyMonsterPositions(w, msg.p, msg.t, performance.now(), msg.k);
      else if (msg.type === "mode_mon_atk") { const hp = w.leader.hp; m0.hits += applyMonsterAttacks(w, msg.a, msg.k); m0.leaderDmg += hp - w.leader.hp; }
      else if (msg.type === "mode_mon_kill") applyModeKill(w, msg.k, msg.id, msg.by);
      else if (msg.type.startsWith("weapon_ult")) handleUltMessage(w, msg);
      else w._onBrServerMessage(msg);
    }
    w.updateLeader(dt); w.updateArmy(dt); w.updateMonstersAI(dt);
    w._updateWeaponEffects(dt);
    updateWeaponUlt(w, dt); w.updateFx(dt); w.updateBR(dt);
    flushMonsterDamage(w, false, T);
    c.x = w.leader.x; c.y = w.leader.y;
    // ── قرار اللاعب كل ثلث ثانية ──
    think -= dt;
    if (think > 0 || w.matchEnded) continue;
    think = 0.35;
    const l = w.leader;
    const alive = w.monsters.filter((x) => x.alive).map((x) => ({ x, d: Math.hypot(x.x - l.x, x.y - l.y) })).sort((a, b) => a.d - b.d);
    if (ultBlock(w, T) === null && alive.some(({ x }) => inUltArea(currentUlt(w), l.x, l.y, x))) castWeaponUlt(w, T);
    const out = Math.hypot(l.x - w.zone.x, l.y - w.zone.y) > w.zone.radius - 60;
    if (out) { goto(w.zone.x + (rand() - 0.5) * 80, w.zone.y + (rand() - 0.5) * 80); continue; }
    if (style === "careful" && l.hp < 45 && alive[0]?.d < 200) {
      // يبتعد عن أقرب خصم مع البقاء داخل المنطقة
      const a = Math.atan2(l.y - alive[0].x.y, l.x - alive[0].x.x) + (rand() - 0.5);
      const px = l.x + Math.cos(a) * 220, py = l.y + Math.sin(a) * 220;
      if (Math.hypot(px - w.zone.x, py - w.zone.y) < w.zone.radius - 60) { goto(px, py); continue; }
    }
    if (style === "idle") continue;
    if (!l.fighting?.alive) {
      const r = alive.find(({ x }) => x._rival) || alive[0];
      if (r) { if (r.d < 170) w.engageMonster(r.x); else goto(r.x.x, r.x.y); }
    }
  }
  const army = w.armyUnits.filter((u) => u.hp > 0).length;
  return { win: match.winner === "me", sec: (T - start) / 1000, kills: br.killsOf("me"), army, hp: w.leader.hp, by: m0.by, left: match.rivals.size };
}

const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;
const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
for (const style of STYLES) {
  console.log(`\n== ${style} ==`);
  for (const pf of PROFILES.filter((p) => p.id.includes(ONLY))) {
    const rows = [];
    for (let s = FROM; s < FROM + RUNS; s++) rows.push(play(pf, style, s));
    const wins = rows.filter((r) => r.win), lost = rows.filter((r) => !r.win);
    const by = {};
    for (const r of lost) { const k = r.by === "zone" || r.by === "bandit" ? r.by : r.by ? "rival" : "time"; by[k] = (by[k] || 0) + 1; }
    console.log(`${pf.id.padEnd(16)} فوز ${String(Math.round((wins.length / RUNS) * 100)).padStart(3)}%  زمن الفوز ${Math.round(med(wins.map((r) => r.sec)))}ث  زمن السقوط ${Math.round(med(lost.map((r) => r.sec)))}ث  قتلى ${avg(rows.map((r) => r.kills)).toFixed(1)}  جنود باقون ${avg(rows.map((r) => r.army)).toFixed(1)}  السبب ${JSON.stringify(by)}`);
  }
}
process.exit(0);

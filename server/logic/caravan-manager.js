"use strict";

const { ENEMY_TYPES, calculateEnemyPower } = require("../data/enemies");
const { pointInSafeZone } = require("./safeZone");
const { levelScale, niceRound } = require("./rewardScale");
const { dayKey, grantBundle } = require("./retention/common");
const { moveToward, attackReach } = require("./monsterCombat");

/**
 * server/logic/caravan-manager.js
 * ============================================================================
 * 🐫 قافلة الذهب — نشاط جماعي بوجهين
 *  - تظهر كل دقيقتين (إن لم تكن هناك قافلة) وتمشي ببطء من طرف إلى طرف، يحرسها لصّان.
 *  - 🛡️ المرافقة: قطاع طرق يهاجمونها كل 18 ثانية. من بقي قربها (30 ثانية فأكثر)
 *    أو قتل اثنين من المهاجمين يأخذ جائزة المرافقة عند وصولها سالمة، بمقياس
 *    مستواه، ومكافأة ×1.25 إن رافقها معه زميل من فريقه.
 *  - 🗡️ الغزو: قتل حارسيها ينهبها (ذهب الحراس عبر مسار القتل الموثوق) وتفشل المرافقة.
 *  - إن أسقط قطاع الطرق صحتها تضيع على الجميع.
 * كل شيء على الخادم: موضعها وصحتها ومن رافقها ومن قتل، والعميل يرسم فقط.
 * ============================================================================
 */

const CARAVAN_SPAWN_INTERVAL_MS = 120000;
const CARAVAN_GOLD_TOTAL = 200;
const GUARD_ENEMY_ID = "desert_thief";
const RAIDER_ENEMY_ID = "desert_thief";
const CARAVAN_SPEED = 22; // رحلة 45–110 ثانية: وقت كافٍ ليتجمع فريق حولها
const CARAVAN_MAX_HP = 1000;
const RAID_EVERY_MS = 18000;
const RAID_FIRST_MS = 20000;
const RAIDER_SPEED = 50;
const RAIDER_HIT_EVERY_S = 2;
const RAIDER_HIT_PCT = 0.025;
const ESCORT_RADIUS = 260;
const ESCORT_MIN_MS = 30000;
const ESCORT_MIN_KILLS = 2;
const ESCORT_DAILY_REWARDS = 6;
const ESCORT_BASE_GOLD = 600;
const ESCORT_GEMS = 5;
const ESCORT_TEAM_BONUS = 1.25;
const STATE_EVERY_MS = 1000;

/** جائزة مرافقة واحدة قبل مكافأة الفريق */
function escortReward(level) {
  return { gold: niceRound(ESCORT_BASE_GOLD * levelScale(level)), gems: ESCORT_GEMS };
}

function escortEligible(rec) {
  return !!rec && ((rec.ms || 0) >= ESCORT_MIN_MS || (rec.kills || 0) >= ESCORT_MIN_KILLS);
}

function createCaravanManager(deps) {
  const {
    worldMonsters, worldClients, WORLD_W2, WORLD_H2, memStore,
    markDirty = null, safeZone = null,
    sendTo = null,
    getAverageLevel = null,
    rand = Math.random,
  } = deps;

  let activeCaravan = null;
  let spawnTimer = null;
  let raiderSeq = 0;

  function randomEdgePoint() {
    const margin = 100;
    const side = Math.floor(rand() * 4);
    if (side === 0) return { x: margin, y: 100 + rand() * (WORLD_H2 - 200) };
    if (side === 1) return { x: WORLD_W2 - margin, y: 100 + rand() * (WORLD_H2 - 200) };
    if (side === 2) return { x: 100 + rand() * (WORLD_W2 - 200), y: margin };
    return { x: 100 + rand() * (WORLD_W2 - 200), y: WORLD_H2 - margin };
  }

  function broadcastToAll(message) {
    const msg = JSON.stringify(message);
    worldClients.forEach((c) => { if (c.ws && c.ws.readyState === 1 && !c._disconnectedAt) c.ws.send(msg); });
  }

  function send(name, obj) {
    if (sendTo) { sendTo(name, obj); return; }
    const c = worldClients.get(name);
    if (c && c.ws && c.ws.readyState === 1 && !c._disconnectedAt) c.ws.send(JSON.stringify(obj));
  }

  function publicState() {
    const cv = activeCaravan;
    if (!cv) return { type: "caravan_state", active: false };
    let raiders = 0;
    let guards = 0;
    for (const m of worldMonsters) {
      if (!m.alive || m.caravanId !== cv.id) continue;
      if (m.isRaider) raiders++;
      else if (m.isCaravanGuard) guards++;
    }
    let escorts = 0;
    for (const rec of cv.escorts.values()) if (rec.near) escorts++;
    return {
      type: "caravan_state", active: true, id: cv.id,
      x: Math.round(cv.x), y: Math.round(cv.y), toX: Math.round(cv.to.x), toY: Math.round(cv.to.y),
      hp: Math.max(0, Math.round(cv.hp)), maxHp: cv.maxHp, escorts, raiders, guards,
    };
  }

  function spawnCaravan(now = Date.now()) {
    if (activeCaravan) return;
    const from = randomEdgePoint();
    let to = randomEdgePoint();
    let guard = 0;
    while (Math.hypot(to.x - from.x, to.y - from.y) < WORLD_W2 * 0.4 && guard++ < 50) to = randomEdgePoint();

    const guardDef = ENEMY_TYPES[GUARD_ENEMY_ID];
    const caravanId = `caravan_${now}`;
    const goldPerGuard = Math.floor(CARAVAN_GOLD_TOTAL / 2);
    const guardIds = [];
    for (let i = 0; i < 2; i++) {
      const guardId = `${caravanId}_guard${i}`;
      guardIds.push(guardId);
      worldMonsters.push({
        id: guardId,
        enemyId: guardDef.id,
        name: `حارس القافلة (${guardDef.name})`,
        color: guardDef.color,
        radius: guardDef.radius,
        hp: guardDef.hp,
        maxHp: guardDef.hp,
        damage: guardDef.damage,
        rewardMoney: 0,
        rewardGold: goldPerGuard,
        ability: guardDef.ability || null,
        x: from.x + (rand() - 0.5) * 40,
        y: from.y + (rand() - 0.5) * 40,
        spawnX: from.x,
        spawnY: from.y,
        alive: true,
        respawnTimer: 0,
        _spawnTime: now,
        isCaravanGuard: true,
        caravanId,
      });
    }

    activeCaravan = {
      id: caravanId, guardIds, from, to, x: from.x, y: from.y,
      hp: CARAVAN_MAX_HP, maxHp: CARAVAN_MAX_HP, startedAt: now,
      nextRaidAt: now + RAID_FIRST_MS, lastStateAt: 0,
      escorts: new Map(),
    };

    broadcastToAll({
      type: "caravan_spawn", id: caravanId,
      x: Math.round(from.x), y: Math.round(from.y), toX: Math.round(to.x), toY: Math.round(to.y),
      gold: CARAVAN_GOLD_TOTAL, maxHp: CARAVAN_MAX_HP,
    });
  }

  function removeCaravanMonsters(id) {
    for (let i = worldMonsters.length - 1; i >= 0; i--) {
      if (worldMonsters[i].caravanId === id) worldMonsters.splice(i, 1);
    }
  }

  function rewardEscorts(cv, now) {
    const eligible = [];
    for (const [name, rec] of cv.escorts) if (escortEligible(rec)) eligible.push(name);
    const parties = new Map();
    for (const name of eligible) {
      const code = worldClients.get(name)?.partyCode;
      if (code) parties.set(code, (parties.get(code) || 0) + 1);
    }
    const today = dayKey(now);
    const out = [];
    for (const name of eligible) {
      const pData = memStore?.get(name);
      if (!pData) continue;
      if (!pData.mapEvents || pData.mapEvents.day !== today) pData.mapEvents = { day: today, boss: 0, escort: 0 };
      if ((pData.mapEvents.escort || 0) >= ESCORT_DAILY_REWARDS) {
        send(name, { type: "caravan_reward", outcome: "arrived", reward: null, capped: true });
        continue;
      }
      const code = worldClients.get(name)?.partyCode;
      const team = !!code && (parties.get(code) || 0) >= 2;
      const bundle = escortReward(pData.level);
      if (team) bundle.gold = niceRound(bundle.gold * ESCORT_TEAM_BONUS);
      const got = grantBundle(pData, bundle);
      pData.mapEvents.escort = (pData.mapEvents.escort || 0) + 1;
      memStore.set(name, pData);
      markDirty?.(name);
      send(name, { type: "caravan_reward", outcome: "arrived", reward: got, team });
      out.push({ username: name, reward: got, team });
    }
    return out;
  }

  function despawnCaravan(reason, now = Date.now()) {
    if (!activeCaravan) return [];
    const cv = activeCaravan;
    const rewarded = reason === "arrived" ? rewardEscorts(cv, now) : [];
    removeCaravanMonsters(cv.id);
    activeCaravan = null;
    broadcastToAll({ type: "caravan_despawn", id: cv.id, reason });
    return rewarded;
  }

  function avgLevel() {
    return Math.max(1, Math.floor(getAverageLevel ? getAverageLevel() : 1));
  }

  function spawnRaiders(cv, now) {
    const near = [...cv.escorts.values()].filter((r) => r.near).length;
    const count = 2 + (near >= 3 ? 1 : 0);
    const def = ENEMY_TYPES[RAIDER_ENEMY_ID];
    const scaled = calculateEnemyPower(def, avgLevel());
    for (let i = 0; i < count; i++) {
      let x = cv.x, y = cv.y;
      for (let t = 0; t < 12; t++) {
        const a = rand() * Math.PI * 2;
        x = Math.max(60, Math.min(WORLD_W2 - 60, cv.x + Math.cos(a) * 320));
        y = Math.max(60, Math.min(WORLD_H2 - 60, cv.y + Math.sin(a) * 320));
        if (!safeZone || !pointInSafeZone(safeZone, x, y)) break;
      }
      worldMonsters.push({
        id: `${cv.id}_raider${++raiderSeq}`,
        enemyId: def.id,
        name: "قاطع طريق",
        color: "#7a2d12",
        radius: def.radius,
        hp: scaled.hp, maxHp: scaled.hp,
        damage: scaled.damage,
        rewardMoney: scaled.reward.cash || 5,
        rewardGold: scaled.reward.gold || 1,
        x, y, spawnX: x, spawnY: y,
        alive: true, respawnTimer: 0, _spawnTime: now,
        isRaider: true, caravanId: cv.id, _hitCd: RAIDER_HIT_EVERY_S,
      });
    }
    broadcastToAll({ type: "caravan_raid", id: cv.id, count, x: Math.round(cv.x), y: Math.round(cv.y) });
  }

  /** ذكاء قطاع الطرق: نحو القافلة وضربها، ومن ضربهم لاعب قريب يردون عليه. يعيد أحداث هجوم */
  function stepRaiders(cv, dt, now) {
    const events = [];
    for (const m of worldMonsters) {
      if (!m.isRaider || m.caravanId !== cv.id || !m.alive) continue;
      m._atkCd = Math.max(0, (m._atkCd || 0) - dt);
      const aggro = m._aggro && m._aggro.until > now ? worldClients.get(m._aggro.username) : null;
      if (aggro && !aggro._disconnectedAt && (aggro.mode || "campaign") === "campaign" && Math.hypot(aggro.x - m.x, aggro.y - m.y) < 140) {
        const reach = attackReach(m);
        const left = moveToward(m, aggro.x, aggro.y, RAIDER_SPEED, dt, safeZone, reach * 0.8);
        if (left <= reach && m._atkCd <= 0) {
          m._atkCd = 1.3;
          events.push({ id: m.id, tg: [m._aggro.username], dmg: Math.max(1, Math.round(m.damage)) });
        }
        continue;
      }
      const left = moveToward(m, cv.x, cv.y, RAIDER_SPEED, dt, null, 34);
      if (left <= 40) {
        m._hitCd = (m._hitCd ?? RAIDER_HIT_EVERY_S) - dt;
        if (m._hitCd <= 0) {
          m._hitCd = RAIDER_HIT_EVERY_S;
          cv.hp = Math.max(0, cv.hp - cv.maxHp * RAIDER_HIT_PCT);
          events.push({ id: m.id, tg: [], dmg: 0, ab: "caravan" });
        }
      }
    }
    return events;
  }

  function trackEscorts(cv, dt) {
    for (const rec of cv.escorts.values()) rec.near = false;
    worldClients.forEach((c, name) => {
      if (!c || c._disconnectedAt || (c.mode || "campaign") !== "campaign") return;
      if (!Number.isFinite(c.x) || Math.hypot(c.x - cv.x, c.y - cv.y) > ESCORT_RADIUS) return;
      let rec = cv.escorts.get(name);
      if (!rec) { rec = { ms: 0, kills: 0, near: false }; cv.escorts.set(name, rec); }
      rec.near = true;
      rec.ms += dt * 1000;
    });
  }

  /**
   * دورة القافلة (من مؤقّت الوحوش في combatLoop). يعيد أحداث هجوم قطاع الطرق.
   */
  function stepCaravanGuards(dtSec, now = Date.now()) {
    if (!activeCaravan) return [];
    const cv = activeCaravan;
    const guards = worldMonsters.filter((m) => cv.guardIds.includes(m.id));
    const aliveGuards = guards.filter((g) => g.alive);
    if (guards.length === 0 || aliveGuards.length === 0) {
      despawnCaravan(guards.length > 0 ? "killed" : "error", now);
      return [];
    }
    // قطاع الطرق القتلى لا يبقون في القائمة
    for (let i = worldMonsters.length - 1; i >= 0; i--) {
      const m = worldMonsters[i];
      if (m.isRaider && m.caravanId === cv.id && !m.alive && now - (m._diedAt || 0) > 1500) worldMonsters.splice(i, 1);
    }
    const lead = aliveGuards[0];
    const dx = cv.to.x - lead.x;
    const dy = cv.to.y - lead.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 20) {
      despawnCaravan("arrived", now);
      return [];
    }
    const step = CARAVAN_SPEED * dtSec;
    for (const g of aliveGuards) {
      g.x += (dx / dist) * step;
      g.y += (dy / dist) * step;
    }
    cv.x = lead.x; cv.y = lead.y;
    trackEscorts(cv, dtSec);
    if (now >= cv.nextRaidAt) {
      cv.nextRaidAt = now + RAID_EVERY_MS;
      spawnRaiders(cv, now);
    }
    const events = stepRaiders(cv, dtSec, now);
    if (cv.hp <= 0) {
      despawnCaravan("lost", now);
      return events;
    }
    if (now - cv.lastStateAt >= STATE_EVERY_MS) {
      cv.lastStateAt = now;
      broadcastToAll(publicState());
    }
    return events;
  }

  /** قتل قاطع طريق: كل من شارك فيه يُحسب له في المرافقة */
  function noteRaiderKill(mon, usernames) {
    const cv = activeCaravan;
    if (!cv || !mon || mon.caravanId !== cv.id) return;
    mon._diedAt = Date.now();
    for (const name of usernames || []) {
      let rec = cv.escorts.get(name);
      if (!rec) { rec = { ms: 0, kills: 0, near: false }; cv.escorts.set(name, rec); }
      rec.kills++;
    }
  }

  function initCaravans() {
    if (spawnTimer) return;
    spawnTimer = setInterval(() => spawnCaravan(), CARAVAN_SPAWN_INTERVAL_MS);
    setTimeout(() => spawnCaravan(), 15000);
  }

  function getActiveCaravan() {
    return activeCaravan;
  }

  return {
    initCaravans,
    stepCaravanGuards,
    getActiveCaravan,
    spawnCaravan,
    despawnCaravan,
    noteRaiderKill,
    publicState,
  };
}

module.exports = {
  createCaravanManager, CARAVAN_SPAWN_INTERVAL_MS, CARAVAN_SPEED, CARAVAN_MAX_HP, RAID_EVERY_MS,
  ESCORT_RADIUS, ESCORT_MIN_MS, ESCORT_MIN_KILLS, ESCORT_DAILY_REWARDS, ESCORT_TEAM_BONUS,
  escortReward, escortEligible,
};

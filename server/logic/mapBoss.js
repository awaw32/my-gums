"use strict";

/**
 * server/logic/mapBoss.js
 * ============================================================================
 * 👹 زعيم الخريطة الجماعي
 *  - يظهر كل نصف ساعة (الدقيقة 10 و40) في إحدى ساحات الخريطة الأربع، ويُعلن
 *    قبله بدقيقة ونصف ليتجمع الفريق.
 *  - صحته تُحسب عند ظهوره من قوة المتصلين: لا يقدر أقواهم وحده على إسقاطه قبل
 *    أن يهرب (6 دقائق)، ويسقط في دقيقتين إلى ثلاث أمام فريق من ثلاثة بمثل قوته.
 *  - يضرب ضربة أرضية كل 3 ثوانٍ تصيب كل من حوله.
 *  - الجائزة لكل من ضرب 3% من صحته فأكثر، بمقياس مستوى اللاعب (levelScale)،
 *    ومكافأة فريق ×1.2 إن شاركه زميل من فريقه، و4 جوائز زعيم يوميًا على الأكثر.
 *  - الضرر نفسه يمر بدلو الضرر في monsterCombat (لا يُصدَّق رقم العميل).
 * ============================================================================
 */

const { ENEMY_TYPES } = require("../data/enemies");
const { levelScale, niceRound } = require("./rewardScale");
const { dayKey, grantBundle } = require("./retention/common");
const { damageShares, moveToward } = require("./monsterCombat");

const CYCLE_MS = 30 * 60 * 1000;
const SPAWN_OFFSET_MS = 10 * 60 * 1000; // الدقيقة 10 و40 من كل ساعة
const WARNING_MS = 90 * 1000;
const LIFETIME_MS = 6 * 60 * 1000;
const SOLO_SECONDS = 120; // ما يحتاجه فريق من 4 بقوة أقوى المتصلين
const SOLO_FACTOR = 4;
const CROWD_FACTOR = 0.6;
const MIN_HP = 6000;
const SLAM_EVERY_S = 3;
const SLAM_RADIUS = 125;
const LEASH = 240;
const MIN_SHARE = 0.03;
const DAILY_REWARDS = 4;
const TEAM_BONUS = 1.2;
const BASE_GOLD = 1500;
const BASE_GEMS = 10;
const TOP_GEMS = 10;

// اسم واحد وصورة واحدة؛ النوع المتبدل أدناه يحدد حجمه ولونه وضرره فقط
const BOSS_NAME = "زعيم الصحراء";
const BOSS_ROTATION = ["wadi_boss", "palace_boss", "mountain_boss", "plains_boss", "sand_dragon"];

function arenas(W, H) {
  return [
    { x: Math.round(W * 0.25), y: Math.round(H * 0.25) },
    { x: Math.round(W * 0.75), y: Math.round(H * 0.25) },
    { x: Math.round(W * 0.25), y: Math.round(H * 0.75) },
    { x: Math.round(W * 0.75), y: Math.round(H * 0.75) },
  ];
}

/** موعد الظهور التالي بعد now */
function nextSpawnAt(now) {
  const k = Math.floor((now - SPAWN_OFFSET_MS) / CYCLE_MS) + 1;
  return k * CYCLE_MS + SPAWN_OFFSET_MS;
}

/**
 * صحة الزعيم من ضرر المتصلين في الثانية (تقدير الخادم الموثوق).
 * dpsList: ضرر/ثانية لكل لاعب متصل في العالم المفتوح.
 */
function bossHpFor(dpsList) {
  const list = (dpsList || []).filter((v) => v > 0);
  if (!list.length) return MIN_HP;
  const max = Math.max(...list);
  const sum = list.reduce((a, b) => a + b, 0);
  return Math.max(MIN_HP, Math.round(Math.max(SOLO_FACTOR * max, CROWD_FACTOR * sum) * SOLO_SECONDS));
}

/** جائزة مشارك واحد (قبل مكافأة الفريق) */
function bossReward(level, share, isTop) {
  const s = Math.max(0, Math.min(1, share));
  const gold = niceRound(BASE_GOLD * levelScale(level) * (0.6 + Math.min(0.4, s)));
  const bundle = { gold, gems: BASE_GEMS + (isTop ? TOP_GEMS : 0), scrolls: 2, items: { heal_potion: 1 } };
  return bundle;
}

function createMapBoss(deps) {
  const {
    worldMonsters, worldClients, memStore, markDirty,
    W = 2400, H = 2400, safeZone = null,
    dpsEstimate, // (pData) → ضرر/ثانية تقديري
    bossDamageFor = null, // (pDataList) → ضرر الضربة الأرضية
    partyOf = (name) => worldClients.get(name)?.partyCode || null,
    broadcast, sendTo,
    onEvent = null, // (username, type, payload) — الاحتفاظ (الموسم/المهام)
    rand = Math.random,
  } = deps;

  const ARENAS = arenas(W, H);
  let seq = 0;
  let state = { phase: "idle", nextAt: 0, arena: null, bossType: null, boss: null, endsAt: 0, lastStateAt: 0 };

  function onlineCampaign() {
    const out = [];
    worldClients.forEach((c, name) => {
      if (c && !c._disconnectedAt && (c.mode || "campaign") === "campaign") out.push(name);
    });
    return out;
  }

  function topList(boss, n = 5) {
    return damageShares(boss).slice(0, n).map((r) => ({ n: r.username, p: Math.round(r.share * 100) }));
  }

  function publicState() {
    const b = state.boss;
    const base = { type: "map_boss", phase: state.phase, nextAt: state.nextAt };
    if (state.phase === "soon") return { ...base, at: state.nextAt, x: state.arena.x, y: state.arena.y, name: BOSS_NAME, enemyId: state.bossType };
    if (state.phase === "active" && b) {
      return {
        ...base, id: b.id, x: Math.round(b.x), y: Math.round(b.y), name: b.name, enemyId: b.enemyId,
        hp: Math.max(0, Math.round(b.hp)), maxHp: b.maxHp, endsAt: state.endsAt, top: topList(b),
      };
    }
    return base;
  }

  function spawn(now) {
    const names = onlineCampaign();
    const pDatas = names.map((n) => memStore.get(n)).filter(Boolean);
    const maxHp = bossHpFor(pDatas.map((p) => dpsEstimate(p)));
    const def = ENEMY_TYPES[state.bossType] || ENEMY_TYPES.wadi_boss;
    const dmg = bossDamageFor ? bossDamageFor(pDatas) : Math.max(20, def.damage * 2);
    const boss = {
      id: `mapboss_${now}_${++seq}`,
      enemyId: def.id,
      name: BOSS_NAME,
      color: def.color,
      radius: Math.round((def.radius || 30) * 1.6),
      hp: maxHp, maxHp,
      damage: Math.max(1, Math.round(dmg)),
      rewardMoney: 0, rewardGold: 0,
      isBoss: true, isMapBoss: true,
      x: state.arena.x, y: state.arena.y, spawnX: state.arena.x, spawnY: state.arena.y,
      alive: true, respawnTimer: 0, _spawnTime: now, _slamCd: SLAM_EVERY_S,
    };
    worldMonsters.push(boss);
    state.boss = boss;
    state.phase = "active";
    state.endsAt = now + LIFETIME_MS;
    broadcast(publicState());
  }

  function removeBoss() {
    const b = state.boss;
    if (!b) return;
    const i = worldMonsters.indexOf(b);
    if (i >= 0) worldMonsters.splice(i, 1);
    state.boss = null;
  }

  function goIdle(now) {
    state.phase = "idle";
    state.nextAt = nextSpawnAt(now);
    state.arena = null;
    state.endsAt = 0;
  }

  /** دورة الخادم (10/ث). يعيد أحداث الضربة الأرضية [{ id, tg:[names], dmg, ab }] */
  function step(dt, now = Date.now()) {
    if (!state.nextAt) state.nextAt = nextSpawnAt(now);
    if (state.phase === "idle" && now >= state.nextAt - WARNING_MS) {
      if (onlineCampaign().length === 0) { state.nextAt = nextSpawnAt(now); return []; }
      state.phase = "soon";
      state.arena = ARENAS[Math.floor(rand() * ARENAS.length)];
      state.bossType = BOSS_ROTATION[Math.floor(now / CYCLE_MS) % BOSS_ROTATION.length];
      broadcast(publicState());
      return [];
    }
    if (state.phase === "soon" && now >= state.nextAt) {
      spawn(now);
      return [];
    }
    if (state.phase !== "active" || !state.boss) return [];
    const b = state.boss;
    if (!b.alive) return [];
    if (now >= state.endsAt) {
      removeBoss();
      broadcast({ type: "map_boss", phase: "escaped", name: b.name });
      goIdle(now);
      return [];
    }
    if (now - state.lastStateAt >= 1000) {
      state.lastStateAt = now;
      broadcast(publicState());
    }
    return stepBossAI(b, dt, now);
  }

  function stepBossAI(b, dt, now) {
    const near = [];
    worldClients.forEach((c, name) => {
      if (!c || c._disconnectedAt || (c.mode || "campaign") !== "campaign") return;
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return;
      near.push({ name, x: c.x, y: c.y, d: Math.hypot(c.x - b.x, c.y - b.y) });
    });
    // يلاحق من ضربه (أو الأقرب) دون أن يبتعد عن ساحته
    let tgt = null;
    if (b._aggro && b._aggro.until > now) tgt = near.find((p) => p.name === b._aggro.username) || null;
    if (!tgt) tgt = near.filter((p) => p.d < 320).sort((a, c) => a.d - c.d)[0] || null;
    if (tgt && Math.hypot(tgt.x - b.spawnX, tgt.y - b.spawnY) < LEASH) {
      moveToward(b, tgt.x, tgt.y, 34, dt, safeZone, 50);
    } else if (Math.hypot(b.x - b.spawnX, b.y - b.spawnY) > 8) {
      moveToward(b, b.spawnX, b.spawnY, 40, dt, safeZone);
    }
    b._slamCd = (b._slamCd ?? SLAM_EVERY_S) - dt;
    if (b._slamCd > 0) return [];
    b._slamCd = SLAM_EVERY_S;
    const hit = near.filter((p) => Math.hypot(p.x - b.x, p.y - b.y) <= SLAM_RADIUS).map((p) => p.name);
    if (!hit.length) return [];
    return [{ id: b.id, tg: hit, dmg: b.damage, ab: "slam", r: SLAM_RADIUS }];
  }

  /**
   * يُستدعى من مسار القتل حين تصل صحة الزعيم إلى صفر.
   * يمنح الجوائز ويعيد [{ username, bundle, share, rank, team }]
   */
  function onKilled(b, now = Date.now()) {
    if (!b || !b.isMapBoss || b !== state.boss) return [];
    b.alive = false;
    const rows = damageShares(b).filter((r) => r.share >= MIN_SHARE);
    const parties = new Map();
    for (const r of rows) {
      const code = partyOf(r.username);
      if (code) parties.set(code, (parties.get(code) || 0) + 1);
    }
    const today = dayKey(now);
    const granted = [];
    rows.forEach((r, i) => {
      const pData = memStore.get(r.username);
      if (!pData) return;
      if (!pData.mapEvents || pData.mapEvents.day !== today) pData.mapEvents = { day: today, boss: 0, escort: 0 };
      if ((pData.mapEvents.boss || 0) >= DAILY_REWARDS) {
        granted.push({ username: r.username, bundle: null, share: r.share, rank: i + 1, capped: true });
        return;
      }
      const code = partyOf(r.username);
      const team = !!code && (parties.get(code) || 0) >= 2;
      const bundle = bossReward(pData.level, r.share, i === 0);
      if (team) bundle.gold = niceRound(bundle.gold * TEAM_BONUS);
      const got = grantBundle(pData, bundle);
      pData.mapEvents.boss = (pData.mapEvents.boss || 0) + 1;
      memStore.set(r.username, pData);
      markDirty?.(r.username);
      onEvent?.(r.username, "monster_kill", { enemyId: b.enemyId });
      granted.push({ username: r.username, bundle: got, share: r.share, rank: i + 1, team });
    });
    const top = topList(b);
    removeBoss();
    goIdle(now);
    broadcast({ type: "map_boss", phase: "defeated", name: b.name, top, nextAt: state.nextAt });
    for (const g of granted) {
      sendTo(g.username, { type: "map_boss_reward", name: b.name, reward: g.bundle, share: Math.round(g.share * 100), rank: g.rank, team: !!g.team, capped: !!g.capped });
    }
    return granted;
  }

  /** للاختبارات والإدارة: يبدأ العد التنازلي الآن */
  function forceSoon(now = Date.now()) {
    if (state.phase === "active") return false;
    state.nextAt = now + WARNING_MS;
    state.phase = "idle";
    step(0, now);
    return true;
  }

  return {
    step, onKilled, publicState, forceSoon,
    get state() { return state; },
  };
}

module.exports = {
  createMapBoss, bossHpFor, bossReward, nextSpawnAt, arenas,
  CYCLE_MS, SPAWN_OFFSET_MS, WARNING_MS, LIFETIME_MS, SLAM_RADIUS, MIN_SHARE, DAILY_REWARDS, TEAM_BONUS, BOSS_ROTATION,
};

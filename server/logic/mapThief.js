"use strict";

/**
 * server/logic/mapThief.js
 * ============================================================================
 * 🏃 لص الذهب الهارب
 *  - يظهر كل 5–8 دقائق قرب لاعب على الخريطة، ومعه كيس ذهب، ويهرب 60 ثانية.
 *  - كل ضربة تنثر من كيسه: نصف الكيس يُدفع مع الضرر، ونصفه لمن أسقطوه قبل هروبه.
 *  - يركض أبطأ قليلًا من البطل، ويلهث كل بضع ثوانٍ فيلحقه من يطارده. من يحاصره مع
 *    فريقه يوقفه أسرع، لأنه يهرب من أقرب لاعب.
 *  - لا يظهر أثناء زعيم الخريطة، ولا يضرب أحدًا.
 *  - الكيس بمقياس مستوى كل لاعب، و8 لصوص مدفوعة في اليوم.
 * الضرر نفسه يمر بدلو الضرر في monsterCombat، والذهب يُضاف هنا على الخادم.
 * ============================================================================
 */

const { levelScale, niceRound } = require("./rewardScale");
const { dayKey } = require("./retention/common");
const { damageShares } = require("./monsterCombat");
const { MAP_OBSTACLES, nearObstacle } = require("./mapObstacles");
const { pointInSafeZone } = require("./safeZone");
const { controlFactor } = require("./weaponUlt");

const THIEF_NAME = "لص الذهب";
const FIRST_MS = 3 * 60 * 1000;
const EVERY_MS = [5 * 60 * 1000, 8 * 60 * 1000];
const RETRY_MS = 30 * 1000;
const LIFETIME_MS = 60 * 1000;
/** صحته بضربات البطل (مطابق لـ THIEF_HITS في js/map-thief.js) */
const THIEF_HITS = 9;
/** سرعة البطل 140: يسبقه اللص قليلًا حين يُضرب، ويلحقه البطل حين يلهث */
const RUN_SPEED = 128;
const PANIC_SPEED = 165;
const TIRED_SPEED = 42;
const PANIC_S = 0.7;
const RUN_S = 2.6;
const TIRED_S = 2.4;
const STROLL_SPEED = 45;
const SCARE_RANGE = 340;
const POT_GOLD = 400;
const DROP_SHARE = 0.5;
/** أصغر ضرر (من صحته) تُدفع عنه دفعة ذهب */
const DROP_STEP = 0.05;
const MIN_SHARE = 0.05;
const TEAM_BONUS = 1.2;
const DAILY_THIEVES = 8;
const EDGE = 90;
const CORPSE_MS = 1500;

function potFor(level) {
  return niceRound(POT_GOLD * levelScale(level));
}

function createMapThief({
  worldMonsters, worldClients, memStore, markDirty = null, W = 2400, H = 2400, safeZone = null,
  isBusy = () => false, broadcast, sendTo, onEvent = null, onCaught = null, rand = Math.random,
}) {
  let seq = 0;
  let thief = null;
  let nextAt = 0;
  let endsAt = 0;
  let lastStateAt = 0;
  let corpse = null;
  /** اسم اللاعب → { seen: ضرر دُفع عنه, ok: داخل الحد اليومي } للص الحالي */
  let paid = new Map();

  function players() {
    const out = [];
    worldClients.forEach((c, name) => {
      if (!c || c._disconnectedAt || !c.onMap || (c.mode || "campaign") !== "campaign") return;
      if (Number.isFinite(c.x) && Number.isFinite(c.y)) out.push({ name, c, x: c.x, y: c.y });
    });
    return out;
  }

  function free(x, y, pad = 26) {
    return x > EDGE && y > EDGE && x < W - EDGE && y < H - EDGE
      && !nearObstacle(x, y, pad, MAP_OBSTACLES) && !(safeZone && (pointInSafeZone(safeZone, x, y) || pointInSafeZone(safeZone, x, y + 40)));
  }

  function publicState(now = Date.now()) {
    if (!thief) return { type: "map_thief", phase: "idle" };
    return { type: "map_thief", phase: "active", id: thief.id, x: Math.round(thief.x), y: Math.round(thief.y), left: Math.max(0, endsAt - now) };
  }

  function schedule(now, ms) {
    nextAt = now + (ms ?? EVERY_MS[0] + rand() * (EVERY_MS[1] - EVERY_MS[0]));
  }

  function spawn(now) {
    const near = players();
    if (!near.length || isBusy()) { schedule(now, RETRY_MS); return false; }
    const p = near[Math.floor(rand() * near.length)];
    let spot = null;
    for (let i = 0; i < 60 && !spot; i++) {
      const a = rand() * Math.PI * 2, d = 260 + rand() * 160;
      const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      if (free(x, y, 40)) spot = { x, y };
    }
    if (!spot) { schedule(now, RETRY_MS); return false; }
    thief = {
      id: `thief_${now}_${++seq}`, enemyId: "desert_thief", name: THIEF_NAME, color: "#2c1810",
      radius: 19, hp: 100, maxHp: 100, damage: 0, rewardMoney: 0, rewardGold: 0, isBoss: false, isThief: true,
      x: spot.x, y: spot.y, spawnX: spot.x, spawnY: spot.y, alive: true, respawnTimer: 0, _spawnTime: now,
      _dir: rand() * Math.PI * 2, _wind: RUN_S, _panic: 0,
    };
    paid = new Map();
    worldMonsters.push(thief);
    endsAt = now + LIFETIME_MS;
    lastStateAt = now;
    broadcast({ ...publicState(now), born: true });
    return true;
  }

  function drop(m) {
    const i = worldMonsters.indexOf(m);
    if (i >= 0) worldMonsters.splice(i, 1);
  }

  /** سجل لاعب مع هذا اللص: أول دفعة تحجز واحدًا من لصوص اليوم */
  function ledger(name, now) {
    let row = paid.get(name);
    if (row) return row;
    row = { seen: 0, ok: false };
    paid.set(name, row);
    const pData = memStore.get(name);
    if (!pData) return row;
    const today = dayKey(now);
    if (!pData.mapEvents || pData.mapEvents.day !== today) pData.mapEvents = { day: today, boss: 0, escort: 0 };
    if ((pData.mapEvents.thief || 0) < DAILY_THIEVES) {
      pData.mapEvents.thief = (pData.mapEvents.thief || 0) + 1;
      row.ok = true;
    } else sendTo(name, { type: "thief_capped" });
    return row;
  }

  function grantGold(name, gold) {
    const pData = memStore.get(name);
    const v = Math.max(0, Math.round(gold));
    if (!pData || !v) return 0;
    pData.gold = (Number(pData.gold) || 0) + v;
    memStore.set(name, pData);
    markDirty?.(name);
    return v;
  }

  /** ينثر الذهب عن الضرر الجديد لكل ضارب. all: آخر ضرر قبل السقوط مهما صغر */
  function payHits(m, now, all = false) {
    for (const [name, dmg] of m._dmgBy || []) {
      const row = ledger(name, now);
      const part = (dmg - row.seen) / m.maxHp;
      if (part <= 0 || (!all && part < DROP_STEP)) continue;
      row.seen = dmg;
      m._panic = PANIC_S;
      if (!row.ok) continue;
      const gold = grantGold(name, potFor(memStore.get(name)?.level) * DROP_SHARE * part);
      if (gold) sendTo(name, { type: "thief_drop", x: Math.round(m.x), y: Math.round(m.y), gold });
    }
  }

  /** أفضل اتجاه للهرب: الأبعد عن اللاعبين، بلا صخور ولا حواف، ودون انعطاف حاد */
  function fleeDir(m, near) {
    let best = m._dir, bestScore = -Infinity;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const x = m.x + Math.cos(a) * 70, y = m.y + Math.sin(a) * 70;
      if (!free(x, y)) continue;
      let d = 600;
      for (const p of near) d = Math.min(d, Math.hypot(p.x - x, p.y - y));
      const far = free(m.x + Math.cos(a) * 170, m.y + Math.sin(a) * 170) ? 45 : 0;
      // الركض بمحاذاة الحافة مطاردة مملة: يفضّل وسط الخريطة
      const wall = Math.max(0, 320 - Math.min(x, y, W - x, H - y)) * 0.6;
      const score = d + far - wall + Math.cos(a - m._dir) * 25;
      if (score > bestScore) { bestScore = score; best = a; }
    }
    return best;
  }

  function run(m, dt, now) {
    const k = controlFactor(m, now); // 💫 الضربة القاضية تثبته أو تبطئه
    if (!k) return;
    const near = players().filter((p) => Math.hypot(p.x - m.x, p.y - m.y) < SCARE_RANGE);
    let speed = STROLL_SPEED;
    if (near.length) {
      m._wind -= dt;
      if (m._wind <= -TIRED_S) m._wind = RUN_S;
      speed = m._wind > 0 ? RUN_SPEED : TIRED_SPEED;
      if (m._panic > 0 && m._wind > 0) speed = PANIC_SPEED;
    } else m._wind = RUN_S;
    m._panic = Math.max(0, m._panic - dt);
    m._turn = (m._turn || 0) - dt;
    const ahead = free(m.x + Math.cos(m._dir) * 30, m.y + Math.sin(m._dir) * 30);
    if (m._turn <= 0 || !ahead) { m._turn = 0.25; m._dir = fleeDir(m, near); }
    const x = m.x + Math.cos(m._dir) * speed * k * dt, y = m.y + Math.sin(m._dir) * speed * k * dt;
    if (free(x, y)) { m.x = x; m.y = y; }
  }

  function step(dt, now = Date.now()) {
    if (corpse && now >= corpse.at) { drop(corpse.m); corpse = null; }
    if (!nextAt) schedule(now, FIRST_MS);
    if (!thief) {
      if (now >= nextAt) spawn(now);
      return;
    }
    const m = thief;
    payHits(m, now);
    if (now >= endsAt) {
      drop(m);
      thief = null;
      schedule(now);
      broadcast({ type: "map_thief", phase: "escaped", x: Math.round(m.x), y: Math.round(m.y) });
      return;
    }
    run(m, dt, now);
    if (now - lastStateAt >= 1000) { lastStateAt = now; broadcast(publicState(now)); }
  }

  /** من مسار القتل حين تبلغ صحته صفرًا: يفتح الكيس لكل من شارك */
  function onKilled(m, now = Date.now()) {
    if (!m || m !== thief) return [];
    payHits(m, now, true);
    const rows = damageShares(m).filter((r) => r.share >= MIN_SHARE);
    const party = (name) => worldClients.get(name)?.partyCode || null;
    const out = [];
    for (const r of rows) {
      onEvent?.(r.username, "monster_kill", { enemyId: m.enemyId });
      if (!paid.get(r.username)?.ok) continue;
      const code = party(r.username);
      const team = !!code && rows.some((o) => o !== r && party(o.username) === code);
      const gold = grantGold(r.username, potFor(memStore.get(r.username)?.level) * (1 - DROP_SHARE) * r.share * (team ? TEAM_BONUS : 1));
      sendTo(r.username, { type: "thief_reward", x: Math.round(m.x), y: Math.round(m.y), reward: { gold }, team, share: Math.round(r.share * 100) });
      onCaught?.(r.username, now);
      out.push({ username: r.username, gold, team });
    }
    thief = null;
    corpse = { m, at: now + CORPSE_MS };
    schedule(now);
    broadcast({ type: "map_thief", phase: "caught", by: rows.slice(0, 3).map((r) => r.username) });
    return out;
  }

  /** للتجربة المحلية والاختبارات: يظهر في أول دورة قادمة */
  function soon(now = Date.now()) { if (!thief) nextAt = now; }

  return { step, onKilled, publicState, soon, get thief() { return thief; } };
}

module.exports = {
  createMapThief, potFor, THIEF_NAME, THIEF_HITS, LIFETIME_MS, DAILY_THIEVES, POT_GOLD, RUN_SPEED, TIRED_SPEED, TEAM_BONUS,
};

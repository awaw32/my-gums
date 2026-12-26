"use strict";
const mapCover = require("./mapCover");
const { controlFactor } = require("./weaponUlt");

/**
 * server/logic/monsterCombat.js
 * ============================================================================
 * ⚔️ قتال وحوش العالم المفتوح على الخادم
 *  1) الصحة مشتركة: كل جوال يرسل ضرره على الوحش (monster_dmg) فيُطرح من صحته
 *     على الخادم، وتصل الصحة للجميع مع المواضع (mon_pos 10/ث)، فيتحرك شريط
 *     الصحة عند كل من يرى الوحش لا عند الضارب وحده.
 *  2) الضرر لا يُصدَّق كما هو: لكل لاعب «دلو ضرر» يمتلئ بسرعة يحسبها الخادم من
 *     إحصاءاته الموثوقة (computePlayerStats)، فلا يطرح جوال معدَّل أكثر مما يقدر
 *     عليه صاحبه مهما أرسل من أرقام.
 *  3) الوحوش تطارد اللاعبين المتصلين وتضربهم: الخادم يختار الهدف ويحرّك الوحش
 *     ويرسل monster_attack، وجوال الهدف يطبّق الضرر على قائده أو أقرب جندي.
 *  4) الغنيمة بنسبة الضرر: من قاتل وحده يأخذ كل شيء كما كان، ومن ساعد يأخذ نصيبه.
 * ============================================================================
 */

const { pointInSafeZone } = require("./safeZone");

// ── دلو الضرر ──
/** فوق الضربة الحرجة: الغضب وقدرات السلاح وسيوف الشنطة وقدرة «ضربة قوية». سقف سخي لا يقيّد اللاعب الشريف */
const DPS_HEADROOM = 4;
/** الجيش كاملًا بكل ترقياته وخوذته ونداء الحرب: نصيبه من ضربة البطل في الثانية (js/damage.js) */
const ARMY_DPS_SHARE = 2;
const ARMY_DPS_ALLOWANCE = 60;
/** ثوانٍ من الضرر يمكن تجميعها (تأخر الشبكة + ضربة قوية مؤجلة) */
const BUCKET_SECONDS = 4;

// ── الذكاء ──
const AGGRO_RANGE = 170;
const LEASH_RANGE = 420;
const CHASE_SPEED = 46;
const RETURN_SPEED = 60;
const PATROL_SPEED = 16;
const ATTACK_COOLDOWN_S = 1.3;
const ATTACK_REACH = 30;
/** من ضرب وحشًا يبقى هدفه المفضل هذه المدة */
const AGGRO_MEMORY_MS = 10000;
/** أقل نصيب ضرر يُعدّ مساعدة في القتل */
const ASSIST_MIN_SHARE = 0.2;

function attackReach(m) {
  return ATTACK_REACH + Math.min(40, (m.radius || 14) * 0.6);
}

/**
 * سرعة امتلاء دلو الضرر (ضرر/ثانية) من إحصاءات الخادم الموثوقة.
 * stats = computePlayerStats(pData)
 */
function dpsCapFromStats(stats, level = 1) {
  const total = Math.max(1, Number(stats?.totalDamage) || 1) * Math.max(1, Number(stats?.pveMult) || 1);
  const crit = Math.max(1, Number(stats?.critMultiplier) || 1);
  const weapon = Math.max(0, Number(stats?.weaponDamage) || 0);
  return Math.round((total * crit + weapon) * DPS_HEADROOM + total * ARMY_DPS_SHARE + ARMY_DPS_ALLOWANCE + Math.max(1, level) * 4);
}

/**
 * دلو ضرر لكل لاعب. take() تعيد ما يُقبل فعلًا من الضرر المطلوب.
 * getCap(username) → ضرر/ثانية (يُحسب مرة كل بضع ثوانٍ لأنه مكلف نسبيًا).
 */
function createDamageLedger({ getCap, now = () => Date.now(), capTtlMs = 5000 } = {}) {
  const buckets = new Map();
  function bucketOf(username, t) {
    let b = buckets.get(username);
    if (!b) {
      b = { tokens: 0, at: t, cap: 0, capAt: 0, fresh: true };
      buckets.set(username, b);
    }
    if (!b.cap || t - b.capAt > capTtlMs) {
      b.cap = Math.max(1, Number(getCap(username)) || 1);
      b.capAt = t;
    }
    // أول ضربة: الدلو ممتلئ (لا يُعاقَب من بدأ القتال للتو)
    if (b.fresh) { b.fresh = false; b.tokens = b.cap * BUCKET_SECONDS; }
    const dt = Math.max(0, (t - b.at) / 1000);
    b.tokens = Math.min(b.cap * BUCKET_SECONDS, b.tokens + dt * b.cap);
    b.at = t;
    return b;
  }
  return {
    take(username, wanted) {
      const want = Math.max(0, Math.floor(Number(wanted) || 0));
      if (!want) return 0;
      const b = bucketOf(username, now());
      const got = Math.min(want, Math.floor(b.tokens));
      b.tokens -= got;
      return got;
    },
    available(username) {
      return Math.floor(bucketOf(username, now()).tokens);
    },
    forget(username) { buckets.delete(username); },
    /** يحذف دلاء من لم يقاتل منذ مدة (ذاكرة الخادم) */
    prune(maxIdleMs = 10 * 60 * 1000) {
      const t = now();
      for (const [k, b] of buckets) if (t - b.at > maxIdleMs) buckets.delete(k);
    },
    size() { return buckets.size; },
  };
}

/** يطرح ضررًا من الوحش ويسجّل نصيب الضارب. يعيد true إن مات بهذه الضربة. */
function applyDamage(m, username, dmg, now = Date.now()) {
  if (!m || !m.alive || !(dmg > 0)) return false;
  const real = Math.min(dmg, Math.max(0, m.hp));
  m.hp = Math.max(0, m.hp - real);
  // التعافي يترك كسورًا: من بقي له أقل من نقطة ضربُه المقبول يُقرَّب للصفر فلا يموت أبدًا
  if (m.hp < 1) m.hp = 0;
  if (!m._dmgBy) m._dmgBy = new Map();
  m._dmgBy.set(username, (m._dmgBy.get(username) || 0) + real);
  m._lastHitBy = username;
  m._aggro = { username, until: now + AGGRO_MEMORY_MS };
  return m.hp <= 0;
}

/**
 * 📏 وحش العالم المفتوح لم يُمسّ بعد: صحته تُضبط على من بدأ قتاله. العالم مشترك بين
 * المستوى 1 والمستوى 60، فرقم واحد يكون جدارًا للأول أو ضربة واحدة للثاني.
 * hits = openMonsterHits. زعيم الخريطة صحته محسوبة من المتصلين فلا يُضبط هنا.
 */
function fitMonster(m, basis, hits) {
  if (!m || !m.alive || m.isMapBoss || m._dmgBy || m.hp < m.maxHp || !(basis > 0)) return false;
  if (!m._baseHp) m._baseHp = m.maxHp;
  m.maxHp = Math.max(m._baseHp, Math.round(basis * hits));
  m.hp = m.maxHp;
  m._sized = true; // من الآن يُبث سقفه مع المواضع (monsterSync)
  return true;
}

/** أنصبة الضرر [{ username, dmg, share }] مرتبة تنازليًا */
function damageShares(m) {
  const rows = [];
  let total = 0;
  for (const [username, dmg] of (m?._dmgBy || new Map())) {
    if (dmg > 0) { rows.push({ username, dmg }); total += dmg; }
  }
  rows.sort((a, b) => b.dmg - a.dmg);
  for (const r of rows) r.share = total > 0 ? r.dmg / total : 0;
  return rows;
}

/** من يستحق الغنيمة: صاحب أكبر ضرر دائمًا + كل من بلغ ASSIST_MIN_SHARE */
function lootReceivers(m) {
  const rows = damageShares(m);
  return rows.filter((r, i) => i === 0 || r.share >= ASSIST_MIN_SHARE);
}

/** يقسم غنيمة الوحش بين المستحقين بنسبة نصيب كل منهم (من قاتل وحده = 100%) */
function splitLoot(loot, share) {
  const s = Math.max(0, Math.min(1, share));
  return {
    cash: Math.floor((loot.cash || 0) * s),
    gold: Math.floor((loot.gold || 0) * s),
  };
}

function resetCombatState(m) {
  m._dmgBy = null;
  m._lastHitBy = null;
  m._aggro = null;
  m._target = null;
  m._atkCd = 0;
  m._stunUntil = 0;
  m._slowUntil = 0;
}

// ─────────────────────────────── الذكاء ───────────────────────────────

/** اللاعبون الذين يمكن مهاجمتهم: في العالم المفتوح، متصلون، خارج الواحة */
function eligiblePlayers(worldClients, safeZone) {
  const out = [];
  worldClients.forEach((c, name) => {
    if (!c || c._disconnectedAt) return;
    if ((c.mode || "campaign") !== "campaign") return;
    if (Number(c.downedUntil) > Date.now()) return; // 💀 الساقط ينتظر فريقه: الوحوش تتركه
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return;
    if (pointInSafeZone(safeZone, c.x, c.y)) return;
    // 🌿 المختبئ في شجيرة لا يراه الوحش العادي (server/logic/mapCover.js)
    out.push({ name, c, x: c.x, y: c.y, hiddenFrom: (m) => mapCover.hiddenFromMonster(c, m) });
  });
  return out;
}

function moveToward(m, tx, ty, speed, dt, safeZone, stopAt = 0) {
  const dx = tx - m.x, dy = ty - m.y;
  const d = Math.hypot(dx, dy);
  if (d <= stopAt + 0.5) return d;
  const step = Math.min(d - stopAt, speed * dt);
  const nx = m.x + (dx / d) * step;
  const ny = m.y + (dy / d) * step;
  // الوحوش لا تدخل الواحة
  if (safeZone && pointInSafeZone(safeZone, nx, ny)) return d;
  m.x = nx; m.y = ny;
  return d - step;
}

function patrol(m, dt, safeZone, rand) {
  if (!m._patrolTarget || Math.hypot(m.x - m._patrolTarget.x, m.y - m._patrolTarget.y) < 10) {
    m._patrolTarget = {
      x: (m.spawnX ?? m.x) + (rand() - 0.5) * 150,
      y: (m.spawnY ?? m.y) + (rand() - 0.5) * 150,
    };
    m._patrolSpeed = PATROL_SPEED * (0.8 + rand() * 0.5);
  }
  moveToward(m, m._patrolTarget.x, m._patrolTarget.y, m._patrolSpeed || PATROL_SPEED, dt, safeZone);
}

/**
 * يختار هدف الوحش: من ضربه مؤخرًا (إن بقي قريبًا) وإلا أقرب لاعب في مدى الإحساس.
 * الوحش المبتعد عن موطنه أكثر من LEASH_RANGE يترك الهدف ويعود.
 */
function pickTarget(m, players, now, aggroRange = AGGRO_RANGE, leash = LEASH_RANGE) {
  const home = Math.hypot(m.x - (m.spawnX ?? m.x), m.y - (m.spawnY ?? m.y));
  if (home > leash) return null;
  if (m._aggro && m._aggro.until > now) {
    const p = players.find((q) => q.name === m._aggro.username);
    if (p && !p.hiddenFrom?.(m) && Math.hypot(p.x - m.x, p.y - m.y) < leash) return p;
  }
  let best = null, bestD = aggroRange;
  for (const p of players) {
    if (p.hiddenFrom?.(m)) continue;
    const d = Math.hypot(p.x - m.x, p.y - m.y);
    if (d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/**
 * خطوة ذكاء وحش عادي. يعيد حدث هجوم { id, tg: [name], dmg } أو null.
 */
function stepWildMonster(m, players, dt, now, safeZone, rand = Math.random, aggroRange = AGGRO_RANGE) {
  const ctl = controlFactor(m, now); // 💫 تثبيت أو إبطاء الضربة القاضية
  if (!ctl) return null;
  const target = pickTarget(m, players, now, aggroRange);
  if (!target) {
    m._target = null;
    const home = Math.hypot(m.x - (m.spawnX ?? m.x), m.y - (m.spawnY ?? m.y));
    if (home > 60) {
      moveToward(m, m.spawnX, m.spawnY, RETURN_SPEED, dt, safeZone);
      m._patrolTarget = null;
      // يعود لموطنه فيتعافى (لا يُترك بنصف صحة لمن يأتي بعدك)
      if (m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + m.maxHp * 0.25 * dt);
      if (m.hp >= m.maxHp) m._dmgBy = null;
    } else {
      patrol(m, dt, safeZone, rand);
    }
    return null;
  }
  m._target = target.name;
  const reach = attackReach(m);
  const left = moveToward(m, target.x, target.y, CHASE_SPEED * (m._slowMult || 1) * ctl, dt, safeZone, reach * 0.8);
  m._atkCd = Math.max(0, (m._atkCd || 0) - dt);
  if (left <= reach && m._atkCd <= 0) {
    m._atkCd = ATTACK_COOLDOWN_S;
    return { id: m.id, tg: [target.name], dmg: Math.max(1, Math.round(m.damage || 1)) };
  }
  return null;
}

/** حارس القافلة: لا يطارد، لكنه يرد على من ضربه إن كان بجواره */
function stepCaravanGuard(m, players, dt, now) {
  m._atkCd = Math.max(0, (m._atkCd || 0) - dt);
  if (!m._aggro || m._aggro.until <= now || m._atkCd > 0) return null;
  const p = players.find((q) => q.name === m._aggro.username);
  if (!p || Math.hypot(p.x - m.x, p.y - m.y) > attackReach(m) + 25) return null;
  m._atkCd = ATTACK_COOLDOWN_S;
  return { id: m.id, tg: [p.name], dmg: Math.max(1, Math.round(m.damage || 1)) };
}

module.exports = {
  fitMonster,
  DPS_HEADROOM,
  ARMY_DPS_ALLOWANCE,
  BUCKET_SECONDS,
  AGGRO_RANGE,
  LEASH_RANGE,
  ATTACK_COOLDOWN_S,
  ASSIST_MIN_SHARE,
  attackReach,
  dpsCapFromStats,
  createDamageLedger,
  applyDamage,
  damageShares,
  lootReceivers,
  splitLoot,
  resetCombatState,
  eligiblePlayers,
  moveToward,
  pickTarget,
  stepWildMonster,
  stepCaravanGuard,
};

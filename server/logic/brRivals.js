"use strict";

/**
 * =============================================================================
 *  🤖 الخصوم الآليون في المعركة الملكية
 * =============================================================================
 *  يكملون عدد المباراة إلى BR_FILL حين يقل اللاعبون، فيجد من يدخل وحده منافسين
 *  ويمكنه الفوز كآخر من يبقى. اسمهم يبدأ بـ🤖 فيعرف اللاعب أنهم آليون.
 *
 *  يعيشون في نسخة وحوش المباراة (server/logic/modeMonsters.js) بعلامة tag="rival":
 *  الضرر عليهم والمواضع والرسم تمر من القناة نفسها، وهنا سلوكهم فقط:
 *    - يتجولون داخل المنطقة ويتقاتلون فيما بينهم ومع اللاعبين
 *    - يعودون للداخل حين تضيق المنطقة، وتؤذيهم العاصفة مثل اللاعب
 *    - لا يهاجمون لاعبًا في أول START_GRACE_MS إلا إن بدأ هو، ولا يجتمع أكثر من
 *      MAX_ON_HUMAN منهم على لاعب واحد (وواحد فقط في أول ONE_ON_ONE_MS)
 *  السقوط والفوز يحسمهما server/logic/brMatch.js.
 * =============================================================================
 */

const { nearObstacle } = require("./mapObstacles");
const { HERO_IDS } = require("./heroChoice");

/** عدد المتنافسين في المباراة: اللاعبون الحقيقيون + الآليون */
const BR_FILL = 8;
const RIVAL_NAMES = ["صقر الرمال", "ذيب نجد", "برق الصحراء", "سيف الوادي", "عاصفة الربع", "ظل النخيل", "فارس الجبل", "رمح الغروب", "نمر الكثبان", "حارس البئر", "شهاب الليل", "ريح السموم"];
const RIVAL_WEAPONS = ["w1", "w3", "w4", "w6"]; // بلا أقواس: قتالهم من قريب

const START_GRACE_MS = 20 * 1000;
const SIGHT = 280;
const LOSE_SIGHT = 420;
const MAX_ON_HUMAN = 2;
/** في هذه المدة لا يهاجم اللاعب إلا واحد: يتعلم المبتدئ القتال قبل أن يُحاصر */
const ONE_ON_ONE_MS = 60 * 1000;
const WALK = 70;
const CHASE = 95;
const REACH = 52;
/** أقصر من مدى ضربة البطل (30)، فيرد اللاعب على من يهاجمه دون أن يتحرك */
const STAND = 24;
const HIT_EVERY_S = 1.3;
/** ضرر العاصفة: نسبة من الصحة كل ثانية (اللاعب يخسر 5 من 120 = 4%) */
const STORM_PER_S = 0.04;
/** ضربة آلي لآلي: نسبة من صحة الهدف */
const DUEL_HIT = 0.05;
/**
 * الآليون لا يصفّون بعضهم قبل أن يلقاهم اللاعب: [حتى الثانية، أقل عدد يبقى منهم].
 * اللاعب والعاصفة لا يقيدهما هذا الحد.
 */
const MIN_LEFT = [[60, 6], [110, 5], [160, 4], [210, 3], [260, 2], [Infinity, 1]];
/** من نجا من مبارزة تحت الحد يبتعد هذه المدة ويستعيد بعض صحته */
const TRUCE_MS = 12 * 1000;
const HEAL_PER_S = 0.02;
const ROCK_GAP = 18;

// ── صلابة الآليين وضررهم (قِيست بـ node scripts/br-sim.mjs) ──
/** ضربات بطل عادية يتحملها الآلي: تزيد من أول مستوى حتى المستوى FULL_LEVEL */
const HITS = [15, 19];
/** ضرر ضربته. صحة البطل هنا 120 ثابتة لكل المستويات، فلا يكبر الضرر مع المستوى كثيرًا */
const DAMAGE = [12, 18];
const FULL_LEVEL = 25;
/** من بقي من الآليين يشتد: ضربته تكبر من الثانية 45 حتى تتضاعف، فلا يكفي الوقوف والانتظار */
const LATE = { from: 45, full: 105, mult: 2 };
/** ضرر قاطع الطريق في المعركة الملكية: 7% من صحة البطل الثابتة */
const BANDIT_DAMAGE = 8;
/**
 * كم تزيد قدرة السلاح (js/combat/weapon-abilities.js) ضربته في المتوسط. رمح وسيف دمشقي
 * وفأس قدرتها تعمل مع كل ضربة، فكان صاحبها يُسقط الآلي بضربتين.
 */
const ABILITY_MULT = { w1: 1.22, w2: 1.14, w3: 3, w4: 5.5, w5: 1.29, w6: 6 };
/** أقل من 1: السلاح الأقوى يُسقط الآلي أسرع، لكن ليس بضربتين */
const STRIKE_SHARE = 0.7;

/** مضاعف صحة الآلي أمام سلاح اللاعب. stats = computePlayerStats */
function strikeFactor(weaponId, stats) {
  const crit = 1 + Math.min(1, Math.max(0, Number(stats?.critChance) || 0)) * Math.max(0, (Number(stats?.critMultiplier) || 1) - 1);
  const ability = Object.prototype.hasOwnProperty.call(ABILITY_MULT, weaponId) ? ABILITY_MULT[weaponId] : 1;
  return Math.pow(ability * crit, STRIKE_SHARE);
}

/** ضرر الآلي الآن حسب عمر المباراة */
function rivalHit(m, ageMs) {
  const k = Math.min(1, Math.max(0, (ageMs / 1000 - LATE.from) / (LATE.full - LATE.from)));
  return Math.max(1, Math.round(m.damage * (1 + (LATE.mult - 1) * k)));
}

/** قيمة بين طرفي المدى حسب مستوى اللاعب */
function byLevel([lo, hi], level) {
  return lo + (hi - lo) * Math.min(1, Math.max(0, (level - 1) / (FULL_LEVEL - 1)));
}

// المنطقة كما يحسبها العميل (js/world-br.js): نصف قطرها 45% من الخريطة، تضيق 80 كل 30ث حتى 100
const ZONE = { start: 0.45, shrink: 80, everyMs: 30 * 1000, min: 100 };

function zoneAt(elapsedMs, size = 2000) {
  const steps = Math.floor(Math.max(0, elapsedMs) / ZONE.everyMs);
  return { x: size / 2, y: size / 2, r: Math.max(ZONE.min, size * ZONE.start - ZONE.shrink * steps) };
}

function minLeft(ageMs) {
  return MIN_LEFT.find(([until]) => ageMs < until * 1000)[1];
}

/** أسماء مختلفة للآليين الذين يكملون العدد */
function rivalNames(humans, fill = BR_FILL, rand = Math.random) {
  // لا يأخذ آليٌّ اسم لاعب في المباراة نفسها
  const pool = RIVAL_NAMES.map((n) => `🤖 ${n}`).filter((n) => !humans.includes(n));
  const want = Math.max(0, Math.min(pool.length, fill - humans.length));
  const out = [];
  while (out.length < want) out.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
  return out;
}

/** نقطة عشوائية داخل المنطقة بعيدة عن الصخور */
function pointInZone(zone, rand, share = 0.8) {
  for (let i = 0; i < 20; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.sqrt(rand()) * zone.r * share;
    const x = zone.x + Math.cos(a) * d, y = zone.y + Math.sin(a) * d;
    if (!nearObstacle(x, y, 40)) return { x, y };
  }
  return { x: zone.x, y: zone.y };
}

/**
 * يجهّز الآلي. صحته ضربات من أقوى لاعب في المباراة (hitDmg = ضرره × strikeFactor)، ومهارته عشوائية:
 * بعضهم سهل وبعضهم ندّ.
 */
function makeRival(base, name, { level, hitDmg, zone, humans = [], rand = Math.random }) {
  const skill = 0.75 + rand() * 0.5;
  let at = pointInZone(zone, rand);
  for (let i = 0; i < 12 && humans.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 380); i++) at = pointInZone(zone, rand);
  const hp = Math.round(Math.max(120 + level * 6, hitDmg * byLevel(HITS, level)) * skill);
  return Object.assign(base, {
    name, tag: "rival", enemyId: "br_rival", radius: 16, color: "#8a5a2b",
    hero: HERO_IDS[Math.floor(rand() * HERO_IDS.length)],
    weapon: RIVAL_WEAPONS[Math.floor(rand() * RIVAL_WEAPONS.length)],
    hp, maxHp: hp, damage: Math.round(byLevel(DAMAGE, level) * skill),
    rewardMoney: 25, rewardGold: 8,
    x: at.x, y: at.y, spawnX: at.x, spawnY: at.y, _skill: skill, _side: rand() * Math.PI * 2,
  });
}

/** يمشي نحو الهدف ويلتف حول الصخور بدل عبورها */
function walk(m, tx, ty, speed, dt, stopAt = 0) {
  const d = Math.hypot(tx - m.x, ty - m.y);
  if (d <= stopAt + 0.5) return d;
  const step = Math.min(d - stopAt, speed * dt);
  const dir = Math.atan2(ty - m.y, tx - m.x);
  const stuck = nearObstacle(m.x, m.y, ROCK_GAP);
  for (const turn of [0, 0.5, 1, 1.5, 2]) {
    const side = m._turn || 1;
    for (const s of turn ? [side, -side] : [1]) {
      const x = m.x + Math.cos(dir + turn * s) * step, y = m.y + Math.sin(dir + turn * s) * step;
      if (!stuck && nearObstacle(x, y, ROCK_GAP)) continue;
      m.x = x; m.y = y;
      if (turn) m._turn = s; // يكمل الالتفاف من الجهة نفسها فلا يتردد
      return Math.hypot(tx - x, ty - y);
    }
  }
  return d;
}

function pickFoe(m, players, rivals, age, t) {
  const hitBy = m._aggro && m._aggro.until > t ? m._aggro.username : null;
  let best = null, bestD = Infinity;
  const consider = (foe, d, limit) => { if (d < limit && d < bestD) { best = foe; bestD = d; } };
  for (const p of players) {
    if (p.hiddenFrom?.(m)) continue;
    const d = Math.hypot(p.x - m.x, p.y - m.y);
    const others = rivals.filter((r) => r !== m && r.alive && r._target === p.name).length;
    // ضربة واسعة تصيب عدة آليين لا تجمعهم كلهم على ضاربهم: الحد نفسه يسري
    if (p.name === hitBy && d < LOSE_SIGHT && others < MAX_ON_HUMAN) return { human: p, x: p.x, y: p.y, key: p.name };
    if (age < START_GRACE_MS) continue;
    if (others >= (age < ONE_ON_ONE_MS ? 1 : MAX_ON_HUMAN)) continue;
    consider({ human: p, x: p.x, y: p.y, key: p.name }, d, m._target === p.name ? LOSE_SIGHT : SIGHT);
  }
  if ((m._truceUntil || 0) > t) return best;
  for (const r of rivals) {
    if (r === m || !r.alive || (r._truceUntil || 0) > t) continue;
    consider({ rival: r, x: r.x, y: r.y, key: r.id }, Math.hypot(r.x - m.x, r.y - m.y), m._target === r.id ? LOSE_SIGHT : SIGHT);
  }
  return best;
}

/**
 * خطوة آلي واحد. تعيد { ev?, dead? }:
 *  ev = هجوم للبث (على لاعب أو آلي)، dead = [{ m, by }] من سقط الآن بلا يد لاعب.
 */
function stepRival(m, { players, rivals, zone, age, dt, t, rand = Math.random }) {
  const out = { ev: null, dead: [] };
  const fromCenter = Math.hypot(m.x - zone.x, m.y - zone.y);
  if (fromCenter > zone.r) {
    m.hp -= m.maxHp * STORM_PER_S * dt;
    if (m.hp < 1) { out.dead.push({ m, by: "zone" }); return out; }
  }
  m._atkCd = Math.max(0, (m._atkCd || 0) - dt);
  // العاصفة أهم من القتال: من خرج أو كاد يعود للداخل أولًا
  if (fromCenter > zone.r - 25) {
    m._target = null; m._goal = null;
    walk(m, zone.x, zone.y, CHASE, dt);
    return out;
  }
  const foe = pickFoe(m, players, rivals, age, t);
  if (foe) {
    m._target = foe.key; m._goal = null;
    // كل آلي يقف في جهة من الهدف، فلا يتكدّسون فوق بعضهم
    walk(m, foe.x + Math.cos(m._side) * STAND, foe.y + Math.sin(m._side) * STAND, CHASE, dt, 4);
    if (Math.hypot(foe.x - m.x, foe.y - m.y) > REACH || m._atkCd > 0) return out;
    m._atkCd = HIT_EVERY_S;
    if (foe.human) { out.ev = { id: m.id, tg: [foe.key], dmg: rivalHit(m, age) }; return out; }
    const r = foe.rival;
    const dmg = Math.max(1, Math.round(r.maxHp * DUEL_HIT * m._skill * (0.7 + rand() * 0.6)));
    out.ev = { id: m.id, tg: [r.id], dmg };
    if (r.hp - dmg < 1 && rivals.filter((x) => x.alive).length <= minLeft(age)) {
      m._truceUntil = r._truceUntil = t + TRUCE_MS;
      return out;
    }
    r.hp -= dmg;
    if (r.hp < 1) out.dead.push({ m: r, by: m.name });
    return out;
  }
  m._target = null;
  if (m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + m.maxHp * HEAL_PER_S * dt);
  if (!m._goal || Math.hypot(m._goal.x - m.x, m._goal.y - m.y) < 30 || Math.hypot(m._goal.x - zone.x, m._goal.y - zone.y) > zone.r - 30) {
    m._goal = pointInZone(zone, rand);
  }
  walk(m, m._goal.x, m._goal.y, WALK, dt);
  return out;
}

module.exports = {
  BR_FILL, RIVAL_NAMES, RIVAL_WEAPONS, START_GRACE_MS, MAX_ON_HUMAN, BANDIT_DAMAGE, HITS, DAMAGE, ABILITY_MULT, LATE, strikeFactor, rivalHit,
  minLeft, zoneAt, rivalNames, makeRival, stepRival,
};

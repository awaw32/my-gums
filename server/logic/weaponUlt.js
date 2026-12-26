"use strict";

/**
 * =============================================================================
 *  💥 الضربة القاضية لكل سلاح (الخادم)
 * =============================================================================
 *  تُفتح حين يبلغ السلاح نجمة معينة، وتُشحن بالضرب والقتل، ثم تضرب كل عدو داخل
 *  دائرة حول البطل. لكل سلاح نمطه (نبضات، إبطاء، تثبيت، إجهاز، حرق، دفع).
 *
 *  العميل يرسل «weapon_ult» بلا أي رقم. الخادم يقرأ السلاح ونجومه وقوة اللاعب من
 *  حفظه الموثوق، ويحسب من أُصيب وبكم، ويرسل «weapon_ult_hit» لصاحبها. الشحن يعرضه
 *  العميل، والخادم يضمن حدًا أدنى بين ضربتين (ULT_MIN_GAP_MS) مهما أرسل الجوال.
 *
 *  اللاعبون الحقيقيون يصابون بنصيب محدود من دمهم لا يُسقطهم (server/logic/ultPvp.js).
 *
 *  ⚠️ ULTS مطابقة لـ js/combat/weapon-ult.js (tests/weapon-ult.test.js يحرس التطابق).
 * =============================================================================
 */

const { PLAYER_RADIUS, pulseShare, woundPlayer } = require("./ultPvp");

/**
 * unlock: النجمة التي تفتحها · radius: نصف القطر عند 3 نجوم
 * pulses: [[ثانية، مضاعف ضربة البطل], ...] · follow: الدائرة تتحرك مع البطل
 * sticky: النبضات بعد الأولى لا تصيب إلا من أصابته الأولى (حرق)
 * slow/slowS · stunS · execute: مضاعف لمن بقي له أقل من 30% · push: دفع بالبكسل
 */
const ULTS = {
  w1: { unlock: 2, radius: 120, pulses: [[0.3, 0.9], [0.65, 0.9], [1.0, 0.9]], follow: true },
  w2: { unlock: 2, radius: 155, pulses: [[0.45, 0.7], [0.8, 0.7], [1.15, 0.7], [1.5, 0.7]], slow: 0.45, slowS: 3 },
  w3: { unlock: 2, radius: 130, pulses: [[0.4, 2.6]], stunS: 2 },
  w4: { unlock: 2, radius: 125, pulses: [[0.35, 1.5], [0.7, 1.5]], follow: true, execute: 2 },
  w5: { unlock: 2, radius: 145, pulses: [[0.4, 1.6], [1.1, 0.4], [1.8, 0.4], [2.5, 0.4], [3.2, 0.4]], sticky: true },
  w6: { unlock: 2, radius: 140, pulses: [[0.45, 3.4]], stunS: 1.2, push: 60 },
};

/** تطور الضربة مع نجوم السلاح: خفيفة ⟵ قوية ⟵ عنيفة ⟵ ماكس (مضاعف الدائرة والضرر) */
const ULT_TIERS = {
  2: { radius: 0.85, power: 0.7 },
  3: { radius: 1, power: 1 },
  4: { radius: 1.14, power: 1.35 },
  5: { radius: 1.3, power: 1.8 },
};
/** منظور الأرض 2.5D: الدائرة المرسومة بيضاوية، والإصابة على شكلها نفسه */
const ULT_SQUASH = 0.72;
const ULT_EXECUTE_AT = 0.3;
/** أقل فاصل بين ضربتين على الخادم (العميل 12 ثانية؛ الهامش لتأخر الشبكة) */
const ULT_MIN_GAP_MS = 11000;
/** الخصم الآلي في المعركة الملكية لا يخسر من ضربة واحدة أكثر من هذا من صحته */
const ULT_RIVAL_CAP = 0.45;

/** ضربة السلاح عند نجمته، أو null إن لم تُفتح بعد */
function ultFor(weaponId, stars) {
  const u = Object.prototype.hasOwnProperty.call(ULTS, weaponId) ? ULTS[weaponId] : null;
  const s = Math.max(0, Math.min(5, Math.floor(Number(stars)) || 0));
  if (!u || s < u.unlock) return null;
  return {
    ...u, weaponId, stars: s, max: s === 5,
    radius: Math.round(u.radius * ULT_TIERS[s].radius),
    power: ULT_TIERS[s].power,
  };
}

/** هل النقطة داخل الدائرة؟ (حافة جسد الوحش تكفي) */
function inUltArea(ult, cx, cy, m) {
  return Math.hypot(m.x - cx, (m.y - cy) / ULT_SQUASH) <= ult.radius + (m.radius || 12) * 0.6;
}

/** ضرر نبضة على وحش */
function ultDamage(ult, mult, heroDamage, m) {
  let d = heroDamage * mult * ult.power;
  if (ult.execute && m.maxHp > 0 && m.hp / m.maxHp < ULT_EXECUTE_AT) d *= ult.execute;
  return Math.max(1, Math.round(d));
}

function isBossLike(m) {
  return !!(m.isMapBoss || m.isBoss || m.tag === "boss");
}

/** الإبطاء والتثبيت والدفع. الزعماء والخصوم الآليون لا يتأثرون (الضرر فقط) */
function applyControl(ult, m, cx, cy, now, canMoveTo = () => true) {
  if (isBossLike(m) || m.tag === "rival" || !m.alive) return;
  if (ult.stunS) m._stunUntil = Math.max(m._stunUntil || 0, now + ult.stunS * 1000);
  const slower = !(m._slowUntil > now) || m._slowK >= 1 - ult.slow; // الأقوى لا يلغيه الأضعف
  if (ult.slow && slower) { m._slowUntil = now + ult.slowS * 1000; m._slowK = 1 - ult.slow; }
  if (ult.push) {
    const dx = m.x - cx, dy = m.y - cy;
    const d = Math.hypot(dx, dy) || 1;
    const nx = m.x + (dx / d) * ult.push, ny = m.y + (dy / d) * ult.push;
    if (canMoveTo(nx, ny)) { m.x = nx; m.y = ny; }
  }
}

/** مضاعف سرعة الوحش الآن: 0 مثبَّت، أقل من 1 مبطَّأ */
function controlFactor(m, now) {
  if (m._stunUntil > now) return 0;
  return m._slowUntil > now ? m._slowK || 1 : 1;
}

/**
 * مُطلق الضربات. كل ضربة تُحفظ ونبضاتها تُنفّذ في وقتها من دورة الخادم.
 * @param {object} deps
 * @param {(c) => {monsters:object[], hit:(m, dmg:number, now:number)=>{applied:number, killed?:boolean}, canMoveTo?:Function}|null} deps.arenaOf
 *   وحوش خريطة اللاعب الآن وطريقة ضربها (العالم المفتوح أو نسخة النمط)
 * @param {(c, target:string|null) => object[]} deps.foesOf اللاعبون الذين يجوز أن تصيبهم الآن
 * @param {(c, msg) => void} deps.onHits يصل صاحب الضربة
 * @param {(victim, c, msg) => void} deps.onPlayerHit يصل اللاعب المصاب
 */
function createUltCaster({ arenaOf, foesOf = () => [], onHits = () => {}, onPlayerHit = () => {} }) {
  const active = [];

  function cast(c, { weaponId, stars, heroDamage, target = null }, now = Date.now()) {
    const ult = ultFor(weaponId, stars);
    if (!ult) return { ok: false, reason: "locked" };
    if (!Number.isFinite(c?.x) || !Number.isFinite(c?.y)) return { ok: false, reason: "position" };
    if (now - (c._ultAt ?? -Infinity) < ULT_MIN_GAP_MS) return { ok: false, reason: "cooldown" };
    c._ultAt = now;
    active.push({ c, ult, heroDamage: Math.max(1, Number(heroDamage) || 1), at: now, x: c.x, y: c.y, mode: c.mode || "campaign", target, next: 0, caught: null, caughtFoes: null, dealt: new Map() });
    return { ok: true, ult };
  }

  function pulse(a, mult, now) {
    const { c, ult } = a;
    const arena = arenaOf(c);
    if (ult.follow) { a.x = c.x; a.y = c.y; }
    const first = a.next === 0;
    const rows = [];
    const targets = (arena?.monsters || []).filter((m) => m.alive && !m._local && (ult.sticky && !first ? a.caught?.has(m) : inUltArea(ult, a.x, a.y, m)));
    if (first) a.caught = new Set(targets);
    for (const m of targets) {
      let dmg = ultDamage(ult, mult, a.heroDamage, m);
      if (m.tag === "rival") {
        const left = Math.floor((m.maxHp || 0) * ULT_RIVAL_CAP) - (a.dealt.get(m) || 0);
        dmg = Math.min(dmg, Math.max(0, left));
      }
      if (!dmg) continue;
      const r = arena.hit(m, dmg, now);
      if (!r?.applied) continue;
      a.dealt.set(m, (a.dealt.get(m) || 0) + r.applied);
      rows.push([m.id, r.applied, r.killed ? 1 : 0]);
      if (!r.killed) applyControl(ult, m, a.x, a.y, now, arena.canMoveTo);
    }
    const hurt = pulsePlayers(a, mult, now, first);
    if (rows.length || hurt.length) onHits(c, { type: "weapon_ult_hit", w: ult.weaponId, h: rows, ...(hurt.length ? { p: hurt } : {}) });
  }

  /** نصيب النبضة من اللاعبين داخل الدائرة: [[اسم، نصيب من دمه]] */
  function pulsePlayers(a, mult, now, first) {
    const { c, ult } = a;
    const foes = foesOf(c, a.target).filter((o) => (ult.sticky && !first
      ? a.caughtFoes?.has(o)
      : inUltArea(ult, a.x, a.y, { x: o.x, y: o.y, radius: PLAYER_RADIUS })));
    if (first) a.caughtFoes = new Set(foes);
    const out = [];
    for (const o of foes) {
      const share = woundPlayer(o, a, pulseShare(ult, mult), now);
      if (!share) continue;
      const p = Math.round(share * 1000) / 1000;
      out.push([o.username, p]);
      onPlayerHit(o, c, { type: "weapon_ult_hurt", w: ult.weaponId, p, n: a.next });
    }
    return out;
  }

  function step(now = Date.now()) {
    for (let i = active.length - 1; i >= 0; i--) {
      const a = active[i];
      // غادر أو سقط أو بدّل خريطته: ما بقي من الضربة يُلغى
      const gone = a.c._disconnectedAt || Number(a.c.downedUntil) > now || (a.c.mode || "campaign") !== a.mode;
      while (!gone && a.next < a.ult.pulses.length && now - a.at >= a.ult.pulses[a.next][0] * 1000) {
        pulse(a, a.ult.pulses[a.next][1], now);
        a.next++;
      }
      if (gone || a.next >= a.ult.pulses.length) active.splice(i, 1);
    }
  }

  return { cast, step, active };
}

module.exports = {
  ULTS, ULT_TIERS, ULT_SQUASH, ULT_EXECUTE_AT, ULT_MIN_GAP_MS, ULT_RIVAL_CAP,
  ultFor, inUltArea, ultDamage, applyControl, controlFactor, createUltCaster,
};

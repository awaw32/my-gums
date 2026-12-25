"use strict";

/**
 * 🎞️ تحريك البطل المركّب (hero-rig.js) بسلاسة من 16 وضعية ثابتة.
 *
 * قبلها: الإطار يُختار من الحالة لحظيًا فيقفز البطل بين الوضعيات، ودورة المشي تخلط
 * إطاري المشي والجري (أحجام مختلفة) كل 12px، والضربة كلها ~80ms لكل وضعية،
 * والسلاح «يقفز» من زاوية لأخرى.
 *
 * الآن (بصري بحت، يُشتق من الموضع وحالة الحركة نفسها، فيبدو متطابقًا عند كل اللاعبين):
 *  - مشية حسب السرعة: مشي (2،3) للبطيء وجري (4،5) للسريع، مع عتبتين كي لا يتأرجح بينهما،
 *    وخطوة كل مسافة ثابتة (طول خطوة حقيقي) لا كل زمن، فلا تنزلق القدمان.
 *  - انتقال ناعم بين الوضعيات: الإطار السابق يتلاشى تحت الجديد، والسلاح ينتقل بزاويته
 *    وموضعه بين الإطارين (بتجاوز خفيف في الضربة) بدل القفز.
 *  - الضربة بإيقاع: تهيئة (سحب للخلف) ← ضربة خاطفة ← متابعة ← حراسة قصيرة ثم عودة.
 *  - توقف بعد جري: انحناءة قصيرة (التأهب المنخفض) كأنه يكبح.
 *  - ارتداد خطوة متزامن مع الإطارات: يرتفع منتصف الخطوة وينضغط عند ملامسة الأرض.
 *  - أثر قوس السلاح (لون أثر السلاح) خلف النصل أثناء الضربة.
 */

import { STATE_FRAMES, WEAPON_RIG, rigFor, drawRiggedHero, GAME_WEAPON_FX, MOVE_FRAMES, moveSheet } from "./hero-rig.js";

// ── الإيقاع (مللي ثانية / بكسل لبطل ارتفاعه 52px) ──
export const RUN_ENTER = 85;      // px/ث: فوقها جري
export const RUN_EXIT = 65;       // px/ث: تحتها يعود للمشي
export const MOVE_MIN = 8;        // px/ث: تحتها وقوف
export const WALK_STEP_PX = 17;   // طول خطوة المشي
export const RUN_STEP_PX = 27;    // طول خطوة الجري (≈ 5 خطوات/ث بسرعة البطل 140)
export const SETTLE_MS = 160;     // انحناءة التوقف بعد الجري
export const IDLE_PERIOD_MS = 1500; // دورة التنفّس (إطارا الوقوف)

/** مراحل الضربة: [نهاية المرحلة بالمللي ثانية، الإطار] */
export const ATTACK_PHASES = [
  [80, STATE_FRAMES.windup],   // تهيئة: السلاح يُسحب للخلف
  [150, STATE_FRAMES.strike],  // الضربة خاطفة
  [300, STATE_FRAMES.follow],  // متابعة: النصل يكمل قوسه
  [370, 11],                   // حراسة قصيرة قبل العودة
];
export const ATTACK_MS = ATTACK_PHASES[ATTACK_PHASES.length - 1][0];

/**
 * مع لوحة الحركة: ضربة بإطارات وسيطة. السيف والرمح: تهيئة منخفضة ← منتصف القوس ← الضربة
 * الممدودة ← متابعة ← تعافٍ. الثقيل: رفع فوق الرأس ← منتصف ← ضربة ساحقة للأسفل ← تعافٍ.
 * الأقواس تبقى على إطارات الشد الأساسية. (كلها تنتهي في ATTACK_MS نفسه)
 */
export const MOVE_ATTACK_PHASES = {
  blade: [[70, MOVE_FRAMES.windupLow], [115, MOVE_FRAMES.midSwing], [190, STATE_FRAMES.strike], [300, STATE_FRAMES.follow], [ATTACK_MS, MOVE_FRAMES.recover]],
  heavy: [[85, STATE_FRAMES.windup], [130, MOVE_FRAMES.midSwing], [260, MOVE_FRAMES.slam], [ATTACK_MS, MOVE_FRAMES.recover]],
};
MOVE_ATTACK_PHASES.pole = MOVE_ATTACK_PHASES.blade;
export const START_MS = 120; // انطلاقة مائلة للأمام عند بدء الجري من الوقوف
const ATK_DUR_MS = 260; // = ATK_DUR في entity-motion.js (لتقدير بداية ضربة رأيناها في منتصفها)

/** مدة الانتقال إلى إطار حسب نوعه */
const BLEND_MS = { attack: 45, idle: 520, step: 95, settle: 70, hurt: 0, other: 110 };
const TRAIL_MS = 120;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut = (t) => 1 - (1 - t) * (1 - t);
/** تجاوز خفيف ثم استقرار (للضربة) */
const easeOutBack = (t) => { const c = 1.6; const u = t - 1; return 1 + (c + 1) * u * u * u + c * u * u; };

function lerpAngle(a, b, t) {
  let d = ((b - a + 540) % 360) - 180;
  return a + d * t;
}

/** إعداد السلاح بين إطارين (t = 0 → الأول، 1 → الثاني) */
export function blendRig(ra, rb, t) {
  if (!ra || t >= 1) return rb;
  if (!rb) return ra;
  return {
    x: ra.x + (rb.x - ra.x) * t,
    y: ra.y + (rb.y - ra.y) * t,
    angle: lerpAngle(ra.angle, rb.angle, t),
    scale: ra.scale + (rb.scale - ra.scale) * t,
    inFront: t < 0.5 ? ra.inFront : rb.inFront,
  };
}

function rigState(ent) {
  let r = ent._rig;
  if (!r) {
    r = ent._rig = {
      cur: -1, prev: -1, at: 0, dur: 0, kind: "other",
      gait: "walk", wasMoving: false, settleUntil: 0,
      atkAt: -1e9, lastAtk: 0, trail: [], startUntil: 0,
    };
  }
  return r;
}

/**
 * الإطار المطلوب الآن وصنفه (لاختيار مدة الانتقال). يحدّث حالة الضربة والمشية.
 * @returns {{frame:number, kind:string, stepLen:number}}
 */
function targetFrame(ent, r, now, scale, mv, kind) {
  if (ent?.downed || ent?.dead) return { frame: mv ? MOVE_FRAMES.fallen : STATE_FRAMES.down, kind: "hurt" };
  const m = ent._mo;
  if (!m) return { frame: STATE_FRAMES.idle[0], kind: "idle" };

  // ضربة جديدة = ارتفاع atk (kickAttack يضعها 1). إن رأيناها في منتصفها نقدّر بدايتها.
  const atk = m.atk || 0;
  if (atk > r.lastAtk + 0.15) r.atkAt = now - (1 - atk) * ATK_DUR_MS;
  r.lastAtk = atk;

  // إصابة: أول لحظاتها ارتداد قوي (لوحة الحركة) ثم ألم
  if (m.hit > 0.35) return { frame: mv && m.hit > 0.7 ? MOVE_FRAMES.knockback : STATE_FRAMES.hurt, kind: "hurt" };

  const sinceAtk = now - r.atkAt;
  if (sinceAtk >= 0 && sinceAtk < ATTACK_MS) {
    const phases = (mv && MOVE_ATTACK_PHASES[kind]) || ATTACK_PHASES;
    for (const [end, frame] of phases) {
      if (sinceAtk < end) return { frame, kind: "attack" };
    }
  }

  const speed = m.speed || 0;
  if (speed > MOVE_MIN) {
    if (r.gait === "walk" && speed > RUN_ENTER) r.gait = "run";
    else if (r.gait === "run" && speed < RUN_EXIT) r.gait = "walk";
    if (!r.wasMoving) r.startUntil = now + START_MS;
    r.wasMoving = true;
    const run = r.gait === "run";
    const stepLen = (run ? RUN_STEP_PX : WALK_STEP_PX) * scale;
    if (mv && now < r.startUntil && speed < RUN_ENTER) return { frame: MOVE_FRAMES.start, kind: "settle" };
    // لوحة الحركة: 4 إطارات لكل دورة (خطوتان)، فإطار كل نصف خطوة
    const frames = mv ? (run ? MOVE_FRAMES.run : MOVE_FRAMES.walk) : (run ? [4, 5] : [2, 3]);
    const per = mv ? stepLen / 2 : stepLen;
    const n = frames.length;
    const i = Math.floor((m.dist || 0) / per) % n;
    return { frame: frames[i < 0 ? i + n : i], kind: "step", stepLen, framePx: per };
  }
  // توقف بعد جري: انحناءة كبح قصيرة
  if (r.wasMoving) {
    r.wasMoving = false;
    if (r.gait === "run") r.settleUntil = now + SETTLE_MS;
    r.gait = "walk";
  }
  if (now < r.settleUntil) return { frame: mv ? MOVE_FRAMES.brake : 6, kind: "settle" };
  if (ent._victory) return { frame: STATE_FRAMES.victory, kind: "other" };
  const idle = STATE_FRAMES.idle;
  return { frame: idle[Math.floor(now / (IDLE_PERIOD_MS / 2)) % idle.length], kind: "idle" };
}

/**
 * حالة الرسم للبطل المركّب في هذا الإطار.
 * @param {object} ent كائن له _mo (من stepMotion)
 * @param {number} now ms
 * @param {number} height ارتفاع البطل المرسوم (يكبّر طول الخطوة معه)
 * @param {number} weapon خانة السلاح (-1 بلا سلاح)
 * @returns {{frame:number, prevFrame:number, blend:number, rig:object|null, bob:number, sx:number, sy:number, attacking:boolean}}
 */
export function rigAnimate(ent, now, height = 52, weapon = -1, hero = null) {
  const r = rigState(ent);
  const scale = Math.max(0.5, height / 52);
  const mv = !!(hero && moveSheet(hero));
  const kind = weapon >= 0 ? (WEAPON_RIG[weapon]?.kind || "blade") : "blade";
  const t = targetFrame(ent, r, now, scale, mv, kind);

  if (t.frame !== r.cur) {
    // في منتصف انتقال: نبدأ من الإطار الأقرب ظهورًا كي لا يومض
    const midBlend = r.dur > 0 ? clamp01((now - r.at) / r.dur) : 1;
    r.prev = r.cur >= 0 ? (midBlend < 0.5 && r.prev >= 0 ? r.prev : r.cur) : -1;
    r.cur = t.frame;
    r.at = now;
    r.kind = t.kind;
    let dur = BLEND_MS[t.kind] ?? BLEND_MS.other;
    if (t.kind === "step") {
      // نصف زمن الخطوة على الأكثر، كي يكتمل الانتقال قبل الخطوة التالية
      const stepMs = ((t.framePx || t.stepLen) / Math.max(1, ent._mo?.speed || 1)) * 1000;
      dur = Math.min(dur, stepMs * 0.5);
    }
    r.dur = dur;
  }
  const raw = r.dur > 0 ? clamp01((now - r.at) / r.dur) : 1;
  const blend = r.kind === "idle" ? raw * raw * (3 - 2 * raw) : easeOut(raw);

  // السلاح ينتقل بين وضعيتي الإطارين؛ الضربة بتجاوز خفيف (نصل «يلسع» ثم يستقر)
  let rig = null;
  if (weapon >= 0) {
    const rb = rigFor(r.cur, weapon, hero || undefined);
    if (r.prev >= 0 && raw < 1) {
      const wt = r.kind === "attack" ? easeOutBack(raw) : blend;
      rig = blendRig(rigFor(r.prev, weapon, hero || undefined), rb, wt);
    } else rig = rb;
  }

  // ارتداد الخطوة متزامن مع الإطارات: أعلى منتصف الخطوة، انضغاط عند الملامسة
  let bob = 0, sx = 1, sy = 1;
  const m = ent._mo;
  if (t.kind === "step" && m) {
    const p = ((m.dist || 0) % t.stepLen) / t.stepLen;
    const lift = Math.sin(Math.PI * p);
    const amt = r.gait === "run" ? 1 : 0.55;
    bob = -lift * 2.4 * scale * amt;
    const contact = Math.max(0, 1 - lift * 2.2);
    sx = 1 + 0.035 * contact * amt;
    sy = 1 - 0.045 * contact * amt;
  } else if (t.kind === "settle") {
    const k = clamp01((r.settleUntil - now) / SETTLE_MS);
    sx = 1 + 0.05 * k;
    sy = 1 - 0.06 * k;
  }

  r.bob = bob;
  r.moving = t.kind === "step";
  return { frame: r.cur, prevFrame: r.prev, blend: raw >= 1 ? 1 : blend, rig, bob, sx, sy, attacking: r.kind === "attack" };
}

/**
 * 🌑 ظل حي للبطل المركّب: يتسع مع خطوة الجري ويصغر ويخفت حين يرتفع الجسد.
 * يُقرأ من آخر إطار رُسم (الظل يُرسم قبل الجسد). @returns {{w:number, a:number}}
 */
export function rigShadow(ent) {
  const r = ent?._rig;
  if (!r) return { w: 1, a: 1 };
  const up = Math.min(1, -(r.bob || 0) / 6);
  const stride = r.moving ? (r.gait === "run" ? 1.14 : 1.06) : 1;
  return { w: stride * (1 - 0.12 * up), a: 1 - 0.3 * up };
}

/** ألوان أثر قوس السلاح حسب أثر سلاح اللعبة (GAME_WEAPON_FX) */
const TRAIL_RGB = { 0: "255,250,235", 1: "130,200,255", 2: "205,140,255", 3: "255,214,110", 4: "255,150,70", 8: "236,204,150" };

/** يضيف نقطة لأثر النصل (إحداثيات محلية للبطل) ويحذف القديم */
export function pushSwingTrail(trail, tip, now, active) {
  for (let i = trail.length - 1; i >= 0; i--) if (now - trail[i].t > TRAIL_MS) trail.splice(i, 1);
  if (active && tip) {
    const last = trail[trail.length - 1];
    if (!last || Math.hypot(last.x - tip.x, last.y - tip.y) > 1.5) trail.push({ x: tip.x, y: tip.y, hx: tip.hx, hy: tip.hy, t: now });
    if (trail.length > 14) trail.shift();
  }
  return trail;
}

/** يرسم أثر قوس النصل: شريط بين المقبض ورأس السلاح يتلاشى مع العمر */
export function drawSwingTrail(ctx, trail, now, rgb = "255,250,235") {
  if (!trail || trail.length < 2) return;
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i];
    const life = 1 - (now - b.t) / TRAIL_MS;
    if (life <= 0) continue;
    // الشريط من ثلث الطريق نحو المقبض حتى الرأس، فيبدو كقوس النصل لا كمروحة
    const ia = { x: a.x + (a.hx - a.x) * 0.55, y: a.y + (a.hy - a.y) * 0.55 };
    const ib = { x: b.x + (b.hx - b.x) * 0.55, y: b.y + (b.hy - b.y) * 0.55 };
    ctx.fillStyle = `rgba(${rgb},${(0.55 * life * (i / trail.length)).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(ib.x, ib.y);
    ctx.lineTo(ia.x, ia.y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * يرسم البطل المركّب متحركًا بسلاسة. ctx في نقطة القدمين بعد applyPose (الوجه لليمين).
 * @param {object} look من heroLookFor (hero, weapon, fx)
 * @param {{height?:number, flash?:number, trail?:boolean, now?:number}} o
 * @returns {boolean} false إن لم تُحمّل لوحة البطل بعد
 */
export function drawAnimatedHero(ctx, ent, look, { height = 52, flash = 0, trail = true, now } = {}) {
  const t = now ?? (typeof performance !== "undefined" ? performance.now() : Date.now());
  const a = rigAnimate(ent, t, height, look.weapon, look.hero);
  ctx.save();
  if (a.bob || a.sx !== 1 || a.sy !== 1) {
    ctx.translate(0, a.bob);
    ctx.scale(a.sx, a.sy);
  }
  const out = {};
  const ok = drawRiggedHero(ctx, { ...look, frame: a.frame, prevFrame: a.prevFrame, blend: a.blend, rig: a.rig, height, flash, out });
  if (ok && look.weapon >= 0) {
    const kind = WEAPON_RIG[look.weapon]?.kind;
    const melee = kind !== "bow" && kind !== "crossbow";
    const swinging = a.attacking && a.frame !== STATE_FRAMES.windup && a.frame !== 11
      && a.frame !== MOVE_FRAMES.windupLow && a.frame !== MOVE_FRAMES.recover;
    const tr = pushSwingTrail(ent._rig.trail, out.tip, t, trail && melee && swinging);
    if (trail && tr.length > 1) drawSwingTrail(ctx, tr, t, TRAIL_RGB[look.fx] || TRAIL_RGB[GAME_WEAPON_FX.w1]);
  }
  ctx.restore();
  return ok;
}

/**
 * انتقال ناعم عام لإطار يُختار من الخارج (اللوبي مثلًا): holder يحفظ الحالة.
 * @returns {{frame:number, prevFrame:number, blend:number}}
 */
export function frameTween(holder, frame, now, dur = 260) {
  const s = holder._ft || (holder._ft = { cur: frame, prev: -1, at: now });
  if (frame !== s.cur) {
    s.prev = s.cur;
    s.cur = frame;
    s.at = now;
  }
  const b = dur > 0 ? clamp01((now - s.at) / dur) : 1;
  return { frame: s.cur, prevFrame: b < 1 ? s.prev : -1, blend: b * b * (3 - 2 * b) };
}

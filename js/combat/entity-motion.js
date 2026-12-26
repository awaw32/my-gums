"use strict";

/**
 * 🎬 حركة إجرائية للصور الثابتة (القائد، الجنود، الوحوش، اللاعبون الآخرون).
 *
 * صور الخريطة إطار واحد بلا أرجل متحركة، فكانت تنزلق على الأرض. هنا نشتق من
 * الموضع وحده «وضعية» كل إطار: خطوة تقفز مع المسافة المقطوعة، تمايل خفيف،
 * انضغاط عند ملامسة الأرض، تنفّس أثناء الوقوف، استدارة ناعمة بدل الانقلاب
 * الفوري، اندفاعة عند الهجوم، وارتداد مع وميض أبيض عند تلقي الضربة.
 *
 * بصري بحت: لا يغيّر x/y الحقيقية ولا أي رقم في القتال.
 */

const STRIDE_RAD_PER_PX = 0.2;   // خطوة كاملة (π) كل ~16px
const WALK_FULL_SPEED = 35;     // px/s تعطي حركة مشي كاملة
const TURN_RATE = 12;           // سرعة الاستدارة (1/ث) ≈ 0.15ث للالتفاف
const HIT_DUR = 0.32;           // مدة ارتداد الضربة (ث)
const ATK_DUR = 0.26;           // مدة اندفاعة الهجوم (ث)
const MAP_BOSS_ATK_DUR = 0.8;   // زعيم الخريطة: مطرقة ثقيلة تُرفع ثم تهوي
const TELEPORT_PX = 80;         // قفزة أكبر من هذا في إطار = نقل لا مشي
// 🎞️ إطار مشي جديد كل هذا القدر من البكسلات (× حجم الكائن): الأرجل تتبع الأرض.
// كانت الإطارات تتبدل كل ~8px فتبدو الأرجل مرتجفة (~18 إطارًا/ث عند الجري).
export const FRAME_PX = 12;
const LEAN = 0.05;              // ميل الجسد للأمام أثناء الجري
const ACC_FULL = 500;           // px/ث² تعطي ميل التسارع كاملًا
const ACC_LEAN = 0.09;          // ميل التسارع الأقصى (راديان)

function seedOf(ent) {
  const s = String(ent.id ?? ent.username ?? ent.name ?? "");
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (h % 1000) / 1000 * Math.PI * 2;
}

function state(ent, now) {
  let m = ent._mo;
  if (!m) {
    m = ent._mo = {
      t: now, px: ent.x, py: ent.y, phase: 0, speed: 0,
      face: ent.facing || 1, hit: 0, hx: 0, hy: 0, atk: 0, ax: 0, ay: 0, dist: 0, k: 1, acc: 0,
      lastHp: ent.hp, seed: seedOf(ent),
    };
  }
  return m;
}

/** يحدّث حالة الحركة مرة لكل إطار رسم. now بالمللي ثانية */
export function stepMotion(ent, now) {
  const m = state(ent, now);
  const dt = Math.max(0, Math.min(0.1, (now - m.t) / 1000));
  if (dt === 0 && m.t === now && m._stepped) return m;
  m.t = now;
  m._stepped = true;

  let dist = Math.hypot(ent.x - m.px, ent.y - m.py);
  if (dist > TELEPORT_PX) dist = 0;
  m.px = ent.x;
  m.py = ent.y;

  const inst = dt > 0 ? dist / dt : m.speed;
  const prevSpeed = m.speed;
  m.speed += (inst - m.speed) * Math.min(1, dt * 10);
  // تسارع ناعم (px/ث²): ميل للأمام عند الانطلاق وللخلف عند الكبح
  if (dt > 0) {
    const acc = (m.speed - prevSpeed) / dt;
    m.acc = (m.acc || 0) + (acc - (m.acc || 0)) * Math.min(1, dt * 8);
  }
  m.phase += dist * STRIDE_RAD_PER_PX;
  m.dist += dist;
  if (m.speed < 4) {
    // عند التوقف تكمل القدم خطوتها لتهبط على الأرض بدل التجمد في الهواء
    const rest = Math.round(m.phase / Math.PI) * Math.PI;
    m.phase += (rest - m.phase) * Math.min(1, dt * 10);
  }

  const target = ent.facing < 0 ? -1 : 1;
  const step = TURN_RATE * dt * 2;
  if (Math.abs(target - m.face) <= step) m.face = target;
  else m.face += Math.sign(target - m.face) * step;

  // أي نقص في الصحة (حتى لو جاء من الخادم) يعطي ارتدادًا ووميضًا
  if (typeof ent.hp === "number" && typeof m.lastHp === "number" && ent.hp < m.lastHp - 0.5 && m.hit < 0.5) {
    m.hit = 1;
  }
  m.lastHp = ent.hp;

  m.hit = Math.max(0, m.hit - dt / HIT_DUR);
  m.atk = Math.max(0, m.atk - dt / (ent.isMapBoss ? MAP_BOSS_ATK_DUR : ATK_DUR));
  return m;
}

/** ضربة على الكائن من نقطة (fromX, fromY): يرتد بعيدًا عنها ويومض */
export function kickHit(ent, fromX, fromY, strength = 1) {
  if (!ent) return;
  const m = state(ent, typeof performance !== "undefined" ? performance.now() : Date.now());
  const dx = ent.x - (fromX ?? ent.x), dy = ent.y - (fromY ?? ent.y);
  const d = Math.hypot(dx, dy) || 1;
  m.hx = (dx / d) * Math.max(0.4, Math.min(1.6, strength));
  m.hy = (dy / d) * Math.max(0.4, Math.min(1.6, strength)) * 0.6;
  m.hit = 1;
  m.lastHp = ent.hp;
}

/** الكائن يهاجم نحو (toX, toY): اندفاعة قصيرة وعودة */
export function kickAttack(ent, toX, toY) {
  if (!ent) return;
  const m = state(ent, typeof performance !== "undefined" ? performance.now() : Date.now());
  const dx = (toX ?? ent.x) - ent.x, dy = (toY ?? ent.y) - ent.y;
  const d = Math.hypot(dx, dy) || 1;
  m.ax = dx / d;
  m.ay = (dy / d) * 0.6;
  m.atk = 1;
}

/**
 * وضعية الرسم الحالية. size = نصف قطر الكائن تقريبًا (يكبّر السعات مع الحجم).
 * تعيد: إزاحة (ox, oy)، دوران rot، مقياس sx/sy، اتجاه face (−1..1)، وميض flash (0..1)،
 * ومقياس الظل shadow.
 */
export function getPose(ent, now, size = 16, animated = false) {
  const m = ent._mo || state(ent, now);
  const k = Math.max(0.6, Math.min(2.2, size / 16));
  m.k = k;
  // الكائن ذو لوحة مشي حقيقية يحرّك رجليه بنفسه، فنخفف القفز والتمايل الإجرائي
  const walk = Math.min(1, m.speed / WALK_FULL_SPEED) * (animated ? 0.3 : 1);
  const s = Math.sin(m.phase);
  const lift = Math.abs(s);
  const contact = 1 - lift;

  let ox = 0;
  let oy = -lift * 3.2 * k * walk;
  // تمايل الخطوة + ميل خفيف للأمام مع السرعة (الدوران قبل القلب، فنضربه في جهة الوجه)
  let rot = s * 0.075 * walk + LEAN * Math.min(1, m.speed / WALK_FULL_SPEED) * Math.sign(m.face || 1);

  // ↗️ ميل التسارع: ينحني للأمام لحظة الانطلاق ويميل للخلف ويقصر قليلًا عند الكبح
  const accN = Math.max(-1, Math.min(1, (m.acc || 0) / ACC_FULL));
  rot += accN * ACC_LEAN * Math.sign(m.face || 1);

  const breathe = Math.sin(now * 0.0024 + m.seed) * (1 - walk);
  let sx = 1 - 0.014 * breathe + 0.045 * contact * walk;
  let sy = 1 + 0.022 * breathe - 0.06 * contact * walk;
  if (accN < 0) { sy *= 1 + 0.04 * accN; sx *= 1 - 0.03 * accN; }

  if (m.atk > 0) {
    // ارتفاع سريع ثم عودة: sin على (1 − atk) يعطي قمة في المنتصف
    const p = 1 - m.atk;
    const lunge = Math.sin(Math.PI * Math.min(1, p * 1.4));
    ox += m.ax * lunge * 7 * k;
    oy += m.ay * lunge * 7 * k - lunge * 1.5 * k;
    sx *= 1 + 0.1 * lunge;
    sy *= 1 - 0.07 * lunge;
    rot += m.ax * 0.14 * lunge;
  }

  let flash = 0;
  if (m.hit > 0) {
    const h = m.hit;
    // زعيم الخريطة ضخم ويُضرب بلا توقف: ارتداد ووميض خفيفان، وإلا بقي ظلًا أبيض طوال القتال
    const soft = ent.isMapBoss ? 0.25 : 1;
    const knock = h * h * soft;
    ox += m.hx * knock * 8 * k;
    oy += m.hy * knock * 8 * k;
    sx *= 1 + 0.14 * knock;
    sy *= 1 - 0.12 * knock;
    rot -= m.hx * 0.12 * knock;
    flash = (h > 0.6 ? 1 : h / 0.6) * soft;
  }

  const shadow = Math.max(0.6, 1 - (-oy) / (14 * k));
  const face = Math.sign(m.face || 1) * Math.max(0.18, Math.abs(m.face));
  return { ox, oy, rot, sx, sy, face, flash, shadow };
}

/**
 * 🎞️ إطار لوحة الحركة (8 إطارات: 0-3 مشي، 4 وقوف، 5 تحضير، 6 ضربة، 7 تألم)
 * من حالة الحركة نفسها: التألم أولًا، ثم الهجوم، ثم المشي، وإلا الوقوف.
 */
export function animFrame(ent) {
  const m = ent?._mo;
  if (!m) return 4;
  // زعيم الخريطة يضربه لاعبون كثيرون معًا: وضعية التألم كانت ستخفي مشيه وضربته، فيكفيه الوميض
  if (m.hit > 0.35 && !ent.isMapBoss) return 7;
  if (m.atk > 0) {
    const p = 1 - m.atk;
    return p < 0.3 ? 5 : p < 0.8 ? 6 : 4;
  }
  if (m.speed > 8) return walkCycleIndex(m, 4);
  return 4;
}

/** رقم إطار المشي (0..n-1) من المسافة المقطوعة، بإيقاع ثابت لكل بكسل */
export function walkCycleIndex(m, n) {
  if (!m || !n) return 0;
  const f = Math.floor((m.dist || 0) / (FRAME_PX * (m.k || 1))) % n;
  return f < 0 ? f + n : f;
}

/**
 * يطبّق الوضعية على ctx (المُزاح مسبقًا إلى موضع الكائن) حول القدمين footY.
 * يجب أن يُستدعى داخل save/restore.
 */
export function applyPose(ctx, pose, footY = 0) {
  ctx.translate(pose.ox, pose.oy + footY);
  if (pose.rot) ctx.rotate(pose.rot);
  ctx.scale(pose.sx * pose.face, pose.sy);
  ctx.translate(0, -footY);
}

/** مدة الانتقال (ms) إلى إطار لوحة الحركة ذات الثمانية إطارات */
function sheetBlendMs(frame) {
  if (frame === 7) return 0;            // التألم فوري (يصاحبه الوميض)
  if (frame === 5 || frame === 6) return 45; // تحضير/ضربة: خاطف
  if (frame <= 3) return 80;            // خطوة مشي
  return 110;                           // عودة للوقوف
}

/**
 * 🎞️ انتقال ناعم بين إطارات لوحة الحركة: يتذكر الإطار السابق ويعيد نسبة المزج.
 * @returns {{prev:number, blend:number}} prev = -1 إن لا انتقال جاريًا
 */
export function sheetFrameBlend(ent, frame, now) {
  if (!ent || typeof ent !== "object" || ent.frame !== undefined) return { prev: -1, blend: 1 };
  let s = ent._af;
  if (!s) s = ent._af = { cur: frame, prev: -1, at: now, dur: 0 };
  if (frame !== s.cur) {
    s.prev = s.cur;
    s.cur = frame;
    s.at = now;
    s.dur = sheetBlendMs(frame);
  }
  if (s.prev < 0 || s.dur <= 0) return { prev: -1, blend: 1 };
  const b = (now - s.at) / s.dur;
  if (b >= 1) { s.prev = -1; return { prev: -1, blend: 1 }; }
  return { prev: s.prev, blend: 1 - (1 - b) * (1 - b) };
}

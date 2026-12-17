"use strict";

/**
 * 🏃 حركة ناعمة للبطل والجيش (منطق بحت بلا رسم، قابل للاختبار).
 *
 * قبلها: البطل يبدأ ويتوقف بسرعة كاملة فجأة، وينعطف بزاوية حادة عند كل نقطة
 * في المسار. الجنود يلاحقون نقاطًا مسجلة «كل إطار» (فيختلف تباعدهم حسب سرعة
 * الجوال)، ثم يقفز هدفهم لدائرة حول البطل لحظة توقفه، ويتبدل اتجاه وجوههم
 * يمينًا ويسارًا مع كل اهتزاز صغير، والبطيئون منهم (الدرع والحصار) يتأخرون.
 *
 * الآن:
 *  - تسارع وتباطؤ ناعمان (السرعة تقترب من المطلوبة أسيًا).
 *  - انعطاف منحنٍ: تجاوز نقطة المسار حين نعبرها بدل الدوران حولها.
 *  - تباطؤ عند الوصول للنقطة الأخيرة.
 *  - أثر بالمسافة (لا بالإطار): الجيش يسير طابورًا من صفين خلف البطل بمسافات
 *    ثابتة، ويبقى بالشكل نفسه حين يقف البطل.
 *  - تباعد بين الجنود كي لا يتكدسوا، وسرعة لحاق مؤقتة لمن تأخر.
 *  - اتجاه الوجه يتبدل فقط مع حركة أفقية واضحة.
 */

export const LEADER_ACCEL = 14;       // 1/ث: سرعة اقتراب السرعة الفعلية من المطلوبة
export const LEADER_ARRIVE_PX = 34;   // يبدأ التباطؤ قبل الوصول بهذه المسافة
export const UNIT_ACCEL = 9;
export const TRAIL_STEP_PX = 6;       // نقطة أثر كل 6px يقطعها البطل
export const TRAIL_MAX = 120;         // ≈ 720px من الأثر
export const ROW_GAP_PX = 20;         // المسافة بين صفوف الطابور
export const FIRST_ROW_PX = 28;       // الصف الأول خلف البطل
export const SIDE_GAP_PX = 13;        // نصف المسافة بين جنديي الصف
export const FACE_MIN_VX = 18;        // px/ث أفقيًا كي يلتفت الجندي

const expK = (rate, dt) => 1 - Math.exp(-rate * Math.max(0, dt));

/** يقرّب السرعة (vx, vy) من الاتجاه المطلوب بسرعة speed */
export function steerVelocity(vx, vy, dirX, dirY, speed, dt, accel = LEADER_ACCEL) {
  const k = expK(accel, dt);
  return {
    vx: (vx || 0) + (dirX * speed - (vx || 0)) * k,
    vy: (vy || 0) + (dirY * speed - (vy || 0)) * k,
  };
}

/** هل نتقدم للنقطة التالية؟ (وصلنا قربها، أو تجاوزناها باتجاه التي بعدها) */
export function shouldAdvanceWaypoint(x, y, wp, next, reach = 10) {
  const dx = wp.x - x, dy = wp.y - y;
  if (Math.hypot(dx, dy) < reach) return true;
  if (!next) return false;
  // نحن بعد النقطة إذا كان المتجه نحوها يعاكس اتجاه المقطع التالي
  const sx = next.x - wp.x, sy = next.y - wp.y;
  return dx * sx + dy * sy < 0 && Math.hypot(dx, dy) < 40;
}

/** عامل التباطؤ عند الاقتراب من آخر نقطة (0.3..1) */
export function arriveFactor(dist, arrivePx = LEADER_ARRIVE_PX) {
  return Math.max(0.3, Math.min(1, dist / arrivePx));
}

// ── أثر البطل بالمسافة ──

/** يضيف نقطة للأثر إن ابتعد البطل كفاية عن آخر نقطة (الأحدث أولًا) */
export function pushTrail(trail, x, y, step = TRAIL_STEP_PX, max = TRAIL_MAX) {
  const last = trail[0];
  if (!last) { trail.unshift({ x, y }); return true; }
  const d = Math.hypot(x - last.x, y - last.y);
  if (d > 90) {
    // انتقال (إحياء، دخول نمط): أثر جديد بدل خط طويل عبر الخريطة
    trail.length = 0;
    trail.unshift({ x, y });
    return true;
  }
  if (d < step) return false;
  trail.unshift({ x, y });
  if (trail.length > max) trail.length = max;
  return true;
}

/**
 * النقطة على الأثر بعد مسافة back من البطل (hx, hy)، مع اتجاه الأثر عندها.
 * إن كان الأثر أقصر يُمد على استقامة آخر اتجاه (أو خلف وجه البطل).
 */
export function pointBehind(trail, hx, hy, back, facing = 1) {
  let px = hx, py = hy, left = back;
  let dirX = -(facing < 0 ? -1 : 1), dirY = 0; // «للخلف» = عكس الوجه
  for (let i = 0; i < trail.length; i++) {
    const p = trail[i];
    const seg = Math.hypot(p.x - px, p.y - py);
    if (seg > 0.001) {
      dirX = (p.x - px) / seg;
      dirY = (p.y - py) / seg;
      if (seg >= left) return { x: px + dirX * left, y: py + dirY * left, dirX, dirY };
      left -= seg;
      px = p.x;
      py = p.y;
    }
  }
  return { x: px + dirX * left, y: py + dirY * left, dirX, dirY };
}

/** خانة الجندي i في طابور من صفين: كم خلف البطل، وأي جهة */
export function columnSlot(i) {
  const row = Math.floor(i / 2);
  const side = i % 2 === 0 ? -1 : 1;
  return { back: FIRST_ROW_PX + row * ROW_GAP_PX, side: side * SIDE_GAP_PX * (row % 2 ? 1.15 : 1) };
}

/** هدف الجندي i في الطابور خلف البطل */
export function columnTarget(trail, hx, hy, i, facing = 1) {
  const s = columnSlot(i);
  const p = pointBehind(trail, hx, hy, s.back, facing);
  // العمودي على اتجاه الأثر (مضغوط رأسيًا لمنظور 2.5D)
  const nx = -p.dirY, ny = p.dirX;
  return { x: p.x + nx * s.side, y: p.y + ny * s.side * 0.75 };
}

/**
 * خطوة جندي نحو هدفه: تسارع ناعم، وصول هادئ، لحاق إن تأخر، وتباعد عن رفاقه.
 * يعدّل unit.x/y/vx/vy/facing. flow = سرعة البطل الآن، sepX/sepY دفعة التباعد.
 */
export function followStep(unit, tx, ty, dt, { leaderSpeed = 140, flow = 0, sepX = 0, sepY = 0 } = {}) {
  const dx = tx - unit.x, dy = ty - unit.y;
  const d = Math.hypot(dx, dy);
  const base = unit.speed || 120;
  // من ابتعد عن خانته يلحق بسرعة البطل وأكثر قليلًا، ثم يعود لسرعته
  const catchUp = d > 45 ? Math.max(base, leaderSpeed * 1.2) : base;
  // وصول هادئ: السرعة تتناسب مع المسافة القريبة، زائد سرعة البطل الحالية (flow)
  // كي لا يتأخر الجندي عن خانته المتحركة
  const want = d > 1 ? Math.min(catchUp, d * 5 + flow) : 0;
  const dirX = d > 0.001 ? dx / d : 0, dirY = d > 0.001 ? dy / d : 0;
  const v = steerVelocity(unit.vx, unit.vy, dirX, dirY, want, dt, UNIT_ACCEL);
  unit.vx = v.vx + sepX;
  unit.vy = v.vy + sepY;
  // لا نتجاوز السرعة القصوى
  const sp = Math.hypot(unit.vx, unit.vy);
  const cap = catchUp * 1.05;
  if (sp > cap) { unit.vx *= cap / sp; unit.vy *= cap / sp; }
  unit.x += unit.vx * dt;
  unit.y += unit.vy * dt;
  if (Math.abs(unit.vx) > FACE_MIN_VX) unit.facing = unit.vx >= 0 ? 1 : -1;
}

/** دفعات تباعد بسيطة بين الجنود الأقرب من minD (px/ث) */
export function separation(units, minD = 15, strength = 60) {
  const out = units.map(() => ({ x: 0, y: 0 }));
  for (let i = 0; i < units.length; i++) {
    const a = units[i];
    for (let j = i + 1; j < units.length; j++) {
      const b = units[j];
      const dx = a.x - b.x, dy = a.y - b.y;
      const d = Math.hypot(dx, dy);
      if (d >= minD) continue;
      const push = (1 - d / minD) * strength;
      const nx = d > 0.01 ? dx / d : Math.cos(i * 2.4), ny = d > 0.01 ? dy / d : Math.sin(i * 2.4);
      out[i].x += nx * push; out[i].y += ny * push;
      out[j].x -= nx * push; out[j].y -= ny * push;
    }
  }
  return out;
}

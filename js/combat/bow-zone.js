"use strict";

/**
 * 🏹 دائرة القوس — منطقة رماية تلقائية حول البطل.
 *
 * من يجهّز قوسًا (w2 القوس الطويل، w5 القوس الناري) تظهر تحت قدميه دائرة رماية.
 * أي عدو يدخلها يُرمى بالسهام تلقائيًا، حتى والبطل يمشي. الدائرة صغيرة في نجمة
 * السلاح الأولى وتكبر مع كل نجمة، ومن النجمة 3 يطلق سهمًا إضافيًا على عدو ثانٍ،
 * ومن النجمة 5 على عدو ثالث (الأسهم الإضافية بنصف الضرر).
 *
 * الضرر نفسه يمر بنفس طريق ضربة البطل (damageMonster → دلو الخادم)، والإيقاع
 * هو نفس فترة هجوم البطل، فلا يتغير الضرر في الثانية عن السلاح القريب.
 */

export const BOW_ZONES = {
  w2: { base: 75, perStar: 15, color: "#cfe8f2", glow: "#8fd3ff", fill: "rgba(143,211,255,0.1)" },
  w5: { base: 100, perStar: 15, color: "#ffd27a", glow: "#ff7a1f", fill: "rgba(255,138,42,0.11)" },
};

export const BOW_EXTRA_ARROW_MULT = 0.5;

export function isBow(weaponId) {
  return !!BOW_ZONES[weaponId];
}

/** دائرة القوس لسلاح ونجمته، أو null لغير الأقواس */
export function bowZoneFor(weaponId, starLevel = 1) {
  const z = BOW_ZONES[weaponId];
  if (!z) return null;
  const star = Math.max(1, Math.min(5, Math.floor(starLevel) || 1));
  return {
    weaponId,
    star,
    radius: z.base + z.perStar * (star - 1),
    arrows: star >= 5 ? 3 : star >= 3 ? 2 : 1,
    color: z.color,
    glow: z.glow,
    fill: z.fill,
  };
}

/** هل الوحش عدو يُرمى تلقائيًا؟ (الحيوانات المسالمة لا تُرمى إلا إن هاجمت) */
export function isZoneEnemy(m) {
  if (!m || !m.alive || m._ally) return false;
  if (m._peaceful && !(m._aggroTimer > 0)) return false;
  return true;
}

/** الأعداء داخل الدائرة، الأقرب أولًا (حافة جسد الوحش تكفي لدخولها) */
export function bowTargets(zone, cx, cy, monsters, max = zone?.arrows || 1, preferred = null) {
  if (!zone) return [];
  const rows = [];
  for (const m of monsters || []) {
    if (!isZoneEnemy(m)) continue;
    const d = Math.hypot(m.x - cx, m.y - cy) - (m.radius || 12) * 0.6;
    if (d <= zone.radius) rows.push({ m, d: m === preferred ? -1 : d });
  }
  rows.sort((a, b) => a.d - b.d);
  return rows.slice(0, Math.max(1, max)).map((r) => r.m);
}

/**
 * 🎨 رسم الدائرة على الأرض (تحت الكائنات). الإطار يدور ببطء، ويتوهج لحظة
 * الإطلاق، ويحمرّ قليلًا ما دام عدو داخلها.
 * state: { t (ث), shot (0..1 يتلاشى بعد كل رمية), hot (عدو داخلها) }
 */
export function drawBowZone(ctx, zone, x, y, state = {}) {
  if (!ctx || !zone) return;
  const t = state.t || 0;
  const shot = Math.max(0, Math.min(1, state.shot || 0));
  const hot = !!state.hot;
  const r = zone.radius;
  const sq = 0.55; // منظور الأرض 2.5D
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, sq);

  // تعبئة خفيفة جدًا كي لا تغطي الأرض
  ctx.fillStyle = hot ? "rgba(255,90,60,0.12)" : zone.fill;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();

  // الإطار المتقطع يدور
  ctx.lineWidth = 2.2 / sq * 0.6;
  ctx.strokeStyle = hot ? "rgba(255,120,90,0.75)" : zone.color;
  ctx.globalAlpha = 0.75 + 0.25 * shot;
  ctx.setLineDash([10, 8]);
  ctx.lineDashOffset = -t * 18;
  ctx.shadowColor = zone.glow;
  ctx.shadowBlur = 6 + 10 * shot;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // أربع علامات تصويب على الحافة
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + t * 0.35;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r - 7), Math.sin(a) * (r - 7));
    ctx.lineTo(Math.cos(a) * (r + 5), Math.sin(a) * (r + 5));
    ctx.stroke();
  }

  // موجة تنطلق من البطل عند كل رمية
  if (shot > 0) {
    ctx.globalAlpha = shot * 0.6;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * (1 - shot * 0.85), 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/** علامة تصويب صغيرة فوق العدو المستهدف */
export function drawBowMark(ctx, m, zone, t = 0) {
  if (!ctx || !m || !zone) return;
  const r = (m.radius || 12) * 0.9 + 4;
  ctx.save();
  ctx.translate(m.x, m.y + (m.radius || 12) * 0.5); // عند القدمين
  ctx.scale(1, 0.55);
  ctx.rotate(t * 2);
  ctx.strokeStyle = zone.glow;
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 4; i++) {
    const a0 = i * Math.PI / 2 + 0.25;
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a0 + Math.PI / 2 - 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

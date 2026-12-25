// ═══════════════════════════════════════════════════════════════════
//  👣 آثار الأقدام على الرمل (بصري فقط)
//  ---------------------------------------------------------------------------
//  كل من يمشي يترك أثرًا يخبو بعد 14ث (4ث وسط العاصفة: الريح تمحوه). المختبئ لا
//  يصل موضعه لجوالك أصلًا، فأثره ينقطع عند الشجيرة التي دخلها — وهذا هو الدليل.
// ═══════════════════════════════════════════════════════════════════

import { currentPerf } from "./perf-mode.js";
import { stormStrength, worldNow } from "./world-clock.js";

export const PRINT_LIFE_S = 14;
export const PRINT_LIFE_STORM_S = 4;
export const MAX_PRINTS = 260;
const STEP_PX = 19;
/** انتقال أبعد من هذا قفزة (عودة للقرية، تصحيح موضع) لا خطوة */
const JUMP_PX = 120;
/** أبعد من هذا عن بطلي لا يُرى، فلا يأخذ من حد العدد */
const NEAR_PX = 800;
/** درجات الشفافية: كل درجة تُرسم دفعة واحدة */
const SHADES = 5;

/** الرمل فقط: لا آثار على صخر الكهف ولا بلاط الحلبة */
function sandy(w) {
  return !["cave", "horde"].includes(w?.mode) && !["cave", "horde"].includes(w?._activeMode?.modeName);
}

function step(w, e, size, claw) {
  if (!Number.isFinite(e?.x) || !Number.isFinite(e.y)) return;
  const f = e._fp;
  if (!f) { e._fp = { x: e.x, y: e.y, side: 1 }; return; }
  const dx = e.x - f.x, dy = e.y - f.y, d = Math.hypot(dx, dy);
  if (d < STEP_PX) return;
  f.x = e.x; f.y = e.y;
  if (d > JUMP_PX || Math.hypot(e.x - w.leader?.x, e.y - w.leader?.y) > NEAR_PX || w.isInSafeZone?.(e.x, e.y)) return;
  f.side = -f.side;
  const a = Math.atan2(dy, dx);
  w._prints.push({ x: e.x - Math.sin(a) * 4.5 * f.side, y: e.y + 11 * size + Math.cos(a) * 3.4 * f.side, a, s: size, claw, age: 0 });
}

export function updateFootprints(w, dt) {
  if (!w._prints) w._prints = [];
  if (w._printsMode !== w.mode) { w._printsMode = w.mode; w._prints.length = 0; }
  if (!sandy(w)) { w._prints.length = 0; return; }
  const low = !!currentPerf()?.low;
  if (w.leader && !w.leader.dead) step(w, w.leader, 1, false);
  for (const [, p] of w.otherPlayers || []) step(w, p, 1, false);
  if (!low) for (const m of w.monsters || []) if (m.alive) step(w, m, Math.min(1.7, Math.max(0.8, (m.radius || 14) / 16)), true);
  // العاصفة تسرّع زوال الأثر
  const k = w.mode === "campaign" ? stormStrength(worldNow()) : 0;
  const rate = 1 + k * (PRINT_LIFE_S / PRINT_LIFE_STORM_S - 1);
  let keep = 0;
  for (const p of w._prints) {
    p.age += dt * rate;
    if (p.age < PRINT_LIFE_S) w._prints[keep++] = p;
  }
  w._prints.length = keep;
  const max = low ? MAX_PRINTS / 3 : MAX_PRINTS;
  if (keep > max) w._prints.splice(0, Math.ceil(keep - max));
}

/** على الأرض تحت الشخصيات */
export function drawFootprints(w, ctx) {
  const list = w._prints;
  if (!list?.length) return;
  const vis = (p) => (typeof w._isEntityVisible === "function" ? w._isEntityVisible(p.x, p.y, 20) : true);
  ctx.save();
  for (let g = 0; g < SHADES; g++) {
    let any = false;
    ctx.beginPath();
    for (const p of list) {
      if (Math.min(SHADES - 1, Math.floor((p.age / PRINT_LIFE_S) * SHADES)) !== g || !vis(p)) continue;
      any = true;
      const c = Math.cos(p.a), s = Math.sin(p.a);
      const dot = (fx, fy, rx, ry) => {
        const x = p.x + (c * fx - s * fy) * p.s, y = p.y + (s * fx + c * fy) * p.s * 0.8;
        ctx.moveTo(x + c * rx * p.s, y + s * rx * p.s);
        ctx.ellipse(x, y, rx * p.s, ry * p.s, p.a, 0, Math.PI * 2);
      };
      if (p.claw) { dot(0, 0, 2.6, 2.3); dot(4, -2.6, 1.7, 0.9); dot(4.8, 0, 1.7, 0.9); dot(4, 2.6, 1.7, 0.9); }
      else { dot(1.8, 0, 3.1, 2); dot(-3, 0, 1.8, 1.5); }
    }
    if (!any) continue;
    ctx.fillStyle = `rgba(74,46,18,${0.42 * (1 - g / SHADES)})`;
    ctx.fill();
  }
  ctx.restore();
}

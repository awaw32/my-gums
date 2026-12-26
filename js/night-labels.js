/**
 * 🌙 night-labels.js — أسماء الوحوش واللاعبين وقوتهم تُكتب فوق طبقة الليل لا تحتها.
 * نهارًا تُرسم مكانها كالمعتاد. ليلًا تُحفظ مع موضعها وشفافيتها، ثم تُرسم بعد طبقة اللون.
 */
import { ambienceOn } from "./world-ambience.js";
import { hourAt, timeTint, worldNow } from "./world-clock.js";

/** يبدأ الإطار: هل تُؤجَّل اللافتات؟ */
export function beginNightLabels(world, cam, now = worldNow()) {
  world._nightLabels = ambienceOn(world, cam) && timeTint(hourAt(now)) ? [] : null;
}

/** يرسم الآن، أو يؤجل إلى ما بعد طبقة الليل. draw(ctx) تضبط خطوطها وألوانها بنفسها */
export function nightLabel(world, ctx, draw) {
  const q = world._nightLabels;
  const m = q && ctx.getTransform?.();
  if (!m) { draw(ctx); return; }
  q.push([m, ctx.globalAlpha, draw]);
}

/** يرسم ما أُجّل (بعد drawAmbienceScreen) */
export function flushNightLabels(world, ctx) {
  const q = world._nightLabels;
  world._nightLabels = null;
  if (!q?.length) return;
  for (const [m, alpha, draw] of q) {
    ctx.save();
    ctx.setTransform(m);
    ctx.globalAlpha = alpha;
    draw(ctx);
    ctx.restore();
  }
}

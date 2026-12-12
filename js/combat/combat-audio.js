/**
 * 🔊 ربط أصوات القتال بالعالم: الصوت يخفت مع بعد الحدث عن القائد ويتموضع يمينًا/يسارًا،
 * وكل ضربة قريبة ترفع «حرارة المعركة» التي تقود شدة الموسيقى.
 */
const HEAR_RANGE = 760;

function audio() {
  return globalThis.window?._audio || null;
}

/** يُشغّل صوتًا مركّبًا عند موضع في العالم (أو بلا موضع = بكامل الحجم في الوسط) */
export function combatSound(world, name, { x, y, scale = 1, vol = 1 } = {}) {
  const a = audio();
  if (!a?.playCombat) return false;
  let v = vol;
  let pan = 0;
  const L = world?.leader;
  if (L && Number.isFinite(x) && Number.isFinite(y)) {
    const dx = x - L.x, dy = y - L.y;
    const d = Math.hypot(dx, dy);
    if (d > HEAR_RANGE) return false;
    v *= 1 - 0.85 * (d / HEAR_RANGE);
    pan = Math.max(-0.75, Math.min(0.75, dx / 420));
  }
  return a.playCombat(name, { vol: v, pan, scale });
}

/** ترفع حرارة المعركة إن كان الحدث قريبًا من القائد */
export function bumpHeat(world, amount, x, y) {
  if (!world) return;
  const L = world.leader;
  if (L && Number.isFinite(x) && Math.hypot(x - L.x, y - L.y) > 520) return;
  world._combatHeat = Math.min(1, (world._combatHeat || 0) + amount);
}

/** تُستدعى كل إطار من حلقة الخريطة: تبريد الحرارة ونبضة الموسيقى */
export function updateCombatAudio(world, dt) {
  const bossNear = (world.monsters || []).some((m) => m.alive && m.isBoss && world.leader &&
    Math.hypot(m.x - world.leader.x, m.y - world.leader.y) < 420);
  let h = Math.max(0, (world._combatHeat || 0) - dt * 0.09);
  if (bossNear) h = Math.max(h, 0.85);
  world._combatHeat = h;
  audio()?.musicTick?.(h);
}

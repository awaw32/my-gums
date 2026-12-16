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
  audio()?.musicTick?.(h, world._activeModeName || "map");
  updateGallop(world, dt);
}

/** سرعة كيان من إزاحته بين إطارين (بكسل/ثانية) */
function speedOf(ent, dt) {
  const px = ent._gpX, py = ent._gpY;
  ent._gpX = ent.x; ent._gpY = ent.y;
  if (px === undefined || !(dt > 0)) return 0;
  return Math.hypot(ent.x - px, ent.y - py) / dt;
}

/**
 * 🐎 حوافر الخيل: فرسان جيشي حين يعدون، وجيوش اللاعبين الآخرين القريبة حين تتحرك.
 * المستوى من السرعة ويخفت مع البعد؛ الحلقة الواحدة تكفي (لا تتراكم لكل فارس).
 */
export function updateGallop(world, dt) {
  const a = audio();
  if (!a?.setGallop || !world?.leader) return;
  const L = world.leader;
  let level = 0, panSum = 0, panW = 0, fastest = 0;
  for (const u of world.armyUnits || []) {
    if (u.role !== "cavalry" || !(u.hp > 0)) continue;
    const v = speedOf(u, dt);
    if (v < 25) continue;
    const near = 1 - Math.min(1, Math.hypot(u.x - L.x, u.y - L.y) / HEAR_RANGE);
    const l = Math.min(1, v / 110) * near;
    level = Math.max(level, 0.55 + 0.45 * l);
    panSum += (u.x - L.x) * l; panW += l;
    fastest = Math.max(fastest, v);
  }
  for (const [, p] of world.otherPlayers || []) {
    const v = speedOf(p, dt);
    if (v < 30) continue;
    const d = Math.hypot(p.x - L.x, p.y - L.y);
    if (d > HEAR_RANGE) continue;
    const l = Math.min(1, v / 110) * (1 - d / HEAR_RANGE) * 0.8;
    level = Math.max(level, l);
    panSum += (p.x - L.x) * l; panW += l;
    fastest = Math.max(fastest, v);
  }
  // حرارة قتال عالية = عدو الخيل نحو المعركة أوضح
  const pan = panW > 0 ? panSum / panW / 420 : 0;
  a.setGallop(level, pan, 0.85 + Math.min(0.4, fastest / 400));
}

/**
 * 🎬 لحظات بطولية على الخريطة (بصري وصوتي فقط، لا يغيّر الضرر ولا المكافآت):
 *  - سلسلة القتل: لافتة تكبر مع كل عتبة (3، 5، 8، 12، 20) ورنّة تعلو.
 *  - دخول الزعيم: شريطان سينمائيان، اسم الزعيم بخط كبير، زئير واهتزاز.
 *  - سقوط الزعيم: تبطئة الوقت مع تقريب الكاميرا وومضة ذهبية.
 */
import { combatSound } from "./combat-audio.js";

export const STREAK_TIERS = [
  { at: 3, title: "ثلاثية!", color: "#ffd166", tier: 1 },
  { at: 5, title: "مذبحة!", color: "#ff9f1c", tier: 2 },
  { at: 8, title: "لا يُوقَف!", color: "#ff5a36", tier: 3 },
  { at: 12, title: "أسطورة الصحراء!", color: "#e63946", tier: 4 },
  { at: 20, title: "ملك الصحراء!", color: "#ffd700", tier: 5 },
];

const SLOWMO_SECONDS = 1.4;   // مدة اللقطة البطيئة بالوقت الحقيقي
const SLOWMO_SCALE = 0.22;    // سرعة الزمن في أبطأ لحظة
const SLOWMO_ZOOM = 1.3;      // تقريب الكاميرا وقتها
const INTRO_RANGE = 400;

function doc() { return globalThis.document || null; }

/** اللافتة العليا (سلسلة القتل/دخول الزعيم). تُستبدل إن ظهرت أخرى. */
function showBanner(id, html, cls, ms) {
  const d = doc();
  if (!d?.body) return null;
  d.getElementById(id)?.remove();
  const el = d.createElement("div");
  el.id = id;
  el.className = cls;
  el.innerHTML = html;
  d.body.appendChild(el);
  setTimeout(() => { el.classList.add("hm-out"); setTimeout(() => el.remove(), 450); }, ms);
  return el;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** العتبة التي بلغها العدد الآن بالضبط (أو null) */
export function streakTierFor(count) {
  return STREAK_TIERS.find((t) => t.at === count) || (count > 20 && count % 10 === 0 ? { ...STREAK_TIERS[4], title: `${count} قتلة!` } : null);
}

/** تُستدعى عند كل قتلة للقائد/جيشه مع عدد السلسلة الحالي */
export function onKillStreak(world, count) {
  const t = streakTierFor(count);
  if (!t) return null;
  showBanner(
    "hm-streak",
    `<div class="hm-streak-count">×${count}</div><div class="hm-streak-title" style="color:${t.color}">${esc(t.title)}</div>`,
    `hm-streak hm-tier-${t.tier}`,
    1400,
  );
  combatSound(world, "streak-" + Math.min(4, t.tier));
  if (t.tier >= 3 && world?.engine) world.engine.shake(3 + t.tier, 0.2);
  return t;
}

/** دخول زعيم: مرة لكل ظهور (تُصفَّر عند موته) */
export function bossIntro(world, m) {
  if (!m || m._introShown) return false;
  m._introShown = true;
  const d = doc();
  d?.body?.classList.add("hm-cinema");
  setTimeout(() => d?.body?.classList.remove("hm-cinema"), 2300);
  showBanner(
    "hm-boss",
    `<div class="hm-boss-tag">⚠️ زعيم</div><div class="hm-boss-name">${esc(m.name || "زعيم")}</div>`,
    "hm-boss",
    2000,
  );
  combatSound(world, "roar-boss", { x: m.x, y: m.y });
  combatSound(world, "boss-intro");
  world?.engine?.shake?.(6, 0.5);
  world._combatHeat = 1;
  return true;
}

/** سقوط الزعيم: تبطئة + تقريب + ومضة */
export function bossFall(world, m) {
  if (!world || world.mode === "battle_royale") return false;
  if (m) m._introShown = false;
  const cam = world.engine?.camera;
  world._slowMo = { t: 0, baseZoom: cam?.zoom ?? 1, x: m?.x, y: m?.y };
  const d = doc();
  if (d?.body) {
    const f = d.createElement("div");
    f.className = "hm-flash";
    d.body.appendChild(f);
    setTimeout(() => f.remove(), 900);
  }
  combatSound(world, "boss-fall");
  return true;
}

/**
 * تُستدعى في بداية كل إطار بالزمن الحقيقي، وتُرجع الزمن بعد التبطئة.
 * التبطئة: تنزل سريعًا إلى SLOWMO_SCALE ثم تعود بنعومة إلى 1.
 */
export function heroicTimeScale(world, dt) {
  const s = world._slowMo;
  if (!s) return dt;
  s.t += dt;
  const p = Math.min(1, s.t / SLOWMO_SECONDS);
  const cam = world.engine?.camera;
  if (p >= 1) {
    if (cam) cam.zoom = s.baseZoom;
    world._slowMo = null;
    return dt;
  }
  // منحنى: 0→0.15 هبوط للبطء، ثم صعود ناعم
  const k = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;
  const ease = k * k * (3 - 2 * k);
  if (cam) {
    const zMax = Math.min(cam.maxZoom ?? 3, s.baseZoom * SLOWMO_ZOOM);
    cam.zoom = s.baseZoom + (zMax - s.baseZoom) * ease;
  }
  return dt * (1 - (1 - SLOWMO_SCALE) * ease);
}

/** فحص دخول الزعماء — مرة كل ربع ثانية */
export function updateHeroic(world, dt) {
  world._heroicScan = (world._heroicScan || 0) - dt;
  if (world._heroicScan > 0) return;
  world._heroicScan = 0.25;
  const L = world.leader;
  if (!L || world.mode === "battle_royale") return;
  for (const m of world.monsters || []) {
    if (!m.isBoss) continue;
    if (!m.alive) { m._introShown = false; continue; }
    if (!m._introShown && Math.hypot(m.x - L.x, m.y - L.y) < INTRO_RANGE) bossIntro(world, m);
  }
}

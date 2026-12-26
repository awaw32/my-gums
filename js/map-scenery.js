// ═══════════════════════════════════════════════════════════════════
//  🌴 مشاهد الخرائط بطابع 2.5D: نباتات متحركة يُختبأ فيها + عناصر لكل نمط
//  ---------------------------------------------------------------------------
//  - الشجيرات/النخيل/العشب/فطر الكهف: لوحة 8 إطارات (0-3 تمايل مع الريح،
//    4-7 اهتزاز عند دخول أحد أو حركته داخلها) من رسومات صاحب المشروع.
//  - تُرسم مع الشخصيات حسب العمق (من أسفل الشاشة أمام من أعلاها)، وتصبح
//    شفافة حين يقف بطلك خلفها أو داخلها فلا يضيع.
//  - الاختباء نفسه يقرره الخادم (server/logic/mapCover.js)؛ هنا التوقع المحلي
//    لوحوش الكهف والحشد الفردي وللرسم.
//  - عناصر كل نمط (سوق القافلة، قرية المعركة الملكية، أطلال الحلبة، الكهف)
//    مواضعها ثابتة أدناه وبعيدة عن أماكن الاختباء ونقاط اللعب.
// ═══════════════════════════════════════════════════════════════════

import { MAP_COVERS, COVER_R, mapKeyForMode, coverAt, createHideTracker, trackHide, revealHide, exhaustCover, canAmbush,
  TOUCH_R, HORDE_SNIFF_MS, CAMP_MS, HIDE_MAX_MS, AMBUSH_MULT, ROAR_R, ROAR_FIRST_MS, ROAR_EVERY_MS, ROAR_WINDUP_MS } from "./map-cover.js";
import { currentPerf } from "./perf-mode.js";
import { combatSound } from "./combat/combat-audio.js";

/** [المفتاح، x، y، مقلوب] — عناصر طويلة تُرسم مع الشخصيات حسب العمق */
export const SCENERY = Object.freeze({
  extraction: [
    ["market-tent", 1050, 1050, 0],
    ["market-stall", 1350, 1040, 0],
    ["market-tent", 1420, 1360, 0],
    ["jars", 1119, 1324, 1],
    ["saddle", 1450, 1200, 1],
    ["trough", 1230, 1418, 0],
    ["caravan-banner", 1200, 980, 0],
    ["torch-post", 1300, 1290, 0],
    ["cart-broken", 1500, 1060, 1],
    ["cart-broken", 885, 817, 1],
    ["sacks", 1803, 1417, 0],
    ["jars", 1698, 2052, 1],
    ["crates-stack", 745, 196, 0],
    ["saddle", 1499, 2027, 1],
    ["torch-post", 566, 2132, 1],
    ["caravan-banner", 995, 898, 0],
    ["market-stall", 576, 1221, 0],
    ["arch-gate", 2185, 945, 0],
    ["trough", 2140, 1141, 1],
    ["cart-broken", 441, 1242, 0],
    ["sacks", 1140, 1870, 1],
    ["jars", 1141, 1548, 1],
    ["crates-stack", 1957, 167, 0],
    ["saddle", 896, 199, 1],
    ["torch-post", 1173, 661, 1],
    ["caravan-banner", 2271, 2013, 1],
    ["market-stall", 1348, 2238, 1],
    ["arch-gate", 211, 336, 0],
    ["trough", 336, 1708, 1],
    ["cart-broken", 167, 1017, 0],
    ["sacks", 72, 360, 1],
    ["jars", 1183, 2262, 0],
    ["crates-stack", 1113, 781, 1],
    ["saddle", 2082, 1720, 0],
    ["torch-post", 162, 847, 1],
  ],
  br: [
    ["mud-house", 860, 880, 1],
    ["mud-house", 850, 1150, 0],
    ["mud-house", 1350, 1230, 1],
    ["mud-wall", 1000, 820, 0],
    ["hay-bales", 906, 1020, 1],
    ["supply-crate", 1080, 1000, 1],
    ["watchtower", 610, 500, 1],
    ["watchtower", 730, 1530, 0],
    ["watchtower", 1440, 1440, 0],
    ["supply-crate", 1595, 292, 1],
    ["rock-pillars", 590, 1626, 1],
    ["boulders", 1901, 135, 1],
    ["log", 1652, 208, 1],
    ["tent-torn", 120, 1425, 1],
    ["hay-cart", 71, 226, 0],
    ["skull-totem", 1690, 587, 1],
    ["mud-wall", 1286, 533, 0],
    ["hay-bales", 267, 631, 1],
    ["boulders", 695, 1679, 0],
    ["supply-crate", 1924, 1409, 0],
    ["rock-pillars", 980, 606, 0],
    ["boulders", 1884, 1604, 0],
    ["log", 256, 1293, 0],
    ["tent-torn", 707, 1867, 1],
    ["hay-cart", 1730, 890, 1],
    ["skull-totem", 1298, 1603, 0],
    ["mud-wall", 772, 1335, 0],
    ["hay-bales", 560, 1230, 1],
    ["boulders", 1324, 1094, 1],
    ["supply-crate", 453, 593, 0],
    ["rock-pillars", 150, 1120, 1],
    ["boulders", 538, 1872, 1],
    ["log", 1720, 1790, 0],
    ["tent-torn", 1903, 1246, 0],
    ["hay-cart", 1508, 113, 0],
    ["skull-totem", 1170, 1440, 1],
    ["mud-wall", 1634, 1372, 1],
    ["hay-bales", 77, 453, 0],
    ["boulders", 1288, 1465, 1],
  ],
  horde: [
    ["column", 1749, 1285, 1],
    ["column", 1089, 1621, 0],
    ["column", 733, 1438, 0],
    ["column", 651, 1115, 0],
    ["column", 891, 842, 0],
    ["column", 1270, 780, 1],
    ["column", 1663, 961, 1],
    ["brazier", 1532, 1455, 1],
    ["brazier", 868, 1455, 1],
    ["brazier", 868, 945, 0],
    ["brazier", 1532, 945, 0],
    ["portal-gate", 2240, 1200, 1],
    ["portal-gate", 1200, 2280, 1],
    ["portal-gate", 160, 1200, 1],
    ["arena-steps", 1900, 1200, 1],
    ["arena-steps", 500, 1200, 0],
    ["arena-steps", 1200, 640, 1],
    ["statue", 1393, 309, 1],
    ["obelisk", 2248, 807, 1],
    ["weapon-rack", 960, 180, 0],
    ["war-banner", 306, 1241, 1],
    ["rubble", 642, 197, 1],
    ["ruin-wall", 1942, 1659, 1],
    ["beast-skull", 894, 372, 1],
    ["dry-bush", 284, 1347, 0],
    ["column", 253, 1064, 0],
    ["ruin-wall", 579, 572, 0],
    ["statue", 1686, 1989, 1],
    ["obelisk", 753, 320, 1],
    ["weapon-rack", 990, 2270, 1],
    ["war-banner", 2018, 594, 1],
    ["rubble", 282, 577, 1],
    ["ruin-wall", 669, 430, 0],
    ["beast-skull", 1438, 2299, 0],
    ["dry-bush", 1774, 2149, 0],
    ["column", 558, 1727, 0],
    ["ruin-wall", 2052, 1261, 1],
    ["statue", 2240, 1581, 1],
    ["obelisk", 1940, 2110, 1],
    ["weapon-rack", 1958, 667, 0],
    ["war-banner", 732, 206, 0],
    ["rubble", 693, 1930, 1],
    ["ruin-wall", 1337, 2204, 0],
  ],
  cave: [
    ["stalagmites", 1401, 1418, 1],
    ["crystal-blue", 189, 727, 0],
    ["crystal-red", 302, 2349, 1],
    ["glow-shrooms", 1838, 1329, 1],
    ["cave-boulder", 331, 737, 1],
    ["mine-beams", 1643, 1976, 0],
    ["oil-lamp", 1357, 906, 1],
    ["bones-skull", 806, 371, 0],
    ["lava-vent", 1242, 2011, 1],
    ["mine-cart", 430, 1130, 1],
    ["stalagmites", 2137, 1223, 0],
    ["crystal-blue", 1908, 249, 0],
    ["stalagmites", 85, 1822, 0],
    ["crystal-blue", 523, 762, 0],
    ["crystal-red", 1850, 1523, 0],
    ["glow-shrooms", 269, 915, 0],
    ["cave-boulder", 1500, 820, 0],
    ["mine-beams", 599, 1623, 1],
    ["oil-lamp", 548, 1824, 0],
    ["bones-skull", 949, 1456, 0],
    ["lava-vent", 1071, 1468, 1],
    ["mine-cart", 684, 185, 1],
    ["stalagmites", 1465, 989, 0],
    ["crystal-blue", 570, 2085, 0],
    ["stalagmites", 112, 621, 1],
    ["crystal-blue", 2281, 714, 0],
    ["crystal-red", 1436, 1097, 0],
    ["glow-shrooms", 1807, 1790, 1],
    ["cave-boulder", 1129, 933, 0],
    ["mine-beams", 458, 2314, 1],
    ["oil-lamp", 1588, 819, 1],
    ["bones-skull", 439, 718, 1],
    ["lava-vent", 1492, 2216, 0],
    ["mine-cart", 805, 2334, 1],
    ["stalagmites", 968, 175, 0],
    ["crystal-blue", 2277, 217, 0],
    ["stalagmites", 204, 1631, 1],
    ["crystal-blue", 269, 1719, 0],
    ["crystal-red", 2093, 1592, 1],
    ["glow-shrooms", 143, 157, 1],
    ["cave-boulder", 1127, 1391, 0],
    ["mine-beams", 2267, 1452, 1],
    ["oil-lamp", 1308, 971, 1],
    ["bones-skull", 1587, 147, 1],
    ["cave-wall", 415, 110, 1],
    ["cave-wall", 676, 2312, 0],
    ["cave-wall", 945, 2320, 0],
    ["cave-wall", 1477, 102, 0],
    ["cave-wall", 1466, 2323, 0],
    ["cave-wall", 1740, 110, 1],
    ["cave-wall", 1740, 2320, 0],
    ["cave-wall", 2005, 110, 0],
    ["cave-wall", 2005, 2320, 0],
    ["cave-wall", 2270, 110, 1],
    ["cave-wall", 2270, 2320, 1],
  ],
});

/** عرض كل عنصر بوحدات الخريطة */
export const SCENERY_W = {
  "market-tent": 170, "market-stall": 140, "cart-broken": 120, jars: 80, sacks: 90, saddle: 85, trough: 110, "arch-gate": 150,
  "torch-post": 40, "crates-stack": 95, "caravan-banner": 80, "well-small": 90,
  watchtower: 120, "supply-crate": 80, "mud-wall": 140, "rock-pillars": 130, "tent-torn": 140, "skull-totem": 50, "hay-cart": 120,
  "hay-bales": 100, boulders: 110, log: 120, "well-dry": 95, "mud-house": 170,
  column: 70, brazier: 70, statue: 140, "portal-gate": 160, "weapon-rack": 90, "war-banner": 60, rubble: 110, obelisk: 70,
  "arena-steps": 150, "ruin-wall": 140, "beast-skull": 130, "dry-bush": 90,
  stalagmites: 110, "crystal-blue": 80, "crystal-red": 80, "tunnel-hole": 120, "mine-cart": 100, "mine-beams": 110, "lava-vent": 100,
  "bones-skull": 90, "glow-shrooms": 80, "cave-boulder": 100, "cave-wall": 150, "oil-lamp": 50,
};
/** نار متحركة فوق بعض العناصر: [المؤثر، ارتفاعها من القاعدة كنسبة، عرضها] */
const SCENERY_FIRE = { "torch-post": ["env-torch", 0.93, 26], brazier: ["env-brazier", 0.78, 64] };
/** عناصر تُضيء ما حولها في الكهف المظلم */
const SCENERY_GLOW = { "crystal-blue": "90,170,255", "crystal-red": "255,80,80", "glow-shrooms": "80,255,220", "oil-lamp": "255,190,90", "lava-vent": "255,110,40" };

/** رسم النباتات: عرضها بوحدات الخريطة، ونوع مؤثر الدخول */
export const COVER_DRAW = {
  bush: { w: 104, fx: "hide-leaves" },
  grass: { w: 112, fx: "hide-straw" },
  palm: { w: 150, fx: "hide-leaves", tall: true },
  reeds: { w: 98, fx: "hide-leaves" },
  acacia: { w: 176, fx: "hide-leaves", tall: true },
  mushroom: { w: 122, fx: "hide-sand" },
};

/** بركة الواحة (أرضية مسطحة) في العالم المفتوح وغارة الذهب */
export const PONDS = Object.freeze({ campaign: { x: 1530, y: 1570, w: 330 }, extraction: { x: 880, y: 1260, w: 330 } });

// ── الصور ──────────────────────────────────────────────────────────
const _img = new Map();
function img(path) {
  let im = _img.get(path);
  if (!im) {
    if (typeof Image === "undefined") return null;
    im = new Image();
    const v = (typeof window !== "undefined" && window._buildId) || "1";
    im.src = `assets/images/map/${path}.webp?v=${v}`;
    _img.set(path, im);
  }
  return im.complete && im.naturalWidth ? im : null;
}

// ── الحالة ─────────────────────────────────────────────────────────
/** مفتاح خريطة المشهد للوضع الحالي (null = لا مشهد: معركة القصة) */
export function sceneryMapKey(w) {
  if (!w || w._campaignMode) return null;
  const m = ["battle_royale", "cave", "horde", "extraction"].includes(w.mode) ? w.mode : "campaign";
  return mapKeyForMode(m);
}

function state(w) {
  const key = sceneryMapKey(w);
  let st = w._scn;
  if (!st || st.key !== key) {
    const covers = (MAP_COVERS[key] || []).map(([k, x, y], i) => ({ k, x, y, r: COVER_R[k] || 40, i, phase: (i * 0.37) % 4, rustleT0: -1e9 }));
    st = w._scn = { key, covers, tracker: createHideTracker(), fx: [], critters: null, lastHp: null, leaderIdx: -1, lx: 0, ly: 0, rustleAt: 0 };
  }
  return st;
}

function rustle(st, idx, t, withFx, w) {
  const c = st.covers[idx];
  if (!c) return;
  if (t - c.rustleT0 > 380) c.rustleT0 = t;
  if (withFx && !currentPerf()?.low) {
    st.fx.push({ k: COVER_DRAW[c.k]?.fx || "hide-leaves", x: c.x, y: c.y - c.r * 0.4, t0: t });
    if (st.fx.length > 12) st.fx.shift();
  }
  if (withFx && w) w._sceneryRustleSound?.(c.x, c.y);
}

/** هل بطلي مختبئ الآن؟ (توقع محلي بنفس قواعد الخادم) */
export function leaderHidden(w) {
  return !!w?._scn?.tracker?.hidden;
}

/** هل الوحش لا يرى بطلي؟ (لوحوش الكهف والحشد الفردي المحلية) */
export function leaderHiddenFromMonster(w, m) {
  const tr = w?._scn?.tracker;
  if (!tr?.hidden) return false;
  if (m && (m.isBoss || m.boss || m._hordeBoss)) return false;
  if (w._scn.key === "horde" && Date.now() - tr.since > HORDE_SNIFF_MS) return false;
  const L = w.leader;
  if (m && L && Math.hypot(m.x - L.x, m.y - L.y) < TOUCH_R) return false;
  return true;
}

/** هجوم أو فتح صندوق: ينكشف البطل محليًا (الخادم يفعل الشيء نفسه) */
const REVEAL_TYPES = new Set(["monster_dmg", "mode_mon_dmg", "map_chest_open", "chest_open", "pvp_attack", "raid_attack", "resolve_pvp", "death_crate_claim", "coop_horde_boss_hit", "weapon_ult"]);
export function noteOutgoing(w, data) {
  if (!data || !REVEAL_TYPES.has(data.type) || !w?._scn) return;
  w._scn.ambushUntil = 0; // دفعة الكمين أُرسلت: ما بعدها ضربات عادية (كما في الخادم)
  revealHide(w._scn.tracker, Date.now());
}

/** نافذة دفعة الضرر الأولى (DMG_FLUSH_MS في js/map-events.js) */
const AMBUSH_WINDOW_MS = 120;

/**
 * 🗡️ مضاعف ضربتي الآن: AMBUSH_MULT لأول دفعة ضرر من الاختباء، وإلا 1.
 * serverSide: الوحش عند الخادم فهو يضاعف الدفعة نفسها، والانكشاف مع إرسالها.
 * غير ذلك (الكهف والحشد الفردي) ننكشف هنا فورًا.
 */
export function ambushStrike(w, serverSide, now = Date.now()) {
  const st = w?._scn;
  if (!st?.key) return 1;
  if (now < (st.ambushUntil || 0)) return AMBUSH_MULT;
  const ambush = canAmbush(st.tracker, now);
  if (ambush) {
    st.ambushUntil = now + AMBUSH_WINDOW_MS;
    ambushText(w);
  }
  if (!serverSide) revealHide(st.tracker, now);
  return ambush ? AMBUSH_MULT : 1;
}

export function ambushText(w) {
  const L = w?.leader;
  if (L) w.worldFx?.push({ x: L.x, y: L.y - 42, text: "🌿 كمين!", color: "#b6ff8a", life: 1.3, maxLife: 1.3, size: 20 });
}

function revealedText(w, text) {
  const L = w?.leader;
  if (L) w.worldFx?.push({ x: L.x, y: L.y - 42, text, color: "#ffb37a", life: 1.6, maxLife: 1.6, size: 16 });
}

/** حلقة الزئير: إنذار ثانية ثم موجة تصل لمداها */
export function pushRoar(w, x, y, r = ROAR_R) {
  (w._roarRings || (w._roarRings = [])).push({ x, y, r, t: 0 });
}

/** 👹 زعيم يديره الجوال نفسه (الكهف والحشد الفردي): القاعدة نفسها في bossRoar بالخادم */
function localBossRoar(w, st, now) {
  const L = w.leader;
  for (const m of w.monsters || []) {
    if (!m.alive || m._srv || !(m.isBoss || m._hordeBoss)) continue;
    if (!m._coverRoarAt) m._coverRoarAt = now + ROAR_FIRST_MS;
    const seen = () => st.tracker.hidden && Math.hypot(m.x - L.x, m.y - L.y) <= ROAR_R;
    if (m._coverRoarDue) {
      if (now < m._coverRoarDue) continue;
      m._coverRoarDue = 0;
      m._coverRoarAt = now + ROAR_EVERY_MS;
      if (seen()) { revealHide(st.tracker, now); revealedText(w, "👁️ كشفك الزئير!"); }
    } else if (now >= m._coverRoarAt && seen()) {
      m._coverRoarDue = now + ROAR_WINDUP_MS;
      pushRoar(w, m.x, m.y);
      combatSound(w, "roar-boss", { x: m.x, y: m.y, scale: 1.6, vol: 1 });
    }
  }
}

/** رسالة الخادم cover_state: حالتي عنده (كشف بالضرر مثلًا) */
export function onCoverState(w, msg) {
  const st = state(w);
  st.srvHidden = !!msg.hidden;
  if (msg.hidden) return;
  if (msg.block > 0) revealHide(st.tracker, Date.now());
  if (msg.why === "roar") revealedText(w, "👁️ كشفك الزئير!");
  if (msg.why === "tired" && !st.tracker.spent) exhaustCover(st.tracker, Date.now());
}

/** رسالة الخادم cover_rustle: شجيرة يتحرك فيها مختبئ لا نراه */
export function onCoverRustle(w, msg) {
  const st = state(w);
  if (msg.m !== st.key) return;
  rustle(st, msg.i | 0, performance.now(), false, null);
}

// ── التحديث ────────────────────────────────────────────────────────
export function updateScenery(w, dt) {
  const st = state(w);
  if (!st.key) return;
  const t = performance.now();
  const now = Date.now();
  const L = w.leader;
  if (L) {
    // ❤️ تلقي ضرر = انكشاف (ولا يبدأ الاختباء وسط القتال)
    if (st.lastHp != null && L.hp < st.lastHp) revealHide(st.tracker, now);
    st.lastHp = L.hp;
    const before = st.tracker.idx;
    const wasSpent = st.tracker.spent;
    trackHide(st.tracker, st.key, L.x, L.y, now);
    if (st.tracker.spent && !wasSpent) revealedText(w, "👁️ انكشف مخبؤك!");
    localBossRoar(w, st, now);
    const idx = st.tracker.idx;
    if (idx >= 0 && idx !== before) rustle(st, idx, t, true, w);
    else if (idx >= 0 && Math.hypot(L.x - st.lx, L.y - st.ly) > 3 && t - st.rustleAt > 450) { st.rustleAt = t; rustle(st, idx, t, false, null); }
    st.lx = L.x; st.ly = L.y;
  }
  // 🧍 الآخرون والوحوش: الدخول يهز الشجيرة، والحركة داخلها كذلك
  const touch = (e) => {
    const idx = coverAt(st.key, e.x, e.y);
    if (idx >= 0 && idx !== e._covIdx) rustle(st, idx, t, true, w);
    else if (idx >= 0 && (Math.abs(e.x - (e._covX ?? e.x)) + Math.abs(e.y - (e._covY ?? e.y))) > 2) rustle(st, idx, t, false, null);
    e._covIdx = idx; e._covX = e.x; e._covY = e.y;
  };
  for (const [, p] of w.otherPlayers || []) if (Number.isFinite(p.x)) touch(p);
  for (const m of w.monsters || []) if (m.alive !== false && Number.isFinite(m.x)) touch(m);
  updateCritters(w, st, dt);
}

/** 🔥 مصادر الضوء ليلًا على الخريطة الحالية: [x، y، نصف القطر] */
export function sceneryLights(w) {
  const key = sceneryMapKey(w);
  const out = [];
  for (const [k, x, y] of SCENERY[key] || []) {
    const fire = SCENERY_FIRE[k];
    if (fire) out.push([x, y - 50, k === "brazier" ? 170 : 140]);
  }
  return out;
}

// ── الرسم ──────────────────────────────────────────────────────────
function coverFrame(c, t, low) {
  const since = t - c.rustleT0;
  if (since >= 0 && since < 440) return 4 + Math.min(3, Math.floor(since / 110));
  const f = Math.floor(t / 280 + c.phase) % 4;
  return low ? (f < 2 ? 0 : 2) : f;
}

function drawCover(w, ctx, st, c, t) {
  const im = img("cover/" + (c.k === "mushroom" ? "mushroom" : c.k));
  const L = w.leader;
  const d = COVER_DRAW[c.k] || COVER_DRAW.bush;
  const base = c.y + c.r * 0.62;
  if (!im) {
    // قبل تحميل الصورة: بقعة خضراء بسيطة
    ctx.fillStyle = "rgba(60,110,50,0.55)";
    ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r, c.r * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    return;
  }
  const fw = im.naturalWidth / 8, fh = im.naturalHeight;
  const dw = d.w, dh = dw * fh / fw;
  const frame = coverFrame(c, t, currentPerf()?.low);
  let a = 1;
  if (L && st.tracker.idx === c.i) a = 0.62; // أنا داخلها: أرى نفسي من خلالها
  else if (L && d.tall && Math.abs(L.x - c.x) < dw * 0.42 && L.y < base - 6 && L.y > base - dh) a = 0.5;
  ctx.globalAlpha = a;
  ctx.drawImage(im, fw * frame, 0, fw, fh, c.x - dw / 2, base - dh, dw, dh);
  ctx.globalAlpha = 1;
}

function drawSceneryItem(w, ctx, it, t, dark) {
  const [k, x, y, flip] = it;
  const im = img("scenery/" + k);
  if (!im) return;
  const dw = SCENERY_W[k] || 110, dh = dw * im.naturalHeight / im.naturalWidth;
  const L = w.leader;
  let a = 1;
  if (L && Math.abs(L.x - x) < dw * 0.45 && L.y < y - 6 && L.y > y - dh * 0.95) a = 0.45;
  if (dark && SCENERY_GLOW[k]) {
    const g = ctx.createRadialGradient(x, y - dh * 0.4, 0, x, y - dh * 0.4, dw * 1.3);
    g.addColorStop(0, `rgba(${SCENERY_GLOW[k]},0.35)`);
    g.addColorStop(1, `rgba(${SCENERY_GLOW[k]},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - dw * 1.3, y - dh * 0.4 - dw * 1.3, dw * 2.6, dw * 2.6);
  }
  ctx.globalAlpha = a;
  if (flip) {
    ctx.save(); ctx.translate(x, 0); ctx.scale(-1, 1);
    ctx.drawImage(im, -dw / 2, y - dh, dw, dh);
    ctx.restore();
  } else ctx.drawImage(im, x - dw / 2, y - dh, dw, dh);
  ctx.globalAlpha = 1;
  const fire = SCENERY_FIRE[k];
  if (fire) {
    const fx = img("fx/" + fire[0]);
    if (fx) {
      const fwid = fx.naturalWidth / 4, f = Math.floor(t / 120 + x) % 4;
      const ww = fire[2], hh = ww * fx.naturalHeight / fwid;
      ctx.drawImage(fx, fwid * f, 0, fwid, fx.naturalHeight, x - ww / 2, y - dh * fire[1] - hh * 0.85, ww, hh);
    }
  }
}

/** يضيف النباتات والعناصر الطويلة إلى ترتيب العمق مع الشخصيات */
export function addSceneryToSorter(w, ds) {
  const st = state(w);
  if (!st.key) return;
  const t = performance.now();
  const vis = (x, y, m) => (typeof w._isEntityVisible === "function" ? w._isEntityVisible(x, y, m) : true);
  for (const c of st.covers) {
    if (!vis(c.x, c.y, 200)) continue;
    ds.add(c.x, c.y + c.r * 0.62, (cx) => drawCover(w, cx, st, c, t));
  }
  const dark = st.key === "cave";
  for (const it of SCENERY[st.key] || []) {
    if (!vis(it[1], it[2] - 60, 220)) continue;
    ds.add(it[1], it[2], (cx) => drawSceneryItem(w, cx, it, t, dark));
  }
}

/** الأرضية المسطحة: بركة الواحة، ختم الحلبة، والمخلوقات الصغيرة على الأرض */
export function drawSceneryGround(w, ctx) {
  const st = state(w);
  if (!st.key) return;
  const t = performance.now();
  const pond = PONDS[st.key];
  if (pond) drawPond(ctx, pond, t);
  if (st.key === "horde") {
    const seal = img("scenery/arena-seal");
    if (seal) {
      const dw = 760, dh = dw * seal.naturalHeight / seal.naturalWidth;
      ctx.drawImage(seal, w.W / 2 - dw / 2, w.H / 2 - dh / 2, dw, dh);
    }
  }
  drawCritters(ctx, st, t, false);
}

function drawPond(ctx, p, t) {
  const im = img("scenery/pond");
  if (!im) return;
  const dh = p.w * im.naturalHeight / im.naturalWidth;
  ctx.drawImage(im, p.x - p.w / 2, p.y - dh / 2, p.w, dh);
  const sp = img("fx/env-sparkle");
  if (sp && !currentPerf()?.low) {
    const fw = sp.naturalWidth / 4, f = Math.floor(t / 220) % 4;
    const ww = p.w * 0.5, hh = ww * sp.naturalHeight / fw;
    ctx.globalAlpha = 0.85;
    ctx.drawImage(sp, fw * f, 0, fw, sp.naturalHeight, p.x - ww / 2, p.y - hh / 2, ww, hh);
    ctx.globalAlpha = 1;
  }
}

/** فوق الكائنات: انفجار الأوراق عند الدخول والفراشات الطائرة */
export function drawSceneryFx(w, ctx) {
  const st = w?._scn;
  if (!st?.key) return;
  const t = performance.now();
  st.fx = st.fx.filter((f) => t - f.t0 < 520);
  for (const f of st.fx) {
    const im = img("fx/" + f.k);
    if (!im) continue;
    const fw = im.naturalWidth / 4, fr = Math.min(3, Math.floor((t - f.t0) / 130));
    const ww = 92, hh = ww * im.naturalHeight / fw;
    ctx.drawImage(im, fw * fr, 0, fw, im.naturalHeight, f.x - ww / 2, f.y - hh / 2, ww, hh);
  }
  drawCritters(ctx, st, t, true);
}

/** إطار أوراق حول الشاشة وشارة «مختبئ» حين يختبئ بطلي */
export function drawSceneryScreen(w, ctx) {
  const st = w?._scn;
  const tr = st?.tracker;
  if (!st?.key || !(tr.hidden || tr.spent)) return;
  const c = ctx.canvas;
  if (!c) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const W = c.width, H = c.height, m = Math.min(W, H);
  if (tr.hidden) {
    const g = ctx.createRadialGradient(W / 2, H / 2, m * 0.38, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, "rgba(20,60,20,0)");
    g.addColorStop(1, "rgba(25,70,25,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  const s = Math.max(1, m / 420);
  ctx.font = `bold ${Math.round(13 * s)}px sans-serif`;
  ctx.textAlign = "center";
  // آخر 10 ثوانٍ: الشجيرة تهتز وعدّ تنازلي، ثم تنكشف حتى تغادرها
  const held = tr.hidden ? Date.now() - tr.hidAt : 0;
  const label = tr.spent ? "👁️ انكشف مخبؤك — انتقل لشجيرة أخرى"
    : held >= CAMP_MS ? `⏳ ينكشف مخبؤك بعد ${Math.max(1, Math.ceil((HIDE_MAX_MS - held) / 1000))}`
      : "🌿 مختبئ — لا يراك الأعداء";
  const tw = ctx.measureText(label).width + 22 * s;
  const y = H * 0.205; // تحت لوحة حدث الخريطة
  ctx.fillStyle = tr.spent ? "rgba(90,30,14,0.8)" : held >= CAMP_MS ? "rgba(96,66,10,0.8)" : "rgba(20,50,20,0.72)";
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(W / 2 - tw / 2, y - 16 * s, tw, 24 * s, 12 * s); else ctx.rect(W / 2 - tw / 2, y - 16 * s, tw, 24 * s);
  ctx.fill();
  ctx.fillStyle = tr.spent ? "#ffd9c2" : held >= CAMP_MS ? "#ffeab0" : "#d9ffc9";
  ctx.fillText(label, W / 2, y + 1 * s);
  ctx.restore();
}

// ── 🦎 مخلوقات صغيرة (زينة لا تؤثر في اللعب) ─────────────────────
const CRITTER_SETS = {
  campaign: ["lizard", "lizard", "sparrow", "butterfly", "butterfly", "beetle"],
  extraction: ["lizard", "sparrow", "butterfly", "butterfly", "beetle"],
  br: ["lizard", "lizard", "sparrow", "sparrow", "beetle"],
  horde: ["beetle", "beetle", "lizard"],
  cave: [],
};
const CRITTER = { lizard: { w: 34, sp: 120 }, sparrow: { w: 26, sp: 40 }, butterfly: { w: 22, sp: 34, fly: true }, beetle: { w: 18, sp: 14 } };

function updateCritters(w, st, dt) {
  if (currentPerf()?.low) { st.critters = []; return; }
  const L = w.leader;
  if (!L) return;
  if (!st.critters) st.critters = [];
  const kinds = CRITTER_SETS[st.key] || [];
  // تبقى قريبة من الكاميرا: من يبتعد كثيرًا يولد من جديد حول البطل
  while (st.critters.length < kinds.length) {
    const k = kinds[st.critters.length];
    st.critters.push(spawnCritter(k, L));
  }
  for (let i = 0; i < st.critters.length; i++) {
    const c = st.critters[i];
    if (Math.hypot(c.x - L.x, c.y - L.y) > 900) { st.critters[i] = spawnCritter(c.k, L); continue; }
    const spec = CRITTER[c.k];
    const near = Math.hypot(c.x - L.x, c.y - L.y) < 90;
    if (near && !spec.fly) { // تهرب من البطل
      const a = Math.atan2(c.y - L.y, c.x - L.x);
      c.tx = c.x + Math.cos(a) * 220; c.ty = c.y + Math.sin(a) * 220; c.wait = 0;
    }
    if (c.wait > 0) { c.wait -= dt; c.moving = false; continue; }
    const dx = c.tx - c.x, dy = c.ty - c.y, d = Math.hypot(dx, dy);
    if (d < 4) { c.wait = 0.6 + Math.random() * 2.5; c.tx = c.x + (Math.random() - 0.5) * 260; c.ty = c.y + (Math.random() - 0.5) * 200; c.moving = false; continue; }
    const sp = spec.sp * (near ? 2 : 1);
    c.x += (dx / d) * Math.min(d, sp * dt); c.y += (dy / d) * Math.min(d, sp * dt);
    c.face = dx >= 0 ? 1 : -1; c.moving = true;
  }
}

function spawnCritter(k, L) {
  const a = Math.random() * Math.PI * 2, d = 250 + Math.random() * 400;
  const x = L.x + Math.cos(a) * d, y = L.y + Math.sin(a) * d;
  return { k, x, y, tx: x, ty: y, wait: Math.random() * 2, face: 1, moving: false, ph: Math.random() * 10 };
}

function drawCritters(ctx, st, t, flying) {
  if (!st.critters) return;
  for (const c of st.critters) {
    const spec = CRITTER[c.k];
    if (!!spec.fly !== flying) continue;
    const im = img("critters/" + c.k);
    if (!im) continue;
    const fw = im.naturalWidth / 4;
    const f = spec.fly || c.moving ? Math.floor(t / (spec.fly ? 90 : 80) + c.ph) % 4 : 0;
    const ww = spec.w, hh = ww * im.naturalHeight / fw;
    const lift = spec.fly ? 26 + Math.sin(t / 400 + c.ph) * 8 : 0;
    ctx.save();
    ctx.translate(c.x, c.y - lift);
    if (c.face < 0) ctx.scale(-1, 1);
    ctx.drawImage(im, fw * f, 0, fw, im.naturalHeight, -ww / 2, -hh, ww, hh);
    ctx.restore();
  }
}

/** مقاس منصة التسليم: مركز المنصة الحجرية في الصورة يقع على نقطة التسليم نفسها */
export const DEPOSIT_ART = Object.freeze({ w: 200, anchorY: 0.7 });

/** 🛒 منصة التسليم في غارة الذهب (بدل العربة الصغيرة). يعيد false قبل تحميل الصورة */
export function drawDepositArt(ctx, x, y) {
  const im = img("scenery/deposit");
  if (!im) return false;
  const dw = DEPOSIT_ART.w, dh = dw * im.naturalHeight / im.naturalWidth;
  ctx.drawImage(im, x - dw / 2, y - dh * DEPOSIT_ART.anchorY, dw, dh);
  return true;
}

/** 🕳️ فتحة نفق الكهف (بدل الرمز). يعيد false قبل تحميل الصورة */
export function drawTunnelArt(ctx, x, y) {
  const im = img("scenery/tunnel-hole");
  if (!im) return false;
  const dw = 120, dh = dw * im.naturalHeight / im.naturalWidth;
  ctx.drawImage(im, x - dw / 2, y - dh / 2, dw, dh);
  return true;
}

/** 🌋 فقاعات الحمم المتحركة فوق بركة الكهف */
export function drawLavaArt(ctx, x, y, r, t = performance.now()) {
  const im = img("fx/env-lava");
  if (!im) return false;
  const fw = im.naturalWidth / 4, f = Math.floor(t / 180 + x) % 4;
  const ww = r * 2.1, hh = ww * im.naturalHeight / fw;
  ctx.drawImage(im, fw * f, 0, fw, im.naturalHeight, x - ww / 2, y - hh / 2, ww, hh);
  return true;
}

/** 🌪️ جدار العاصفة الرملية على حافة دائرة المعركة الملكية */
export function drawSandstormWall(ctx, zx, zy, radius, t = performance.now()) {
  const im = img("fx/env-sandstorm");
  if (!im || currentPerf()?.low) return false;
  const fw = im.naturalWidth / 4, fh = im.naturalHeight;
  const n = Math.max(12, Math.min(64, Math.round((2 * Math.PI * radius) / 120)));
  const ww = 150, hh = ww * fh / fw;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + t / 9000;
    const x = zx + Math.cos(a) * radius, y = zy + Math.sin(a) * radius;
    const f = Math.floor(t / 140 + i) % 4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + Math.PI / 2);
    ctx.globalAlpha = 0.8;
    ctx.drawImage(im, fw * f, 0, fw, fh, -ww / 2, -hh / 2, ww, hh);
    ctx.restore();
  }
  return true;
}

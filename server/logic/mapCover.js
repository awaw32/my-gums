"use strict";

/**
 * =============================================================================
 *  🌿 الاختباء بين الشجيرات والنخيل والعشب الطويل (server/logic/mapCover.js)
 * =============================================================================
 *  أماكن الاختباء في كل خريطة (مطابقة حرفيًا لـ MAP_COVERS في js/map-cover.js،
 *  والاختبار يتأكد من التطابق). الخادم وحده يقرر من «مختبئ»:
 *   - يدخل اللاعب حدود الشجيرة ويبقى فيها 0.6ث ← مختبئ.
 *   - المختبئ لا يُرسل موضعه للأعداء أصلًا (فلا يكشفه هاتف معدّل)، ورفاق
 *     فريقه/تحالفه يرونه شفافًا.
 *   - يراه العدو إن لامس الشجيرة (60 بكسل من حافتها) أو دخل الشجيرة نفسها.
 *   - الهجوم/تلقي الضرر/فتح صندوق ← ينكشف، ولا يختبئ مجددًا 5 ثوانٍ.
 *   - الوحوش العادية تفقد أثره؛ الزعماء لا يُخدعون، ووحوش الحشد تشمّه بعد 8ث.
 *   - حركته داخل الشجيرة تهزّها عند الجميع (بلا اسم).
 *   - لا تخييم: بعد 20ث تهتز شجيرته وحدها كل 2.5ث، وبعد 30ث ينكشف ولا تخفيه
 *     الشجيرة نفسها حتى يغادرها 20ث.
 *   - 🗡️ الكمين: أول ضربة من الاختباء (أو خلال 1.5ث من الخروج منه) ×1.5.
 *   - 👹 زئير الزعيم: إن اختبأ أحد قربه يزأر، وبعد ثانية ينكشف كل مختبئ في مداه.
 * =============================================================================
 */

/** نصف قطر حدود كل نوع (على الأرض؛ البيضاوي أقصر عموديًا ×0.75) */
const COVER_R = Object.freeze({ bush: 38, grass: 44, palm: 42, reeds: 38, acacia: 40, mushroom: 40 });
const COVER_Y_SQUASH = 0.75;

/** [النوع، x، y] لكل خريطة */
const MAP_COVERS = Object.freeze({
  campaign: [
    ["palm", 1754, 1377],
    ["palm", 683, 1361],
    ["palm", 1146, 1744],
    ["palm", 639, 1156],
    ["palm", 1588, 808],
    ["palm", 996, 669],
    ["palm", 1170, 616],
    ["reeds", 1420, 1788],
    ["reeds", 1752, 1653],
    ["reeds", 1300, 1668],
    ["bush", 2187, 471],
    ["bush", 677, 2035],
    ["bush", 2219, 2002],
    ["bush", 454, 1329],
    ["bush", 1292, 140],
    ["bush", 1790, 1770],
    ["bush", 1408, 366],
    ["bush", 1258, 2184],
    ["bush", 1025, 2209],
    ["bush", 2247, 592],
    ["bush", 326, 2267],
    ["bush", 2220, 1048],
    ["bush", 142, 2090],
    ["bush", 1366, 2068],
    ["bush", 474, 2256],
    ["bush", 1661, 1759],
    ["bush", 541, 130],
    ["bush", 1996, 2187],
    ["bush", 1745, 2035],
    ["bush", 288, 1737],
    ["bush", 2119, 1831],
    ["bush", 809, 231],
    ["acacia", 810, 1040],
    ["acacia", 640, 1670],
    ["acacia", 845, 365],
    ["acacia", 1691, 187],
    ["acacia", 437, 600],
    ["acacia", 2318, 335],
    ["grass", 481, 2081],
    ["grass", 561, 2106],
    ["grass", 532, 2012],
    ["grass", 520, 1910],
    ["grass", 427, 2112],
    ["grass", 2090, 2060],
    ["grass", 2090, 1960],
  ],
  extraction: [
    ["reeds", 676, 1125],
    ["reeds", 896, 1490],
    ["reeds", 789, 1050],
    ["palm", 1614, 855],
    ["palm", 1728, 765],
    ["palm", 555, 771],
    ["palm", 950, 650],
    ["palm", 1673, 1743],
    ["palm", 1765, 1620],
    ["palm", 691, 1687],
    ["palm", 760, 1880],
    ["bush", 690, 355],
    ["bush", 917, 405],
    ["bush", 1814, 1743],
    ["bush", 226, 636],
    ["bush", 2165, 745],
    ["bush", 2176, 2159],
    ["bush", 317, 1236],
    ["bush", 730, 2010],
    ["bush", 2227, 1227],
    ["bush", 1319, 818],
    ["bush", 243, 2168],
    ["bush", 238, 128],
    ["bush", 1719, 1866],
    ["bush", 660, 2199],
    ["bush", 565, 1755],
    ["bush", 1526, 2130],
  ],
  br: [
    ["grass", 906, 277],
    ["grass", 909, 369],
    ["grass", 973, 420],
    ["grass", 861, 326],
    ["grass", 1526, 436],
    ["grass", 1491, 487],
    ["grass", 1532, 374],
    ["grass", 1465, 425],
    ["grass", 340, 1012],
    ["grass", 248, 973],
    ["grass", 431, 998],
    ["grass", 338, 1090],
    ["grass", 1540, 1026],
    ["grass", 333, 1652],
    ["grass", 1064, 1617],
    ["grass", 1103, 1679],
    ["grass", 1068, 1734],
    ["grass", 1127, 1620],
    ["grass", 709, 1094],
    ["grass", 621, 1079],
    ["grass", 1223, 750],
    ["grass", 1248, 809],
    ["grass", 1327, 853],
    ["grass", 1248, 671],
    ["acacia", 521, 1397],
    ["acacia", 677, 194],
    ["acacia", 1836, 642],
    ["acacia", 1879, 1778],
    ["acacia", 132, 97],
    ["acacia", 1148, 1302],
    ["acacia", 1554, 1762],
    ["acacia", 1047, 1414],
    ["bush", 1764, 138],
    ["bush", 204, 248],
    ["bush", 217, 441],
    ["bush", 1312, 990],
    ["bush", 367, 683],
    ["bush", 1354, 251],
    ["bush", 936, 1890],
    ["bush", 554, 623],
  ],
  horde: [
    ["bush", 1102, 2068],
    ["bush", 2231, 1004],
    ["bush", 1591, 275],
    ["bush", 1937, 495],
    ["bush", 2091, 1643],
    ["bush", 1355, 2028],
    ["bush", 1712, 571],
    ["bush", 285, 1595],
    ["bush", 2062, 1045],
  ],
  cave: [
    ["mushroom", 985, 488],
    ["mushroom", 126, 1315],
    ["mushroom", 364, 1248],
    ["mushroom", 2310, 1812],
    ["mushroom", 2237, 1078],
    ["mushroom", 1178, 709],
    ["mushroom", 1354, 518],
    ["mushroom", 228, 1175],
    ["mushroom", 174, 2260],
    ["mushroom", 1218, 585],
    ["mushroom", 118, 394],
  ],
});

const HIDE_SETTLE_MS = 600;
const REVEAL_BLOCK_MS = 5000;
const TOUCH_R = 60;
/** اهتزاز الإنذار يبدأ بعد هذه المدة من الاختباء المتصل */
const CAMP_MS = 20000;
const CAMP_RUSTLE_MS = 2500;
/** أقصى اختباء متصل في شجيرة واحدة، ثم مدة لا تخفيه فيها بعد مغادرتها */
const HIDE_MAX_MS = 30000;
const COVER_REST_MS = 20000;
/** ضربة الكمين */
const AMBUSH_MULT = 1.5;
const AMBUSH_GRACE_MS = 1500;
/** زئير الزعيم */
const ROAR_R = 420;
const ROAR_FIRST_MS = 8000;
const ROAR_EVERY_MS = 20000;
const ROAR_WINDUP_MS = 1000;
const HORDE_SNIFF_MS = 8000;
const RUSTLE_MIN_MS = 700;
const RUSTLE_MOVE_PX = 6;

/** مفتاح خريطة الاختباء لوضع اللاعب (null = لا اختباء: الساحة، القصة، القرية…) */
function mapKeyForMode(mode) {
  switch (mode || "campaign") {
    case "campaign": return "campaign";
    case "extraction": return "extraction";
    case "battle_royale": return "br";
    case "horde": return "horde";
    case "cave": return "cave";
    default: return null;
  }
}

/** رقم الشجيرة التي تحوي النقطة في هذه الخريطة، أو -1 */
function coverAt(mapKey, x, y) {
  const list = MAP_COVERS[mapKey];
  if (!list || !Number.isFinite(x) || !Number.isFinite(y)) return -1;
  for (let i = 0; i < list.length; i++) {
    const [k, cx, cy] = list[i];
    const r = COVER_R[k] || 40;
    const dx = (x - cx) / r, dy = (y - cy) / (r * COVER_Y_SQUASH);
    if (dx * dx + dy * dy <= 1) return i;
  }
  return -1;
}

function coverInfo(mapKey, idx) {
  const c = MAP_COVERS[mapKey]?.[idx];
  return c ? { k: c[0], x: c[1], y: c[2], r: COVER_R[c[0]] || 40 } : null;
}

/**
 * حالة اختباء اللاعب الآن (تُحدَّث من موضعه الذي يعرفه الخادم).
 * @returns {null|{key:string, idx:number, since:number, hidden:boolean}}
 */
function hideState(c, t = Date.now()) {
  if (!c) return null;
  const key = mapKeyForMode(c.mode);
  const idx = key && !(Number(c.downedUntil) > t) ? coverAt(key, c.x, c.y) : -1;
  if (idx < 0) { c._hide = null; return null; }
  let h = c._hide;
  if (!h || h.key !== key || h.idx !== idx) {
    h = c._hide = { key, idx, since: t, rustleAt: 0, rx: c.x, ry: c.y, hidden: false };
  }
  const tired = c._coverTired;
  if (tired && tired.key === key && tired.idx === idx && t < tired.until) {
    // بقي في الشجيرة المكشوفة: المهلة تبدأ من مغادرته لا من انكشافه
    if (h.spent) tired.until = t + COVER_REST_MS;
    h.since = t;
    h.hidden = false;
    return h;
  }
  h.hidden = t - h.since >= HIDE_SETTLE_MS && t >= (c._hideBlockUntil || 0);
  if (!h.hidden) { h.hidAt = 0; return h; }
  if (!h.hidAt) h.hidAt = t;
  if (t - h.hidAt >= HIDE_MAX_MS) {
    h.spent = true;
    h.hidden = false;
    h.since = t;
    h.hidAt = 0;
    c._coverTired = { key, idx, until: t + COVER_REST_MS };
    c._hiddenSeenAt = 0;
    c._revealWhy = "tired";
    return h;
  }
  c._hiddenSeenAt = t;
  c._revealWhy = "";
  return h;
}

function isHidden(c, t = Date.now()) {
  return !!hideState(c, t)?.hidden;
}

/** هجوم/ضرر/صندوق: ينكشف فورًا ولا يختبئ قبل 5 ثوانٍ */
function reveal(c, t = Date.now(), why = "") {
  if (!c) return;
  c._hideBlockUntil = t + REVEAL_BLOCK_MS;
  c._hiddenSeenAt = 0;
  c._revealWhy = why;
  if (c._hide) { c._hide.since = t; c._hide.hidden = false; c._hide.hidAt = 0; }
}

/**
 * هجوم اللاعب: يكشفه، ويعيد true إن كان ضربة كمين (كان مختبئًا الآن أو قبل
 * 1.5ث على الأكثر). تُحسب مرة واحدة: الضربة التالية عادية حتى يختبئ من جديد.
 */
function strike(c, t = Date.now()) {
  if (!c) return false;
  hideState(c, t);
  const ambush = !!c._hiddenSeenAt && t - c._hiddenSeenAt <= AMBUSH_GRACE_MS;
  reveal(c, t);
  return ambush;
}

/**
 * زئير الزعيم الكاشف. يُستدعى كل دورة للزعيم الحي.
 * clients = من يشاركه الخريطة. يعيد حدث الزئير (بداية الإنذار) أو null.
 */
function bossRoar(m, clients, t = Date.now()) {
  if (!m || !m.alive) return null;
  if (!m._coverRoarAt) m._coverRoarAt = t + ROAR_FIRST_MS;
  const inRange = (c) => Math.hypot(c.x - m.x, c.y - m.y) <= ROAR_R && isHidden(c, t);
  if (m._coverRoarDue) {
    if (t < m._coverRoarDue) return null;
    m._coverRoarDue = 0;
    m._coverRoarAt = t + ROAR_EVERY_MS;
    for (const c of clients) if (inRange(c)) reveal(c, t, "roar");
    return null;
  }
  if (t < m._coverRoarAt || !clients.some(inRange)) return null;
  m._coverRoarDue = t + ROAR_WINDUP_MS;
  return { id: m.id, dmg: 0, tg: [], ab: "roar", r: ROAR_R };
}

/** هل يرى viewer اللاعبَ target؟ mate = نفس الفريق أو التحالف */
function canSee(viewer, target, t = Date.now(), mate = false) {
  if (!target || viewer === target || mate) return true;
  const st = hideState(target, t);
  if (!st || !st.hidden) return true;
  if (!viewer || !Number.isFinite(viewer.x)) return false;
  const vs = hideState(viewer, t);
  if (vs && vs.key === st.key && vs.idx === st.idx) return true; // عدوّان في شجيرة واحدة
  const cv = coverInfo(st.key, st.idx);
  return Math.hypot(viewer.x - cv.x, viewer.y - cv.y) <= cv.r + TOUCH_R;
}

/**
 * هل الوحش لا يرى هذا اللاعب؟ m = { x, y, boss }، kind = "horde" للحشد
 */
function hiddenFromMonster(c, m, t = Date.now(), kind = "") {
  const st = hideState(c, t);
  if (!st || !st.hidden) return false;
  if (m && (m.boss || m.isBoss || m.isMapBoss || m.tag === "boss")) return false;
  if (kind === "horde" && t - st.since > HORDE_SNIFF_MS) return false;
  if (m && Number.isFinite(m.x) && Math.hypot(m.x - c.x, m.y - c.y) < TOUCH_R) return false;
  return true;
}

/**
 * اهتزازات هذه الدورة: مختبئ تحرك داخل شجيرته، أو طال بقاؤه فيها (ضد التخييم).
 * @returns {Array<{c:object, key:string, idx:number}>}
 */
function rustles(clients, t = Date.now()) {
  const out = [];
  for (const c of clients) {
    const st = hideState(c, t);
    if (!st || !st.hidden) continue;
    const moved = Math.hypot(c.x - st.rx, c.y - st.ry) > RUSTLE_MOVE_PX;
    const camping = t - st.hidAt > CAMP_MS;
    const gap = t - st.rustleAt;
    if ((moved && gap >= RUSTLE_MIN_MS) || (camping && gap >= CAMP_RUSTLE_MS)) {
      st.rustleAt = t; st.rx = c.x; st.ry = c.y;
      out.push({ c, key: st.key, idx: st.idx });
    }
  }
  return out;
}

/** بصمة من هو مختبئ الآن (تغيّرها يستدعي قائمة لاعبين كاملة جديدة) */
function hiddenSignature(clients, t = Date.now()) {
  let s = "";
  for (const c of clients) if (isHidden(c, t)) s += c.username + ",";
  return s;
}

module.exports = {
  COVER_R, COVER_Y_SQUASH, MAP_COVERS, HIDE_SETTLE_MS, REVEAL_BLOCK_MS, TOUCH_R, CAMP_MS, HORDE_SNIFF_MS,
  HIDE_MAX_MS, COVER_REST_MS, AMBUSH_MULT, AMBUSH_GRACE_MS, ROAR_R, ROAR_FIRST_MS, ROAR_EVERY_MS, ROAR_WINDUP_MS,
  mapKeyForMode, coverAt, coverInfo, hideState, isHidden, reveal, strike, bossRoar, canSee, hiddenFromMonster, rustles, hiddenSignature,
};

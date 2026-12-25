// ═══════════════════════════════════════════════════════════════════
//  🌿 أماكن الاختباء: شجيرات ونخيل وعشب طويل وفطر الكهف
//  ---------------------------------------------------------------------------
//  MAP_COVERS مطابقة حرفيًا لـ server/logic/mapCover.js (الاختبار يتأكد).
//  الخادم وحده يقرر من «مختبئ» عن غيره؛ هذا الملف للرسم وللتوقع المحلي
//  (وحوش الكهف والحشد الفردي تُدار على الجوال نفسه).
// ═══════════════════════════════════════════════════════════════════

export const COVER_R = Object.freeze({ bush: 38, grass: 44, palm: 42, reeds: 38, acacia: 40, mushroom: 40 });
export const COVER_Y_SQUASH = 0.75;
export const HIDE_SETTLE_MS = 600;
export const REVEAL_BLOCK_MS = 5000;
export const TOUCH_R = 60;
export const HORDE_SNIFF_MS = 8000;
export const CAMP_MS = 20000;
export const HIDE_MAX_MS = 30000;
export const COVER_REST_MS = 20000;
export const AMBUSH_MULT = 1.5;
export const AMBUSH_GRACE_MS = 1500;
export const ROAR_R = 420;
export const ROAR_FIRST_MS = 8000;
export const ROAR_EVERY_MS = 20000;
export const ROAR_WINDUP_MS = 1000;

/** [النوع، x، y] لكل خريطة */
export const MAP_COVERS = Object.freeze({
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
    ["bush", 1794, 1796],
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
    ["acacia", 744, 1071],
    ["acacia", 550, 1667],
    ["acacia", 845, 365],
    ["acacia", 1691, 187],
    ["acacia", 437, 600],
    ["acacia", 2318, 335],
    ["grass", 481, 2081],
    ["grass", 561, 2106],
    ["grass", 532, 2012],
    ["grass", 486, 1971],
    ["grass", 427, 2112],
    ["grass", 2059, 2023],
    ["grass", 2063, 1958],
  ],
  extraction: [
    ["reeds", 676, 1125],
    ["reeds", 896, 1490],
    ["reeds", 789, 1050],
    ["palm", 1614, 855],
    ["palm", 1728, 765],
    ["palm", 555, 771],
    ["palm", 682, 652],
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
    ["bush", 729, 2042],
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

/** مفتاح خريطة الاختباء لوضع اللاعب (نفس الخادم) */
export function mapKeyForMode(mode) {
  switch (mode || "campaign") {
    case "campaign": return "campaign";
    case "extraction": return "extraction";
    case "battle_royale": return "br";
    case "horde": return "horde";
    case "cave": return "cave";
    default: return null;
  }
}

/** رقم الشجيرة التي تحوي النقطة أو -1 */
export function coverAt(mapKey, x, y) {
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

/** متتبع اختباء محلي (نفس قواعد الخادم) */
export function createHideTracker() {
  return { key: null, idx: -1, since: 0, blockUntil: 0, hidden: false, hidAt: 0, seenAt: 0, spent: false, tired: null };
}

/** انتهت مدة الاختباء في هذه الشجيرة: لا تخفيه حتى يغادرها COVER_REST_MS */
export function exhaustCover(tr, t) {
  if (tr.idx < 0) return;
  tr.tired = { key: tr.key, idx: tr.idx, until: t + COVER_REST_MS };
  tr.spent = true;
  tr.hidden = false;
  tr.since = t;
  tr.hidAt = 0;
  tr.seenAt = 0;
}

export function trackHide(tr, mapKey, x, y, t) {
  const idx = mapKey ? coverAt(mapKey, x, y) : -1;
  if (idx < 0) { tr.key = null; tr.idx = -1; tr.hidden = false; tr.hidAt = 0; tr.spent = false; return tr; }
  if (tr.key !== mapKey || tr.idx !== idx) { tr.key = mapKey; tr.idx = idx; tr.since = t; tr.hidAt = 0; tr.spent = false; }
  if (tr.tired && tr.tired.key === mapKey && tr.tired.idx === idx && t < tr.tired.until) {
    if (tr.spent) tr.tired.until = t + COVER_REST_MS;
    tr.since = t;
    tr.hidden = false;
    return tr;
  }
  tr.hidden = t - tr.since >= HIDE_SETTLE_MS && t >= tr.blockUntil;
  if (!tr.hidden) { tr.hidAt = 0; return tr; }
  if (!tr.hidAt) tr.hidAt = t;
  if (t - tr.hidAt >= HIDE_MAX_MS) { exhaustCover(tr, t); return tr; }
  tr.seenAt = t;
  return tr;
}

export function revealHide(tr, t) {
  tr.blockUntil = t + REVEAL_BLOCK_MS;
  tr.since = t;
  tr.hidden = false;
  tr.hidAt = 0;
  tr.seenAt = 0;
}

/** هل ضربتي الآن ضربة كمين؟ (مختبئ، أو خرجت من شجيرتي قبل لحظة) */
export function canAmbush(tr, t) {
  return !!tr?.seenAt && t - tr.seenAt <= AMBUSH_GRACE_MS;
}

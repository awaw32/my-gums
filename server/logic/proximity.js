"use strict";

/**
 * =============================================================================
 *  📡 بث اللاعبين حسب القرب
 * =============================================================================
 *  حتى PROX_MIN_CLIENTS لاعبًا متصلًا يستلم الجميع القائمة الكاملة (كما كان).
 *  فوق ذلك يستلم كل لاعب فقط من يشاركه الخريطة نفسها وفي محيطه، إضافة إلى
 *  رفاقه (نفس الفريق أو التحالف) أينما كانوا. المعركة الملكية تبقى كاملة
 *  لأن عداد الأحياء فيها يحتاج كل اللاعبين.
 * =============================================================================
 */

const PROX_MIN_CLIENTS = 40;
const PROX_RADIUS = 1600;

/** نفس قاعدة العميل (js/network-sync.js sharesWorldWith) */
function sharesWorld(a, b) {
  if (a !== b) return false;
  return a === "campaign" || a === "battle_royale" || a === "extraction";
}

/**
 * @param {object} viewer عميل الخادم (mode, x, y, partyCode, allianceId)
 * @param {Array<object>} entries عناصر قائمة world_players (مع _c للعميل الأصلي)
 * @returns {Array<object>} ما يراه هذا اللاعب
 */
function visibleFor(viewer, entries, allianceOf = () => "") {
  const mode = viewer.mode || "campaign";
  const vAlliance = allianceOf(viewer);
  const out = [];
  for (const e of entries) {
    if (e.username === viewer.username) continue;
    const c = e._c;
    const partyMate = !!viewer.partyCode && c.partyCode === viewer.partyCode;
    // 🌊🤝 الحشد فردي إلا مع أعضاء حزبك (الحشد التعاوني)
    if (mode === "horde" && e.mode === "horde" && partyMate) { out.push(e); continue; }
    if (!sharesWorld(mode, e.mode)) continue;
    if (mode === "battle_royale") { out.push(e); continue; }
    const mate = partyMate || (vAlliance && allianceOf(c) === vAlliance);
    const near = Number.isFinite(viewer.x) && Number.isFinite(c.x) && Math.hypot(viewer.x - c.x, viewer.y - c.y) <= PROX_RADIUS;
    if (mate || near) out.push(e);
  }
  return out;
}

module.exports = { PROX_MIN_CLIENTS, PROX_RADIUS, sharesWorld, visibleFor };

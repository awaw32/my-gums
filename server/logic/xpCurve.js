"use strict";

/**
 * server/logic/xpCurve.js
 * منحنى خبرة اللاعب على الخادم — مطابق لـ getXpForLevel في js/economy.js
 * (اختبار tests/save-clamps.test.js يضمن التطابق).
 */

const XP_CURVE_SLOWDOWN_LEVEL = 30;
const XP_BASE_AT_SLOWDOWN = Math.floor(100 * Math.pow(1.15, XP_CURVE_SLOWDOWN_LEVEL - 1));
const PLAYER_MAX_LEVEL = 110;

function getXpForLevel(level) {
  if (level <= 0) return 100;
  if (level <= XP_CURVE_SLOWDOWN_LEVEL) return Math.floor(100 * Math.pow(1.15, level - 1));
  return Math.floor(XP_BASE_AT_SLOWDOWN * Math.pow(1.025, level - XP_CURVE_SLOWDOWN_LEVEL));
}

/** مجموع الخبرة التي جمعها اللاعب منذ المستوى 1 */
function totalXp(level, xp) {
  const lv = Math.max(1, Math.min(PLAYER_MAX_LEVEL, Math.floor(Number(level) || 1)));
  let sum = Math.max(0, Number(xp) || 0);
  for (let l = 1; l < lv; l++) sum += getXpForLevel(l);
  return sum;
}

/** عكس totalXp: من مجموع الخبرة إلى {level, xp} */
function fromTotalXp(total) {
  let left = Math.max(0, Number(total) || 0);
  let level = 1;
  while (level < PLAYER_MAX_LEVEL && left >= getXpForLevel(level)) {
    left -= getXpForLevel(level);
    level++;
  }
  return { level, xp: Math.floor(left) };
}

/** يضيف خبرة لسجل اللاعب على الخادم (مع الترقي) */
function addXp(pData, amount) {
  const t = totalXp(pData.level, pData.xp) + Math.max(0, Number(amount) || 0);
  const r = fromTotalXp(t);
  pData.level = r.level;
  pData.xp = r.xp;
  return r;
}

module.exports = { getXpForLevel, totalXp, fromTotalXp, addXp, PLAYER_MAX_LEVEL };

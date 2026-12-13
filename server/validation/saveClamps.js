"use strict";

/**
 * server/validation/saveClamps.js
 * ============================================================================
 * 🛡️ قصّ ما يرفعه الحفظ فوق الممكن، بدل رفض الحفظ كله (فلا يضيع تقدم اللاعب):
 *  - النقد والذهب: سقف لكل لاعب حسب مستواه (levelScale)، لا سقف عام واحد.
 *    كان 5000 نقد في الثانية للجميع (27 مليونًا في الساعة) حتى للاعب الوادي.
 *  - المستوى والخبرة: الخبرة الكلية لا تزيد أسرع من مستوى كل 30 ثانية تقريبًا.
 *  - عدد القتلى: لا أكثر من 5 في الثانية.
 * نافذة الزمن من ساعة الخادم فقط: econAt / xpAt تُكتب حين يُقبل الحقل نفسه،
 * فلا تصفّرها حفظات الموقع الجزئية.
 * ============================================================================
 */

const { levelScale } = require("../logic/rewardScale");
const { getXpForLevel, totalXp, fromTotalXp } = require("../logic/xpCurve");

// دخل اللاعب الحقيقي من القرى في الثانية (مبانٍ مستوى 30): الوادي ~16 نقد،
// السهول ~376، العرش ~1480. السقف = الأساس × levelScale فيبقى بهامش ×3-6 فوق
// الحقيقي (جوهرة القوة والتحالف والأحداث)، وبحد أعلى عام كما كان.
const INCOME_BASE_PER_SEC = { cash: 100, gold: 80 };
const INCOME_HARD_PER_SEC = { cash: 5000, gold: 2000 };
const INCOME_BURST_SEC = 120; // مكافآت صغيرة لحظية (ترقية رتبة، خيار قصة)
const MAX_WINDOW_SEC = 86400;

function incomePerSec(res, level) {
  return Math.min(INCOME_HARD_PER_SEC[res], INCOME_BASE_PER_SEC[res] * levelScale(level));
}

function windowSec(lastAt, now) {
  const t = Number(lastAt) || 0;
  if (!t) return MAX_WINDOW_SEC;
  return Math.min(MAX_WINDOW_SEC, Math.max(1, (now - t) / 1000));
}

/** يقص incoming.cash/gold في مكانه. يرجع {clamped:{cash?,gold?}, touched} */
function clampIncome(existing, incoming, now = Date.now()) {
  const clamped = {};
  let touched = false;
  const sec = windowSec(existing.econAt || existing.updatedAt || existing.last_active, now);
  for (const res of ["cash", "gold"]) {
    if (incoming[res] === undefined) continue;
    touched = true;
    const oldVal = Number(existing[res]) || 0;
    const gain = Number(incoming[res]) - oldVal;
    if (gain <= 0) continue;
    const per = incomePerSec(res, existing.level);
    const maxGain = per * sec * 1.5 + per * INCOME_BURST_SEC;
    if (gain > maxGain) {
      incoming[res] = Math.floor(oldVal + maxGain);
      clamped[res] = Math.floor(gain - maxGain);
    }
  }
  return { clamped, touched };
}

/** يقص المستوى والخبرة في مكانهما. يرجع {clamped:boolean, touched} */
function clampLevelXp(existing, incoming, now = Date.now()) {
  if (incoming.level === undefined && incoming.xp === undefined) return { clamped: false, touched: false };
  const oldLevel = Number(existing.level) || 1;
  const newLevel = incoming.level !== undefined ? Number(incoming.level) : oldLevel;
  // إعادة الميلاد ترجع المستوى إلى 1 (يتحقق منها validateProgressionChange)
  if (newLevel < oldLevel) return { clamped: false, touched: true };
  const newXp = incoming.xp !== undefined ? incoming.xp : existing.xp;
  const oldTotal = totalXp(oldLevel, existing.xp);
  const newTotal = totalXp(newLevel, newXp);
  const gain = newTotal - oldTotal;
  if (gain <= 0) return { clamped: false, touched: true };
  const sec = windowSec(existing.xpAt || existing.updatedAt || existing.last_active, now);
  const per = getXpForLevel(oldLevel);
  // مستويان دفعة واحدة (مكافأة مهمة أو لفافة) + مستوى كل 30 ثانية
  const maxGain = per * 2 + per * (sec / 30);
  if (gain <= maxGain) return { clamped: false, touched: true };
  const r = fromTotalXp(oldTotal + maxGain);
  incoming.level = r.level;
  incoming.xp = r.xp;
  return { clamped: true, touched: true };
}

const KILLS_PER_SEC = 5;

function clampKills(existing, incoming, now = Date.now()) {
  if (incoming.kills === undefined) return false;
  const oldK = Number(existing.kills) || 0;
  const gain = incoming.kills - oldK;
  if (gain <= 0) return false;
  const sec = windowSec(existing.killsAt || existing.updatedAt || existing.last_active, now);
  const maxGain = Math.ceil(KILLS_PER_SEC * sec) + 20;
  if (gain <= maxGain) return false;
  incoming.kills = oldK + maxGain;
  return true;
}

module.exports = { clampIncome, clampLevelXp, clampKills, incomePerSec, INCOME_BASE_PER_SEC };

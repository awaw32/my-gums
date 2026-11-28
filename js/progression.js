"use strict";

/**
 * ⚔️ تقدّم القائد — خبرة القتل على المقياس الموحد
 * =============================================================================
 * قبل هذا الملف: كل قتلة = 10 خبرة ثابتة، بينما بوابة المستوى 100 تحتاج
 * ≈ 1.02 مليون خبرة → 102,000 قتلة. الآن خبرة القتلة تنمو مع مستوى القائد
 * نفسه (الوحوش أقوى والمكافأة أكبر)، والزعيم يستحق عشرة أضعاف:
 *
 *     XP = (10 + 5 × (المستوى - 1)) × (الزعيم؟ 10 : 1) × (1 + بونص بحث الخبرة %)
 *
 * تقريبًا: المستوى 15 ≈ 110 قتلة، 30 ≈ 450، 50 ≈ 1,200، 100 ≈ 3,600 قتلة
 * إجمالًا (بدل 102 ألف) + مكافآت الفصول والزعماء.
 * مضاعف برستيج الخبرة وحدث ×2 يطبّقهما economy.addXp بعد ذلك (لا تكرار هنا).
 */

export const KILL_XP_BASE = 10;
export const KILL_XP_PER_LEVEL = 5;
export const BOSS_XP_MULTIPLIER = 10;

export function computeKillXp({ playerLevel = 1, isBoss = false, researchEffects = null } = {}) {
  const lvl = Math.max(1, Math.floor(Number(playerLevel) || 1));
  let xp = KILL_XP_BASE + KILL_XP_PER_LEVEL * (lvl - 1);
  if (isBoss) xp *= BOSS_XP_MULTIPLIER;
  const bonus = Math.max(0, Number(researchEffects?.xpBonusPercent) || 0);
  if (bonus > 0) xp = Math.floor(xp * (1 + bonus / 100));
  return Math.max(1, Math.floor(xp));
}

/** إجمالي الخبرة اللازمة للوصول إلى مستوى معيّن (نفس منحنى economy.js) */
export function totalXpForLevel(targetLevel, getXpForLevel) {
  let total = 0;
  for (let lvl = 1; lvl < targetLevel; lvl++) total += getXpForLevel(lvl);
  return total;
}

/** عدد القتلات التقريبي للوصول من مستوى إلى آخر بهذه المعادلة (بدون مكافآت الفصول) */
export function estimateKillsBetween(fromLevel, toLevel, getXpForLevel, researchEffects = null) {
  let kills = 0;
  for (let lvl = fromLevel; lvl < toLevel; lvl++) {
    kills += getXpForLevel(lvl) / computeKillXp({ playerLevel: lvl, researchEffects });
  }
  return Math.round(kills);
}

export default { computeKillXp, totalXpForLevel, estimateKillsBetween, KILL_XP_BASE, KILL_XP_PER_LEVEL, BOSS_XP_MULTIPLIER };

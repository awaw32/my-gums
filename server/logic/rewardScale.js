"use strict";

/**
 * server/logic/rewardScale.js
 * ============================================================================
 * ⚖️ مقياس مكافآت الأحداث حسب مستوى اللاعب
 * كانت مكافآت المهام والهدية والزعيم والموسم والتحديات أرقامًا ثابتة: 400 ذهب
 * تساوي ربع ساعة من دخل لاعب الوادي، ولا تساوي شيئًا للاعب العرش. هنا مضاعف
 * واحد يتبع مراحل اللعبة (الفصول 1/15/30/50/75/100) فتبقى المكافأة نفسها ذات
 * قيمة في كل مرحلة، لكنه أبطأ عمدًا من قفزة دخل القرى حتى لا تصبح الأحداث
 * مصدر الدخل الأول للقوي.
 *  - الذهب والمال والطعام: levelScale (×1 في المستوى 1 حتى ×80 في 100).
 *  - المخطوطات والمطارق: materialScale (أبطأ: ×1 حتى ×4).
 *  - الجواهر والأدوات والأشكال والآثار: ثابتة (عملة نادرة لا تتضخم).
 * ============================================================================
 */

// [المستوى، المضاعف] — يُستكمل بين النقاط لوغاريتميًا فيكون المنحنى ناعمًا
const LEVEL_POINTS = [
  [1, 1],
  [10, 2],
  [20, 4],
  [30, 8],
  [50, 20],
  [75, 45],
  [100, 80],
];

function clampLevel(level) {
  const n = Math.floor(Number(level) || 1);
  return Math.max(1, Math.min(100, n));
}

function levelScale(level) {
  const lv = clampLevel(level);
  for (let i = 1; i < LEVEL_POINTS.length; i++) {
    const [l1, m1] = LEVEL_POINTS[i - 1];
    const [l2, m2] = LEVEL_POINTS[i];
    if (lv <= l2) {
      const t = (lv - l1) / (l2 - l1);
      return Math.exp(Math.log(m1) + t * (Math.log(m2) - Math.log(m1)));
    }
  }
  return LEVEL_POINTS[LEVEL_POINTS.length - 1][1];
}

function materialScale(level) {
  return 1 + (clampLevel(level) - 1) / 33;
}

/** تقريب لطيف للعرض: 1,234 → 1,230 ، 56,789 → 56,800 */
function niceRound(v) {
  if (v < 100) return Math.round(v);
  const mag = Math.pow(10, Math.floor(Math.log10(v)) - 2);
  return Math.round(v / mag) * mag;
}

const MONEY_KEYS = ["gold", "cash", "food"];
const MATERIAL_KEYS = ["scrolls", "hammers"];

/** نسخة من الحزمة بعد ضربها بمقياس المستوى (لا تعدّل الأصل) */
function scaleBundle(bundle, level) {
  if (!bundle || typeof bundle !== "object") return bundle;
  const out = { ...bundle };
  const m = levelScale(level);
  const mm = materialScale(level);
  for (const k of MONEY_KEYS) {
    if (Number(out[k]) > 0) out[k] = niceRound(Number(out[k]) * m);
  }
  for (const k of MATERIAL_KEYS) {
    if (Number(out[k]) > 0) out[k] = Math.round(Number(out[k]) * mm);
  }
  return out;
}

module.exports = { LEVEL_POINTS, levelScale, materialScale, scaleBundle, niceRound };

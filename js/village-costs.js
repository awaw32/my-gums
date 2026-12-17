"use strict";

/**
 * 🏗️ js/village-costs.js — منحنى تكلفة ترقية مباني القرى (منطق فقط)
 * ============================================================================
 * كانت الترقية = upgradeCost × (1 + 0.1 × المستوى) بأرقام كُتبت يدويًا لكل قرية،
 * فلم تكن مرتبطة بما يكسبه اللاعب: أول ترقية في السهول (أكاديمية الفرسان)
 * 68,750 نقد، أي ساعة كاملة من دخل المبنى نفسه، بينما مبانٍ أخرى تسترد ثمنها
 * في دقائق.
 *
 * الآن التكلفة تُقاس بـ«دقائق من دخل القرية الحالية»:
 *   قيمة الترقية = دخل القرية في الدقيقة (بمستوى المبنى) × دقائق(الخطوة) ÷ 5 × وزن المبنى
 *  - دخل القرية = مجموع إنتاج مبانيها الخمسة (نقد + 4 × ذهب، سعر صرف السوق).
 *  - الخطوة = ترتيب الترقية في الرحلة كلها (الوادي 1-9، الأطلال 10-23، ... العرش 67-95)
 *    والدقائق ترتفع بسلاسة من DUR_START إلى DUR_END على طول الرحلة.
 *    (ولا يقل الدخل المرجعي عن دخل القرية السابقة مكتملة، فلا تهبط الأسعار عند الانتقال).
 *  - وزن المبنى ونسبة النقد/الذهب من upgradeCost في js/story.js (المبنى الأغلى يبقى أغلى).
 *  - المخطوطات والمطارق كما كانت: الأساس × (1 + 0.1 × المستوى).
 * فاللاعب يحتاج تقريبًا نفس الوقت لكل جولة ترقيات من أول اللعبة لآخرها، يزيد ببطء،
 * والأرقام تكبر فقط لأن دخله يكبر. الخادم يقرأ الجدول نفسه من
 * server/logic/storyRewardsData.json (node scripts/gen-story-rewards.mjs).
 * ============================================================================
 */

/** سعر الذهب بالنقد (السوق: 1 ذهب = 4 نقد) */
export const GOLD_VALUE = 4;
/** دقائق دخل القرية لترقية مبانيها الخمسة مرة واحدة: أول الوادي ← آخر العرش */
export const DUR_START = 4;
export const DUR_END = 14;
/** أقصى صعود للدخل المرجعي لكل مستوى في أول قرية جديدة */
const ENTRY_RAMP = 1.3;
const CYCLES_PER_MIN = 12; // الإنتاج كل 5 ثوانٍ
const MATERIALS = ["scrolls", "hammers"];

const valueOf = (o) => (Number(o?.cash) || 0) + GOLD_VALUE * (Number(o?.gold) || 0);

/** تقريب لطيف للعرض: 5، 10، 50، 100، 500، 1000 حسب الحجم */
export function roundNice(x) {
  if (x <= 0) return 0;
  const step = x < 100 ? 5 : x < 1000 ? 10 : x < 10000 ? 50 : x < 100000 ? 100 : x < 1000000 ? 500 : 1000;
  return Math.max(step, Math.round(x / step) * step);
}

/** خطوات كل قرية في الرحلة: { villageId: offset } و total */
function stepTable(villages) {
  const offsets = {};
  let total = 0;
  for (const v of villages) {
    offsets[v.id] = total;
    total += Math.max(1, Math.max(...v.buildings.map((b) => b.maxLevel || 1)) - 1);
  }
  return { offsets, total };
}

const villageIncome = (v, lvl) => v.buildings.reduce((s, x) => s + valueOf(x.production), 0) * CYCLES_PER_MIN * (1 + lvl * 0.1);

/**
 * الدخل المرجعي في الدقيقة: دخل القرية بهذا المستوى، ولا يقل عن دخل القرية
 * السابقة مكتملة (قرية الجبل مثلًا تبدأ بدخل أقل من الأطلال المكتملة)، فلا
 * تهبط الأسعار عند الانتقال، ولا يقفز فوقه أكثر من ×1.3 لكل مستوى.
 */
function incomeRef(villages, v, lvl) {
  const i = villages.indexOf(v);
  const prev = i > 0 ? villages[i - 1] : null;
  const prevMax = prev ? villageIncome(prev, Math.max(...prev.buildings.map((b) => b.maxLevel || 1)) - 1) : 0;
  if (!prevMax) return villageIncome(v, lvl);
  // قرية دخلها أكبر بكثير (الأطلال ×3 الوادي): نصعد إليه بـ×1.3 لكل مستوى بدل قفزة واحدة
  return Math.max(prevMax, Math.min(villageIncome(v, lvl), prevMax * Math.pow(ENTRY_RAMP, lvl)));
}

/** دقائق الدخل المطلوبة عند خطوة معيّنة (1..total) */
export function durationAt(step, total) {
  const t = total > 1 ? Math.min(1, Math.max(0, (step - 1) / (total - 1))) : 0;
  return DUR_START * Math.pow(DUR_END / DUR_START, t);
}

/**
 * تكلفة ترقية المبنى من المستوى level إلى level+1.
 * villages: قائمة القرى (STORY_VILLAGES أو نسختها في JSON الخادم: تكفي id, buildings[{id, production, upgradeCost, maxLevel}])
 */
export function computeVillageUpgradeCost(villages, villageId, buildingId, level) {
  const v = villages.find((x) => x.id === villageId);
  const b = v?.buildings.find((x) => x.id === buildingId);
  if (!b) return {};
  const lvl = Math.max(0, Math.floor(Number(level) || 0));
  const n = v.buildings.length;
  const { offsets, total } = stepTable(villages);
  const step = offsets[v.id] + Math.max(1, lvl);
  const incomePerMin = incomeRef(villages, v, lvl);
  const avgBase = v.buildings.reduce((s, x) => s + valueOf(x.upgradeCost), 0) / n;
  const baseVal = valueOf(b.upgradeCost);
  const weight = avgBase > 0 ? baseVal / avgBase : 1;
  const value = (incomePerMin * durationAt(step, total) / n) * weight;
  const cashShare = baseVal > 0 ? (Number(b.upgradeCost.cash) || 0) / baseVal : 1;
  const out = {};
  if (b.upgradeCost.cash) out.cash = roundNice(value * cashShare);
  if (b.upgradeCost.gold) out.gold = roundNice((value * (1 - cashShare)) / GOLD_VALUE);
  for (const r of MATERIALS) {
    if (b.upgradeCost[r]) out[r] = Math.floor(b.upgradeCost[r] * (1 + lvl * 0.1));
  }
  return out;
}

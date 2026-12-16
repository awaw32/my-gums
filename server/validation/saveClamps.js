"use strict";

/**
 * server/validation/saveClamps.js
 * ============================================================================
 * 🛡️ قصّ ما يرفعه الحفظ فوق الممكن، بدل رفض الحفظ كله (فلا يضيع تقدم اللاعب):
 *  - النقد والذهب: سقف لكل لاعب حسب مستواه (levelScale)، لا سقف عام واحد.
 *    كان 5000 نقد في الثانية للجميع (27 مليونًا في الساعة) حتى للاعب الوادي.
 *  - المستوى والخبرة: الخبرة الكلية لا تزيد أسرع من مستوى كل 30 ثانية تقريبًا.
 *  - المخطوطات والمطارق والقوة (انظر أدناه). عدد القتلى صار ملك الخادم.
 * نافذة الزمن من ساعة الخادم فقط: econAt / xpAt تُكتب حين يُقبل الحقل نفسه،
 * فلا تصفّرها حفظات الموقع الجزئية.
 * ============================================================================
 */

const { levelScale, materialScale } = require("../logic/rewardScale");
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
  // مستويان دفعة واحدة (مكافأة مهمة أو لفافة) + مستوى كل دقيقة. المحاكاة
  // (scripts/balance-sim.mjs) تصل المستوى 25 في ساعة و107 في 16 ساعة، أي أبطأ
  // بكثير؛ مستوى كل 30 ثانية كان يوصل الغشاش للمستوى 110 في أقل من ساعة.
  const maxGain = per * 2 + per * (sec / XP_SEC_PER_LEVEL);
  if (gain <= maxGain) return { clamped: false, touched: true };
  const r = fromTotalXp(oldTotal + maxGain);
  incoming.level = r.level;
  incoming.xp = r.xp;
  return { clamped: true, touched: true };
}

const XP_SEC_PER_LEVEL = 60;

// 📜🔨 المخطوطات والمطارق: أقصى إنتاج حقيقي (مبنى منتج مستوى 30) ≈ 2.4 في الثانية
// لكل مبنى. السقف 6/ث × materialScale (×1 حتى ×4) بدل 500/ث للجميع، فلا يُتجاوز
// حاجز الموارد الذي تحميه تكاليف القرى على الخادم.
const MATERIAL_BASE_PER_SEC = { scrolls: 6, hammers: 6 };

function clampMaterials(existing, incoming, now = Date.now()) {
  const clamped = {};
  let touched = false;
  const sec = windowSec(existing.matAt || existing.updatedAt || existing.last_active, now);
  for (const res of Object.keys(MATERIAL_BASE_PER_SEC)) {
    if (incoming[res] === undefined) continue;
    touched = true;
    const oldVal = Number(existing[res]) || 0;
    const gain = Number(incoming[res]) - oldVal;
    if (gain <= 0) continue;
    const per = MATERIAL_BASE_PER_SEC[res] * materialScale(existing.level);
    const maxGain = per * sec * 1.5 + per * INCOME_BURST_SEC;
    if (gain > maxGain) {
      incoming[res] = Math.floor(oldVal + maxGain);
      clamped[res] = Math.floor(gain - maxGain);
    }
  }
  return { clamped, touched };
}

// 💪 القوة: سقف حسب المستوى + رصيد زمني (لا نسبة لكل حفظة).
// كان مسموحًا بـ+50% في كل حفظة بلا حد لعددها، فتتضاعف القوة آلاف المرات في دقيقة.
// النقاط = محاكاة اللاعب الجشع (scripts/balance-sim.mjs) × 3 تقريبًا، فاللاعب الحقيقي
// مع الواحات والأحداث والبحوث يبقى تحتها بكثير.
const POWER_CEILING_POINTS = [
  [1, 30000],
  [10, 80000],
  [25, 300000],
  [35, 700000],
  [52, 1300000],
  [80, 1900000],
  [110, 2600000],
];

function powerCeiling(level, prestigeLevel = 0) {
  const lv = Math.max(1, Math.min(110, Number(level) || 1));
  const pts = POWER_CEILING_POINTS;
  let base = pts[pts.length - 1][1];
  for (let i = 1; i < pts.length; i++) {
    const [l1, c1] = pts[i - 1];
    const [l2, c2] = pts[i];
    if (lv <= l2) { base = c1 + ((lv - l1) / (l2 - l1)) * (c2 - c1); break; }
  }
  const p = Math.max(0, Number(prestigeLevel) || 0);
  // بعد إعادة الميلاد يعود المستوى إلى 1 لكن يبقى جزء من القوة
  if (p > 0) base = Math.max(base, pts[pts.length - 1][1] * (1 + 0.5 * p));
  return Math.floor(base);
}

const POWER_REFILL_BASE = 500;      // نقطة/ث
const POWER_REFILL_RATIO = 0.002;   // من القوة الحالية في الثانية
const POWER_BURST_MIN = 60000;
const POWER_BURST_RATIO = 0.5;

/** يقص incoming.army_power في مكانه. يرجع {clamped, allow} — allow يُخزَّن (ملك الخادم) */
function clampArmyPower(existing, incoming, now = Date.now()) {
  const prev = Math.max(0, Number(existing.army_power) || 0);
  const cap = Math.max(POWER_BURST_MIN, prev * POWER_BURST_RATIO);
  const st = existing.powerAllow && typeof existing.powerAllow === "object" ? existing.powerAllow : null;
  const lastAt = Number(st?.at) || Number(existing.updatedAt) || 0;
  const dt = lastAt ? Math.max(0, Math.min(3600, (now - lastAt) / 1000)) : 3600;
  const tokens = Math.min(cap, (st ? Number(st.tokens) || 0 : cap) + (POWER_REFILL_BASE + prev * POWER_REFILL_RATIO) * dt);
  if (incoming.army_power === undefined) return { clamped: 0, allow: { tokens, at: now } };
  const next = Number(incoming.army_power);
  if (!Number.isFinite(next) || next < 0) {
    incoming.army_power = prev;
    return { clamped: 0, allow: { tokens, at: now } };
  }
  if (next <= prev) return { clamped: 0, allow: { tokens, at: now } }; // الانخفاض شرعي (عقوبة PvP)
  const ceiling = Math.max(prev, powerCeiling(existing.level, existing.prestigeLevel));
  const allowed = Math.min(next, prev + tokens, ceiling);
  incoming.army_power = Math.floor(allowed);
  return { clamped: Math.floor(next - allowed), allow: { tokens: Math.max(0, tokens - (allowed - prev)), at: now } };
}

module.exports = {
  clampIncome, clampLevelXp, clampMaterials, clampArmyPower, powerCeiling,
  incomePerSec, INCOME_BASE_PER_SEC, MATERIAL_BASE_PER_SEC, XP_SEC_PER_LEVEL,
};

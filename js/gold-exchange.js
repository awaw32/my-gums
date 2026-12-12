/**
 * 🪙 مقايضة الذهب — مصرف لفائض الذهب (من الواحات خصوصًا) يحوّله إلى موارد نادرة.
 * حزمة واحدة في كل صفقة، والسعر يرتفع ×1.15 مع كل حزمة في اليوم نفسه ويعود صباحًا،
 * ويكبر مع مستوى اللاعب حتى يبقى الذهب ذا قيمة في كل مرحلة.
 * 🛡️ نسخة حرفية من GOLD_PACKS وgoldPackPrice في server/logic/market-manager.js
 * (الخادم هو من يخصم ويضيف؛ هذا للعرض فقط). اختبار التطابق: tests/gold-exchange.test.js
 */
export const GOLD_PACKS = {
  scrolls: { amount: 10, baseGold: 500, icon: "📜", name: "مخطوطات" },
  hammers: { amount: 10, baseGold: 400, icon: "🔨", name: "مطارق" },
};
export const GOLD_PACK_GROWTH = 1.15;
export const GOLD_PACK_DAILY_MAX = 30;

/** سعر الحزمة التالية بالذهب */
export function goldPackPrice(item, level = 1, boughtToday = 0) {
  const p = GOLD_PACKS[item];
  if (!p) return null;
  const lvl = Math.max(1, Math.min(110, Math.floor(Number(level) || 1)));
  return Math.ceil(p.baseGold * (1 + lvl / 20) * Math.pow(GOLD_PACK_GROWTH, Math.max(0, boughtToday)));
}

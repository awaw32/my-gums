/**
 * 🎁 loot.js — غنائم القتل على العميل (وحوش + زعماء الحملة) في مكان واحد.
 *
 * قبل هذا الملف كانت:
 *  - جداول lootTable للزعماء الملحميين في combat/epic-bosses.js معلنة ولا يقرأها
 *    أي مسار لعب (world.js يمنح كاش/ذهب ثابت فقط).
 *  - الجلود/النحاس/الأعشاب مواد تصنيع بلا أي مصدر لعب (لا وحش يُسقطها ولا مبنى ينتجها).
 */
import { rollEpicBossLoot, getEpicBossLootTable } from "./combat/epic-bosses.js";

/** غنائم الصيد حسب معرّف الوحش — كمية ثابتة لكل قتل */
const HUNT_LOOT = {
  // ⚠️ المفاتيح يجب أن تطابق معرّفات الوحوش في js/enemies.js حرفيًا
  // (حراسة: tests/loot-ids-parity.test.js تفشل عند أي معرّف غير موجود)
  desert_wolf: { leather: 1 },
  desert_scorpion: { leather: 1 },
  desert_thief: { leather: 1 },
  bandit: { leather: 1 },
  thief_assassin: { leather: 1 },
  royal_rebel: { leather: 1 },
  mountain_eagle: { leather: 1 },
  scorpion_elite: { leather: 2 },
  sand_dragon: { leather: 3 },
  mountain_warrior: { copper: 1 },
  iron_knight: { copper: 2 },
  armored_knight: { copper: 2 },
  shadow_knight: { copper: 1 },
  fleet_knight: { copper: 1 },
  giant_sand: { copper: 3 },
  palace_ghost: { herbs: 1 },
  sand_sorcerer: { herbs: 1 },
  war_sorcerer: { herbs: 2 },
  mystic_mage: { herbs: 2 },
  dark_sorcerer: { herbs: 2 },
  wadi_boss: { leather: 3 },
  palace_boss: { herbs: 3 },
  mountain_boss: { copper: 3 },
  plains_boss: { leather: 3 },
  final_boss: { copper: 5, leather: 3 },
};

/** فرصة إسقاط المخطوطات الأساسية (0-1) */
const SCROLL_DROP_CHANCE = 0.03;

/** غنائم الصيد للوحش — يُرجع {leather, copper, herbs} (قد تكون كلها 0) */
export function rollHuntLoot(enemyId) {
  const loot = { leather: 0, copper: 0, herbs: 0 };
  const base = HUNT_LOOT[enemyId] || {};
  for (const [k, v] of Object.entries(base)) loot[k] = Math.max(0, Math.round(v));
  return loot;
}

/** فرصة الجواهر (0-1) — الأساس 2% + بحوث «إنتاج الجواهر» (gemProduction %) */
export function getGemDropChance(researchEffects) {
  return 0.02 + (researchEffects?.gemProduction || 0) / 100;
}

/** فرصة المخطوطات (0-1) — الأساس 3% + عُشر بحوث «خبرة إضافية» */
export function getScrollDropChance(researchEffects) {
  return SCROLL_DROP_CHANCE + (researchEffects?.xpBonusPercent || 0) / 1000;
}

/** جواهر + مخطوطات من وحش (عدد صحيح ≥ 0) */
export function rollGemScrollDrops(enemyId, researchEffects) {
  return {
    gems: Math.random() < getGemDropChance(researchEffects) ? 1 : 0,
    scrolls: Math.random() < getScrollDropChance(researchEffects) ? 1 : 0,
  };
}

/** يوزّع الغنائم على الاقتصاد — يتخطى القيم غير الصحيحة/السالبة */
export function applyLootToEconomy(e, loot) {
  if (!e || !loot) return;
  for (const [k, v] of Object.entries(loot)) {
    if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) continue;
    if (k === "cashBonus") continue;
    e.addRaw(k, Math.floor(v));
  }
}

/** نص عربي موجز للغنائم (للإشعار) */
export function formatLootText(loot) {
  const icons = { cash: "💵", gold: "🪙", gems: "💎", scrolls: "📜", artifacts: "🏺", desertGem: "💠", leather: "🐺", copper: "⛏️", herbs: "🌿" };
  const parts = [];
  for (const [k, v] of Object.entries(loot || {})) {
    if (k === "cashBonus" || !v) continue;
    parts.push(`+${Math.floor(v)} ${icons[k] || ""}`);
  }
  return parts.join(" ");
}

/** غنائم زعيم الحملة (تُطابق جدول الخادم) */
export function rollBossLoot(bossId) {
  return rollEpicBossLoot(bossId);
}

export { getEpicBossLootTable };

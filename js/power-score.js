"use strict";

/**
 * 💪 القوة الموحّدة — Unified Power Score (UPS)
 * =============================================================================
 * رقم واحد لقوة اللاعب، تصبّ فيه كل الترقيات، ويتحدث فورًا:
 *
 *     UPS = ⌊ 36 × (Σ المكوّنات) × M ⌋
 *
 *   - 36 = معامل المقياس (POWER_SCALE_K): يضع اللاعب الجديد عند ≈ 5,700 ليطابق
 *     أرضية INITIAL_ARMY_POWER (5000) التي يتعامل بها الخادم في PvP والغنائم
 *     ولوحة الترتيب — قبل هذا الملف كان العميل يعرض ≈ 23 والخادم 5000.
 *   - Σ المكوّنات: القائد + المباني + الجيش + الأسلحة + المعرفة والابتكار +
 *     البرستيج + البطل والتحالف (انظر POWER_WEIGHTS).
 *   - M = min(1, عقوبة PvP) × مضاعف حدث القوة — يُطبَّق في economy.power، وليس
 *     مضاعف دخل العناصر (جوهرة القوة) حتى لا تضخّم رقم القوة.
 *
 * المصدر الوحيد للقوة: يسجّله main.js في economy.powerSources، فيرثه تلقائيًا:
 * الشريط العلوي، حفظ army_power (الخادم/الترتيب/PvP)، احتلال الواحات، غارات
 * التحالف، قتال وحوش المباني، وإنجازات القوة.
 */

export const POWER_SCALE_K = 36;

/** وزن كل وحدة من كل مكوّن (قبل معامل المقياس) */
export const POWER_WEIGHTS = Object.freeze({
  playerLevel: 25,        // لكل مستوى قائد
  trainingLevel: 20,      // لكل مستوى تدريب
  kingdomBuildingLevel: 15, // لكل مستوى من مباني المملكة (الخادمية)
  weaponStar: 30,         // لكل نجمة من كل سلاح مملوك
  weaponOwned: 40,        // لكل سلاح مملوك
  knowledge: 60,          // لكل مستوى معرفة
  upgradeTreeLevel: 120,  // لكل مستوى في شجرة الترقيات (الجيش/الدفاع/التجارة/المعرفة)
  researchLevel: 100,     // لكل مستوى بحث
  prestige: 1500,         // لكل مستوى برستيج
  hero: 5,                // لكل نقطة من مساهمة البطل
  alliance: 40,           // لكل مستوى تحالف
});

/** قوة مضروبة كما هي (وزن 1): مباني القرى (village.getPower)، قوة الوحدات، قوة السلاح المجهز */

const COMPONENTS = Object.freeze([
  { id: "commander", label: "القائد", icon: "⭐" },
  { id: "villageBuildings", label: "مباني القرى", icon: "🏗️" },
  { id: "kingdomBuildings", label: "مباني المملكة", icon: "🏛️" },
  { id: "armyUnits", label: "الجيش والتدريب", icon: "⚔️" },
  { id: "weapons", label: "الأسلحة", icon: "🗡️" },
  { id: "knowledge", label: "المعرفة والابتكار", icon: "📚" },
  { id: "prestige", label: "إعادة الميلاد", icon: "👑" },
  { id: "heroAlliance", label: "البطل والتحالف", icon: "🦸" },
]);

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function sumLevels(obj) {
  if (!obj || typeof obj !== "object") return 0;
  let total = 0;
  for (const v of Object.values(obj)) total += num(v);
  return total;
}

/**
 * تفصيل المكوّنات — يُستخدم للعرض («من أين قوتك») وللاختبار.
 * @param {object} ctx { economy, village, army, hero, allianceManager, upgradeTree, researchTree, prestige, equippedWeapon }
 */
export function computePowerBreakdown(ctx = {}) {
  const W = POWER_WEIGHTS;
  const economy = ctx.economy;
  const village = ctx.village;
  const army = ctx.army;
  const hero = ctx.hero;
  const prestige = ctx.prestige;

  const playerLevel = num(economy?.level) || 1;
  const trainingLevel = num(army?.trainingLevel) || 1;
  const knowledgeLevel = num(economy?.knowledgeLevel) || 1;

  const kingdomLevels = sumLevels(economy?.buildings);

  let weaponPower = 0;
  let weaponStars = 0;
  let ownedWeapons = 0;
  if (army?.weapons) {
    for (const w of army.weapons) {
      if (!w || !w.owned) continue;
      ownedWeapons += 1;
      weaponStars += num(w.level);
    }
    if (ctx.equippedWeapon) weaponPower = num(army.getEquippedWeaponPower?.(ctx.equippedWeapon));
  }

  const heroPower = num(hero?.powerContribution);
  const allianceLevel = num(ctx.allianceManager?.level);

  const values = {
    commander: playerLevel * W.playerLevel,
    villageBuildings: num(village?.getPower?.()),
    kingdomBuildings: kingdomLevels * W.kingdomBuildingLevel,
    armyUnits: num(army?.unitPower) + trainingLevel * W.trainingLevel,
    weapons: weaponPower + weaponStars * W.weaponStar + ownedWeapons * W.weaponOwned,
    knowledge:
      knowledgeLevel * W.knowledge +
      sumLevels(upgradeTreeLevels(ctx.upgradeTree)) * W.upgradeTreeLevel +
      sumLevels(researchLevels(ctx.researchTree)) * W.researchLevel,
    prestige: num(prestige?.level) * W.prestige,
    heroAlliance: heroPower * W.hero + allianceLevel * W.alliance,
  };

  const components = COMPONENTS.map((c) => ({ ...c, value: values[c.id] }));
  const raw = components.reduce((s, c) => s + c.value, 0);
  return { components, raw };
}

function upgradeTreeLevels(upgradeTree) {
  // UpgradeTree.levels = { army: n, defense: n, trade: n, knowledge: n }
  return upgradeTree?.levels || null;
}

function researchLevels(researchTree) {
  // ResearchTree.research = { "military.desertShield": n, ... }
  return researchTree?.research || null;
}

/** Σ المكوّنات قبل معامل المقياس */
export function computePowerRaw(ctx) {
  return computePowerBreakdown(ctx).raw;
}

/**
 * الرقم النهائي. economy.power يبقى المدخل الرسمي (يجمع powerSources ويطبّق
 * المضاعفات) — هذه الدالة للعرض والاختبار والاستخدام المستقل.
 * @param {object} ctx نفس سياق computePowerBreakdown
 * @param {number} [penaltyMult=1] عقوبة PvP (0.1–1)
 * @param {number} [eventMult=1] مضاعف حدث القوة
 */
export function computePowerScore(ctx, penaltyMult = 1, eventMult = 1) {
  const p = Number(penaltyMult) > 0 ? Math.min(1, Number(penaltyMult)) : 1;
  const e = Number(eventMult) > 1 ? Number(eventMult) : 1;
  return Math.floor(computePowerRaw(ctx) * POWER_SCALE_K * p * e);
}

/** القوة المتوقعة عند دخول كل فصل — مرجع ضبط كل عتبات القوة في اللعبة */
export const CHAPTER_POWER_TARGETS = Object.freeze({
  1: 5700,
  2: 20000,
  3: 90000,
  4: 300000,
  5: 750000,
});

export default {
  POWER_SCALE_K,
  POWER_WEIGHTS,
  computePowerBreakdown,
  computePowerRaw,
  computePowerScore,
  CHAPTER_POWER_TARGETS,
};

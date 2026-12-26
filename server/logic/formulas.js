"use strict";

const { WEAPON_DEFS } = require("../db/databaseHelper");
const { getAllBuildingEffects } = require("../db/buildings");
const { getResearchEffects } = require("../db/research");
const { computeWeaponDamageWithUpgrades } = require("./weaponUpgrade");
const { getAllianceBonuses } = require("./allianceManager");
const { getAlliance } = require("../db/allianceHelper");
const { computeUpgradeTreeEffects } = require("../db/upgradeTree");

// 🛡️ مكرَّرة عمداً في js/economy.js (KNOWLEDGE_BUFFS) — server/ من نوع CommonJS،
// js/ من نوع ESM؛ لا يمكن استيراد وحدة واحدة مشتركة بينهما دون خطوة بناء.
// التطابق محمي فعلياً باختبار حقيقي في tests/knowledge-buffs-parity.test.js.
const KNOWLEDGE_ECONOMIC_BUFFS = {
  resourceSpeed: [1.0, 1.08, 1.16, 1.25, 1.35, 1.50],
};
const KNOWLEDGE_MILITARY_BUFFS = {
  moveSpeedPercent:   [0, 3, 5, 8, 10, 12],
  defensePercent:     [0, 4, 7, 10, 14, 18],
};

function getWeaponDef(weaponId) {
  return WEAPON_DEFS.find(w => w.id === weaponId) || null;
}

function computeWeaponDamage(data) {
  return computeWeaponDamageWithUpgrades(data);
}

// ❤️ مطابق لـ HERO_HP_PER_LEVEL في js/combat-engine.js (tests/vitals.test.js يحمي التطابق)
const HERO_HP_PER_LEVEL = 3;

// ⚔️ قواعد الضرر مطابقة لـ js/combat-engine.js، وشرحها هناك (tests/damage.test.js يحمي التطابق)
const BONUS_REF = 600;
const PRESTIGE_PVE_MULT = [1, 1.5, 2, 2.8, 3.5, 5];

function prestigePveMult(level) {
  return PRESTIGE_PVE_MULT[Math.max(0, Math.min(PRESTIGE_PVE_MULT.length - 1, Math.floor(Number(level) || 0)))];
}

function monsterHitBasis({ coreDamage, bonusMult = 1, prestigeLevel = 0, level = 1 }) {
  const l = Math.max(1, Number(level) || 1);
  const ref = 12 + (5000 + 700 * l + 30 * l * l) / 10 + l;
  const core = coreDamage > ref ? Math.sqrt(coreDamage * ref) : coreDamage;
  return Math.max(1, core * Math.sqrt(bonusMult * prestigePveMult(prestigeLevel)));
}

function openMonsterHits(level, boss = false) {
  return boss ? 8 : 2 + Math.min(2, Math.floor((level || 1) / 15));
}

function computePlayerStats(data) {
  const baseHP = 120;
  const baseDMG = 12;
  const playerLevel = data.level || 1;
  const unitLevel = data.unitLevel || 1;
  const trainingLevel = data.trainingLevel || 1;
  const prestigeLevel = data.prestigeLevel || 0;
  const armyPower = data.army_power || 0;
  const armyYardLevel = data.armyYardLevel || 1;
  const knowledgeLevel = data.knowledgeLevel || 1;
  const knowledgeType = data.knowledgeType || "economic";

  const armyYardHpBonus = armyYardLevel * 6;
  const buildingEffects = getAllBuildingEffects(data.buildings);
  const barracksHp = buildingEffects.hpBonus || 0;
  const researchEff = getResearchEffects(data);

  // صحة البطل نفسه كما يحملها على الخريطة، وفوقها صحة جيش الثكنات (قتال اللاعبين فقط)
  const heroLevel = Math.max(1, Math.floor(Number(data.hero?.level) || 1));
  const heroMaxHp = baseHP
    + playerLevel * 2
    + unitLevel * 3
    + trainingLevel * 2
    + prestigeLevel * 5
    + armyYardHpBonus
    + (heroLevel - 1) * HERO_HP_PER_LEVEL;
  const maxHp = heroMaxHp + barracksHp;

  const weaponStats = computeWeaponDamageWithUpgrades(data);
  // 🛡️ مكافأة ضرر مستوى التحالف — كانت تُطبَّق على العميل فقط (js/combat-engine.js
  // computePlayerDamage: totalDamage += allianceManager.damageBonus) بلا أي
  // تطبيق سيرفري، فلا تؤثر إطلاقاً على PvP/قتل الوحوش التي يحسمها الخادم.
  // نفس الصيغة بالضبط: إضافة مباشرة (flat) على totalDamage.
  const allianceBonuses = getAllianceBonuses(data.allianceId, getAlliance);
  // 🛡️ تأثير مسار "الجيش" من شجرة الترقيات — نفس المشكلة تماماً بالضبط
  // (js/combat-engine.js: totalDamage += upgradeTree.getEffect("army"))، والمستوى
  // مُحصَر هنا ضمن الحد الحقيقي الأقصى (5 مستويات) بغض النظر عمّا يرسله الحفظ.
  const upgradeTreeEffects = computeUpgradeTreeEffects(data);
  const coreDamage = baseDMG
    + Math.floor(armyPower / 10)
    + playerLevel
    + unitLevel * 2
    + prestigeLevel * 3;
  const bonusMult = 1 + Math.max(0, weaponStats.weaponDamage
    + allianceBonuses.damageBonus
    + upgradeTreeEffects.armyDamageBonus) / BONUS_REF;
  const totalDamage = Math.floor(coreDamage * bonusMult);

  let critChance = weaponStats.critChance;
  let critMultiplier = weaponStats.critMultiplier;

  const researchDefense = (researchEff.defensePercent || 0);
  const researchMoveSpeed = (researchEff.moveSpeedPercent || 0);
  const researchEndurance = (researchEff.endurancePercent || 0);

  const moveSpeedBuff = (knowledgeType === "military"
    ? (KNOWLEDGE_MILITARY_BUFFS.moveSpeedPercent[Math.min(knowledgeLevel, KNOWLEDGE_MILITARY_BUFFS.moveSpeedPercent.length - 1)] || 0)
    : 0) + researchMoveSpeed;

  // 🛡️ دفاع مستوى التحالف (allianceBonuses.defenseBonus) ودفاع مسار "الدفاع"
  // من شجرة الترقيات (upgradeTreeEffects.defensePercent) يُضافان هنا فعلياً —
  // كانا محسوبين على العميل فقط بلا أي استهلاك سيرفري، فبقيا وعداً بصرياً بحتاً
  // رغم أن اللاعب يدفع ذهباً حقيقياً لترقيتهما. النسبة النهائية تبقى محصورة
  // بسقف MAX_DEFENSE_REDUCTION_PERCENT في combatResolver.js عند الاستهلاك.
  const defenseBuff = (knowledgeType === "military"
    ? (KNOWLEDGE_MILITARY_BUFFS.defensePercent[Math.min(knowledgeLevel, KNOWLEDGE_MILITARY_BUFFS.defensePercent.length - 1)] || 0)
    : 0) + researchDefense + allianceBonuses.defenseBonus + upgradeTreeEffects.defensePercent;

  const resourceSpeed = (knowledgeType === "economic"
    ? (KNOWLEDGE_ECONOMIC_BUFFS.resourceSpeed[Math.min(knowledgeLevel, KNOWLEDGE_ECONOMIC_BUFFS.resourceSpeed.length - 1)] || 1)
    : 1) + (researchEff.goldProduction || 0) / 100;

  const depotProtectPercent = buildingEffects.protectPercent || 0;

  return {
    maxHp,
    heroMaxHp,
    totalDamage,
    // 👑 مضاعف الميلاد على الوحوش، والضربة التي تُقاس بها صحتها
    pveMult: prestigePveMult(prestigeLevel),
    monsterBasis: monsterHitBasis({ coreDamage, bonusMult, prestigeLevel, level: playerLevel }),
    critChance,
    critMultiplier,
    moveSpeedBuff,
    defenseBuff,
    resourceSpeed,
    researchEndurance,
    // 🏜️ بحوث «السرية» — كانت تُحسب في getResearchEffects ولا تظهر هنا
    dodgeBuff: researchEff.dodgePercent || 0,
    xpBonusPercent: researchEff.xpBonusPercent || 0,
    gemProductionPercent: researchEff.gemProduction || 0,
    depotProtectPercent,
    allianceIncomeMult: allianceBonuses.incomeMult,
    weaponDamage: weaponStats.weaponDamage || 0,
    weaponStarLevel: weaponStats.starLevel || 1,
    weaponGemLevel: weaponStats.gemLevel || 1,
    weaponCombinedLevel: weaponStats.combinedLevel || 1,
    weaponDamageMult: weaponStats.damageMult || 1,
  };
}

function computeArmyYardUpgradeCost(currentLevel) {
  const next = currentLevel + 1;
  return {
    cash: 200 + next * 50,
    gold: 5 + next * 3,
    hammers: 1 + Math.floor(next / 5),
  };
}

function computeArmyYardStats(armyYardLevel) {
  const level = armyYardLevel || 1;
  const maxTroops = Math.min(8 + level, 20);
  const hpBonus = level * 6;
  return { maxTroops, hpBonus };
}

function computeKnowledgeUpgradeCost(currentLevel) {
  const next = currentLevel + 1;
  return {
    cash: 300 + next * 60,
    gold: 10 + next * 5,
    scrolls: 1 + Math.floor(next / 3),
  };
}

function computeKnowledgeBonuses(data) {
  const knowledgeLevel = data.knowledgeLevel || 1;
  const knowledgeType = data.knowledgeType || "economic";
  const idx = Math.min(knowledgeLevel, KNOWLEDGE_ECONOMIC_BUFFS.resourceSpeed.length - 1);
  if (knowledgeType === "economic") {
    return {
      resourceSpeed: KNOWLEDGE_ECONOMIC_BUFFS.resourceSpeed[idx],
      moveSpeedPercent: 0,
      defensePercent: 0,
    };
  }
  return {
    resourceSpeed: 1,
    moveSpeedPercent: KNOWLEDGE_MILITARY_BUFFS.moveSpeedPercent[idx],
    defensePercent: KNOWLEDGE_MILITARY_BUFFS.defensePercent[idx],
  };
}

const INITIAL_ARMY_POWER = 5000;
// 🛡️ حد أدنى مطلق للقوة القتالية الفعلية — 10% من INITIAL_ARMY_POWER (وليس
// رقماً سحرياً 500 منفصلاً). كان هذا الرقم ثابتاً بمعزل عن INITIAL_ARMY_POWER،
// فلو غُيِّر الأخير مستقبلاً (تعديل توازن) لن يتحرك هذا الحد الأدنى تلقائياً معه.
const MIN_EFFECTIVE_POWER = Math.floor(INITIAL_ARMY_POWER * 0.1);

function computeEffectivePower(totalPower, currentHp, maxHp) {
  if (!maxHp || maxHp <= 0) return totalPower;
  const ratio = Math.max(0, Math.min(1, (currentHp || 0) / maxHp));
  return Math.max(MIN_EFFECTIVE_POWER, Math.floor(totalPower * ratio));
}

function applyDefeatPenalty(armyPower) {
  return Math.max(MIN_EFFECTIVE_POWER, Math.floor(armyPower * 0.9));
}

module.exports = {
  computePlayerStats,
  computeWeaponDamage,
  monsterHitBasis,
  openMonsterHits,
  PRESTIGE_PVE_MULT,
  computeArmyYardUpgradeCost,
  computeArmyYardStats,
  computeKnowledgeUpgradeCost,
  computeKnowledgeBonuses,
  getWeaponDef,
  computeEffectivePower,
  applyDefeatPenalty,
  INITIAL_ARMY_POWER,
  MIN_EFFECTIVE_POWER,
  WEAPON_DEFS,
  KNOWLEDGE_ECONOMIC_BUFFS,
  KNOWLEDGE_MILITARY_BUFFS,
  getAllBuildingEffects,
  getResearchEffects,
};

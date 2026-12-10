"use strict";

const RESEARCH_DEFS = {
  military: {
    id: "military",
    name: "البحوث العسكرية",
    skills: {
      desertShield: {
        id: "desertShield",
        name: "درع الصحراء",
        maxLevel: 20,
        baseCost: { cash: 200, gold: 5 },
        costScale: 1.22,
        effectDesc: "دفاع +3% لكل مستوى",
        effectPerLevel: { defensePercent: 3 },
      },
      pursuitTactic: {
        id: "pursuitTactic",
        requires: "desertShield",
        name: "تكتيك الملاحقة",
        maxLevel: 15,
        baseCost: { cash: 150, gold: 3 },
        costScale: 1.25,
        effectDesc: "سرعة حركة +2% + قوة تحمل +1% لكل مستوى",
        effectPerLevel: { moveSpeedPercent: 2, endurancePercent: 1 },
      },
    },
  },
  economic: {
    id: "economic",
    name: "البحوث الاقتصادية",
    skills: {
      insight: {
        id: "insight",
        name: "الفراسة",
        maxLevel: 25,
        baseCost: { cash: 100, gold: 2, gems: 1 },
        costScale: 1.18,
        effectDesc: "إنتاج الذهب +4% لكل مستوى",
        effectPerLevel: { goldProduction: 4 },
      },
      trade: {
        id: "trade",
        requires: "insight",
        name: "التجارة",
        maxLevel: 20,
        baseCost: { cash: 150, gold: 4 },
        costScale: 1.20,
        effectDesc: "فرصة جوهرة الصحراء من الصناديق +2% وسرعة البناء +2% لكل مستوى",
        effectPerLevel: { crystalProduction: 2, buildSpeed: 2 },
      },
    },
  },
  // 🏜️ بحوث سرية — تُقفل حتى يصل اللاعب برستيج "شيخ حكيم" (المستوى 3). كانت
  // معرَّفة على العميل (js/research-tree.js) فقط دون أي مقابل هنا، فيرفضها
  // canUpgradeResearch دائماً بـ"مهارة بحث غير معروفة" حتى لو دفع اللاعب
  // الموارد المطلوبة — ميزة برستيج كاملة كانت معطوبة تماماً على أرض الواقع.
  secret: {
    id: "secret",
    name: "البحوث السرية",
    prestigeRequired: 3,
    skills: {
      mirage: {
        id: "mirage",
        name: "سراب الصحراء",
        maxLevel: 10,
        baseCost: { cash: 500, gold: 20, desertGem: 1 },
        costScale: 1.3,
        effectDesc: "فرصة تفادي +2% لكل مستوى",
        effectPerLevel: { dodgePercent: 2 },
      },
      ancientWisdom: {
        id: "ancientWisdom",
        requires: "mirage",
        name: "حكمة القدماء",
        maxLevel: 10,
        baseCost: { cash: 500, gold: 20, desertGem: 1 },
        costScale: 1.3,
        effectDesc: "خبرة +5% لكل مستوى",
        effectPerLevel: { xpBonusPercent: 5 },
      },
      forbiddenAlchemy: {
        id: "forbiddenAlchemy",
        requires: "ancientWisdom",
        name: "الخيمياء المحرَّمة",
        maxLevel: 10,
        baseCost: { cash: 500, gold: 20, desertGem: 1 },
        costScale: 1.3,
        effectDesc: "إنتاج الجواهر +3% لكل مستوى",
        effectPerLevel: { gemProduction: 3 },
      },
    },
  },
};

function getResearchCategory(categoryId) {
  return RESEARCH_DEFS[categoryId] || null;
}

function getResearchSkill(categoryId, skillId) {
  const cat = RESEARCH_DEFS[categoryId];
  if (!cat) return null;
  return cat.skills[skillId] || null;
}

function computeResearchCost(categoryId, skillId, currentLevel) {
  const def = getResearchSkill(categoryId, skillId);
  if (!def) return null;
  const level = currentLevel || 0;
  const scale = Math.pow(def.costScale, level);
  const cost = {};
  for (const [res, val] of Object.entries(def.baseCost)) {
    cost[res] = Math.floor(val * scale);
  }
  return cost;
}

/**
 * 🏛️ بوابات البحث: أعلى مستوى من نظامَي المباني (أراضي القرية b1/b4 ومباني
 * المملكة chiefPalace/researchAcademy) — نفس ما يحسبه العميل في main.js.
 */
function researchGates(playerData) {
  const lands = playerData.landsState || {};
  const kb = playerData.buildings || {};
  const b4 = lands.b4 && lands.b4.state === "built" ? Number(lands.b4.level) || 0 : 0;
  const b1 = Number(lands.b1?.level) || 1;
  return {
    academyLevel: Math.max(b4, Number(kb.researchAcademy) || 0),
    palaceLevel: Math.max(b1, Number(kb.chiefPalace) || 0),
  };
}

function canUpgradeResearch(playerData, categoryId, skillId) {
  const def = getResearchSkill(categoryId, skillId);
  if (!def) return { allowed: false, reason: "مهارة بحث غير معروفة" };
  // 🛡️ فئات مقفلة ببرستيج (مثل secret) — نفس شرط isCategoryUnlocked على العميل
  const cat = getResearchCategory(categoryId);
  const prestigeRequired = cat?.prestigeRequired || 0;
  if (prestigeRequired > 0 && (playerData.prestigeLevel || 0) < prestigeRequired) {
    return { allowed: false, reason: `يتطلب برستيج مستوى ${prestigeRequired}` };
  }
  const research = playerData.research || {};
  const skillKey = `${categoryId}.${skillId}`;
  const currentLevel = research[skillKey] || 0;
  if (currentLevel >= def.maxLevel) {
    return { allowed: false, reason: "هذا البحث في أقصى مستواه" };
  }
  if (def.requires && (research[`${categoryId}.${def.requires}`] || 0) < 1) {
    return { allowed: false, reason: "ابحث المتطلب السابق أولًا" };
  }
  const { academyLevel, palaceLevel } = researchGates(playerData);
  const maxFromAcademy = academyLevel * 2;
  if (currentLevel >= maxFromAcademy) {
    return { allowed: false, reason: `مستوى خيمة الحكيم (${academyLevel}) يحدد أقصى مستوى بحث بـ ${maxFromAcademy}` };
  }
  // 🛡️ buildings.chiefPalace لا يملؤه أي كود عميل إطلاقاً (نظام buildings.js
  // منفصل تماماً عن landsState الذي يستخدمه العميل فعلياً) — كان يبقى 0 دائماً،
  // فيمنع currentLevel >= 0 كل ترقية بحث من أول مستوى للأبد لكل لاعب. المصدر
  // الصحيح landsState.b1.level (خيمة القائد)، نفس ما تتحقق منه شاشات الترقية.
  if (currentLevel >= palaceLevel) {
    return { allowed: false, reason: `مستوى بيت الزعيم (${palaceLevel}) يمنع ترقية البحث أكثر` };
  }
  const cost = computeResearchCost(categoryId, skillId, currentLevel);
  for (const [res, val] of Object.entries(cost)) {
    const have = playerData[res] || 0;
    if (have < val) {
      return { allowed: false, reason: `غير كافٍ ${res}: تحتاج ${val}، لديك ${have}` };
    }
  }
  return { allowed: true, cost };
}

/** ⏳ مدة بحث المستوى التالي (ثوانٍ) — مطابقة لـ js/research-tree.js */
function researchDuration(level) {
  return Math.min(6 * 3600, Math.max(10, Math.round(30 * Math.pow(1.35, level || 0))));
}

/** 💎 كلفة الإنهاء الفوري: جوهرة لكل دقيقة متبقية */
function finishNowGems(remainingMs) {
  return Math.max(1, Math.ceil((remainingMs || 0) / 60000));
}

/**
 * 🔁 ترحيل لمرة واحدة: كانت مستويات البحث تُحفظ من العميل في researchTree.research
 * فقط. نأخذ الأعلى من الحقلين ثم يصبح playerData.research هو المرجع الوحيد.
 */
function migrateResearch(playerData) {
  if (playerData.researchServer) return;
  const research = { ...(playerData.research || {}) };
  const legacy = playerData.researchTree?.research || {};
  for (const [k, v] of Object.entries(legacy)) {
    const [cat, skill] = k.split(".");
    const def = getResearchSkill(cat, skill);
    if (!def || !Number.isInteger(v) || v < 0) continue;
    research[k] = Math.max(research[k] || 0, Math.min(def.maxLevel, v));
  }
  playerData.research = research;
  const a = playerData.researchTree?.active;
  playerData.researchActive = a && getResearchSkill(a.cat, a.skill) && Number.isFinite(a.endsAt)
    ? { cat: a.cat, skill: a.skill, endsAt: a.endsAt, total: Number(a.total) || 0 }
    : null;
  playerData.researchServer = true;
}

/** يُنهي البحث الجاري إن انقضى وقته. @returns {object|null} ما اكتمل */
function settleResearch(playerData, now = Date.now()) {
  migrateResearch(playerData);
  const a = playerData.researchActive;
  if (!a || now < a.endsAt) return null;
  const def = getResearchSkill(a.cat, a.skill);
  const key = `${a.cat}.${a.skill}`;
  playerData.researchActive = null;
  if (!def) return null;
  playerData.research[key] = Math.min(def.maxLevel, (playerData.research[key] || 0) + 1);
  return { categoryId: a.cat, skillId: a.skill, newLevel: playerData.research[key] };
}

/** حالة البحث كما يحتاجها العميل */
function researchState(playerData) {
  return { research: { ...(playerData.research || {}) }, active: playerData.researchActive || null };
}

/** ⏳ بدء بحث: الخادم يخصم الكلفة ويحدد وقت الانتهاء بساعته هو */
function startResearch(playerData, categoryId, skillId, now = Date.now()) {
  const completed = settleResearch(playerData, now);
  if (playerData.researchActive) {
    return { ok: false, reason: "يوجد بحث جارٍ بالفعل", completed, ...researchState(playerData) };
  }
  const check = canUpgradeResearch(playerData, categoryId, skillId);
  if (!check.allowed) return { ok: false, reason: check.reason, completed, ...researchState(playerData) };
  for (const [res, val] of Object.entries(check.cost)) {
    playerData[res] = (playerData[res] || 0) - val;
  }
  const level = playerData.research[`${categoryId}.${skillId}`] || 0;
  const total = researchDuration(level) * 1000;
  playerData.researchActive = { cat: categoryId, skill: skillId, endsAt: now + total, total };
  return { ok: true, categoryId, skillId, cost: check.cost, completed, ...researchState(playerData) };
}

/** 💎 إنهاء البحث الجاري فورًا بالجواهر */
function finishResearchNow(playerData, now = Date.now()) {
  const early = settleResearch(playerData, now);
  if (early) return { ok: true, gems: 0, completed: early, ...researchState(playerData) };
  const a = playerData.researchActive;
  if (!a) return { ok: false, reason: "لا يوجد بحث جارٍ", ...researchState(playerData) };
  const gems = finishNowGems(a.endsAt - now);
  if ((playerData.gems || 0) < gems) {
    return { ok: false, reason: "الجواهر غير كافية", gems, ...researchState(playerData) };
  }
  playerData.gems -= gems;
  a.endsAt = now;
  const completed = settleResearch(playerData, now);
  return { ok: true, gems, completed, ...researchState(playerData) };
}

function getResearchEffects(playerData) {
  const research = playerData.research || {};
  const effects = { defensePercent: 0, moveSpeedPercent: 0, endurancePercent: 0, goldProduction: 0, crystalProduction: 0, buildSpeed: 0, dodgePercent: 0, xpBonusPercent: 0, gemProduction: 0 };
  for (const [catId, cat] of Object.entries(RESEARCH_DEFS)) {
    for (const [skillId, skill] of Object.entries(cat.skills)) {
      const skillKey = `${catId}.${skillId}`;
      const level = research[skillKey] || 0;
      for (const [effect, perLevel] of Object.entries(skill.effectPerLevel)) {
        effects[effect] = (effects[effect] || 0) + level * perLevel;
      }
    }
  }
  return effects;
}

module.exports = {
  RESEARCH_DEFS,
  getResearchCategory,
  getResearchSkill,
  computeResearchCost,
  canUpgradeResearch,
  getResearchEffects,
  researchGates,
  researchDuration,
  finishNowGems,
  migrateResearch,
  settleResearch,
  researchState,
  startResearch,
  finishResearchNow,
};

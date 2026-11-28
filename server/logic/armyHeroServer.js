"use strict";

/**
 * 🛡️ server/logic/armyHeroServer.js
 * ============================================================================
 * معالجة ترقيات الجيش (الجنود والتدريب) وقدرات البطل على الخادم:
 *   - الأرقام مطابقة حرفياً لـ js/army.js و js/hero.js.
 * ============================================================================
 */

const { recordEconomyEvent } = require("./economyAudit");

const MAX_UNIT_LEVEL = 100;
const MAX_TRAINING_LEVEL = 20;

const HERO_ABILITY_DEFS = {
  heal: { levelReq: 5, maxCooldownMs: 30 * 1000 },
  powerStrike: { levelReq: 10, maxCooldownMs: 20 * 1000 },
  shield: { levelReq: 15, maxCooldownMs: 25 * 1000 },
  rally: { levelReq: 20, maxCooldownMs: 35 * 1000 },
};

function getUnitUpgradeCost(unitLevel) {
  return Math.floor(20 * Math.pow(1.08, Math.max(1, Number(unitLevel) || 1)));
}

function getTrainingUpgradeCost(trainingLevel) {
  return Math.floor(40 * Math.pow(1.1, Math.max(1, Number(trainingLevel) || 1)));
}

function upgradeArmyUnits(playerData, requestId = null) {
  const cur = Math.max(1, Math.floor(Number(playerData.unitLevel) || 1));
  if (cur >= MAX_UNIT_LEVEL) return { ok: false, reason: "وصل مستوى الجنود للحد الأقصى" };
  const cost = getUnitUpgradeCost(cur);
  const cash = Number(playerData.cash) || 0;
  if (cash < cost) return { ok: false, reason: `لا تملك ما يكفي من النقد (${cost})` };

  playerData.cash = cash - cost;
  playerData.unitLevel = cur + 1;
  recordEconomyEvent({
    username: playerData.username,
    action: "army_upgrade_units",
    deltas: { unitLevel: playerData.unitLevel, cash: -cost },
    requestId,
  });
  return { ok: true, action: "units", unitLevel: playerData.unitLevel, cost, cash: playerData.cash };
}

function upgradeArmyTraining(playerData, requestId = null) {
  const cur = Math.max(1, Math.floor(Number(playerData.trainingLevel) || 1));
  if (cur >= MAX_TRAINING_LEVEL) return { ok: false, reason: "وصل مستوى التدريب للحد الأقصى" };
  const cost = getTrainingUpgradeCost(cur);
  const gold = Number(playerData.gold) || 0;
  if (gold < cost) return { ok: false, reason: `لا تملك ما يكفي من الذهب (${cost})` };

  playerData.gold = gold - cost;
  playerData.trainingLevel = cur + 1;
  recordEconomyEvent({
    username: playerData.username,
    action: "army_upgrade_training",
    deltas: { trainingLevel: playerData.trainingLevel, gold: -cost },
    requestId,
  });
  return { ok: true, action: "training", trainingLevel: playerData.trainingLevel, cost, gold: playerData.gold };
}

function useHeroAbilityServer(playerData, abilityKey, now = Date.now()) {
  const def = HERO_ABILITY_DEFS[abilityKey];
  if (!def) return { ok: false, reason: "قدرة غير معروفة" };
  const heroLevel = Math.max(1, Math.floor(Number(playerData?.hero?.level) || 1));
  if (heroLevel < def.levelReq) {
    return { ok: false, reason: `تحتاج مستوى بطل ${def.levelReq}` };
  }
  if (!playerData._heroAbilityLastUsed || typeof playerData._heroAbilityLastUsed !== "object") {
    playerData._heroAbilityLastUsed = {};
  }
  const lastUsed = Number(playerData._heroAbilityLastUsed[abilityKey]) || 0;
  const remainingMs = def.maxCooldownMs - (now - lastUsed);
  if (remainingMs > 0) {
    return { ok: false, reason: "القدرة قيد التهدئة", remainingMs };
  }
  playerData._heroAbilityLastUsed[abilityKey] = now;
  return { ok: true, abilityKey, cooldownMs: def.maxCooldownMs, usedAt: now };
}

module.exports = {
  MAX_UNIT_LEVEL,
  MAX_TRAINING_LEVEL,
  HERO_ABILITY_DEFS,
  getUnitUpgradeCost,
  getTrainingUpgradeCost,
  upgradeArmyUnits,
  upgradeArmyTraining,
  useHeroAbilityServer,
};

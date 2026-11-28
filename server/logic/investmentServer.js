"use strict";

/**
 * 💰 server/logic/investmentServer.js
 * ============================================================================
 * معالجة أفعال الاستثمار وشجرة الترقيات على الخادم بشكل ذري وموثوق:
 *   - buyInvestment(playerData, investmentId)
 *   - collectInvestments(playerData, now)
 *   - upgradeTreeTrack(playerData, trackId)
 * الأرقام مطابقة حرفياً لـ js/investments.js و js/upgrade-tree.js.
 * ============================================================================
 */

const { recordEconomyEvent } = require("./economyAudit");

const CAP_HOURS = 8;

const INVESTMENT_DEFS = {
  caravan: {
    id: "caravan",
    maxLevel: 15,
    baseCost: { cash: 1200, gold: 60 },
    scale: 1.18,
    hourly: { cash: 200 },
    unlock: {},
  },
  well: {
    id: "well",
    maxLevel: 12,
    baseCost: { cash: 700, gold: 30 },
    scale: 1.16,
    hourly: { cash: 120, water: 6 },
    unlock: { palaceLevel: 1 },
  },
  palmGrove: {
    id: "palmGrove",
    maxLevel: 12,
    baseCost: { cash: 900, gold: 45 },
    scale: 1.17,
    hourly: { cash: 150, food: 10 },
    unlock: { palaceLevel: 1 },
  },
  saltMine: {
    id: "saltMine",
    maxLevel: 12,
    baseCost: { cash: 1600, gold: 90 },
    scale: 1.19,
    hourly: { cash: 250, salt: 4 },
    unlock: { palaceLevel: 2 },
  },
  brokerage: {
    id: "brokerage",
    maxLevel: 10,
    baseCost: { cash: 3000, gold: 150 },
    scale: 1.2,
    hourly: { cash: 400, gold: 25 },
    unlock: { palaceLevel: 3, playerLevel: 10 },
  },
};

const UPGRADE_TREE_COSTS = {
  army: [
    { cost: 50, requireUnitLevel: 1 },
    { cost: 120, requireUnitLevel: 5 },
    { cost: 250, requireUnitLevel: 10 },
    { cost: 500, requireUnitLevel: 20 },
    { cost: 1000, requireUnitLevel: 35 },
  ],
  knowledge: [
    { cost: 40, requireKnowledgeLevel: 1 },
    { cost: 100, requireKnowledgeLevel: 2 },
    { cost: 200, requireKnowledgeLevel: 3 },
    { cost: 400, requireKnowledgeLevel: 4 },
    { cost: 800, requireKnowledgeLevel: 5 },
  ],
  defense: [
    { cost: 35 },
    { cost: 90 },
    { cost: 180 },
    { cost: 350 },
    { cost: 700 },
  ],
  trade: [
    { cost: 45 },
    { cost: 110 },
    { cost: 220 },
    { cost: 450 },
    { cost: 900 },
  ],
};

function computeInvestmentCost(investmentId, currentLevel) {
  const def = INVESTMENT_DEFS[investmentId];
  if (!def) return null;
  const level = Math.max(0, Number(currentLevel) || 0);
  const scale = Math.pow(def.scale, level);
  const cost = {};
  for (const [res, val] of Object.entries(def.baseCost)) {
    cost[res] = Math.max(1, Math.floor(val * scale));
  }
  return cost;
}

function getPalaceLevel(playerData) {
  return Math.max(
    Number(playerData?.buildings?.chiefPalace) || 0,
    Number(playerData?.buildings?.palace) || 0,
    Number(playerData?.landsState?.b1?.level) || 0
  );
}

function buyInvestment(playerData, investmentId, requestId = null) {
  const def = INVESTMENT_DEFS[investmentId];
  if (!def) return { ok: false, reason: "أصل غير معروف" };

  if (!playerData.investments || typeof playerData.investments !== "object") {
    playerData.investments = { levels: {}, pending: {}, lastTs: Date.now(), totalInvested: 0, collectedTotal: 0 };
  }
  if (!playerData.investments.levels) playerData.investments.levels = {};
  if (!playerData.investments.pending) playerData.investments.pending = {};

  const curLevel = Math.max(0, Math.floor(Number(playerData.investments.levels[investmentId]) || 0));
  if (curLevel >= def.maxLevel) return { ok: false, reason: "وصل للحد الأقصى" };

  const palaceLevel = getPalaceLevel(playerData);
  const playerLevel = Math.max(1, Number(playerData.level) || 1);
  if (def.unlock?.palaceLevel && palaceLevel < def.unlock.palaceLevel) {
    return { ok: false, reason: `ارفع بيت الزعيم إلى المستوى ${def.unlock.palaceLevel}` };
  }
  if (def.unlock?.playerLevel && playerLevel < def.unlock.playerLevel) {
    return { ok: false, reason: `تحتاج المستوى ${def.unlock.playerLevel}` };
  }

  const cost = computeInvestmentCost(investmentId, curLevel);
  for (const [res, amt] of Object.entries(cost)) {
    if ((Number(playerData[res]) || 0) < amt) {
      return { ok: false, reason: `لا تملك ما يكفي من ${res}` };
    }
  }

  const deltas = {};
  for (const [res, amt] of Object.entries(cost)) {
    playerData[res] = (Number(playerData[res]) || 0) - amt;
    deltas[res] = -amt;
  }

  const newLevel = curLevel + 1;
  playerData.investments.levels[investmentId] = newLevel;
  playerData.investments.totalInvested = (Number(playerData.investments.totalInvested) || 0) + (cost.cash || 0);
  recordEconomyEvent({ username: playerData.username, action: "investment_buy", deltas: { investmentId, newLevel, ...deltas }, requestId });

  return {
    ok: true,
    investmentId,
    newLevel,
    cost,
    cash: playerData.cash,
    gold: playerData.gold,
    investments: playerData.investments,
  };
}

function collectInvestments(playerData, now = Date.now(), requestId = null, onlyInvestmentId = null) {
  if (!playerData.investments || typeof playerData.investments !== "object") {
    return { ok: true, collected: {}, investments: { levels: {}, pending: {}, lastTs: now } };
  }
  const inv = playerData.investments;
  const levels = inv.levels || {};
  const pending = inv.pending || {};
  const lastTs = Number(inv.lastTs) > 0 ? Number(inv.lastTs) : now;
  const elapsedHours = Math.max(0, Math.min(CAP_HOURS, (now - lastTs) / 3600000));

  const collected = {};
  for (const [id, def] of Object.entries(INVESTMENT_DEFS)) {
    const lvl = Math.max(0, Math.floor(Number(levels[id]) || 0));
    if (lvl <= 0) continue;
    if (!pending[id] || typeof pending[id] !== "object") pending[id] = {};
    for (const [res, perHour] of Object.entries(def.hourly)) {
      const cap = perHour * lvl * CAP_HOURS;
      const accrued = Math.min(cap, (Number(pending[id][res]) || 0) + perHour * lvl * elapsedHours);
      if (onlyInvestmentId && id !== onlyInvestmentId) {
        pending[id][res] = Math.round(accrued * 1000) / 1000;
        continue;
      }
      const whole = Math.floor(accrued);
      if (whole > 0) {
        playerData[res] = (Number(playerData[res]) || 0) + whole;
        collected[res] = (collected[res] || 0) + whole;
        pending[id][res] = Math.round((accrued - whole) * 1000) / 1000;
      } else {
        pending[id][res] = Math.round(accrued * 1000) / 1000;
      }
    }
  }

  inv.lastTs = now;
  inv.pending = pending;
  if (Object.keys(collected).length > 0) {
    inv.collectedTotal = (Number(inv.collectedTotal) || 0) + (collected.cash || 0);
    recordEconomyEvent({ username: playerData.username, action: "investment_collect", deltas: collected, requestId });
  }
  return {
    ok: true,
    collected,
    cash: playerData.cash,
    gold: playerData.gold,
    food: playerData.food,
    water: playerData.water,
    salt: playerData.salt,
    investments: inv,
  };
}

function upgradeTreeTrack(playerData, trackId, requestId = null) {
  const levels = UPGRADE_TREE_COSTS[trackId];
  if (!levels) return { ok: false, reason: "مسار غير معروف" };
  if (!playerData.upgrades || typeof playerData.upgrades !== "object") playerData.upgrades = {};

  const cur = Math.max(0, Math.floor(Number(playerData.upgrades[trackId]) || 0));
  if (cur >= levels.length) return { ok: false, reason: "المسار مكتمل" };

  const spec = levels[cur];
  if (spec.requireUnitLevel && (Number(playerData.unitLevel) || 1) < spec.requireUnitLevel) {
    return { ok: false, reason: `يتطلب مستوى جنود ${spec.requireUnitLevel}` };
  }
  if (spec.requireKnowledgeLevel && (Number(playerData.knowledgeLevel) || 1) < spec.requireKnowledgeLevel) {
    return { ok: false, reason: `يتطلب مستوى معرفة ${spec.requireKnowledgeLevel}` };
  }

  const gold = Number(playerData.gold) || 0;
  if (gold < spec.cost) return { ok: false, reason: `لا تملك ما يكفي من الذهب (${spec.cost})` };

  playerData.gold = gold - spec.cost;
  const newLevel = cur + 1;
  playerData.upgrades[trackId] = newLevel;
  recordEconomyEvent({ username: playerData.username, action: "upgrade_tree", deltas: { trackId, newLevel, gold: -spec.cost }, requestId });

  return { ok: true, trackId, newLevel, cost: spec.cost, gold: playerData.gold, upgrades: playerData.upgrades };
}

module.exports = {
  CAP_HOURS,
  INVESTMENT_DEFS,
  UPGRADE_TREE_COSTS,
  computeInvestmentCost,
  buyInvestment,
  collectInvestments,
  upgradeTreeTrack,
};

"use strict";

/**
 * 🛒 server/logic/shopCraftServer.js
 * ============================================================================
 * معالجة صرف المتجر (SHOP_UNITS) والتصنيع (RECIPES) وشراء الأسلحة على الخادم:
 *   - الأرقام مطابقة حرفياً لـ js/trade-market.js و js/inventory.js و databaseHelper.js.
 * ============================================================================
 */

const { recordEconomyEvent } = require("./economyAudit");

const SHOP_UNITS = {
  exchange_gold_cash: { pay: 1, get: 4, from: "gold", to: "cash" },
  exchange_cash_gold: { pay: 6, get: 1, from: "cash", to: "gold" },
  exchange_gems_cash: { pay: 1, get: 80, from: "gems", to: "cash" },
  exchange_cash_gems: { pay: 125, get: 1, from: "cash", to: "gems" },
};

const ITEM_WEIGHTS = {
  bandage: 1,
  heal_potion: 2,
  fire_sword: 3,
  desert_shield: 4,
  power_helmet: 3,
  xp_scroll: 1,
  power_gem: 2,
  arena_ticket: 1,
  tower_blueprint: 2,
  iron_sword: 3,
};

const RECIPES = {
  r1: { product: "bandage", ingredients: { gold: 5, food: 3, herbs: 1 } },
  r2: { product: "heal_potion", ingredients: { gold: 10, food: 5, herbs: 2 } },
  r11: { product: null, resourceOutput: { leather: 2 }, ingredients: { salt: 5, leather: 1 } },
  r12: { product: null, resourceOutput: { copper: 5 }, ingredients: { salt: 2, copper: 3 } },
  r3: { product: "fire_sword", ingredients: { gold: 50, hammers: 10, scrolls: 5 } },
  r4: { product: "desert_shield", ingredients: { gold: 80, hammers: 15, gems: 5 } },
  r5: { product: "power_helmet", ingredients: { gold: 100, gems: 8, scrolls: 12 } },
  r6: { product: "xp_scroll", ingredients: { gold: 40, scrolls: 3, food: 10 } },
  r7: { product: "power_gem", ingredients: { gold: 250, gems: 25, hammers: 20, scrolls: 10 } },
  r8: { product: "arena_ticket", ingredients: { gold: 25, food: 15 } },
  r9: { product: "tower_blueprint", ingredients: { gold: 150, hammers: 25, scrolls: 15, gems: 4 } },
  r10: { product: "iron_sword", ingredients: { gold: 125, hammers: 20, scrolls: 8, gems: 3 } },
};

function applyShopExchange(playerData, exchangeId, requestId = null) {
  const unit = SHOP_UNITS[exchangeId];
  if (!unit) return { ok: false, reason: "عملية صرف غير معروفة" };
  const bal = Number(playerData[unit.from]) || 0;
  if (bal < unit.pay) return { ok: false, reason: `رصيد ${unit.from} غير كافٍ` };

  playerData[unit.from] = bal - unit.pay;
  playerData[unit.to] = (Number(playerData[unit.to]) || 0) + unit.get;
  recordEconomyEvent({
    username: playerData.username,
    action: "shop_exchange",
    deltas: { [unit.from]: -unit.pay, [unit.to]: unit.get },
    requestId,
  });
  return {
    ok: true,
    exchangeId,
    cash: playerData.cash || 0,
    gold: playerData.gold || 0,
    gems: playerData.gems || 0,
  };
}

function applyCraftRecipe(playerData, recipeId, requestId = null) {
  const recipe = RECIPES[recipeId];
  if (!recipe) return { ok: false, reason: "وصفة غير معروفة" };

  if (!playerData.inventory || typeof playerData.inventory !== "object") {
    playerData.inventory = { items: {}, maxCapacity: 20 };
  }
  if (!playerData.inventory.items || typeof playerData.inventory.items !== "object") {
    playerData.inventory.items = {};
  }
  const maxCap = Math.max(20, Number(playerData.inventory.maxCapacity) || 20);

  if (recipe.product) {
    let curWeight = 0;
    for (const [id, itemData] of Object.entries(playerData.inventory.items)) {
      const w = ITEM_WEIGHTS[id] || 0;
      const cnt = Number(itemData?.count) || 0;
      if (cnt > 0) curWeight += w * cnt;
    }
    const addWeight = ITEM_WEIGHTS[recipe.product] || 1;
    if (curWeight + addWeight > maxCap) {
      return { ok: false, reason: "الشنطة ممتلئة" };
    }
  }

  for (const [res, amt] of Object.entries(recipe.ingredients)) {
    if ((Number(playerData[res]) || 0) < amt) {
      return { ok: false, reason: `موارد غير كافية (${res})` };
    }
  }

  const deltas = {};
  for (const [res, amt] of Object.entries(recipe.ingredients)) {
    playerData[res] = (Number(playerData[res]) || 0) - amt;
    deltas[res] = -amt;
  }

  if (recipe.product) {
    const prev = playerData.inventory.items[recipe.product] || { count: 0, level: 1 };
    playerData.inventory.items[recipe.product] = {
      count: (Number(prev.count) || 0) + 1,
      level: Number(prev.level) || 1,
    };
  }
  if (recipe.resourceOutput) {
    for (const [res, amt] of Object.entries(recipe.resourceOutput)) {
      playerData[res] = (Number(playerData[res]) || 0) + amt;
      deltas[res] = (deltas[res] || 0) + amt;
    }
  }

  recordEconomyEvent({
    username: playerData.username,
    action: "craft_recipe",
    deltas: { recipeId, ...deltas },
    requestId,
  });

  return {
    ok: true,
    recipeId,
    cash: playerData.cash || 0,
    gold: playerData.gold || 0,
    gems: playerData.gems || 0,
    food: playerData.food || 0,
    hammers: playerData.hammers || 0,
    scrolls: playerData.scrolls || 0,
    salt: playerData.salt || 0,
    leather: playerData.leather || 0,
    copper: playerData.copper || 0,
    herbs: playerData.herbs || 0,
    inventory: playerData.inventory,
  };
}

function applyBuyWeapon(playerData, weaponId, weaponDefs, requestId = null) {
  const def = (weaponDefs || []).find(w => w.id === weaponId);
  if (!def) return { ok: false, reason: "سلاح غير معروف" };
  if (!Array.isArray(playerData.weapons)) playerData.weapons = [];
  if (playerData.weapons.some(w => w.id === weaponId)) {
    return { ok: false, reason: "السلاح مملوك بالفعل" };
  }
  // 🛡️ شرط المستوى نفسه الذي يعرضه العميل: «بيت الزعيم» = أعلى خيمة القائد وقصر الزعيم
  const houseLevel = Math.max(1, Number(playerData.landsState?.b1?.level) || 1, Number(playerData.buildings?.chiefPalace) || 0);
  const need = Number(def.requireLevel) || 1;
  if (houseLevel < need) {
    return { ok: false, code: "level", requireLevel: need, houseLevel, reason: `يحتاج خيمة القائد مستوى ${need} (مستواها الآن ${houseLevel})` };
  }
  const cash = Number(playerData.cash) || 0;
  if (cash < def.cashPrice) {
    const missing = Math.ceil(def.cashPrice - cash);
    return { ok: false, code: "cash", missing, reason: `ينقصك ${missing} من المال (السعر ${def.cashPrice})` };
  }
  playerData.cash = cash - def.cashPrice;
  playerData.weapons.push({ id: weaponId, starLevel: 1, gemLevel: 1, level: 1, upgradeLevel: 1 });
  playerData.equippedWeapon = weaponId;
  recordEconomyEvent({
    username: playerData.username,
    action: "buy_weapon",
    deltas: { weaponId, cash: -def.cashPrice },
    requestId,
  });
  return {
    ok: true,
    weaponId,
    cash: playerData.cash,
    weapons: playerData.weapons,
    equippedWeapon: playerData.equippedWeapon,
  };
}

module.exports = {
  SHOP_UNITS,
  RECIPES,
  ITEM_WEIGHTS,
  applyShopExchange,
  applyCraftRecipe,
  applyBuyWeapon,
};

"use strict";

/**
 * server/logic/itemDrops.js
 * ============================================================================
 * 🎁 المخزون ملك الخادم:
 *  - إسقاطات العناصر من الوحوش (15% لكل قتلة) يرميها الخادم هنا، لا العميل.
 *  - الحفظ لا يرفع عدد أي عنصر ولا يضيف عنصرًا جديدًا (enforceSaveInventory):
 *    الزيادة تأتي فقط من الخادم (قتل، تصنيع، شراء من السوق، صناديق الأنماط).
 *    الحفظ يُقبل حين ينقص العدد (استخدام، إسقاط، بيع).
 * كان المخزون يُقبل من الحفظ كما هو، والسوق يبيع منه على الخادم، فيكفي اختلاق
 * أغراض في حفظة لبيعها للتاجر أو للاعبين بنقدهم الحقيقي.
 * ============================================================================
 */

const { ITEM_WEIGHTS } = require("./shopCraftServer");

const ITEM_DROP_CHANCE = 0.15;
// مطابق لجدول الإسقاط القديم في js/main.js (_onMonsterKilled)
const ITEM_DROP_TABLE = [
  { id: "bandage", chance: 0.40 },
  { id: "heal_potion", chance: 0.25 },
  { id: "xp_scroll", chance: 0.15 },
  { id: "fire_sword", chance: 0.08 },
  { id: "desert_shield", chance: 0.06 },
  { id: "arena_ticket", chance: 0.04 },
  { id: "iron_sword", chance: 0.02 },
];
const ITEM_MAX_LEVEL = 3;
const BASE_CAPACITY = 20;

function inventoryOf(pData) {
  if (!pData.inventory || typeof pData.inventory !== "object") pData.inventory = { items: {}, maxCapacity: BASE_CAPACITY };
  if (!pData.inventory.items || typeof pData.inventory.items !== "object") pData.inventory.items = {};
  return pData.inventory;
}

function capacityOf(inv) {
  return Math.max(BASE_CAPACITY, Number(inv?.maxCapacity) || BASE_CAPACITY);
}

function weightOf(items) {
  let w = 0;
  for (const [id, it] of Object.entries(items || {})) {
    const cnt = Math.max(0, Math.floor(Number(it?.count) || 0));
    w += (ITEM_WEIGHTS[id] || 1) * cnt;
  }
  return w;
}

/** عنصر عشوائي لقتلة واحدة أو null */
function rollItemDrop(rand = Math.random) {
  if (rand() >= ITEM_DROP_CHANCE) return null;
  const roll = rand();
  let acc = 0;
  for (const it of ITEM_DROP_TABLE) {
    acc += it.chance;
    if (roll <= acc) return it.id;
  }
  return null;
}

/** يضيف عنصرًا إن اتسعت الشنطة. يرجع true إن أُضيف */
function grantItem(pData, itemId, count = 1) {
  if (!pData || !ITEM_WEIGHTS[itemId]) return false;
  const inv = inventoryOf(pData);
  if (weightOf(inv.items) + ITEM_WEIGHTS[itemId] * count > capacityOf(inv)) return false;
  const prev = inv.items[itemId] || { count: 0, level: 1 };
  inv.items[itemId] = { ...prev, count: (Math.floor(Number(prev.count) || 0)) + count, level: Number(prev.level) || 1 };
  return true;
}

/** يرمي إسقاطات n قتلة ويضيفها. يرجع { itemId: count } أو null */
function rollAndGrant(pData, n = 1, rand = Math.random) {
  const got = {};
  for (let i = 0; i < n; i++) {
    const id = rollItemDrop(rand);
    if (id && grantItem(pData, id, 1)) got[id] = (got[id] || 0) + 1;
  }
  return Object.keys(got).length ? got : null;
}

/**
 * يقص مخزون الحفظ في مكانه: لا عدد أعلى من سجل الخادم، ولا عنصر جديد، والمستوى
 * يرتفع درجة واحدة لكل حفظة على الأكثر (الترقية تُدفع على الجهاز). يرجع true إن قُصّ شيء.
 */
function enforceSaveInventory(existing, incoming) {
  if (!incoming.inventory || typeof incoming.inventory !== "object") return false;
  const srvInv = existing.inventory && typeof existing.inventory === "object" ? existing.inventory : {};
  const srvItems = srvInv.items && typeof srvInv.items === "object" ? srvInv.items : {};
  const inItems = incoming.inventory.items && typeof incoming.inventory.items === "object" ? incoming.inventory.items : {};
  let touched = false;
  const out = {};
  for (const [id, it] of Object.entries(inItems)) {
    const srv = srvItems[id];
    const srvCount = Math.max(0, Math.floor(Number(srv?.count) || 0));
    if (!srv || !srvCount) { touched = true; continue; }
    const want = Math.max(0, Math.floor(Number(it?.count) || 0));
    const count = Math.min(want, srvCount);
    if (count !== want) touched = true;
    if (count <= 0) continue;
    const srvLevel = Math.max(1, Math.floor(Number(srv.level) || 1));
    const wantLevel = Math.max(1, Math.floor(Number(it?.level) || 1));
    const level = Math.min(wantLevel, srvLevel + 1, ITEM_MAX_LEVEL);
    if (level !== wantLevel) touched = true;
    out[id] = { count, level: Math.max(level, Math.min(srvLevel, ITEM_MAX_LEVEL)) };
  }
  const maxCapacity = capacityOf(srvInv);
  if ((Number(incoming.inventory.maxCapacity) || BASE_CAPACITY) > maxCapacity) touched = true;
  incoming.inventory = { items: out, maxCapacity };
  return touched;
}

module.exports = { ITEM_DROP_CHANCE, ITEM_DROP_TABLE, rollItemDrop, grantItem, rollAndGrant, enforceSaveInventory };

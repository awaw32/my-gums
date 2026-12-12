"use strict";

/**
 * أدوات مشتركة لأنظمة الاحتفاظ (الموسم، الزعيم العالمي، حرب القبائل، الألبوم):
 * مفاتيح الزمن، ومنح المكافآت على بيانات اللاعب في الخادم بشكل موحّد.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
// الأسبوع ينتهي الجمعة 21:00 بتوقيت السعودية (18:00 UTC).
// عصر يونكس بدأ الخميس 00:00 UTC، والجمعة 18:00 بعده بـ42 ساعة.
const WEEK_OFFSET_MS = 42 * 60 * 60 * 1000;

function dayKey(now = Date.now()) {
  return Math.floor(now / DAY_MS);
}
function weekKey(now = Date.now()) {
  return Math.floor((now - WEEK_OFFSET_MS) / WEEK_MS);
}
function weekEndsAt(key) {
  return (key + 1) * WEEK_MS + WEEK_OFFSET_MS;
}

const RESOURCE_KEYS = ["gold", "cash", "gems", "food", "scrolls", "hammers", "artifacts", "desertGem", "water", "salt"];
const MAX_ITEM_COUNT = 99;

/**
 * يمنح حزمة مكافأة على بيانات اللاعب في الخادم ويُرجع ما مُنح فعلًا
 * (العميل يضيف نفس الأرقام عنده، فيتطابق الحفظ التالي).
 * bundle: { gold, cash, gems, food, ..., items: { id: count }, cosmetics: [id] }
 */
function grantBundle(pData, bundle) {
  const granted = {};
  if (!bundle || typeof bundle !== "object") return granted;
  for (const k of RESOURCE_KEYS) {
    const v = Math.floor(Number(bundle[k]) || 0);
    if (v > 0) {
      pData[k] = (Number(pData[k]) || 0) + v;
      granted[k] = v;
    }
  }
  if (bundle.items && typeof bundle.items === "object") {
    if (!pData.inventory || typeof pData.inventory !== "object") pData.inventory = { items: {}, maxCapacity: 20 };
    if (!pData.inventory.items || typeof pData.inventory.items !== "object") pData.inventory.items = {};
    for (const [id, cnt] of Object.entries(bundle.items)) {
      const n = Math.floor(Number(cnt) || 0);
      if (n <= 0) continue;
      const prev = pData.inventory.items[id] || { count: 0, level: 1 };
      pData.inventory.items[id] = { count: Math.min(MAX_ITEM_COUNT, (Number(prev.count) || 0) + n), level: Number(prev.level) || 1 };
      if (!granted.items) granted.items = {};
      granted.items[id] = n;
    }
  }
  if (Array.isArray(bundle.cosmetics) && bundle.cosmetics.length) {
    const cos = pData.cosmetics && typeof pData.cosmetics === "object"
      ? pData.cosmetics : { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };
    if (!Array.isArray(cos.owned)) cos.owned = [];
    for (const id of bundle.cosmetics) {
      if (typeof id === "string" && !cos.owned.includes(id)) {
        cos.owned.push(id);
        if (!granted.cosmetics) granted.cosmetics = [];
        granted.cosmetics.push(id);
      }
    }
    pData.cosmetics = cos;
  }
  return granted;
}

/**
 * يجمع حزمتي مكافأة في واحدة (لجائزة أسبوع سابق لم تُستلم بعد حين تصل جائزة جديدة،
 * فلا تضيع الأولى بالكتابة فوقها).
 */
function mergeBundles(a, b) {
  const out = {};
  for (const src of [a, b]) {
    if (!src || typeof src !== "object") continue;
    for (const [k, v] of Object.entries(src)) {
      if (k === "items" && v && typeof v === "object") {
        out.items = out.items || {};
        for (const [id, n] of Object.entries(v)) out.items[id] = (out.items[id] || 0) + (Math.floor(Number(n)) || 0);
      } else if (k === "cosmetics" && Array.isArray(v)) {
        out.cosmetics = [...new Set([...(out.cosmetics || []), ...v])];
      } else if (RESOURCE_KEYS.includes(k)) {
        out[k] = (out[k] || 0) + (Math.floor(Number(v)) || 0);
      }
    }
  }
  return out;
}

module.exports = { mergeBundles, DAY_MS, WEEK_MS, dayKey, weekKey, weekEndsAt, grantBundle, RESOURCE_KEYS };

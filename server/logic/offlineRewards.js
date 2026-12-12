"use strict";

const MAX_OFFLINE_SECONDS = 4 * 3600;
const MIN_OFFLINE_SECONDS = 60;

// معدلات تقريبية مطابقة لبنية القرى والواحات على الخادم
// 🛡️ المعرّفات الحقيقية في js/oasis-manager.js أرقام (1..5)، وكانت هذه الخريطة
// بمفاتيح "oasis_1" فلا تطابق شيئاً، فيأخذ كل واحة الحد الأدنى 5/15ث (خسارة 40×).
// ⚖️ من جدول الواحات الموحّد على الخادم (ذهب كل 15 ثانية)
const OASIS_INCOME_MAP = Object.fromEntries(
  Object.entries(require("../validation/player").OASIS_CAPTURE_DATA).map(([id, d]) => [Number(id), d.income]),
);

// مباني القرى التي تنتج موارد صناعة (مرآة لـ production في js/story.js)
const BUILDING_CYCLE_SEC = 5;
const OFFLINE_MATERIAL_BUILDINGS = {
  wadi: { b2: { leather: 0.3 }, b5: { water: 3 } },
  mountain: { b5: { copper: 0.6 } },
};

function oasisIdKey(id) {
  if (typeof id === "number") return id;
  return Number(String(id || "").replace(/^oasis_/, ""));
}

/**
 * يحسب مكافآت اللعب أثناء الغياب من حالة اللاعب الموثوقة على الخادم فقط.
 * يضمن عدم تكرار الصرف لنفس الفترة عبر lastOfflineClaimAt.
 */
function computeServerOfflineRewards(player, now = Date.now()) {
  if (!player) {
    return { eligible: false, offlineCash: 0, offlineGold: 0, offlineFood: 0, realOfflineSeconds: 0 };
  }
  const lastTrusted = Math.max(Number(player.last_active) || 0, Number(player.lastOfflineClaimAt) || 0);
  if (lastTrusted <= 0 || now <= lastTrusted) {
    return { eligible: false, offlineCash: 0, offlineGold: 0, offlineFood: 0, realOfflineSeconds: 0 };
  }

  const realOfflineSeconds = Math.floor((now - lastTrusted) / 1000);
  if (realOfflineSeconds <= MIN_OFFLINE_SECONDS) {
    return { eligible: false, offlineCash: 0, offlineGold: 0, offlineFood: 0, realOfflineSeconds };
  }

  const offlineSeconds = Math.min(realOfflineSeconds, MAX_OFFLINE_SECONDS);

  // تقدير دخل القرية من landsState (مباني القرية المبنية) + مستوى القائد
  let villageCashPerSec = 0;
  const lands = player.landsState && typeof player.landsState === "object" ? player.landsState : {};
  for (const b of Object.values(lands)) {
    if (b && b.state === "ready") {
      const lvl = Math.max(1, Number(b.level) || 1);
      villageCashPerSec += 1 + 0.1 * lvl;
    }
  }
  if (villageCashPerSec === 0) {
    villageCashPerSec = 1; // حد أدنى لقرية البداية
  }

  // دخل الواحات المحتلة على الخادم
  let oasisGoldPerSec = 0;
  const oases = Array.isArray(player.oases) ? player.oases : [];
  for (const o of oases) {
    if (o && o.captured) {
      const base = OASIS_INCOME_MAP[oasisIdKey(o.id)] || 5;
      oasisGoldPerSec += base / 15; // دورة الواحات كل 15 ثانية
    }
  }

  // 🧪 موارد الصناعة أثناء الغياب — نفس معدلات المباني في js/story.js (كل 5 ثوانٍ × (1 + 0.1×المستوى))
  // ومعدل الأعشاب في js/oasis-manager.js (0.05/ث لكل واحة معادية محتلة).
  const village = typeof player.currentVillageId === "string" ? player.currentVillageId : "wadi";
  const materialRates = OFFLINE_MATERIAL_BUILDINGS[village] || {};
  const materialsPerSec = { water: 0, leather: 0, copper: 0, herbs: 0 };
  for (const [bId, prod] of Object.entries(materialRates)) {
    const b = lands[bId];
    if (!b || b.state !== "ready") continue;
    const lvl = Math.max(1, Number(b.level) || 1);
    for (const [res, perCycle] of Object.entries(prod)) {
      materialsPerSec[res] += (perCycle / BUILDING_CYCLE_SEC) * (1 + 0.1 * lvl);
    }
  }
  const hostileCaptured = oases.filter(o => o && o.captured && (o.status ? o.status === "hostile" : oasisIdKey(o.id) !== 1)).length;
  materialsPerSec.herbs += 0.05 * hostileCaptured;
  const offlineMaterials = {};
  for (const [res, perSec] of Object.entries(materialsPerSec)) {
    const amount = Math.floor(perSec * offlineSeconds * 0.5);
    if (amount > 0) offlineMaterials[res] = amount;
  }

  const offlineCash = Math.max(0, Math.floor(villageCashPerSec * offlineSeconds * 0.5));
  const offlineGold = Math.max(0, Math.floor(oasisGoldPerSec * offlineSeconds * 0.5));
  const offlineFood = Math.max(0, Math.floor(8 * offlineSeconds * 0.02));

  return {
    eligible: offlineCash > 0 || offlineGold > 0 || Object.keys(offlineMaterials).length > 0,
    offlineCash,
    offlineGold,
    offlineFood,
    offlineMaterials,
    realOfflineSeconds,
    offlineSeconds,
  };
}

module.exports = {
  OFFLINE_MATERIAL_BUILDINGS,
  MAX_OFFLINE_SECONDS,
  MIN_OFFLINE_SECONDS,
  computeServerOfflineRewards,
};

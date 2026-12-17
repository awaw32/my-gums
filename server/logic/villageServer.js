"use strict";

/**
 * server/logic/villageServer.js
 * ============================================================================
 * 🏗️ مباني القرى على الخادم: البناء والترقية والانتقال للقرية التالية تخصم
 * تكلفتها هنا، والخادم وحده يرفع المستويات. كان الجوال يخصم التكلفة ويرفع
 * المستوى ثم يحفظ، فيكفي حفظ معدَّل لمبانٍ بلا دفع.
 *
 * السجل pData.villageSrv = { current, levels: { villageId: { b1: lvl } }, completed: [] }
 * (ملك الخادم). أول مرة يُبنى من حفظ اللاعب الحالي (villageLevels + landsState)
 * حتى لا يخسر أحد تقدمه. بعدها enforceSave يفرض أرقام الخادم على كل حفظ.
 * التكاليف من server/logic/storyRewardsData.json المولّد من js/story.js.
 * ============================================================================
 */

const { villages: VILLAGES } = require("./storyRewardsData.json");

const villageById = (id) => VILLAGES.find((v) => v.id === id) || null;

/**
 * تكلفة الترقية من المستوى الحالي — جدول مولّد من js/village-costs.js (منحنى
 * مربوط بدخل القرية)، فيطابق currentUpgradeCost في js/village.js حرفيًا.
 */
function upgradeCost(building, level) {
  const row = building.upgradeCosts?.[Math.max(1, Math.floor(Number(level) || 0))];
  return row ? { ...row } : { ...(building.upgradeCost || {}) };
}

function intLevel(v, max) {
  const n = Math.floor(Number(v) || 0);
  return Math.max(0, Math.min(max, n));
}

/** يبني السجل من الحفظ القديم مرة واحدة */
function stateOf(pData) {
  if (pData.villageSrv && typeof pData.villageSrv === "object" && pData.villageSrv.levels) return pData.villageSrv;
  const current = villageById(pData.currentVillageId) ? pData.currentVillageId : "wadi";
  const levels = {};
  const src = pData.villageLevels && typeof pData.villageLevels === "object" ? pData.villageLevels : {};
  for (const v of VILLAGES) {
    const snap = src[v.id];
    if (!snap || typeof snap !== "object") continue;
    const row = {};
    for (const b of v.buildings) {
      const lvl = intLevel(snap[b.id], b.maxLevel);
      if (lvl > 0) row[b.id] = lvl;
    }
    if (Object.keys(row).length) levels[v.id] = row;
  }
  // القرية الحالية: landsState أحدث من اللقطة
  const lands = pData.landsState && typeof pData.landsState === "object" ? pData.landsState : {};
  const cv = villageById(current);
  for (const b of cv.buildings) {
    const st = lands[b.id];
    if (st && st.state === "built") {
      const lvl = Math.max(1, intLevel(st.level, b.maxLevel));
      levels[current] = levels[current] || {};
      levels[current][b.id] = Math.max(levels[current][b.id] || 0, lvl);
    }
  }
  const completed = Array.isArray(pData.completedVillages)
    ? [...new Set(pData.completedVillages.filter((id) => villageById(id)))]
    : [];
  pData.villageSrv = { current, levels, completed };
  return pData.villageSrv;
}

function levelOf(st, villageId, bid) {
  return Number(st.levels?.[villageId]?.[bid]) || 0;
}

function canPay(pData, cost) {
  for (const [res, amt] of Object.entries(cost || {})) {
    if ((Number(pData[res]) || 0) < amt) return false;
  }
  return true;
}

function pay(pData, cost) {
  for (const [res, amt] of Object.entries(cost || {})) pData[res] = (Number(pData[res]) || 0) - amt;
}

function findBuilding(st, villageId, bid) {
  if (villageId !== st.current) return { error: "wrong_village" };
  const v = villageById(villageId);
  const b = v?.buildings.find((x) => x.id === bid);
  if (!b) return { error: "unknown_building" };
  return { v, b };
}

/** هزيمة حارس المبنى وبدء بنائه: يدفع تكلفة البناء ويصير مستواه 1 */
function build(pData, villageId, bid) {
  if (!pData) return { ok: false, reason: "no_player" };
  const st = stateOf(pData);
  const f = findBuilding(st, villageId, bid);
  if (f.error) return { ok: false, reason: f.error, current: st.current };
  const lvl = levelOf(st, villageId, bid);
  if (lvl >= 1) return { ok: true, already: true, buildingId: bid, level: lvl };
  if (!canPay(pData, f.b.cost)) return { ok: false, reason: "insufficient", buildingId: bid };
  pay(pData, f.b.cost);
  st.levels[villageId] = st.levels[villageId] || {};
  st.levels[villageId][bid] = 1;
  return { ok: true, buildingId: bid, level: 1, paid: f.b.cost };
}

/** ترقية مبنى مبني بمستوى واحد. toLevel = المستوى الذي يتوقعه الجوال بعد الترقية */
function upgrade(pData, villageId, bid, toLevel) {
  if (!pData) return { ok: false, reason: "no_player" };
  const st = stateOf(pData);
  const f = findBuilding(st, villageId, bid);
  if (f.error) return { ok: false, reason: f.error, current: st.current };
  const lvl = levelOf(st, villageId, bid);
  // ردّ مكرر (إعادة إرسال): الخادم سبق ووصل إليه
  if (Number(toLevel) > 0 && lvl >= Number(toLevel)) return { ok: true, already: true, buildingId: bid, level: lvl };
  if (lvl < 1) return { ok: false, reason: "not_built", buildingId: bid, level: lvl };
  if (lvl >= f.b.maxLevel) return { ok: false, reason: "max_level", buildingId: bid, level: lvl };
  const cost = upgradeCost(f.b, lvl);
  if (!canPay(pData, cost)) return { ok: false, reason: "insufficient", buildingId: bid, level: lvl };
  pay(pData, cost);
  st.levels[villageId][bid] = lvl + 1;
  return { ok: true, buildingId: bid, level: lvl + 1, paid: cost };
}

/** الانتقال للقرية التالية: كل المباني مبنية، والمستوى كافٍ (أو كل المباني بأقصى مستوى)، وتُدفع تكلفة الانتقال */
function moveNext(pData, fromId) {
  if (!pData) return { ok: false, reason: "no_player" };
  const st = stateOf(pData);
  if (fromId && fromId !== st.current) {
    const idxFrom = VILLAGES.findIndex((v) => v.id === fromId);
    const idxCur = VILLAGES.findIndex((v) => v.id === st.current);
    // سبق الانتقال (ردّ مكرر)
    if (idxCur > idxFrom && idxFrom >= 0) return { ok: true, already: true, current: st.current };
    return { ok: false, reason: "wrong_village", current: st.current };
  }
  const idx = VILLAGES.findIndex((v) => v.id === st.current);
  const cur = VILLAGES[idx];
  const next = VILLAGES[idx + 1];
  if (!next) return { ok: false, reason: "last_village", current: st.current };
  const lv = st.levels[cur.id] || {};
  if (!cur.buildings.every((b) => (lv[b.id] || 0) >= 1)) return { ok: false, reason: "village_incomplete", current: st.current };
  const allMaxed = cur.buildings.every((b) => (lv[b.id] || 0) >= b.maxLevel);
  if (!allMaxed && (Number(pData.level) || 1) < next.levelRequired) return { ok: false, reason: "level_required", current: st.current };
  if (!canPay(pData, next.moveCost)) return { ok: false, reason: "insufficient", current: st.current };
  pay(pData, next.moveCost);
  if (!st.completed.includes(cur.id)) st.completed.push(cur.id);
  st.current = next.id;
  return { ok: true, current: next.id, paid: next.moveCost };
}

/** إعادة الميلاد تبدأ القرى من الوادي */
function resetVillages(pData) {
  pData.villageSrv = { current: "wadi", levels: {}, completed: [] };
}

/**
 * يفرض أرقام الخادم على الحفظ المدمج: القرية الحالية، ومستويات كل القرى،
 * والقرى المكتملة، ومستوى كل مبنى في landsState. يرجع true إن صحح شيئًا.
 */
function enforceSave(merged) {
  const st = stateOf(merged);
  let fixed = false;
  if (merged.currentVillageId !== st.current) { merged.currentVillageId = st.current; fixed = true; }
  const vl = {};
  for (const [vid, row] of Object.entries(st.levels)) vl[vid] = { ...row };
  // القرية الحالية تظهر دائمًا في اللقطة (المباني غير المبنية = 0)
  const cv = villageById(st.current);
  vl[st.current] = vl[st.current] || {};
  for (const b of cv.buildings) if (vl[st.current][b.id] === undefined) vl[st.current][b.id] = 0;
  merged.villageLevels = vl;
  merged.completedVillages = [...st.completed];
  const lands = merged.landsState && typeof merged.landsState === "object" ? { ...merged.landsState } : {};
  for (const b of cv.buildings) {
    const lvl = levelOf(st, st.current, b.id);
    const cur = lands[b.id] && typeof lands[b.id] === "object" ? { ...lands[b.id] } : {};
    if (lvl >= 1) {
      if (cur.state !== "built" && cur.state !== "building") { cur.state = "built"; fixed = true; }
      if (cur.level !== lvl) { cur.level = lvl; fixed = true; }
      cur.unlocked = true;
    } else {
      if (cur.state === "built" || cur.state === "building") { cur.state = "empty"; fixed = true; }
      cur.level = 1;
    }
    lands[b.id] = cur;
  }
  merged.landsState = lands;
  return fixed;
}

module.exports = { stateOf, build, upgrade, moveNext, resetVillages, enforceSave, upgradeCost, VILLAGES };

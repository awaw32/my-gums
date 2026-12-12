"use strict";

/**
 * server/logic/retention/tribeWar.js
 * ============================================================================
 * ⚔️ حرب القبائل الأسبوعية على القرى الخمس
 * كل أسبوع تتنافس القبائل (التحالفات) على خمس قرى. كل قرية تُكسب بنوع نشاط،
 * ونقاطه لا يرسلها العميل: تُسجَّل فقط من أحداث تحقق منها الخادم لأعضاء القبيلة:
 *   الوادي ← قتل وحوش الخريطة · الجبل ← جولات الأنماط
 *   السهول ← انتصارات PvP والمعركة الملكية · أطلال القصر ← ضرر الزعيم العالمي
 *   العرش ← الحضور اليومي وغارات التحالف وترقية السلاح
 * عند نهاية الأسبوع: القبيلة صاحبة أعلى نقاط في قرية «تحكمها»، ويحصل كل عضو
 * ساهم فيها على جائزة، ولأفضل 3 قبائل في المجموع جائزة إضافية.
 * ============================================================================
 */

const { weekKey, weekEndsAt, grantBundle, mergeBundles } = require("./common");

const STATE_KEY = "tribe_war";
const LAST_KEY = "tribe_war_last";
const MIN_POINTS_TO_HOLD = 50;

const VILLAGES = [
  { id: "wadi", name: "الوادي", icon: "🏜️", how: "قتل وحوش الخريطة" },
  { id: "mountain", name: "الجبل", icon: "⛰️", how: "جولات الحشد والكهف والاستخراج" },
  { id: "plains", name: "السهول", icon: "🌾", how: "انتصارات PvP والمعركة الملكية" },
  { id: "palace", name: "أطلال القصر", icon: "🏰", how: "ضرر الزعيم العالمي" },
  { id: "throne", name: "العرش", icon: "👑", how: "الحضور اليومي وغارات التحالف وترقية السلاح" },
];

/** مصدر الحدث ← { القرية، النقاط } */
function pointsFor(source, data = {}) {
  switch (source) {
    case "monster_kill": return { village: "wadi", points: 1 };
    case "mode_run": return { village: "mountain", points: 10 };
    case "pvp_win": return { village: "plains", points: 15 };
    case "br_reward": return { village: "plains", points: 15 };
    case "world_boss_attack": return { village: "palace", points: Math.max(1, Math.min(50, Math.floor((Number(data.damage) || 0) / 2000))) };
    case "daily_login": return { village: "throne", points: 5 };
    case "alliance_raid": return { village: "throne", points: 25 };
    case "weapon_upgrade": return { village: "throne", points: 5 };
    default: return null;
  }
}

const HOLD_REWARD = { gems: 20, gold: 1500 };          // لكل قرية تحكمها قبيلتك (للمساهمين)
const PODIUM_REWARD = [{ gems: 40 }, { gems: 25 }, { gems: 15 }]; // أفضل 3 قبائل في المجموع

function emptyState(wk) {
  const villages = {};
  for (const v of VILLAGES) villages[v.id] = {};
  return { weekKey: wk, villages, members: {}, memberAlliance: {}, names: {}, settled: false };
}

function createTribeWar(deps) {
  const { memStore, markDirty, stateStore, getAlliance, now: nowFn = () => Date.now() } = deps;
  let state = stateStore.get(STATE_KEY);

  function save() { stateStore.set(STATE_KEY, state); }

  function allianceName(aid) {
    try { return getAlliance?.(aid)?.name || state.names[aid] || "قبيلة"; } catch { return state.names[aid] || "قبيلة"; }
  }

  function totals(s = state) {
    const t = {};
    for (const v of VILLAGES) {
      for (const [aid, pts] of Object.entries(s.villages[v.id] || {})) t[aid] = (t[aid] || 0) + pts;
    }
    return Object.entries(t).sort((a, b) => b[1] - a[1]).map(([aid, pts], i) => ({ rank: i + 1, allianceId: aid, name: s.names[aid] || "قبيلة", points: pts }));
  }

  function holders(s = state) {
    const out = {};
    for (const v of VILLAGES) {
      const best = Object.entries(s.villages[v.id] || {}).sort((a, b) => b[1] - a[1])[0];
      out[v.id] = best && best[1] >= MIN_POINTS_TO_HOLD ? { allianceId: best[0], name: s.names[best[0]] || "قبيلة", points: best[1] } : null;
    }
    return out;
  }

  /** نهاية الأسبوع: جوائز معلّقة لكل مساهم في قبيلة حاكمة أو على المنصة */
  function settle() {
    if (!state || state.settled) return null;
    const held = holders();
    const podium = totals().slice(0, 3);
    const rewarded = [];
    for (const [username, pts] of Object.entries(state.members)) {
      if (pts <= 0) continue;
      const aid = state.memberAlliance[username];
      if (!aid) continue;
      const p = memStore.get(username);
      if (!p) continue;
      const villagesHeld = VILLAGES.filter(v => held[v.id]?.allianceId === aid).map(v => v.id);
      const podiumIdx = podium.findIndex(x => x.allianceId === aid);
      if (!villagesHeld.length && podiumIdx < 0) continue;
      const reward = {
        gems: villagesHeld.length * HOLD_REWARD.gems + (podiumIdx >= 0 ? PODIUM_REWARD[podiumIdx].gems : 0),
        gold: villagesHeld.length * HOLD_REWARD.gold,
      };
      const tw = p.tribeWar && typeof p.tribeWar === "object" ? p.tribeWar : {};
      const prev = tw.pending && tw.pending.weekKey !== state.weekKey ? tw.pending.reward : null;
      tw.pending = { weekKey: state.weekKey, villages: villagesHeld, podium: podiumIdx >= 0 ? podiumIdx + 1 : 0, reward: prev ? mergeBundles(prev, reward) : reward };
      if (villagesHeld.length) tw.heldVillageEver = true;
      p.tribeWar = tw;
      markDirty(username);
      rewarded.push(username);
    }
    stateStore.set(LAST_KEY, { weekKey: state.weekKey, holders: held, podium });
    state.settled = true;
    save();
    return { holders: held, podium, rewarded };
  }

  function tick() {
    const wk = weekKey(nowFn());
    let result = null;
    if (state && state.weekKey !== wk) {
      if (!state.settled) result = settle();
      state = null;
    }
    if (!state) { state = emptyState(wk); save(); }
    return result;
  }

  /** حدث موثوق من الخادم لعضو قبيلة */
  function record(username, source, data) {
    const pf = pointsFor(source, data);
    if (!pf) return null;
    const p = memStore.get(username);
    const aid = p?.allianceId;
    if (!aid) return null;
    tick();
    const v = state.villages[pf.village];
    v[aid] = (v[aid] || 0) + pf.points;
    // انتقل لقبيلة أخرى هذا الأسبوع؟ مساهمته تُحسب من جديد لقبيلته الحالية فقط
    // (وإلا ينضم لقبيلة حاكمة آخر الأسبوع فيأخذ جائزتها بنقاط جمعها لغيرها)
    if (state.memberAlliance[username] && state.memberAlliance[username] !== aid) state.members[username] = 0;
    state.members[username] = (state.members[username] || 0) + pf.points;
    state.memberAlliance[username] = aid;
    state.names[aid] = allianceName(aid);
    save();
    return { village: pf.village, points: pf.points };
  }

  function getState(username) {
    tick();
    const p = memStore.get(username);
    const aid = p?.allianceId || "";
    const held = holders();
    const villages = VILLAGES.map(v => {
      const sorted = Object.entries(state.villages[v.id] || {}).sort((a, b) => b[1] - a[1]);
      return {
        ...v,
        holder: held[v.id],
        top: sorted.slice(0, 3).map(([id, pts]) => ({ allianceId: id, name: state.names[id] || "قبيلة", points: pts })),
        mine: aid ? (state.villages[v.id][aid] || 0) : 0,
      };
    });
    const board = totals();
    const myContribTop = Object.entries(state.members)
      .filter(([u]) => aid && state.memberAlliance[u] === aid)
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([u, pts]) => ({ username: u, points: pts }));
    return {
      weekKey: state.weekKey,
      endsAt: weekEndsAt(state.weekKey),
      minToHold: MIN_POINTS_TO_HOLD,
      holdReward: HOLD_REWARD,
      podiumReward: PODIUM_REWARD,
      villages,
      board: board.slice(0, 10),
      my: {
        allianceId: aid,
        allianceName: aid ? allianceName(aid) : "",
        allianceRank: aid ? (board.find(b => b.allianceId === aid)?.rank || 0) : 0,
        points: state.members[username] || 0,
        teammates: myContribTop,
        pending: p?.tribeWar?.pending || null,
      },
      last: stateStore.get(LAST_KEY),
    };
  }

  function claim(username) {
    const p = memStore.get(username);
    const pending = p?.tribeWar?.pending;
    if (!pending) return { ok: false, reason: "nothing_to_claim" };
    const granted = grantBundle(p, pending.reward);
    p.tribeWar.pending = null;
    markDirty(username);
    return { ok: true, granted, villages: pending.villages, podium: pending.podium };
  }

  tick();
  return { tick, record, getState, claim, settle, totals, holders, _state: () => state };
}

module.exports = { createTribeWar, VILLAGES, pointsFor, MIN_POINTS_TO_HOLD, HOLD_REWARD, PODIUM_REWARD };

"use strict";

/**
 * server/logic/retention/dailyQuests.js
 * ============================================================================
 * 📜 مهام اليوم — ثلاث مهام تتجدد كل يوم (نفسها لكل اللاعبين) + صندوق إتمام.
 * - التقدم يأتي فقط من أحداث تحقق منها الخادم عبر hub.onEvent
 *   (قتل وحش على الخريطة، جولة نمط حرب مكتملة، استلام هدية مجلس الشيوخ).
 * - الاستلام هنا على الخادم: يتحقق من اكتمال المهمة وعدم استلامها، ثم يمنح.
 * - كل مهمة قابلة للإنجاز من أول يوم (لا تعتمد على تحالف أو مستوى).
 * ============================================================================
 */

const { dayKey, grantBundle } = require("./common");
const { scaleBundle } = require("../rewardScale");

/** المهام الثلاث: الهدية ثابتة، والقتل والجولات تتبدل أهدافها مع اليوم */
const QUEST_SLOTS = [
  {
    id: "gift", source: "daily_login", icon: "🏛️", go: "daily",
    variants: [{ target: 1, text: "استلم هدية مجلس الشيوخ" }],
    reward: { gold: 200 },
  },
  {
    id: "kills", source: "monster_kill", icon: "🗡️", go: "world",
    variants: [
      { target: 15, text: "اقتل 15 وحشًا على الخريطة" },
      { target: 20, text: "اقتل 20 وحشًا على الخريطة" },
      { target: 30, text: "اقتل 30 وحشًا على الخريطة" },
    ],
    reward: { gold: 400, cash: 300 },
  },
  {
    id: "modes", source: "mode_run", icon: "⚔️", go: "war",
    variants: [
      { target: 1, text: "أكمل جولة في أنماط الحرب" },
      { target: 2, text: "أكمل جولتين في أنماط الحرب" },
      { target: 3, text: "أكمل 3 جولات في أنماط الحرب" },
    ],
    reward: { gold: 400, scrolls: 2 },
  },
];
const ALL_DONE_REWARD = { gems: 15, hammers: 2 };
const BONUS_ID = "bonus";

function questsFor(day) {
  return QUEST_SLOTS.map((s, i) => {
    const v = s.variants[(((day + i * 7) % s.variants.length) + s.variants.length) % s.variants.length];
    return { id: s.id, source: s.source, icon: s.icon, go: s.go, text: v.text, target: v.target, reward: s.reward };
  });
}

function createDailyQuests({ memStore, markDirty }) {
  function ensure(p, now = Date.now()) {
    const day = dayKey(now);
    let q = p.dailyQuests;
    if (!q || typeof q !== "object" || q.day !== day) {
      q = { day, progress: {}, claimed: [] };
      p.dailyQuests = q;
    }
    if (!q.progress || typeof q.progress !== "object") q.progress = {};
    if (!Array.isArray(q.claimed)) q.claimed = [];
    return q;
  }

  function getState(username, now = Date.now()) {
    const p = memStore.get(username);
    if (!p) return { quests: [], bonus: { reward: ALL_DONE_REWARD, ready: false, claimed: false } };
    const q = ensure(p, now);
    // ⚖️ الجائزة تُعرض وتُمنح مضروبة بمقياس مستوى اللاعب (server/logic/rewardScale.js)
    const quests = questsFor(q.day).map((d) => {
      const progress = Math.min(d.target, q.progress[d.id] || 0);
      return { ...d, reward: scaleBundle(d.reward, p.level), progress, done: progress >= d.target, claimed: q.claimed.includes(d.id) };
    });
    const allClaimed = quests.every((x) => x.claimed);
    return {
      quests,
      bonus: { reward: scaleBundle(ALL_DONE_REWARD, p.level), ready: allClaimed && !q.claimed.includes(BONUS_ID), claimed: q.claimed.includes(BONUS_ID) },
      resetsAt: (q.day + 1) * 24 * 60 * 60 * 1000,
    };
  }

  /** حدث موثوق ← تقدم. يعيد المهام التي اكتملت الآن (لإشعار اللاعب) */
  function record(username, source, times = 1, now = Date.now()) {
    const p = memStore.get(username);
    if (!p) return [];
    const q = ensure(p, now);
    const done = [];
    for (const d of questsFor(q.day)) {
      if (d.source !== source) continue;
      const before = q.progress[d.id] || 0;
      if (before >= d.target) continue;
      q.progress[d.id] = Math.min(d.target, before + Math.max(1, Math.floor(times) || 1));
      if (q.progress[d.id] >= d.target) done.push({ id: d.id, text: d.text, icon: d.icon });
      markDirty(username);
    }
    return done;
  }

  function hasClaimable(p, now = Date.now()) {
    if (!p) return false;
    const q = p.dailyQuests;
    if (!q || q.day !== dayKey(now)) return false;
    const list = questsFor(q.day);
    const claimed = Array.isArray(q.claimed) ? q.claimed : [];
    if (list.some((d) => (q.progress?.[d.id] || 0) >= d.target && !claimed.includes(d.id))) return true;
    return list.every((d) => claimed.includes(d.id)) && !claimed.includes(BONUS_ID);
  }

  /** استلام مهمة (أو صندوق الإتمام بالمعرّف bonus) — كل التحقق هنا */
  function claim(username, id, now = Date.now()) {
    const p = memStore.get(username);
    if (!p) return { ok: false, reason: "no_player" };
    const q = ensure(p, now);
    if (q.claimed.includes(id)) return { ok: false, reason: "already_claimed", id };
    let reward;
    if (id === BONUS_ID) {
      const list = questsFor(q.day);
      if (!list.every((d) => q.claimed.includes(d.id))) return { ok: false, reason: "incomplete", id };
      reward = ALL_DONE_REWARD;
    } else {
      const d = questsFor(q.day).find((x) => x.id === id);
      if (!d) return { ok: false, reason: "unknown_quest", id };
      if ((q.progress[d.id] || 0) < d.target) return { ok: false, reason: "incomplete", id };
      reward = d.reward;
    }
    const granted = grantBundle(p, scaleBundle(reward, p.level));
    q.claimed.push(id);
    memStore.set(username, p);
    markDirty(username);
    return { ok: true, id, granted };
  }

  return { getState, record, claim, hasClaimable };
}

module.exports = { createDailyQuests, QUEST_SLOTS, ALL_DONE_REWARD, questsFor, BONUS_ID };

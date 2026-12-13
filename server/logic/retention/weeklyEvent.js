"use strict";

/**
 * 🏆 تقويم الأحداث الأسبوعية (مسابقة بترتيب مؤقت)
 * ----------------------------------------------------------------------------
 * كل أسبوع حدث مختلف بالتناوب (صيد، مبارزة، غارات، زعيم). النقاط لا يرسلها
 * العميل: تأتي فقط من أحداث تحقق منها الخادم (onEvent). لكل لاعب:
 *   - مراحل شخصية (3 صناديق) يستلمها حين يبلغ نقاطها.
 *   - ترتيب مؤقت للأسبوع؛ عند نهايته تُرسل جوائز المراتب بالبريد.
 * الحالة العامة في global state "weekly_event"، والصناديق المستلمة في
 * pData.weeklyEvent = { wk, got: [index] } (ملك الخادم).
 * ============================================================================
 */

const { weekKey, weekEndsAt, grantBundle } = require("./common");
const { levelScale, niceRound } = require("../rewardScale");

const STATE_KEY = "weekly_event";
const LAST_KEY = "weekly_event_last";
const BOARD_SIZE = 50;

/** الأحداث بالتناوب: مصدر الحدث ← نقاط */
const THEMES = [
  {
    id: "hunt", name: "أسبوع الصيد", icon: "🦂", desc: "اقتل وحوش الخريطة وأنماط الحرب",
    points: { monster_kill: 1, mode_kill: 1, mode_run: 5 },
    how: ["وحش على الخريطة أو في نمط = 1", "جولة نمط حرب = 5"],
  },
  {
    id: "duel", name: "أسبوع المبارزة", icon: "⚔️", desc: "انتصر على اللاعبين في الخريطة والساحة",
    points: { pvp_win: 20, br_reward: 15, monster_kill: 0.2 },
    how: ["انتصار على لاعب أو في الساحة = 20", "جائزة المعركة الملكية = 15", "كل 5 وحوش = 1"],
  },
  {
    id: "raids", name: "أسبوع الغارات", icon: "🏜️", desc: "أكمل جولات أنماط الحرب وغارات القبيلة",
    points: { mode_run: 10, alliance_raid: 25, monster_kill: 0.2 },
    how: ["جولة نمط حرب = 10", "غارة قبيلة = 25", "كل 5 وحوش = 1"],
  },
  {
    id: "boss", name: "أسبوع الزعيم", icon: "🐉", desc: "اضرب الزعيم العالمي وطوّر سلاحك",
    points: { world_boss_attack: "damage", weapon_upgrade: 10, daily_login: 10 },
    how: ["ضربة الزعيم = حسب الضرر (حتى 60)", "ترقية سلاح = 10", "هدية الشيوخ اليومية = 10"],
  },
];

const MILESTONES = [100, 300, 700];

function themeFor(wk) {
  return THEMES[((wk % THEMES.length) + THEMES.length) % THEMES.length];
}

function pointsFor(theme, source, data = {}) {
  const v = theme.points[source];
  if (!v) return 0;
  if (v === "damage") return Math.max(1, Math.min(60, Math.floor((Number(data.damage) || 0) / 1500)));
  return v * Math.max(1, Math.floor(Number(data.times) || 1));
}

function milestoneReward(i, level) {
  const s = levelScale(level || 1);
  return [
    { gems: 10, gold: niceRound(400 * s) },
    { gems: 20, gold: niceRound(1000 * s), scrolls: 5 },
    { gems: 40, gold: niceRound(2500 * s), hammers: 10, items: { heal_potion: 3 } },
  ][i];
}

/** جائزة المرتبة في الترتيب الأسبوعي (تُرسل بالبريد) */
function rankReward(rank, level) {
  const s = levelScale(level || 1);
  if (rank === 1) return { gems: 150, gold: niceRound(8000 * s), scrolls: 20, hammers: 20 };
  if (rank <= 3) return { gems: 100, gold: niceRound(5000 * s), scrolls: 10, hammers: 10 };
  if (rank <= 10) return { gems: 60, gold: niceRound(3000 * s) };
  if (rank <= BOARD_SIZE) return { gems: 25, gold: niceRound(1000 * s) };
  return null;
}

function createWeeklyEvent({ memStore, markDirty = () => {}, stateStore, getMailbox = () => null, now = () => Date.now() }) {
  let state = stateStore.get(STATE_KEY);
  const save = () => stateStore.set(STATE_KEY, state);

  const round1 = (x) => Math.round(x * 10) / 10;

  function sorted(s = state) {
    return Object.entries(s.scores || {}).filter(([, v]) => v >= 1)
      .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  }

  /** نهاية الأسبوع: جوائز المراتب بالبريد */
  function settle() {
    if (!state || state.settled) return null;
    const theme = themeFor(state.weekKey);
    const top = sorted().slice(0, BOARD_SIZE);
    const mailbox = getMailbox();
    top.forEach(([username, pts], i) => {
      const rank = i + 1;
      const p = memStore.get(username);
      const reward = rankReward(rank, p?.level);
      if (!reward || !mailbox) return;
      mailbox.send(username, {
        kind: "reward",
        title: `${theme.icon} ${theme.name}: المرتبة ${rank}`,
        body: `انتهى ${theme.name} وجمعت ${Math.floor(pts)} نقطة. هذه جائزة مرتبتك.`,
        reward,
      });
    });
    stateStore.set(LAST_KEY, { weekKey: state.weekKey, theme: theme.id, top: top.slice(0, 3).map(([u, pts]) => ({ username: u, points: Math.floor(pts) })) });
    state.settled = true;
    save();
    return { theme: theme.id, rewarded: top.length };
  }

  function tick() {
    const wk = weekKey(now());
    let result = null;
    if (state && state.weekKey !== wk) {
      if (!state.settled) result = settle();
      state = null;
    }
    if (!state) { state = { weekKey: wk, scores: {}, settled: false }; save(); }
    return result;
  }

  /** حدث موثوق من الخادم ← نقاط الحدث الحالي. يعيد مراحل صارت جاهزة الآن */
  function record(username, source, data = {}) {
    if (!username || !memStore.get(username)) return [];
    tick();
    const pts = pointsFor(themeFor(state.weekKey), source, data);
    if (!pts) return [];
    const before = state.scores[username] || 0;
    const after = round1(before + pts);
    state.scores[username] = after;
    save();
    return MILESTONES.map((m, i) => (before < m && after >= m ? i : -1)).filter((i) => i >= 0);
  }

  function mineOf(username) {
    const p = memStore.get(username);
    if (!p) return null;
    let we = p.weeklyEvent;
    if (!we || typeof we !== "object" || we.wk !== state.weekKey) {
      we = { wk: state.weekKey, got: [] };
      p.weeklyEvent = we;
      memStore.set(username, p);
      markDirty(username);
    }
    return { p, we };
  }

  function hasClaimable(username) {
    tick();
    const x = mineOf(username);
    if (!x) return false;
    const pts = state.scores[username] || 0;
    return MILESTONES.some((m, i) => pts >= m && !x.we.got.includes(i));
  }

  function getState(username) {
    tick();
    const x = mineOf(username);
    const theme = themeFor(state.weekKey);
    const next = themeFor(state.weekKey + 1);
    const board = sorted();
    const myPts = state.scores[username] || 0;
    const myIdx = board.findIndex(([u]) => u === username);
    const level = x?.p?.level || 1;
    return {
      weekKey: state.weekKey,
      endsAt: weekEndsAt(state.weekKey),
      theme: { id: theme.id, name: theme.name, icon: theme.icon, desc: theme.desc, how: theme.how },
      next: { id: next.id, name: next.name, icon: next.icon, desc: next.desc },
      milestones: MILESTONES.map((need, i) => ({
        need, reward: milestoneReward(i, level), got: !!x?.we.got.includes(i), ready: myPts >= need,
      })),
      rankRewards: [1, 2, 4, 11].map((r) => ({ from: r, to: r === 1 ? 1 : r === 2 ? 3 : r === 4 ? 10 : BOARD_SIZE, reward: rankReward(r, level) })),
      board: board.slice(0, 20).map(([u, pts], i) => ({ rank: i + 1, username: u, points: Math.floor(pts) })),
      my: { points: Math.floor(myPts), rank: myIdx >= 0 ? myIdx + 1 : 0, players: board.length },
      last: stateStore.get(LAST_KEY) || null,
    };
  }

  function claim(username, index) {
    tick();
    const i = Math.floor(Number(index));
    if (!(i >= 0 && i < MILESTONES.length)) return { ok: false, reason: "bad_index" };
    const x = mineOf(username);
    if (!x) return { ok: false, reason: "no_player" };
    if (x.we.got.includes(i)) return { ok: false, reason: "already_claimed" };
    if ((state.scores[username] || 0) < MILESTONES[i]) return { ok: false, reason: "not_ready" };
    x.we.got.push(i);
    const granted = grantBundle(x.p, milestoneReward(i, x.p.level));
    memStore.set(username, x.p);
    markDirty(username);
    return { ok: true, granted, index: i };
  }

  tick();
  return { tick, record, getState, claim, hasClaimable, settle, _state: () => state };
}

module.exports = { createWeeklyEvent, THEMES, MILESTONES, themeFor, pointsFor, rankReward, milestoneReward };

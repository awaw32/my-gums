"use strict";

/**
 * 🌱 حدث الأسبوع الأول للاعب الجديد (مثل «أحداث البداية» في الألعاب الأونلاين)
 * ----------------------------------------------------------------------------
 * 7 أيام، كل يوم يفتح 3 مهام. التقدم من أحداث يتحقق منها الخادم (onEvent) ومن
 * المستوى المحفوظ، والمكافأة يمنحها الخادم مرة واحدة لكل مهمة. من يُكمل 15 مهمة
 * على الأقل يفتح «كنز اليوم السابع» الكبير. الحدث يُغلق بعد 10 أيام من بدايته.
 *   pData.newbie = { start, c: { source: count }, got: [taskId], final: bool } أو { none: true }
 * المؤهَّل: من يبدأ الحدث في مستوى 5 أو أقل (الحسابات القديمة لا تدخله).
 * ============================================================================
 */

const { DAY_MS, grantBundle } = require("./common");
const { levelScale, niceRound } = require("../rewardScale");

const EVENT_DAYS = 7;
const GRACE_DAYS = 3;
const FINAL_NEED = 15;
const MAX_START_LEVEL = 5;

// المهام: src = مصدر حدث الخادم (عدد تراكمي منذ البداية)، أو level = المستوى المطلوب، أو tribe
const DAYS = [
  [{ id: "d1_kill", src: "monster_kill", n: 5, text: "اقتل 5 وحوش على الخريطة" }, { id: "d1_login", src: "daily_login", n: 1, text: "استلم هدية مجلس الشيوخ" }, { id: "d1_lvl", level: 3, text: "ابلغ المستوى 3" }],
  [{ id: "d2_kill", src: "monster_kill", n: 15, text: "اقتل 15 وحشًا" }, { id: "d2_mode", src: "mode_run", n: 1, text: "أكمل جولة في أنماط الحرب" }, { id: "d2_weapon", src: "weapon_upgrade", n: 1, text: "رقِّ سلاحًا مرة" }],
  [{ id: "d3_mode", src: "mode_run", n: 3, text: "أكمل 3 جولات في أنماط الحرب" }, { id: "d3_ach", src: "achievement", n: 2, text: "استلم إنجازين" }, { id: "d3_lvl", level: 6, text: "ابلغ المستوى 6" }],
  [{ id: "d4_pvp", src: "pvp_win", n: 1, text: "انتصر في معركة لاعبين أو في الساحة" }, { id: "d4_kill", src: "monster_kill", n: 40, text: "اقتل 40 وحشًا" }, { id: "d4_boss", src: "world_boss_attack", n: 1, text: "اضرب الزعيم العالمي" }],
  [{ id: "d5_mode", src: "mode_run", n: 6, text: "أكمل 6 جولات في أنماط الحرب" }, { id: "d5_weapon", src: "weapon_upgrade", n: 3, text: "رقِّ سلاحًا 3 مرات" }, { id: "d5_lvl", level: 10, text: "ابلغ المستوى 10" }],
  [{ id: "d6_pvp", src: "pvp_win", n: 3, text: "انتصر 3 مرات على لاعبين" }, { id: "d6_ach", src: "achievement", n: 5, text: "استلم 5 إنجازات" }, { id: "d6_tribe", tribe: true, text: "انضم إلى قبيلة" }],
  [{ id: "d7_login", src: "daily_login", n: 5, text: "استلم هدية مجلس الشيوخ 5 أيام" }, { id: "d7_kill", src: "monster_kill", n: 100, text: "اقتل 100 وحش" }, { id: "d7_lvl", level: 14, text: "ابلغ المستوى 14" }],
];
const TASKS = DAYS.flatMap((tasks, i) => tasks.map((t) => ({ ...t, day: i + 1 })));
const SOURCES = new Set(TASKS.filter((t) => t.src).map((t) => t.src));

/** مكافأة مهمة: تكبر مع اليوم، والذهب حسب المستوى مثل باقي الجوائز */
function taskReward(day, level) {
  return { gems: 10 + day * 5, gold: niceRound(150 * day * levelScale(level || 1)), food: 100 * day };
}
function finalReward(level) {
  return { gems: 300, gold: niceRound(6000 * levelScale(level || 1)), scrolls: 20, hammers: 20, items: { heal_potion: 5, bandage: 5 } };
}

function createNewbieEvent({ memStore, markDirty = () => {}, now = () => Date.now() }) {
  const save = (n, p) => { memStore.set(n, p); markDirty(n); };

  /** حالة الحدث للاعب (ويبدؤه لأول مرة إن كان مؤهلًا) */
  function ensure(username) {
    const p = memStore.get(username);
    if (!p) return null;
    let nb = p.newbie;
    if (!nb || typeof nb !== "object") {
      nb = (Number(p.level) || 1) <= MAX_START_LEVEL ? { start: now(), c: {}, got: [], final: false } : { none: true };
      p.newbie = nb;
      save(username, p);
    }
    return { p, nb };
  }

  const active = (nb, t) => !nb.none && t < nb.start + (EVENT_DAYS + GRACE_DAYS) * DAY_MS;

  function progressOf(p, nb, task) {
    if (task.level) return { cur: Math.min(task.level, Number(p.level) || 1), goal: task.level };
    if (task.tribe) return { cur: p.allianceId ? 1 : 0, goal: 1 };
    return { cur: Math.min(task.n, nb.c?.[task.src] || 0), goal: task.n };
  }

  /** حدث موثوق من الخادم: يزيد العدّادات ويعيد المهام التي اكتملت الآن */
  function record(username, source, times = 1) {
    if (!SOURCES.has(source)) return [];
    const x = ensure(username);
    if (!x || !active(x.nb, now())) return [];
    const before = TASKS.filter((t) => t.src === source && !x.nb.got.includes(t.id) && progressOf(x.p, x.nb, t).cur >= t.n).map((t) => t.id);
    x.nb.c[source] = (x.nb.c[source] || 0) + Math.max(1, Math.floor(times) || 1);
    save(username, x.p);
    return TASKS.filter((t) => t.src === source && !x.nb.got.includes(t.id) && progressOf(x.p, x.nb, t).cur >= t.n && !before.includes(t.id)).map((t) => t.text);
  }

  function getState(username) {
    const x = ensure(username);
    if (!x) return { eligible: false };
    const t = now();
    if (!active(x.nb, t)) return { eligible: false, ended: !x.nb.none };
    const dayNow = Math.min(EVENT_DAYS, Math.floor((t - x.nb.start) / DAY_MS) + 1);
    const level = x.p.level || 1;
    const days = DAYS.map((tasks, i) => ({
      day: i + 1,
      unlocked: i + 1 <= dayNow,
      unlocksAt: x.nb.start + i * DAY_MS,
      reward: taskReward(i + 1, level),
      tasks: tasks.map((task) => {
        const pr = progressOf(x.p, x.nb, task);
        return { id: task.id, text: task.text, cur: pr.cur, goal: pr.goal, done: pr.cur >= pr.goal, claimed: x.nb.got.includes(task.id) };
      }),
    }));
    const claimable = days.some((d) => d.unlocked && d.tasks.some((tk) => tk.done && !tk.claimed))
      || (!x.nb.final && x.nb.got.length >= FINAL_NEED);
    return {
      eligible: true, dayNow, endsAt: x.nb.start + (EVENT_DAYS + GRACE_DAYS) * DAY_MS, days,
      claimedCount: x.nb.got.length, finalNeed: FINAL_NEED, finalClaimed: !!x.nb.final, finalReward: finalReward(level), claimable,
    };
  }

  /** استلام مهمة (taskId) أو الكنز الأخير (taskId = "final") */
  function claim(username, taskId) {
    const x = ensure(username);
    if (!x) return { ok: false, reason: "not_found" };
    const t = now();
    if (!active(x.nb, t)) return { ok: false, reason: "ended" };
    const level = x.p.level || 1;
    let bundle;
    if (taskId === "final") {
      if (x.nb.final) return { ok: false, reason: "already_claimed" };
      if (x.nb.got.length < FINAL_NEED) return { ok: false, reason: "incomplete" };
      x.nb.final = true;
      bundle = finalReward(level);
    } else {
      const task = TASKS.find((tk) => tk.id === taskId);
      if (!task) return { ok: false, reason: "not_found" };
      if (x.nb.got.includes(task.id)) return { ok: false, reason: "already_claimed" };
      if (t < x.nb.start + (task.day - 1) * DAY_MS) return { ok: false, reason: "locked" };
      const pr = progressOf(x.p, x.nb, task);
      if (pr.cur < pr.goal) return { ok: false, reason: "incomplete" };
      x.nb.got.push(task.id);
      bundle = taskReward(task.day, level);
    }
    const granted = grantBundle(x.p, bundle);
    save(username, x.p);
    return { ok: true, id: taskId, granted };
  }

  return { record, getState, claim };
}

module.exports = { createNewbieEvent, TASKS, DAYS, FINAL_NEED, EVENT_DAYS, taskReward, finalReward };

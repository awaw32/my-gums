"use strict";

/**
 * 🚪 التحدي اليومي في «طريق البوابات» (صفحة الأحداث، js/gate-run)
 * ----------------------------------------------------------------------------
 * خمس جولات في اليوم بالترتيب، حارس كل جولة هو حارس المبنى المقابل في قرية اللاعب
 * الحالية، وجائزتها تكلفة ترقية ذلك المبنى كاملة. إكمال الخمس يرفع «الشدة» درجة:
 * العدو أصلب والمال أكثر، حتى MAX_RANK، ومع القرية التالية تعود إلى الصفر.
 *
 * الجولة تُحسم على جهاز اللاعب ولا يراها الخادم، فالجائزة محدودة عمدًا: خمس في
 * اليوم، وبين كل فوزين وقت لا تُربح الجولة في أقل منه. لا يُطلب إعلان بداية الجولة:
 * كان محفوظًا في الذاكرة فيضيع الفوز بانقطاع الشبكة أو تحديث الخادم.
 *   pData.gateRun = { day, done, rank, village, lastAt, paid: جائزة آخر جولة }
 * ============================================================================
 */

const { DAY_MS, dayKey, grantBundle } = require("./common");
const { VILLAGES, stateOf, upgradeCost } = require("../villageServer");
const { niceRound } = require("../rewardScale");

const ROUNDS = 5;
const MAX_RANK = 10;
const RANK_BONUS = 0.05;
const LAST_ROUND_GEMS = 5;
const MIN_RUN_MS = 12 * 1000; // أسرع فوز ممكن أطول من هذا (tests/gate-run-rewards.test.js)

const int = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

/** تكلفة ترقية المبنى من مستواه الآن (المبنى المكتمل: آخر ترقية له) */
function roundReward(building, level, rank, round) {
  const lvl = Math.max(1, Math.min(level, building.maxLevel - 1));
  const r = upgradeCost(building, lvl);
  for (const k of ["cash", "gold"]) if (r[k]) r[k] = niceRound(r[k] * (1 + RANK_BONUS * rank));
  if (round === ROUNDS) r.gems = LAST_ROUND_GEMS;
  return r;
}

function createGateRun({ memStore, markDirty = () => {}, now = () => Date.now() }) {
  /** سجل اللاعب كما يُحسب في يوم معيّن، بلا كتابة */
  function record(p, day) {
    const village = stateOf(p).current;
    const g = p.gateRun && typeof p.gateRun === "object" ? p.gateRun : {};
    const today = g.day === day;
    const rank = g.village === village ? int(g.rank, MAX_RANK) : 0;
    return { day, done: today ? int(g.done, ROUNDS) : 0, rank, village, lastAt: Number(g.lastAt) || 0, paid: today ? g.paid || null : null };
  }

  function rewardFor(p, rec, round) {
    const village = VILLAGES.find((v) => v.id === rec.village);
    const b = village.buildings[round - 1];
    return roundReward(b, Number(stateOf(p).levels?.[village.id]?.[b.id]) || 0, rec.rank, round);
  }

  function getState(username) {
    const p = memStore.get(username);
    if (!p) return null;
    const day = dayKey(now());
    const rec = record(p, day);
    const next = rec.done < ROUNDS ? rec.done + 1 : null;
    return {
      day, done: rec.done, rounds: ROUNDS, rank: rec.rank,
      village: VILLAGES.findIndex((v) => v.id === rec.village),
      next, reward: next ? rewardFor(p, rec, next) : null,
      resetAt: (day + 1) * DAY_MS,
    };
  }

  /** day/round من حالة الخادم وقت بدء الجولة: يصلح الطلب المتأخر والمكرر */
  function claim(username, day, round) {
    const p = memStore.get(username);
    if (!p) return { ok: false, reason: "not_found" };
    const today = dayKey(now());
    // جولة بدأت قبل منتصف الليل تُحسب ليومها، ما لم يبدأ يوم جديد
    if (!Number.isInteger(day) || day > today || day < today - 1 || (Number(p.gateRun?.day) || 0) > day) return { ok: false, reason: "expired" };
    const rec = record(p, day);
    if (!Number.isInteger(round) || round < 1 || round > ROUNDS) return { ok: false, reason: "wrong_round" };
    if (round === rec.done) return { ok: true, again: true, day, round, granted: rec.paid };
    if (round !== rec.done + 1) return { ok: false, reason: "wrong_round" };
    if (now() - rec.lastAt < MIN_RUN_MS) return { ok: false, reason: "too_fast" };
    const granted = grantBundle(p, rewardFor(p, rec, round));
    const rank = round === ROUNDS ? Math.min(MAX_RANK, rec.rank + 1) : rec.rank;
    p.gateRun = { day, done: round, rank, village: rec.village, lastAt: now(), paid: granted };
    memStore.set(username, p);
    markDirty(username);
    return { ok: true, day, round, granted };
  }

  return { getState, claim };
}

module.exports = { createGateRun, roundReward, ROUNDS, MAX_RANK, MIN_RUN_MS };

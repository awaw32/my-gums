"use strict";

/**
 * 🚪 جوائز مراحل «طريق البوابات» في صفحة الأحداث (js/gate-run)
 * ----------------------------------------------------------------------------
 * الجولة نفسها تُحسم على جهاز اللاعب ولا يراها الخادم، لذلك الجوائز محدودة عمدًا:
 *   - كل مرحلة تُدفع مرة واحدة في عمر الحساب (25 مرحلة فقط)، وبالترتيب.
 *   - يجب أن يبدأ اللاعب المرحلة عند الخادم ويمضي وقت لا تُربح قبله.
 *   - الأرقام من هنا وحده، ولا تكبر مع مستوى اللاعب فلا فائدة من تأجيلها.
 *   pData.gateRun = { best: أعلى مرحلة فاز بها }
 * ============================================================================
 */

const { grantBundle } = require("./common");

const STAGES = 25;
const MIN_RUN_MS = 12 * 1000; // أسرع فوز ممكن أطول من هذا (tests/gate-run-rewards.test.js)

/** ذهب ومال لكل مرحلة، وصندوق جواهر ومواد بناء كل خمس مراحل */
function stageReward(level) {
  const r = { gold: 40 + level * 15, cash: 80 + level * 30 };
  if (level % 5 === 0) {
    const tier = level / 5;
    r.gems = 5 + tier * 5;
    r.scrolls = 1 + tier;
    r.hammers = 1 + tier;
  }
  return r;
}

function createGateRun({ memStore, markDirty = () => {}, now = () => Date.now() }) {
  const runs = new Map(); // username → { level, at }

  const bestOf = (p) => Math.max(0, Math.min(STAGES, Math.floor(Number(p?.gateRun?.best) || 0)));

  function getState(username) {
    const best = bestOf(memStore.get(username));
    const next = Math.min(STAGES, best + 1);
    return { best, next, stages: STAGES, reward: best < STAGES ? stageReward(next) : null };
  }

  function start(username, level) {
    if (!memStore.get(username)) return { ok: false, reason: "not_found" };
    if (level !== getState(username).next) return { ok: false, reason: "wrong_stage" };
    runs.set(username, { level, at: now() });
    return { ok: true, level };
  }

  function claim(username, level) {
    const p = memStore.get(username);
    if (!p) return { ok: false, reason: "not_found" };
    const run = runs.get(username);
    if (!run || run.level !== level) return { ok: false, reason: "not_started" };
    if (now() - run.at < MIN_RUN_MS) return { ok: false, reason: "too_fast" };
    runs.delete(username);
    const best = bestOf(p);
    if (level <= best) return { ok: true, level, granted: null };
    if (level !== best + 1) return { ok: false, reason: "wrong_stage" };
    p.gateRun = { best: level };
    const granted = grantBundle(p, stageReward(level));
    memStore.set(username, p);
    markDirty(username);
    return { ok: true, level, granted };
  }

  const forget = (username) => runs.delete(username);

  return { getState, start, claim, forget };
}

module.exports = { createGateRun, stageReward, STAGES, MIN_RUN_MS };

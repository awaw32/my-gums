"use strict";

const { rollAndGrant } = require("./itemDrops");
const { grantModeMaterials } = require("./monsterMaterials");

/**
 * 💎 الجواهر ملك الخادم: كل ما كان العميل يمنحه محليًا صار يُمنح هنا.
 * ----------------------------------------------------------------------------
 *  - rollKillDrops: فرصة جوهرة/مخطوطة من كل وحش (2% + بحث «إنتاج الجواهر»،
 *    3% + عُشر بحث «خبرة إضافية») — كانت تُرمى على العميل (js/loot.js).
 *  - claimFirstStep: مكافآت «خطواتك الأولى» (js/first-steps.js) مرة لكل حساب
 *    وبالترتيب. pData.firstSteps = عدد الخطوات المستلمة (ملك الخادم).
 *  - createModeKills: قتلى الأنماط يعدّها الخادم. العميل يبلغ عن قتلاه أثناء
 *    جولة يعرف الخادم بدايتها، والخادم يقبل فقط ما يمكن قتله في الزمن المنقضي،
 *    ويرمي فرص الإسقاط بنفسه بحد يومي.
 * ============================================================================
 */

const { getResearchEffects } = require("../db/research");
const { dayKey } = require("./retention/common");

const GEM_BASE_CHANCE = 0.02;
const SCROLL_BASE_CHANCE = 0.03;

function dropChances(pData) {
  let eff = {};
  try { eff = getResearchEffects(pData || {}); } catch { eff = {}; }
  return {
    gem: Math.min(0.25, GEM_BASE_CHANCE + (eff.gemProduction || 0) / 100),
    scroll: Math.min(0.25, SCROLL_BASE_CHANCE + (eff.xpBonusPercent || 0) / 1000),
  };
}

/** فرص إسقاط وحش واحد (أو n وحوش) — أعداد صحيحة */
/**
 * ⚔️ عدد القتلى ملك الخادم: يزيد هنا عند كل قتلة تحقق منها (وحش الخريطة أو
 * قتلى الأنماط)، ومعه قتلى الأسبوع للترتيب. الحفظ لا يرفعه.
 */
function addServerKills(pData, n = 1, now = Date.now()) {
  const add = Math.max(0, Math.floor(Number(n) || 0));
  if (!pData || !add) return;
  const week = Math.floor(now / (7 * 24 * 3600 * 1000));
  pData.kills = (Math.floor(Number(pData.kills) || 0)) + add;
  pData.weeklyKills = (pData.weekKey === week ? Math.floor(Number(pData.weeklyKills) || 0) : 0) + add;
  pData.weekKey = week;
}

function rollKillDrops(pData, n = 1, rand = Math.random) {
  const c = dropChances(pData);
  let gems = 0, scrolls = 0;
  for (let i = 0; i < n; i++) {
    if (rand() < c.gem) gems++;
    if (rand() < c.scroll) scrolls++;
  }
  return { gems, scrolls };
}

// مطابق لـ FIRST_STEPS في js/first-steps.js (اختبار تطابق)
const FIRST_STEP_REWARDS = [
  { id: "train", reward: { cash: 300 } },
  { id: "kill", reward: { gems: 20 } },
  { id: "equip", reward: { cash: 500, gems: 10 } },
];

function claimFirstStep(pData, id) {
  if (!pData) return { ok: false, reason: "no_player" };
  const idx = Math.max(0, Math.floor(Number(pData.firstSteps) || 0));
  const step = FIRST_STEP_REWARDS[idx];
  if (!step) return { ok: false, reason: "all_done" };
  if (step.id !== id) return { ok: false, reason: "wrong_step", expected: step.id };
  for (const [k, v] of Object.entries(step.reward)) pData[k] = (Number(pData[k]) || 0) + v;
  pData.firstSteps = idx + 1;
  return { ok: true, id, granted: { ...step.reward }, next: idx + 1 };
}

// ⏱️ أقصى قتل ممكن: دفعة بداية + معدل في الثانية (متساهل: سلاح منطقة يقتل عدة وحوش)
const MODE_KILL_BURST = 12;
const MODE_KILL_PER_SEC = { horde: 3, cave: 2, extraction: 2 };
const MODE_KILL_MAX_PER_MSG = 30;
const MODE_DROP_GEMS_PER_DAY = 25;
const MODE_DROP_SCROLLS_PER_DAY = 40;

function createModeKills({ memStore, markDirty = () => {}, rand = Math.random, now = () => Date.now() }) {
  function daily(pData, t) {
    const dk = dayKey(t);
    let d = pData.modeKillsDaily;
    if (!d || typeof d !== "object" || d.day !== dk) d = { day: dk, kills: {}, gems: 0, scrolls: 0 };
    if (!d.kills || typeof d.kills !== "object") d.kills = {};
    pData.modeKillsDaily = d;
    return d;
  }

  /**
   * @param run  جولة الخادم ({mode, startedAt, kills}) من c._modeRun
   * @returns {{ok, accepted, total, granted}}
   */
  function record(username, run, mode, n) {
    const t = now();
    if (!run || run.mode !== mode || !MODE_KILL_PER_SEC[mode]) return { ok: false, reason: "no_run" };
    const want = Math.max(0, Math.min(MODE_KILL_MAX_PER_MSG, Math.floor(Number(n) || 0)));
    if (!want) return { ok: false, reason: "bad_count" };
    const elapsed = Math.max(0, (t - run.startedAt) / 1000);
    const budget = Math.floor(MODE_KILL_BURST + elapsed * MODE_KILL_PER_SEC[mode]);
    const accepted = Math.max(0, Math.min(want, budget - (run.kills || 0)));
    run.kills = (run.kills || 0) + accepted;
    const pData = memStore.get(username);
    if (!pData || !accepted) return { ok: accepted > 0, accepted, total: run.kills, granted: null, reason: accepted ? undefined : "too_fast" };
    const d = daily(pData, t);
    d.kills[mode] = (d.kills[mode] || 0) + accepted;
    const drop = rollKillDrops(pData, accepted, rand);
    const gems = Math.max(0, Math.min(drop.gems, MODE_DROP_GEMS_PER_DAY - d.gems));
    const scrolls = Math.max(0, Math.min(drop.scrolls, MODE_DROP_SCROLLS_PER_DAY - d.scrolls));
    d.gems += gems;
    d.scrolls += scrolls;
    if (gems) pData.gems = (Number(pData.gems) || 0) + gems;
    if (scrolls) pData.scrolls = (Number(pData.scrolls) || 0) + scrolls;
    const items = rollAndGrant(pData, accepted, rand);
    // 🔨📜 مواد البناء من قتلى النمط (سقف يومي خاص بالأنماط)
    const mat = grantModeMaterials(pData, accepted, { rand, now: t });
    const allScrolls = scrolls + mat.scrolls;
    addServerKills(pData, accepted, t);
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, accepted, total: run.kills, granted: gems || allScrolls || mat.hammers || items ? { gems, scrolls: allScrolls, ...(mat.hammers ? { hammers: mat.hammers } : {}), ...(items ? { items } : {}) } : null };
  }

  /** قتلى نمط اليوم كما عدّها الخادم (لتحديات القتل) */
  function killsToday(pData, mode) {
    if (!pData) return 0;
    const d = pData.modeKillsDaily;
    if (!d || d.day !== dayKey(now())) return 0;
    return Number(d.kills?.[mode]) || 0;
  }

  return { record, killsToday };
}

module.exports = {
  rollKillDrops, addServerKills, dropChances, claimFirstStep, createModeKills, FIRST_STEP_REWARDS,
  MODE_KILL_BURST, MODE_KILL_PER_SEC, MODE_DROP_GEMS_PER_DAY,
};

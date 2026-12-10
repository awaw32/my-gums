"use strict";

/**
 * server/logic/pveModeRewards.js
 * ============================================================================
 * 🛡️ حد أقصى يومي سيرفري لمكافآت أوضاع PvE الفردية (Horde/Cave/Extraction) +
 * غارات التحالف الفردية (Alliance Raids)
 * ============================================================================
 * كل هذه الأوضاع محاكاة عميلية بالكامل (موجات الوحوش، توليد الكهف، توقيت
 * الاستخراج) — إعادة بناء كل واحد منها ليصبح موثوقاً بالخادم بالكامل (تتبع كل
 * قتلة/كل صندوق/كل موجة سيرفرياً) عمل ضخم خارج نطاق هذا الإصلاح. الخطر الفعلي
 * المُصلَح هنا: كانت `economy.addRaw` تُستدعى مباشرة على العميل عند انتهاء
 * الجلسة (فوز/هزيمة/خروج) — أي عميل خبيث (console المتصفح) يقدر يستدعي منطق
 * الانتهاء مباشرة (`_endHorde(true)`, `_exitCave()`, إلخ) ويحصل على مكافآت
 * حقيقية فوراً بلا أي لعب فعلي، ويكرر ذلك بلا حدود.
 *
 * الحل: طلب المكافأة يمر عبر الخادم الذي يفرض:
 *  1. حداً أقصى يومياً معقولاً لكل وضع على حدة (لا يمنع الغش الفردي الكامل،
 *     لكن يحد الضرر الأقصى الممكن — لاعب خبيث لن يفرّغ الاقتصاد).
 *  2. فحص معقولية أساسي على المدخلات (wave/depth/kills لا تتجاوز الحد
 *     الفيزيائي الأقصى الممكن للوضع) لرفض القيم المستحيلة فوراً.
 *  3. تبريداً أدنى بين الطلبات (يمنع إغراق الخادم بمئات الطلبات في الثانية).
 * ============================================================================
 */

const DAILY_RESET_MS = 24 * 60 * 60 * 1000;
const MIN_CLAIM_INTERVAL_MS = 3000;

// حدود المعقولية الفيزيائية القصوى لكل وضع — أي قيمة تتجاوزها تعني بيانات
// مستحيلة (خطأ أو غش صريح) فتُرفض الطلبة بالكامل بدل قصّها فقط
const MODE_LIMITS = {
  horde: { maxWave: 20, maxKills: 400 }, // maxMonsters=60، 20 موجة، احتياط معقول
  cave: { maxDepth: 10, maxRareItems: 50 },
  extraction: { maxDeposited: 50000 }, // 500 حمل أقصى × ترقيات معقولة × عدة رحلات بـ6 دقائق
  alliance_raid: { maxRaidLevel: 4 },
};

// أقصى مكسب يومي لكل وضع — سخي لكنه غير لا-نهائي
const DAILY_CAPS = {
  horde: { gold: 8000, xp: 6000 },
  cave: { gold: 6000, xp: 4000 },
  extraction: { gold: 10000, xp: 5000 },
  alliance_raid: { cash: 300000, gold: 30000, gems: 1600, artifacts: 60, desertGem: 3 },
};

const ALLIANCE_RAID_REWARDS = [
  { cash: 5000, gold: 500, gems: 50 },
  { cash: 20000, gold: 2000, gems: 150 },
  { cash: 75000, gold: 7500, gems: 500, artifacts: 10 },
  { cash: 250000, gold: 25000, gems: 1500, artifacts: 50, desertGem: 3 },
];

// 🎁 صناديق الكنز: الخادم يحدد المكافأة (لا يقبل أرقامًا من العميل) ويحدّ عدد
// الصناديق يوميًا وبين كل صندوقين. السياق يحدد الجدول: العالم المفتوح أو الكهف.
const CHEST_MIN_INTERVAL_MS = 1500;
const CHEST_DAILY_LIMITS = { world: 150, cave: 80 };
const CHEST_MAX_CAVE_DEPTH = 10;
const CAVE_RARE_CHANCE = 0.05;

function rollChestReward(context, level, depth, rand = Math.random) {
  if (context === "cave") {
    const d = Math.max(1, Math.min(CHEST_MAX_CAVE_DEPTH, Math.floor(Number(depth) || 1)));
    return {
      reward: {
        artifacts: Math.max(1, Math.floor((1 + rand() * 4) * d)),
        cash: Math.floor((80 + rand() * 200) * d),
        gold: Math.floor((20 + rand() * 60) * d),
        desertGem: rand() < 0.1 * d ? 1 : 0,
      },
      rareItem: rand() < CAVE_RARE_CHANCE,
    };
  }
  const lvl = Math.max(1, Math.min(100, Math.floor(Number(level) || 1)));
  const scale = 1 + (lvl - 1) * 0.15;
  return {
    reward: {
      artifacts: Math.max(1, Math.floor((1 + rand() * 3) * scale)),
      cash: Math.floor((50 + rand() * 200) * scale),
      gold: Math.floor((10 + rand() * 50) * scale),
      desertGem: rand() < 0.15 ? 1 : 0,
    },
    rareItem: false,
  };
}

// 🏆 تحديات الأنماط اليومية: المكافأة ثابتة هنا، وكل تحدٍّ يُستلم مرة في اليوم،
// وبحد أقصى 3 تحديات يوميًا (واحد لكل نمط). التقدم يحسبه العميل، فالمكافأة صغيرة ومحدودة.
const MODE_CHALLENGES = {
  ext_deliver_300: { gold: 300, gems: 5 },
  ext_deliver_800: { gold: 700, gems: 10 },
  ext_trips_4: { gold: 500, gems: 8 },
  horde_wave_5: { gold: 300, gems: 5 },
  horde_wave_10: { gold: 800, gems: 12 },
  horde_kills_40: { gold: 500, gems: 8 },
  cave_depth_2: { gold: 300, gems: 5 },
  cave_depth_4: { gold: 800, gems: 12 },
  cave_rare_1: { gold: 600, gems: 10 },
};
const MAX_CHALLENGES_PER_DAY = 3;

// الحقل الذي يُرتَّب به كل نمط
const MODE_BEST_FIELD = { horde: "wave", cave: "depth", extraction: "deposited" };

function recordModeBest(pData, mode, payload) {
  const field = MODE_BEST_FIELD[mode];
  if (!field) return;
  const v = Math.max(0, Math.floor(Number(payload[field]) || 0));
  if (!pData.modeBests || typeof pData.modeBests !== "object") pData.modeBests = {};
  if (v > (pData.modeBests[mode] || 0)) pData.modeBests[mode] = v;
}

function createPveModeRewards(deps) {
  const { memStore, getDefaultPlayer, markDirty } = deps;

  function getDailyState(pData) {
    const state = pData.pveDailyRewards && typeof pData.pveDailyRewards === "object"
      ? pData.pveDailyRewards
      : { resetAt: 0, lastClaimAt: 0, totals: {} };
    if (Date.now() >= (state.resetAt || 0)) {
      state.totals = {};
      state.chests = {};
      state.challenges = [];
      state.resetAt = Date.now() + DAILY_RESET_MS;
    }
    if (!state.totals || typeof state.totals !== "object") state.totals = {};
    return state;
  }

  function clampToCap(state, mode, requested) {
    const cap = DAILY_CAPS[mode];
    const used = state.totals[mode] || {};
    const granted = {};
    let capped = false;
    for (const [res, reqAmt] of Object.entries(requested)) {
      const maxForRes = cap[res];
      if (maxForRes === undefined) continue;
      const usedAmt = used[res] || 0;
      const remaining = Math.max(0, maxForRes - usedAmt);
      const amt = Math.max(0, Math.floor(Number(reqAmt) || 0));
      const grantedAmt = Math.min(amt, remaining);
      if (grantedAmt < amt) capped = true;
      if (grantedAmt > 0) granted[res] = grantedAmt;
    }
    return { granted, capped };
  }

  function applyGrant(pData, state, mode, granted) {
    const used = state.totals[mode] || {};
    for (const [res, amt] of Object.entries(granted)) {
      if (res === "xp") continue; // xp تُطبَّق على العميل مباشرة (لا مورد مالي)
      pData[res] = (pData[res] || 0) + amt;
      used[res] = (used[res] || 0) + amt;
    }
    if (granted.xp) used.xp = (used.xp || 0) + granted.xp;
    state.totals[mode] = used;
  }

  /** استلام مكافأة Horde/Cave/Extraction — gold/xp المطلوبة تُقصّ لسقف يومي
   *  ولا تُمنح إطلاقاً إن كانت المدخلات (wave/kills/depth/deposited) مستحيلة فيزيائياً */
  function claimModeReward(username, mode, payload) {
    const limits = MODE_LIMITS[mode];
    if (!limits) return { ok: false, reason: "unknown_mode" };

    if (mode === "horde") {
      if ((payload.wave || 0) > limits.maxWave || (payload.kills || 0) > limits.maxKills) {
        return { ok: false, reason: "implausible_data" };
      }
    } else if (mode === "cave") {
      if ((payload.depth || 0) > limits.maxDepth || (payload.rareItems || 0) > limits.maxRareItems) {
        return { ok: false, reason: "implausible_data" };
      }
    } else if (mode === "extraction") {
      if ((payload.deposited || 0) > limits.maxDeposited) {
        return { ok: false, reason: "implausible_data" };
      }
    }

    const pData = memStore.get(username) || getDefaultPlayer(username);
    const state = getDailyState(pData);

    // التبريد لكل نمط على حدة: مكافأة في الحشد لا تحجب مكافأة الكهف أو الاستخراج
    if (!state.lastClaimByMode || typeof state.lastClaimByMode !== "object") state.lastClaimByMode = {};
    if (Date.now() - (state.lastClaimByMode[mode] || 0) < MIN_CLAIM_INTERVAL_MS) {
      return { ok: false, reason: "too_frequent" };
    }

    // 🏆 أفضل رقم لكل نمط للترتيب العالمي: يُسجَّل بعد فحص المعقولية والتبريد،
    // حتى لو بلغ اللاعب سقف المكافأة اليومي
    recordModeBest(pData, mode, payload);

    const requested = {
      gold: Math.max(0, Math.floor(Number(payload.gold) || 0)),
      xp: Math.max(0, Math.floor(Number(payload.xp) || 0)),
    };
    const { granted, capped } = clampToCap(state, mode, requested);
    if (!granted.gold && !granted.xp) {
      state.lastClaimByMode[mode] = Date.now();
      pData.pveDailyRewards = state;
      memStore.set(username, pData);
      markDirty(username);
      return { ok: false, reason: "daily_cap_reached" };
    }

    applyGrant(pData, state, mode, granted);
    state.lastClaimAt = Date.now();
    state.lastClaimByMode[mode] = state.lastClaimAt;
    pData.pveDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);

    return { ok: true, grantedGold: granted.gold || 0, grantedXp: granted.xp || 0, capped };
  }

  /** استلام مكافأة غارة تحالف فردية — raidLevel يحدد جدول المكافآت الثابت
   *  (لا تُقبل قيم مكافأة حرة من العميل إطلاقاً، فقط رقم مستوى الغارة) */
  function claimAllianceRaidReward(username, raidLevel) {
    const level = Math.floor(Number(raidLevel) || 0);
    if (level < 1 || level > MODE_LIMITS.alliance_raid.maxRaidLevel) {
      return { ok: false, reason: "invalid_raid_level" };
    }
    const rewardDef = ALLIANCE_RAID_REWARDS[level - 1];
    if (!rewardDef) return { ok: false, reason: "invalid_raid_level" };

    const pData = memStore.get(username) || getDefaultPlayer(username);
    const state = getDailyState(pData);

    if (Date.now() - (state.lastClaimAt || 0) < MIN_CLAIM_INTERVAL_MS) {
      return { ok: false, reason: "too_frequent" };
    }

    const { granted, capped } = clampToCap(state, "alliance_raid", rewardDef);
    if (Object.keys(granted).length === 0) {
      return { ok: false, reason: "daily_cap_reached" };
    }

    applyGrant(pData, state, "alliance_raid", granted);
    state.lastClaimAt = Date.now();
    pData.pveDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);

    return { ok: true, granted, capped };
  }

  /** فتح صندوق كنز: المكافأة تُحسب هنا من مستوى اللاعب المحفوظ وعمق الكهف،
   *  وتُضاف لبيانات اللاعب على الخادم. العميل يرسل السياق فقط. */
  function claimChest(username, payload = {}, rand = Math.random) {
    const context = payload.context === "cave" ? "cave" : "world";
    const pData = memStore.get(username) || getDefaultPlayer(username);
    const state = getDailyState(pData);
    if (!state.chests || typeof state.chests !== "object") state.chests = {};
    const now = Date.now();
    if (now - (state.lastChestAt || 0) < CHEST_MIN_INTERVAL_MS) {
      return { ok: false, reason: "too_frequent" };
    }
    const opened = state.chests[context] || 0;
    if (opened >= CHEST_DAILY_LIMITS[context]) {
      return { ok: false, reason: "daily_cap_reached" };
    }
    const { reward, rareItem } = rollChestReward(context, pData.level, payload.depth, rand);
    for (const [res, amt] of Object.entries(reward)) {
      if (amt > 0) pData[res] = (pData[res] || 0) + amt;
    }
    state.chests[context] = opened + 1;
    state.lastChestAt = now;
    pData.pveDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, context, reward, rareItem };
  }

  /** استلام مكافأة تحدٍّ يومي من جدول ثابت */
  function claimChallenge(username, challengeId) {
    const reward = MODE_CHALLENGES[challengeId];
    if (!reward) return { ok: false, reason: "unknown_challenge" };
    const pData = memStore.get(username) || getDefaultPlayer(username);
    const state = getDailyState(pData);
    if (!Array.isArray(state.challenges)) state.challenges = [];
    if (state.challenges.includes(challengeId)) return { ok: false, reason: "already_claimed", challengeId };
    if (state.challenges.length >= MAX_CHALLENGES_PER_DAY) return { ok: false, reason: "daily_cap_reached", challengeId };
    for (const [res, amt] of Object.entries(reward)) pData[res] = (pData[res] || 0) + amt;
    state.challenges.push(challengeId);
    pData.pveDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, challengeId, granted: { ...reward } };
  }

  return { claimModeReward, claimAllianceRaidReward, claimChest, claimChallenge };
}

module.exports = { createPveModeRewards, rollChestReward, recordModeBest, MODE_BEST_FIELD, MODE_CHALLENGES, MODE_LIMITS, DAILY_CAPS, ALLIANCE_RAID_REWARDS, CHEST_DAILY_LIMITS };

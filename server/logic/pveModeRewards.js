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

const { levelScale, niceRound } = require("./rewardScale");

const DAILY_RESET_MS = 24 * 60 * 60 * 1000;
const MIN_CLAIM_INTERVAL_MS = 3000;

// حدود المعقولية الفيزيائية القصوى لكل وضع — أي قيمة تتجاوزها تعني بيانات
// مستحيلة (خطأ أو غش صريح) فتُرفض الطلبة بالكامل بدل قصّها فقط
const MODE_LIMITS = {
  horde: { maxWave: 20, maxKills: 700 }, // 20 موجة ≈ 470 وحشًا + 4 زعماء؛ كان 400 فيرفض مكافأة من يكمل الحشد
  cave: { maxDepth: 10, maxRareItems: 50 },
  extraction: { maxDeposited: 150000 }, // مضاعفات التسليم (ثقيل/اندفاع/سلسلة) حتى ×2.8؛ الذهب نفسه محدود بالسقف اليومي
  alliance_raid: { maxRaidLevel: 4 },
};

// ⏱️ أسرع ما يمكن لعبه فعليًا: الخادم يعرف متى بدأت الجولة (تغيّر وضع اللاعب)،
// فموجة الحشد تحتاج 3 ث استراحة + وقت القتل، والنزول في الكهف يحتاج عبور
// الطابق، والتسليم في الاستخراج يحتاج جمعًا ومشيًا. الأرقام متساهلة عمدًا.
const MIN_SEC_PER_WAVE = 5;
const MIN_SEC_PER_DEPTH = 6;
const MAX_DEPOSIT_PER_SEC = 400;
const TIMED_MODES = new Set(["horde", "cave", "extraction"]);
const RUN_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * @param {{mode:string, startedAt:number, unknownStart?:boolean}|null} run
 * @returns {string|null} سبب الرفض، أو null إن كان التقدم ممكنًا في الزمن المنقضي
 */
function runPlausibility(mode, payload, run, now = Date.now()) {
  if (!TIMED_MODES.has(mode)) return null;
  if (!run) return "no_run";
  if (run.unknownStart) return null;
  const t = Math.max(0, (now - run.startedAt) / 1000);
  if (t * 1000 > RUN_MAX_AGE_MS) return "run_expired";
  const wave = Math.max(0, Number(payload.wave) || 0);
  const depth = Math.max(0, Number(payload.depth) || 0);
  const deposited = Math.max(0, Number(payload.deposited) || 0);
  if (mode === "horde") {
    if (wave > 1 + Math.floor(t / MIN_SEC_PER_WAVE)) return "too_fast";
  } else if (mode === "cave") {
    if (depth > 1 + Math.floor(t / MIN_SEC_PER_DEPTH)) return "too_fast";
  } else if (mode === "extraction") {
    if (deposited > 200 + t * MAX_DEPOSIT_PER_SEC) return "too_fast";
  }
  return null;
}

// أقصى مكسب يومي لكل وضع — سخي لكنه غير لا-نهائي.
// ⚖️ ذهب الأنماط (المطلوب والسقف) يُضرب بمقياس مستوى اللاعب (rewardScale) في
// claimModeReward، فتبقى الجولة مجزية في كل مرحلة. سقوف الغارات ثابتة لأن
// مستوى الغارة نفسه متدرج بالقوة.
const DAILY_CAPS = {
  horde: { gold: 8000, xp: 6000 },
  cave: { gold: 6000, xp: 4000 },
  extraction: { gold: 10000, xp: 5000 },
  alliance_raid: { cash: 300000, gold: 30000, gems: 150, artifacts: 60, desertGem: 3 },
};

// ⚖️ مطابق لـ ALLIANCE_RAIDS في js/alliance-manager.js (اختبار تطابق).
// الجواهر كانت 50/150/500/1500 للغارة الواحدة (سعر التذكرة المميزة كاملة 100)،
// فيجمع القوي آلاف الجواهر يوميًا. والقوة المطلوبة لم يكن الخادم يتحقق منها.
const ALLIANCE_RAID_REWARDS = [
  { powerReq: 6000, cash: 5000, gold: 500, gems: 10 },
  { powerReq: 60000, cash: 20000, gold: 2000, gems: 20 },
  { powerReq: 300000, cash: 75000, gold: 7500, gems: 35, artifacts: 10 },
  { powerReq: 800000, cash: 250000, gold: 25000, gems: 50, artifacts: 50, desertGem: 3 },
];
// العميل يفرض ساعة بين الغارات؛ الخادم يفرض 55 دقيقة (هامش لفارق الساعات)
const RAID_MIN_INTERVAL_MS = 55 * 60 * 1000;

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
      // 📜🔨 الصناديق مصدر صغير ثابت للمخطوطات والمطارق (نافذة «من أين أجلبه» تعدها مصدرًا)
      scrolls: rand() < 0.35 ? 1 + Math.floor(rand() * 2) : 0,
      hammers: rand() < 0.45 ? 1 + Math.floor(rand() * 3) : 0,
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
// تحديات القتل يتحقق منها الخادم بقتلى اليوم التي عدّها هو (serverGems.createModeKills)
const CHALLENGE_KILL_REQ = { horde_kills_40: { mode: "horde", n: 40 } };

// ⚔️ موسم الحرب القديم (دُمج في تذكرة الموسم season-pass.js): لم تعد نقاطه تُجمع،
// وتبقى مراحله هنا فقط لتسوية من بلغ مرحلة ولم يستلمها (settleWarSeason).
const WAR_SEASON_MS = 30 * 24 * 60 * 60 * 1000;
const WAR_SEASON_TIERS = [
  { points: 300, reward: { gold: 1000 }, name: "برونزي" },
  { points: 1200, reward: { gems: 30 }, name: "فضي" },
  { points: 3000, reward: { gold: 5000, gems: 50 }, name: "ذهبي" },
  { points: 6000, reward: { gems: 120, desertGem: 2 }, name: "أسطوري" },
];

function warSeasonKey(now = Date.now()) { return Math.floor(now / WAR_SEASON_MS); }

// الحقل الذي يُرتَّب به كل نمط
const MODE_BEST_FIELD = { horde: "wave", cave: "depth", extraction: "deposited" };

function recordModeBest(pData, mode, payload) {
  const field = MODE_BEST_FIELD[mode];
  if (!field) return;
  const v = Math.max(0, Math.floor(Number(payload[field]) || 0));
  if (!pData.modeBests || typeof pData.modeBests !== "object") pData.modeBests = {};
  if (v > (pData.modeBests[mode] || 0)) pData.modeBests[mode] = v;
}

// 🎁 صندوق نادر نهاية الجولة: فرصة صغيرة مرة لكل جولة مكتملة، بحد يومي.
// القطعة تُضاف لمخزون اللاعب على الخادم (أو المخطوطات لرصيده) ويُبلغ العميل بها.
const RARE_CHEST_CHANCE = 0.08;
const RARE_CHEST_DAILY_MAX = 3;
const RARE_CHEST_POOL = [
  { weight: 50, item: "heal_potion", count: 1, label: "🧪 جرعة علاج" },
  { weight: 25, item: "heal_potion", count: 2, label: "🧪 جرعتا علاج" },
  { weight: 25, resource: "scrolls", count: 2, label: "📜 مخطوطتان" },
];

function rollRareChest(rand = Math.random) {
  if (rand() >= RARE_CHEST_CHANCE) return null;
  const total = RARE_CHEST_POOL.reduce((a, e) => a + e.weight, 0);
  let r = rand() * total;
  for (const e of RARE_CHEST_POOL) { r -= e.weight; if (r < 0) return { ...e }; }
  return { ...RARE_CHEST_POOL[0] };
}

function createPveModeRewards(deps) {
  const { memStore, getDefaultPlayer, markDirty } = deps;
  const rand = deps.rand || Math.random;

  function getDailyState(pData) {
    const state = pData.pveDailyRewards && typeof pData.pveDailyRewards === "object"
      ? pData.pveDailyRewards
      : { resetAt: 0, lastClaimAt: 0, totals: {} };
    if (Date.now() >= (state.resetAt || 0)) {
      state.totals = {};
      state.chests = {};
      state.challenges = [];
      state.rareChests = 0;
      state.resetAt = Date.now() + DAILY_RESET_MS;
    }
    if (!state.totals || typeof state.totals !== "object") state.totals = {};
    return state;
  }

  function clampToCap(state, mode, requested, capOverride = null) {
    const cap = capOverride || DAILY_CAPS[mode];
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
  function claimModeReward(username, mode, payload, run = undefined) {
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

    // run === undefined: نداء داخلي/اختبار قديم بلا معلومات جولة
    if (run !== undefined) {
      const why = runPlausibility(mode, payload, run);
      if (why) return { ok: false, reason: why };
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
    // 🎟️ «جولة مكتملة» تُحتسب مرة واحدة لكل جولة يعرفها الخادم (طلب النهاية فقط،
    // لا تسليمات الاستخراج أثناء الجولة ولا تكرار طلب النهاية). تغذّي تذكرة الموسم
    // ومهام اليوم عبر retention.onEvent("mode_run") — حتى لو بلغ سقف الذهب اليومي.
    // (موسم الحرب المنفصل دُمج في تذكرة الموسم؛ نقاطه لم تعد تُجمع)
    const firstFinal = payload.final !== false && !run?.finalClaimed;
    if (run && payload.final !== false) run.finalClaimed = true;

    // ⚖️ ذهب الجولة وسقفه اليومي بمقياس مستوى اللاعب
    const scale = levelScale(pData.level);
    const requested = {
      gold: Math.max(0, Math.floor((Number(payload.gold) || 0) * scale)),
      xp: Math.max(0, Math.floor(Number(payload.xp) || 0)),
    };
    const baseCap = DAILY_CAPS[mode];
    const scaledCap = { ...baseCap, gold: Math.floor(baseCap.gold * scale) };
    const { granted, capped } = clampToCap(state, mode, requested, scaledCap);
    if (!granted.gold && !granted.xp) {
      state.lastClaimByMode[mode] = Date.now();
      pData.pveDailyRewards = state;
      memStore.set(username, pData);
      markDirty(username);
      return { ok: false, reason: "daily_cap_reached", runCounted: firstFinal };
    }

    applyGrant(pData, state, mode, granted);
    state.lastClaimAt = Date.now();
    state.lastClaimByMode[mode] = state.lastClaimAt;
    let rareChest = null;
    if (firstFinal && (state.rareChests || 0) < RARE_CHEST_DAILY_MAX) {
      rareChest = rollRareChest(rand);
      if (rareChest) {
        state.rareChests = (state.rareChests || 0) + 1;
        if (rareChest.item) {
          if (!pData.inventory || typeof pData.inventory !== "object") pData.inventory = { items: {}, maxCapacity: 20 };
          if (!pData.inventory.items || typeof pData.inventory.items !== "object") pData.inventory.items = {};
          const prev = pData.inventory.items[rareChest.item] || { count: 0, level: 1 };
          pData.inventory.items[rareChest.item] = { count: (Number(prev.count) || 0) + rareChest.count, level: Number(prev.level) || 1 };
        } else {
          pData[rareChest.resource] = (pData[rareChest.resource] || 0) + rareChest.count;
        }
        delete rareChest.weight;
      }
    }
    pData.pveDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);

    return { ok: true, grantedGold: granted.gold || 0, grantedXp: granted.xp || 0, capped, runCounted: firstFinal, rareChest };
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
    // 🛡️ القوة المحفوظة على الخادم يجب أن تبلغ شرط الغارة، وغارة واحدة كل ساعة
    if ((Number(pData.army_power) || 0) < rewardDef.powerReq) {
      return { ok: false, reason: "insufficient_power" };
    }
    if (Date.now() - (Number(pData.allianceRaidLastAt) || 0) < RAID_MIN_INTERVAL_MS) {
      return { ok: false, reason: "raid_cooldown" };
    }

    const { powerReq: _req, ...rewardBundle } = rewardDef;
    const { granted, capped } = clampToCap(state, "alliance_raid", rewardBundle);
    if (Object.keys(granted).length === 0) {
      return { ok: false, reason: "daily_cap_reached" };
    }

    applyGrant(pData, state, "alliance_raid", granted);
    state.lastClaimAt = Date.now();
    pData.allianceRaidLastAt = state.lastClaimAt;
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
    // 🌟 صندوق الخريطة الذهبي (server/logic/mapChests.js): ضعف المال والآثار وجوهرة مضمونة
    if (context === "world" && payload.tier === "rare") {
      for (const k of ["artifacts", "cash", "gold"]) reward[k] = Math.floor((reward[k] || 0) * 2);
      reward.desertGem = Math.max(1, reward.desertGem || 0);
    }
    for (const [res, amt] of Object.entries(reward)) {
      if (amt > 0) pData[res] = (pData[res] || 0) + amt;
    }
    state.chests[context] = opened + 1;
    state.lastChestAt = now;
    pData.pveDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, context, reward, rareItem, ...(payload.tier === "rare" && context === "world" ? { tier: "rare" } : {}) };
  }

  /** استلام مكافأة تحدٍّ يومي من جدول ثابت */
  function claimChallenge(username, challengeId) {
    const baseReward = MODE_CHALLENGES[challengeId];
    if (!baseReward) return { ok: false, reason: "unknown_challenge" };
    const pData = memStore.get(username) || getDefaultPlayer(username);
    // ⚖️ ذهب التحدي بمقياس المستوى، والجواهر ثابتة
    const reward = { ...baseReward, gold: niceRound(baseReward.gold * levelScale(pData.level)) };
    const state = getDailyState(pData);
    if (!Array.isArray(state.challenges)) state.challenges = [];
    if (state.challenges.includes(challengeId)) return { ok: false, reason: "already_claimed", challengeId };
    if (state.challenges.length >= MAX_CHALLENGES_PER_DAY) return { ok: false, reason: "daily_cap_reached", challengeId };
    const killReq = CHALLENGE_KILL_REQ[challengeId];
    if (killReq && typeof deps.killsToday === "function" && deps.killsToday(pData, killReq.mode) < killReq.n) {
      return { ok: false, reason: "kills_not_verified", challengeId };
    }
    for (const [res, amt] of Object.entries(reward)) pData[res] = (pData[res] || 0) + amt;
    state.challenges.push(challengeId);
    pData.pveDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, challengeId, granted: { ...reward } };
  }

  /** 🎁 تسوية موسم الحرب القديم بعد دمجه في تذكرة الموسم: كل مرحلة بلغها اللاعب
   *  ولم يستلمها تُمنح له مرة واحدة تلقائيًا عند دخوله. يعيد ما مُنح أو null */
  function settleWarSeason(username) {
    const pData = memStore.get(username);
    const ws = pData?.warSeason;
    if (!ws || typeof ws !== "object" || ws.key !== warSeasonKey()) return null;
    if (!Array.isArray(ws.claimed)) ws.claimed = [];
    const granted = {};
    WAR_SEASON_TIERS.forEach((tier, idx) => {
      if (ws.claimed.includes(idx) || (ws.points || 0) < tier.points) return;
      for (const [res, amt] of Object.entries(tier.reward)) {
        pData[res] = (pData[res] || 0) + amt;
        granted[res] = (granted[res] || 0) + amt;
      }
      ws.claimed.push(idx);
    });
    if (!Object.keys(granted).length) return null;
    memStore.set(username, pData);
    markDirty(username);
    return granted;
  }

  const isTimedMode = (m) => TIMED_MODES.has(m);
  return { isTimedMode, claimModeReward, claimAllianceRaidReward, claimChest, claimChallenge, settleWarSeason };
}

module.exports = { createPveModeRewards, rollRareChest, RARE_CHEST_DAILY_MAX, runPlausibility, WAR_SEASON_TIERS, rollChestReward, recordModeBest, MODE_BEST_FIELD, MODE_CHALLENGES, CHALLENGE_KILL_REQ, MODE_LIMITS, DAILY_CAPS, ALLIANCE_RAID_REWARDS, CHEST_DAILY_LIMITS };

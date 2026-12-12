"use strict";

/**
 * server/logic/season-pass.js
 * ============================================================================
 * 🎟️ تذكرة الموسم «رحلة الشيخ» — 30 مستوى بمسارين: مجاني ومميز
 * - الموسم 30 يومًا ويتكرر تلقائيًا (seasonKey حتمي من الوقت).
 * - نقاط الموسم (XP) لا يرسلها العميل أبدًا: تُمنح هنا فقط من أحداث تحقق منها
 *   الخادم (استلام الدخول اليومي، جولة نمط، قتل وحش على الخريطة، ضربة الزعيم…)
 *   مع سقف يومي يمنع الطحن الآلي.
 * - فتح المسار المميز بالجواهر داخل اللعبة (100 💎 لكل موسم)، بلا دفع حقيقي.
 * - كل موسم يأتي بمجموعة أشكال وألقاب مختلفة (تتبدّل بين ثلاث مجموعات).
 * - الاستلام موثوق سيرفريًا: يتحقق من بلوغ المستوى وعدم الاستلام السابق.
 * ============================================================================
 */

const { grantBundle, dayKey } = require("./retention/common");
const { scaleBundle } = require("./rewardScale");

const SEASON_DURATION_MS = 30 * 24 * 60 * 60 * 1000; // 30 يوماً
const PREMIUM_UNLOCK_COST_GEMS = 100;
const SEASON_TIERS = 30;
const XP_PER_TIER = 250;
const DAILY_XP_CAP = 700;

/** نقاط كل حدث موثوق (لا يوجد حدث يرسله العميل بقيمة من عنده) */
const XP_SOURCES = {
  daily_login: 120,
  mode_run: 60, // يشمل ما كان «موسم الحرب» المنفصل قبل دمجه هنا
  br_reward: 60,
  pvp_win: 30,
  monster_kill: 3,
  achievement: 50,
  weapon_upgrade: 40,
  world_boss_attack: 25,
  alliance_raid: 60,
  album_entry: 20,
  daily_quest: 30,
};

const THEMES = [
  { id: "dunes", name: "موسم الكثبان", icon: "🐪" },
  { id: "oasis", name: "موسم الواحات", icon: "🌴" },
  { id: "night", name: "موسم ليل الصحراء", icon: "🌙" },
];

function getSeasonKey(fromMs = Date.now()) {
  return Math.floor(fromMs / SEASON_DURATION_MS);
}
function seasonEndsAt(key) {
  return (key + 1) * SEASON_DURATION_MS;
}
function themeFor(seasonKey) {
  return THEMES[((seasonKey % THEMES.length) + THEMES.length) % THEMES.length];
}

/**
 * مكافآت المستوى t (1..30) للموسم — حتمية من رقم المستوى وموضوع الموسم.
 * ⚖️ playerLevel (اختياري): الذهب والمال والطعام تُضرب بمقياس مستوى اللاعب
 * (server/logic/rewardScale.js) فتبقى التذكرة مجزية للقوي دون أن تغرق الضعيف.
 */
function tierRewards(t, seasonKey, playerLevel = 1) {
  const th = themeFor(seasonKey).id;
  const free = {};
  const premium = {};
  // المجاني: تدوير موارد، وجواهر كل 5 مستويات، وأشكال الموسم في 10 و25
  switch (t % 4) {
    case 1: free.gold = 100 + t * 15; break;
    case 2: free.cash = 400 + t * 60; break;
    case 3: free.items = { bandage: 2 }; break;
    default: free.food = 150 + t * 10; break;
  }
  if (t % 5 === 0) free.gems = 10;
  if (t === 10) free.cosmetics = [`title_s_${th}`];
  if (t === 25) free.cosmetics = [`aura_s_${th}`];
  // المميز: ضعف تقريبًا، وجواهر كل 3 مستويات (150 💎 إجمالًا > سعر الفتح)، وشكلان حصريان
  switch (t % 3) {
    case 1: premium.gold = 200 + t * 25; premium.items = { heal_potion: 1 }; break;
    case 2: premium.cash = 800 + t * 100; break;
    default: premium.gems = 15; premium.scrolls = 2; break;
  }
  if (t === 15) premium.cosmetics = [`aura_s_${th}_p`];
  if (t === SEASON_TIERS) premium.cosmetics = [`title_s_${th}_p`];
  return { free: scaleBundle(free, playerLevel), premium: scaleBundle(premium, playerLevel) };
}

function createSeasonPass(deps) {
  const { memStore, getDefaultPlayer, markDirty } = deps;

  /** حالة الموسم للاعب مع إعادة ضبط تلقائية عند موسم جديد */
  function ensureState(pData, now = Date.now()) {
    const seasonKey = getSeasonKey(now);
    const sp = pData.seasonPass && typeof pData.seasonPass === "object" ? pData.seasonPass : {};
    if (sp.seasonKey !== seasonKey) {
      pData.seasonPass = { seasonKey, premiumUnlocked: false, xp: 0, xpDayKey: 0, xpToday: 0, claimedFree: [], claimedPremium: [] };
    } else {
      pData.seasonPass = {
        seasonKey,
        premiumUnlocked: !!sp.premiumUnlocked,
        xp: Math.max(0, Number(sp.xp) || 0),
        xpDayKey: Number(sp.xpDayKey) || 0,
        xpToday: Math.max(0, Number(sp.xpToday) || 0),
        claimedFree: Array.isArray(sp.claimedFree) ? sp.claimedFree.filter(Number.isInteger) : [],
        claimedPremium: Array.isArray(sp.claimedPremium) ? sp.claimedPremium.filter(Number.isInteger) : [],
      };
    }
    return pData.seasonPass;
  }

  function tierOf(xp) {
    return Math.min(SEASON_TIERS, Math.floor(xp / XP_PER_TIER));
  }

  /** إضافة نقاط من حدث موثوق — تُرجع { gained, tier, tierUp } أو null */
  function addXp(username, source, times = 1, now = Date.now()) {
    const per = XP_SOURCES[source];
    if (!per) return null;
    const pData = memStore.get(username);
    if (!pData) return null;
    const sp = ensureState(pData, now);
    const today = dayKey(now);
    if (sp.xpDayKey !== today) { sp.xpDayKey = today; sp.xpToday = 0; }
    const want = per * Math.max(1, Math.min(50, Math.floor(times) || 1));
    const gained = Math.max(0, Math.min(want, DAILY_XP_CAP - sp.xpToday));
    if (gained <= 0) return { gained: 0, tier: tierOf(sp.xp), tierUp: false, capped: true };
    const before = tierOf(sp.xp);
    sp.xp += gained;
    sp.xpToday += gained;
    memStore.set(username, pData);
    markDirty(username);
    const tier = tierOf(sp.xp);
    return { gained, tier, tierUp: tier > before, capped: gained < want };
  }

  /** فتح المسار المميز لموسم اللاعب الحالي — يتحقق من الجواهر ويخصمها سيرفرياً */
  function unlockPremium(username) {
    const pData = memStore.get(username) || getDefaultPlayer(username);
    const sp = ensureState(pData);
    if (sp.premiumUnlocked) return { ok: false, reason: "already_unlocked" };
    if ((pData.gems || 0) < PREMIUM_UNLOCK_COST_GEMS) return { ok: false, reason: "insufficient_gems" };

    pData.gems -= PREMIUM_UNLOCK_COST_GEMS;
    sp.premiumUnlocked = true;
    memStore.set(username, pData);
    markDirty(username);

    return { ok: true, seasonKey: sp.seasonKey, gemsRemaining: pData.gems, cost: PREMIUM_UNLOCK_COST_GEMS };
  }

  /** استلام مكافأة مستوى: track = "free" | "premium" */
  function claim(username, tier, track) {
    const t = Math.floor(Number(tier));
    if (!Number.isInteger(t) || t < 1 || t > SEASON_TIERS) return { ok: false, reason: "bad_tier" };
    if (track !== "free" && track !== "premium") return { ok: false, reason: "bad_track" };
    const pData = memStore.get(username);
    if (!pData) return { ok: false, reason: "no_player" };
    const sp = ensureState(pData);
    if (tierOf(sp.xp) < t) return { ok: false, reason: "tier_locked" };
    if (track === "premium" && !sp.premiumUnlocked) return { ok: false, reason: "premium_locked" };
    const list = track === "free" ? sp.claimedFree : sp.claimedPremium;
    if (list.includes(t)) return { ok: false, reason: "already_claimed" };
    list.push(t);
    const granted = grantBundle(pData, tierRewards(t, sp.seasonKey, pData.level)[track]);
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, tier: t, track, granted };
  }

  /** استلام كل المتاح دفعة واحدة */
  function claimAll(username) {
    const pData = memStore.get(username);
    if (!pData) return { ok: false, reason: "no_player" };
    const sp = ensureState(pData);
    const reached = tierOf(sp.xp);
    const total = {};
    let count = 0;
    const merge = (g) => {
      for (const [k, v] of Object.entries(g)) {
        if (k === "items") { total.items = total.items || {}; for (const [i, n] of Object.entries(v)) total.items[i] = (total.items[i] || 0) + n; }
        else if (k === "cosmetics") total.cosmetics = [...(total.cosmetics || []), ...v];
        else total[k] = (total[k] || 0) + v;
      }
    };
    for (let t = 1; t <= reached; t++) {
      for (const track of ["free", "premium"]) {
        if (track === "premium" && !sp.premiumUnlocked) continue;
        const list = track === "free" ? sp.claimedFree : sp.claimedPremium;
        if (list.includes(t)) continue;
        list.push(t);
        merge(grantBundle(pData, tierRewards(t, sp.seasonKey, pData.level)[track]));
        count++;
      }
    }
    if (!count) return { ok: false, reason: "nothing_to_claim" };
    memStore.set(username, pData);
    markDirty(username);
    return { ok: true, count, granted: total };
  }

  /** الحالة الكاملة للعرض في الواجهة */
  function getState(username, now = Date.now()) {
    const pData = memStore.get(username) || getDefaultPlayer(username);
    const sp = ensureState(pData, now);
    const today = dayKey(now);
    const xpToday = sp.xpDayKey === today ? sp.xpToday : 0;
    const tiers = [];
    for (let t = 1; t <= SEASON_TIERS; t++) tiers.push({ tier: t, ...tierRewards(t, sp.seasonKey, pData.level) });
    const theme = themeFor(sp.seasonKey);
    return {
      seasonKey: sp.seasonKey,
      theme,
      endsAt: seasonEndsAt(sp.seasonKey),
      xp: sp.xp,
      tier: tierOf(sp.xp),
      xpPerTier: XP_PER_TIER,
      maxTier: SEASON_TIERS,
      xpToday,
      dailyCap: DAILY_XP_CAP,
      premiumUnlocked: sp.premiumUnlocked,
      premiumCost: PREMIUM_UNLOCK_COST_GEMS,
      claimedFree: sp.claimedFree,
      claimedPremium: sp.claimedPremium,
      tiers,
      sources: XP_SOURCES,
    };
  }

  /** الحالة المختصرة القديمة (توافق مع العميل الحالي) */
  function getSeasonState(username) {
    const s = getState(username);
    return { seasonKey: s.seasonKey, premiumUnlocked: s.premiumUnlocked };
  }

  /** هل لديه مكافأة جاهزة للاستلام؟ (للإشعارات والنقطة الحمراء) */
  function hasClaimable(pData, now = Date.now()) {
    const sp = pData.seasonPass;
    if (!sp || sp.seasonKey !== getSeasonKey(now)) return false;
    const reached = tierOf(Number(sp.xp) || 0);
    const cf = Array.isArray(sp.claimedFree) ? sp.claimedFree : [];
    const cp = Array.isArray(sp.claimedPremium) ? sp.claimedPremium : [];
    for (let t = 1; t <= reached; t++) {
      if (!cf.includes(t)) return true;
      if (sp.premiumUnlocked && !cp.includes(t)) return true;
    }
    return false;
  }

  return { unlockPremium, getSeasonState, getSeasonKey, getState, addXp, claim, claimAll, hasClaimable };
}

module.exports = {
  createSeasonPass, SEASON_DURATION_MS, PREMIUM_UNLOCK_COST_GEMS, getSeasonKey,
  SEASON_TIERS, XP_PER_TIER, DAILY_XP_CAP, XP_SOURCES, tierRewards, themeFor, THEMES,
};

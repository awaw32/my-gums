"use strict";

/**
 * server/logic/battleRoyaleRewards.js
 * ============================================================================
 * 🏆 مكافآت المعركة الملكية (Battle Royale) — حد يومي سيرفري-موثوق
 * وضع BR بالكامل (تحديد الفائز، عدّ القتلى، تصغير المنطقة) يعمل حالياً على
 * العميل بلا أي مزامنة سيرفرية حقيقية للمباراة نفسها — إعادة بناء ذلك بالكامل
 * (تتبع أعضاء كل مباراة/أحياء/فائز على الخادم) خارج نطاق هذا الإصلاح. الخطر
 * الفعلي المُصلَح هنا: كانت `economy.addRaw` تُستدعى مباشرة على العميل عند
 * "الفوز"/"الإخلاء" — أي عميل خبيث (console المتصفح) يقدر يستدعي منطق الفوز
 * محلياً ويحصل على جواهر/ذهب حقيقيين فوراً بلا أي قتال ولا حتى رسالة شبكة.
 * الحل: طلب المكافأة أصبح يمر عبر الخادم (br_claim_reward) الذي يفرض حداً
 * أقصى يومياً معقولاً على إجمالي مكاسب BR لكل لاعب — يحدّ الضرر (لا يمنع لاعب
 * خبيث فردي من فرقعة الاقتصاد بالكامل عبر استدعاءات متكررة غير محدودة) دون
 * حاجة لإعادة كتابة نظام المباراة بالكامل.
 * ============================================================================
 */

const { recordEconomyEvent } = require("./economyAudit");

const DAILY_RESET_MS = 24 * 60 * 60 * 1000;
// أقصى ما يمكن لأي لاعب كسبه من مكافآت BR (فوز + إخلاء) خلال 24 ساعة — يحاكي
// نحو 15 مباراة فوز متتالية بأداء ممتاز (10 قتلات)، سقف سخي لكنه غير لا-نهائي
const MAX_GEMS_PER_DAY = 3000;
const MAX_GOLD_PER_DAY = 6000;
// حد أدنى بين مطالبتين — يمنع إغراق الخادم بمئات الطلبات في الثانية
const MIN_CLAIM_INTERVAL_MS = 5000;
// 🛡️ حد أقصى للقتلى المقبولة في مطالبة واحدة — brKills عداد محلي غير موثوق
// (يُحسب من رسائل بث بين الأقران أنفسهم، بلا تحقق خادمي للمباراة نفسها).
// بدون هذا الحد، لاعب يضخّم brKills محلياً (استدعاء منطق القتل وهمياً) يقدر
// يستنزف سقفه اليومي بالكامل بمطالبة واحدة "مباراة وهمية" بدل ~15 مباراة حقيقية.
// 20 قتيل أعلى بكثير من أي مباراة واقعية بحجم الحفلات في هذه اللعبة.
const MAX_KILLS_PER_CLAIM = 20;
const MAX_GEMS_PER_CLAIM = 50 + MAX_KILLS_PER_CLAIM * 25;
const MAX_GOLD_PER_CLAIM = 100 + MAX_KILLS_PER_CLAIM * 30;

// 🛡️ تحقق الخادم من معقولية المطالبة: الخادم وحده يعرف متى بدأت المباراة (br_match_start)
// - لا مكافأة بلا مباراة بدأها الخادم فعلًا
// - مباراة أقصر من 30 ثانية لا تكفي للوصول لنقطة الإخلاء أو تصفية الخصوم
// - مباراة أقدم من 20 دقيقة انتهت حتمًا (المدة الافتراضية 10 دقائق)
// - القتلى محدودة بزمن المباراة: قتيل واحد كل 5 ثوانٍ على الأكثر
const MIN_MATCH_AGE_MS = 30 * 1000;
const MAX_MATCH_AGE_MS = 20 * 60 * 1000;
const SECONDS_PER_KILL = 5;

/** يحسب أقصى مكافأة معقولة لمطالبة BR من بيانات يملكها الخادم.
 *  المعادلتان في العميل: الإخلاء 50+25ق جواهر و100+30ق ذهب، والفوز 100+10ق و50+5ق؛
 *  السقف هنا يغطي الأعلى منهما، فلا يخسر اللاعب الشريف شيئًا. */
function plausibleBrClaim({ matchStartedAt, now = Date.now(), kills, requestedGems, requestedGold, base = 100 }) {
  if (!Number.isFinite(matchStartedAt) || matchStartedAt <= 0) {
    return { ok: false, reason: "no_active_match" };
  }
  const ageMs = now - matchStartedAt;
  if (ageMs < MIN_MATCH_AGE_MS) return { ok: false, reason: "match_too_short" };
  if (ageMs > MAX_MATCH_AGE_MS) return { ok: false, reason: "match_expired" };

  const killsByTime = Math.floor(ageMs / 1000 / SECONDS_PER_KILL);
  const claimedKills = Number.isFinite(Number(kills)) && kills !== null && kills !== undefined
    ? Math.max(0, Math.floor(Number(kills)))
    : MAX_KILLS_PER_CLAIM;
  const allowedKills = Math.min(MAX_KILLS_PER_CLAIM, killsByTime, claimedKills);

  const gemsCap = base + allowedKills * 25;
  const goldCap = 100 + allowedKills * 30;
  return {
    ok: true,
    allowedKills,
    gems: Math.min(gemsCap, Math.max(0, Math.floor(Number(requestedGems) || 0))),
    gold: Math.min(goldCap, Math.max(0, Math.floor(Number(requestedGold) || 0))),
  };
}

function createBattleRoyaleRewards(deps) {
  const { memStore, getDefaultPlayer, markDirty } = deps;

  function getDailyState(pData) {
    const state = pData.brDailyRewards && typeof pData.brDailyRewards === "object"
      ? pData.brDailyRewards
      : { gemsToday: 0, goldToday: 0, resetAt: 0, lastClaimAt: 0, claimedMatches: [] };
    if (!Array.isArray(state.claimedMatches)) state.claimedMatches = [];
    if (Date.now() >= (state.resetAt || 0)) {
      state.gemsToday = 0;
      state.goldToday = 0;
      state.resetAt = Date.now() + DAILY_RESET_MS;
    }
    return state;
  }

  /** طلب مكافأة فوز/إخلاء BR — gems/gold المطلوبة تُقصّ (clamp) لسقف يومي معقول
   *  ولا تُمنح إطلاقاً إن تجاوز اللاعب السقف اليومي بالفعل أو طُولب بنفس matchId مرتين */
  function claimReward(username, requestedGems, requestedGold, matchId = null) {
    const pData = memStore.get(username) || getDefaultPlayer(username);
    const state = getDailyState(pData);

    const cleanMatchId = typeof matchId === "string" && matchId.trim() ? matchId.trim().slice(0, 64) : null;
    if (cleanMatchId && state.claimedMatches.includes(cleanMatchId)) {
      return { ok: false, reason: "already_claimed" };
    }

    if (Date.now() - (state.lastClaimAt || 0) < MIN_CLAIM_INTERVAL_MS) {
      return { ok: false, reason: "too_frequent" };
    }

    const rawGems = Math.max(0, Math.floor(Number(requestedGems) || 0));
    const rawGold = Math.max(0, Math.floor(Number(requestedGold) || 0));
    // 🛡️ يُقصّ لحد المطالبة الواحدة أولاً — قبل أي فحص للسقف اليومي — كي لا
    // يستطيع طلب واحد "بمباراة وهمية" استنزاف كل الحصة اليومية دفعة واحدة
    const reqGems = Math.min(MAX_GEMS_PER_CLAIM, rawGems);
    const reqGold = Math.min(MAX_GOLD_PER_CLAIM, rawGold);

    const gemsRemaining = Math.max(0, MAX_GEMS_PER_DAY - state.gemsToday);
    const goldRemaining = Math.max(0, MAX_GOLD_PER_DAY - state.goldToday);
    if (gemsRemaining <= 0 && goldRemaining <= 0) {
      return { ok: false, reason: "daily_cap_reached" };
    }

    const grantedGems = Math.min(reqGems, gemsRemaining);
    const grantedGold = Math.min(reqGold, goldRemaining);

    pData.gems = (pData.gems || 0) + grantedGems;
    pData.gold = (pData.gold || 0) + grantedGold;
    state.gemsToday += grantedGems;
    state.goldToday += grantedGold;
    state.lastClaimAt = Date.now();
    if (cleanMatchId) {
      state.claimedMatches.push(cleanMatchId);
      if (state.claimedMatches.length > 50) state.claimedMatches.shift();
    }
    pData.brDailyRewards = state;
    memStore.set(username, pData);
    markDirty(username);
    recordEconomyEvent({
      username,
      action: "br_claim_reward",
      deltas: { gems: grantedGems, gold: grantedGold },
      requestId: cleanMatchId,
    });

    // 🛡️ capped يقارن بالطلب الأصلي (قبل أي قصّ) — يعكس أي تخفيض حقيقي حدث،
    // سواء من حد المطالبة الواحدة أو من الحد اليومي المتبقي
    return {
      ok: true,
      grantedGems,
      grantedGold,
      matchId: cleanMatchId,
      capped: grantedGems < rawGems || grantedGold < rawGold,
    };
  }

  return { claimReward };
}

module.exports = {
  createBattleRoyaleRewards,
  plausibleBrClaim,
  MIN_MATCH_AGE_MS,
  MAX_MATCH_AGE_MS,
  SECONDS_PER_KILL,
  MAX_GEMS_PER_DAY,
  MAX_GOLD_PER_DAY,
  MIN_CLAIM_INTERVAL_MS,
  MAX_KILLS_PER_CLAIM,
  MAX_GEMS_PER_CLAIM,
  MAX_GOLD_PER_CLAIM,
};

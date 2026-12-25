"use strict";

/**
 * =============================================================================
 *  🕰️ ساعة العالم الموحّدة (server/logic/worldClock.js)
 * =============================================================================
 *  الليل والنهار والعاصفة الرملية تُحسب كلها من ساعة الخادم، فيراها كل اللاعبين
 *  في اللحظة نفسها، ولا تعيدها إعادة تشغيل الخادم من البداية.
 *  الأرقام والدوال مطابقة لـ js/world-clock.js (tests/world-clock.test.js يتأكد).
 *   - اليوم الكامل 24 دقيقة: دقيقة حقيقية = ساعة في اللعبة.
 *   - العاصفة كل 20 دقيقة (17 و37 و57 من كل ساعة) لمدة 90ث، بإنذار قبلها 15ث.
 *     المواعيد بعيدة عن زعيم الخريطة (10–16 و40–46، server/logic/mapBoss.js).
 * =============================================================================
 */

const DAY_MS = 24 * 60 * 1000;
const STORM_EVERY_MS = 20 * 60 * 1000;
const STORM_OFFSET_MS = 17 * 60 * 1000;
const STORM_MS = 90 * 1000;
const STORM_WARN_MS = 15 * 1000;
/** أبعد ما يُرى اللاعب الغريب داخل العاصفة (العالم المفتوح) */
const STORM_SIGHT = 420;
/** الوحوش تلاحظك من مسافة أقصر داخل العاصفة */
const STORM_AGGRO_MULT = 0.65;

const mod = (a, b) => ((a % b) + b) % b;

/** ساعة اللعبة 0..24 */
function hourAt(now) {
  return (mod(now, DAY_MS) / DAY_MS) * 24;
}

/**
 * حالة العاصفة: phase = calm | warning | active، وstartsAt/endsAt للعاصفة
 * الجارية أو القادمة.
 */
function stormAt(now) {
  const since = mod(now - STORM_OFFSET_MS, STORM_EVERY_MS);
  if (since < STORM_MS) {
    const startsAt = now - since;
    return { phase: "active", startsAt, endsAt: startsAt + STORM_MS };
  }
  const startsAt = now - since + STORM_EVERY_MS;
  return { phase: startsAt - now <= STORM_WARN_MS ? "warning" : "calm", startsAt, endsAt: startsAt + STORM_MS };
}

module.exports = {
  DAY_MS, STORM_EVERY_MS, STORM_OFFSET_MS, STORM_MS, STORM_WARN_MS, STORM_SIGHT, STORM_AGGRO_MULT,
  hourAt, stormAt,
};

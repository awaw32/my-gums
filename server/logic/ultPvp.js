"use strict";

/**
 * =============================================================================
 *  💥⚔️ الضربة القاضية على اللاعبين الحقيقيين
 * =============================================================================
 *  عادلة عمدًا:
 *   - نصيب ثابت من دم المصاب حسب نجوم السلاح، لا من قوة الضارب: القوي لا يسحق الضعيف.
 *   - لا تُسقط أحدًا: دم المصاب لا ينزل بها عن ULT_PVP_FLOOR (العميل يطبقه على دمه).
 *   - من أصيب لا تصيبه ضربة قاضية أخرى مدة ULT_PVP_GUARD_MS، فلا يجتمع عليه فريق.
 *   - بلا تثبيت ولا دفع للاعبين.
 *  أثرها في القتال: المصاب يدخل المعركة التالية بصحة أقل (woundMult في simulatePvPFull)
 *  ما دام جرحه مفتوحًا (ULT_WOUND_MS). الجرح يحفظه الخادم، فلا يخفيه جوال معدّل.
 * =============================================================================
 */

/** نجوم السلاح ← أقصى ما تأخذه الضربة كاملة من دم اللاعب */
const ULT_PVP_SHARE = { 2: 0.1, 3: 0.13, 4: 0.16, 5: 0.2 };
const ULT_PVP_FLOOR = 0.1;
const ULT_PVP_GUARD_MS = 15000;
const ULT_WOUND_MS = 10000;
/** نصف قطر جسد اللاعب في حساب الدائرة */
const PLAYER_RADIUS = 16;

/** نصيب نبضة واحدة: مجموع النبضات كلها = ULT_PVP_SHARE */
function pulseShare(ult, mult) {
  const sum = ult.pulses.reduce((s, p) => s + p[1], 0);
  return (ULT_PVP_SHARE[ult.stars] || 0) * (mult / sum);
}

/**
 * يصيب لاعبًا بنبضة من الضربة a. @returns {number} النصيب المأخوذ (0 = محمي من ضربة سابقة)
 */
function woundPlayer(victim, a, share, now) {
  if (victim._ultGuardBy !== a && victim._ultGuardUntil > now) return 0;
  if (victim._ultGuardBy !== a) {
    victim._ultGuardBy = a;
    victim._ultGuardUntil = now + ULT_PVP_GUARD_MS;
    victim._ultWound = { share: 0, until: 0 };
  }
  victim._ultWound.share += share;
  victim._ultWound.until = now + ULT_WOUND_MS;
  return share;
}

/** مضاعف صحة الداخل إلى معركة وجرح الضربة القاضية ما زال مفتوحًا */
function woundMult(c, now = Date.now()) {
  const w = c?._ultWound;
  return w && w.until > now ? 1 - Math.min(ULT_PVP_SHARE[5], w.share) : 1;
}

module.exports = {
  ULT_PVP_SHARE, ULT_PVP_FLOOR, ULT_PVP_GUARD_MS, ULT_WOUND_MS, PLAYER_RADIUS, pulseShare, woundPlayer, woundMult,
};

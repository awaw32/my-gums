"use strict";

// ═══════════════════════════════════════════════════════════════════
//  🔔 تذكير دوري باستلام الهدية المجانية — لاعبون غير متصلين فقط
//  لا يعمل إطلاقاً إن غاب push.enabled (بلا مفاتيح VAPID) — no-op آمن.
// ═══════════════════════════════════════════════════════════════════

const { sendPush, enabled } = require("./push");
const { canClaimReward } = require("./logic/rewards");
const logger = require("./logger");

const CHECK_INTERVAL_MS = 30 * 60 * 1000; // فحص كل 30 دقيقة
const PUSH_COOLDOWN_MS = 6 * 60 * 60 * 1000; // لا نُزعج نفس اللاعب أكثر من مرة كل 6 ساعات

const DAY_MS = 24 * 60 * 60 * 1000;

/** يختار تذكيرًا واحدًا مناسبًا للاعب غير المتصل، أو null */
function pickReminder(player, now = Date.now()) {
  if (canClaimReward(player)) {
    return { title: "🎁 هديتك المجانية جاهزة!", body: "عد الآن واستلمها قبل أن تفوتك مغامرات اليوم في ملك الصحراء!" };
  }
  const idle = now - (player.last_active || now);
  // غائب منذ 20 ساعة إلى 7 أيام: تحديات الحرب اليومية تجددت
  if (idle >= 20 * 60 * 60 * 1000 && idle <= 7 * DAY_MS) {
    const ws = player.warSeason;
    const seasonKey = Math.floor(now / (30 * DAY_MS));
    const endsIn = (seasonKey + 1) * 30 * DAY_MS - now;
    if (ws && ws.key === seasonKey && ws.points > 0 && endsIn <= 3 * DAY_MS) {
      return { title: "🏆 موسم الحرب ينتهي قريبًا!", body: "باقي أقل من 3 أيام. اجمع نقاطك واستلم جوائز المراحل قبل أن يبدأ موسم جديد." };
    }
    return { title: "⚔️ تحديات الحرب تجددت", body: "3 تحديات جديدة في الحشد والكهف والاستخراج تنتظرك، ومكافآتها ذهب وجواهر." };
  }
  return null;
}

function startReminderPush({ memStore, worldClients }) {
  if (!enabled) return () => {};
  const lastPushSent = new Map(); // في الذاكرة فقط — مجرد حارس ضد الإزعاج المتكرر

  const timer = setInterval(() => {
    try {
      for (const [username, player] of memStore) {
        if (worldClients.has(username)) continue; // متصل بالفعل، لا داعٍ للإزعاج
        if (!player.pushSubscription) continue;
        const lastPush = lastPushSent.get(username) || 0;
        if (Date.now() - lastPush < PUSH_COOLDOWN_MS) continue;
        const msg = pickReminder(player);
        if (!msg) continue;
        lastPushSent.set(username, Date.now());
        sendPush(player.pushSubscription, { ...msg, url: "/" });
      }
    } catch (e) {
      logger.warn({ err: e.message }, "[ReminderPush] scan failed");
    }
  }, CHECK_INTERVAL_MS);

  return () => clearInterval(timer);
}

module.exports = { startReminderPush, pickReminder };

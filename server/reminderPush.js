"use strict";

// ═══════════════════════════════════════════════════════════════════
//  🔔 الإشعارات الذكية — للاعبين غير المتصلين فقط
//  كل 5 دقائق يُختار لكل لاعب إشعار واحد مفيد فعلًا (بحث اكتمل، خزنة امتلأت،
//  زعيم جديد، جائزة تنتظره…) بقواعد تمنع الإزعاج:
//   - لا شيء في ساعات النوم (23:00–09:00 بتوقيت السعودية)
//   - 3 إشعارات يوميًا كحد أقصى، وساعتان على الأقل بين كل إشعارين
//   - كل حدث يُرسل مرة واحدة فقط (مفتاح فريد يُحفظ مع اللاعب)
//  لا يعمل إطلاقاً إن غاب push.enabled (بلا مفاتيح VAPID) — no-op آمن.
// ═══════════════════════════════════════════════════════════════════

const { sendPush, enabled } = require("./push");
const { canClaimReward } = require("./logic/rewards");
const { weekKey, weekEndsAt, dayKey } = require("./logic/retention/common");
const logger = require("./logger");

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const MIN_GAP_MS = 2 * 60 * 60 * 1000;
const MAX_PER_DAY = 3;
const KSA_OFFSET_MS = 3 * 60 * 60 * 1000;
const QUIET_FROM_HOUR = 23;
const QUIET_TO_HOUR = 9;
const DAY_MS = 24 * 60 * 60 * 1000;
const INVEST_CAP_MS = 8 * 60 * 60 * 1000; // مطابق لـ CAP_HOURS في js/investments.js

function isQuietHour(now) {
  const h = new Date(now + KSA_OFFSET_MS).getUTCHours();
  return h >= QUIET_FROM_HOUR || h < QUIET_TO_HOUR;
}

/**
 * قائمة الإشعارات المرشحة بالأولوية (الأهم أولًا). كل عنصر له مفتاح فريد
 * حتى لا يتكرر نفس الحدث. ctx: { boss, seasonHasClaimable }
 */
function candidates(player, now = Date.now(), ctx = {}) {
  const out = [];
  const idle = now - (Number(player.last_active) || now);

  // 🔬 اكتمل البحث (آخر 12 ساعة)
  const ra = player.researchActive;
  if (ra && Number.isFinite(ra.endsAt) && ra.endsAt <= now && now - ra.endsAt < 12 * 60 * 60 * 1000) {
    out.push({ key: `research:${ra.endsAt}`, title: "🔬 اكتمل بحثك!", body: "خيمة الحكيم أنهت البحث. ادخل وابدأ البحث التالي قبل أن يضيع الوقت." });
  }

  // 🎁 جوائز معلّقة من الزعيم العالمي أو حرب القبائل
  const bp = player.worldBoss?.pending;
  if (bp) out.push({ key: `bosspending:${bp.weekKey}`, title: "🐉 جائزة الزعيم العالمي بانتظارك", body: `حللت في المركز ${bp.rank} في قتال الزعيم. ادخل واستلم جائزتك.` });
  const tp = player.tribeWar?.pending;
  if (tp) out.push({ key: `tribepending:${tp.weekKey}`, title: "⚔️ قبيلتك انتصرت!", body: "انتهى أسبوع حرب القبائل ولك جائزة من القرى التي تحكمها قبيلتك." });

  // 💰 خزنة الاستثمار امتلأت (8 ساعات بلا جمع)
  const inv = player.investments;
  const hasInvest = inv && inv.levels && Object.values(inv.levels).some(l => Number(l) > 0);
  if (hasInvest && Number(inv.lastTs) > 0 && now - inv.lastTs >= INVEST_CAP_MS) {
    out.push({ key: `invest:${dayKey(inv.lastTs + INVEST_CAP_MS)}`, title: "💰 خزنة استثماراتك ممتلئة", body: "استثماراتك توقفت عن الإنتاج حتى تجمع أرباحها. اجمعها الآن." });
  }

  // 🐉 زعيم الأسبوع: ظهر زعيم جديد، أو باقٍ أقل من يوم ولم تستنفد ضرباتك
  const boss = ctx.boss;
  if (boss && !boss.defeated && idle >= 6 * 60 * 60 * 1000) {
    const wk = weekKey(now);
    const endsIn = weekEndsAt(wk) - now;
    if (endsIn <= DAY_MS) {
      out.push({ key: `bossend:${wk}`, title: `${boss.icon} ${boss.name} يوشك أن يهرب!`, body: "أقل من يوم على نهاية الأسبوع. ضرباتك اليومية تنتظرك، وجوائز الترتيب كبيرة." });
    } else if (player.worldBoss?.weekKey !== wk) {
      out.push({ key: `bossnew:${wk}`, title: `${boss.icon} ظهر ${boss.name}!`, body: "زعيم عالمي جديد يهاجم الصحراء. اضربه مع كل اللاعبين واربح جواهر حسب ضررك." });
    }
  }

  // ⚔️ حرب القبائل تنتهي خلال يوم (لأعضاء القبائل)
  if (player.allianceId && idle >= 12 * 60 * 60 * 1000) {
    const wk = weekKey(now);
    if (weekEndsAt(wk) - now <= DAY_MS) {
      out.push({ key: `tribeend:${wk}`, title: "⚔️ حرب القبائل تنتهي الليلة", body: "ساعد قبيلتك على التمسك بالقرى قبل نهاية الأسبوع." });
    }
  }

  // 🎟️ مستوى موسم جديد جاهز للاستلام
  if (ctx.seasonHasClaimable) {
    const sp = player.seasonPass || {};
    out.push({ key: `season:${sp.seasonKey}:${Math.floor((Number(sp.xp) || 0) / 250)}`, title: "🎟️ مكافآت الموسم جاهزة", body: "وصلت لمستوى جديد في تذكرة الموسم. استلم جوائزك قبل نهاية الموسم." });
  }

  // 🎁 الهدية المجانية (كما كانت)
  if (canClaimReward(player)) {
    out.push({ key: `gift:${dayKey(now)}`, title: "🎁 هديتك المجانية جاهزة!", body: "عد الآن واستلمها قبل أن تفوتك مغامرات اليوم في ملك الصحراء!" });
  }

  // 🐪 قافلة التاجر وصلت (مرة يوميًا لمن غاب نصف يوم)
  if (idle >= 12 * 60 * 60 * 1000 && idle <= 7 * DAY_MS) {
    out.push({ key: `caravan:${dayKey(now)}`, title: "🐪 قافلة التاجر وصلت", body: "بضاعة جديدة في السوق: جرعات علاج وأسلحة بأسعار القافلة. تتجدد كل ساعة." });
  }

  // ⚔️ غائب منذ 20 ساعة إلى 7 أيام: تحديات الحرب اليومية تجددت
  if (idle >= 20 * 60 * 60 * 1000 && idle <= 7 * DAY_MS) {
    const ws = player.warSeason;
    const seasonKey = Math.floor(now / (30 * DAY_MS));
    const endsIn = (seasonKey + 1) * 30 * DAY_MS - now;
    if (ws && ws.key === seasonKey && ws.points > 0 && endsIn <= 3 * DAY_MS) {
      out.push({ key: `warseason:${seasonKey}`, title: "🏆 موسم الحرب ينتهي قريبًا!", body: "باقي أقل من 3 أيام. اجمع نقاطك واستلم جوائز المراحل قبل أن يبدأ موسم جديد." });
    } else {
      out.push({ key: `challenges:${dayKey(now)}`, title: "⚔️ تحديات الحرب تجددت", body: "3 تحديات جديدة في الحشد والكهف والاستخراج تنتظرك، ومكافآتها ذهب وجواهر." });
    }
  }
  return out;
}

/**
 * يختار إشعارًا واحدًا للاعب غير المتصل، أو null، ويحترم قواعد عدم الإزعاج.
 * log = player.pushLog: { day, count, lastAt, keys[] }
 */
function pickReminder(player, now = Date.now(), ctx = {}) {
  // لاعب غاب أكثر من أسبوعين: لا نُزعجه
  if (now - (Number(player.last_active) || now) > 14 * DAY_MS) return null;
  if (isQuietHour(now) && !ctx.ignoreQuiet) return null;
  const log = player.pushLog || {};
  const today = dayKey(now);
  const countToday = log.day === today ? (log.count || 0) : 0;
  if (countToday >= MAX_PER_DAY) return null;
  if (now - (Number(log.lastAt) || 0) < MIN_GAP_MS) return null;
  const sent = new Set(Array.isArray(log.keys) ? log.keys : []);
  return candidates(player, now, ctx).find(c => !sent.has(c.key)) || null;
}

function recordSent(player, key, now = Date.now()) {
  const log = player.pushLog && typeof player.pushLog === "object" ? player.pushLog : {};
  const today = dayKey(now);
  if (log.day !== today) { log.day = today; log.count = 0; }
  log.count = (log.count || 0) + 1;
  log.lastAt = now;
  log.keys = [...(Array.isArray(log.keys) ? log.keys : []), key].slice(-30);
  player.pushLog = log;
}

function startReminderPush({ memStore, worldClients, retention, seasonPass, markDirty }) {
  if (!enabled) return () => {};

  const timer = setInterval(() => {
    try {
      const now = Date.now();
      let boss = null;
      try { boss = retention?.worldBoss?.getBoss?.() || null; } catch { boss = null; }
      for (const [username, player] of memStore) {
        if (worldClients.has(username)) continue; // متصل بالفعل، لا داعٍ للإزعاج
        if (!player.pushSubscription) continue;
        const ctx = { boss, seasonHasClaimable: !!seasonPass?.hasClaimable?.(player, now) };
        const msg = pickReminder(player, now, ctx);
        if (!msg) continue;
        recordSent(player, msg.key, now);
        markDirty?.(username);
        sendPush(player.pushSubscription, { title: msg.title, body: msg.body, url: "/", tag: msg.key.split(":")[0] });
      }
    } catch (e) {
      logger.warn({ err: e.message }, "[ReminderPush] scan failed");
    }
  }, CHECK_INTERVAL_MS);

  return () => clearInterval(timer);
}

module.exports = { startReminderPush, pickReminder, candidates, recordSent, isQuietHour, MAX_PER_DAY, MIN_GAP_MS };

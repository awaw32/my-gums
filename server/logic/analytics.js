"use strict";

const logger = require("../logger");

/**
 * server/logic/analytics.js
 * ============================================================================
 * 📊 تحليلات مجهولة الهوية — Anonymous Analytics
 * تسجّل أحداثاً وصفية فقط (نوع الحدث + بيانات رقمية غير مُعرِّفة) لمعرفة أين
 * يترك اللاعبون اللعبة — بلا أي اسم مستخدم أو IP أو مُعرِّف شخصي إطلاقاً.
 * الأحداث تُكتب عبر pino (نفس logger المشترك) بوسم event: منفصل، ليسهل
 * تصفيتها لاحقاً في أي نظام تجميع سجلات دون الحاجة لقاعدة بيانات جديدة.
 * العدّادات تُحفظ يوميًا في globalState (SQLite) فلا تُصفَّر عند إعادة تشغيل الخادم.
 * ============================================================================
 */

const KNOWN_EVENTS = new Set([
  "death_crate_created",
  "caravan_killed",
  "auction_won",
  "ftue_completed",
  "player_registered",
  "guest_registered",
  "invite_joined",
]);

const STORE_KEY = "analytics_counters";

function todayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function createAnalytics({ stateStore = null, storeKey = STORE_KEY, nowFn = Date.now } = {}) {
  const counters = new Map(Array.from(KNOWN_EVENTS, (e) => [e, 0]));
  let day = todayKey(nowFn());

  // استرجاع عدّادات اليوم الحالي بعد إعادة التشغيل (يوم جديد يبدأ من صفر)
  if (stateStore) {
    try {
      const saved = stateStore.get(storeKey);
      if (saved && saved.day === day && saved.counters && typeof saved.counters === "object") {
        for (const e of KNOWN_EVENTS) {
          counters.set(e, Math.max(0, Math.floor(Number(saved.counters[e]) || 0)));
        }
      }
    } catch { /* مخزن غير متاح — نبدأ من صفر */ }
  }

  function rollDayIfNeeded() {
    const today = todayKey(nowFn());
    if (today !== day) {
      day = today;
      for (const e of KNOWN_EVENTS) counters.set(e, 0);
    }
  }

  function persist() {
    if (!stateStore) return;
    try {
      stateStore.set(storeKey, { day, counters: Object.fromEntries(counters) });
    } catch { /* لا نُفشل اللعبة بسبب التحليلات */ }
  }

  function track(eventName, data = {}) {
    if (!KNOWN_EVENTS.has(eventName)) return;
    rollDayIfNeeded();
    counters.set(eventName, (counters.get(eventName) || 0) + 1);
    persist();
    // 🛡️ لا نمرر أي حقل قد يحمل هوية (username/ip/id) — فقط أرقام/نصوص وصفية بسيطة
    const safeData = {};
    for (const [k, v] of Object.entries(data)) {
      if (typeof v === "number" || typeof v === "boolean") safeData[k] = v;
    }
    logger.info({ event: eventName, ...safeData }, "[Analytics]");
  }

  function getCounters() {
    rollDayIfNeeded();
    return Object.fromEntries(counters);
  }

  return { track, getCounters };
}

module.exports = { createAnalytics, KNOWN_EVENTS, STORE_KEY };

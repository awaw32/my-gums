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
 * العدّادات تُحفظ يوميًا في globalState (SQLite) فلا تُصفَّر عند إعادة تشغيل الخادم،
 * وآخر 30 يومًا تبقى في history للمقارنة في /admin/stats.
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
  "login_seen",
]);

const STORE_KEY = "analytics_counters";
const HISTORY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

function todayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function createAnalytics({ stateStore = null, storeKey = STORE_KEY, nowFn = Date.now } = {}) {
  const counters = new Map(Array.from(KNOWN_EVENTS, (e) => [e, 0]));
  let day = todayKey(nowFn());
  let history = {}; // أيام سابقة: "2026-12-25" → { الحدث: العدد }

  function archive(dayKey, values) {
    const row = {};
    for (const e of KNOWN_EVENTS) {
      const n = Math.max(0, Math.floor(Number(values?.[e]) || 0));
      if (n) row[e] = n;
    }
    history[dayKey] = row;
    const oldest = todayKey(nowFn() - (HISTORY_DAYS - 1) * DAY_MS);
    history = Object.fromEntries(Object.entries(history).filter(([k]) => k >= oldest).sort());
  }

  // استرجاع عدّادات اليوم الحالي بعد إعادة التشغيل (يوم جديد يبدأ من صفر)
  if (stateStore) {
    try {
      const saved = stateStore.get(storeKey);
      if (saved?.history && typeof saved.history === "object") history = { ...saved.history };
      if (saved?.day && saved.day !== day) archive(String(saved.day), saved.counters);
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
      archive(day, Object.fromEntries(counters));
      day = today;
      for (const e of KNOWN_EVENTS) counters.set(e, 0);
    }
  }

  function persist() {
    if (!stateStore) return;
    try {
      stateStore.set(storeKey, { day, counters: Object.fromEntries(counters), history });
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

  /** آخر N يومًا (اليوم آخرها): [{ day, counters }] — يوم بلا أحداث يرجع أصفارًا */
  function getDaily(days = 7) {
    rollDayIfNeeded();
    const out = [];
    for (let i = Math.min(days, HISTORY_DAYS) - 1; i >= 0; i--) {
      const key = todayKey(nowFn() - i * DAY_MS);
      const src = key === day ? Object.fromEntries(counters) : history[key] || {};
      out.push({ day: key, counters: Object.fromEntries(Array.from(KNOWN_EVENTS, (e) => [e, src[e] || 0])) });
    }
    return out;
  }

  return { track, getCounters, getDaily };
}

module.exports = { createAnalytics, KNOWN_EVENTS, STORE_KEY };

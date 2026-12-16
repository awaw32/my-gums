"use strict";

/**
 * 📈 مراقبة التشغيل لصاحب اللعبة:
 *  - إحصاءات اللاعبين (النشطون، الجدد، العائدون، توزيع المستويات، المتصلون الآن).
 *  - آخر أخطاء أبلغت عنها أجهزة اللاعبين (/api/logs) مجمّعة حسب الرسالة.
 *  - تنبيه اختياري عبر ALERT_WEBHOOK_URL (Discord/Slack/Telegram عبر وسيط):
 *    عند فشل النسخ الاحتياطي أو تكرار نفس الخطأ كثيرًا. لا يرسل أسماء لاعبين.
 */

const logger = require("../logger");

const DAY = 24 * 60 * 60 * 1000;
const MAX_ERRORS = 60;
const ERROR_SPIKE = 25; // نفس الخطأ 25 مرة خلال 10 دقائق = تنبيه
const ALERT_GAP_MS = 10 * 60 * 1000;

const LEVEL_BUCKETS = [
  [1, 5], [6, 10], [11, 25], [26, 50], [51, 80], [81, Infinity],
];

function num(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/**
 * إحصاءات اللاعبين من سجلات الذاكرة.
 * @param {Iterable<object>} players سجلات اللاعبين
 */
function computePlayerStats(players, { now = Date.now(), online = 0, stored = null } = {}) {
  let total = 0, guests = 0, active24 = 0, active7 = 0, new24 = 0, new7 = 0;
  let cohort = 0, returned = 0, gems = 0;
  const powers = [];
  const buckets = LEVEL_BUCKETS.map(([a, b]) => ({ label: b === Infinity ? `${a}+` : `${a}-${b}`, count: 0 }));
  const top = [];
  for (const p of players) {
    if (!p || typeof p !== "object") continue;
    total++;
    if (p.isGuest) guests++;
    const last = num(p.last_active);
    if (last && now - last < DAY) active24++;
    if (last && now - last < 7 * DAY) active7++;
    const created = num(p.createdAt);
    if (created) {
      if (now - created < DAY) new24++;
      if (now - created < 7 * DAY) new7++;
      // العائدون: سُجّلوا بين يوم و8 أيام مضت، ولعبوا بعد 20 ساعة من التسجيل
      if (now - created >= DAY && now - created < 8 * DAY) {
        cohort++;
        if (last - created >= 20 * 60 * 60 * 1000) returned++;
      }
    }
    const lvl = Math.max(1, Math.floor(num(p.level) || 1));
    const bi = LEVEL_BUCKETS.findIndex(([a, b]) => lvl >= a && lvl <= b);
    if (bi >= 0) buckets[bi].count++;
    gems += num(p.gems);
    const power = num(p.army_power);
    powers.push(power);
    top.push({ name: String(p.username || ""), level: lvl, power, prestige: num(p.prestige?.level ?? p.prestigeLevel) });
  }
  top.sort((a, b) => b.power - a.power);
  return {
    total, stored: stored ?? total, online, guests,
    active24, active7, new24, new7,
    returnRate: cohort ? Math.round((returned / cohort) * 100) : null,
    returnCohort: cohort,
    levels: buckets,
    medianPower: median(powers),
    totalGems: gems,
    top: top.slice(0, 10),
  };
}

function createOpsMonitor({ webhookUrl = () => process.env.ALERT_WEBHOOK_URL || "", fetchImpl = globalThis.fetch } = {}) {
  const errors = []; // [{at, sig, message, type}]
  const lastAlert = new Map();

  function alert(kind, text) {
    const url = String(webhookUrl() || "");
    const now = Date.now();
    if (now - (lastAlert.get(kind) || 0) < ALERT_GAP_MS) return false;
    lastAlert.set(kind, now);
    logger.warn({ kind, text }, "[Ops] alert");
    if (!url || typeof fetchImpl !== "function") return false;
    const content = `⚠️ ملك الصحراء: ${text}`.slice(0, 1800);
    try {
      fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, text: content }),
      }).catch((e) => logger.warn({ err: e.message }, "[Ops] webhook failed"));
    } catch { /* لا نكسر الخادم بسبب التنبيه */ }
    return true;
  }

  /** خطأ من جهاز لاعب (بلا هوية): نحفظ النوع ونصًا قصيرًا فقط */
  function recordClientError(payload, now = Date.now()) {
    const e = payload && typeof payload === "object" ? payload : {};
    const message = String(e.message || e.type || "unknown").replace(/\s+/g, " ").slice(0, 160);
    const type = String(e.type || "error").slice(0, 40);
    const sig = `${type}:${message.slice(0, 80)}`;
    errors.push({ at: now, sig, message, type });
    if (errors.length > MAX_ERRORS) errors.splice(0, errors.length - MAX_ERRORS);
    const recent = errors.filter((x) => x.sig === sig && now - x.at < ALERT_GAP_MS).length;
    if (recent >= ERROR_SPIKE) alert(`err:${sig}`, `خطأ يتكرر عند اللاعبين (${recent} مرة في 10 دقائق): ${message}`);
  }

  /** الأخطاء مجمّعة حسب الرسالة، الأحدث أولًا */
  function errorSummary(now = Date.now()) {
    const groups = new Map();
    for (const e of errors) {
      if (now - e.at > DAY) continue;
      const g = groups.get(e.sig) || { message: e.message, type: e.type, count: 0, lastAt: 0 };
      g.count++;
      g.lastAt = Math.max(g.lastAt, e.at);
      groups.set(e.sig, g);
    }
    return [...groups.values()].sort((a, b) => b.lastAt - a.lastAt).slice(0, 20);
  }

  return { alert, recordClientError, errorSummary };
}

module.exports = { createOpsMonitor, computePlayerStats, LEVEL_BUCKETS };

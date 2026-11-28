"use strict";

const logger = require("../logger");

const MAX_AUDIT_ENTRIES = 1000;
// 🛡️ سقف حجم مخزن منع التكرار: كان ينمو بلا حدّ داخل نافذة الـ10 دقائق
// (كل requestId جديد يضيف مدخلاً)، فيمكن لعميل مزعج نفخ ذاكرة العملية.
const MAX_IDEMPOTENCY_ENTRIES = 50000;
const _auditLog = [];
const _idempotencyStore = new Map(); // `${username}:${requestId}` -> { result, expiresAt }
const DEFAULT_TTL_MS = 10 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of _idempotencyStore) {
    if (now >= entry.expiresAt) {
      _idempotencyStore.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

/**
 * يسجل عملية اقتصادية مهمة مع السبب والوقت واسم اللاعب والفروقات.
 */
function recordEconomyEvent({ username, action, deltas = {}, requestId = null }) {
  const entry = {
    ts: Date.now(),
    username: String(username || "unknown"),
    action: String(action || "unknown"),
    deltas,
    requestId: requestId || null,
  };
  _auditLog.push(entry);
  if (_auditLog.length > MAX_AUDIT_ENTRIES) {
    _auditLog.shift();
  }
  logger.info({ username: entry.username, action: entry.action, deltas: entry.deltas }, "[EconomyAudit]");
  return entry;
}

function getEconomyAuditLog(limit = 50) {
  return _auditLog.slice(-Math.max(1, limit));
}

/**
 * يمنع تكرار تنفيذ نفس الطلب (Idempotency) عبر requestId.
 * يُرجع النتيجة المحفوظة إذا سبق تنفيذ الطلب، أو null إذا كان جديداً.
 */
function getIdempotentResult(username, requestId) {
  if (!requestId || typeof requestId !== "string") return null;
  const key = `${username}:${requestId.slice(0, 128)}`;
  const entry = _idempotencyStore.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    _idempotencyStore.delete(key);
    return null;
  }
  return entry.result;
}

function saveIdempotentResult(username, requestId, result, ttlMs = DEFAULT_TTL_MS) {
  if (!requestId || typeof requestId !== "string") return;
  const key = `${username}:${requestId.slice(0, 128)}`;
  if (!_idempotencyStore.has(key) && _idempotencyStore.size >= MAX_IDEMPOTENCY_ENTRIES) {
    // Map يحفظ ترتيب الإدراج — أول مفتاح هو الأقدم
    const oldest = _idempotencyStore.keys().next().value;
    if (oldest !== undefined) _idempotencyStore.delete(oldest);
  }
  _idempotencyStore.set(key, {
    result,
    expiresAt: Date.now() + ttlMs,
  });
}

module.exports = {
  recordEconomyEvent,
  getEconomyAuditLog,
  getIdempotentResult,
  saveIdempotentResult,
};

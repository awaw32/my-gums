"use strict";

const logger = require("../logger");

const MAX_AUDIT_ENTRIES = 1000;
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

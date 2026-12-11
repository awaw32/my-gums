"use strict";

/**
 * server/db/globalState.js
 * ============================================================================
 * 🌍 حالة عامة مشتركة بين كل اللاعبين (الزعيم العالمي، حرب القبائل الأسبوعية)
 * جدول SQLite شقيق (global_state: مفتاح ← JSON) بنفس نمط databaseHelper.js.
 * في الاختبارات (أو بلا SQLite) تبقى الحالة في الذاكرة فقط.
 * ============================================================================
 */

const logger = require("../logger");

function createMemoryStateStore() {
  const map = new Map();
  return {
    get: (key) => (map.has(key) ? JSON.parse(JSON.stringify(map.get(key))) : null),
    set: (key, value) => { map.set(key, JSON.parse(JSON.stringify(value))); },
    flush: () => {},
  };
}

function createSqliteStateStore(dataDir) {
  const path = require("path");
  const fs = require("fs");
  const Database = require("better-sqlite3");
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.resolve(dataDir, "desert-kingdom.db"));
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS global_state (
      key TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `);
  const cache = new Map();
  for (const row of db.prepare("SELECT key, data FROM global_state").all()) {
    try { cache.set(row.key, JSON.parse(row.data)); } catch { /* سطر تالف يُتجاهل */ }
  }
  const dirty = new Set();
  const upsert = db.prepare("INSERT OR REPLACE INTO global_state (key, data, updated_at) VALUES (?, ?, strftime('%s','now'))");
  const flush = () => {
    if (!dirty.size) return;
    const keys = [...dirty];
    dirty.clear();
    try {
      db.transaction(() => { for (const k of keys) upsert.run(k, JSON.stringify(cache.get(k))); })();
    } catch (e) {
      logger.warn({ err: e.message }, "[GlobalState] flush failed");
      for (const k of keys) dirty.add(k);
    }
  };
  setInterval(flush, 15000).unref?.();
  process.on("SIGTERM", flush);
  process.on("SIGINT", flush);
  return {
    get: (key) => (cache.has(key) ? JSON.parse(JSON.stringify(cache.get(key))) : null),
    set: (key, value) => { cache.set(key, JSON.parse(JSON.stringify(value))); dirty.add(key); },
    flush,
  };
}

let shared = null;
/** المخزن الافتراضي للخادم: SQLite إن توفّر، وإلا الذاكرة */
function getGlobalStateStore() {
  if (shared) return shared;
  if (process.env.VITEST || process.env.NODE_ENV === "test") {
    shared = createMemoryStateStore();
    return shared;
  }
  try {
    shared = createSqliteStateStore(process.env.DATA_DIR || "./data");
  } catch (e) {
    logger.warn({ err: e.message }, "[GlobalState] SQLite unavailable — memory only");
    shared = createMemoryStateStore();
  }
  return shared;
}

module.exports = { getGlobalStateStore, createMemoryStateStore };

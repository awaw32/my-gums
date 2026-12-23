"use strict";

const logger = require("../logger");
const fs = require("fs");
const path = require("path");

// التخزين: SQLite محلية + memStore في الذاكرة (أزيلت طبقة MongoDB: الإنتاج لم يستخدمها قط)

const WEAPON_DEFS = [
  { id: "w1", name: "سيف بدوي",       baseDamage: 4,  damagePerLevel: 3,  range: "melee",  critChance: 0.05, critMultiplier: 1.5, cashPrice: 100,  requireLevel: 1 },
  { id: "w2", name: "قوس طويل",       baseDamage: 6,  damagePerLevel: 4,  range: "ranged", critChance: 0.08, critMultiplier: 1.8, cashPrice: 500,  requireLevel: 3 },
  { id: "w3", name: "رمح حديدي",      baseDamage: 9,  damagePerLevel: 6,  range: "melee",  critChance: 0.10, critMultiplier: 2.0, cashPrice: 2000, requireLevel: 6 },
  { id: "w4", name: "سيف دمشقي",      baseDamage: 13, damagePerLevel: 8,  range: "melee",  critChance: 0.12, critMultiplier: 2.2, cashPrice: 8000, requireLevel: 10 },
  { id: "w5", name: "قوس ناري",       baseDamage: 18, damagePerLevel: 10, range: "ranged", critChance: 0.15, critMultiplier: 2.5, cashPrice: 30000, requireLevel: 15 },
  { id: "w6", name: "فأس معركة",      baseDamage: 24, damagePerLevel: 14, range: "melee",  critChance: 0.18, critMultiplier: 3.0, cashPrice: 90000, requireLevel: 20 },
];

/**
 * 🧠 memStore: اللاعبون في الذاكرة، ومن أُخلي منهم (خامل 30 يومًا) يُقرأ من SQLite
 * تلقائيًا عند أول طلب. كان الإخلاء يحذفه من الذاكرة ولا شيء يعيده: يفشل دخوله،
 * وتسجيل نفس الاسم كان ينشئ حسابًا جديدًا يُكتب فوق بياناته المحفوظة.
 */
class PlayerStore extends Map {
  constructor() {
    super();
    this.loader = null; // (username) => playerData | null
  }
  get(key) {
    let v = super.get(key);
    if (v === undefined && this.loader && typeof key === "string" && key) {
      v = this.loader(key) || undefined;
      if (v !== undefined) super.set(key, v);
    }
    return v;
  }
  has(key) {
    return super.has(key) || this.get(key) !== undefined;
  }
}

const memStore = new PlayerStore();

function getDefaultPlayer(username) {
  return {
    username, cash: 0, gems: 0, gold: 0,
    hammers: 0, scrolls: 0, food: 50,
    army_power: 5000,
    x_position: 1200, y_position: 1200, last_active: 0,
    unitLevel: 1, trainingLevel: 1,
    weapons: [], equippedWeapon: "",
    armyYardLevel: 1, knowledgeLevel: 1, knowledgeType: "economic",
    lastGiftClaimedTimestamp: 0,
    landsState: {},
    xp: 0, level: 1,
    allianceLevel: 0, allianceId: "", upgrades: {},
    oases: [], prestigeLevel: 0,
    achievements: [], dailyLogin: {},
    inventory: {}, events: [], tutorial: {},
    story: {},
    brWins: 0, brKills: 0,
    buildings: {},
    research: {},
    hero: {},
    artifacts: 0, desertGem: 0, water: 0, salt: 0, leather: 0, copper: 0, herbs: 0,
    multiplier: 1,
    researchTree: {},
    completedVillages: [],
    currentChapter: 1,
    loadout: { bagLevel: 0, equippedWeapons: [], equippedItems: [] }, // 🆕 الشنطة (Loadout)
    legendaryItems: [],
    lastFoodDecayCheck: 0,
    isNewPlayer: true,
    cosmetics: { swordSkin: "", camelSkin: "", titleColor: "", owned: [] },
    seasonPass: { seasonKey: 0, premiumUnlocked: false },
    tokenVersion: 1,
    saveVersion: 0,
    updatedAt: 0,
    lastOfflineClaimAt: 0,
  };
}

function ensureMinPower(playerData) {
  if (!playerData.army_power || playerData.army_power < 5000) {
    playerData.army_power = 5000;
  }
  return playerData;
}

// ═══════════════════════════════════════════════════════════════════
//  SQLite — التخزين الدائم الوحيد
// ═══════════════════════════════════════════════════════════════════
let sqliteDb = null;
let sqliteAvailable = false;
const DATA_DIR = process.env.DATA_DIR || "./data";

// متغيرات عامة للـ dirty tracking — معرفة خارج الـ try عشان savePlayer يقدر يناديها
let _dirtyUsernames = null;
let markDirty = (_username) => {};      // no-op افتراضي
let flushToSQLite = (_username) => {};  // no-op افتراضي
let flushOnShutdown = () => {};         // no-op افتراضي

try {
  const path = require("path");
  const fs = require("fs");
  const dbPath = path.resolve(DATA_DIR, "desert-kingdom.db");

  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  const Database = require("better-sqlite3");
  sqliteDb = new Database(dbPath);
  sqliteDb.pragma("journal_mode = WAL");
  sqliteDb.pragma("synchronous = NORMAL");
  sqliteDb.pragma("busy_timeout = 5000");
  sqliteDb.pragma("foreign_keys = ON");

  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS players (
      username TEXT PRIMARY KEY NOT NULL,
      data TEXT NOT NULL,
      last_active INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
    )
  `);

  sqliteDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_players_active ON players(last_active)
  `);

  sqliteAvailable = true;

  // تحميل جميع اللاعبين من SQLite إلى الذاكرة عند بدء التشغيل
  const rows = sqliteDb.prepare("SELECT username, data, last_active FROM players").all();
  for (const row of rows) {
    try {
      const playerData = JSON.parse(row.data);
      playerData.last_active = row.last_active;
      memStore.set(row.username, playerData);
    } catch (e) {
      logger.warn({ err: e.message, username: row.username }, "Failed to read player from SQLite");
    }
  }
  logger.info({ count: rows.length }, "Loaded players from SQLite");
  const _loadOneStmt = sqliteDb.prepare("SELECT data, last_active FROM players WHERE username = ?");
  memStore.loader = (username) => {
    try {
      const row = _loadOneStmt.get(username);
      if (!row) return null;
      const playerData = JSON.parse(row.data);
      playerData.last_active = row.last_active;
      return playerData;
    } catch (e) {
      logger.warn({ err: e.message, username }, "Failed to reload evicted player from SQLite");
      return null;
    }
  };

  // حفظ دوري للبيانات المتسخة كل 30 ثانية
  _dirtyUsernames = new Set();

  const _flushDirtyInterval = setInterval(() => {
    if (!_dirtyUsernames || _dirtyUsernames.size === 0) return;
    const usernames = Array.from(_dirtyUsernames);
    _dirtyUsernames.clear();
    const stmt = sqliteDb.prepare(
      "INSERT OR REPLACE INTO players (username, data, last_active, updated_at) VALUES (?, ?, ?, strftime('%s','now'))"
    );
    const saveMany = sqliteDb.transaction((entries) => {
      for (const [uname, data, lastActive] of entries) {
        stmt.run(uname, data, lastActive);
      }
    });
    try {
      const entries = [];
      for (const uname of usernames) {
        const player = memStore.get(uname);
        if (player) {
          entries.push([uname, JSON.stringify(player), player.last_active || Date.now()]);
        }
      }
      if (entries.length > 0) saveMany(entries);
    } catch (e) {
      logger.warn({ err: e.message }, "SQLite periodic save error");
    }
  }, 30000);

  // 🧹 فحص دوري كل ساعة لإخلاء اللاعبين الخاملين جداً (30 يوماً+) من الذاكرة
  // — بياناتهم محفوظة بالفعل في SQLite، تعود عند أي طلب لاحق عبر loadPlayer
  const _evictionInterval = setInterval(() => {
    try {
      const evicted = evictInactivePlayers(memStore, _dirtyUsernames);
      if (evicted > 0) logger.info({ evicted }, "Evicted inactive players from memStore");
    } catch (e) {
      logger.warn({ err: e.message }, "memStore eviction sweep error");
    }
  }, 60 * 60 * 1000);

  // 💾 نسخ احتياطي يومي لقاعدة SQLite (فوراً عند الإقلاع، ثم كل 24 ساعة)
  // 🧪 مُعطَّل تحت الاختبارات (VITEST/NODE_ENV=test) — كل ملف اختبار يستورد
  // هذا الموديول يفتح ./data الحقيقية، وبلا هذا الشرط كل تشغيلة npm test
  // كانت ستنشئ ملفات نسخ احتياطية فعلية على القرص كأثر جانبي غير مقصود.
  if (!process.env.VITEST && process.env.NODE_ENV !== "test") {
    // نسخة واحدة كل ~23 ساعة على الأكثر: فحص عند الإقلاع ثم كل ساعة.
    // كان كل إقلاع ينشئ نسخة جديدة فتتراكم النسخ مع تكرار إعادة تشغيل PM2،
    // وكانت النسخة عند الإقلاع تفشل صامتةً لأن backupStatus يُعرَّف أسفل الملف.
    const ensureBackup = () => {
      try {
        const newest = getBackupStatus().files[0];
        if (newest && Date.now() - newest.at < BACKUP_MIN_INTERVAL_MS) {
          if (!backupStatus.lastAt) {
            // إعادة تشغيل: نعرض حالة أحدث نسخة موجودة بدل "pending"
            try {
              const v = verifyBackup(path.join(DATA_DIR, "backups", newest.name));
              backupStatus.lastAt = newest.at;
              backupStatus.lastOk = v.ok;
              backupStatus.lastError = v.ok ? "" : `backup_check_failed: ${v.check}`;
              backupStatus.lastPlayers = v.players;
              backupStatus.lastSize = newest.size;
            } catch (e) {
              backupStatus.lastOk = false;
              backupStatus.lastError = String(e?.message || e).slice(0, 200);
            }
          }
          return;
        }
      } catch { /* نتجاوز فحص الملفات ونكمل بالنسخ */ }
      runBackupNow().catch((e) => {
        // أخطاء ما قبل try داخل runBackupNow (مثل sqlite_unavailable) كانت تُبتلع بصمت
        logger.warn({ err: e?.message || String(e) }, "SQLite backup failed before start");
      });
    };
    setImmediate(ensureBackup);
    setInterval(ensureBackup, 60 * 60 * 1000);
  }

  // ── حفظ البيانات المتسخة عند إيقاف السيرفر ──
  flushOnShutdown = () => {
    if (!_dirtyUsernames || _dirtyUsernames.size === 0) return;
    const stmt = sqliteDb.prepare(
      "INSERT OR REPLACE INTO players (username, data, last_active, updated_at) VALUES (?, ?, ?, strftime('%s','now'))"
    );
    for (const uname of _dirtyUsernames) {
      const player = memStore.get(uname);
      if (player) {
        try { stmt.run(uname, JSON.stringify(player), player.last_active || Date.now()); } catch {}
      }
    }
    _dirtyUsernames.clear();
  };

  process.on("SIGTERM", flushOnShutdown);
  process.on("SIGINT", flushOnShutdown);

  // تعيين دوال markDirty و flushToSQLite الفعلية
  markDirty = (username) => {
    if (username && _dirtyUsernames) _dirtyUsernames.add(username);
  };

  flushToSQLite = (username) => {
    if (!sqliteAvailable || !username) return;
    const player = memStore.get(username);
    if (!player) return;
    try {
      sqliteDb.prepare(
        "INSERT OR REPLACE INTO players (username, data, last_active, updated_at) VALUES (?, ?, ?, strftime('%s','now'))"
      ).run(username, JSON.stringify(player), player.last_active || Date.now());
      if (_dirtyUsernames) _dirtyUsernames.delete(username);
    } catch (e) {
      logger.warn({ err: e.message, username }, "SQLite immediate save failed");
    }
  };
} catch (e) {
  logger.warn({ err: e.message }, "SQLite unavailable — running without persistent storage");
  // markDirty و flushToSQLite تبقى no-op (معرفة في الأعلى)
}

// ═══════════════════════════════════════════════════════════════════
//  🧹 إخلاء ذاكرة اللاعبين غير النشطين من memStore
//  memStore ينمو دون حد أقصى طوال عمر العملية — كل لاعب سجّل دخوله ولو مرة
//  واحدة يبقى في الذاكرة للأبد. بيانات كل لاعب موجودة أيضاً بشكل دائم في
//  SQLite، فحذفها من الذاكرة فقط لا يفقد شيئاً — تُعاد
//  قراءتها تلقائياً من القرص عند أي طلب لاحق (loadPlayer/getDefaultPlayer
//  fallback). نشترط عدم الحذف إلا بعد التأكد أن البيانات مكتوبة فعلاً على
//  القرص (غير موجودة في _dirtyUsernames) لتفادي أي فقدان بيانات، ونشترط عتبة
//  خمول طويلة جداً (30 يوماً افتراضياً) لأن last_active يتجدد تلقائياً مع كل
//  حفظة أثناء اللعب الفعلي — لاعب متصل حقيقةً لا يمكن أن يصل لهذه العتبة.
// ═══════════════════════════════════════════════════════════════════
const INACTIVE_EVICTION_MS = 30 * 24 * 60 * 60 * 1000; // 30 يوماً

function evictInactivePlayers(store, dirtyUsernames, now = Date.now(), maxAgeMs = INACTIVE_EVICTION_MS) {
  let evicted = 0;
  for (const [username, player] of store) {
    if (dirtyUsernames && dirtyUsernames.has(username)) continue; // لم تُحفَظ بعد — لا تُحذف
    const lastActive = player && player.last_active;
    if (!lastActive) continue; // لاعب جديد بلا last_active — لا نفترض خموله
    if (now - lastActive < maxAgeMs) continue;
    store.delete(username);
    evicted++;
  }
  return evicted;
}

// ═══════════════════════════════════════════════════════════════════
//  💾 نسخ احتياطي دوري لقاعدة SQLite
//  desert-kingdom.db هي المصدر الوحيد للبيانات الدائمة
//  بلا نسخ احتياطي، أي تلف في ملف القرص الوحيد (قرص فاسد، خطأ بشري، حذف
//  عرضي) يعني فقدان كامل ونهائي لكل بيانات كل اللاعبين. نستخدم واجهة backup()
//  الرسمية لـ better-sqlite3 (نسخ متسق حتى أثناء كتابة متزامنة، بلا قفل).
// ═══════════════════════════════════════════════════════════════════
const BACKUP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // الاحتفاظ بأسبوع من النسخ
const BACKUP_MIN_INTERVAL_MS = 23 * 60 * 60 * 1000; // لا نسخة جديدة إن كانت الأحدث أقل من 23 ساعة

function pruneOldBackups(fs, path, backupDir, now = Date.now(), maxAgeMs = BACKUP_RETENTION_MS) {
  let removed = 0;
  let files;
  try {
    files = fs.readdirSync(backupDir);
  } catch {
    return 0;
  }
  for (const file of files) {
    if (!file.startsWith("desert-kingdom-") || !file.endsWith(".db")) continue;
    const fullPath = path.join(backupDir, file);
    try {
      const stat = fs.statSync(fullPath);
      if (now - stat.mtimeMs > maxAgeMs) {
        fs.unlinkSync(fullPath);
        removed++;
      }
    } catch {
      // تجاهل ملفاً واحداً فاشلاً ولا نوقف التنظيف عن بقية الملفات
    }
  }
  return removed;
}

async function backupDatabase(db, fs, path, dataDir) {
  const backupDir = path.join(dataDir, "backups");
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = path.join(backupDir, `desert-kingdom-${stamp}.db`);
  await db.backup(backupPath);
  const removed = pruneOldBackups(fs, path, backupDir);
  return { backupPath, removed };
}

/** يفتح النسخة للقراءة ويتأكد أنها سليمة وفيها اللاعبون */
function verifyBackup(backupPath) {
  const Database = require("better-sqlite3");
  const db = new Database(backupPath, { readonly: true, fileMustExist: true });
  try {
    const check = db.prepare("PRAGMA quick_check").pluck().get();
    const players = db.prepare("SELECT COUNT(*) FROM players").pluck().get();
    return { ok: check === "ok", check, players };
  } finally {
    db.close();
  }
}

// 📋 حالة آخر نسخة (تعرضها صفحة /admin/stats وحقل backup في /health)
const backupStatus = { lastAt: 0, lastOk: null, lastError: "", lastPlayers: 0, lastSize: 0, offsiteLastAt: 0, offsiteLastOk: null, offsiteLastError: "" };
let _onBackupFailed = null;

/** نسخة الآن + تحقق من سلامتها. يرمي عند الفشل بعد تسجيله */
async function runBackupNow() {
  if (!sqliteAvailable || !sqliteDb) throw new Error("sqlite_unavailable");
  backupStatus.lastAt = Date.now();
  try {
    const { backupPath, removed } = await backupDatabase(sqliteDb, fs, path, DATA_DIR);
    const v = verifyBackup(backupPath);
    if (!v.ok) throw new Error(`backup_check_failed: ${v.check}`);
    backupStatus.lastOk = true;
    backupStatus.lastError = "";
    backupStatus.lastPlayers = v.players;
    try { backupStatus.lastSize = fs.statSync(backupPath).size; } catch { backupStatus.lastSize = 0; }
    logger.info({ backupPath, removedOld: removed, players: v.players }, "SQLite backup completed");
    // ☁️ نسخة خارج الخادم (اختيارية): فشلها لا يُلغي نجاح النسخة المحلية
    try {
      const offsite = require("../logic/offsiteBackup");
      if (offsite.isConfigured()) {
        backupStatus.offsiteLastAt = Date.now();
        const up = await offsite.uploadBackup(backupPath);
        backupStatus.offsiteLastOk = true;
        backupStatus.offsiteLastError = "";
        logger.info({ bucket: up.bucket, key: up.key, size: up.size }, "Offsite backup uploaded");
      }
    } catch (e) {
      backupStatus.offsiteLastAt = Date.now();
      backupStatus.offsiteLastOk = false;
      backupStatus.offsiteLastError = String(e?.message || e).slice(0, 200);
      logger.warn({ err: backupStatus.offsiteLastError }, "Offsite backup failed");
    }
    return { backupPath: path.basename(backupPath), players: v.players, size: backupStatus.lastSize };
  } catch (e) {
    backupStatus.lastOk = false;
    backupStatus.lastError = String(e?.message || e).slice(0, 200);
    logger.warn({ err: backupStatus.lastError }, "SQLite backup failed");
    try { _onBackupFailed?.(backupStatus.lastError); } catch { /* التنبيه اختياري */ }
    throw e;
  }
}

/** قائمة النسخ الموجودة (الأحدث أولًا) مع حالة آخر نسخة */
function getBackupStatus() {
  const dir = path.join(DATA_DIR, "backups");
  let files = [];
  try {
    files = fs.readdirSync(dir)
      .filter((f) => f.startsWith("desert-kingdom-") && f.endsWith(".db"))
      .map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return { name: f, size: st.size, at: st.mtimeMs };
      })
      .sort((a, b) => b.at - a.at);
  } catch { /* لا مجلد بعد */ }
  return { ...backupStatus, files };
}

function onBackupFailed(fn) { _onBackupFailed = typeof fn === "function" ? fn : null; }

/** عدد كل اللاعبين في SQLite (الذاكرة لا تحمل من غاب 30 يومًا) */
function countStoredPlayers() {
  if (!sqliteAvailable || !sqliteDb) return memStore.size;
  try { return sqliteDb.prepare("SELECT COUNT(*) FROM players").pluck().get(); } catch { return memStore.size; }
}

// ═══════════════════════════════════════════════════════════════════
//  دوال الحفظ والتحميل الأساسية
// ═══════════════════════════════════════════════════════════════════

async function savePlayer(username, data) {
  const existing = memStore.get(username) || getDefaultPlayer(username);
  // 🛡️ last_active: 0 صراحة (حساب جديد لم يُسجَّل له أي نشاط بعد) يجب أن
  // يبقى 0 — وليس Date.now() — لأن validateResourceDelta تتخطّى التحقق
  // بالكامل لأول حفظ فقط عندما تكون last_active المخزَّنة صفراً (falsy).
  const lastActive = data.last_active === 0 ? 0 : (data.last_active || Date.now());
  const merged = { ...existing, ...data, last_active: lastActive };
  memStore.set(username, merged);
  markDirty(username);
}

async function loadPlayer(username) {
  return ensureMinPower(memStore.get(username) || getDefaultPlayer(username));
}

async function listPlayers() {
  return Array.from(memStore.values());
}

async function getLeaderboard(sortBy = "power") {
  const sortField = sortBy === "kills" ? "kills" : sortBy === "level" ? "level" : sortBy === "oases" ? "oases" : "army_power";
  return Array.from(memStore.values())
    .sort((a, b) => (b[sortField] || 0) - (a[sortField] || 0))
    .slice(0, 50)
    .map(p => ({ username: p.username, [sortField === 'army_power' ? 'power' : sortField]: p[sortField] || 0 }));
}

// ═══════════════════════════════════════════════════════════════════
//  التصدير — دائماً في نهاية الملف
// ═══════════════════════════════════════════════════════════════════
module.exports = {
  memStore,
  PlayerStore,
  getDefaultPlayer,
  savePlayer,
  loadPlayer,
  listPlayers,
  getLeaderboard,
  WEAPON_DEFS,
  ensureMinPower,
  sqliteAvailable,
  getSqliteDb: () => sqliteDb,
  markDirty,
  flushToSQLite,
  flushOnShutdown,
  evictInactivePlayers,
  INACTIVE_EVICTION_MS,
  pruneOldBackups,
  backupDatabase,
  verifyBackup,
  runBackupNow,
  getBackupStatus,
  onBackupFailed,
  countStoredPlayers,
  BACKUP_RETENTION_MS,
};

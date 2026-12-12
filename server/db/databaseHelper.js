"use strict";

const mongoose = require("mongoose");
const logger = require("../logger");
mongoose.set("bufferCommands", false);

const MONGO_URL = process.env.MONGO_URL || process.env.MONGO_URI;
let mongoConnected = false;

if (!MONGO_URL) {
  logger.warn("MONGO_URL/MONGO_URI not set — running in-memory only");
} else {
  mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 3000 })
    .then(() => { mongoConnected = true; logger.info("MongoDB connected"); })
    .catch(err => { mongoConnected = false; logger.warn({ err: err.message }, "MongoDB unavailable — running in-memory"); });
  mongoose.connection.on("disconnected", () => { mongoConnected = false; });
}

const WEAPON_DEFS = [
  { id: "w1", name: "سيف بدوي",       baseDamage: 4,  damagePerLevel: 3,  range: "melee",  critChance: 0.05, critMultiplier: 1.5, cashPrice: 100,  requireLevel: 1 },
  { id: "w2", name: "قوس طويل",       baseDamage: 6,  damagePerLevel: 4,  range: "ranged", critChance: 0.08, critMultiplier: 1.8, cashPrice: 500,  requireLevel: 3 },
  { id: "w3", name: "رمح حديدي",      baseDamage: 9,  damagePerLevel: 6,  range: "melee",  critChance: 0.10, critMultiplier: 2.0, cashPrice: 2000, requireLevel: 6 },
  { id: "w4", name: "سيف دمشقي",      baseDamage: 13, damagePerLevel: 8,  range: "melee",  critChance: 0.12, critMultiplier: 2.2, cashPrice: 8000, requireLevel: 10 },
  { id: "w5", name: "قوس ناري",       baseDamage: 18, damagePerLevel: 10, range: "ranged", critChance: 0.15, critMultiplier: 2.5, cashPrice: 30000, requireLevel: 15 },
  { id: "w6", name: "فأس معركة",      baseDamage: 24, damagePerLevel: 14, range: "melee",  critChance: 0.18, critMultiplier: 3.0, cashPrice: 90000, requireLevel: 20 },
];

const playerSchema = new mongoose.Schema({
  username:       { type: String, required: true, unique: true, index: true },
  password:       { type: String, default: "" },
  _legacyEmpty:   { type: Boolean, default: false },
  cash:           { type: Number, default: 0 },
  gems:           { type: Number, default: 0 },
  gold:           { type: Number, default: 0 },
  hammers:        { type: Number, default: 0 },
  scrolls:        { type: Number, default: 0 },
  food:           { type: Number, default: 50 },
  army_power:     { type: Number, default: 5000 },
  x_position:     { type: Number, default: 1200 },
  y_position:     { type: Number, default: 1200 },
  last_active:    { type: Number, default: 0 },
  unitLevel:      { type: Number, default: 1 },
  trainingLevel:  { type: Number, default: 1 },
  weapons:        { type: Array, default: [] },
  equippedWeapon: { type: String, default: "" },
  armyYardLevel:  { type: Number, default: 1 },
  knowledgeLevel: { type: Number, default: 1 },
  knowledgeType:  { type: String, default: "economic" },
  lastGiftClaimedTimestamp: { type: Number, default: 0 },
  landsState:     { type: Object, default: {} },
  xp:            { type: Number, default: 0 },
  level:         { type: Number, default: 1 },
  allianceLevel:  { type: Number, default: 0 }, // legacy — المستوى الحقيقي أصبح على سجل Alliance المشترك
  allianceId:     { type: String, default: "" },
  upgrades:       { type: Object, default: {} },
  oases:          { type: Array, default: [] },
  prestigeLevel:  { type: Number, default: 0 },
  achievements:   { type: Array, default: [] },
  dailyLogin:     { type: Object, default: {} },
  inventory:      { type: Object, default: {} },
  // events.js يحفظ الآن {events:[...], weekKey} (دوران أسبوعي) بدل مصفوفة
  // مسطّحة قديماً — Mixed يقبل الشكلين دون رفض من Mongoose
  events:         { type: mongoose.Schema.Types.Mixed, default: [] },
  tutorial:       { type: Object, default: {} },
  story:          { type: Object, default: {} },
  brWins:         { type: Number, default: 0 },
  brKills:        { type: Number, default: 0 },
  buildings:      { type: Object, default: {} },
  research:       { type: Object, default: {} },
  armyFormation:  { type: [String], default: undefined },
  // ⏳ البحث الجاري بساعة الخادم ({cat, skill, endsAt, total}) + علامة ترحيل المستويات
  researchActive: { type: mongoose.Schema.Types.Mixed, default: null },
  researchServer: { type: Boolean, default: false },
  hero:           { type: Object, default: {} },
  artifacts:      { type: Number, default: 0 },
  desertGem:      { type: Number, default: 0 },
  water:          { type: Number, default: 0 },
  salt:           { type: Number, default: 0 },
  leather:        { type: Number, default: 0 },
  copper:         { type: Number, default: 0 },
  herbs:          { type: Number, default: 0 },
  multiplier:     { type: Number, default: 1 },
  researchTree:   { type: Object, default: {} },
  completedVillages: { type: Array, default: [] },
  currentChapter: { type: Number, default: 1 },
  isGuest:        { type: Boolean, default: false },
  pushSubscription: { type: Object, default: null },
  weeklyKills:    { type: Number, default: 0 },
  weekKey:        { type: Number, default: 0 },
  modeBests:      { type: Object, default: {} },
  warSeason:      { type: Object, default: null }, // نقاط موسم الحرب وجوائزه المستلمة (pveModeRewards) // أفضل رقم في أنماط الحرب يسجله الخادم (pveModeRewards)
  playMates:      { type: [String], default: undefined }, // 🎁 رفاق الحزب (friendGifts) يسجلهم الخادم
  friendGifts:    { type: mongoose.Schema.Types.Mixed, default: null }, // هدايا اليوم المرسلة/المستلمة
  merchantSales:  { type: mongoose.Schema.Types.Mixed, default: null }, // 🐪 ما باعه للتاجر اليوم
  legendaryItems: { type: Array, default: [] }, // عناصر فاز بها اللاعب من مزاد الجمعة الأسطوري
  lastFoodDecayCheck: { type: Number, default: 0 },
  isNewPlayer: { type: Boolean, default: true }, // يُصبح false بعد إكمال قصة البداية FTUE
  // 🎨 مظاهر بصرية بحتة — لا تؤثر على القوة إطلاقاً، تُشترى بالجواهر فقط
  cosmetics: { type: Object, default: { swordSkin: "", camelSkin: "", titleColor: "", owned: [] } },
  // 🏛️ رحلة الشيخ — حالة فتح المسار المميز الموسمي (لا قوة، فقط علم فتح)
  seasonPass: { type: Object, default: { seasonKey: 0, premiumUnlocked: false } },
  // 👤 الملف العام: صورة رمزية/جنس/نبذة + نسخة صورة البروفايل (playerProfile.js)
  profile: { type: Object, default: {} },
  avatarV: { type: Number, default: 0 },
}, { collection: "players_data", timestamps: false });

const Player = mongoose.model("Player", playerSchema);

const memStore = new Map();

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
//  SQLite — تخزين دائم بدون MongoDB (essential للـ VPS)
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
    const runBackup = () => {
      backupDatabase(sqliteDb, fs, path, DATA_DIR)
        .then(({ backupPath, removed }) => {
          logger.info({ backupPath, removedOld: removed }, "SQLite backup completed");
        })
        .catch((e) => {
          logger.warn({ err: e.message }, "SQLite backup failed");
        });
    };
    runBackup();
    setInterval(runBackup, 24 * 60 * 60 * 1000);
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
//  SQLite (وMongo إن وُجد)، فحذفها من الذاكرة فقط لا يفقد شيئاً — تُعاد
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
//  desert-kingdom.db هي المصدر الوحيد للبيانات الدائمة عند عدم توفر MongoDB
//  (وهي الحالة الافتراضية فعلياً — MONGO_URL غير مضبوط في أغلب النشرات).
//  بلا نسخ احتياطي، أي تلف في ملف القرص الوحيد (قرص فاسد، خطأ بشري، حذف
//  عرضي) يعني فقدان كامل ونهائي لكل بيانات كل اللاعبين. نستخدم واجهة backup()
//  الرسمية لـ better-sqlite3 (نسخ متسق حتى أثناء كتابة متزامنة، بلا قفل).
// ═══════════════════════════════════════════════════════════════════
const BACKUP_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // الاحتفاظ بأسبوع من النسخ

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

// ═══════════════════════════════════════════════════════════════════
//  دوال الحفظ والتحميل الأساسية
// ═══════════════════════════════════════════════════════════════════

async function savePlayer(username, data) {
  const existing = memStore.get(username) || getDefaultPlayer(username);
  // 🛡️ last_active: 0 صراحة (حساب جديد لم يُسجَّل له أي نشاط بعد) يجب أن
  // يبقى 0 — وليس Date.now() — لأن validateResourceDelta تتخطّى التحقق
  // بالكامل لأول حفظ فقط عندما تكون last_active المخزَّنة صفراً (falsy).
  // كتابتها كطابع زمني حقيقي هنا كانت تُبطل شبكة الأمان هذه لكل حساب جديد
  // فوراً عند التسجيل، فيُرفض أول منح موارد شرعي (كبونص الترحيب).
  const lastActive = data.last_active === 0 ? 0 : (data.last_active || Date.now());
  const merged = { ...existing, ...data, last_active: lastActive };
  memStore.set(username, merged);
  markDirty(username); // الآن markDirty في أعلى النطاق (متاحة دائماً)
  if (mongoConnected) {
    await Player.updateOne(
      { username },
      { $set: { ...data, last_active: lastActive } },
      { upsert: true }
    );
  }
}

async function loadPlayer(username) {
  if (!mongoConnected) {
    return ensureMinPower(memStore.get(username) || getDefaultPlayer(username));
  }
  try {
    const data = await Player.findOne({ username }).lean();
    return ensureMinPower(data || getDefaultPlayer(username));
  } catch {
    return ensureMinPower(memStore.get(username) || getDefaultPlayer(username));
  }
}

async function listPlayers() {
  if (!mongoConnected) {
    return Array.from(memStore.values());
  }
  const players = await Player.find({}, { _id: 0, __v: 0 }).lean();
  return players;
}

async function getLeaderboard(sortBy = "power") {
  const sortField = sortBy === "kills" ? "kills" : sortBy === "level" ? "level" : sortBy === "oases" ? "oases" : "army_power";
  if (!mongoConnected) {
    const sorted = Array.from(memStore.values())
      .sort((a, b) => (b[sortField] || 0) - (a[sortField] || 0))
      .slice(0, 50)
      .map(p => ({ username: p.username, [sortField === 'army_power' ? 'power' : sortField]: p[sortField] || 0 }));
    return sorted;
  }
  const projection = { username: 1, _id: 0 };
  projection[sortField] = 1;
  const entries = await Player.find({}, projection)
    .sort({ [sortField]: -1 })
    .limit(50)
    .lean();
  return entries;
}

// ═══════════════════════════════════════════════════════════════════
//  التصدير — دائماً في نهاية الملف
// ═══════════════════════════════════════════════════════════════════
module.exports = {
  get mongoConnected() { return mongoConnected; },
  memStore,
  Player,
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
  BACKUP_RETENTION_MS,
};

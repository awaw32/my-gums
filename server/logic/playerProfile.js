"use strict";

/**
 * server/logic/playerProfile.js
 * ============================================================================
 * 👤 ملف اللاعب العام + صورة البروفايل
 *
 *  - GET  /api/profile/:name          → ملف عام (يراه أي لاعب): الاسم، المستوى،
 *                                       القوة، المرتبة، القتلات، الإنجازات، القبيلة...
 *  - GET  /api/avatar/:name           → صورة البروفايل (إن رفعها اللاعب)
 *  - POST /api/players/:name/avatar   → رفع صورة {image:"data:image/...;base64,..."}
 *                                       أو حذفها {remove:true} — صاحب الحساب فقط
 *  - POST /api/players/:name/profile  → {avatarEmoji, gender, bio} — صاحب الحساب فقط
 *
 * 🛡️ الأمان:
 *  - العميل يقص الصورة ويصغّرها إلى 256×256 ويعيد ترميزها (فتُحذف بيانات EXIF).
 *  - الخادم لا يثق بذلك: يفحص البصمة (JPEG/PNG/WebP فقط)، والحجم (≤ 150KB)،
 *    والأبعاد من ترويسة الملف (32..512)، ويرفض الصور المتحركة.
 *  - تُخدم الصورة بنوعها الحقيقي + nosniff + CSP sandbox، فلا تُنفَّذ كصفحة.
 *  - تُحفظ في جدول SQLite مستقل (يدخل في النسخ الاحتياطي اليومي)، لا في القرص العام.
 *  - حد معدّل: 6 رفعات لكل لاعب كل 10 دقائق.
 * ============================================================================
 */

const crypto = require("crypto");
const { filterChatMessage } = require("./textFilter");
const { COSMETIC_ITEMS } = require("./cosmetics-shop");

const AVATAR_MAX_BYTES = 150 * 1024;
const AVATAR_MIN_DIM = 32;
const AVATAR_MAX_DIM = 512;
const BIO_MAX = 60;
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
const UPLOAD_MAX_PER_WINDOW = 6;
// 🚩 بلاغات الصور المسيئة
const REPORTS_TO_HIDE = 3;                 // بلاغات من 3 لاعبين مختلفين ← تُخفى الصورة حتى المراجعة
const REPORT_WINDOW_MS = 60 * 60 * 1000;
const REPORT_MAX_PER_WINDOW = 10;          // حد بلاغات اللاعب الواحد في الساعة
const AVATAR_BAN_MS = 3 * 24 * 60 * 60 * 1000; // بعد حذف صورة مسيئة: لا رفع صور 3 أيام

// 🧑‍🎤 الصور الرمزية المسموحة — مطابقة لـ js/ui/player-profile.js (اختبار تطابق)
const AVATAR_EMOJIS = [
  "🧙", "🧔", "🤴", "🥷", "⚔️", "🛡️", "🐪", "🦅",
  "🧕", "👸", "🧙‍♀️", "🏹", "✨", "👑", "🌙", "💎",
];
const GENDERS = new Set(["male", "female"]);

/* ───────────────────────── فحص الصورة ───────────────────────── */

/**
 * يتعرف على نوع الصورة وأبعادها من ترويستها فقط.
 * @param {Buffer} buf
 * @returns {{ok:true, mime:string, width:number, height:number} | {ok:false, reason:string}}
 */
function inspectImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) return { ok: false, reason: "too_small" };
  if (buf.length > AVATAR_MAX_BYTES) return { ok: false, reason: "too_large" };

  let mime = null;
  let width = 0;
  let height = 0;

  // PNG
  if (buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) {
    if (buf.toString("ascii", 12, 16) !== "IHDR") return { ok: false, reason: "bad_png" };
    mime = "image/png";
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
    if (buf.includes(Buffer.from("acTL"))) return { ok: false, reason: "animated" };
  } else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    // JPEG: ابحث عن مقطع SOFn
    mime = "image/jpeg";
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0xff) { i += marker === 0xff ? 1 : 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) {
        height = buf.readUInt16BE(i + 5);
        width = buf.readUInt16BE(i + 7);
        break;
      }
      if (marker === 0xda || len < 2) break; // بداية البيانات بلا SOF → غير صالح
      i += 2 + len;
    }
  } else if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    mime = "image/webp";
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8 ") {
      width = buf.readUInt16LE(26) & 0x3fff;
      height = buf.readUInt16LE(28) & 0x3fff;
    } else if (chunk === "VP8L") {
      const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24];
      width = 1 + (((b1 & 0x3f) << 8) | b0);
      height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    } else if (chunk === "VP8X") {
      if (buf[20] & 0x02) return { ok: false, reason: "animated" };
      width = 1 + buf.readUIntLE(24, 3);
      height = 1 + buf.readUIntLE(27, 3);
    } else {
      return { ok: false, reason: "bad_webp" };
    }
  } else {
    return { ok: false, reason: "unsupported_type" };
  }

  if (!width || !height) return { ok: false, reason: "no_dimensions" };
  if (width < AVATAR_MIN_DIM || height < AVATAR_MIN_DIM || width > AVATAR_MAX_DIM || height > AVATAR_MAX_DIM) {
    return { ok: false, reason: "bad_dimensions" };
  }
  return { ok: true, mime, width, height };
}

/** يفك data URL أو base64 خام إلى Buffer (بلا ثقة في النوع المعلن) */
function decodeImagePayload(image) {
  if (typeof image !== "string" || image.length > Math.ceil(AVATAR_MAX_BYTES * 1.4) + 64) return null;
  const m = image.match(/^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  const b64 = m ? m[1] : (/^[A-Za-z0-9+/=]+$/.test(image) ? image : null);
  if (!b64) return null;
  try { return Buffer.from(b64, "base64"); } catch { return null; }
}

/* ───────────────────────── تخزين الصور ───────────────────────── */

/**
 * مخزن صور: SQLite إن توفر، وإلا ذاكرة (للتطوير والاختبارات).
 * يحفظ أيضًا بلاغات الصور المسيئة (جدول avatar_reports) وحالة الصورة:
 *   hidden   = مخفية حتى يراجعها صاحب اللعبة (بعد عدد كافٍ من البلاغات)
 *   reviewed = نسخة الصورة (updated_at) التي أبقاها صاحب اللعبة بعد مراجعتها،
 *              فلا تُخفى تلقائيًا مرة أخرى ببلاغات جديدة على نفس الصورة
 */
function createAvatarStore(db) {
  if (db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS avatars (
        username TEXT PRIMARY KEY NOT NULL,
        mime TEXT NOT NULL,
        data BLOB NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    const cols = new Set(db.prepare("PRAGMA table_info(avatars)").all().map((c) => c.name));
    if (!cols.has("hidden")) db.exec("ALTER TABLE avatars ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0");
    if (!cols.has("reviewed")) db.exec("ALTER TABLE avatars ADD COLUMN reviewed INTEGER NOT NULL DEFAULT 0");
    db.exec(`
      CREATE TABLE IF NOT EXISTS avatar_reports (
        username TEXT NOT NULL,
        reporter TEXT NOT NULL,
        avatar_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (username, reporter, avatar_at)
      )
    `);
    const getStmt = db.prepare("SELECT mime, data, updated_at, hidden, reviewed FROM avatars WHERE username = ?");
    const putStmt = db.prepare("INSERT OR REPLACE INTO avatars (username, mime, data, updated_at, hidden, reviewed) VALUES (?, ?, ?, ?, 0, 0)");
    const delStmt = db.prepare("DELETE FROM avatars WHERE username = ?");
    const hideStmt = db.prepare("UPDATE avatars SET hidden = ? WHERE username = ?");
    const reviewStmt = db.prepare("UPDATE avatars SET hidden = 0, reviewed = updated_at WHERE username = ?");
    const repStmt = db.prepare("INSERT OR IGNORE INTO avatar_reports (username, reporter, avatar_at, created_at) VALUES (?, ?, ?, ?)");
    const countStmt = db.prepare("SELECT COUNT(*) AS n FROM avatar_reports WHERE username = ? AND avatar_at = ?");
    const clearStmt = db.prepare("DELETE FROM avatar_reports WHERE username = ?");
    const listStmt = db.prepare(`
      SELECT r.username AS username, COUNT(*) AS reports, MIN(r.created_at) AS firstAt, MAX(r.created_at) AS lastAt,
             a.hidden AS hidden, a.updated_at AS avatarAt
      FROM avatar_reports r JOIN avatars a ON a.username = r.username AND a.updated_at = r.avatar_at
      WHERE a.reviewed <> a.updated_at
      GROUP BY r.username ORDER BY a.hidden DESC, reports DESC, lastAt DESC LIMIT 200
    `);
    return {
      get: (u) => {
        const row = getStmt.get(u);
        return row ? { mime: row.mime, data: row.data, updatedAt: row.updated_at, hidden: !!row.hidden, reviewed: row.reviewed || 0 } : null;
      },
      put: (u, mime, data, at) => { putStmt.run(u, mime, data, at); clearStmt.run(u); },
      remove: (u) => { delStmt.run(u); clearStmt.run(u); },
      setHidden: (u, hidden) => { hideStmt.run(hidden ? 1 : 0, u); },
      markReviewed: (u) => { reviewStmt.run(u); clearStmt.run(u); },
      /** يُرجع { added, count }: added=false إن سبق أن أبلغ نفس اللاعب عن نفس الصورة */
      report: (u, reporter, avatarAt, at) => {
        const added = repStmt.run(u, reporter, avatarAt, at).changes > 0;
        return { added, count: countStmt.get(u, avatarAt).n };
      },
      listReported: () => listStmt.all().map((r) => ({ ...r, hidden: !!r.hidden })),
    };
  }
  const map = new Map();
  const reports = new Map(); // username -> Map(reporter|at -> {reporter, avatarAt, at})
  const countFor = (u, avatarAt) => Array.from(reports.get(u)?.values() || []).filter((r) => r.avatarAt === avatarAt).length;
  return {
    get: (u) => map.get(u) || null,
    put: (u, mime, data, at) => { map.set(u, { mime, data, updatedAt: at, hidden: false, reviewed: 0 }); reports.delete(u); },
    remove: (u) => { map.delete(u); reports.delete(u); },
    setHidden: (u, hidden) => { const img = map.get(u); if (img) img.hidden = !!hidden; },
    markReviewed: (u) => { const img = map.get(u); if (img) { img.hidden = false; img.reviewed = img.updatedAt; } reports.delete(u); },
    report: (u, reporter, avatarAt, at) => {
      if (!reports.has(u)) reports.set(u, new Map());
      const key = `${reporter}|${avatarAt}`;
      const list = reports.get(u);
      const added = !list.has(key);
      if (added) list.set(key, { reporter, avatarAt, at });
      return { added, count: countFor(u, avatarAt) };
    },
    listReported: () => {
      const out = [];
      for (const [u, list] of reports) {
        const img = map.get(u);
        if (!img || img.reviewed === img.updatedAt) continue;
        const cur = Array.from(list.values()).filter((r) => r.avatarAt === img.updatedAt);
        if (!cur.length) continue;
        out.push({
          username: u, reports: cur.length, hidden: !!img.hidden, avatarAt: img.updatedAt,
          firstAt: Math.min(...cur.map((r) => r.at)), lastAt: Math.max(...cur.map((r) => r.at)),
        });
      }
      return out.sort((a, b) => (b.hidden - a.hidden) || (b.reports - a.reports) || (b.lastAt - a.lastAt));
    },
  };
}

/* ───────────────────────── الملف العام ───────────────────────── */

const rankable = (p) => !!p?.username && !(p.isGuest && (Number(p.level) || 1) < 5);

function completedAchievementIds(p) {
  const ids = new Set();
  if (Array.isArray(p.achievements)) {
    for (const a of p.achievements) {
      if (a && typeof a.id === "string" && a.completed) ids.add(a.id);
    }
  }
  if (Array.isArray(p.claimedAchievements)) {
    for (const id of p.claimedAchievements) if (typeof id === "string") ids.add(id);
  }
  return Array.from(ids).slice(0, 200);
}

/** مرتبة اللاعب في ترتيب القوة بين اللاعبين القابلين للترتيب */
function powerRankOf(p, players) {
  if (!rankable(p)) return 0;
  const mine = Number(p.army_power) || 0;
  let above = 0;
  for (const o of players) {
    if (o === p || o.username === p.username || !rankable(o)) continue;
    if ((Number(o.army_power) || 0) > mine) above++;
  }
  return above + 1;
}

function equippedTitle(p) {
  const id = p.cosmetics?.titleColor;
  const item = id && COSMETIC_ITEMS[id];
  if (!item || item.category !== "title") return null;
  return { id: item.id, name: item.name, icon: item.icon, color: item.color };
}

/** ما يراه الجميع — لا موارد ولا اقتصاد، فقط الإنجازات والسمعة */
function buildPublicProfile(p, { players = [], allianceName = "", online = false, pid = 0 } = {}) {
  const seasonKey = Math.floor(Date.now() / (30 * 24 * 60 * 60 * 1000));
  const prof = p.profile && typeof p.profile === "object" ? p.profile : {};
  return {
    username: p.username,
    pid: Number(pid) || Number(p.pid) || 0,
    level: Number(p.level) || 1,
    power: Math.floor(Number(p.army_power) || 0),
    rank: powerRankOf(p, players),
    kills: Math.floor(Number(p.kills) || 0),
    brWins: Math.floor(Number(p.brWins) || 0),
    brKills: Math.floor(Number(p.brKills) || 0),
    prestige: Math.floor(Number(p.prestigeLevel) || 0),
    chapter: Math.floor(Number(p.currentChapter) || 1),
    villages: Array.isArray(p.completedVillages) ? p.completedVillages.length : 0,
    oases: Array.isArray(p.oases) ? p.oases.length : 0,
    alliance: allianceName || "",
    seasonPoints: p.warSeason?.key === seasonKey ? Math.floor(Number(p.warSeason.points) || 0) : 0,
    modeBests: {
      horde: Math.floor(Number(p.modeBests?.horde) || 0),
      cave: Math.floor(Number(p.modeBests?.cave) || 0),
      extraction: Math.floor(Number(p.modeBests?.extraction) || 0),
    },
    achievements: completedAchievementIds(p),
    title: equippedTitle(p),
    avatarV: Number(p.avatarV) || 0,
    avatarEmoji: AVATAR_EMOJIS.includes(prof.avatarEmoji) ? prof.avatarEmoji : "",
    gender: GENDERS.has(prof.gender) ? prof.gender : "",
    bio: typeof prof.bio === "string" ? prof.bio : "",
    online: !!online,
    lastActive: Number(p.last_active) || 0,
  };
}

/** حقول الأفاتار المختصرة لمدخلات الترتيب */
function avatarFields(p) {
  const prof = p?.profile && typeof p.profile === "object" ? p.profile : {};
  return {
    avatarV: Number(p?.avatarV) || 0,
    avatarEmoji: AVATAR_EMOJIS.includes(prof.avatarEmoji) ? prof.avatarEmoji : "",
    gender: GENDERS.has(prof.gender) ? prof.gender : "",
  };
}

/** يتحقق من تعديل الملف ويُرجع الحقول النظيفة، أو سبب الرفض */
function sanitizeProfileUpdate(body) {
  if (!body || typeof body !== "object") return { ok: false, reason: "bad_body" };
  const out = {};
  if (body.avatarEmoji !== undefined) {
    if (!AVATAR_EMOJIS.includes(body.avatarEmoji)) return { ok: false, reason: "bad_avatar" };
    out.avatarEmoji = body.avatarEmoji;
  }
  if (body.gender !== undefined) {
    if (!GENDERS.has(body.gender)) return { ok: false, reason: "bad_gender" };
    out.gender = body.gender;
  }
  if (body.bio !== undefined) {
    if (typeof body.bio !== "string") return { ok: false, reason: "bad_bio" };
    // سطر واحد بلا رموز تحكم، مقصوص، ومفلتر
    const clean = body.bio.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
    out.bio = filterChatMessage(Array.from(clean).slice(0, BIO_MAX).join(""));
  }
  return { ok: true, fields: out };
}

/* ───────────────────────── المسارات ───────────────────────── */

const NAME_RE = "([a-zA-Z0-9_\\-\\.%\\u0600-\\u06FF]+)";
const RE_PROFILE = new RegExp(`^/api/profile/${NAME_RE}$`);
const RE_AVATAR = new RegExp(`^/api/avatar/${NAME_RE}$`);
const RE_UPLOAD = new RegExp(`^/api/players/${NAME_RE}/avatar$`);
const RE_EDIT = new RegExp(`^/api/players/${NAME_RE}/profile$`);
const RE_REPORT = new RegExp(`^/api/avatar/${NAME_RE}/report$`);
const RE_ADMIN_LIST = /^\/api\/admin\/avatar-reports$/;
const RE_ADMIN_IMG = new RegExp(`^/api/admin/avatar/${NAME_RE}$`);
const RE_ADMIN_ACT = new RegExp(`^/api/admin/avatar-reports/${NAME_RE}$`);
const ADMIN_PAGE_PATH = "/admin/photos";

function safeName(raw) {
  let name;
  try { name = decodeURIComponent(raw); } catch { return null; }
  if (!name || name.length > 30 || /[/:;<>"'\\]/.test(name)) return null;
  return name;
}

function sendJson(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    let aborted = false;
    req.on("data", (c) => {
      if (aborted) return;
      size += c.length;
      if (size > limit) { aborted = true; resolve(null); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => { if (!aborted) resolve(Buffer.concat(chunks).toString("utf8")); });
    req.on("error", () => { if (!aborted) resolve(null); });
  });
}

function createProfileRoutes(deps) {
  const {
    memStore, markDirty, verifyToken, isTokenCurrent,
    avatarStore = createAvatarStore(null),
    getAllianceName = () => "",
    isOnline = () => false,
    getPid = () => 0,
    resolvePid = () => null,
    now = () => Date.now(),
    adminKey = () => process.env.ADMIN_KEY || "",
  } = deps;
  const uploadLog = new Map(); // username -> [timestamps]
  const reportLog = new Map(); // reporter -> [timestamps]

  /** مفتاح صاحب اللعبة (ADMIN_KEY) — بلا مفتاح مضبوط تُغلق المراجعة تمامًا */
  function adminAuth(req) {
    const key = String(adminKey() || "");
    if (!key) return 404;
    const h = String(req.headers["authorization"] || "");
    const given = Buffer.from(h.startsWith("Bearer ") ? h.slice(7) : "");
    const want = Buffer.from(key);
    if (given.length !== want.length || !crypto.timingSafeEqual(given, want)) return 401;
    return 0;
  }

  function allowReport(reporter) {
    const t = now();
    const list = (reportLog.get(reporter) || []).filter((x) => t - x < REPORT_WINDOW_MS);
    if (list.length >= REPORT_MAX_PER_WINDOW) { reportLog.set(reporter, list); return false; }
    list.push(t);
    reportLog.set(reporter, list);
    return true;
  }

  function authorize(req, username) {
    const h = req.headers["authorization"];
    if (!h || !h.startsWith("Bearer ")) return 401;
    const auth = verifyToken(h.slice(7));
    if (!auth.valid || auth.username !== username) return 403;
    if (isTokenCurrent && !isTokenCurrent(auth, memStore.get(username))) return 401;
    return 0;
  }

  function allowUpload(username) {
    const t = now();
    const list = (uploadLog.get(username) || []).filter((x) => t - x < UPLOAD_WINDOW_MS);
    if (list.length >= UPLOAD_MAX_PER_WINDOW) { uploadLog.set(username, list); return false; }
    list.push(t);
    uploadLog.set(username, list);
    return true;
  }

  return async function handleProfileRoutes(req, res) {
    const url = String(req.url || "").split("?")[0];

    let m = url.match(RE_PROFILE);
    if (m && req.method === "GET") {
      let name = safeName(m[1]);
      // 🔢 البحث برقم الهوية: /api/profile/48217730 (الاسم المطابق له الأولوية)
      if (name && !memStore.has(name) && /^\d{8}$/.test(name)) name = resolvePid(name) || name;
      const p = name && memStore.get(name);
      if (!p) { sendJson(res, 404, { error: "not_found" }); return true; }
      const profile = buildPublicProfile(p, {
        pid: getPid(name),
        players: Array.from(memStore.values()),
        allianceName: getAllianceName(p.allianceId),
        online: isOnline(name),
      });
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, 200, profile);
      return true;
    }

    m = url.match(RE_AVATAR);
    if (m && req.method === "GET") {
      const name = safeName(m[1]);
      const img = name && avatarStore.get(name);
      // صورة مخفية بسبب البلاغات لا تُخدم لأحد حتى يراجعها صاحب اللعبة
      if (!img || img.hidden) { res.writeHead(404, { "Cache-Control": "no-store" }); res.end(); return true; }
      const etag = `"av-${img.updatedAt}"`;
      if (req.headers["if-none-match"] === etag) { res.writeHead(304, { ETag: etag }); res.end(); return true; }
      res.writeHead(200, {
        "Content-Type": img.mime,
        "Content-Length": img.data.length,
        "Cache-Control": "public, max-age=31536000, immutable",
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Content-Disposition": "inline",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      res.end(img.data);
      return true;
    }

    m = url.match(RE_UPLOAD);
    if (m && req.method === "POST") {
      const name = safeName(m[1]);
      if (!name) { sendJson(res, 400, { error: "invalid_username" }); return true; }
      const authCode = authorize(req, name);
      if (authCode) { sendJson(res, authCode, { error: authCode === 401 ? "auth_required" : "forbidden" }); return true; }
      const p = memStore.get(name);
      if (!p) { sendJson(res, 404, { error: "not_found" }); return true; }
      const raw = await readBody(req, Math.ceil(AVATAR_MAX_BYTES * 1.4) + 1024);
      if (raw === null) { sendJson(res, 413, { error: "too_large" }); return true; }
      let body;
      try { body = JSON.parse(raw); } catch { sendJson(res, 400, { error: "bad_json" }); return true; }
      if (body && body.remove === true) {
        avatarStore.remove(name);
        p.avatarV = 0;
        markDirty(name);
        sendJson(res, 200, { ok: true, avatarV: 0 });
        return true;
      }
      const banUntil = Number(p.avatarBanUntil) || 0;
      if (banUntil > now()) { sendJson(res, 403, { error: "avatar_banned", until: banUntil }); return true; }
      if (!allowUpload(name)) { sendJson(res, 429, { error: "rate_limited" }); return true; }
      const buf = decodeImagePayload(body?.image);
      if (!buf) { sendJson(res, 400, { error: "bad_image" }); return true; }
      const info = inspectImage(buf);
      if (!info.ok) { sendJson(res, 400, { error: info.reason }); return true; }
      const at = now();
      avatarStore.put(name, info.mime, buf, at);
      p.avatarV = at;
      markDirty(name);
      sendJson(res, 200, { ok: true, avatarV: at });
      return true;
    }

    m = url.match(RE_EDIT);
    if (m && req.method === "POST") {
      const name = safeName(m[1]);
      if (!name) { sendJson(res, 400, { error: "invalid_username" }); return true; }
      const authCode = authorize(req, name);
      if (authCode) { sendJson(res, authCode, { error: authCode === 401 ? "auth_required" : "forbidden" }); return true; }
      const p = memStore.get(name);
      if (!p) { sendJson(res, 404, { error: "not_found" }); return true; }
      const raw = await readBody(req, 4096);
      if (raw === null) { sendJson(res, 413, { error: "too_large" }); return true; }
      let body;
      try { body = JSON.parse(raw); } catch { sendJson(res, 400, { error: "bad_json" }); return true; }
      const clean = sanitizeProfileUpdate(body);
      if (!clean.ok) { sendJson(res, 400, { error: clean.reason }); return true; }
      p.profile = { ...(p.profile && typeof p.profile === "object" ? p.profile : {}), ...clean.fields };
      markDirty(name);
      sendJson(res, 200, { ok: true, profile: p.profile });
      return true;
    }

    m = url.match(RE_REPORT);
    if (m && req.method === "POST") {
      // 🚩 بلاغ عن صورة مسيئة: أي لاعب مسجّل، مرة واحدة لكل صورة
      const name = safeName(m[1]);
      if (!name) { sendJson(res, 400, { error: "invalid_username" }); return true; }
      const h = req.headers["authorization"];
      if (!h || !h.startsWith("Bearer ")) { sendJson(res, 401, { error: "auth_required" }); return true; }
      const auth = verifyToken(h.slice(7));
      const reporter = auth?.valid ? auth.username : "";
      if (!reporter || !memStore.get(reporter) || (isTokenCurrent && !isTokenCurrent(auth, memStore.get(reporter)))) {
        sendJson(res, 401, { error: "auth_required" }); return true;
      }
      if (reporter === name) { sendJson(res, 400, { error: "self_report" }); return true; }
      const p = memStore.get(name);
      const img = avatarStore.get(name);
      if (!p || !img || img.hidden || !p.avatarV) { sendJson(res, 404, { error: "no_photo" }); return true; }
      if (!allowReport(reporter)) { sendJson(res, 429, { error: "rate_limited" }); return true; }
      const r = avatarStore.report(name, reporter, img.updatedAt, now());
      let hidden = false;
      if (r.added && r.count >= REPORTS_TO_HIDE && img.reviewed !== img.updatedAt) {
        avatarStore.setHidden(name, true);
        p.avatarV = 0; // الملفات والترتيب تعرض الصورة الافتراضية حتى المراجعة
        markDirty(name);
        hidden = true;
      }
      sendJson(res, 200, { ok: true, already: !r.added, hidden });
      return true;
    }

    if (url === ADMIN_PAGE_PATH && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      res.end(ADMIN_PAGE_HTML);
      return true;
    }

    if (RE_ADMIN_LIST.test(url) && req.method === "GET") {
      const code = adminAuth(req);
      if (code) { sendJson(res, code, { error: code === 404 ? "admin_disabled" : "admin_key_required" }); return true; }
      res.setHeader("Cache-Control", "no-store");
      sendJson(res, 200, { list: avatarStore.listReported(), hideAt: REPORTS_TO_HIDE });
      return true;
    }

    m = url.match(RE_ADMIN_IMG);
    if (m && req.method === "GET") {
      const code = adminAuth(req);
      if (code) { sendJson(res, code, { error: code === 404 ? "admin_disabled" : "admin_key_required" }); return true; }
      const name = safeName(m[1]);
      const img = name && avatarStore.get(name);
      if (!img) { res.writeHead(404, { "Cache-Control": "no-store" }); res.end(); return true; }
      res.writeHead(200, {
        "Content-Type": img.mime, "Content-Length": img.data.length, "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
      });
      res.end(img.data);
      return true;
    }

    m = url.match(RE_ADMIN_ACT);
    if (m && req.method === "POST") {
      const code = adminAuth(req);
      if (code) { sendJson(res, code, { error: code === 404 ? "admin_disabled" : "admin_key_required" }); return true; }
      const name = safeName(m[1]);
      const raw = await readBody(req, 1024);
      let body = null;
      try { body = JSON.parse(raw || ""); } catch { /* أدناه */ }
      const action = body?.action;
      if (!name || (action !== "remove" && action !== "keep")) { sendJson(res, 400, { error: "bad_request" }); return true; }
      const img = avatarStore.get(name);
      if (!img) { sendJson(res, 404, { error: "no_photo" }); return true; }
      const p = memStore.get(name);
      if (action === "remove") {
        avatarStore.remove(name);
        if (p) { p.avatarV = 0; p.avatarBanUntil = now() + AVATAR_BAN_MS; markDirty(name); }
      } else {
        avatarStore.markReviewed(name);
        if (p) { p.avatarV = img.updatedAt; markDirty(name); }
      }
      sendJson(res, 200, { ok: true, action });
      return true;
    }

    return false;
  };
}

/* ───────────────────────── صفحة مراجعة الصور (لصاحب اللعبة) ───────────────────────── */

/**
 * صفحة مستقلة بلا أي ملف خارجي: تطلب ADMIN_KEY مرة (يُحفظ في الجلسة فقط)،
 * وتعرض الصور المُبلَّغ عنها مع زرين: «احذف الصورة» أو «أبقِها».
 * الصور تُجلب بالمفتاح ثم تُعرض كـ blob (لا رابط عام للصورة المخفية).
 */
const ADMIN_PAGE_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>مراجعة صور اللاعبين</title>
<style>
body{margin:0;font-family:system-ui,Tahoma,sans-serif;background:#1d140b;color:#f3e6cf}
header{padding:14px 16px;background:#2b1d0f;border-bottom:2px solid #c9a14a;display:flex;gap:10px;align-items:center;flex-wrap:wrap}
h1{font-size:18px;margin:0;flex:1}
button,input{font:inherit;border-radius:8px;border:1px solid #c9a14a;padding:8px 12px}
input{background:#120c06;color:#f3e6cf;min-width:220px}
button{background:#c9a14a;color:#1d140b;font-weight:700;cursor:pointer}
button.ghost{background:transparent;color:#f3e6cf}
button.danger{background:#b23b2e;border-color:#b23b2e;color:#fff}
button:disabled{opacity:.5}
main{padding:16px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
.card{background:#2b1d0f;border:1px solid #5a4322;border-radius:12px;overflow:hidden}
.card img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:#120c06}
.card .b{padding:10px;display:grid;gap:6px}
.name{font-weight:700;word-break:break-all}
.tag{font-size:12px;padding:2px 8px;border-radius:999px;background:#5a4322;justify-self:start}
.tag.hid{background:#b23b2e}
.row{display:flex;gap:8px}.row button{flex:1}
.msg{padding:24px 16px;color:#cdb98f}
</style></head><body>
<header><h1>مراجعة صور اللاعبين المُبلَّغ عنها</h1>
<input id="k" type="password" placeholder="ADMIN_KEY" autocomplete="off">
<button id="go">دخول</button><button id="out" class="ghost" hidden>خروج</button></header>
<div id="msg" class="msg">أدخل مفتاح الإدارة (ADMIN_KEY) لعرض البلاغات.</div>
<main id="list"></main>
<script>
(function(){
  var K="dk_admin_key", key=sessionStorage.getItem(K)||"";
  var $=function(id){return document.getElementById(id)};
  var urls=[];
  function api(path,opts){opts=opts||{};opts.headers=Object.assign({Authorization:"Bearer "+key},opts.headers||{});return fetch(path,opts);}
  function say(t){$("msg").textContent=t;$("msg").hidden=!t;}
  function fmt(ts){try{return new Date(ts).toLocaleString("ar")}catch(e){return ""}}
  function card(it){
    var c=document.createElement("div");c.className="card";
    var img=document.createElement("img");img.alt="";c.appendChild(img);
    api("/api/admin/avatar/"+encodeURIComponent(it.username)).then(function(r){return r.ok?r.blob():null}).then(function(b){if(b){var u=URL.createObjectURL(b);urls.push(u);img.src=u;}});
    var b=document.createElement("div");b.className="b";
    var n=document.createElement("div");n.className="name";n.textContent=it.username;b.appendChild(n);
    var t=document.createElement("span");t.className="tag"+(it.hidden?" hid":"");t.textContent=it.hidden?"مخفية حتى تراجعها":"ظاهرة للاعبين";b.appendChild(t);
    var i=document.createElement("small");i.textContent=it.reports+" بلاغ · آخرها "+fmt(it.lastAt);b.appendChild(i);
    var row=document.createElement("div");row.className="row";
    var del=document.createElement("button");del.className="danger";del.textContent="احذف الصورة";
    var keep=document.createElement("button");keep.className="ghost";keep.textContent="أبقِها";
    function act(a){del.disabled=keep.disabled=true;
      api("/api/admin/avatar-reports/"+encodeURIComponent(it.username),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:a})})
        .then(function(r){if(!r.ok)throw 0;c.remove();if(!$("list").children.length)say("لا توجد بلاغات جديدة.");})
        .catch(function(){del.disabled=keep.disabled=false;alert("تعذّر التنفيذ");});}
    del.onclick=function(){act("remove")};keep.onclick=function(){act("keep")};
    row.appendChild(del);row.appendChild(keep);b.appendChild(row);c.appendChild(b);return c;
  }
  function load(){
    urls.forEach(function(u){URL.revokeObjectURL(u)});urls=[];$("list").innerHTML="";
    if(!key){say("أدخل مفتاح الإدارة (ADMIN_KEY) لعرض البلاغات.");$("out").hidden=true;return;}
    say("جارٍ التحميل...");
    api("/api/admin/avatar-reports").then(function(r){
      if(r.status===401){sessionStorage.removeItem(K);key="";throw new Error("المفتاح غير صحيح.");}
      if(r.status===404)throw new Error("المراجعة مغلقة: لم يُضبط ADMIN_KEY على الخادم.");
      if(!r.ok)throw new Error("تعذّر الاتصال بالخادم.");
      return r.json();
    }).then(function(d){
      $("out").hidden=false;
      if(!d.list.length){say("لا توجد بلاغات جديدة.");return;}
      say("تُخفى الصورة تلقائيًا بعد "+d.hideAt+" بلاغات من لاعبين مختلفين حتى تراجعها.");
      d.list.forEach(function(it){$("list").appendChild(card(it))});
    }).catch(function(e){say(e.message||"خطأ");});
  }
  $("go").onclick=function(){key=$("k").value.trim();if(key)sessionStorage.setItem(K,key);$("k").value="";load();};
  $("k").onkeydown=function(e){if(e.key==="Enter")$("go").click();};
  $("out").onclick=function(){sessionStorage.removeItem(K);key="";load();};
  load();
})();
</script></body></html>`;

module.exports = {
  createProfileRoutes,
  createAvatarStore,
  inspectImage,
  decodeImagePayload,
  buildPublicProfile,
  sanitizeProfileUpdate,
  avatarFields,
  powerRankOf,
  AVATAR_EMOJIS,
  AVATAR_MAX_BYTES,
  BIO_MAX,
  REPORTS_TO_HIDE,
  REPORT_MAX_PER_WINDOW,
  AVATAR_BAN_MS,
  ADMIN_PAGE_PATH,
};

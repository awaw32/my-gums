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

const { filterChatMessage } = require("./textFilter");
const { COSMETIC_ITEMS } = require("./cosmetics-shop");

const AVATAR_MAX_BYTES = 150 * 1024;
const AVATAR_MIN_DIM = 32;
const AVATAR_MAX_DIM = 512;
const BIO_MAX = 60;
const UPLOAD_WINDOW_MS = 10 * 60 * 1000;
const UPLOAD_MAX_PER_WINDOW = 6;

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

/** مخزن صور: SQLite إن توفر، وإلا ذاكرة (للتطوير والاختبارات) */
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
    const getStmt = db.prepare("SELECT mime, data, updated_at FROM avatars WHERE username = ?");
    const putStmt = db.prepare("INSERT OR REPLACE INTO avatars (username, mime, data, updated_at) VALUES (?, ?, ?, ?)");
    const delStmt = db.prepare("DELETE FROM avatars WHERE username = ?");
    return {
      get: (u) => {
        const row = getStmt.get(u);
        return row ? { mime: row.mime, data: row.data, updatedAt: row.updated_at } : null;
      },
      put: (u, mime, data, at) => { putStmt.run(u, mime, data, at); },
      remove: (u) => { delStmt.run(u); },
    };
  }
  const map = new Map();
  return {
    get: (u) => map.get(u) || null,
    put: (u, mime, data, at) => { map.set(u, { mime, data, updatedAt: at }); },
    remove: (u) => { map.delete(u); },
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
  } = deps;
  const uploadLog = new Map(); // username -> [timestamps]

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
      if (!img) { res.writeHead(404, { "Cache-Control": "public, max-age=60" }); res.end(); return true; }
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

    return false;
  };
}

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
};

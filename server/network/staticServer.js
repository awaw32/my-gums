"use strict";

const fs = require("fs/promises");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const { STATIC_EXTS, BUILD_DIR } = require("../config");
const { inviteCode, invitePreview } = require("./sharePreview");
const rootDir = path.resolve(__dirname, "../../", BUILD_DIR);

// ═══ الضغط ═══
// الأنواع النصية فقط. الضغط يُنفَّذ مرة واحدة لكل ملف ويُخزَّن في الذاكرة،
// فالتكلفة على 1 vCPU تدفع مرة واحدة لا في كل طلب.
const COMPRESSIBLE_EXTS = new Set([".js", ".css", ".html", ".json", ".svg", ".txt", ".xml", ".webmanifest", ".map"]);
const GZIP_CACHE = new Map();
const BR_CACHE = new Map();
const MAX_CACHE_ENTRIES = 64;

function encodeCached(cache, key, content, enc) {
  let buf = cache.get(key);
  if (buf) return buf;
  buf = enc === "br"
    ? zlib.brotliCompressSync(content, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
    : zlib.gzipSync(content, { level: 6 });
  if (cache.size >= MAX_CACHE_ENTRIES) cache.clear();
  cache.set(key, buf);
  return buf;
}

// ملفات Vite المجزّأة (اسم يحتوي بصمة المحتوى) لا تتغيّر أبدًا لنفس الاسم:
// كاش سنة كاملة بلا طلب إعادة تحقق يسرّع الزيارات المتكررة على الجوال.
const HASHED_BUILD_ASSET_RE = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$/;
function cachePolicy(ext, url = "") {
  if (HASHED_BUILD_ASSET_RE.test(url)) return "public, max-age=31536000, immutable";
  if (ext === ".html") return "no-cache, must-revalidate";
  if (ext === ".js" || ext === ".css") return "public, max-age=0, must-revalidate";
  return "public, max-age=86400, must-revalidate";
}

// بصمة المحتوى لا وقت الملف: كل نشر ينسخ الملفات من جديد فيتغير وقتها، وكان
// الجوال سينزّل كل الصور ثانيةً مع أنها لم تتغير
const ETAGS = new Map();
async function computeETag(filePath, content) {
  try {
    const { mtimeMs, size } = await fs.stat(filePath);
    const hit = ETAGS.get(filePath);
    if (hit && hit.mtimeMs === mtimeMs && hit.size === size) return hit.tag;
    const tag = `"${size.toString(16)}-${crypto.createHash("sha1").update(content).digest("hex").slice(0, 16)}"`;
    ETAGS.set(filePath, { mtimeMs, size, tag });
    return tag;
  } catch { return null; }
}

// 🚀 قراءة الملفات غير متزامنة — القراءة المتزامنة كانت توقف حلقة الحدث
// الوحيدة لـ Node (بما فيها منطق اللعبة الحي عبر WebSocket) أثناء كل قراءة قرص.
/** هل المسار داخل المجلد الجذر فعلاً؟ startsWith وحده يقبل مجلداً شقيقاً بنفس البادئة (dist-old). */
function isInsideRoot(root, target) {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

async function serveStatic(rawUrl, req, res) {
  let url;
  try {
    url = decodeURIComponent(rawUrl.split("?")[0]);
  } catch {
    // عنوان بترميز % خاطئ: 400 بدل استثناء يوقف العملية (كان Unhandled Rejection)
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return true;
  }
  const isRoot = url === "/";
  const ext = isRoot ? ".html" : path.extname(url).toLowerCase();
  if (!STATIC_EXTS[ext]) return false;
  const cleanPath = isRoot ? "index.html" : url.replace(/^\//, "");
  const safePath = path.resolve(rootDir, cleanPath);
  if (!isInsideRoot(rootDir, safePath)) {
    res.writeHead(403); res.end("Forbidden"); return true;
  }
  let filePath = safePath;
  let content = null;
  try {
    content = await fs.readFile(safePath);
  } catch {
    const pubPath = path.resolve(rootDir, "public", cleanPath);
    if (isInsideRoot(rootDir, pubPath)) {
      try { content = await fs.readFile(pubPath); filePath = pubPath; } catch {}
    }
    if (!content) return false;

  }
  let etagBase = await computeETag(filePath, content);
  // رابط الدعوة: عنوان ووصف خاصان في المعاينة، وبصمة مختلفة عن الصفحة العادية
  const invite = isRoot || url === "/index.html" ? inviteCode(rawUrl) : null;
  if (invite) {
    content = Buffer.from(invitePreview(content.toString("utf8"), invite));
    if (etagBase) etagBase = etagBase.replace(/"$/, `-i${invite}"`);
  }
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  const canCompress = COMPRESSIBLE_EXTS.has(ext) && content.length > 1024;
  const enc = !canCompress
    ? null
    : (/(^|,|\s)br(;|,|\s|$)/.test(acceptEncoding) ? "br"
      : (/(^|,|\s)gzip(;|,|\s|$)/.test(acceptEncoding) ? "gzip" : null));
  // ETag يختلف حسب الترميز — وإلا قد يُخدَم رد مضغوط لمن لا يقبله من كاش وسيط
  const etag = etagBase ? etagBase.replace(/"$/, `-${enc || "id"}"`) : null;
  const ifNoneMatch = String(req.headers["if-none-match"] || "").trim().replace(/^W\//, "").replace(/"/g, "");
  if (etag && ifNoneMatch && ifNoneMatch === etag.replace(/"/g, "")) {
    res.writeHead(304);
    res.end();
    return true;
  }
  const headers = {
    "Content-Type": STATIC_EXTS[ext],
    "Cache-Control": cachePolicy(ext, url),
    "X-Content-Type-Options": "nosniff"
  };
  if (etag) headers["ETag"] = etag;
  if (canCompress) headers["Vary"] = "Accept-Encoding";
  let body = content;
  if (enc) {
    // صفحات الدعوة بعدد اللاعبين: تُضغط بلا تخزين كي لا تطرد ملفات اللعبة من الكاش
    body = encodeCached(invite ? new Map() : (enc === "br" ? BR_CACHE : GZIP_CACHE), `${filePath}|${etagBase}`, content, enc);
    headers["Content-Encoding"] = enc;
  }
  headers["Content-Length"] = body.length;
  res.writeHead(200, headers);
  res.end(body);
  return true;
}

module.exports = { serveStatic, cachePolicy, computeETag };

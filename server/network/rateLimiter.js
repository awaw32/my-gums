"use strict";
function makeRateLimiter({ maxPerSec = 30 } = {}) {
  let windowStart = 0;
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - windowStart > 1000) {
      windowStart = now;
      count = 0;
    }
    count++;
    return count <= maxPerSec;
  };
}

// ملفات اللعبة الثابتة (صور، سكربتات، أنماط، خطوط، أصوات) لا تُعدّ في حد الطلبات:
// فتح اللعبة وحده يطلب ~140 ملفًا، ولاعبو شبكات الجوال يتشاركون عنوانًا واحدًا كثيرًا.
const STATIC_PREFIXES = ["/assets/", "/img/", "/js/", "/css/", "/fonts/", "/sounds/"];
const STATIC_EXT = /\.(?:webp|png|jpe?g|gif|svg|ico|js|mjs|css|woff2?|ttf|mp3|ogg|wav|json|webmanifest|map)$/i;
function isStaticAssetRequest(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = String(req.url || "").split("?")[0];
  if (path.startsWith("/api/")) return false;
  return STATIC_PREFIXES.some((pre) => path.startsWith(pre)) || STATIC_EXT.test(path);
}

/**
 * حد طلبات HTTP لكل عنوان لاعب حقيقي (لا عنوان الوكيل العكسي).
 * getIp يجب أن يقرأ X-Forwarded-For خلف Caddy (getClientIp في server/config.js)؛
 * كان الحد يُحسب بعنوان الاتصال فيتشارك كل اللاعبين خلف Caddy حدًا واحدًا.
 */
function makeHttpRateLimiter({ windowMs, max, getIp }) {
  const counts = new Map();
  function allow(req, now = Date.now()) {
    if (isStaticAssetRequest(req)) return true;
    const ip = getIp(req) || "unknown";
    let entry = counts.get(ip);
    if (!entry || now - entry.windowStart > windowMs) {
      entry = { windowStart: now, count: 0 };
      counts.set(ip, entry);
    }
    entry.count++;
    return entry.count <= max;
  }
  function sweep(now = Date.now()) {
    for (const [ip, e] of counts) if (now - e.windowStart > windowMs * 2) counts.delete(ip);
  }
  return { allow, sweep, counts };
}

module.exports = { makeRateLimiter, makeHttpRateLimiter, isStaticAssetRequest };

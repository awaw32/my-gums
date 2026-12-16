"use strict";

const logger = require("../logger");
const { captureException } = require("../sentry");
const { sanitizePlayerData } = require("../validation/player");

/**
 * 🛡️ مفاتيح يملكها الخادم وحده: تُكتب فقط عبر رسائل WS موثوقة (استلام الدخول
 * اليومي، فتح تذكرة الموسم، شراء/فتح الأشكال). العميل يرسلها في الحفظ للتوافق،
 * لكن قبولها كان يسمح بإرجاع تاريخ آخر استلام يومي لاستلامه مرارًا، أو ادعاء
 * فتح المسار المميز وامتلاك أشكال لم تُفتح.
 */
const WELCOME_GEMS = 20;
const SERVER_OWNED_SAVE_KEYS = new Set(["dailyLogin", "seasonPass", "cosmetics", "pid", "friends", "friendIn", "friendOut", "goldExchange", "allianceRaidLastAt", "gemAllowance", "mail", "mailBcastAt", "arena", "allianceHelp", "newbie", "weeklyEvent", "firstSteps", "modeKillsDaily", "storyClaims", "econAt", "xpAt", "killsAt", "kills", "weeklyKills", "weekKey", "brWins", "brKills", "villageSrv", "achStats", "powerAllow", "matAt", "claimedAchievements", "achievementRewardTotals"]);
const { recordEconomyEvent, getIdempotentResult, saveIdempotentResult } = require("../logic/economyAudit");
const { computeServerOfflineRewards } = require("../logic/offlineRewards");
const { buyInvestment, collectInvestments, upgradeTreeTrack } = require("../logic/investmentServer");
const { upgradeArmyUnits, upgradeArmyTraining, useHeroAbilityServer } = require("../logic/armyHeroServer");
const { applyShopExchange, applyCraftRecipe, applyBuyWeapon } = require("../logic/shopCraftServer");
const metrics = require("../metrics");
const achievementStats = require("../logic/achievementStats");
const { makeRateLimiter } = require("../network/rateLimiter");
const { TRUST_PROXY, BUILD_DIR } = require("../config");
const path = require("path");
const fs = require("fs");

/** بصمة البناء — يكتبها scripts/postbuild.js باسم .build-info
 *  (بلا امتداد مسجّل في STATIC_EXTS، فلا يمكن تنزيلها عبر HTTP).
 *  وجودها في /health يتيح التحقق من الالتزام المنشور بلا أي وصول للسيرفر. */
let _buildInfo = null;
function getBuildInfo() {
  if (_buildInfo) return _buildInfo;
  try {
    const p = path.resolve(__dirname, "../../", BUILD_DIR, ".build-info");
    _buildInfo = JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    _buildInfo = { commit: null, builtAt: null };
  }
  return _buildInfo;
}

/** عنوان IP الحقيقي للطلب — لا يثق بـ X-Forwarded-For إلا إذا TRUST_PROXY=true
 *  صراحة (يعني وجود reverse proxy موثوق يُصفّي هذا الهيدر من الزوار فعلياً).
 *  بدون هذا الشرط، أي زائر يزوّر الهيدر ليحصل على حد rate limit جديد كل مرة. */
function getClientIp(req) {
  if (TRUST_PROXY) {
    const forwarded = req.headers["x-forwarded-for"]?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
  }
  return req.socket.remoteAddress;
}

const loginLimiters = new Map();
// 🔐 قفل تسجيل الدخول — بمفتاح (اسم + IP) لا بالاسم وحده.
// كان القفل على الاسم وحده: 5 محاولات خاطئة من أي مكان تقفل الحساب على صاحبه (DoS موجّه).
// الآن: كل IP يُقفل وحده بعد 5 أخطاء على اسم ما (تأخير تصاعدي)، وصاحب الحساب من IP نظيف يدخل.
// وضد التخمين الموزّع: إذا تجاوزت أخطاء الاسم من كل العناوين 20 خلال النافذة، يُقفل
// كل IP أخطأ على هذا الاسم ولو مرة — ويبقى IP لم يخطئ عليه حرًّا.
const usernameFailLimiters = new Map(); // `${username}|${ip}` -> { count, lockedUntil, lastAttempt }
const usernameGlobalFails = new Map(); // username -> { count, lockedUntil, lastAttempt }
const LOGIN_PAIR_LOCK_AFTER = 5;
const LOGIN_GLOBAL_LOCK_AFTER = 20;
const LOGIN_FAIL_WINDOW_MS = 20 * 60 * 1000;
function loginLockMs(count, threshold) {
  return count >= threshold ? Math.min(15 * 60 * 1000, 30 * 1000 * Math.pow(2, count - threshold)) : 0;
}
const clientLogLimiters = new Map();
const clientLogLimitersLastUsed = new Map(); // IP -> آخر وقت استُخدم فيه limiter الخاص به

// 🧹 تنظيف دوري لمنع تسرّب الذاكرة — بلا هذا، كل IP جديد يحاول تسجيل الدخول
// أو إرسال سجل خطأ يضيف إدخالاً دائماً لا يُحذف أبداً طوال عمر العملية.
const LIMITER_CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // كل 10 دقائق
const LIMITER_STALE_AFTER_MS = 5 * 60 * 1000; // إدخال لم يُستخدم منذ 5 دقائق يُعتبر منتهياً
setInterval(() => {
  const now = Date.now();
  for (const key of loginLimiters.keys()) {
    if (!key.endsWith("_time")) continue;
    const time = loginLimiters.get(key);
    if (now - time > LIMITER_STALE_AFTER_MS) {
      const ip = key.slice(0, -"_time".length);
      loginLimiters.delete(ip + "_time");
      loginLimiters.delete(ip + "_count");
    }
  }
  for (const map of [usernameFailLimiters, usernameGlobalFails]) {
    for (const [key, entry] of map) {
      if (now - entry.lastAttempt > LOGIN_FAIL_WINDOW_MS && now > (entry.lockedUntil || 0)) {
        map.delete(key);
      }
    }
  }
  for (const [ip, lastUsed] of clientLogLimitersLastUsed) {
    if (now - lastUsed > LIMITER_STALE_AFTER_MS) {
      clientLogLimiters.delete(ip);
      clientLogLimitersLastUsed.delete(ip);
    }
  }
}, LIMITER_CLEANUP_INTERVAL_MS).unref();

const PROFILE_ROUTE_RE = /^\/api\/(?:profile|avatar)\/[^/]+$|^\/api\/avatar\/[^/]+\/report$|^\/api\/players\/[^/]+\/(?:avatar|profile)$|^\/api\/admin\/avatar(?:-reports)?(?:\/[^/]+)?$|^\/admin\/photos$/;

function createApiRoutes({ databaseHelper, memStore, Player, getDefaultPlayer, markDirty, BUILDING_DEFS, TICK_MS, claimReward, analytics, achievementRewards, onSessionRevoked, worldClients, allianceMemStore, avatarStore, playerIds }) {
  // 👤 ملف اللاعب العام + صورة البروفايل (server/logic/playerProfile.js)
  const { createProfileRoutes, createAvatarStore, avatarFields } = require("../logic/playerProfile");
  const { verifyToken: _verifyToken, isTokenCurrent: _isTokenCurrent } = require("../network/auth");
  const handleProfileRoutes = createProfileRoutes({
    memStore, markDirty,
    verifyToken: _verifyToken, isTokenCurrent: _isTokenCurrent,
    avatarStore: avatarStore || createAvatarStore(databaseHelper?.getSqliteDb?.() || null),
    getAllianceName: (id) => (id && allianceMemStore?.get(id)?.name) || "",
    isOnline: (name) => !!worldClients?.has(name),
    getPid: (name) => playerIds?.ensure(name) || 0,
    resolvePid: (q) => playerIds?.usernameOf(q) || null,
  });

  return async function handleApiRequest(req, res) {
    if (req.headers.upgrade === "websocket") return false;

    const isProd = process.env.NODE_ENV === "production";
    const corsOrigin = process.env.CORS_ORIGIN || (isProd ? false : "*");
    if (corsOrigin && corsOrigin !== "*") {
      res.setHeader("Access-Control-Allow-Origin", corsOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
    } else if (!isProd) {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    const isSecureReq = isProd || req.headers["x-forwarded-proto"] === "https";
    const setRefreshCookie = (tokenVal) => {
      const secureFlag = isSecureReq ? "; Secure" : "";
      res.setHeader("Set-Cookie", `dk_refresh=${encodeURIComponent(tokenVal)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secureFlag}`);
    };
    const clearRefreshCookie = () => {
      const secureFlag = isSecureReq ? "; Secure" : "";
      res.setHeader("Set-Cookie", `dk_refresh=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`);
    };
    const isSameOriginCsrfSafe = () => {
      const origin = req.headers.origin;
      if (!origin) return true; // non-browser / same-origin fetch without Origin header
      if (corsOrigin && corsOrigin !== "*") {
        const allowed = corsOrigin.split(",").map(s => s.trim());
        if (allowed.includes(origin)) return true;
      }
      const host = req.headers.host;
      if (host) {
        try {
          if (new URL(origin).host === host) return true;
        } catch { /* ignore */ }
      }
      return !isProd;
    };
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Strict-Transport-Security", "max-age=31536000");
    res.setHeader("X-XSS-Protection", "0");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (req.method === "OPTIONS") {
      res.writeHead(204); res.end(); return true;
    }

    // فحص متزامن أولًا: بقية المسارات (مثل تسجيل الدخول) لا تنتظر أي await
    if (PROFILE_ROUTE_RE.test(String(req.url || "").split("?")[0]) && await handleProfileRoutes(req, res)) return true;

    // ═══════════════════════════════════════════════════════════════
    //  🛡️ تسجيل الدخول + إنشاء حساب (مع كلمة مرور حقيقية)
    //  ═══════════════════════════════════════════════════════════════
    //    - الحسابات القديمة (بدون كلمة مرور) تُرقى تلقائياً
    //    - الحسابات الجديدة تتطلب كلمة مرور (4 أحرف كحد أدنى)
    //    - السيرفر يُرجع passwordUpgraded: true عند ترقية حساب قديم
    // ═══════════════════════════════════════════════════════════════
    if (req.url === "/api/auth/login" && req.method === "POST") {
      const ip = getClientIp(req);
      if (!loginLimiters.has(ip + "_count")) loginLimiters.set(ip + "_count", 0);
      if (!loginLimiters.has(ip + "_time")) loginLimiters.set(ip + "_time", Date.now());
      const loginCount = loginLimiters.get(ip + "_count") + 1;
      const loginTime = loginLimiters.get(ip + "_time");
      if (Date.now() - loginTime > 60000) {
        loginLimiters.set(ip + "_count", 1);
        loginLimiters.set(ip + "_time", Date.now());
      } else if (loginCount > 5) {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "محاولات كثيرة جداً. انتظر دقيقة." }));
        // true: كان return فارغًا فيكمل الطلب للخادم الثابت ويكتب ترويسات مرتين → انهيار العملية
        return true;
      } else {
        loginLimiters.set(ip + "_count", loginCount);
      }
      let body = "";
      let size = 0;
      req.on("data", chunk => {
        size += chunk.length;
        if (size > 4096) { req.destroy(); return; }
        body += chunk;
      });
      req.on("end", async () => {
        try {
          const { username, password, isGuest, mode } = JSON.parse(body);
          if (!username || typeof username !== "string" || username.length < 2 || username.length > 30 || /[\/:;<>"']/.test(username)) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "invalid username" }));
            return;
          }
          const { generateToken, generateRefreshToken, hashPassword, comparePassword } = require("../network/auth");
          const sanitized = username.slice(0, 30);
          const pairKey = `${sanitized}|${ip}`;
          const failEntry = usernameFailLimiters.get(pairKey);
          const globalEntry = usernameGlobalFails.get(sanitized);
          const nowChk = Date.now();
          const pairLockedUntil = failEntry && failEntry.lockedUntil > nowChk ? failEntry.lockedUntil : 0;
          // القفل العام لا يمسّ إلا عنوانًا أخطأ على هذا الاسم من قبل
          const globalLockedUntil = failEntry && globalEntry && globalEntry.lockedUntil > nowChk ? globalEntry.lockedUntil : 0;
          const lockedUntil = Math.max(pairLockedUntil, globalLockedUntil);
          if (lockedUntil) {
            const waitSec = Math.ceil((lockedUntil - nowChk) / 1000);
            res.writeHead(429, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: `تم قفل المحاولات مؤقتاً. انتظر ${waitSec} ثانية.` }));
            return;
          }
          const existing = memStore.get(sanitized);

          // 🔒 حساب قديم بلا كلمة مرور (فارغة نصًا أو bcrypt("") أو بلا حقل): كان أي
          // شخص يعرف الاسم يدخل بأي كلمة مرور فتصبح كلمته هو. الآن لا دخول له بكلمة
          // مرور إطلاقًا: صاحبه يدخل بجلسته المحفوظة ويضع كلمة من «حماية الحساب»،
          // أو يعيّنها له صاحب اللعبة من /admin/mail.
          const isLegacyEmptyAccount = async (rec) => {
            if (!rec.password) return true;
            if (rec._legacyEmpty === false || !rec.password.startsWith("$2")) return false;
            const empty = await comparePassword("", rec.password);
            if (!empty) rec._legacyEmpty = false; // لا نعيد مقارنة bcrypt مكلفة في كل دخول
            return empty;
          };
          if (existing && await isLegacyEmptyAccount(existing)) {
            if (mode === "register") {
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "هذا الاسم مستخدم بالفعل" }));
              return;
            }
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "حساب قديم بلا كلمة مرور: افتح اللعبة من جهازك المعتاد وضع كلمة مرور من الإعدادات، أو راسل صاحب اللعبة", legacyNoPassword: true }));
            return;
          }

          if (existing && existing.password) {
            // طلب إنشاء حساب باسم موجود مسبقاً → رفض صريح بدل الدخول الصامت
            if (mode === "register") {
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "هذا الاسم مستخدم بالفعل" }));
              return;
            }
            // ── حساب موجود — تحقق من كلمة المرور ──
            let pwOk = false;
            let needsRehash = false;
            if (typeof password !== "string" || !password) {
              pwOk = false;
            } else if (existing.password.startsWith("$2")) {
              pwOk = await comparePassword(password, existing.password);
            } else {
              // كلمة مرور نصية قديمة جدًا: تُقبل مرة ثم تُشفَّر فورًا
              pwOk = password === existing.password;
              needsRehash = pwOk;
            }

            if (!pwOk) {
              const nowMs = Date.now();
              const bump = (map, key, threshold) => {
                const prev = map.get(key);
                const fresh = !prev || nowMs - prev.lastAttempt > LOGIN_FAIL_WINDOW_MS;
                const nextCount = (fresh ? 0 : prev.count) + 1;
                const lockMs = loginLockMs(nextCount, threshold);
                map.set(key, { count: nextCount, lockedUntil: lockMs > 0 ? nowMs + lockMs : 0, lastAttempt: nowMs });
              };
              bump(usernameFailLimiters, pairKey, LOGIN_PAIR_LOCK_AFTER);
              bump(usernameGlobalFails, sanitized, LOGIN_GLOBAL_LOCK_AFTER);
              res.writeHead(401, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "بيانات الدخول غير صحيحة" }));
              return;
            }

            usernameFailLimiters.delete(pairKey);

            if (needsRehash) {
              existing.password = await hashPassword(password);
              await require("../db/databaseHelper").savePlayer(sanitized, existing);
            }

            const tv = existing.tokenVersion || 1;
            const token = generateToken(sanitized, tv);
            const refreshTok = generateRefreshToken(sanitized, tv);
            setRefreshCookie(refreshTok);
            const response = { token, username: sanitized };
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(response));
            return;
          }

          // ── حساب جديد — يتطلب كلمة مرور ──
          if (!existing && mode === "login") {
            // رسالة موحدة لمنع كشف وجود الحساب (Account Enumeration)
            res.writeHead(401, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "بيانات الدخول غير صحيحة" }));
            return;
          }
          if (!existing) {
            if (!password || password.length < 4) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "كلمة المرور يجب أن تكون 4 أحرف على الأقل" }));
              return;
            }
            const pData = getDefaultPlayer(sanitized);
            pData._legacyEmpty = false;
            pData.password = await hashPassword(password);
            pData.isGuest = !!isGuest;
            // 💎 جواهر الترحيب يمنحها الخادم (كانت تُضاف على العميل في js/main.js)
            pData.gems = WELCOME_GEMS;
            // 🛡️ savePlayer تُزامن مع MongoDB أيضاً إن كان متصلاً (وليس فقط الذاكرة/SQLite) —
            // بدونها كانت كلمة المرور تُفقد نهائياً عند أي إعادة نشر إن كانت MONGO_URL مضبوطة
            // ولم تكن SQLite على قرص دائم.
            await require("../db/databaseHelper").savePlayer(sanitized, pData);
            const token = generateToken(sanitized, 1);
            const refreshTok = generateRefreshToken(sanitized, 1);
            setRefreshCookie(refreshTok);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ token, username: sanitized, isNew: true }));
            return;
          }
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid json" }));
        }
      });
      return true;
    }

    // 🔐 التحقق من صلاحية التوكن المحفوظ محلياً (للدخول التلقائي الصامت عند إعادة فتح اللعبة)
    if (req.url.split("?")[0] === "/api/auth/verify" && req.method === "GET") {
      const authHeader = req.headers["authorization"];
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ valid: false }));
        return true;
      }
      const { verifyToken, isTokenCurrent } = require("../network/auth");
      const result = verifyToken(authHeader.slice(7));
      const playerRecord = result.valid ? memStore.get(result.username) : null;
      const isValid = result.valid && isTokenCurrent(result, playerRecord);
      res.writeHead(isValid ? 200 : 401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ valid: isValid, username: isValid ? (result.username || null) : null }));
      return true;
    }

    // 🔄 تجديد Access Token عبر HttpOnly Refresh Cookie
    if (req.url.split("?")[0] === "/api/auth/refresh" && req.method === "POST") {
      if (!isSameOriginCsrfSafe()) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "csrf rejected" }));
        return true;
      }
      const { parseCookies, verifyRefreshToken, isTokenCurrent, generateToken, generateRefreshToken } = require("../network/auth");
      const cookies = parseCookies(req);
      const refreshTok = cookies.dk_refresh;
      if (!refreshTok) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "refresh token missing" }));
        return true;
      }
      const result = verifyRefreshToken(refreshTok);
      const playerRecord = result.valid ? memStore.get(result.username) : null;
      if (!result.valid || !isTokenCurrent(result, playerRecord)) {
        clearRefreshCookie();
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid refresh token" }));
        return true;
      }
      const tv = (playerRecord && playerRecord.tokenVersion) || 1;
      const newAccess = generateToken(result.username, tv);
      const newRefresh = generateRefreshToken(result.username, tv);
      setRefreshCookie(newRefresh);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ token: newAccess, username: result.username }));
      return true;
    }

    // 🔑 حماية الحساب: كلمة مرور جديدة. الضيف والحساب القديم بلا كلمة مرور لا يُطلب
    // منهما القديمة (لا يعرفانها)، وغيرهما يُطلب منه إثباتها.
    if (req.url.split("?")[0] === "/api/auth/change-password" && req.method === "POST") {
      if (!isSameOriginCsrfSafe()) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "csrf rejected" }));
        return true;
      }
      const { verifyToken, isTokenCurrent, hashPassword, comparePassword } = require("../network/auth");
      const authHeader = req.headers["authorization"];
      const auth = authHeader && authHeader.startsWith("Bearer ") ? verifyToken(authHeader.slice(7)) : { valid: false };
      const rec = auth.valid ? memStore.get(auth.username) : null;
      if (!rec || !isTokenCurrent(auth, rec)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "auth required" }));
        return true;
      }
      let body = "";
      let size = 0;
      req.on("data", chunk => {
        size += chunk.length;
        if (size > 2048) { req.destroy(); return; }
        body += chunk;
      });
      req.on("end", async () => {
        try {
          const parsed = JSON.parse(body || "{}");
          const newPw = typeof parsed.newPassword === "string" ? parsed.newPassword : "";
          const oldPw = typeof parsed.oldPassword === "string" ? parsed.oldPassword : "";
          if (newPw.length < 4 || newPw.length > 128) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "كلمة المرور يجب أن تكون 4 أحرف على الأقل" }));
            return;
          }
          const legacyEmpty = !rec.password || (rec._legacyEmpty !== false && rec.password.startsWith("$2") && await comparePassword("", rec.password));
          const freeChange = !!rec.isGuest || legacyEmpty;
          if (!freeChange) {
            const ok = rec.password.startsWith("$2") ? await comparePassword(oldPw, rec.password) : oldPw === rec.password;
            if (!ok) {
              res.writeHead(401, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "كلمة المرور الحالية غير صحيحة" }));
              return;
            }
          }
          rec.password = await hashPassword(newPw);
          rec._legacyEmpty = false;
          rec.isGuest = false;
          await require("../db/databaseHelper").savePlayer(auth.username, rec);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, username: auth.username }));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid json" }));
        }
      });
      return true;
    }

    // 🚪 تسجيل الخروج — إبطال جميع التوكنات السابقة برفع tokenVersion
    if (req.url.split("?")[0] === "/api/auth/logout" && req.method === "POST") {
      const authHeader = req.headers["authorization"];
      const { parseCookies, verifyToken, verifyRefreshToken, isTokenCurrent } = require("../network/auth");
      let result = { valid: false, username: null, tokenVersion: 0 };
      if (authHeader && authHeader.startsWith("Bearer ")) {
        result = verifyToken(authHeader.slice(7));
      } else {
        const cookies = parseCookies(req);
        if (cookies.dk_refresh) result = verifyRefreshToken(cookies.dk_refresh);
      }
      const playerRecord = result.valid ? memStore.get(result.username) : null;
      if (!result.valid || !isTokenCurrent(result, playerRecord)) {
        clearRefreshCookie();
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid token" }));
        return true;
      }
      if (playerRecord) {
        playerRecord.tokenVersion = (playerRecord.tokenVersion || 1) + 1;
        memStore.set(result.username, playerRecord);
        markDirty(result.username);
        if (databaseHelper.mongoConnected) {
          await Player.updateOne({ username: result.username }, { $set: { tokenVersion: playerRecord.tokenVersion } });
        }
      }
      // 🛡️ إبطال الجلسة يشمل الاتصالات الحية: إغلاق مقاعد WebSocket لنفس المستخدم
      // (كانToken الملغى يبقى صالحاً داخل اتصال قائم لأن الفحص عند الاتصال فقط).
      if (typeof onSessionRevoked === "function") {
        try { onSessionRevoked(result.username); } catch { /* لا نُفشل الخروج بسبب الإغلاق */ }
      }
      clearRefreshCookie();
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return true;
    }


    // 💰 أفعال الاستثمار وشجرة الترقيات والجيش والبطل والمتجر والتصنيع الموثوقة على الخادم
    const actionMatch = req.url.match(/^\/api\/players\/([a-zA-Z0-9_\-\.%\u0600-\u06FF]+)\/(invest|upgrade-tree|army-upgrade|hero-ability|shop-exchange|craft|buy-weapon)$/);
    if (actionMatch && req.method === "POST") {
      const raw = decodeURIComponent(actionMatch[1]);
      const actionKind = actionMatch[2];
      if (/[\/:;<>"']/.test(raw)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid username" }));
        return true;
      }
      const username = raw;
      const authHeader = req.headers["authorization"];
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "auth required" }));
        return true;
      }
      const { verifyToken, isTokenCurrent } = require("../network/auth");
      const auth = verifyToken(authHeader.slice(7));
      if (!auth.valid || auth.username !== username) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "forbidden" }));
        return true;
      }
      const existing = memStore.get(username);
      if (!isTokenCurrent(auth, existing)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "token revoked" }));
        return true;
      }
      let body = "";
      let size = 0;
      req.on("data", chunk => {
        size += chunk.length;
        if (size > 8192) { req.destroy(); return; }
        body += chunk;
      });
      req.on("end", async () => {
        try {
          const parsed = body ? JSON.parse(body) : {};
          const requestId = typeof parsed.requestId === "string" ? parsed.requestId : null;
          if (requestId) {
            const cached = getIdempotentResult(username, `${actionKind}:${requestId}`);
            if (cached) {
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify(cached));
              return;
            }
          }
          const player = existing || getDefaultPlayer(username);
          let result;
          if (actionKind === "invest") {
            if (parsed.action === "collect") {
              result = collectInvestments(player, Date.now(), requestId, parsed.investmentId || null);
            } else {
              result = buyInvestment(player, parsed.investmentId, requestId);
            }
          } else if (actionKind === "upgrade-tree") {
            result = upgradeTreeTrack(player, parsed.trackId, requestId);
          } else if (actionKind === "army-upgrade") {
            result = parsed.action === "training"
              ? upgradeArmyTraining(player, requestId)
              : upgradeArmyUnits(player, requestId);
          } else if (actionKind === "hero-ability") {
            result = useHeroAbilityServer(player, parsed.abilityKey, Date.now());
          } else if (actionKind === "shop-exchange") {
            result = applyShopExchange(player, parsed.exchangeId, requestId);
          } else if (actionKind === "craft") {
            result = applyCraftRecipe(player, parsed.recipeId, requestId);
          } else {
            const { WEAPON_DEFS } = require("../db/databaseHelper");
            result = applyBuyWeapon(player, parsed.weaponId, WEAPON_DEFS, requestId);
          }
          if (!result.ok) {
            res.writeHead(409, { "Content-Type": "application/json" });
            res.end(JSON.stringify(result));
            return;
          }
          if (actionKind === "craft") achievementStats.bump(player, "crafts");
          player.saveVersion = (player.saveVersion || 0) + 1;
          player.updatedAt = Date.now();
          memStore.set(username, player);
          markDirty(username);
          if (databaseHelper.mongoConnected) {
            await Player.updateOne({ username }, { $set: player }, { upsert: true });
          }
          const resp = { ...result, saveVersion: player.saveVersion };
          if (requestId) saveIdempotentResult(username, `${actionKind}:${requestId}`, resp);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(resp));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid json" }));
        }
      });
      return true;
    }

    // 🌙 المطالبة بمكافآت اللعب أثناء الغياب (حساب وصرف على الخادم مع منع التكرار)
    const offlineMatch = req.url.match(/^\/api\/players\/([a-zA-Z0-9_\-\.%\u0600-\u06FF]+)\/claim-offline$/);
    if (offlineMatch && req.method === "POST") {
      const raw = decodeURIComponent(offlineMatch[1]);
      if (/[\/:;<>"']/.test(raw)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid username" }));
        return true;
      }
      const username = raw;
      const authHeader = req.headers["authorization"];
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "auth required" }));
        return true;
      }
      const { verifyToken, isTokenCurrent } = require("../network/auth");
      const auth = verifyToken(authHeader.slice(7));
      if (!auth.valid || auth.username !== username) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "forbidden" }));
        return true;
      }
      const existing = memStore.get(username);
      if (!isTokenCurrent(auth, existing)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "token revoked" }));
        return true;
      }
      let body = "";
      let size = 0;
      req.on("data", chunk => {
        size += chunk.length;
        if (size > 8192) { req.destroy(); return; }
        body += chunk;
      });
      req.on("end", async () => {
        try {
          const parsed = body ? JSON.parse(body) : {};
          const requestId = typeof parsed.requestId === "string" ? parsed.requestId : null;
          if (requestId) {
            const cached = getIdempotentResult(username, requestId);
            if (cached) {
              res.writeHead(200, { "Content-Type": "application/json" });
              res.end(JSON.stringify(cached));
              return;
            }
          }
          const player = existing || getDefaultPlayer(username);
          const now = Date.now();
          const reward = computeServerOfflineRewards(player, now);
          if (!reward.eligible) {
            const resp = { ok: true, claimed: false, offlineCash: 0, offlineGold: 0, offlineFood: 0, realOfflineSeconds: reward.realOfflineSeconds };
            if (requestId) saveIdempotentResult(username, requestId, resp);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(resp));
            return;
          }
          player.cash = (Number(player.cash) || 0) + reward.offlineCash;
          player.gold = (Number(player.gold) || 0) + reward.offlineGold;
          player.food = Math.max(0, (Number(player.food) || 0) - reward.offlineFood);
          const materials = reward.offlineMaterials || {};
          for (const [res, amount] of Object.entries(materials)) {
            player[res] = (Number(player[res]) || 0) + amount;
          }
          player.lastOfflineClaimAt = now;
          player.last_active = now;
          player.saveVersion = (player.saveVersion || 0) + 1;
          player.updatedAt = now;
          memStore.set(username, player);
          markDirty(username);
          if (databaseHelper.mongoConnected) {
            await Player.updateOne({ username }, { $set: player }, { upsert: true });
          }
          recordEconomyEvent({
            username,
            action: "claim_offline",
            deltas: { cash: reward.offlineCash, gold: reward.offlineGold, food: -reward.offlineFood, ...materials },
            requestId,
          });
          const resp = {
            ok: true,
            claimed: true,
            offlineCash: reward.offlineCash,
            offlineGold: reward.offlineGold,
            offlineFood: reward.offlineFood,
            offlineMaterials: materials,
            realOfflineSeconds: reward.realOfflineSeconds,
            cash: player.cash,
            gold: player.gold,
            food: player.food,
            materials: Object.fromEntries(Object.keys(materials).map(r => [r, player[r]])),
            lastOfflineClaimAt: now,
            saveVersion: player.saveVersion,
          };
          if (requestId) saveIdempotentResult(username, requestId, resp);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(resp));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid json" }));
        }
      });
      return true;
    }

    const playerMatch = req.url.match(/^\/api\/players\/([a-zA-Z0-9_\-\.%\u0600-\u06FF]+)$/);
    if (playerMatch) {
      const raw = decodeURIComponent(playerMatch[1]);
      if (/[\/:;<>"']/.test(raw)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "invalid username" }));
        return true;
      }
      const username = raw;

      if (req.method === "GET") {
        // 🛡️ كان هذا المسار مفتوحاً بلا توكن: أي زائر يقرأ النقد والمخزون
        // والموقع والاستثمارات لكل لاعب. العميل لا يطلب إلا ملفه هو، لذا نطلب
        // توكناً صالحاً ونسمح بصاحبه فقط — أرخص إغلاق بلا كسر أي شاشة.
        const { verifyToken, isTokenCurrent } = require("../network/auth");
        const authHeader = req.headers["authorization"];
        const token = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
        const auth = token ? verifyToken(token) : { valid: false };
        if (!auth.valid || !isTokenCurrent(auth, memStore.get(auth.username))) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "auth required" }));
          return true;
        }
        if (String(auth.username).toLowerCase() !== String(username).toLowerCase()) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "forbidden" }));
          return true;
        }
        // 🔑 هل يحتاج الحساب كلمة مرور؟ (ضيف أو حساب قديم بلا كلمة) — لتذكير «احمِ حسابك»
        const recForPw = memStore.get(username);
        let needsPassword = false;
        if (recForPw) {
          if (recForPw.isGuest || !recForPw.password) needsPassword = true;
          else if (recForPw._legacyEmpty !== false && recForPw.password.startsWith("$2")) {
            const { comparePassword } = require("../network/auth");
            needsPassword = await comparePassword("", recForPw.password);
            if (!needsPassword) recForPw._legacyEmpty = false;
          }
        }
        if (!databaseHelper.mongoConnected) {
          let data = { ...(memStore.get(username) || getDefaultPlayer(username)) };
          data.needsPassword = needsPassword;
          delete data.password;
          delete data.token;
          delete data.tokenVersion;
          delete data._heroAbilityLastUsed;
          delete data.brDailyRewards;
          if (data.weapons) {
            data.weapons = data.weapons.map(w => ({
              id: w.id,
              starLevel: w.starLevel || 1,
              gemLevel: w.gemLevel || 1,
              level: w.level || 0,
              upgradeLevel: w.upgradeLevel || 0,
            }));
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(data));
          return true;
        }
        try {
          let data = await Player.findOne({ username }).lean();
          if (!data) data = getDefaultPlayer(username);
          delete data.password;
          delete data.token;
          delete data.tokenVersion;
          delete data._heroAbilityLastUsed;
          delete data.brDailyRewards;
          if (data.weapons) {
            data.weapons = data.weapons.map(w => ({
              id: w.id,
              starLevel: w.starLevel || 1,
              gemLevel: w.gemLevel || 1,
              level: w.level || 0,
              upgradeLevel: w.upgradeLevel || 0,
            }));
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(data));
        } catch (err) {
          logger.error({ err: err.message }, "API /api/players/:username GET query failed");
          captureException(err, { tags: { where: "api.players.get" } });
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: err.message }));
        }
        return true;
      }

      if (req.method === "POST") {
        // Verify auth
        const authHeader = req.headers["authorization"];
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "auth required" }));
          return true;
        }
        const { verifyToken, isTokenCurrent } = require("../network/auth");
        const auth = verifyToken(authHeader.slice(7));
        if (!auth.valid || auth.username !== username) {
          res.writeHead(403, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "forbidden" }));
          return true;
        }
        if (!isTokenCurrent(auth, memStore.get(username))) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "token revoked" }));
          return true;
        }
        let body = "";
        let size = 0;
        req.on("data", chunk => {
          size += chunk.length;
          if (size > 1_048_576) { req.destroy(); return; }
          body += chunk;
        });
        req.on("end", async () => {
          try {
            const rawData = JSON.parse(body);
            const data = sanitizePlayerData(rawData);
            const existing = memStore.get(username) || getDefaultPlayer(username);
            // 🛡️ ساعة الخادم هي المرجع الزمني — لا نثق بـlast_active القادم من العميل
            const serverNow = Date.now();
            const lastActive = serverNow;
            if (
              data.saveVersion !== undefined &&
              (existing.saveVersion || 0) > 0 &&
              data.saveVersion < existing.saveVersion
            ) {
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: "stale_save", serverVersion: existing.saveVersion }));
              return;
            }
            // مكافحة الغش — تحقق من معدل تغير الموارد
            const { validateResourceDelta, validateWeaponsChange, validateEquippedWeapon, validateProgressionChange, validateOasesChange, validateLandsStateChange, validateHeroChange, validateArmyChange, validateInvestmentsChange, validateUpgradesAndResearchChange } = require("../validation/player");
            const deltaCheck = validateResourceDelta(existing, data, serverNow);
            const { applyGemAllowance } = require("../validation/player");
            const gemCheck = applyGemAllowance(existing, data, serverNow);
            if (gemCheck.clamped > 0) {
              logger.warn({ username, clamped: gemCheck.clamped }, "AntiCheat: gems gain over daily allowance clamped");
            }
            if (gemCheck.gems !== undefined) data.gems = gemCheck.gems;
            // 🛡️ النقد والذهب والمستوى والقتلى: قصّ ما فوق الممكن بدل رفض الحفظ كله
            const { clampIncome, clampLevelXp, clampMaterials, clampArmyPower } = require("../validation/saveClamps");
            const incomeCheck = clampIncome(existing, data, serverNow);
            const matCheck = clampMaterials(existing, data, serverNow);
            const xpCheck = clampLevelXp(existing, data, serverNow);
            const powerCheck = clampArmyPower(existing, data, serverNow);
            if (Object.keys(incomeCheck.clamped).length || Object.keys(matCheck.clamped).length || xpCheck.clamped || powerCheck.clamped) {
              logger.warn({ username, income: incomeCheck.clamped, materials: matCheck.clamped, xp: xpCheck.clamped, power: powerCheck.clamped }, "AntiCheat: save gain clamped");
            }
            if (!deltaCheck.ok) {
              logger.warn({ username, reason: deltaCheck.reason }, "AntiCheat rejection");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: deltaCheck.reason }));
              return;
            }
            const weaponsCheck = validateWeaponsChange(existing, data);
            if (!weaponsCheck.ok) {
              logger.warn({ username, reason: weaponsCheck.reason }, "AntiCheat rejection (weapons)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: weaponsCheck.reason }));
              return;
            }
            const equipCheck = validateEquippedWeapon(existing, data);
            if (!equipCheck.ok) {
              logger.warn({ username, reason: equipCheck.reason }, "AntiCheat rejection (equip)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: equipCheck.reason }));
              return;
            }
            const progressionCheck = validateProgressionChange(existing, data);
            if (!progressionCheck.ok) {
              logger.warn({ username, reason: progressionCheck.reason }, "AntiCheat rejection (progression)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: progressionCheck.reason }));
              return;
            }
            const oasesCheck = validateOasesChange(existing, data);
            if (!oasesCheck.ok) {
              logger.warn({ username, reason: oasesCheck.reason }, "AntiCheat rejection (oases)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: oasesCheck.reason }));
              return;
            }
            const landsCheck = validateLandsStateChange(existing, data);
            if (!landsCheck.ok) {
              logger.warn({ username, reason: landsCheck.reason }, "AntiCheat rejection (landsState)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: landsCheck.reason }));
              return;
            }
            const heroCheck = validateHeroChange(existing, data);
            if (!heroCheck.ok) {
              logger.warn({ username, reason: heroCheck.reason }, "AntiCheat rejection (hero)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: heroCheck.reason }));
              return;
            }
            const armyCheck = validateArmyChange(existing, data);
            if (!armyCheck.ok) {
              logger.warn({ username, reason: armyCheck.reason }, "AntiCheat rejection (army)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: armyCheck.reason }));
              return;
            }
            const investCheck = validateInvestmentsChange(existing, data);
            if (!investCheck.ok) {
              logger.warn({ username, reason: investCheck.reason }, "AntiCheat rejection (investments)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: investCheck.reason }));
              return;
            }
            const upgResCheck = validateUpgradesAndResearchChange(existing, data);
            if (!upgResCheck.ok) {
              logger.warn({ username, reason: upgResCheck.reason }, "AntiCheat rejection (upgrades/research)");
              res.writeHead(409, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ error: upgResCheck.reason }));
              return;
            }
            // 📊 تحليل مجهول: انتقال isNewPlayer من true إلى false = أكمل FTUE فعلاً لأول مرة
            if (analytics && existing.isNewPlayer !== false && data.isNewPlayer === false) {
              analytics.track("ftue_completed");
            }
            // 🏗️ سجل القرى على الخادم: يُبنى من الحفظ الحالي قبل الدمج (مرة واحدة للحسابات القديمة)
            const villageServer = require("../logic/villageServer");
            villageServer.stateOf(existing);
            // 🎁 المخزون: الحفظ لا يرفع العدد ولا يضيف عناصر (server/logic/itemDrops.js)
            const invClamped = require("../logic/itemDrops").enforceSaveInventory(existing, data);
            if (invClamped) {
              logger.warn({ username }, "AntiCheat: inventory from save clamped to server record");
            }
            const merged = { ...existing };
            for (const [k, v] of Object.entries(data)) {
              if (v !== undefined && !SERVER_OWNED_SAVE_KEYS.has(k)) merged[k] = v;
            }
            // إعادة ميلاد مقبولة (تحقق منها validateProgressionChange) تبدأ القرى من الوادي
            if ((Number(data.prestigeLevel) || 0) > (Number(existing.prestigeLevel) || 0)) villageServer.resetVillages(merged);
            if (villageServer.enforceSave(merged)) {
              logger.warn({ username }, "AntiCheat: village levels from save replaced by server record");
            }
            merged.last_active = lastActive;
            merged.gemAllowance = gemCheck.allowance;
            // 🏆 ما اكتسبه من نقد وذهب (بعد القص) لإنجازات «اجمع»
            achievementStats.bump(merged, "cashEarned", (Number(merged.cash) || 0) - (Number(existing.cash) || 0));
            achievementStats.bump(merged, "goldEarned", (Number(merged.gold) || 0) - (Number(existing.gold) || 0));
            if (incomeCheck.touched) merged.econAt = serverNow;
            if (matCheck.touched) merged.matAt = serverNow;
            merged.powerAllow = powerCheck.allow;
            if (xpCheck.touched) merged.xpAt = serverNow;
            merged.lastOfflineClaimAt = Math.max(existing.lastOfflineClaimAt || 0, data.lastOfflineClaimAt || 0);
            // نرفع saveVersion فقط في الحفظات المُعنونة بـ saveVersion (مثل saveToDB) —
            // التحديثات الجزئية السريعة مثل الموقع (sendPositionUpdate) لا ترفع الإصدار
            // حتى لا تُفسد نسخة تبويب العميل النشط وتُسبّب رفض 409 دائم لكل الحفظات اللاحقة.
            if (data.saveVersion !== undefined) {
              merged.saveVersion = (existing.saveVersion || 0) + 1;
            }
            merged.updatedAt = Date.now();
            if (data.cash !== undefined || data.gold !== undefined || data.gems !== undefined) {
              const deltas = {};
              if (data.cash !== undefined && data.cash !== existing.cash) deltas.cash = data.cash - (existing.cash || 0);
              if (data.gold !== undefined && data.gold !== existing.gold) deltas.gold = data.gold - (existing.gold || 0);
              if (data.gems !== undefined && data.gems !== existing.gems) deltas.gems = data.gems - (existing.gems || 0);
              if (Object.keys(deltas).length > 0) {
                recordEconomyEvent({ username, action: "player_save", deltas });
              }
            }
            // ⏳ البحث ملك الخادم: مستوياته والبحث الجاري لا تُقبل من الحفظ،
            // بل تُعاد من الحالة الموثوقة (research_start/finish_now على WS).
            {
              const { migrateResearch, settleResearch } = require("../db/research");
              const srv = {
                research: existing.research, researchTree: existing.researchTree,
                researchActive: existing.researchActive, researchServer: existing.researchServer,
              };
              migrateResearch(srv);
              settleResearch(srv);
              merged.research = srv.research;
              merged.researchActive = srv.researchActive;
              merged.researchServer = true;
              const tree = (data.researchTree && typeof data.researchTree === "object") ? data.researchTree : (existing.researchTree || {});
              merged.researchTree = { ...tree, research: { ...srv.research }, active: srv.researchActive };
            }
            memStore.set(username, merged);
            markDirty(username);
            if (databaseHelper.mongoConnected) {
              await Player.updateOne(
                { username },
                { $set: merged },
                { upsert: true }
              );
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, ...(gemCheck.clamped > 0 ? { gems: merged.gems } : {}), ...(incomeCheck.clamped.cash ? { cash: merged.cash } : {}), ...(incomeCheck.clamped.gold ? { gold: merged.gold } : {}), ...(matCheck.clamped.scrolls ? { scrolls: merged.scrolls } : {}), ...(invClamped ? { inventory: merged.inventory } : {}), ...(matCheck.clamped.hammers ? { hammers: merged.hammers } : {}), ...(xpCheck.clamped ? { level: merged.level, xp: merged.xp } : {}), saveVersion: merged.saveVersion, updatedAt: merged.updatedAt }));
        } catch (err) {
            logger.warn({ err: err.message }, "API save validation error");
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: err.message || "invalid json" }));
          }
        });
        return true;
      }
    }

    // 📊 شكل موحّد لمدخل لوحة الترتيب. العميل يقرأ army_power و cash،
    // لكن مسار الذاكرة كان يُرسل power فقط → كان الجميع يظهر بصفر.
    // 👻 الترتيب للاعبين الحقيقيين: ضيف لم يتجاوز المستوى 5 (جرّب وغادر) لا يظهر
    const rankable = (p) => !!p?.username && !(p.isGuest && (Number(p.level) || 1) < 5);
    const toLeaderboardEntry = (p) => ({
      username: p.username,
      power: p.army_power || 0,
      army_power: p.army_power || 0,
      cash: Math.round(p.cash || 0),
      kills: p.kills || 0,
      level: p.level || 1,
      oases: Array.isArray(p.oases) ? p.oases.length : (p.oases || 0),
      ...avatarFields(p),
    });

    if (req.url.startsWith("/api/leaderboard") && req.method === "GET") {
      const urlObj = new URL(req.url, `http://${req.headers.host}`);
      const sortBy = urlObj.searchParams.get("sort") || "power";

      // 🏆 ترتيب موسم الحرب الحالي (نقاط يحسبها الخادم من جولات الأنماط)
      if (sortBy === "season") {
        const key = Math.floor(Date.now() / (30 * 24 * 60 * 60 * 1000));
        const source = databaseHelper.mongoConnected
          ? await Player.find({}, { username: 1, warSeason: 1, isGuest: 1, level: 1, profile: 1, avatarV: 1, _id: 0 }).lean().catch(() => [])
          : Array.from(memStore.values());
        const sorted = source
          .filter(rankable)
          .map(p => ({ username: p.username, level: p.level || 1, value: p.warSeason?.key === key ? Math.floor(Number(p.warSeason.points) || 0) : 0, ...avatarFields(p) }))
          .filter(p => p.username && p.value > 0)
          .sort((a, b) => b.value - a.value)
          .slice(0, 20);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(sorted));
        return true;
      }

      // ⚔️ أبطال أنماط الحرب: أفضل رقم يسجله الخادم (pveModeRewards → modeBests)
      if (sortBy === "horde" || sortBy === "cave" || sortBy === "extraction") {
        const source = databaseHelper.mongoConnected
          ? await Player.find({}, { username: 1, modeBests: 1, isGuest: 1, level: 1, profile: 1, avatarV: 1, _id: 0 }).lean().catch(() => [])
          : Array.from(memStore.values());
        const sorted = source
          .filter(rankable)
          .map(p => ({ username: p.username, level: p.level || 1, value: Math.floor(Number(p.modeBests?.[sortBy]) || 0), ...avatarFields(p) }))
          .filter(p => p.username && p.value > 0)
          .sort((a, b) => b.value - a.value)
          .slice(0, 20);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(sorted));
        return true;
      }

      // 🔥 ترتيب أسبوعي — يُصفَّر تلقائياً كل أسبوع (قتلات هذا الأسبوع فقط)
      if (sortBy === "weekly") {
        const nowWeek = Math.floor(Date.now() / (7 * 24 * 3600 * 1000));
        const weeklyValue = (p) => (p.weekKey === nowWeek ? (p.weeklyKills || 0) : 0);
        const source = databaseHelper.mongoConnected
          ? await Player.find({}, { username: 1, weeklyKills: 1, weekKey: 1, army_power: 1, isGuest: 1, level: 1, profile: 1, avatarV: 1, _id: 0 }).lean().catch(() => [])
          : Array.from(memStore.values());
        const sorted = source
          .filter(rankable)
          .map(p => ({ username: p.username, level: p.level || 1, weeklyKills: weeklyValue(p), army_power: p.army_power || 0, ...avatarFields(p) }))
          .sort((a, b) => b.weeklyKills - a.weeklyKills)
          .slice(0, 50);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(sorted));
        return true;
      }

      const sortField = sortBy === "kills" ? "kills" : sortBy === "level" ? "level" : sortBy === "oases" ? "oases" : "army_power";
      if (!databaseHelper.mongoConnected) {
        const sorted = Array.from(memStore.values())
          .filter(rankable)
          .sort((a, b) => (b[sortField] || 0) - (a[sortField] || 0))
          .slice(0, 50)
          .map(toLeaderboardEntry);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(sorted));
        return true;
      }
      try {
        const projection = { username: 1, _id: 0, army_power: 1, cash: 1, kills: 1, level: 1, oases: 1, isGuest: 1, profile: 1, avatarV: 1 };
        const entries = await Player.find({}, projection)
          .sort({ [sortField]: -1 })
          .limit(150)
          .lean();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(entries.filter(rankable).slice(0, 50).map(toLeaderboardEntry)));
      } catch (err) {
        logger.error({ err: err.message }, "API /api/leaderboard query failed");
        captureException(err, { tags: { where: "api.leaderboard" } });
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return true;
    }

    const rewardStatusMatch = req.url.match(/^\/api\/rewards\/status\/([a-zA-Z0-9_\-\.%\u0600-\u06FF]+)$/);
    if (rewardStatusMatch && req.method === "GET") {
      const uname = decodeURIComponent(rewardStatusMatch[1]);
      const pData = memStore.get(uname) || getDefaultPlayer(uname);
      const { canClaimReward } = require("../logic/rewards");
      const canClaim = canClaimReward(pData);
      const remainingMs = canClaim ? 0 : (4 * 60 * 60 * 1000) - (Date.now() - (pData.lastGiftClaimedTimestamp || 0));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ canClaim, remainingMs }));
      return true;
    }

    const rewardClaimMatch = req.url.match(/^\/api\/rewards\/claim\/([a-zA-Z0-9_\-\.%\u0600-\u06FF]+)$/);
    if (rewardClaimMatch && req.method === "POST") {
      const uname = decodeURIComponent(rewardClaimMatch[1]);
      const authHeader = req.headers["authorization"];
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Authentication required" }));
        return true;
      }
      const { verifyToken } = require("../network/auth");
      const tokenResult = verifyToken(authHeader.slice(7));
      if (!tokenResult.valid || tokenResult.username !== uname) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Forbidden" }));
        return true;
      }
      const pData = memStore.get(uname) || getDefaultPlayer(uname);
      const result = claimReward(pData);
      memStore.set(uname, pData);
      markDirty(uname);
      if (result.claimed && databaseHelper.mongoConnected) {
        await Player.updateOne({ username: uname }, { $set: pData }, { upsert: true });
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(result));
      return true;
    }

    const achClaimMatch = req.url.match(/^\/api\/players\/([a-zA-Z0-9_\-\.%\u0600-\u06FF]+)\/claim-achievement$/);
    if (achClaimMatch && req.method === "POST") {
      const uname = decodeURIComponent(achClaimMatch[1]);
      const authHeader = req.headers["authorization"];
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Authentication required" }));
        return true;
      }
      const { verifyToken } = require("../network/auth");
      const tokenResult = verifyToken(authHeader.slice(7));
      if (!tokenResult.valid || tokenResult.username !== uname) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Forbidden" }));
        return true;
      }
      let body = "";
      let size = 0;
      req.on("data", (chunk) => {
        size += chunk.length;
        if (size > 8192) {
          req.destroy();
          return;
        }
        body += chunk;
      });
      req.on("end", async () => {
        try {
          const parsed = body ? JSON.parse(body) : {};
          const achievementId = parsed.achievementId;
          if (!achievementId) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "achievementId required" }));
            return;
          }
          if (!achievementRewards) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "achievement system unavailable" }));
            return;
          }
          const result = achievementRewards.claimAchievement(uname, achievementId);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify(result));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid json" }));
        }
      });
      return true;
    }

    if (req.url === "/api/buildings" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(BUILDING_DEFS));
      return true;
    }

    if (req.url === "/api/research" && req.method === "GET") {
      const { RESEARCH_DEFS } = require("../db/research");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(RESEARCH_DEFS));
      return true;
    }

    if (req.url === "/api/weapons/defs" && req.method === "GET") {
      const { WEAPON_DEFS } = require("../db/databaseHelper");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(WEAPON_DEFS));
      return true;
    }

    // ═══════════════════════════════════════════════════════════════
    //  🔔 اشتراك إشعارات Push (Web Push / VAPID)
    // ═══════════════════════════════════════════════════════════════
    // 🔔 المفتاح العام للإشعارات (عام بطبيعته) — العميل يطلبه بدل تضمينه وقت البناء
    if (req.url === "/api/push/key" && req.method === "GET") {
      const push = require("../push");
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" });
      res.end(JSON.stringify({ enabled: push.enabled, key: push.publicKey }));
      return true;
    }

    if (req.url === "/api/push/subscribe" && req.method === "POST") {
      const authHeader = req.headers["authorization"];
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "auth required" }));
        return true;
      }
      const { verifyToken } = require("../network/auth");
      const auth = verifyToken(authHeader.slice(7));
      if (!auth.valid) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "forbidden" }));
        return true;
      }
      let body = "";
      let size = 0;
      req.on("data", chunk => {
        size += chunk.length;
        if (size > 8192) { req.destroy(); return; }
        body += chunk;
      });
      req.on("end", async () => {
        try {
          const { subscription } = JSON.parse(body);
          if (!subscription || typeof subscription !== "object" || !subscription.endpoint) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "invalid subscription" }));
            return;
          }
          const username = auth.username;
          const existing = memStore.get(username) || getDefaultPlayer(username);
          existing.pushSubscription = subscription;
          memStore.set(username, existing);
          markDirty(username);
          if (databaseHelper.mongoConnected) {
            await Player.updateOne({ username }, { $set: { pushSubscription: subscription } }, { upsert: true });
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid json" }));
        }
      });
      return true;
    }

    // ═══════════════════════════════════════════════════════════════
    //  🛡️ استقبال أخطاء العميل (بديل Sentry عند غياب SENTRY_DSN)
    // ═══════════════════════════════════════════════════════════════
    if (req.url === "/api/logs" && req.method === "POST") {
      const ip = getClientIp(req);
      let limiter = clientLogLimiters.get(ip);
      if (!limiter) { limiter = makeRateLimiter({ maxPerSec: 2 }); clientLogLimiters.set(ip, limiter); }
      clientLogLimitersLastUsed.set(ip, Date.now());
      if (!limiter()) {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "too many requests" }));
        return true;
      }
      let body = "";
      let size = 0;
      req.on("data", chunk => {
        size += chunk.length;
        if (size > 8192) { req.destroy(); return; }
        body += chunk;
      });
      req.on("end", () => {
        try {
          const payload = JSON.parse(body);
          logger.warn({ clientError: payload.error, sessionId: payload.sessionId }, "Client-reported error");
        } catch { /* تجاهل حمولة غير صالحة */ }
        res.writeHead(204);
        res.end();
      });
      return true;
    }

    if (req.url === "/health") {
      const buildInfo = getBuildInfo();
      const healthData = {
        status: "ok",
        mongo: databaseHelper.mongoConnected ? "connected" : "unavailable",
        uptime: process.uptime(),
        tickRate: 1000 / TICK_MS,
        build: buildInfo.commit || "unknown",
        builtAt: buildInfo.builtAt || null,
      };
      if (metrics.enabled) {
        healthData.p95_latency_ms = metrics.getP95Latency();
        healthData.tick_drift_ms = metrics.getTickDrift();
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(healthData));
      return true;
    }

    if (req.url === "/metrics" && req.method === "GET") {
      if (!metrics.enabled) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Metrics disabled");
        return true;
      }
      const adminKey = process.env.ADMIN_KEY;
      // 🛡️ في الإنتاج بلا ADMIN_KEY، /metrics كانت تصبح عامة بالكامل بلا أي
      // مصادقة (تكشف latency/tick drift/حالة التشغيل لأي زائر) — الآن تُرفض
      // بالكامل (fail closed) بدل السماح المفتوح (fail open) عند غياب المفتاح
      if (!adminKey) {
        if (isProd) {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Metrics disabled");
          return true;
        }
      } else {
        const authHeader = req.headers["authorization"];
        if (!authHeader || authHeader !== `Bearer ${adminKey}`) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "admin key required" }));
          return true;
        }
      }
      res.writeHead(200, { "Content-Type": metrics.getContentType() });
      res.end(await metrics.getMetricsText());
      return true;
    }

    if (req.url === "/version") {
      const { BUILD_ID } = require("../config");
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
      res.end(JSON.stringify({ buildId: BUILD_ID }));
      return true;
    }

    return false;
  };
}

module.exports = {
  SERVER_OWNED_SAVE_KEYS, createApiRoutes };

"use strict";

require("dotenv").config({ path: require("path").join(__dirname, ".env") });
const fs = require("fs");
const { WebSocketServer } = require("ws");
const logger = require("./server/logger");

const {
  PORT, USE_HTTPS, CERT_DIR, DATA_DIR,
  WORLD_W, TICK_MS, RATE_LIMIT_WINDOW, RATE_LIMIT_MAX,
  SIM_OWNER, getClientIp,
} = require("./server/config");
const broadcastBus = require("./server/network/broadcastBus");

let server;
if (USE_HTTPS) {
  const https = require("https");
  const domain = process.env.DOMAIN || "localhost";
  let certPath = `${CERT_DIR}/${domain}`;
  let key, cert;
  try {
    key = fs.readFileSync(`${certPath}/privkey.pem`);
    cert = fs.readFileSync(`${certPath}/fullchain.pem`);
  } catch {
    logger.warn({ certPath }, "SSL certs not found, falling back to HTTP");
  }
  if (key && cert) {
    server = https.createServer({ key, cert });
  } else {
    server = require("http").createServer();
  }
} else {
  server = require("http").createServer();
}

// 🛡️ الافتراضي في مكتبة ws هو 100MB: كانت الرسالة تُستلم كاملة في الذاكرة قبل
// فحص الحجم في worldHandler. 20KB تكفي أكبر رسالة شرعية (إشارة الصوت حتى 16KB).
const WS_MAX_PAYLOAD = 20 * 1024;
// 🗜️ ضغط رسائل WebSocket (permessage-deflate، تدعمه كل المتصفحات): مواضع الوحوش
// واللاعبين أرقام متكررة تنضغط لنحو الربع، فتصل أسرع على شبكة الجوال الضعيفة.
// الرسائل الصغيرة (<256 بايت) تُرسل بلا ضغط. maxPayload يُطبّق بعد فك الضغط.
// WS_DEFLATE=0 يطفئه.
const WS_DEFLATE = process.env.WS_DEFLATE !== "0" ? {
  threshold: 256,
  serverMaxWindowBits: 13,
  zlibDeflateOptions: { level: 3, memLevel: 7 },
  concurrencyLimit: 8,
} : false;
const wss = new WebSocketServer({ server, maxPayload: WS_MAX_PAYLOAD, perMessageDeflate: WS_DEFLATE });

// 🛡️ حد أقصى لعدد اتصالات WebSocket المتزامنة من نفس IP — انظر التعليق في الملف
const { createConnectionLimiter } = require("./server/network/connectionLimiter");
const wsConnectionLimiter = createConnectionLimiter();

try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (e) { logger.warn({ err: e.message }, "Cannot create DATA_DIR"); }

const databaseHelper = require("./server/db/databaseHelper");
const {
  memStore, getDefaultPlayer, markDirty,
} = databaseHelper;

const {
  computeArmyYardUpgradeCost, computeArmyYardStats,
  computeKnowledgeUpgradeCost, computeKnowledgeBonuses,
} = require("./server/logic/formulas");

const { claimReward } = require("./server/logic/rewards");
const { applyWeaponUpgrade, computeWeaponDamageWithUpgrades } = require("./server/logic/weaponUpgrade");
const { applyBuildingUpgrade, BUILDING_DEFS } = require("./server/db/buildings");
const { sanitizePlayerData } = require("./server/validation/player");
const metrics = require("./server/metrics");

// 🔢 رقم هوية رقمي لكل لاعب (8 خانات) + 🤝 الأصدقاء — كلها من الخادم
// الترحيل هنا قبل أي إخلاء من الذاكرة: كل اللاعبين محمّلون من SQLite الآن
const { createPlayerIds } = require("./server/logic/playerIds");
const { createFriends } = require("./server/logic/friends");
const playerIds = createPlayerIds({ memStore, markDirty });
{
  const assigned = playerIds.migrate();
  if (assigned) logger.info({ assigned, total: playerIds.size() }, "Assigned numeric player IDs");
}
const friends = createFriends({ memStore, markDirty, playerIds });

const worldMonsters = [];
const worldDrops = [];
const WORLD_W2 = 2400, WORLD_H2 = 2400;
// 🛡️ واحة الأمان: معين بشكل الحصن المرسوم (مطابق لـ js/world.js safeZone)
const SAFE_ZONE = require("./server/logic/safeZone").makeSafeZone(WORLD_W2, WORLD_H2);
const worldClients = new Map();

// 🐫 القوافل العشوائية — يجب إنشاؤها قبل combatLoop لأن حلقة الوحوش تستدعي
// stepCaravanGuards في كل تكة (300ms) لتحريك القافلة كوحدة واحدة A→B.
const { createCaravanManager } = require("./server/logic/caravan-manager");
const avgOnlineLevel = () => {
  let n = 0, sum = 0;
  worldClients.forEach((c) => { if (!c._disconnectedAt) { n++; sum += c.level || 1; } });
  return n ? sum / n : 1;
};
const caravanManager = createCaravanManager({
  worldMonsters, worldClients, WORLD_W2, WORLD_H2, memStore,
  markDirty, safeZone: SAFE_ZONE, getAverageLevel: avgOnlineLevel,
});

// 🗺️ أحداث الخريطة المشتركة: صناديق الكنز وزعيم الخريطة الجماعي (الخادم هو المرجع)
const { createMapChests } = require("./server/logic/mapChests");
const mapChests = createMapChests({ W: WORLD_W2, H: WORLD_H2, safeZone: SAFE_ZONE });
mapChests.init();
const { createMapBoss } = require("./server/logic/mapBoss");
const { computePlayerStats: statsForBoss } = require("./server/logic/formulas");
const sendWorld = (name, obj) => {
  const c = worldClients.get(name);
  if (c && !c._disconnectedAt && c.ws.readyState === 1) c.ws.send(JSON.stringify(obj));
};
const mapBoss = createMapBoss({
  worldMonsters, worldClients, memStore, markDirty, W: WORLD_W2, H: WORLD_H2, safeZone: SAFE_ZONE,
  // ضرر/ثانية تقديري: القائد ~1.25 ضربة/ث بضرر الخادم الموثوق + الجيش
  dpsEstimate: (p) => { try { const s = statsForBoss(p); return s.totalDamage * s.pveMult * 1.8 + 20; } catch { return 50; } },
  // الضربة الأرضية: 15% من صحة أقوى بطل متصل (خطرة على من يقاتله وحده). صحة البطل
  // وحده: ثكنات الجيش (+500 لكل مستوى) كانت تدخل هنا فتقتل الضربة كل من حوله فورًا
  bossDamageFor: (list) => {
    let hp = 120;
    for (const p of list) { try { hp = Math.max(hp, statsForBoss(p).heroMaxHp); } catch { /* لاعب ناقص البيانات */ } }
    return Math.round(hp * 0.15);
  },
  broadcast: (obj) => {
    const msg = JSON.stringify(obj);
    worldClients.forEach((c) => { if (!c._disconnectedAt && c.ws.readyState === 1) c.ws.send(msg); });
  },
  sendTo: sendWorld,
  onEvent: (...a) => retentionHub?.onEvent(...a),
});
// ⛏️ مناجم الخريطة: جمع مشترك يتنافس عليه اللاعبون
const { createMapMines } = require("./server/logic/mapMines");
const mapMines = createMapMines({
  worldClients, memStore, markDirty, sendTo: sendWorld,
  broadcast: (obj) => { const msg = JSON.stringify(obj); worldClients.forEach((c) => { if (!c._disconnectedAt && c.ws.readyState === 1) c.ws.send(msg); }); },
  isDowned: require("./server/logic/raidPvp").isDowned,
  // من لا يجوز قتاله لا يعطّل المنجم على غيره
  shielded: (a, b, t) => {
    const lv = (c) => Number(memStore.get(c.username)?.level ?? c.level) || 1;
    return (a.protectedUntil || 0) > t || (b.protectedUntil || 0) > t || !!require("./server/network/worldHandler").newbieShieldReason(lv(a), lv(b));
  },
});
// 🗺️ خريطة الكنز: قطعها من الوحوش واللص والزعيم، ثم حفر مع الفريق
const { createMapTreasure } = require("./server/logic/mapTreasure");
const mapTreasure = createMapTreasure({
  worldClients, memStore, markDirty, sendTo: sendWorld, W: WORLD_W2, H: WORLD_H2, safeZone: SAFE_ZONE,
  isDowned: require("./server/logic/raidPvp").isDowned,
});
// 🏃 لص الذهب الهارب (لا يزاحم زعيم الخريطة)
const { createMapThief } = require("./server/logic/mapThief");
const mapThief = createMapThief({
  worldMonsters, worldClients, memStore, markDirty, sendTo: sendWorld, W: WORLD_W2, H: WORLD_H2, safeZone: SAFE_ZONE,
  isBusy: () => mapBoss.publicState().phase !== "idle",
  broadcast: (obj) => { const msg = JSON.stringify(obj); worldClients.forEach((c) => { if (!c._disconnectedAt && c.ws.readyState === 1) c.ws.send(msg); }); },
  onEvent: (...a) => retentionHub?.onEvent(...a),
  onCaught: (name, t) => mapTreasure.addPiece(name, t),
});
if (process.env.NODE_ENV !== "production" && Number(process.env.MAP_THIEF_SOON_MS) > 0) {
  setTimeout(() => mapThief.soon(), Number(process.env.MAP_THIEF_SOON_MS));
}
// 🧪 تجربة محلية فقط: MAP_BOSS_SOON_MS=20000 يبدأ عدّ الزعيم بعد 20 ثانية من الإقلاع
if (process.env.NODE_ENV !== "production" && Number(process.env.MAP_BOSS_SOON_MS) > 0) {
  setTimeout(() => mapBoss.forceSoon(), Number(process.env.MAP_BOSS_SOON_MS));
}

// 📊 تحليلات مجهولة الهوية — لا اسم مستخدم ولا IP، فقط أحداث لمعرفة نقاط ترك اللعب
const { createAnalytics } = require("./server/logic/analytics");
const { getGlobalStateStore } = require("./server/db/globalState");
const analytics = createAnalytics({ stateStore: getGlobalStateStore() });

// 💀 عقوبة الموت خارج الواحة — سيرفر-موثوق بالكامل (لا economy.add على العميل)
const { createDeathManager } = require("./server/logic/death-manager");
const deathManager = createDeathManager({
  worldClients, memStore, getDefaultPlayer, markDirty, SAFE_ZONE, analytics,
});

const { createCombatLoop } = require("./server/logic/combatLoop");
const combatSystem = createCombatLoop({
  WORLD_W, TICK_MS, worldMonsters, worldClients, SAFE_ZONE, WORLD_W2, WORLD_H2,
  broadcastBus, isOwner: SIM_OWNER, caravanManager, mapBoss, mapChests, mapMines, mapThief, mapTreasure,
});
if (SIM_OWNER) caravanManager.initCaravans();

const {
  TRIBAL_RANKS, getRank, createAllianceRecord, saveAlliance, getAlliance,
  getAllianceIdByName, nameTaken, searchAlliancesByName, deleteAlliance, escapeHtml,
} = require("./server/db/allianceHelper");
const { createAllianceManager } = require("./server/logic/allianceManager");
const allianceManager = createAllianceManager({
  worldClients, memStore, markDirty, getDefaultPlayer,
  TRIBAL_RANKS, getRank, createAllianceRecord, saveAlliance, getAlliance,
  getAllianceIdByName, nameTaken, searchAlliancesByName, deleteAlliance, escapeHtml,
});

const { createWarManager } = require("./server/logic/warManager");
const warManager = createWarManager({
  worldClients,
  broadcastChat: (message) => {
    const msg = JSON.stringify(message);
    worldClients.forEach((c) => {
      if (c.ws.readyState === 1) c.ws.send(msg);
    });
  },
  memStore, getDefaultPlayer, markDirty,
  getMyAlliance: allianceManager.getMyAlliance,
  getTribePower: allianceManager.getTribePower,
  getAlliance,
});

// 🏆 مزاد الجمعة الأسطوري — نسخة واحدة فقط (SIM_OWNER) تشغّل المؤقّت لتفادي مزادات مكررة
const { createAuctionManager } = require("./server/logic/auction-manager");
const auctionManager = createAuctionManager({ worldClients, memStore, getDefaultPlayer, markDirty, analytics });
if (SIM_OWNER) auctionManager.scheduleNextAuction();

// 🏅 لوحة الشرف الحية — تُعاد حسابها كل 60 ثانية على نسخة واحدة فقط
const { allianceMemStore } = require("./server/db/allianceHelper");
const { createLeaderboardManager } = require("./server/logic/leaderboard-manager");
const leaderboardManager = createLeaderboardManager({ worldClients, memStore, allianceMemStore, allianceManager });
if (SIM_OWNER) leaderboardManager.start();

// 🎨 متجر المظاهر — بصري بحت، يخصم gems فقط (لا بيع قوة إطلاقاً)
const { createCosmeticsShop } = require("./server/logic/cosmetics-shop");
const cosmeticsShop = createCosmeticsShop({ memStore, getDefaultPlayer, markDirty });

// 🏛️ رحلة الشيخ — فتح المسار المميز الموسمي فقط، لا بيع قوة
const { createSeasonPass } = require("./server/logic/season-pass");
const seasonPassManager = createSeasonPass({ memStore, getDefaultPlayer, markDirty });

// 🏪 سوق الصحراء — المال سيرفر-موثوق بالكامل (خصم من المشتري + إضافة فعلية للبائع)
const { createMarketManager } = require("./server/logic/market-manager");
const marketManager = createMarketManager({ worldClients, memStore, getDefaultPlayer, markDirty });
setInterval(() => marketManager.cleanupExpired(), 5 * 60 * 1000); // فحص القوائم المنتهية كل 5 دقائق

// 🏛️ مجلس الشيوخ — مكافآت العودة اليومية سيرفر-موثوقة بالكامل (lastClaimDate/streak في memStore)
const { createDailyLoginManager } = require("./server/logic/dailyLoginManager");
const dailyLoginManager = createDailyLoginManager({ memStore, getDefaultPlayer, markDirty });

// 🏆 مكافآت المعركة الملكية — حد أقصى يومي سيرفري (BR نفسها تبقى محاكاة عميلية)
const { createBattleRoyaleRewards } = require("./server/logic/battleRoyaleRewards");
const battleRoyaleRewards = createBattleRoyaleRewards({ memStore, getDefaultPlayer, markDirty });

// 🛡️ مكافآت أوضاع PvE الفردية (Horde/Cave/Extraction) + غارات التحالف —
// حد أقصى يومي سيرفري (الأوضاع نفسها تبقى محاكاة عميلية)
const { createPveModeRewards } = require("./server/logic/pveModeRewards");
const { createModeKills } = require("./server/logic/serverGems");
const modeKills = createModeKills({ memStore, markDirty });
const pveModeRewards = createPveModeRewards({ memStore, getDefaultPlayer, markDirty, killsToday: modeKills.killsToday });

// 🛡️ مكافآت الإنجازات (59 إنجازاً) — استلام واحد لكل id + سقف كلي مطابق لأقصى
// ما هو ممكن فعلياً (شروط الإنجاز نفسها تبقى محسوبة على العميل)
const { createAchievementRewards } = require("./server/logic/achievementRewards");
const achievementRewards = createAchievementRewards({
  memStore, getDefaultPlayer, markDirty,
  getAllianceLevel: (p) => (p && p.allianceId && getAlliance(p.allianceId)?.level) || 0,
});

const { createRetentionHub } = require("./server/logic/retention/hub");
const retentionHub = createRetentionHub({
  memStore, markDirty, worldClients, seasonPass: seasonPassManager, cosmeticsShop,
  stateStore: getGlobalStateStore(), getAlliance,
  settleLegacy: (username) => pveModeRewards.settleWarSeason(username),
});
if (SIM_OWNER) retentionHub.start();

// 📬 صندوق البريد: تقارير المعارك، جوائز الأحداث، تعويضات صاحب اللعبة، رسائل القبيلة
const { createMailbox } = require("./server/logic/mailbox");
const mailbox = createMailbox({
  memStore, markDirty, stateStore: getGlobalStateStore(), getAlliance,
  onNew: (username, mail) => {
    const cl = worldClients.get(username);
    if (cl && cl.ws && cl.ws.readyState === 1) cl.ws.send(JSON.stringify({ type: "mail_new", mail, unread: mailbox.unread(username) }));
  },
});
// 🏟️ ساحة المبارزة المصنّفة (دوريات أسبوعية، الجوائز عبر البريد)
const { createArena } = require("./server/logic/arena");
retentionHub.setMailbox(mailbox);
const arena = createArena({ memStore, markDirty, mailbox });
// 🚩 حشد القبيلة على الزعيم العالمي
const { createRally } = require("./server/logic/rally");
const rally = createRally({
  memStore, getAlliance, worldBoss: retentionHub.worldBoss, mailbox,
  send: (username, obj) => {
    const cl = worldClients.get(username);
    if (cl && cl.ws && cl.ws.readyState === 1) cl.ws.send(JSON.stringify(obj));
  },
});
// 🤝 مساعدة القبيلة: تقصير وقت البحث بمساعدة الأعضاء
const { createAllianceHelp } = require("./server/logic/allianceHelp");
const allianceHelp = createAllianceHelp({
  memStore, markDirty, getAlliance,
  send: (username, obj) => {
    const cl = worldClients.get(username);
    if (cl && cl.ws && cl.ws.readyState === 1) cl.ws.send(JSON.stringify(obj));
  },
});
const { createAdminMailRoutes } = require("./server/routes/adminMail");
const handleAdminMail = createAdminMailRoutes({
  mailbox, memStore,
  resolveName: (n) => (memStore.has(n) ? n : (playerIds.usernameOf(n) || n)),
  resetPassword: async (name, pw) => {
    const { hashPassword } = require("./server/network/auth");
    const p = memStore.get(name);
    if (!p) return;
    p.password = await hashPassword(pw);
    p.tokenVersion = (Number(p.tokenVersion) || 1) + 1;
    p.isGuest = false;
    await databaseHelper.savePlayer(name, p);
    try { revokeUserWorldSockets(name); } catch { /* الاتصال سيغلق عند أول فحص */ }
  },
});

const { createWorldHandler } = require("./server/network/worldHandler");
const handleWorldConnection = createWorldHandler({
  worldMonsters, worldDrops, worldClients,
  combatSystem, memStore, getDefaultPlayer, markDirty,
  computeArmyYardUpgradeCost, computeArmyYardStats,
  computeKnowledgeUpgradeCost, computeKnowledgeBonuses,
  claimReward, applyWeaponUpgrade, computeWeaponDamageWithUpgrades,
  applyBuildingUpgrade, BUILDING_DEFS, sanitizePlayerData,
  warManager, allianceManager, caravanManager, broadcastBus, auctionManager, deathManager,
  cosmeticsShop, analytics, seasonPassManager, marketManager, dailyLoginManager, battleRoyaleRewards, pveModeRewards, achievementRewards,
  retention: retentionHub, playerIds, friends, mailbox, arena, rally, allianceHelp, modeKills, mapBoss, mapChests, mapMines, mapThief, mapTreasure,
});

// 🔔 تذكير دوري بالهدية المجانية للاعبين غير المتصلين — no-op بلا مفاتيح VAPID
const { startReminderPush } = require("./server/reminderPush");
startReminderPush({ memStore, worldClients, retention: retentionHub, seasonPass: seasonPassManager, markDirty });

// 🌐 موزّع استقبال واحد فقط لكل العملية — يُرحّل أحداث النسخ الأخرى (عبر Redis) إلى العملاء
// المحليين المتصلين بهذه النسخة تحديداً. لا شيء هنا يعمل ما لم يُضبط REDIS_URL.
const { wantsWorldMonsters } = require("./server/logic/monsterSync");
broadcastBus.init((event) => {
  switch (event.kind) {
    case "world_monsters":
    case "mon_pos": {
      const msg = JSON.stringify({ ...event.payload, type: event.kind });
      worldClients.forEach((c) => { if (c.ws.readyState === 1 && wantsWorldMonsters(c)) c.ws.send(msg); });
      break;
    }
    case "poison_tick": {
      const msg = JSON.stringify({ type: "poison_tick", ...event.payload });
      worldClients.forEach((c) => { if (c.ws.readyState === 1) c.ws.send(msg); });
      break;
    }
    case "chat": {
      const msg = JSON.stringify({ type: "broadcast_chat", ...event.payload });
      worldClients.forEach((c) => { if (c.ws.readyState === 1) c.ws.send(msg); });
      break;
    }
    case "br_match_start":
    case "br_zone_shrink":
    case "br_bandit_spawn":
    case "br_player_eliminated":
    case "br_match_end": {
      const { partyCode, ...rest } = event.payload;
      const msg = JSON.stringify({ type: event.kind, ...rest });
      worldClients.forEach((c) => { if (c.partyCode === partyCode && c.ws.readyState === 1) c.ws.send(msg); });
      break;
    }
  }
});

wss.on("connection", (ws, req) => {
  const url = req.url || "/";
  const targetPath = url.split("?")[0];

  if (targetPath !== "/ws/world") {
    ws.close(1008, "Unknown endpoint");
    return;
  }

  // Require valid, non-revoked token for world connections
  const { wsAuth, isTokenCurrent } = require("./server/network/auth");
  const authResult = wsAuth(req);
  if (!authResult.authenticated || !isTokenCurrent({ valid: true, username: authResult.username, tokenVersion: authResult.tokenVersion }, memStore.get(authResult.username))) {
    ws.close(4001, "Authentication required");
    return;
  }
  ws.authUsername = authResult.username;

  // 🛡️ حد أقصى لعدد الاتصالات المتزامنة من نفس IP — يمنع مضاعفة معدل الطلبات
  // الكلي عبر فتح عشرات الاتصالات (حسابات ضيوف) من جهاز واحد
  const connIp = getClientIp(req);
  if (!wsConnectionLimiter.tryAcquire(connIp)) {
    ws.close(1008, "Too many connections from this address");
    return;
  }
  ws.on("close", () => wsConnectionLimiter.release(connIp));

  ws.isAlive = true;
  ws.lastPingTs = 0;
  ws.on("pong", () => {
    ws.isAlive = true;
    if (ws.lastPingTs > 0 && metrics.enabled) {
      const rtt = performance.now() - ws.lastPingTs;
      metrics.observeLatency(rtt);
    }
  });

  handleWorldConnection(ws, req);
});

const HEARTBEAT_INTERVAL = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.lastPingTs = performance.now();
    ws.ping();
  });
}, 30000);

wss.on("close", () => clearInterval(HEARTBEAT_INTERVAL));

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000",
  "X-XSS-Protection": "1; mode=block",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "default-src 'self' data: blob:; connect-src 'self' ws: wss: https://d-king.online https://www.d-king.online wss://d-king.online wss://www.d-king.online https://fonts.googleapis.com https://fonts.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com https://fonts.googleapis.com; img-src 'self' data: blob: https:; script-src 'self' 'unsafe-inline'; worker-src 'self' blob:; media-src 'self' blob: mediastream:",
};

const { makeHttpRateLimiter } = require("./server/network/rateLimiter");
const httpLimiter = makeHttpRateLimiter({ windowMs: RATE_LIMIT_WINDOW, max: RATE_LIMIT_MAX, getIp: getClientIp });
setInterval(() => httpLimiter.sweep(), 300_000);

const { serveStatic } = require("./server/network/staticServer");

// 🛡️ عند تسجيل الخروج/إبطال التوكن يُغلق اتصال World WS الخاص بالمستخدم فوراً.
// بدونها يبقى التوكن الملغى صالحاً داخل جلسة WebSocket قائمة (الفحص عند الاتصال فقط).
function revokeUserWorldSockets(username) {
  if (!username) return 0;
  let closed = 0;
  for (const [name, client] of worldClients) {
    if (name !== username) continue;
    try {
      if (client && client.ws && client.ws.readyState === 1) {
        client.ws.close(4001, "session revoked");
        closed += 1;
      }
    } catch { /* لا نُفشل الخروج بسبب إغلاق اتصال */ }
  }
  return closed;
}
// 👥 دعوة الأصدقاء برابط
const { createInvites } = require("./server/logic/invites");
const invites = createInvites({ memStore, markDirty, mailbox, friends, playerIds, analytics });

// 📈 مراقبة التشغيل: أخطاء الأجهزة، تنبيه فشل النسخ الاحتياطي (ALERT_WEBHOOK_URL اختياري)
const { createOpsMonitor } = require("./server/logic/opsMonitor");
const opsMonitor = createOpsMonitor();
databaseHelper.onBackupFailed?.((err) => opsMonitor.alert("backup", `فشل النسخ الاحتياطي: ${err}`));

const { createApiRoutes, getBuildInfo } = require("./server/routes/api");
const handleApiRequest = createApiRoutes({
  databaseHelper, memStore, getDefaultPlayer, markDirty,
  BUILDING_DEFS, TICK_MS, claimReward, analytics, achievementRewards,
  onSessionRevoked: revokeUserWorldSockets,
  worldClients, allianceMemStore, playerIds, opsMonitor, invites,
});

const { createAdminStatsRoutes } = require("./server/routes/adminStats");
const handleAdminStats = createAdminStatsRoutes({
  memStore, databaseHelper, opsMonitor, analytics,
  getOnline: () => worldClients.size,
  getBuild: getBuildInfo,
  getLatency: () => (metrics.enabled ? metrics.getP95Latency() : null),
});

server.on("request", async (req, res) => {
  try {
    await handleHttpRequest(req, res);
  } catch (err) {
    logger.error({ err: err?.message || err, url: req.url }, "HTTP request handler error");
    try {
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("500 Internal Server Error");
      } else if (!res.writableEnded) {
        res.end();
      }
    } catch { /* الاستجابة قد تكون أُغلقت */ }
  }
});

async function handleHttpRequest(req, res) {
  // www → النطاق الأساسي: كان www يخدم 200 بمحتوى مكرر بلا أي تحويل
  const hostHeader = String(req.headers.host || "");
  if (hostHeader.toLowerCase().startsWith("www.")) {
    res.writeHead(301, { Location: `https://${hostHeader.slice(4)}${req.url}` });
    res.end();
    return;
  }

  if (!httpLimiter.allow(req)) {
    res.writeHead(429, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Too many requests" }));
    return;
  }

  if (/\/admin\/mail|\/api\/admin\/reset-password/.test(String(req.url || "")) && await handleAdminMail(req, res)) return;
  if (/\/admin\/stats|\/api\/admin\/(?:stats|backup)/.test(String(req.url || "")) && await handleAdminStats(req, res)) return;
  const handled = await handleApiRequest(req, res);
  if (handled) return;

  // أمن: إضافة ترويسات CSP و Security headers لكل الاستجابات
  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = (statusCode, headers) => {
    const finalHeaders = { ...SECURITY_HEADERS, ...(headers || {}) };
    return origWriteHead(statusCode, finalHeaders);
  };

  const urlPath = req.url === "/" ? "/index.html" : req.url;
  if (!(await serveStatic(urlPath, req, res))) {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("404 Not Found");
  }
}

server.listen(PORT, () => {
  const mode = USE_HTTPS ? "HTTPS + WSS" : "HTTP + WS";
  logger.info({ mode, port: PORT, tickMs: TICK_MS, tickHz: 1000 / TICK_MS }, "Server started");
});

// ==================== 🛡️ Global Error Handlers ====================
const { captureException } = require("./server/sentry");

process.on("uncaughtException", (err) => {
  logger.error({ err }, "Uncaught Exception");
  captureException(err);
  try { wss.clients.forEach((ws) => ws.close()); } catch {}
  try { server.close(); } catch {}
  process.exit(1);
});

process.on("unhandledRejection", (reason, promise) => {
  logger.error({ promise, reason: reason?.message || reason }, "Unhandled Rejection");
  captureException(reason instanceof Error ? reason : new Error(String(reason)));
  try { wss.clients.forEach((ws) => ws.close()); } catch {}
  try { server.close(); } catch {}
  process.exit(1);
});

process.on("SIGTERM", () => {
  logger.info("Shutting down...");
  try { databaseHelper.flushOnShutdown?.(); } catch {}
  wss.clients.forEach((ws) => ws.close());
  server.close(() => process.exit(0));
});

process.on("SIGINT", () => {
  logger.info("Shutting down...");
  try { databaseHelper.flushOnShutdown?.(); } catch {}
  wss.clients.forEach((ws) => ws.close());
  server.close(() => process.exit(0));
});

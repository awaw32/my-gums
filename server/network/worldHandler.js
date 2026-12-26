"use strict";

const { PLAYER_COLORS } = require("../config");
const logger = require("../logger");
const { captureException } = require("../sentry");
const { simulatePvPFull, computeLoot, computeMonsterReward } = require("../logic/combatResolver");
const { buildPvPOutcome, goldLoot } = require("../logic/pvpOutcome");
const { recordEconomyEvent, getIdempotentResult, saveIdempotentResult } = require("../logic/economyAudit");
const { sendPush } = require("../push");
const { customAlphabet } = require("nanoid");
const generatePartyCode = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);
const { plausibleBrClaim, MAX_MATCH_AGE_MS: BR_MATCH_TTL_MS } = require("../logic/battleRoyaleRewards");
const raid = require("../logic/raidPvp");
const { createPartyMatch, partyMembers, partyLooks, MAX_PARTY } = require("../logic/partyMatch");
const { createPartyLobby } = require("../logic/partyLobby");
const { inviteStatus, createTeamInvites } = require("../logic/teamInvite");
const friendGifts = require("../logic/friendGifts");
const { sanitizeHero, applyHeroChoice } = require("../logic/heroChoice");
const PARTY_JOIN_MAX = 6; // حد الشات الصوتي المباشر
// 🛡️ لاعبون تحت هذا المستوى لا يمكن مهاجمتهم في PvP (حماية خادم للاعب الجديد)
const PVP_NEWBIE_PROTECT_LEVEL = 5;

/** سبب منع القتال الحر لحماية المبتدئ ("" = مسموح). الحماية في الاتجاهين: المحمي لا
 *  يُهاجَم ولا يهاجم، وإلا هاجم غيره وهو آمن من الرد. */
function newbieShieldReason(attackerLevel, defenderLevel) {
  if (attackerLevel < PVP_NEWBIE_PROTECT_LEVEL) return `🛡️ حماية المبتدئ: تستطيع مهاجمة اللاعبين من المستوى ${PVP_NEWBIE_PROTECT_LEVEL}`;
  if (defenderLevel < PVP_NEWBIE_PROTECT_LEVEL) return `🛡️ لاعب جديد — الحماية من الهجوم مفعّلة حتى المستوى ${PVP_NEWBIE_PROTECT_LEVEL}`;
  return "";
}

/** مجموعة المعركة الملكية: أعضاء نفس الحفلة. من لا حفلة له (null) ينتمي للساحة
 *  العامة المشتركة، وهذا مقصود (انظر tests/matchmaking.test.js). */
function inSameBrGroup(c, brClient) {
  return c === brClient || c.partyCode === brClient.partyCode;
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c] || c); }

const { filterChatMessage } = require("../logic/textFilter");

function playerColor(username) {
  let h = 0;
  for (let i = 0; i < username.length; i++) h = username.charCodeAt(i) + ((h << 5) - h);
  return PLAYER_COLORS[Math.abs(h) % PLAYER_COLORS.length];
}

// 🗺️ أوضاع اللعب التي يرسلها العميل. «campaign» = العالم المفتوح المشترك.
const WORLD_MODES = new Set(["campaign", "battle_royale", "cave", "horde", "extraction", "story"]);
function normalizeMode(mode, fallback = "campaign") {
  return typeof mode === "string" && WORLD_MODES.has(mode) ? mode : (fallback || "campaign");
}

/** رقم صحيح محدود لحقول العرض (الصحة والقتلى) القادمة من العميل — لا تُقبل قيم شاذة. */
function displayInt(value, fallback, min, max) {
  if (value === undefined || value === null) return fallback;
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

// 🏕️ نقطة الإحياء بعد الهزيمة: مركز الواحة (js/world-wipe-hud.js → W/2, H/2)
/** حد رسائل الموضع في الثانية (العميل يرسل 20/ث؛ الهامش يمتص تكدّسها بعد تعليق الشبكة) */
const MAX_UPDATES_PER_SEC = 120;
const RESPAWN_X = 1200;
const RESPAWN_Y = 1200;
function isRespawnPoint(x, y) {
  return Number.isFinite(x) && Number.isFinite(y) && Math.hypot(x - RESPAWN_X, y - RESPAWN_Y) <= 24;
}

// 🚪 العودة من نمط حرب للعالم المفتوح تُقبل فقط قرب موقع الخروج منه
const CAMPAIGN_RETURN_TOLERANCE = 80;

// 📶 من انقطع اتصاله يبقى ظاهرًا (واقفًا) عند الآخرين هذه المدة قبل أن يختفي
const DISCONNECT_GRACE_MS = 4000;
/** مهلة العودة بعد الخروج من الخريطة قبل أن يُعدّ مغادرًا لفريقه */
const PARTY_HOLD_MS = 15000;

// 🌿 ضربة الكمين تبقى محفوظة حتى نهاية المعركة المرئية (المعركة الملكية تُحسم بعدها)
const AMBUSH_PVP_MS = 12000;

// ⏳ تبريد PvP لكل اسم مستخدم (كان لكل اتصال، فإعادة الاتصال تصفّره)
const _pvpCooldownByUser = new Map();

let _dropIdCounter = 0;
const DROP_CLEANUP_MS = 60000;

const proximity = require("../logic/proximity");
const mapCover = require("../logic/mapCover");
const { STORM_SIGHT } = require("../logic/worldClock");
const COVER_REVEAL_TYPES = new Set(["monster_dmg", "mode_mon_dmg", "map_chest_open", "chest_open", "pvp_attack", "raid_attack",
  "resolve_pvp", "death_crate_claim", "coop_horde_boss_hit", "weapon_ult"]);
const playerSync = require("../logic/playerSync");
const { createCoopHorde, COOP_MODE } = require("../logic/coopHorde");
const { pvpReport } = require("../logic/mailbox");
const { createBrMatches } = require("../logic/brMatch");
const { createVoiceRooms, voiceIceServers } = require("../logic/voiceSignal");
const { createDirectChat } = require("../logic/directChat");
const { startResearch, finishResearchNow, settleResearch, researchState } = require("../db/research");
const { rollKillDrops, addServerKills, claimFirstStep } = require("../logic/serverGems");
const onboarding = require("../logic/onboarding");
const { claimChapter, claimChoice } = require("../logic/storyRewards");
const villageServer = require("../logic/villageServer");
const achievementStats = require("../logic/achievementStats");
const itemDrops = require("../logic/itemDrops");

const monsterSync = require("../logic/monsterSync");
const monsterCombat = require("../logic/monsterCombat");
const { createModeMonsters } = require("../logic/modeMonsters");
const { createUltCaster } = require("../logic/weaponUlt");
const { applyAbilityControl } = require("../logic/weaponControl");
const { BR_FILL, rivalNames, strikeFactor } = require("../logic/brRivals");
const monsterMaterials = require("../logic/monsterMaterials");
const { computePlayerStats, openMonsterHits } = require("../logic/formulas");
const { THIEF_HITS } = require("../logic/mapThief");

// ⚔️ أبعد مسافة يُقبل منها ضرر لاعب على وحش (القائد + أبعد جندي/قذيفة/قدرة منطقة)
const MONSTER_HIT_RANGE = 260;
// ضربات وحش ظهر للتو لا تُقبل (يمنع حصد نقطة الظهور)
const MONSTER_SPAWN_GRACE_MS = 800;
const MONSTER_DMG_MAX_ROWS = 16;

function createWorldHandler({ worldMonsters, worldDrops, worldClients, combatSystem, memStore, getDefaultPlayer, markDirty, computeArmyYardUpgradeCost, computeArmyYardStats, computeKnowledgeUpgradeCost, computeKnowledgeBonuses, claimReward, applyWeaponUpgrade, computeWeaponDamageWithUpgrades, applyBuildingUpgrade, BUILDING_DEFS, warManager, allianceManager, caravanManager, broadcastBus, auctionManager, deathManager, cosmeticsShop, analytics, seasonPassManager, marketManager, dailyLoginManager, battleRoyaleRewards, pveModeRewards, achievementRewards, retention, playerIds = null, friends = null, mailbox = null, arena = null, rally = null, allianceHelp = null, modeKills = null, mapBoss = null, mapChests = null, mapMines = null, mapThief = null, mapTreasure = null, partyCountdownMs = 3000, brFill = BR_FILL }) {
  /** المستوى من الحفظ الموثوق لا من رسالة العميل */
  const pvpLevel = (cl) => Number(memStore.get(cl.username)?.level ?? cl.level) || 1;

  // ⚔️ دلو ضرر لكل لاعب من إحصاءاته الموثوقة (server/logic/monsterCombat.js)
  const damageLedger = monsterCombat.createDamageLedger({
    getCap: (name) => {
      const p = memStore.get(name) || getDefaultPlayer(name);
      try { return monsterCombat.dpsCapFromStats(computePlayerStats(p), p.level) * coopHorde.powerHeadroom(name); } catch { return 200; }
    },
  });
  const ledgerPrune = setInterval(() => damageLedger.prune(), 60000);
  if (ledgerPrune.unref) ledgerPrune.unref();

  const broadcastAll = (obj) => {
    const msg = JSON.stringify(obj);
    worldClients.forEach((cl) => { if (cl.ws.readyState === 1 && !cl._disconnectedAt) cl.ws.send(msg); });
  };

  /** يمنح غنيمة وحش لصاحبها (مسار القتل الموثوق الوحيد على الخريطة) */
  function grantMonsterLoot(username, mon, loot, { drops }) {
    const pData = memStore.get(username);
    if (drops) {
      // 💎📜 فرصة جوهرة/مخطوطة لكل وحش — كانت تُرمى على العميل (js/loot.js)
      const drop = rollKillDrops(pData);
      loot.gems = (loot.gems || 0) + drop.gems;
      loot.scrolls = (loot.scrolls || 0) + drop.scrolls;
      // 🎁 إسقاط العنصر يرميه الخادم ويضيفه لمخزونه (server/logic/itemDrops.js)
      const items = pData ? itemDrops.rollAndGrant(pData, 1) : null;
      if (items) loot.items = items;
      // 🔨📜 مواد البناء من الوحش (server/logic/monsterMaterials.js) — تُضاف لـpData هناك
      const mat = monsterMaterials.grantMapMaterials(pData, mon);
      loot.hammers = mat.hammers;
      loot.matScrolls = mat.scrolls;
    }
    if (pData) {
      pData.cash = (pData.cash || 0) + (loot.cash || 0);
      pData.gold = (pData.gold || 0) + (loot.gold || 0);
      if (loot.artifacts) pData.artifacts = (pData.artifacts || 0) + loot.artifacts;
      if (loot.desertGem) pData.desertGem = (pData.desertGem || 0) + loot.desertGem;
      if (loot.cashBonus) pData.cash = (pData.cash || 0) + loot.cashBonus;
      if (loot.scrolls) pData.scrolls = (pData.scrolls || 0) + loot.scrolls;
      if (loot.gems) pData.gems = (pData.gems || 0) + loot.gems;
      addServerKills(pData, 1);
      achievementStats.bump(pData, "cashEarned", (loot.cash || 0) + (loot.cashBonus || 0));
      achievementStats.bump(pData, "goldEarned", loot.gold || 0);
      memStore.set(username, pData);
      markDirty(username);
    }
    retention?.onEvent(username, "monster_kill", { enemyId: mon.enemyId });
    return loot;
  }

  /**
   * ☠️ صحة الوحش على الخادم بلغت صفرًا: الغنيمة بنسبة الضرر.
   * صاحب أكبر ضرر يأخذ نصيبه + الإسقاطات النادرة (رسالة monster_killed للجميع)،
   * ومن ساعد بـ20% فأكثر يأخذ نصيبه من المال والذهب (monster_assist له وحده).
   */
  function killMonster(mon, now = Date.now()) {
    mon.alive = false;
    mon.hp = 0;
    mon.respawnTimer = 25;
    if (mon.isMapBoss) {
      for (const g of mapBoss?.onKilled(mon, now) || []) mapTreasure?.addPiece(g.username, now);
      monsterCombat.resetCombatState(mon);
      return;
    }
    if (mon.isThief) { // 🏃 كيسه يُقسم في حدثه (server/logic/mapThief.js)
      mapThief?.onKilled(mon, now);
      monsterCombat.resetCombatState(mon);
      broadcastAll({ type: "monster_killed", id: mon.id, killedBy: "", loot: null, bossLoot: null, share: 100 });
      return;
    }
    const receivers = monsterCombat.lootReceivers(mon);
    if (!receivers.length && mon._lastHitBy) receivers.push({ username: mon._lastHitBy, share: 1 });
    const [top, ...assists] = receivers;
    let topLoot = null;
    if (top) {
      const full = computeMonsterReward(mon, memStore.get(top.username) || getDefaultPlayer(top.username));
      topLoot = { ...full, ...monsterCombat.splitLoot(full, top.share) };
      grantMonsterLoot(top.username, mon, topLoot, { drops: true });
      mapTreasure?.onKill(top.username, now); // 🗺️ قطعة خريطة أحيانًا
    }
    const killedBy = top ? esc(top.username) : "";
    broadcastAll({
      type: "monster_killed", id: mon.id, killedBy,
      loot: topLoot ? { cash: topLoot.cash, gold: topLoot.gold, gems: topLoot.gems || 0, scrolls: (topLoot.scrolls || 0) + (topLoot.matScrolls || 0), hammers: topLoot.hammers || 0, ...(topLoot.items ? { items: topLoot.items } : {}) } : null,
      bossLoot: mon.isBoss && topLoot ? { artifacts: topLoot.artifacts, desertGem: topLoot.desertGem, cashBonus: topLoot.cashBonus } : null,
      share: top ? Math.round(top.share * 100) : 100,
    });
    for (const a of assists) {
      const full = computeMonsterReward(mon, memStore.get(a.username) || getDefaultPlayer(a.username));
      const part = monsterCombat.splitLoot(full, a.share);
      grantMonsterLoot(a.username, mon, part, { drops: false });
      sendTo(a.username, { type: "monster_assist", id: mon.id, loot: part, share: Math.round(a.share * 100), killedBy });
    }
    if (mon.isRaider && caravanManager?.noteRaiderKill) caravanManager.noteRaiderKill(mon, receivers.map((r) => r.username));
    // 🐫 إذا كان هذا حارس قافلة، تحقّق إن مات كل حراسها لإنهاء القافلة فوراً
    if (mon.isCaravanGuard && caravanManager) {
      const active = caravanManager.getActiveCaravan();
      if (active && active.id === mon.caravanId) {
        const anyGuardAlive = worldMonsters.some(m => active.guardIds.includes(m.id) && m.alive);
        if (!anyGuardAlive) {
          caravanManager.despawnCaravan("killed");
          if (analytics) analytics.track("caravan_killed");
        }
      }
    }
    monsterCombat.resetCombatState(mon);
  }

  /**
   * ضرر لاعب على وحش بعد كل الحراس: الوضع، الواحة، المسافة، الدلو.
   * يعيد { applied, killed, reason }
   */
  /** 💚 رسالة لكل من يستطيع إنعاش هذا اللاعب (فريقه في نمطه نفسه) */
  function notifyTeam(c, payload) {
    const text = JSON.stringify(payload);
    raid.teamMatesOf(c, worldClients, memStore).forEach((n) => {
      const a = worldClients.get(n);
      if (a && a.ws.readyState === 1) a.ws.send(text);
    });
  }

  // 🚪 خطوات اللاعب الجديد (server/logic/onboarding.js)
  const markOnboarding = (name, step) => { if (onboarding.mark(memStore.get(name), step)) markDirty(name); };

  function hitMonster(c, mon, wanted, now = Date.now(), { free = false } = {}) {
    if (!mon || !mon.alive || mon._local) return { applied: 0, reason: "gone" };
    if (raid.isDowned(c, now)) return { applied: 0, reason: "downed" };
    if ((c.mode || "campaign") !== "campaign") return { applied: 0, reason: "mode" };
    if (deathManager && deathManager.isInSafeZone(c.x, c.y)) return { applied: 0, reason: "safe_zone" };
    if (!Number.isFinite(c.x) || Math.hypot(c.x - mon.x, c.y - mon.y) > MONSTER_HIT_RANGE + (mon.radius || 0)) return { applied: 0, reason: "too_far" };
    if (now - (mon._spawnTime || 0) < MONSTER_SPAWN_GRACE_MS) return { applied: 0, reason: "just_spawned" };
    if (!mon._dmgBy) { // 📏 أول ضربة: صحة الوحش تناسب من بدأ القتال
      try {
        const p = memStore.get(c.username) || getDefaultPlayer(c.username);
        monsterCombat.fitMonster(mon, computePlayerStats(p).monsterBasis, mon.isThief ? THIEF_HITS : openMonsterHits(p?.level, mon.isBoss));
      } catch { /* بيانات ناقصة: تبقى صحته */ }
    }
    const want = Math.min(Math.max(0, Math.floor(Number(wanted) || 0)), Math.ceil(mon.hp));
    // free: ضرر حسبه الخادم نفسه (الضربة القاضية) فلا يُقصّ بدلو ضرر الجوال
    const got = free ? want : damageLedger.take(c.username, want);
    if (!got) return { applied: 0, reason: "budget" };
    const killed = monsterCombat.applyDamage(mon, c.username, got, now);
    if (killed) killMonster(mon, now);
    return { applied: got, killed };
  }

  // مباريات المعركة الملكية النشطة: username → { matchId, startedAt } (من الخادم فقط)
  const activeBrMatches = new Map();

  // 💬 آخر رسائل الشات العام: تُرسل للاعب عند دخوله ليرى ما كُتب قبل وصوله
  const CHAT_HISTORY_MAX = 20;
  const chatHistory = [];

  // 🌊🤝 غرف الحشد التعاوني لكل حزب (server/logic/coopHorde.js)
  const coopHorde = createCoopHorde();
  const sendCoopState = (room) => {
    const msg = JSON.stringify(coopHorde.publicState(room));
    for (const name of room.members.keys()) {
      const cl = worldClients.get(name);
      if (cl && !cl._disconnectedAt && cl.ws.readyState === 1) cl.ws.send(msg);
    }
  };
  const coopLeave = (name) => {
    const room = coopHorde.leave(name);
    if (room && room.members.size) sendCoopState(room);
  };

  // 🎙️ غرف الصوت للحزب: إشارات WebRTC فقط (server/logic/voiceSignal.js)
  const voiceRooms = createVoiceRooms();
  const sendTo = (name, obj) => {
    const cl = worldClients.get(name);
    if (cl && !cl._disconnectedAt && cl.ws.readyState === 1) cl.ws.send(JSON.stringify(obj));
  };
  // من في صوت الفريق الآن: يصل كل أعضاء الحزب (حتى من لم يفتح الصوت) ليظهر في اللوبي
  const sendVoiceRoster = (code) => {
    if (!code) return;
    const members = [...(voiceRooms.rooms.get(code) || [])];
    for (const m of partyMembers(worldClients, code)) sendTo(m, { type: "voice_roster", members });
  };
  const voiceLeave = (name) => {
    const r = voiceRooms.leave(name);
    if (!r) return;
    for (const p of r.peers) sendTo(p, { type: "voice_peer_left", username: name });
    sendVoiceRoster(r.code);
  };

  // 👑 مباريات المعركة الملكية على الخادم (server/logic/brMatch.js)
  const brMatches = createBrMatches();
  // 👥 حالة الحزب لكل أعضائه (أسماء الأعضاء + الكود)
  const partyMatch = createPartyMatch();
  const partyLobby = createPartyLobby();
  const teamInvites = createTeamInvites();
  /** 👥 هل أدعوه لفريقي أم أطلب الانضمام لفريقه؟ (server/logic/teamInvite.js) */
  /** 🚫 هل حظر me اللاعبَ other؟ (server/logic/friends.js) */
  const hasBlocked = (me, other) => !!friends?.isBlocked(me, other);
  const teamStatus = (from, to) => {
    const t = inviteStatus({
      from, to, clients: worldClients, max: MAX_PARTY,
      membersOf: (code) => partyMembers(worldClients, code),
      isPending: teamInvites.isPending,
    });
    if (!t.ok) return t;
    if (hasBlocked(from, to)) return { ...t, ok: false, kind: "", status: "blocked", reason: "حظرت هذا اللاعب" };
    if (hasBlocked(to, from)) return { ...t, ok: false, kind: "", status: "blocked", reason: "لا يستقبل دعواتك" };
    return t;
  };
  const PARTY_START_MODES = new Set(["horde", "extraction"]);

  // 🐺🤝 وحوش الأنماط المشتركة على الخادم (server/logic/modeMonsters.js): غارة الذهب،
  // الحشد التعاوني، وقطاع طرق المعركة الملكية. كان كل جوال يولّد وحوشه بنفسه.
  const modeMonsterKey = (c) => {
    const mode = c?.mode || "campaign";
    if (mode === raid.RAID_MODE) return "extraction";
    if (mode === COOP_MODE) {
      const room = coopHorde.roomOf(c.username);
      return room && room.members.size >= 2 && room.phase !== "over" ? `horde:${room.code}` : null;
    }
    if (mode === "battle_royale") {
      const m = brMatches.matchOf(c.username);
      return m && !m.ended && m.alive.has(c.username) ? `br:${m.id}` : null;
    }
    return null;
  };
  const modeMonsters = createModeMonsters({
    worldClients,
    keyOf: modeMonsterKey,
    statsOf: (name) => {
      const p = memStore.get(name) || getDefaultPlayer(name);
      let dmg = 1, strike = 1, basis;
      try {
        const stats = computePlayerStats(p);
        dmg = stats.totalDamage || 1;
        strike = strikeFactor(p?.equippedWeapon, stats);
        basis = stats.monsterBasis;
      } catch { /* بيانات ناقصة */ }
      return { level: p?.level || 1, dmg, strike, basis };
    },
    ledger: damageLedger,
    hordeRoom: (key) => coopHorde.rooms.get(String(key).slice("horde:".length)) || null,
    brMatch: (key) => brMatches.matches.get(String(key).slice("br:".length)) || null,
    onKill: (inst, mon, killer) => {
      if (mon.tag === "rival") { brRivalDown(inst.key.slice("br:".length), mon.name, killer); return; }
      if (inst.kind === "horde" && killer) coopHorde.creditKill(killer, { boss: mon.tag === "boss" });
    },
  });
  // 💥 الضربة القاضية لكل سلاح (server/logic/weaponUlt.js)
  /** من يشارك صاحب الضربة خريطته نفسها وقريب منه (الأنماط الفردية لا يراها أحد) */
  const ultViewers = (c) => {
    const mode = c.mode || "campaign", key = modeMonsterKey(c);
    if (!key && mode !== "campaign") return [];
    return [...worldClients.values()].filter((o) => o !== c && !o._disconnectedAt && o.ws.readyState === 1
      && (o.mode || "campaign") === mode && modeMonsterKey(o) === key && Math.hypot(o.x - c.x, o.y - c.y) <= 900);
  };
  /** سبب منع القتال بين لاعبين في العالم المفتوح الآن، أو null */
  function openPvpBlock(c, tc, now) {
    // 👥 لا قتال داخل الفريق الواحد
    if (c.partyCode && c.partyCode === tc.partyCode) return "👥 في فريقك — لا هجوم على فريقك";
    // 💀 لا قتال مع لاعب ساقط ينتظر إنعاش فريقه، ولا من ساقط
    if (raid.isDowned(c, now) || raid.isDowned(tc, now)) return "💀 لاعب ساقط — لا قتال الآن";
    // 🗺️ القتال الحر في العالم المفتوح فقط، وبين لاعبين في الوضع نفسه
    if ((c.mode || "campaign") !== "campaign" || (tc.mode || "campaign") !== "campaign") return "القتال بين اللاعبين متاح في العالم المفتوح فقط";
    if (Math.hypot(c.x - tc.x, c.y - tc.y) > 200) return "الخصم بعيد جداً";
    // 🛡️ المنطقة الآمنة: ممنوع بدء/استلام أي PvP داخلها (المهاجم أو المدافع)
    if (deathManager && (deathManager.isInSafeZone(c.x, c.y) || deathManager.isInSafeZone(tc.x, tc.y))) return "🚫 المنطقة الآمنة — لا يُسمح بـ PvP هنا";
    // 🤝 التحالف: العضوية من memStore (آخر حفظ موثوق) لا من c.allianceId المخزّن وقت
    // الدخول، حتى لا يسمح الحارس بمهاجمة حليف انضم للتوّ أو يمنع حليفًا سابقًا.
    const atkAlliance = memStore.get(c.username)?.allianceId || c.allianceId || "";
    const defAlliance = memStore.get(tc.username)?.allianceId || tc.allianceId || "";
    if (atkAlliance && atkAlliance === defAlliance) return "🤝 أنتما في التحالف نفسه — PvP بين الحلفاء ممنوع";
    // ⏳ حماية 30 ثانية بعد الهزيمة، على الطرفين
    if (c.protectedUntil && now < c.protectedUntil) return `🛡️ أنت محمي بعد هزيمتك — انتظر ${Math.ceil((c.protectedUntil - now) / 1000)}ث`;
    if (tc.protectedUntil && now < tc.protectedUntil) return "🛡️ الخصم محمي بعد هزيمته — لا يمكن مهاجمته الآن";
    // 🛡️ حماية اللاعب الجديد: الخسارة = 3% من قوة الخاسر نقدًا، أي رصيد المبتدئ كله
    // تقريبًا. المستوى يُقرأ من الحفظ الموثوق.
    return newbieShieldReason(pvpLevel(c), pvpLevel(tc)) || null;
  }

  /**
   * 💥 من تصيبه الضربة القاضية من اللاعبين: كل حيّ آخر في مباراتي (المعركة الملكية)،
   * وكل غريب في الغارة، ومن أطارده أنا وحده في العالم المفتوح — فلا يتأذى من يقاتل
   * زعيم الخريطة بجانبي. الأنماط التعاونية بلا أذى بين اللاعبين.
   */
  function ultFoes(c, targetName, now = Date.now()) {
    const mode = c.mode || "campaign";
    const ok = (o) => !!o && o !== c && !o._disconnectedAt && Number.isFinite(o.x) && Number.isFinite(o.y) && mapCover.canSee(c, o, now);
    if (mode === "battle_royale") {
      const m = brMatches.matchOf(c.username);
      if (!m || m.ended || !m.alive.has(c.username)) return [];
      return [...m.alive].map((n) => worldClients.get(n)).filter((o) => ok(o) && o.mode === "battle_royale");
    }
    if (mode === raid.RAID_MODE) return [...worldClients.values()].filter((o) => ok(o) && !raid.raidFoeBlock(c, o, now, memStore));
    if (mode !== "campaign" || !targetName) return [];
    const o = worldClients.get(targetName);
    return ok(o) && !openPvpBlock(c, o, now) ? [o] : [];
  }

  const ultCaster = createUltCaster({
    foesOf: ultFoes,
    onPlayerHit: (victim, c, msg) => sendTo(victim.username, { ...msg, by: esc(c.username) }),
    arenaOf: (c) => {
      const inst = modeMonsters.instanceOf(c.username);
      if (inst) {
        return {
          monsters: inst.monsters,
          hit: (m, dmg, t) => modeMonsters.hit(c, m.id, dmg, t, { free: true }),
          canMoveTo: (x, y) => x > 40 && y > 40 && x < inst.W - 40 && y < inst.H - 40,
        };
      }
      if ((c.mode || "campaign") !== "campaign") return null; // نمط فردي: وحوشه على جواله وحده
      return {
        monsters: worldMonsters,
        hit: (m, dmg, t) => hitMonster(c, m, dmg, t, { free: true }),
        canMoveTo: (x, y) => x > 40 && y > 40 && x < 2360 && y < 2360 && !deathManager?.isInSafeZone(x, y),
      };
    },
    onHits: (c, hit) => {
      const msg = hit.p ? { ...hit, p: hit.p.map(([name, share]) => [esc(name), share]) } : hit;
      sendTo(c.username, msg);
      // من يشاهد الضربة يرى أرقام قوتها أيضًا (عرض فقط: القتلة والغنيمة لصاحبها)
      const seen = JSON.stringify({ type: "weapon_ult_seen", by: esc(c.username), w: msg.w, h: msg.h.slice(0, 24), ...(msg.p ? { p: msg.p } : {}) });
      ultViewers(c).forEach((o) => o.ws.send(seen));
    },
  });
  let modeMonstersAt = Date.now();
  const modeMonsterTimer = setInterval(() => {
    const t = Date.now();
    const dt = Math.min(0.25, Math.max(0, (t - modeMonstersAt) / 1000));
    modeMonstersAt = t;
    try {
      modeMonsters.step(dt, t);
      ultCaster.step(t);
      // موجات الفريق تتقدم بقتلى الخادم: حالة الغرفة تُبث فور تغيّرها
      for (const room of coopHorde.tick()) sendCoopState(room);
    } catch (err) {
      logger.warn({ err: err.message }, "[ModeMonsters] step failed");
    }
  }, monsterSync.MONSTER_TICK_MS);
  if (modeMonsterTimer.unref) modeMonsterTimer.unref();
  // 🤝 رسائل الأصدقاء (الحد: 8 رسائل كل 4 ثوانٍ لكل اتصال)
  const FRIEND_MSG_TYPES = new Set(["friends_state_req", "player_search", "player_card_req", "friend_request", "friend_accept", "friend_decline", "friend_cancel", "friend_remove", "friend_block", "friend_unblock"]);
  const MAIL_MSG_TYPES = new Set(["mail_list", "mail_read", "mail_claim", "mail_delete", "mail_tribe"]);
  const ARENA_MSG_TYPES = new Set(["arena_get", "arena_refresh", "arena_attack", "arena_top"]);
  const RALLY_MSG_TYPES = new Set(["rally_get", "rally_open", "rally_join"]);
  const HELP_MSG_TYPES = new Set(["help_list", "help_request", "help_give"]);
  const friendRateOk = (ws) => {
    const t = Date.now();
    ws._friendTs = (ws._friendTs || []).filter((x) => t - x < 4000);
    if (ws._friendTs.length >= 8) return false;
    ws._friendTs.push(t);
    return true;
  };
  const friendCtx = () => ({
    isOnline: (n) => { const cl = worldClients.get(n); return !!cl && !cl._disconnectedAt; },
    modeOf: (n) => worldClients.get(n)?.mode || "",
    partyOf: (n) => worldClients.get(n)?.partyCode || null,
  });
  // 💌 الدردشة الخاصة (server/logic/directChat.js)
  const directChat = createDirectChat({
    memStore, markDirty,
    isFriend: (a, b) => !!friends?.isFriend(a, b),
    isOnline: (n) => friendCtx().isOnline(n),
    isBlocked: (a, b) => hasBlocked(a, b),
  });
  const sendDmList = (name) => sendTo(name, {
    type: "dm_list", unread: directChat.unread(name),
    list: directChat.chats(name).map((c) => ({ ...c, online: friendCtx().isOnline(c.with) })),
  });
  const teamCard = (t) => ({ status: t.status, reason: t.reason, count: t.count, max: t.max });
  const sendPartyState = (code) => {
    if (!code) return;
    const members = partyMembers(worldClients, code);
    const looks = partyLooks(worldClients, members);
    const away = [];
    worldClients.forEach((c) => { if (c.partyCode === code && c._disconnectedAt) away.push(c.username); });
    for (const [name, h] of heldParties) if (h.code === code) away.push(name);
    partyLobby.syncMembers(code, members, away);
    const lobby = partyLobby.snapshot(code);
    for (const m of members) sendTo(m, { type: "party_state", code, members, looks, lobby });
    sendVoiceRoster(code);
  };
  const setParty = (c, code) => {
    const old = c.partyCode || null;
    if (old === code) return;
    voiceLeave(c.username);
    c.partyCode = code;
    if (old) sendPartyState(old);
    if (code) {
      sendPartyState(code);
      // 🎁 من لعبوا معًا في حزب يصيرون أصدقاء يمكن إهداؤهم (يسجلها الخادم وحده)
      friendGifts.recordPlayMates(memStore, getDefaultPlayer, markDirty, partyMembers(worldClients, code));
    } else sendTo(c.username, { type: "party_state", code: null, members: [] });
  };
  // 🚪 «leave» = خرج من الخريطة أو أنهى الجولة، واللعبة تعيد الاتصال بعدها فورًا (js/world.js
  // exitWorldMap). كان ذلك يُخرجه من فريقه وصوته بعد كل جولة وشاشته تعرضه فيه: نحجز مكانه لحظات.
  const heldParties = new Map(); // username → { code, timer }
  const holdParty = (name, code) => {
    if (!code) { partyDisconnect(name, null); return; }
    clearTimeout(heldParties.get(name)?.timer);
    const timer = setTimeout(() => {
      heldParties.delete(name);
      voiceLeave(name);
      partyDisconnect(name, code);
    }, PARTY_HOLD_MS);
    if (timer.unref) timer.unref();
    heldParties.set(name, { code, timer });
  };
  const takeHeldParty = (name) => {
    const h = heldParties.get(name);
    if (!h) return null;
    clearTimeout(h.timer);
    heldParties.delete(name);
    return h.code;
  };
  const partyDisconnect = (name, code) => {
    partyMatch.cancel(name);
    teamInvites.forget(name);
    if (code) sendPartyState(code);
  };

  const sendToMatch = (m, obj) => {
    const msg = JSON.stringify(obj);
    for (const name of m.members) {
      const cl = worldClients.get(name);
      if (cl && !cl._disconnectedAt && cl.ws.readyState === 1) cl.ws.send(msg);
    }
  };
  /** سقوط لاعب في المباراة: يُبث للأعضاء، وإن حُسمت المباراة تُعلن النتيجة */
  /** نهاية مباراة المعركة الملكية: الخادم يسجل الانتصار والقتلى في سجل كل عضو ثم يعلن النتيجة */
  const endBrMatch = (m) => {
    if (!m._statsRecorded) {
      m._statsRecorded = true;
      for (const name of m.members) {
        const pData = memStore.get(name);
        if (!pData) continue;
        const k = Math.max(0, Math.floor(Number(m.kills?.get?.(name)) || 0));
        const won = m.winner === name ? 1 : 0;
        if (!k && !won) continue;
        pData.brKills = (Number(pData.brKills) || 0) + k;
        pData.brWins = (Number(pData.brWins) || 0) + won;
        memStore.set(name, pData);
        markDirty(name);
      }
    }
    sendToMatch(m, brMatches.resultMsg(m));
  };
  const brEliminate = (name, by) => {
    const r = brMatches.eliminate(name, by);
    if (!r.ok) return r;
    sendToMatch(r.match, { type: "br_player_eliminated", playerId: name, by: r.killer || by || "zone", kills: r.killer ? r.match.kills.get(r.killer) : undefined, ...brMatches.headcount(r.match) });
    if (r.ended) endBrMatch(r.match);
    return r;
  };
  /** 🤖 سقوط خصم آلي (بيد لاعب أو آلي أو العاصفة) */
  const brRivalDown = (matchId, name, by) => {
    const r = brMatches.eliminateRival(matchId, name, by);
    if (!r.ok) return;
    sendToMatch(r.match, { type: "br_player_eliminated", playerId: name, by: by || "zone", kills: r.killer ? r.match.kills.get(r.killer) : undefined, ...brMatches.headcount(r.match) });
    if (r.ended) endBrMatch(r.match);
  };

  // تنظيف اللاعبين المنقطعين كل 10 ثوانٍ (مهلة 30 ثانية)
  setInterval(() => {
    const now = Date.now();
    for (const [name, m] of activeBrMatches) {
      if (now - m.startedAt > BR_MATCH_TTL_MS) activeBrMatches.delete(name);
    }
    for (const [name, c] of worldClients) {
      if (c._disconnectedAt && now - c._disconnectedAt > 30000) {
        worldClients.delete(name);
        coopLeave(name);
        brEliminate(name, "left");
        voiceLeave(name);
        partyDisconnect(name, c.partyCode);
        const leaveMsg = JSON.stringify({ type: "player_left", username: name });
        worldClients.forEach((cl) => { if (cl.ws.readyState === 1) cl.ws.send(leaveMsg); });
        logger.info({ username: name }, "[WorldWS] cleanup after disconnect timeout");
      }
    }
  }, 10000);

  // تنظيف الإسقاطات القديمة كل 30 ثانية
  setInterval(() => {
    const now = Date.now();
    for (let i = worldDrops.length - 1; i >= 0; i--) {
      if (now - worldDrops[i]._droppedAt > DROP_CLEANUP_MS) {
        worldDrops.splice(i, 1);
      }
    }
  }, 30000);

  // 📡 بث مواقع اللاعبين: كان يُبث فوراً مع كل رسالة update من كل لاعب
  // (≈12 رسالة/ث لكل لاعب متحرك × قائمة كل اللاعبين = حمل تربيعي على نواة واحدة).
  // الآن تُعلَّم القائمة «متسخة» وتُبث مرة واحدة كل BROADCAST_MS للجميع.
  // 🎞️ 20 مرة/ث: فاصل البث الأقصر يقلل ما يجب أن يخزنه جوال المستقبِل،
  // فتقل الفجوات والتقطيع في حركة اللاعبين الآخرين على شبكات الجوال
  const BROADCAST_MS = 45;
  // 📦 القائمة الكاملة فقط عند تغيّر من في الخريطة أو معلوماتهم (وكل 2ث للأمان)،
  // وبينها wpos بمن تحرك فقط ولمن يشاركه خريطته (server/logic/playerSync.js)
  const planPlayers = playerSync.createPlayerBroadcaster();
  // ⚡ بث «الحافة الأمامية»: أول تحديث بعد هدوء ≥ BROADCAST_MS يُبث فورًا (في الدورة
  // نفسها، فيجتمع ما وصل معه)، وما يصل أسرع من ذلك ينتظر حتى يكتمل الفاصل. كان مؤقت
  // ثابت يؤخر كل موضع 0–50ms عشوائيًا (متوسط 25ms) فيزيد التأخير والاهتزاز معًا.
  let _worldDirty = false;
  let _lastFlushAt = 0;
  let _hiddenSig = "";
  let _stormSent = false;
  let _settleTimer = null;
  let _flushTimer = null;
  function runFlush() {
    _flushTimer = null;
    if (!_worldDirty) return;
    _worldDirty = false;
    _lastFlushAt = Date.now();
    flushWorld();
  }
  function scheduleFlush() {
    if (_flushTimer) return;
    const wait = Math.max(0, _lastFlushAt + BROADCAST_MS - Date.now());
    _flushTimer = wait > 0 ? setTimeout(runFlush, wait) : setImmediate(runFlush);
    if (wait > 0 && _flushTimer.unref) _flushTimer.unref();
  }

  function broadcastWorld() {
    _worldDirty = true;
    scheduleFlush();
  }

  function flushWorld() {
    for (const room of coopHorde.tick()) sendCoopState(room);
    for (const m of brMatches.tick()) endBrMatch(m);
    const list = [];
    const listClients = [];
    const nowFlush = Date.now();
    worldClients.forEach((c) => {
      // 👻 المنقطع تُحفظ حالته 30ث لإعادة الاتصال، ويبقى ظاهرًا واقفًا أول ثوانٍ فقط:
      // انقطاع شبكة الجوال القصير لا يُخفيه ثم يُظهره فجأة عند الآخرين
      if (c._disconnectedAt && nowFlush - c._disconnectedAt > DISCONNECT_GRACE_MS) return;
      listClients.push(c);
      list.push({
        mode: c.mode || "campaign",
        username: c.username, x_position: c.x, y_position: c.y, pt: c._posAt || 0, ct: c._ct || 0,
        army_power: c.army_power,
        kills: c.kills || 0,
        coinsEarned: c.coinsEarned || 0,
        unitLevel: c.unitLevel || 1,
        armyAlive: c.armyAlive ?? 8,
        color: c.color,
        hp: c.hp ?? c.br_hp ?? 120,
        maxHp: c.maxHp ?? 120,
        br_hp: c.br_hp ?? 120,
        br_alive: c.br_alive ?? true,
        armyYardLevel: c.armyYardLevel || 1,
        knowledgeLevel: c.knowledgeLevel || 1,
        knowledgeType: c.knowledgeType || "economic",
        equippedWeapon: c.equippedWeapon || "",
        heroId: c.heroId || "",
        weaponStarLevel: c.weaponStarLevel || 1,
        weaponGemLevel: c.weaponGemLevel || 1,
        repTitle: c.repTitle || "محايد",
        repIcon: c.repIcon || "😐",
        prestigeLevel: c.prestigeLevel || 0,
        cosmetics: c.cosmetics || null,
        downed: raid.isDowned(c, Date.now()),
        last_active: Date.now()
      });
    });
    let { full, moved } = planPlayers(list, nowFlush);
    const viewers = [];
    const entries = [];
    listClients.forEach((c, i) => {
      entries.push(Object.assign({}, list[i], { _c: c }));
      if (!c._disconnectedAt && c.ws.readyState === 1) viewers.push(c);
    });
    const crowded = list.length >= proximity.PROX_MIN_CLIENTS;
    const allianceOf = (c) => memStore?.get?.(c.username)?.allianceId || c.allianceId || "";
    const strip = ({ _c, ...rest }) => rest;
    // 🌿 الاختباء (server/logic/mapCover.js): المختبئ لا يصل موضعه لعدوّ لا يراه أبدًا،
    // ورفاقه يستلمونه بعلامة hid فيرسمونه شفافًا. تغيّر من هو مختبئ = قائمة كاملة جديدة.
    const hiddenSig = mapCover.hiddenSignature(listClients, nowFlush);
    if (hiddenSig !== _hiddenSig) { _hiddenSig = hiddenSig; full = true; }
    let settling = false;
    for (const c of listClients) {
      const h = mapCover.isHidden(c, nowFlush);
      // داخل شجيرة: دورة لاحقة تحسم اختباءه، ثم انكشافه بالزئير أو بطول البقاء
      // حتى لو لم يتحرك أحد على الخريطة
      if (c._hide) settling = true;
      if (h !== !!c._hiddenSent && !c._disconnectedAt && c.ws.readyState === 1) {
        c._hiddenSent = h;
        c.ws.send(JSON.stringify({ type: "cover_state", hidden: h, block: Math.max(0, (c._hideBlockUntil || 0) - nowFlush), why: h ? "" : c._revealWhy || "" }));
      }
    }
    if (settling && !_settleTimer) {
      _settleTimer = setTimeout(() => { _settleTimer = null; broadcastWorld(); }, 250);
      if (_settleTimer.unref) _settleTimer.unref();
    }
    const isMate = (v, c) => (!!v.partyCode && c.partyCode === v.partyCode) || (!!allianceOf(v) && allianceOf(v) === allianceOf(c));
    const coverFilter = (v, es) => {
      const out = [];
      for (const e of es) {
        if (e._c === v) { out.push(e); continue; }
        const mate = isMate(v, e._c);
        if (!mapCover.canSee(v, e._c, nowFlush, mate)) continue;
        out.push(mate && mapCover.isHidden(e._c, nowFlush) ? Object.assign({}, e, { hid: 1 }) : e);
      }
      return out;
    };
    // 🏜️ العاصفة في العالم المفتوح: الغريب البعيد لا يُرسل موضعه (الرفاق يُرَون دائمًا)
    const storm = !!combatSystem.isSandstormActive?.();
    const inStormSight = (v, c) => v === c || (v.mode || "campaign") !== "campaign" || (c.mode || "campaign") !== "campaign"
      || Math.hypot(v.x - c.x, v.y - c.y) <= STORM_SIGHT || isMate(v, c);
    const stormFilter = (v, es) => (storm ? es.filter((e) => inStormSight(v, e._c)) : es);
    const filterFor = (crowded || hiddenSig || storm)
      ? (v, es) => coverFilter(v, stormFilter(v, crowded ? proximity.visibleFor(v, es, allianceOf) : es))
      : null;
    if (storm !== _stormSent) { _stormSent = storm; full = true; }
    // من دخل مدى الرؤية أو خرج منه وسط العاصفة: قائمة كاملة جديدة لهذا المشاهد وحده
    const stormChanged = new Set();
    if (storm) {
      for (const v of viewers) {
        const sig = stormFilter(v, entries).map((e) => e.username).join(",");
        if (sig !== v._stormSig) { v._stormSig = sig; stormChanged.add(v); }
      }
    }
    if (full) {
      // 📡 بث حسب القرب عند كثرة اللاعبين (server/logic/proximity.js)
      const msg = filterFor ? null : JSON.stringify({ type: "world_players", list, online: list.length });
      for (const c of viewers) {
        c.ws.send(msg || JSON.stringify({ type: "world_players", list: filterFor(c, entries).map(strip), online: list.length }));
      }
    } else if (moved.size) {
      const byViewer = playerSync.positionMessages(viewers, entries, moved, filterFor);
      for (const [c, msg] of byViewer) if (msg && !stormChanged.has(c)) c.ws.send(msg);
    }
    if (!full) {
      for (const v of stormChanged) {
        v.ws.send(JSON.stringify({ type: "world_players", list: filterFor(v, entries).map(strip), online: list.length }));
      }
    }
    // 🌿 حركة مختبئ داخل شجيرته (أو طول بقائه فيها) تهزّها عند من يشاركه الخريطة — بلا اسم
    for (const r of mapCover.rustles(listClients, nowFlush)) {
      const text = JSON.stringify({ type: "cover_rustle", m: r.key, i: r.idx });
      for (const v of viewers) {
        if (v === r.c || mapCover.mapKeyForMode(v.mode) !== r.key) continue;
        if (r.key === "br" && v._activeBrMatchId !== r.c._activeBrMatchId) continue;
        if (r.key === "horde" && (!v.partyCode || v.partyCode !== r.c.partyCode)) continue;
        v.ws.send(text);
      }
    }
    // 🏴 الغارة: كل لاعب يعرف من حلفاؤه فيها (بلا كشف أكواد الفرق للآخرين)،
    // ويُرسل فقط عند التغيّر
    worldClients.forEach((c) => {
      if (c._disconnectedAt || c.ws.readyState !== 1) return;
      const allies = raid.raidAlliesOf(c, worldClients, memStore);
      const sig = allies.join(",");
      if (sig === (c._raidAlliesSig ?? "")) return;
      c._raidAlliesSig = sig;
      c.ws.send(JSON.stringify({ type: "raid_allies", allies }));
    });
  }

  const { getClientIp } = require("../config");
  handleWorldConnection._modeMonsters = modeMonsters;
  handleWorldConnection._ultCaster = ultCaster;
  handleWorldConnection._coopHorde = coopHorde;
  return handleWorldConnection;

  function handleWorldConnection(ws, req) {
    const ip = getClientIp(req);
    let username = null;
    let worldMsgCount = 0;
    let worldUpdateCount = 0;
    let voiceSignalCount = 0;
    let worldLastReset = Date.now();
    const _pvpCooldowns = new Map();
    const _pvpCleanupInterval = setInterval(() => {
      const cutoff = Date.now() - 300000;
      for (const [key, time] of _pvpCooldowns) {
        if (time < cutoff) _pvpCooldowns.delete(key);
      }
    }, 300000);
    ws.on("close", () => clearInterval(_pvpCleanupInterval));
    logger.info({ ip }, "[WorldWS] Connection");

    ws.on("message", (raw) => {
      const now = Date.now();
      if (now - worldLastReset > 1000) { worldMsgCount = 0; worldUpdateCount = 0; voiceSignalCount = 0; worldLastReset = now; }

      // 20KB: إشارة الصوت تصل إلى 16KB (VOICE_MAX_SIGNAL_BYTES)، وكان حد 10KB يقطع اتصال من يرسل عرض صوت كبيرًا
      if (raw.length > 20480) { ws.close(1009, "Message too large"); return; }
      let msg;
      try { msg = JSON.parse(raw); } catch { if (++worldMsgCount > 60) ws.close(1008, "Rate limit"); return; }
      // 📍 رسائل الموضع (20/ث) لها عدادها: بعد تعليق شبكة الجوال ثانيتين أو ثلاثًا
      // تصل كلها دفعة واحدة، وكانت تُحسب مع البقية فيُقطع اتصال اللاعب بسبب «Rate limit».
      // الزائد منها يُهمل بصمت (الموضع التالي يغني عنه) بدل قطع الاتصال.
      if (msg && msg.type === "update") {
        if (++worldUpdateCount > MAX_UPDATES_PER_SEC) return;
      } else if (msg && msg.type === "voice_signal") {
        // 🎙️ مرشحات ICE لعدة أعضاء تصل دفعة واحدة: عدّاد مستقل بدل قطع الاتصال
        if (++voiceSignalCount > 200) return;
      } else if (++worldMsgCount > 60) { ws.close(1008, "Rate limit"); return; }

      // 🛡️ استثناء غير متوقع داخل أي معالج رسالة (خطأ برمجي حقيقي) كان يُبتلع
      // بصمت تام (لا تسجيل، لا Sentry) أو يتسبب بانهيار العملية بالكامل
      // (uncaughtException يوقف الخادم لكل اللاعبين بسبب رسالة واحدة فاسدة من
      // عميل واحد). الآن يُسجَّل ويُرسَل لـ Sentry مع نوع الرسالة، والاتصال
      // نفسه فقط يتأثر (بقية اللاعبين والخادم يستمران بلا انقطاع).
      try {

      // 🌿 الهجوم وفتح الصناديق يكشفان المختبئ (server/logic/mapCover.js)
      // وأول ضربة من الاختباء ضربة كمين (ambush) أقوى
      const ambush = !!username && COVER_REVEAL_TYPES.has(msg.type) && mapCover.strike(worldClients.get(username), now);

      if (msg.type === "join") {
        username = msg.username;
        if (!username || typeof username !== "string") return;
        username = String(username).slice(0, 30);
        if (ws.authUsername && ws.authUsername !== username) {
          ws.close(4001, "Username mismatch"); return;
        }
        combatSystem.initWorldMonsters();

        // 🔁 إعادة اتصال — استعادة حالة اللاعب خلال 30 ثانية
        const existing = worldClients.get(username);
        const heldCode = takeHeldParty(username);
        if (existing && existing._disconnectedAt) {
          existing.ws = ws;
          delete existing._disconnectedAt;
          {
            const { clampPosition } = require("../validation/movement");
            const p = clampPosition(Number(msg.x_position ?? existing.x) || existing.x, Number(msg.y_position ?? existing.y) || existing.y);
            existing.x = p.x;
            existing.y = p.y;
            existing._lastMoveTs = Date.now();
            existing.mode = normalizeMode(msg.mode, existing.mode);
          }
          // 🛡️ قوة الجيش/المستوى تبقى كما كانت وقت الانقطاع (من الخادم) — لا تُقرأ من رسالة العميل
          existing.maxHp = displayInt(msg.maxHp, existing.maxHp ?? 120, 1, 10_000_000);
          existing.hp = displayInt(msg.hp, existing.hp ?? existing.maxHp, 0, existing.maxHp);
          existing.armyAlive = displayInt(msg.armyAlive, existing.armyAlive ?? 8, 0, 1000);
          existing.kills = displayInt(msg.kills, existing.kills || 0, 0, 1e9);
          existing.coinsEarned = displayInt(msg.coinsEarned, existing.coinsEarned || 0, 0, 1e15);
          ws.send(JSON.stringify(monsterSync.fullRosterMessage(worldMonsters)));
          ws.send(JSON.stringify({ type: "world_drops", list: worldDrops }));
          ws.send(JSON.stringify({ type: "world_clock", now: Date.now() }));
          // 👥 حالة الفريق بعد العودة: كان الزملاء يبقون بلا اسمه، وهو لا يعرف أنه ما زال معهم
          if (existing.partyCode) sendPartyState(existing.partyCode);
          else sendTo(username, { type: "party_state", code: null, members: [] });
          sendDmList(username);
          broadcastWorld();
          logger.info({ username }, "[WorldWS] reconnected");
          return;
        }

        const color = playerColor(username);
        const initMaxHP = displayInt(msg.maxHp, 120, 1, 10_000_000);
        const initHP = displayInt(msg.hp, initMaxHP, 0, initMaxHP);
        const { clampPosition } = require("../validation/movement");
        const initPos = clampPosition(msg.x_position || 1200, msg.y_position || 1200);
        // 🛡️ كل إحصائيات القوة القتالية (الأسلحة، قوة الجيش، المستويات) تُقرأ من
        // البيانات المحفوظة الموثوقة (memStore، مُحقَّقة عند كل حفظ عبر REST) وليس
        // مما يرسله العميل عبر رسالة join — تمنع أي تلاعب بضرر القتال الحي أو PvP.
        const persisted = memStore.get(username);
        const trustedWeapons = persisted?.weapons || [];
        const trustedEquipped = trustedWeapons.some(w => w.id === persisted?.equippedWeapon)
          ? (persisted?.equippedWeapon || "")
          : "";
        const equippedDef = trustedWeapons.find(w => w.id === trustedEquipped);
        const prevModeRun = existing?._modeRun || null;
        worldClients.set(username, {
          ws, username, color,
          x: initPos.x,
          y: initPos.y,
          mode: normalizeMode(msg.mode),
          _lastMoveTs: Date.now(),
          army_power: persisted?.army_power || 5000,
          kills: displayInt(msg.kills, 0, 0, 1e9),
          coinsEarned: displayInt(msg.coinsEarned, 0, 0, 1e15),
          unitLevel: persisted?.unitLevel || 1,
          armyAlive: displayInt(msg.armyAlive, 8, 0, 1000),
          hp: initHP,
          maxHp: initMaxHP,
          level: persisted?.level || 1,
          trainingLevel: persisted?.trainingLevel || 1,
          prestigeLevel: persisted?.prestigeLevel || 0,
          armyYardLevel: persisted?.armyYardLevel || 1,
          knowledgeLevel: persisted?.knowledgeLevel || 1,
          knowledgeType: persisted?.knowledgeType || "economic",
          buildings: persisted?.buildings,
          research: persisted?.research,
          upgrades: persisted?.upgrades,
          hero: persisted?.hero,
          equippedWeapon: trustedEquipped,
          heroId: sanitizeHero(persisted?.heroId),
          weapons: trustedWeapons,
          weaponStarLevel: equippedDef?.starLevel || 1,
          weaponGemLevel: equippedDef?.gemLevel || 1,
          repTitle: typeof msg.repTitle === "string" ? msg.repTitle.slice(0, 20) : "محايد",
          repIcon: typeof msg.repIcon === "string" ? msg.repIcon.slice(0, 4) : "😐",
          // 🛡️ عضوية القبيلة تُقرأ من البيانات المحفوظة الموثوقة فقط — العضوية
          // الحقيقية تُدار حصراً عبر allianceManager (طلب انضمام + موافقة الشيخ)،
          // لا يمكن للعميل انتحال عضوية بإرسال allianceId عبر أي رسالة.
          allianceId: persisted?.allianceId || "",
          br_hp: msg.br_hp ?? 120,
          br_alive: msg.br_alive ?? true,
          // 🛡️ المباني والبحوث تُقرأ من البيانات المحفوظة الموثوقة (مُحقَّقة عند الحفظ)
          // وليس من رسالة join — كانت تأتي من العميل فيستطيع تضخيم HP (barracksHp)
          // والدفاع/التفادي (research) بلا أي تكلفة قبل معركة PvP يحسمها الخادم.
          buildings: persisted?.buildings || {},
          research: persisted?.research || {},
          // اتصال جديد قبل أن يُغلق القديم (إعادة تحميل سريعة): يبقى في فريقه
          partyCode: existing?.partyCode || heldCode || null,
          // 🎨 مظاهر بصرية بحتة — تُقرأ من البيانات المحفوظة الموثوقة فقط
          cosmetics: persisted?.cosmetics || { swordSkin: "", camelSkin: "", titleColor: "", owned: [] },
        });
        {
          // ⏱️ جولة نمط جارية: نحتفظ بها عبر إعادة الاتصال، وإن دخل الخادم وسط جولة
          // (بعد إعادة تشغيل) فوقت بدايتها مجهول فلا يُطبَّق فحص الزمن عليها
          const jc = worldClients.get(username);
          const jm = jc.mode;
          jc._modeRun = prevModeRun && prevModeRun.mode === jm ? prevModeRun
            : pveModeRewards?.isTimedMode?.(jm) ? { mode: jm, startedAt: Date.now(), unknownStart: true } : null;
        }
        ws.send(JSON.stringify(monsterSync.fullRosterMessage(worldMonsters)));
        ws.send(JSON.stringify({ type: "world_drops", list: worldDrops }));
        // 🕰️ ساعة العالم: الليل والنهار والعاصفة تُحسب منها عند كل لاعب (js/world-clock.js)
        ws.send(JSON.stringify({ type: "world_clock", now: Date.now() }));
        // 🏆 مزامنة مزاد الجمعة النشط (إن وُجد) للاعب المنضمّ حديثاً
        if (auctionManager) {
          const active = auctionManager.getActiveAuction();
          if (active && ws.readyState === 1) {
            ws.send(JSON.stringify({
              type: "auction_start",
              itemId: active.itemId, name: active.name, icon: active.icon,
              startingBid: active.currentBid, endsAt: active.endsAt,
            }));
            if (active.currentBidder) {
              ws.send(JSON.stringify({
                type: "auction_bid", itemId: active.itemId,
                currentBid: active.currentBid, currentBidder: active.currentBidder, endsAt: active.endsAt,
              }));
            }
          }
        }
        // 💀 مزامنة صناديق الموت النشطة (إن وُجدت) للاعب المنضمّ حديثاً — الصناديق
        // المؤمَّنة (crate_insurance) تبقى مخفية عن كل أحد سوى صاحبها فعلياً
        if (deathManager && ws.readyState === 1) {
          for (const crate of deathManager.getActiveCrates()) {
            if (crate.insured && crate.ownerId !== username) continue;
            ws.send(JSON.stringify({ type: "death_crate_spawn", ...crate }));
          }
        }
        // 🏛️ مزامنة حالة رحلة الشيخ الموسمية (هل المسار المميز مفتوح لهذا الموسم؟)
        if (seasonPassManager && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "season_pass_state", ...seasonPassManager.getSeasonState(username) }));
        }
        if (chatHistory.length && ws.readyState === 1) {
          const hidden = new Set((memStore.get(username)?.blockedPlayers || []).map(esc));
          ws.send(JSON.stringify({ type: "chat_history", list: chatHistory.filter((m) => !hidden.has(m.username)) }));
        }
        // 🏪 مزامنة قوائم السوق النشطة (إن وُجدت) للاعب المنضمّ حديثاً
        if (marketManager && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "market_listings_sync", listings: marketManager.getActiveListings() }));
        }
        // 🏛️ مزامنة حالة مجلس الشيوخ (lastClaimDate/streak) الموثوقة سيرفرياً — تلافي
        // اعتماد العميل على localStorage وحده كمصدر وحيد للحقيقة
        if (dailyLoginManager && ws.readyState === 1) {
          const pDataForSync = memStore.get(username);
          const dlState = pDataForSync?.dailyLogin;
          if (dlState) {
            ws.send(JSON.stringify({ type: "daily_login_state_sync", ...dlState }));
          }
        }
        // 🏆 ما استلمه اللاعب من الإنجازات بحسب الخادم — يصلح زر «استلم» العالق
        // حين يضيع حفظ العميل بعد استلام ناجح (كان الخادم يرد already_claimed بصمت)
        if (achievementRewards && ws.readyState === 1) {
          const claimedAch = memStore.get(username)?.claimedAchievements;
          if (Array.isArray(claimedAch) && claimedAch.length) {
            ws.send(JSON.stringify({ type: "achievements_claimed_sync", ids: claimedAch.slice(0, 200) }));
          }
        }
        // 🗺️ أحداث الخريطة المشتركة: الصناديق، زعيم الخريطة، القافلة
        if (ws.readyState === 1) {
          if (mapChests) ws.send(JSON.stringify(mapChests.listMessage()));
          if (mapMines) ws.send(JSON.stringify(mapMines.publicState()));
          if (mapBoss) ws.send(JSON.stringify(mapBoss.publicState()));
          if (mapThief) ws.send(JSON.stringify(mapThief.publicState()));
          if (mapTreasure) ws.send(JSON.stringify(mapTreasure.stateOf(username)));
          if (caravanManager?.publicState) ws.send(JSON.stringify(caravanManager.publicState()));
        }
        if (retention && ws.readyState === 1) {
          retention.onJoin(username, (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); });
        }
        // 🔢 رقم الهوية + 🤝 إخبار الأصدقاء المتصلين بدخولي
        if (playerIds) {
          const pid = playerIds.ensure(username);
          if (pid && ws.readyState === 1) ws.send(JSON.stringify({ type: "my_pid", pid }));
        }
        // 🏟️ تسوية موسم الساحة المنتهي (جائزته تصل البريد قبل عدّ غير المقروء)
        try { arena?.state(username); } catch (e) { logger.warn?.("arena settle failed", e?.message); }
        if (mailbox && ws.readyState === 1) {
          const unread = mailbox.unread(username);
          if (unread) ws.send(JSON.stringify({ type: "mail_unread", unread }));
        }
        if (friends) {
          const pIn = memStore.get(username);
          if (!existing && !heldCode) for (const f of (Array.isArray(pIn?.friends) ? pIn.friends : [])) sendTo(f, { type: "friend_online", username });
          if (Array.isArray(pIn?.friendIn) && pIn.friendIn.length && ws.readyState === 1) {
            ws.send(JSON.stringify({ type: "friend_requests_pending", count: friends.state(username).incoming.length }));
          }
        }
        // 👥 «لا فريق» تصل أيضًا: من انقطع أكثر من 30ث أُخرج من فريقه وكانت شاشته تعرضه فيه
        {
          const code = worldClients.get(username).partyCode;
          if (code) sendPartyState(code);
          else sendTo(username, { type: "party_state", code: null, members: [] });
        }
        sendDmList(username);
        broadcastWorld();
        const joinMsg = JSON.stringify({ type: "player_joined", username });
        worldClients.forEach((c) => {
          if (c.ws !== ws && c.ws.readyState === 1) c.ws.send(joinMsg);
        });
        markOnboarding(username, "entered");
        logger.info({ username, color }, "[WorldWS] joined");
      } else if (msg.type === "update" && username) {
        const c = worldClients.get(username);
        if (c) {
          const { validatePosition, clampPosition } = require("../validation/movement");
          const now = Date.now();
          const timeDelta = now - (c._lastMoveTs || now);
          // 🗺️ الوضع الحالي (العالم المفتوح / المعركة الملكية / كهف…): كل وضع خريطة
          // منفصلة بنفس الإحداثيات، فلا يرى اللاعب ولا يقاتل إلا من في وضعه.
          const newMode = normalizeMode(msg.mode, c.mode);
          const modeChanged = newMode !== (c.mode || "campaign");
          const prevMode = c.mode || "campaign";
          if (modeChanged) {
            // 🚪 الخروج من العالم المفتوح: نحفظ آخر موقع معتمد فيه، والعودة إليه
            // لا تُقبل إلا عند هذا الموقع أو نقطة الإحياء (كان تبديل الوضع مرتين
            // يسمح بالقفز لأي مكان في العالم المفتوح)
            if (prevMode === "campaign" && Number.isFinite(c.x) && Number.isFinite(c.y)) {
              c._campaignReturn = { x: c.x, y: c.y };
            }
            // 💚 من يغادر النمط وهو ساقط لم يعد ينتظر إنعاشًا (يُبلَّغ فريقه قبل التبديل)
            if (raid.isDowned(c, now)) {
              c.downedUntil = 0;
              notifyTeam(c, { type: "raid_ally_up", name: esc(c.username), revived: false });
            }
            c.mode = newMode;
            c._modeChangedAt = now;
            if (prevMode === COOP_MODE) coopLeave(c.username);
            if (prevMode === "battle_royale") brEliminate(c.username, "left");
            if (newMode === COOP_MODE && c._coopWanted) {
              const room = coopHorde.join(c);
              if (room) sendCoopState(room);
            }
            c._coopWanted = false;
            // ⏱️ بداية جولة النمط بساعة الخادم: مكافأة نهايتها تُقاس بالزمن الفعلي
            if (pveModeRewards?.isTimedMode?.(newMode)) c._modeRun = { mode: newMode, startedAt: now };
            // 🏴 دخول الغارة: حماية قصيرة عند الظهور، والحقيبة تبدأ فارغة
            if (newMode === raid.RAID_MODE) {
              c.raidCarry = 0;
              c.protectedUntil = Math.max(c.protectedUntil || 0, now + raid.RAID_SPAWN_PROTECTION_MS);
            }
          }
          // 💀 الساقط لا يتحرك حتى يُنعَش: الخادم يُبقي موضعه
          const frozen = !modeChanged && raid.isDowned(c, now);
          if (!frozen && (msg.x_position !== undefined || msg.y_position !== undefined)) {
            const lastX = c.x;
            const lastY = c.y;
            const newX = msg.x_position ?? lastX;
            const newY = msg.y_position ?? lastY;
            // 🚪 قفزات مشروعة: تبديل الوضع ينقل اللاعب لخريطة أخرى، والإحياء بعد
            // الهزيمة يعيده لمركز الواحة. كانت تُرفض كـ«حركة سريعة جداً» فيبقى
            // موقعه على الخادم قديماً وتُرفض كل تحديثاته بعدها (يتجمّد عند الآخرين).
            let isLegitJump = modeChanged || isRespawnPoint(newX, newY);
            if (modeChanged && newMode === "campaign" && c._campaignReturn && !isRespawnPoint(newX, newY)) {
              const ret = c._campaignReturn;
              if (!Number.isFinite(newX) || !Number.isFinite(newY) || Math.hypot(newX - ret.x, newY - ret.y) > CAMPAIGN_RETURN_TOLERANCE) {
                c.x = ret.x;
                c.y = ret.y;
                c._lastMoveTs = now;
                if (c.ws.readyState === 1) {
                  c.ws.send(JSON.stringify({ type: "pos_correction", x: ret.x, y: ret.y }));
                }
                return;
              }
              isLegitJump = true;
            }
            const result = isLegitJump
              ? { valid: Number.isFinite(newX) && Number.isFinite(newY), clamped: clampPosition(newX, newY), reason: "invalid coordinates" }
              : validatePosition(newX, newY, lastX, lastY, timeDelta);
            if (!result.valid) {
              if (c.ws.readyState === 1) {
                // نرسل الموقع المعتمد حتى يعود العميل إليه فعلاً بدل الانفصال الدائم
                c.ws.send(JSON.stringify({ type: "move_rejected", reason: result.reason, x: c.x, y: c.y }));
              }
              return;
            }
            c.x = result.clamped.x;
            c.y = result.clamped.y;
            c._lastMoveTs = now;
            c._posAt = now; // 🎞️ وقت هذا الموضع: يستوفي به الآخرون الحركة بسرعة ثابتة
            // ⏱️ وقت أخذ الموضع بساعة جوال صاحبه: يزيل تذبذب شبكته في الرفع من الرسم عند الآخرين
            const ct = Number(msg.ct);
            c._ct = Number.isFinite(ct) && ct > 0 ? Math.floor(ct) : 0;
            // إرسال الموقع المعتمد من الخادم لتصحيح العميل
            if (Math.abs(result.clamped.x - newX) > 2 || Math.abs(result.clamped.y - newY) > 2) {
              if (c.ws.readyState === 1) {
                c.ws.send(JSON.stringify({ type: "pos_correction", x: result.clamped.x, y: result.clamped.y }));
              }
            }
          }
          c.onMap = msg.on_map === 1; // ⛏️ خريطته مفتوحة الآن (لا في القرية)
          // ❤️ صحة القائد للعرض فقط (شريط الصحة عند الآخرين): لا يستعملها الخادم في
          // أي حسم. كانت تُقرأ عند الدخول فقط فيبقى شريطه عند الآخرين ثابتًا طوال الجلسة.
          if (msg.maxHp !== undefined) c.maxHp = displayInt(msg.maxHp, c.maxHp || 120, 1, 10_000_000);
          if (msg.hp !== undefined) {
            const nextHp = displayInt(msg.hp, c.hp, 0, c.maxHp || 120);
            // 🌿 من تلقى ضررًا ينكشف من شجيرته (ولا يختبئ وسط القتال)
            if (Number.isFinite(c.hp) && nextHp < c.hp) mapCover.reveal(c, now);
            c.hp = nextHp;
          }
          c.kills = displayInt(msg.kills, c.kills || 0, 0, 1e9);
          c.coinsEarned = displayInt(msg.coinsEarned, c.coinsEarned || 0, 0, 1e15);
          c.armyAlive = displayInt(msg.armyAlive, c.armyAlive ?? 8, 0, 1000);
          // 🛡️ لا نثق بـ level/army_power/allianceId من رسالة update — تبقى كما
          // حُدّدت عند join (من memStore الموثوق) لمنع تضخيم القوة القتالية أو
          // انتحال عضوية قبيلة حياً أثناء الجلسة. عضوية القبيلة تتغيّر فقط عبر
          // رسائل alliance_* المحقَّقة، وتُطبَّق مباشرة على worldClients هناك.
          // 💪 القوة الموحدة فورية: army_power تُقرأ من memStore (آخر حفظ موثوق
          // عبر /api/players بعد التحقق) بدل البقاء مجمَّدة على قيمة لحظة join —
          // كانت لوحة الترتيب الحية وPvP يعرضان قوة الجلسة القديمة حتى إعادة الدخول.
          {
            const savedPower = memStore.get(username);
            if (savedPower) {
              if (Number.isFinite(savedPower.army_power) && savedPower.army_power >= 0) {
                c.army_power = savedPower.army_power;
              }
              if (typeof savedPower.equippedWeapon === "string") {
                // 🛡️ فحص الملكية: لا نجهّز سلاحاً غير موجود في المصفوفة الموثوقة
                // (قد يبطله prestige reset أو حفظ قديم) — وإلا يُحسب ضرر سلاح غير مملوك.
                const eq = savedPower.equippedWeapon;
                const owned = eq === "" || (c.weapons || []).some(w => w.id === eq);
                c.equippedWeapon = owned ? eq : "";
              }
              if (Array.isArray(savedPower.weapons)) {
                c.weapons = savedPower.weapons;
              }
              // 🛡️ نفس المبدأ لبقية مدخلات computePlayerStats: تُقرأ من آخر حفظ
              // موثوق حتى تنعكس ترقية المباني/البحوث/المستويات على PvP فوراً
              // وبلا أي ادّعاء من العميل.
              if (savedPower.buildings && typeof savedPower.buildings === "object") c.buildings = savedPower.buildings;
              // 🛡️ شجرة الترقيات (دفاعها) ومستوى البطل (صحته): كانا يُحسبان في الساحة وحدها
              // لأن سجل الاتصال لا يحملهما، فلا يفيدان في قتال الخريطة والغارة
              if (savedPower.upgrades && typeof savedPower.upgrades === "object") c.upgrades = savedPower.upgrades;
              if (savedPower.hero && typeof savedPower.hero === "object") c.hero = savedPower.hero;
              if (savedPower.research && typeof savedPower.research === "object") c.research = savedPower.research;
              if (Number.isFinite(savedPower.level)) c.level = savedPower.level;
              if (Number.isFinite(savedPower.unitLevel)) c.unitLevel = savedPower.unitLevel;
              if (Number.isFinite(savedPower.trainingLevel)) c.trainingLevel = savedPower.trainingLevel;
              if (Number.isFinite(savedPower.prestigeLevel)) c.prestigeLevel = savedPower.prestigeLevel;
              if (Number.isFinite(savedPower.armyYardLevel)) c.armyYardLevel = savedPower.armyYardLevel;
              if (Number.isFinite(savedPower.knowledgeLevel)) c.knowledgeLevel = savedPower.knowledgeLevel;
              if (typeof savedPower.knowledgeType === "string") c.knowledgeType = savedPower.knowledgeType;
              // 🤝 عضوية التحالف الحيّة: كانت تُقرأ مرة واحدة عند join فقط، فيبقى
              // c.allianceId قديماً بعد الانضمام/المغادرة ويخطئ حارس resolve_pvp.
              if (typeof savedPower.allianceId === "string") c.allianceId = savedPower.allianceId;
            }
          }
          // 🏴 قيمة الحقيبة المحمولة في الغارة (مقصوصة بسقف الخادم): هي ما يخسره
          // اللاعب لمن يهزمه، ولا تُصرف إلا بالتسليم عبر pve_claim_reward
          if (c.mode === raid.RAID_MODE && msg.raid_carry !== undefined) c.raidCarry = raid.clampCarry(msg.raid_carry);
          if (msg.br_hp !== undefined) c.br_hp = Math.max(0, msg.br_hp);
          if (msg.br_alive !== undefined) c.br_alive = msg.br_alive;
          broadcastWorld(ws);
        }
      } else if (msg.type === "leave" && username) {
        const c = worldClients.get(username);
        if (c && c.ws === ws) {
          c._explicitLeave = true;
          worldClients.delete(username);
          coopLeave(username);
          brEliminate(username, "left");
          holdParty(username, c.partyCode);
          const despawnMsg = JSON.stringify({ type: "player_despawn", username });
          worldClients.forEach((cl) => {
            if (cl.ws.readyState === 1) cl.ws.send(despawnMsg);
          });
          broadcastWorld();
          logger.info({ username }, "[WorldWS] left map explicitly");
        }
      } else if (msg.type === "monsters_req" && username) {
        // 🐺 العميل وجد وحشًا لا يعرف هويته (عاد من نمط أو فاته تغيير): القائمة الكاملة له وحده
        const c = worldClients.get(username);
        const now = Date.now();
        if (c && now - (c._monstersReqAt || 0) >= 1000 && ws.readyState === 1) {
          c._monstersReqAt = now;
          ws.send(JSON.stringify(monsterSync.fullRosterMessage(worldMonsters, now)));
        }
      } else if (msg.type === "monster_dmg" && username) {
        // ⚔️ ضرر مجمّع من جوال اللاعب: h = [[id, ضرر], ...] — الخادم يقصّه بدلوه ويطرحه
        const c = worldClients.get(username);
        if (!c || !Array.isArray(msg.h)) return;
        const now = Date.now();
        for (const row of msg.h.slice(0, MONSTER_DMG_MAX_ROWS)) {
          if (!Array.isArray(row)) continue;
          const mon = worldMonsters.find((m) => m.id === row[0]);
          const r = hitMonster(c, mon, ambush ? row[1] * mapCover.AMBUSH_MULT : row[1], now);
          if (row[2] && r.applied) applyAbilityControl(c, memStore.get(username)?.equippedWeapon, row[2], mon, now);
        }
      } else if (msg.type === "monster_killed" && username) {
        // ☠️ الوحش مات على جوال اللاعب: آخر ضرره (ما بقي من صحته) يمر بالحراس نفسها،
        // والخادم يحسم الموت. إن نجا الوحش يُخبَر الجوال ليعيده حيًا.
        const mon = worldMonsters.find(m => m.id === msg.id);
        const c = worldClients.get(username);
        if (mon && mon.alive && c) {
          const r = hitMonster(c, mon, mon.hp);
          if (r.reason === "safe_zone") {
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: "error", message: "🚫 المنطقة الآمنة — اخرج منها للقتال" }));
            return;
          }
          if (r.reason === "too_far") {
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: "error", message: "أنت بعيد جداً عن هذا الوحش" }));
          }
          if (mon.alive && ws.readyState === 1) {
            ws.send(JSON.stringify({ type: "monster_hit", id: mon.id, hp: Math.round(mon.hp), maxHp: mon.maxHp, survived: true }));
          }
        }
      } else if (msg.type === "map_chest_open" && username && mapChests && pveModeRewards) {
        // 🎁 صندوق خريطة حقيقي: بجواره، أول من يفتحه يأخذه، والمكافأة من الخادم
        const c = worldClients.get(username);
        const id = typeof msg.id === "string" ? msg.id.slice(0, 32) : "";
        const chk = mapChests.check(id, c);
        if (!chk.ok) { if (ws.readyState === 1) ws.send(JSON.stringify({ type: "map_chest_open_response", id, ok: false, reason: chk.reason })); return; }
        const result = pveModeRewards.claimChest(username, { context: "world", tier: chk.chest.tier });
        if (result && result.ok) {
          mapChests.take(id);
          recordEconomyEvent({ username, action: "chest_world", deltas: result.reward, requestId: null });
          broadcastAll({ type: "map_chest_taken", id, by: esc(username) });
        }
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "map_chest_open_response", id, tier: chk.chest.tier, ...result }));
      } else if (msg.type === "pvp_attack" && username) {
        const target = msg.target;
        const attacker = username;
        const tc = worldClients.get(target);
        // 🛡️ القوة المعروضة للضحية تُقرأ من حالة المهاجم الموثوقة سيرفرياً
        // (مضبوطة عند join من memStore) وليس من ادّعاء msg.myPower — كان
        // العميل يستطيع إرسال أي رقم هنا لتضليل الضحية نفسياً/اجتماعياً
        // (لا تأثير اقتصادي مباشر، لكنه لا يزال ادّعاءً كاذباً غير موثوق).
        const ac = worldClients.get(attacker);
        // 🌿 الهجوم من الاختباء: الضربة الأولى تُحفظ حتى يصل طلب الحسم (resolve_pvp)
        if (ac) ac._ambushOn = ambush ? { target, until: now + AMBUSH_PVP_MS } : null;
        // 🛡️ لا إنذار هجوم لمعركة سترفضها حماية المبتدئ
        if (ac && tc && (ac.mode || "campaign") === "campaign" && newbieShieldReason(pvpLevel(ac), pvpLevel(tc))) return;
        // 🛡️ إشعار الهجوم فقط لخصم قريب في نفس الوضع — كان يصل لأي لاعب في أي مكان
        // فيُستغل لإزعاج اللاعبين بإشعارات هجوم وهمية.
        const sameMode = (ac?.mode || "campaign") === (tc?.mode || "campaign");
        const near = ac && tc && Math.hypot(ac.x - tc.x, ac.y - tc.y) <= 260;
        const lastNotify = ac?._lastPvpNotifyAt || 0;
        if (!ac || !sameMode || !near || Date.now() - lastNotify < 2000) return;
        if (!mapCover.canSee(ac, tc, Date.now())) return; // 🌿 لا يُهاجَم من لا يُرى
        ac._lastPvpNotifyAt = Date.now();
        if (tc && tc.ws.readyState === 1) {
          tc.ws.send(JSON.stringify({ type: "pvp_notify", attacker: esc(attacker), power: ac?.army_power || 0, ...(ambush ? { ambush: true } : {}) }));
        }
      } else if (msg.type === "resolve_pvp" && username) {
        // 🛡️ PvP محسوب بالكامل من الخادم — اللاعب لا يقرر الفائز
        const targetName = msg.target;
        const now = Date.now();
        const c = worldClients.get(username);
        const tc = worldClients.get(targetName);
        if (!c || !tc) return;
        if (tc._disconnectedAt) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "error", message: "الخصم غادر العالم" }));
          return;
        }
        if (!mapCover.canSee(c, tc, now)) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "error", message: "🌿 الخصم مختبئ" }));
          return;
        }
        // 🌿 كمين: من هذه الرسالة نفسها أو من pvp_attack التي سبقتها على الخصم نفسه
        const armed = c._ambushOn;
        const fromCover = ambush || (!!armed && armed.target === targetName && now <= armed.until);
        const pvpOpts = { openingMult: fromCover ? mapCover.AMBUSH_MULT : 1 };
        // 👑 مبارزة داخل المعركة الملكية: الخادم يحسمها، والخاسر يخرج من المباراة
        if (c.mode === "battle_royale" && tc.mode === "battle_royale") {
          const block = brMatches.duelBlock(username, targetName, c.x, c.y, tc.x, tc.y);
          if (block) {
            if (ws.readyState === 1) ws.send(JSON.stringify({ type: "br_duel_result", ok: false, reason: block, opponent: targetName }));
            return;
          }
          c._ambushOn = null;
          const battle = simulatePvPFull(c, tc, pvpOpts);
          const winner = battle.attackerWon ? username : targetName;
          const loser = battle.attackerWon ? targetName : username;
          for (const [cl, won] of [[c, battle.attackerWon], [tc, !battle.attackerWon]]) {
            if (cl.ws.readyState === 1) cl.ws.send(JSON.stringify({ type: "br_duel_result", ok: true, won, opponent: cl === c ? targetName : username, ...(fromCover ? { ambush: true } : {}) }));
          }
          brEliminate(loser, winner);
          return;
        }
        const block = openPvpBlock(c, tc, now);
        if (block) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "error", message: block }));
          return;
        }
        const lastPvP = Math.max(_pvpCooldowns.get(username) || 0, _pvpCooldownByUser.get(username) || 0);
        if (now - lastPvP < 5000) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "error", message: "انتظر قليلاً قبل PvP" }));
          return;
        }
        _pvpCooldowns.set(username, now);
        _pvpCooldownByUser.set(username, now);

        // حساب المعركة من الخادم بشكل حاسم — هذه هي النتيجة الرسمية الوحيدة المعتمدة
        c._ambushOn = null;
        const battle = simulatePvPFull(c, tc, pvpOpts);
        const won = battle.attackerWon;
        const loserClient = won ? tc : c;
        // ⏳ يبدأ عدّاد الحماية بعد الحسم مباشرة (نفس مدة العميل: 30ث)
        loserClient.protectedUntil = Date.now() + 30_000;
        loserClient.minesLost = true; // ⛏️ طُرد من المنجم (server/logic/mapMines.js)
        // 💰 الخسارة لا تتجاوز ما يملكه الخاسر فعلاً، والربح لا يتجاوز الخسارة: كان
        // الفائز يربح حتى من خصم مفلس (طباعة نقود من العدم، ومزرعة حسابات وهمية).
        const loserCashNow = Math.max(0, memStore.get(won ? targetName : username)?.cash || 0);
        const loserLoss = Math.min(computeLoot(loserClient.army_power || 5000, false).cash, 50000, loserCashNow);
        const winnerGain = Math.min(computeLoot(loserClient.army_power || 5000, true).cash, 25000, loserLoss);

        // 🛡️ تطبيق المكافآت/الخسائر على الخادم — بدون هذا، لا توجد عواقب اقتصادية حقيقية لـ PvP
        const winnerName = won ? username : targetName;
        const loserN = won ? targetName : username;
        const winnerData = memStore.get(winnerName);
        const loserData = memStore.get(loserN);
        // 🪙 ذهب الغنيمة يُؤخذ من ذهب الخاسر (لا يُطبع من العدم)
        const goldGain = goldLoot(winnerGain, loserData?.gold);
        if (winnerData) {
          winnerData.cash = (winnerData.cash || 0) + winnerGain;
          winnerData.gold = (winnerData.gold || 0) + goldGain;
          memStore.set(winnerName, winnerData);
          markDirty(winnerName);
          recordEconomyEvent({ username: winnerName, action: "pvp_win", deltas: { cash: winnerGain, gold: goldGain } });
          retention?.onEvent(winnerName, "pvp_win");
        }
        if (loserData) {
          loserData.cash = Math.max(0, (loserData.cash || 0) - loserLoss);
          loserData.gold = Math.max(0, (loserData.gold || 0) - goldGain);
          memStore.set(loserN, loserData);
          markDirty(loserN);
        }

        // ⚔️ نتيجة كاملة لكل طرف: الفائز، الجولات، الجنود الساقطون، الضرر، الغنائم والخسائر
        const ambushFlag = fromCover ? { ambush: true } : {};
        const outcome = buildPvPOutcome({ battle, attackerPower: c.army_power || 0, defenderPower: tc.army_power || 0, cashGain: winnerGain, cashLoss: loserLoss, goldGain });
        if (tc.ws.readyState === 1) {
          tc.ws.send(JSON.stringify({ type: "pvp_result", opponent: username, side: "defense", ...ambushFlag, ...outcome.defender }));
        }
        if (c.ws.readyState === 1) {
          c.ws.send(JSON.stringify({ type: "pvp_result", opponent: targetName, side: "attack", ...ambushFlag, ...outcome.attacker }));
        }
        // 📬 تقرير المعركة في بريد الطرفين
        if (mailbox) {
          try {
            mailbox.send(username, pvpReport({ side: "attack", opponent: targetName, ...outcome.attacker }));
            mailbox.send(targetName, pvpReport({ side: "defense", opponent: username, ...outcome.defender }));
          } catch (e) { logger.warn?.("pvp report mail failed", e?.message); }
        }
        // الخاسر (مهاجمًا أو مدافعًا) يعود لقريته فيختفي من خرائط الآخرين
        {
          const despawnMsg = JSON.stringify({ type: "player_despawn", username: loserN });
          worldClients.forEach((cl) => { if (cl.ws.readyState === 1) cl.ws.send(despawnMsg); });
        }
        // إشعار Push إضافي (لا يستبدل رسائل WS أعلاه) للطرف الخاسر
        const loserName = won ? targetName : username;
        const loserSub = memStore.get(loserName)?.pushSubscription;
        if (loserSub) {
          sendPush(loserSub, { title: "⚔️ هجوم PvP", body: `هزمك ${won ? username : targetName} في معركة!`, url: "/" });
        }
        const pvpMsg = JSON.stringify({
          type: "broadcast_chat",
          username: "⚔️ النظام",
          message: won
            ? `${username} انتصر على ${targetName}!`
            : `${targetName} هزم ${username}!`,
        });
        worldClients.forEach((cl) => { if (cl.ws.readyState === 1) cl.ws.send(pvpMsg); });
      } else if (msg.type === "raid_attack" && username) {
        // 🏴 قتال الغرباء في غارة الاستخراج — الخادم يحسم، والرهان الحقيبة المحمولة فقط
        const c = worldClients.get(username);
        const tc = worldClients.get(String(msg.target || ""));
        if (!c) return;
        const block = !tc ? "الخصم غادر"
          : !mapCover.canSee(c, tc, now) ? "الخصم مختبئ"
            : raid.raidAttackBlock(c, tc, now, memStore);
        if (block) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "raid_attack_failed", target: esc(String(msg.target || "")), reason: block }));
          return;
        }
        c._raidAttackAt = now;
        const battle = simulatePvPFull(c, tc, { openingMult: ambush ? mapCover.AMBUSH_MULT : 1 });
        const ambushFlag = ambush ? { ambush: true } : {};
        const winner = battle.attackerWon ? c : tc;
        const loser = battle.attackerWon ? tc : c;
        const taken = raid.applyRaidOutcome(winner, loser, now);
        const send = (cl, payload) => { if (cl.ws.readyState === 1) cl.ws.send(JSON.stringify(payload)); };
        send(winner, { type: "raid_result", opponent: esc(loser.username), won: true, loot: taken, attacker: winner === c, ...ambushFlag });
        send(loser, { type: "raid_result", opponent: esc(winner.username), won: false, loot: taken, attacker: loser === c, ...ambushFlag });
        recordEconomyEvent({ username: winner.username, action: "raid_loot", deltas: { carry: taken } });
      } else if (msg.type === "raid_give" && username) {
        // 🩹 إعطاء باندج/جرعة لحليف قريب في الغارة. الخادم يتحقق من الحلف والمسافة
        // ثم يبلّغ الطرفين؛ العميل المعطي يُنقص عنصره فقط عند raid_give_ok.
        const c = worldClients.get(username);
        const tc = worldClients.get(String(msg.target || ""));
        if (!c) return;
        const item = String(msg.item || "");
        const block = tc ? raid.raidGiveBlock(c, tc, item, now, memStore) : "حليفك غادر";
        if (block) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "raid_give_failed", reason: block }));
          return;
        }
        c._raidGiveAt = now;
        const heal = raid.clampHeal(msg.heal);
        if (tc.ws.readyState === 1) tc.ws.send(JSON.stringify({ type: "raid_gift", from: esc(username), item, heal }));
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "raid_give_ok", target: esc(tc.username), item }));
      } else if (msg.type === "raid_down" && username) {
        // 💀→💚 سقوط في الغارة: إن كان معك حليف تبقى ساقطًا مدة الإنعاش بدل الموت
        const c = worldClients.get(username);
        if (!c) return;
        const block = raid.raidDownBlock(c, worldClients, memStore, now);
        if (block) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "raid_down_ack", ok: false, reason: block }));
          return;
        }
        c.downedUntil = now + raid.RAID_DOWN_MS;
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "raid_down_ack", ok: true, until: c.downedUntil, ms: raid.RAID_DOWN_MS }));
        notifyTeam(c, { type: "raid_ally_downed", name: esc(username), x: c.x, y: c.y, ms: raid.RAID_DOWN_MS });
        broadcastWorld();
      } else if (msg.type === "raid_down_end" && username) {
        // استسلام أو انتهاء المهلة: لم يعد ساقطًا
        const c = worldClients.get(username);
        if (c && c.downedUntil) {
          c.downedUntil = 0;
          notifyTeam(c, { type: "raid_ally_up", name: esc(username), revived: false });
          broadcastWorld();
        }
      } else if (msg.type === "raid_revive" && username) {
        const c = worldClients.get(username);
        const tc = worldClients.get(String(msg.target || ""));
        if (!c) return;
        const block = tc ? raid.raidReviveBlock(c, tc, now, memStore) : "حليفك غادر";
        if (block) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "raid_revive_failed", reason: block }));
          return;
        }
        tc.downedUntil = 0;
        if (tc.ws.readyState === 1) tc.ws.send(JSON.stringify({ type: "raid_revived", from: esc(username), hpRatio: raid.RAID_REVIVE_HP_RATIO }));
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "raid_revive_ok", target: esc(tc.username) }));
        notifyTeam(tc, { type: "raid_ally_up", name: esc(tc.username), revived: true, by: esc(username) });
        broadcastWorld();
      } else if (msg.type === "chat" && username) {
        // 🗨️ دردشة 4 قنوات: عام (الجميع)، قبلي (أعضاء التحالف فقط)، همس (مستلم واحد)،
        // فريق (أعضاء الحزب فقط: لوبي «فريقك» وداخل النمط، لا تُحفظ في السجل العام)
        const channel = ["general", "alliance", "whisper", "party"].includes(msg.channel) ? msg.channel : "general";
        // ما لا يصل لأحد يُبلَّغ به المرسل (كان يُسقط بصمت فيظن أن رسالته وصلت)
        const chatFail = (reason) => sendTo(username, { type: "chat_failed", channel, reason });
        if (channel === "party" && !worldClients.get(username)?.partyCode) { chatFail("انضم إلى فريق أولًا"); return; }
        if (channel === "alliance" && !allianceManager?.getMyAlliance(username)) { chatFail("انضم إلى قبيلة أولًا"); return; }
        const cleanMessage = filterChatMessage(String(msg.message || "").slice(0, 200));
        if (!cleanMessage.trim()) return;
        // 🛡️ رسالة واحدة كل ثانية لكل لاعب — حد 60 رسالة/ث العام كان يسمح بإغراق الشات
        const chatClient = worldClients.get(username);
        if (chatClient) {
          if (now - (chatClient._lastChatAt || 0) < 1000) { chatFail("تمهّل ثانية بين رسالة وأخرى"); return; }
          chatClient._lastChatAt = now;
        }
        { const pd = memStore.get(username); if (pd) { achievementStats.bump(pd, "chat"); markDirty(username); } }
        const chatPayload = { username: esc(username), message: esc(cleanMessage), channel };

        if (channel === "party") {
          const code = worldClients.get(username).partyCode;
          for (const m of partyMembers(worldClients, code)) if (!hasBlocked(m, username)) sendTo(m, { type: "broadcast_chat", ...chatPayload });
        } else if (channel === "whisper") {
          // الهدف بالاسم أو برقم الهوية؛ تُحفظ الرسالة ليقرأها الصديق غير المتصل عند دخوله
          const wanted = String(msg.target || "").trim().slice(0, 30);
          const r = directChat.send(username, memStore.has(wanted) ? wanted : (playerIds?.usernameOf(wanted) || wanted), cleanMessage);
          if (!r.ok) { chatFail(r.reason); return; }
          const whisperMsg = { type: "broadcast_chat", ...chatPayload, to: esc(r.to), t: r.t };
          sendTo(r.to, whisperMsg);
          sendTo(username, whisperMsg); // صدى للمرسل نفسه ليرى رسالته
        } else if (channel === "alliance") {
          if (allianceManager) {
            const alliance = allianceManager.getMyAlliance(username);
            if (alliance) {
              allianceManager.broadcastToMembers(alliance, { type: "broadcast_chat", ...chatPayload }, (n) => hasBlocked(n, username));
            }
          }
        } else {
          chatHistory.push(chatPayload);
          if (chatHistory.length > CHAT_HISTORY_MAX) chatHistory.shift();
          const chatMsg = JSON.stringify({ type: "broadcast_chat", ...chatPayload });
          worldClients.forEach((c) => { if (c.ws.readyState === 1 && !hasBlocked(c.username, username)) c.ws.send(chatMsg); });
          if (broadcastBus) broadcastBus.publish("chat", chatPayload);
        }
      } else if (msg.type === "dm_list_req" && username) {
        sendDmList(username);
      } else if ((msg.type === "dm_open" || msg.type === "dm_read") && username) {
        const other = String(msg.with || "").slice(0, 30);
        directChat.markRead(username, other);
        if (msg.type === "dm_open") sendTo(username, { type: "dm_history", with: other, online: friendCtx().isOnline(other), list: directChat.history(username, other) });
        sendDmList(username);
      } else if (msg.type === "auction_bid" && username && auctionManager) {
        const result = auctionManager.placeBid(username, msg.amount);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "auction_bid_response", ...result }));
        }
      } else if (msg.type === "player_died" && username && deathManager) {
        // 💀 موقع الموت يُقرأ من حالة اللاعب المتتبَّعة على الخادم، وليس من رسالة
        // العميل — يمنع الادّعاء بالموت خارج الواحة بينما اللاعب فعلياً بداخلها
        const client = worldClients.get(username);
        if (client) {
          const deathResult = deathManager.handlePlayerDeath(username, client.x, client.y);
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: "player_died_response", ...deathResult }));
          }
        }
      } else if (msg.type === "death_crate_claim" && username && deathManager) {
        const result = deathManager.claimCrate(username, msg.crateId);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "death_crate_claim_response", ...result }));
        }
      } else if (msg.type === "crate_insure" && username && deathManager) {
        const result = deathManager.insureCrate(username, msg.crateId);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "crate_insure_response", ...result }));
        }
      } else if (msg.type === "auction_ticket_buy" && username && auctionManager) {
        const result = auctionManager.buyTicket(username);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "auction_ticket_buy_response", ...result }));
        }
      } else if (msg.type === "cosmetic_purchase" && username && cosmeticsShop) {
        const result = cosmeticsShop.purchase(username, msg.itemId);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "cosmetic_purchase_response", ...result }));
        }
      } else if (msg.type === "cosmetic_equip" && username && cosmeticsShop) {
        const result = cosmeticsShop.equip(username, msg.itemId);
        if (result.ok) {
          const client = worldClients.get(username);
          if (client) client.cosmetics = result.cosmetics;
        }
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "cosmetic_equip_response", ...result }));
        }
      } else if (retention && username && retention.handles(msg.type)) {
        // 🎟️🐉⚔️📖 الموسم، الزعيم العالمي، حرب القبائل، الألبوم، خزانة الأشكال
        retention.handle(msg, username, (obj) => { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); });
      } else if (msg.type === "season_pass_unlock" && username && seasonPassManager) {
        const result = seasonPassManager.unlockPremium(username);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "season_pass_unlock_response", ...result }));
        }
      } else if (msg.type === "market_sync_req" && username && marketManager) {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "market_listings_sync", listings: marketManager.getActiveListings() }));
      } else if (msg.type === "market_list" && username && marketManager) {
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `ml:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const result = marketManager.listItem(username, msg.listing || {});
        const resp = { type: "market_list_response", ...result };
        if (requestId) saveIdempotentResult(username, `ml:${requestId}`, resp);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(resp));
        }
      } else if (msg.type === "market_buy" && username && marketManager) {
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `mb:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const result = marketManager.buyListing(username, msg.listingId, msg.quantity);
        if (result && result.ok) recordEconomyEvent({ username, action: "market_buy", deltas: { listingId: msg.listingId, quantity: msg.quantity }, requestId });
        const resp = { type: "market_buy_response", ...result };
        if (requestId) saveIdempotentResult(username, `mb:${requestId}`, resp);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(resp));
        }
      } else if (msg.type === "friend_gift_status" && username) {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "friend_gift_state", ...friendGifts.giftStatus(memStore, getDefaultPlayer, username) }));
      } else if (msg.type === "friend_gift_send" && username) {
        const to = String(msg.to || "").slice(0, 30);
        const result = friendGifts.sendGift(memStore, getDefaultPlayer, markDirty, username, to);
        if (result.ok) {
          recordEconomyEvent({ username: to, action: "friend_gift", deltas: { from: username, ...result.reward } });
          sendTo(to, { type: "friend_gift_received", from: username, reward: result.reward });
        }
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "friend_gift_response", ...result, ...friendGifts.giftStatus(memStore, getDefaultPlayer, username) }));
      } else if (msg.type === "market_sell_npc" && username && marketManager) {
        const result = marketManager.sellToMerchant(username, String(msg.itemId || ""), msg.quantity);
        if (result.ok) recordEconomyEvent({ username, action: "market_sell_npc", deltas: { itemId: result.itemId, quantity: result.quantity, cash: result.cash } });
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "market_sell_npc_response", ...result }));
      } else if (msg.type === "market_remove" && username && marketManager) {
        const result = marketManager.removeListing(username, msg.listingId);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "market_remove_response", ...result }));
        }
      } else if (msg.type === "market_goldpack_info" && username && marketManager) {
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "market_goldpack_info_response", ...marketManager.goldPackInfo(username) }));
      } else if (msg.type === "market_goldpack_buy" && username && marketManager) {
        // 🪙 مقايضة الذهب بحزمة مخطوطات/مطارق — السعر والخصم على الخادم
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `gp:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const result = marketManager.buyGoldPack(username, String(msg.item || "").slice(0, 20));
        if (result && result.ok) recordEconomyEvent({ username, action: "gold_pack", deltas: { gold: -result.spentGold, [result.item]: result.received }, requestId });
        const resp = { type: "market_goldpack_buy_response", ...result };
        if (requestId) saveIdempotentResult(username, `gp:${requestId}`, resp);
        if (ws.readyState === 1) ws.send(JSON.stringify(resp));
      } else if (msg.type === "market_convert" && username && marketManager) {
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `mc:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const result = marketManager.convertResource(username, msg.from, msg.to, msg.amount);
        if (result && result.ok) recordEconomyEvent({ username, action: "market_convert", deltas: { from: msg.from, to: msg.to, amount: msg.amount }, requestId });
        const resp = { type: "market_convert_response", ...result };
        if (requestId) saveIdempotentResult(username, `mc:${requestId}`, resp);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(resp));
        }
      } else if (msg.type === "daily_login_claim" && username && dailyLoginManager) {
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `dl:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const result = dailyLoginManager.claim(username);
        if (result && result.ok) {
          recordEconomyEvent({ username, action: "daily_login_claim", deltas: result.reward || {}, requestId });
          retention?.onEvent(username, "daily_login");
        }
        const resp = { type: "daily_login_claim_response", ...result };
        if (requestId) saveIdempotentResult(username, `dl:${requestId}`, resp);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(resp));
        }
      } else if (msg.type === "tribe_help" && username && allianceManager) {
        // 🆘 نداء نجدة — يرسل موقع اللاعب لكل أعضاء تحالفه فقط
        const alliance = allianceManager.getMyAlliance(username);
        if (alliance) {
          const client = worldClients.get(username);
          allianceManager.broadcastToMembers(alliance, {
            type: "tribe_help",
            x: client?.x ?? msg.x,
            y: client?.y ?? msg.y,
            playerName: esc(username),
          });
        }
      } else if (msg.type && msg.type.startsWith("war_") && warManager && username) {
        // 🏜️ معالج رسائل الحرب القبلية
        const result = warManager.handleMessage(msg, username, ws);
        if (result && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "war_response", requestType: msg.type, ...result }));
        }
      } else if (msg.type && msg.type.startsWith("alliance_") && allianceManager && username) {
        // 🏜️ معالج رسائل التحالف/القبيلة (بحث/إنشاء/انضمام/موافقة/رتب/خزينة)
        Promise.resolve(allianceManager.handleMessage(msg, username, ws))
          .then((result) => {
            if (result && ws.readyState === 1) {
              ws.send(JSON.stringify({ type: "alliance_response", requestType: msg.type, ...result }));
            }
          })
          .catch((err) => {
            logger.error({ err: err.message, type: msg.type, username }, "[AllianceWS] handler error");
            if (ws.readyState === 1) {
              ws.send(JSON.stringify({ type: "alliance_response", requestType: msg.type, ok: false, reason: "internal_error" }));
            }
          });
      } else if (allianceHelp && HELP_MSG_TYPES.has(msg.type) && username) {
        // 🤝 مساعدة القبيلة (server/logic/allianceHelp.js)
        if (!friendRateOk(ws)) { sendTo(username, { type: "help_result", ok: false, reason: "slow_down" }); return; }
        if (msg.type === "help_request") {
          const r = allianceHelp.request(username);
          sendTo(username, { type: "help_result", action: msg.type, ok: r.ok, reason: r.reason });
          if (r.ok) sendTo(username, { type: "research_state", action: "research_sync", research: r.research, active: r.active });
        } else if (msg.type === "help_give") {
          const r = allianceHelp.help(username, msg.target === "*" ? "*" : String(msg.target || "").slice(0, 30));
          if (r.ok && r.granted) recordEconomyEvent({ username, action: "alliance_help", deltas: r.granted });
          sendTo(username, { type: "help_result", action: msg.type, ...r });
        }
        sendTo(username, { type: "help_list", ...allianceHelp.list(username) });
      } else if (rally && RALLY_MSG_TYPES.has(msg.type) && username) {
        // 🚩 حشد القبيلة (server/logic/rally.js)
        if (!friendRateOk(ws)) { sendTo(username, { type: "rally_result_ack", ok: false, reason: "slow_down" }); return; }
        if (msg.type === "rally_get") { sendTo(username, { type: "rally_state", ...rally.state(username) }); return; }
        const r = msg.type === "rally_open" ? rally.open(username) : rally.join(username);
        sendTo(username, { type: "rally_result_ack", action: msg.type, ...r });
      } else if (arena && ARENA_MSG_TYPES.has(msg.type) && username) {
        // 🏟️ ساحة المبارزة (server/logic/arena.js) — الخادم يختار الخصوم ويحسم القتال
        if (!friendRateOk(ws)) { sendTo(username, { type: "arena_result", ok: false, reason: "slow_down" }); return; }
        if (msg.type === "arena_top") {
          sendTo(username, { type: "arena_top", ...arena.leaderboard(username) });
          return;
        }
        if (msg.type === "arena_attack") {
          const r = arena.attack(username, String(msg.target || "").slice(0, 30));
          sendTo(username, { type: "arena_result", ...r });
          if (r.ok && r.won) retention?.onEvent(username, "pvp_win");
        }
        sendTo(username, { type: "arena_state", state: arena.state(username), opponents: arena.findOpponents(username, msg.type === "arena_refresh") });
      } else if (mailbox && MAIL_MSG_TYPES.has(msg.type) && username) {
        // 📬 صندوق البريد (server/logic/mailbox.js) — الخادم وحده يسلّم الجوائز
        if (!friendRateOk(ws)) { sendTo(username, { type: "mail_result", ok: false, reason: "slow_down", action: msg.type }); return; }
        const id = msg.id === "*" ? "*" : String(msg.id || "").slice(0, 40);
        if (msg.type === "mail_list") {
          sendTo(username, { type: "mail_state", ...mailbox.list(username) });
          return;
        }
        let r;
        if (msg.type === "mail_read") r = mailbox.markRead(username, id);
        else if (msg.type === "mail_claim") r = mailbox.claim(username, id);
        else if (msg.type === "mail_delete") r = mailbox.remove(username, id);
        else r = mailbox.sendTribe(username, { title: msg.title, body: msg.body });
        if (r.ok && msg.type === "mail_claim") recordEconomyEvent({ username, action: "mail_claim", deltas: r.granted || {} });
        sendTo(username, { type: "mail_result", action: msg.type, ...r });
        if (msg.type !== "mail_tribe") sendTo(username, { type: "mail_state", ...mailbox.list(username) });
      } else if (friends && FRIEND_MSG_TYPES.has(msg.type) && username) {
        // 🤝 الأصدقاء والبحث وبطاقة اللاعب (server/logic/friends.js)
        if (!friendRateOk(ws)) { sendTo(username, { type: "friend_result", ok: false, reason: "slow_down", action: msg.type }); return; }
        const ctx = friendCtx();
        const target = String(msg.to || msg.name || "").slice(0, 30);
        if (msg.type === "friends_state_req") {
          sendTo(username, { type: "friends_state", ...friends.state(username, ctx) });
        } else if (msg.type === "player_search") {
          sendTo(username, { type: "player_search_result", q: String(msg.q || "").slice(0, 30), list: friends.search(username, msg.q, ctx) });
        } else if (msg.type === "player_card_req") {
          const resolved = memStore.has(target) ? target : (playerIds?.usernameOf(target) || target);
          if (!memStore.has(resolved)) { sendTo(username, { type: "player_card", username: target, missing: true }); return; }
          const pData = memStore.get(resolved);
          const tribe = pData?.allianceId ? (allianceManager?.getMyAlliance?.(resolved)?.name || "") : "";
          sendTo(username, { type: "player_card", ...friends.summary(resolved, ctx), alliance: tribe || "", relation: friends.relation(username, resolved), blocked: hasBlocked(username, resolved), kills: Math.floor(Number(pData?.kills) || 0), team: teamCard(teamStatus(username, resolved)) });
        } else {
          const act = { friend_request: friends.request, friend_accept: friends.accept, friend_decline: friends.decline, friend_cancel: friends.cancel, friend_remove: friends.remove, friend_block: friends.block, friend_unblock: friends.unblock }[msg.type];
          const r = act(username, target);
          sendTo(username, { type: "friend_result", action: msg.type, ...r });
          if (r.ok) {
            sendTo(username, { type: "friends_state", ...friends.state(username, ctx) });
            const other = r.to;
            if (msg.type === "friend_request" && r.status === "sent") sendTo(other, { type: "friend_request_received", from: username, pid: playerIds?.pidOf(username) || 0 });
            if (r.status === "accepted") sendTo(other, { type: "friend_accepted", by: username });
            if (r.status === "blocked" || r.status === "unblocked") sendDmList(username);
            if (worldClients.has(other)) sendTo(other, { type: "friends_state", ...friends.state(other, ctx) });
          }
        }
      } else if (msg.type === "party_start_mode" && username) {
        // 🚀 «ابدأ معًا»: عضو في الفريق يُدخل كل أعضائه نفس النمط
        // 🏕️ القائد (صانع الغرفة) يبدأ حين يكون الكل «جاهز» والنمط مختارًا، ثم عدّ تنازلي 3..1
        // يراه الجميع؛ إن ألغى أحد جاهزيته أو غادر أثناء العدّ يُلغى البدء (server/logic/partyLobby.js)
        const c = worldClients.get(username);
        const reqMode = String(msg.mode || "");
        if (!c?.partyCode) return;
        const code = c.partyCode;
        if (!partyLobby.isLeader(code, username)) {
          sendTo(username, { type: "party_start_failed", reason: "القائد وحده يبدأ المعركة" });
          return;
        }
        const chk = partyLobby.canStart(code, partyMembers(worldClients, code), reqMode);
        if (!chk.ok || !PARTY_START_MODES.has(chk.mode)) {
          sendTo(username, { type: "party_start_failed", reason: chk.reason || "لا يمكن البدء الآن" });
          return;
        }
        const token = partyLobby.beginCountdown(code, partyCountdownMs);
        if (!token) return; // عدّ جارٍ
        sendPartyState(code);
        const fire = () => {
          if (!partyLobby.countdownToken(code, token)) return; // أُلغي
          const members = partyMembers(worldClients, code);
          const again = partyLobby.canStart(code, members, chk.mode);
          partyLobby.endCountdown(code);
          if (!again.ok) { sendPartyState(code); return; }
          partyLobby.started(code);
          for (const m of members) sendTo(m, { type: "party_mode_start", mode: again.mode, by: username });
          sendPartyState(code);
        };
        if (partyCountdownMs > 0) setTimeout(fire, partyCountdownMs); else fire();
      } else if (msg.type === "party_ready" && username) {
        const c = worldClients.get(username);
        if (!c?.partyCode) return;
        partyLobby.setReady(c.partyCode, username, !!msg.ready);
        sendPartyState(c.partyCode);
      } else if (msg.type === "party_set_mode" && username) {
        const c = worldClients.get(username);
        if (!c?.partyCode) return;
        if (partyLobby.setMode(c.partyCode, username, String(msg.mode || ""))) sendPartyState(c.partyCode);
      } else if (msg.type === "party_open" && username) {
        const c = worldClients.get(username);
        if (!c?.partyCode) return;
        if (partyLobby.setOpen(c.partyCode, username, !!msg.open)) sendPartyState(c.partyCode);
      } else if (msg.type === "party_open_list" && username) {
        sendTo(username, { type: "party_open_list", list: partyLobby.openList((code) => partyMembers(worldClients, code)) });
      } else if (msg.type === "party_recruit" && username) {
        // 📣 القائد يطلب لاعبين في الشات العام: رسالة فيها زر «انضم» (مرة كل 30ث)
        const c = worldClients.get(username);
        if (!c?.partyCode) return;
        const members = partyMembers(worldClients, c.partyCode);
        if (members.length >= MAX_PARTY) return;
        if (!partyLobby.canRecruit(c.partyCode, username)) {
          sendTo(username, { type: "party_recruit_failed", reason: "انتظر قليلًا قبل نداء جديد" });
          return;
        }
        partyLobby.setOpen(c.partyCode, username, true);
        const lobby = partyLobby.snapshot(c.partyCode);
        const modeName = { horde: "الحشد", extraction: "غارة الذهب" }[lobby.mode] || "جولة";
        const payload = {
          username: esc(username), channel: "general",
          message: esc(`📣 فريقي يبحث عن ${MAX_PARTY - members.length} لاعب لـ${modeName}، انضموا!`),
          recruit: { code: c.partyCode, mode: lobby.mode, count: members.length, max: MAX_PARTY },
        };
        chatHistory.push(payload);
        if (chatHistory.length > CHAT_HISTORY_MAX) chatHistory.shift();
        const chatMsg = JSON.stringify({ type: "broadcast_chat", ...payload });
        worldClients.forEach((cl) => { if (cl.ws.readyState === 1 && !hasBlocked(cl.username, username)) cl.ws.send(chatMsg); });
        sendPartyState(c.partyCode);
      } else if (msg.type === "party_create" && username) {
        const c = worldClients.get(username);
        if (!c) return;
        const code = generatePartyCode();
        setParty(c, code);
        if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: "party_created", code }));
      } else if (msg.type === "party_join" && username) {
        const c = worldClients.get(username);
        if (!c) return;
        const code = String(msg.partyCode || "").toUpperCase().slice(0, 6);
        teamInvites.settle(username, code); // قبل الدعوة: لم تعد معلّقة
        const members = partyMembers(worldClients, code);
        if (!code || members.length === 0) {
          if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: "party_join_failed", reason: "كود غير صحيح" }));
          return;
        }
        if (c.partyCode !== code && members.length >= PARTY_JOIN_MAX) {
          if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: "party_join_failed", reason: "الفريق ممتلئ" }));
          return;
        }
        setParty(c, code);
        const joinedMsg = JSON.stringify({ type: "party_member_joined", username: esc(username), code });
        worldClients.forEach((cl) => { if (cl.partyCode === code && cl.ws.readyState === 1) cl.ws.send(joinedMsg); });
      } else if (msg.type === "party_leave" && username) {
        const c = worldClients.get(username);
        if (c) setParty(c, null);
      } else if (msg.type === "party_state_req" && username) {
        const c = worldClients.get(username);
        if (c?.partyCode) sendPartyState(c.partyCode);
        else sendTo(username, { type: "party_state", code: null, members: [] });
      } else if (msg.type === "party_invite" && username) {
        // ✉️ دعوة لاعب متصل لفريقي (ينشئ فريقًا إن لم يكن لدي). كل الحالات من teamStatus:
        // غير متصل، نفسي، معي، يلعب الآن، في فريق آخر (اطلب الانضمام)، فريقي مكتمل، دعوته قبل قليل
        const c = worldClients.get(username);
        const to = String(msg.to || "").slice(0, 40);
        const t = teamStatus(username, to);
        if (!c || t.kind !== "invite") {
          const reason = t.status === "ask_join" ? "هو في فريق آخر: اطلب الانضمام لفريقه" : (t.reason || "تعذّرت الدعوة");
          sendTo(username, { type: "party_invite_failed", reason, status: t.status, to });
          return;
        }
        if (!partyMatch.canInvite(username)) {
          // كانت تُسقط بصمت فيظن الداعي أن الدعوة وصلت
          sendTo(username, { type: "party_invite_failed", reason: "انتظر لحظات قبل دعوة جديدة" });
          return;
        }
        if (!c.partyCode) {
          const code = generatePartyCode();
          setParty(c, code);
          sendTo(username, { type: "party_created", code });
        }
        teamInvites.record(username, to, "invite", c.partyCode);
        sendTo(to, { type: "party_invite_received", from: username, code: c.partyCode });
        sendTo(username, { type: "party_invite_sent", to });
      } else if (msg.type === "party_join_ask" && username) {
        // 🙋 «هل أستطيع الانضمام لفريقك؟» لمن هو في فريق آخر فيه مكان
        const to = String(msg.to || "").slice(0, 40);
        const t = teamStatus(username, to);
        if (t.kind !== "ask_join") {
          const reason = t.status === "invite" ? "ليس في فريق: ادعه لفريقك" : (t.reason || "تعذّر الطلب");
          sendTo(username, { type: "party_invite_failed", reason, status: t.status, to });
          return;
        }
        if (!partyMatch.canInvite(username)) {
          sendTo(username, { type: "party_invite_failed", reason: "انتظر لحظات قبل طلب جديد" });
          return;
        }
        teamInvites.record(username, to, "ask_join", t.code);
        sendTo(to, { type: "party_join_asked", from: username, count: t.count, max: t.max });
        sendTo(username, { type: "party_join_ask_sent", to });
      } else if (msg.type === "party_join_ask_reply" && username) {
        // ✅/❌ ردّ من طُلب منه: القبول يُدخل الطالب فريقَ المجيب الحالي بعد تحقق جديد
        const from = String(msg.from || "").slice(0, 40);
        const req = teamInvites.take(from, username, "ask_join");
        if (!req) return; // لا طلب (أو انتهى أو مزوّر): لا نُدخل أحدًا فريقًا لم يطلبه
        const asker = worldClients.get(from);
        const me = worldClients.get(username);
        if (!msg.accept) {
          sendTo(from, { type: "party_invite_failed", reason: `${username} اعتذر عن طلب الانضمام` });
          return;
        }
        if (!asker || asker._disconnectedAt || !me) {
          sendTo(username, { type: "party_invite_failed", reason: "اللاعب لم يعد متصلًا" });
          return;
        }
        const askerMode = String(asker.mode || "campaign");
        if (askerMode !== "campaign") {
          sendTo(username, { type: "party_invite_failed", reason: `${from} دخل مباراة الآن` });
          return;
        }
        if (!me.partyCode) {
          const code = generatePartyCode();
          setParty(me, code);
          sendTo(username, { type: "party_created", code });
        }
        const code = me.partyCode;
        const members = partyMembers(worldClients, code);
        if (asker.partyCode === code) return;
        if (members.length >= MAX_PARTY) {
          const reason = "الفريق مكتمل العدد";
          sendTo(username, { type: "party_invite_failed", reason });
          sendTo(from, { type: "party_invite_failed", reason: `فريق ${username} مكتمل العدد` });
          return;
        }
        setParty(asker, code);
        const joinedMsg = JSON.stringify({ type: "party_member_joined", username: esc(from), code });
        worldClients.forEach((cl) => { if (cl.partyCode === code && cl.ws.readyState === 1) cl.ws.send(joinedMsg); });
        sendTo(from, { type: "party_join_ask_ok", by: username, code });
      } else if (msg.type === "party_invite_decline" && username) {
        // ❌ المدعو رفض: نخبر صاحب الدعوة (مرة لكل دعوة، وفقط إن كان ما زال في ذلك الفريق)
        const from = String(msg.from || "").slice(0, 40);
        const inviter = worldClients.get(from);
        const code = String(msg.code || "");
        teamInvites.take(from, username, "invite"); // رُدّ عليها: يمكن دعوته من جديد
        if (inviter && !inviter._disconnectedAt && code && inviter.partyCode === code) {
          sendTo(from, { type: "party_invite_declined", by: username });
        }
      } else if (msg.type === "party_quick_match" && username) {
        // ⚡ بحث سريع عن فريق: عند اكتمال اثنين يُكوَّن حزب ويدخلون النمط معًا
        const c = worldClients.get(username);
        if (!c) return;
        const mode = String(msg.mode || "");
        const isOnline = (n) => { const cl = worldClients.get(n); return !!cl && !cl._disconnectedAt; };
        const r = partyMatch.enqueue(username, mode, isOnline);
        if (!r.ok) { sendTo(username, { type: "quick_match_failed", reason: "نمط غير متاح للبحث السريع" }); return; }
        if (!r.group) { sendTo(username, { type: "quick_match_waiting", mode, waiting: r.waiting }); return; }
        const code = generatePartyCode();
        const group = r.group.slice(0, MAX_PARTY);
        for (const name of group) { const cl = worldClients.get(name); if (cl) setParty(cl, code); }
        for (const name of group) sendTo(name, { type: "quick_match_found", mode, code, members: group });
      } else if (msg.type === "party_quick_cancel" && username) {
        partyMatch.cancel(username);
      } else if (msg.type === "br_match_start" && username) {
        const brClient = worldClients.get(username);
        if (!brClient) return;
        // من سقط في مباراة سابقة يبدأ جديدة حيًا: إن بدأها دون مغادرة الخريطة كان طلبه
        // يُرفض (br_alive من سقوطه) فيدخل مباراة بلا خصوم ولا مكافأة
        brClient.br_alive = true;
        markOnboarding(username, "mode");
        if (Number.isFinite(msg.x_position) && Number.isFinite(msg.y_position)) {
          const { clampPosition } = require("../validation/movement");
          const clamped = clampPosition(msg.x_position, msg.y_position);
          brClient.x = clamped.x;
          brClient.y = clamped.y;
          brClient._lastMoveTs = Date.now();
        }
        const startedAt = Date.now();
        // 👥 صديق أو لاعب بدأ قبله بثوانٍ: ينضم لمباراته بدل أن يفتح مباراة منفصلة
        let match = brMatches.openMatchFor(username, (name) => {
          const o = worldClients.get(name);
          return !!o && !o._disconnectedAt && inSameBrGroup(o, brClient);
        });
        if (match) {
          brMatches.join(match, username);
        } else {
          // 👑 أعضاء المباراة على الخادم: من في المجموعة وداخل المعركة الملكية فعلًا
          const brMembers = [];
          worldClients.forEach((c) => {
            if (!inSameBrGroup(c, brClient) || c._disconnectedAt) return;
            // من هو حيّ في مباراة جارية يبقى فيها (كما في activeBrMatches)
            const cur = c === brClient ? null : brMatches.matchOf(c.username);
            if (cur && !cur.ended && cur.alive.has(c.username)) return;
            if (c === brClient || c.mode === "battle_royale") brMembers.push(c.username);
          });
          // 🤖 خصوم آليون يكملون العدد حين يقل اللاعبون (server/logic/brRivals.js)
          match = brMatches.start(`br_${startedAt}_${generatePartyCode()}`, brMembers, msg.matchDuration, rivalNames(brMembers, brFill));
        }
        const matchId = match.id;
        // تصل لأعضاء المباراة وحدهم: كانت تصل لكل المجموعة فتخلط عدّاد من هو في مباراة أخرى
        const brMsg = JSON.stringify({ type: "br_match_start", matchId, mapSize: msg.mapSize, matchDuration: match.durationMs / 1000, elapsed: brMatches.elapsedSec(match), ...brMatches.headcount(match) });
        for (const name of match.alive) {
          const c = worldClients.get(name);
          if (!c) continue;
          c._activeBrMatchId = matchId;
          // يبقى بعد انقطاع الاتصال وعودته، فلا يخسر اللاعب مكافأته. وقت كل لاعب من
          // دخوله هو، ومن دخل قبل غيره لا يُصفَّر توقيته بانضمام المتأخر.
          if (activeBrMatches.get(name)?.matchId !== matchId) activeBrMatches.set(name, { matchId, startedAt });
          if (c.ws.readyState === 1) c.ws.send(brMsg);
        }
        if (broadcastBus) broadcastBus.publish("br_match_start", { partyCode: brClient.partyCode, matchId, mapSize: msg.mapSize, matchDuration: msg.matchDuration });
      } else if (msg.type === "br_zone_shrink" && username) {
        const brClient = worldClients.get(username);
        if (!brClient || !brClient.br_alive) return;
        const zMsg = JSON.stringify({ type: "br_zone_shrink", radius: msg.radius, centerX: msg.centerX, centerY: msg.centerY });
        worldClients.forEach((c) => { if (inSameBrGroup(c, brClient) && c.ws.readyState === 1) c.ws.send(zMsg); });
        if (broadcastBus) broadcastBus.publish("br_zone_shrink", { partyCode: brClient.partyCode, radius: msg.radius, centerX: msg.centerX, centerY: msg.centerY });
      } else if (msg.type === "br_bandit_spawn" && username) {
        const brClient = worldClients.get(username);
        if (!brClient || !brClient.br_alive) return;
        const bMsg = JSON.stringify({ type: "br_bandit_spawn", bandit: msg.bandit });
        worldClients.forEach((c) => { if (inSameBrGroup(c, brClient) && c.ws.readyState === 1) c.ws.send(bMsg); });
        if (broadcastBus) broadcastBus.publish("br_bandit_spawn", { partyCode: brClient.partyCode, bandit: msg.bandit });
      } else if (msg.type === "br_player_eliminated" && username) {
        // 👑 لا يُعلن لاعبٌ سقوط غيره: الساقط بالمنطقة أو قطاع الطرق يبلغ عن نفسه،
        // وسقوط المبارزات يحسمه الخادم في resolve_pvp
        if (msg.playerId !== username) return;
        const by = msg.by === "bandit" || brMatches.matchOf(username)?.rivals.has(msg.by) ? msg.by : "zone";
        brEliminate(username, by);
      } else if (msg.type === "br_match_end" && username) {
        // نهاية المباراة يعلنها الخادم (br_match_result). من العميل نقبل الإخلاء فقط
        if (msg.reason === "extraction") {
          const r = brMatches.extract(username);
          if (r.ok) {
            sendToMatch(r.match, { type: "br_player_extracted", playerId: username, ...brMatches.headcount(r.match) });
            if (r.ended) endBrMatch(r.match);
          }
        }
      } else if (msg.type === "br_claim_reward" && username && battleRoyaleRewards) {
        // 🛡️ حد أقصى يومي سيرفري + معرف مباراة فريد matchId لمنع تكرار المكافأة
        // 🛡️ المعرّف ووقت البدء من الخادم فقط: قبول msg.matchId كان يسمح بإرسال معرّف
        // جديد كل مرة، فتسقط حماية «مباراة واحدة = مكافأة واحدة» بالكامل.
        const active = activeBrMatches.get(username) || null;
        // 👑 المكافأة للفائز أو لمن أخلى فقط، وبقتلى الخادم
        const tracked = brMatches.matchOf(username);
        const sameMatch = !!tracked && tracked.id === active?.matchId;
        const outcome = brMatches.outcomeOf(username);
        const worth = sameMatch ? brMatches.rewardOf(username) : { kills: 0, base: 100 };
        let check = plausibleBrClaim({
          matchStartedAt: active?.startedAt,
          kills: Math.min(worth.kills, Math.max(0, Math.floor(Number(msg.kills) || 0))),
          base: worth.base,
          requestedGems: msg.gems,
          requestedGold: msg.gold,
        });
        if (check.ok && sameMatch && outcome !== "winner" && outcome !== "extracted") check = { ok: false, reason: "not_winner" };
        const result = check.ok
          ? battleRoyaleRewards.claimReward(username, check.gems, check.gold, active.matchId)
          : { ok: false, reason: check.reason };
        // مكافأة واحدة لكل مباراة: بعد الصرف تُغلق، وتفتح المباراة التالية سجلًا جديدًا
        if (result.ok || result.reason === "already_claimed") activeBrMatches.delete(username);
        if (result.ok) retention?.onEvent(username, "br_reward");
        // السقف اليومي وحده يُعلن للاعب؛ capped تشمل أيضًا قصّ ما طلبه العميل فوق حقه
        if (result.ok) result.dailyCapped = result.grantedGems < check.gems || result.grantedGold < check.gold;
        if (result.ok && (check.gems < Math.floor(Number(msg.gems) || 0) || check.gold < Math.floor(Number(msg.gold) || 0))) {
          result.capped = true;
        }
        // 🛡️ لا نصفّر المعرّف بعد الصرف: يُستبدل تلقائياً عند بداية المباراة التالية،
        // وبقاؤه يمنع إعادة صرف نفس المباراة عبر claimedMatches (كان التصفير
        // يسمح بمطالبة ثانية لنفس المباراة بعد تجاوز مهلة الـ5 ثوان).
        if (ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "br_claim_reward_response", ...result }));
        }
      } else if (msg.type === "voice_join" && username) {
        const c = worldClients.get(username);
        // دخول/خروج متكرر يفتح اتصالات WebRTC جديدة عند الجميع: مرة كل ثانية
        // (الزائد كان يُهمل بصمت فيرى اللاعب أنه في الصوت وهو خارج الغرفة)
        const joins = (c?._voiceJoins || []).filter((t) => now - t < 10000);
        if (joins.length >= 5) { sendTo(username, { type: "voice_error", reason: "تمهّل قليلًا ثم انضم للصوت مجددًا" }); return; }
        if (c) c._voiceJoins = [...joins, now];
        const r = voiceRooms.join(username, c?.partyCode);
        if (!r.ok) { sendTo(username, { type: "voice_error", reason: r.reason }); return; }
        sendTo(username, { type: "voice_peers", peers: r.peers, ice: voiceIceServers() });
        for (const p of r.peers) sendTo(p, { type: "voice_peer_joined", username });
        sendVoiceRoster(r.code);
      } else if (msg.type === "voice_leave" && username) {
        voiceLeave(username);
      } else if (msg.type === "voice_signal" && username) {
        const to = String(msg.to || "");
        if (voiceRooms.signalBlock(username, to, msg.data)) return;
        sendTo(to, { type: "voice_signal", from: username, data: msg.data });
      } else if (msg.type === "coop_horde_join" && username) {
        // 🌊🤝 دخول الحشد مع الحزب: غرفة مشتركة لكود الحزب
        // الطلب قد يسبق رسالة الموقع التي تُبدّل الوضع إلى horde: يُحفظ ويُنفّذ عند التبديل
        const c = worldClients.get(username);
        if (c && c.mode !== COOP_MODE && c.partyCode) c._coopWanted = true;
        else {
          const room = c && c.mode === COOP_MODE ? coopHorde.join(c) : null;
          if (room) sendCoopState(room);
          else if (ws.readyState === 1) ws.send(JSON.stringify({ type: "coop_horde_solo" }));
        }
      } else if (msg.type === "coop_horde_kill" || msg.type === "coop_horde_boss_hit") {
        // 🌊 وحوش الفريق وزعيمه على الخادم الآن: القتل يُحسب حيث يموت الوحش
        // (modeMonsters → coopHorde.creditKill). أرقام الجوال لم تعد تُقبل.
      } else if (msg.type === "mode_mon_dmg" && username) {
        // ⚔️ ضرر مجمّع على وحوش النمط المشتركة: h = [[id, ضرر], ...]
        const c = worldClients.get(username);
        if (!c || !Array.isArray(msg.h)) return;
        const t = Date.now();
        for (const row of msg.h.slice(0, MONSTER_DMG_MAX_ROWS)) {
          if (!Array.isArray(row) || typeof row[0] !== "string") continue;
          const r = modeMonsters.hit(c, row[0], ambush ? row[1] * mapCover.AMBUSH_MULT : row[1], t);
          if (row[2] && r.applied) applyAbilityControl(c, memStore.get(username)?.equippedWeapon, row[2], r.monster, t);
        }
      } else if (msg.type === "weapon_ult" && username) {
        // 💥 الضربة القاضية: السلاح ونجومه والقوة من الحفظ الموثوق، لا من الرسالة
        const c = worldClients.get(username);
        if (!c) return;
        const fail = (reason) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: "weapon_ult_failed", reason })); };
        if (raid.isDowned(c, now)) return fail("downed");
        if ((c.mode || "campaign") === "campaign" && deathManager?.isInSafeZone(c.x, c.y)) return fail("safe_zone");
        const p = memStore.get(username) || getDefaultPlayer(username);
        const weaponId = p.equippedWeapon || "";
        const stars = (p.weapons || []).find((w) => w.id === weaponId)?.level || 0;
        const stats = computePlayerStats(p);
        const pve = c.mode === "battle_royale" ? 1 : stats.pveMult || 1;
        const heroDamage = stats.totalDamage * pve * (ambush ? mapCover.AMBUSH_MULT : 1);
        const r = ultCaster.cast(c, { weaponId, stars, heroDamage, target: typeof msg.t === "string" ? msg.t : null }, now);
        if (!r.ok) return fail(r.reason);
        const fx = JSON.stringify({ type: "weapon_ult_fx", by: esc(username), w: weaponId, s: stars, x: Math.round(c.x), y: Math.round(c.y) });
        ultViewers(c).forEach((o) => o.ws.send(fx));
      } else if (msg.type === "mode_mon_killed" && username) {
        // ☠️ مات عند الجوال: آخر ضرره يمر بالحراس نفسها، وإن نجا الوحش يعود حيًا عنده
        const c = worldClients.get(username);
        const id = typeof msg.id === "string" ? msg.id.slice(0, 40) : "";
        const inst = c && modeMonsters.instanceOf(username);
        const mon = inst?.monsters.find((m) => m.id === id);
        if (mon && mon.alive) {
          modeMonsters.hit(c, id, mon.hp);
          if (mon.alive && ws.readyState === 1) ws.send(JSON.stringify({ type: "monster_hit", id, hp: Math.round(mon.hp), maxHp: mon.maxHp, survived: true }));
        }
      } else if (msg.type === "mode_monsters_req" && username) {
        const c = worldClients.get(username);
        const t = Date.now();
        if (c && t - (c._modeMonReqAt || 0) >= 1000 && ws.readyState === 1) {
          c._modeMonReqAt = t;
          const roster = modeMonsters.rosterFor(username, t);
          if (roster) ws.send(JSON.stringify(roster));
        }
      } else if (msg.type === "coop_horde_down" && username) {
        coopHorde.markDown(username);
      } else if (msg.type === "coop_power_pick" && username) {
        coopHorde.powerPicked(username); // 🎴 القوى نفسها على الجوال؛ الخادم يعدّ الاختيارات فقط
      } else if (msg.type === "coop_horde_leave" && username) {
        coopLeave(username);
      } else if (msg.type === "pve_kills" && username && modeKills) {
        // ⚔️ قتلى الأنماط يعدّها الخادم ويرمي إسقاطاتها بنفسه
        const run = worldClients.get(username)?._modeRun;
        const r = modeKills.record(username, run, String(msg.mode || ""), msg.n);
        if (r.accepted) retention?.onEvent(username, "mode_kill", { times: r.accepted });
        if (r.granted && ws.readyState === 1) ws.send(JSON.stringify({ type: "pve_kills_ack", granted: r.granted, total: r.total }));
      } else if (msg.type === "first_step_claim" && username) {
        // 🧭 مكافآت «خطواتك الأولى» من الخادم مرة لكل حساب وبالترتيب
        const pData = memStore.get(username);
        const r = claimFirstStep(pData, typeof msg.id === "string" ? msg.id.slice(0, 12) : "");
        if (r.ok) { onboarding.sync(pData); memStore.set(username, pData); markDirty(username); recordEconomyEvent({ username, action: "first_step", deltas: r.granted, requestId: null }); }
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "first_step_claim_response", ...r }));
      } else if (msg.type === "onboard_step" && username) {
        // 🚪 خطوة بداية لا يراها الخادم (js/onboarding-report.js) — للإحصاء فقط بلا مكافأة
        if (onboarding.markFromClient(memStore.get(username), String(msg.step || ""))) markDirty(username);
      } else if (msg.type === "village_action" && username) {
        // 🏗️ بناء/ترقية مباني القرية والانتقال: الخادم يخصم التكلفة ويرفع المستوى
        const pData = memStore.get(username);
        const action = String(msg.action || "");
        const vid = String(msg.villageId || "").slice(0, 30);
        const bid = String(msg.buildingId || "").slice(0, 10);
        let r;
        if (action === "build") r = villageServer.build(pData, vid, bid);
        else if (action === "upgrade") r = villageServer.upgrade(pData, vid, bid, msg.toLevel);
        else if (action === "move") r = villageServer.moveNext(pData, vid);
        else r = { ok: false, reason: "bad_action" };
        if (r.ok && !r.already) {
          if (action === "build") achievementStats.bump(pData, "builds");
          else if (action === "upgrade") achievementStats.bump(pData, "upgrades");
          villageServer.enforceSave(pData);
          onboarding.sync(pData);
          memStore.set(username, pData); markDirty(username);
          const deltas = {};
          for (const [k, v] of Object.entries(r.paid || {})) deltas[k] = -v;
          recordEconomyEvent({ username, action: `village_${action}`, deltas, requestId: null });
        }
        const reqId = typeof msg.reqId === "string" ? msg.reqId.slice(0, 24) : undefined;
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "village_action_response", action, reqId, ...r }));
      } else if ((msg.type === "story_claim" || msg.type === "story_choice") && username) {
        // 📖 مكافآت القصة من الخادم: مرة لكل فصل ولكل مشهد، وبشرط مستوى الفصل
        const pData = memStore.get(username);
        const r = msg.type === "story_claim"
          ? claimChapter(pData, msg.chapterId)
          : claimChoice(pData, msg.sceneId, msg.index);
        if (r.ok) {
          memStore.set(username, pData); markDirty(username);
          recordEconomyEvent({ username, action: msg.type, deltas: r.granted, requestId: null });
        }
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "story_claim_response", ...r }));
      } else if (msg.type === "pve_run_start" && username && pveModeRewards) {
        // ⏱️ جولة جديدة (أول دخول أو «العب مجددًا» داخل النمط نفسه)
        const c = worldClients.get(username);
        const m = String(msg.mode || "");
        if (c && pveModeRewards.isTimedMode(m)) {
          c._modeRun = { mode: m, startedAt: now };
          markOnboarding(username, "mode");
        }
      } else if (msg.type === "pve_claim_reward" && username && pveModeRewards) {
        // 🛡️ حد أقصى يومي سيرفري + فحص معقولية + idempotency على مكافآت Horde/Cave/Extraction
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `pve:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const run = worldClients.get(username)?._modeRun;
        const result = pveModeRewards.claimModeReward(username, msg.mode, msg.payload || {}, run && run.mode === msg.mode ? run : null);
        if (result && result.ok) recordEconomyEvent({ username, action: `pve_${msg.mode}`, deltas: result, requestId });
        // 🎟️📜 جولة مكتملة (مرة لكل جولة) ← تذكرة الموسم ومهام اليوم، حتى بعد سقف الذهب اليومي
        if (result && result.runCounted) retention?.onEvent(username, "mode_run");
        const resp = { type: "pve_claim_reward_response", mode: msg.mode, ...result };
        if (requestId) saveIdempotentResult(username, `pve:${requestId}`, resp);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(resp));
        }
      } else if (msg.type === "mode_challenge_claim" && username && pveModeRewards) {
        const challengeId = typeof msg.challengeId === "string" ? msg.challengeId.slice(0, 40) : "";
        const result = pveModeRewards.claimChallenge(username, challengeId);
        if (result && result.ok) recordEconomyEvent({ username, action: "mode_challenge", deltas: result.granted, requestId: null });
        if (ws.readyState === 1) ws.send(JSON.stringify({ type: "mode_challenge_claim_response", ...result }));
      } else if (msg.type === "chest_open" && username && pveModeRewards) {
        // 🎁 صندوق كنز: المكافأة يحددها الخادم، والعميل يرسل السياق فقط
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `chest:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        // 🎁 صناديق العالم المفتوح صارت من الخادم (map_chest_open): لا صندوق «عالم» بلا صندوق حقيقي
        if (msg.context !== "cave") {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: "chest_open_response", chestId: typeof msg.chestId === "string" ? msg.chestId.slice(0, 64) : null, ok: false, reason: "use_map_chest" }));
          return;
        }
        const result = pveModeRewards.claimChest(username, { context: "cave", depth: msg.depth });
        if (result && result.ok) recordEconomyEvent({ username, action: `chest_${result.context}`, deltas: result.reward, requestId });
        const resp = { type: "chest_open_response", chestId: typeof msg.chestId === "string" ? msg.chestId.slice(0, 64) : null, ...result };
        if (requestId) saveIdempotentResult(username, `chest:${requestId}`, resp);
        if (ws.readyState === 1) ws.send(JSON.stringify(resp));
      } else if (msg.type === "alliance_raid_claim_reward" && username && pveModeRewards) {
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `raid:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const result = pveModeRewards.claimAllianceRaidReward(username, msg.raidLevel);
        if (result && result.ok) {
          recordEconomyEvent({ username, action: "alliance_raid", deltas: result, requestId });
          retention?.onEvent(username, "alliance_raid");
        }
        const resp = { type: "alliance_raid_claim_reward_response", ...result };
        if (requestId) saveIdempotentResult(username, `raid:${requestId}`, resp);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(resp));
        }
      } else if (msg.type === "achievement_claim_reward" && username && achievementRewards) {
        const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
        if (requestId) {
          const cached = getIdempotentResult(username, `ach:${requestId}`);
          if (cached) { if (ws.readyState === 1) ws.send(JSON.stringify(cached)); return; }
        }
        const result = achievementRewards.claimAchievement(username, msg.achievementId);
        if (result && result.ok) {
          recordEconomyEvent({ username, action: "achievement_claim", deltas: { achievementId: msg.achievementId }, requestId });
          retention?.onEvent(username, "achievement");
        }
        const resp = { type: "achievement_claim_reward_response", ...result };
        if (requestId) saveIdempotentResult(username, `ach:${requestId}`, resp);
        if (ws.readyState === 1) {
          ws.send(JSON.stringify(resp));
        }
      } else if (msg.type === "equip_weapon" && username) {
        const c = worldClients.get(username);
        if (c) {
          const weaponId = msg.weaponId || "";
          // 🛡️ لا يجوز تجهيز سلاح غير مملوك فعلياً (وفق مصفوفة c.weapons الموثوقة)
          const owned = weaponId === "" || (c.weapons || []).some(w => w.id === weaponId);
          if (!owned) {
            if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: "equip_weapon_ack", ok: false, reason: "سلاح غير مملوك" }));
            return;
          }
          c.equippedWeapon = weaponId;
          const equippedDef = (c.weapons || []).find(w => w.id === weaponId);
          c.weaponStarLevel = equippedDef?.starLevel || 1;
          c.weaponGemLevel = equippedDef?.gemLevel || 1;
          // 💾 تثبيت التجهيز في memStore — مزامن رسالة «update» يعيد قراءة
          // equippedWeapon من memStore في كل تحديث موقع، فبدون هذا التثبيت كان
          // التجهيز يُلغى خلال أجزاء من الثانية ويعود الخادم للسلاح القديم
          // (ملاحظة: يوجد نص مكرر أبعد في هذا السلسلة يستدعي نفسه أيضاً
          // equip_weapon لكنه غير قابل للتنفيذ — الشرط الأسبق هنا يبتلعه).
          const pData = memStore.get(username);
          if (pData) {
            pData.equippedWeapon = weaponId;
            memStore.set(username, pData);
            markDirty(username);
          }
          const reply = JSON.stringify({ type: "equip_weapon_ack", ok: true, weaponId });
          if (c.ws.readyState === 1) c.ws.send(reply);
          broadcastWorld(ws);
          // 🛡️ لوبي الفريق يعرض سلاح كل عضو: يتحدث فورًا عند تغييره
          if (c.partyCode) { partyLobby.unready(c.partyCode, username); sendPartyState(c.partyCode); }
        }
      } else if (msg.type === "set_hero" && username) {
        // 🧍 شخصية البطل: اختيار شكلي مستقل عن السلاح، يُحفظ ويُبث للجميع
        const c = worldClients.get(username);
        if (c) {
          const pData = memStore.get(username);
          const r = applyHeroChoice(c, pData, typeof msg.heroId === "string" ? msg.heroId : "");
          if (r.ok && pData) { memStore.set(username, pData); markDirty(username); }
          if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: "set_hero_ack", ...r }));
          if (r.ok) {
            broadcastWorld(ws);
            if (c.partyCode) sendPartyState(c.partyCode);
          }
        }
      } else if (msg.type === "upgrade_army_yard" && username) {
        const c = worldClients.get(username);
        if (c) {
          const pData = memStore.get(username) || getDefaultPlayer(username);
          const currentLevel = c.armyYardLevel || 1;
          const cost = computeArmyYardUpgradeCost(currentLevel);
          for (const [res, val] of Object.entries(cost)) {
            const have = (pData[res] || 0);
            if (have < val) {
              if (c.ws.readyState === 1) c.ws.send(JSON.stringify({
                type: "upgrade_army_yard_ack", ok: false,
                reason: `غير كافٍ ${res}: تحتاج ${val}، لديك ${have}`
              }));
              return;
            }
          }
          for (const [res, val] of Object.entries(cost)) {
            pData[res] = (pData[res] || 0) - val;
          }
          memStore.set(username, pData);
          markDirty(username);
          c.armyYardLevel = currentLevel + 1;
          const stats = computeArmyYardStats(c.armyYardLevel);
          const reply = JSON.stringify({
            type: "upgrade_army_yard_ack", ok: true,
            armyYardLevel: c.armyYardLevel,
            maxTroops: stats.maxTroops,
            hpBonus: stats.hpBonus,
          });
          if (c.ws.readyState === 1) c.ws.send(reply);
          broadcastWorld(ws);
        }
      } else if (msg.type === "upgrade_knowledge" && username) {
        const c = worldClients.get(username);
        if (c) {
          const pData = memStore.get(username) || getDefaultPlayer(username);
          const currentLevel = c.knowledgeLevel || 1;
          const cost = computeKnowledgeUpgradeCost(currentLevel);
          for (const [res, val] of Object.entries(cost)) {
            const have = (pData[res] || 0);
            if (have < val) {
              if (c.ws.readyState === 1) c.ws.send(JSON.stringify({
                type: "upgrade_knowledge_ack", ok: false,
                reason: `غير كافٍ ${res}: تحتاج ${val}، لديك ${have}`
              }));
              return;
            }
          }
          for (const [res, val] of Object.entries(cost)) {
            pData[res] = (pData[res] || 0) - val;
          }
          memStore.set(username, pData);
          markDirty(username);
          c.knowledgeLevel = currentLevel + 1;
          if (msg.knowledgeType) c.knowledgeType = msg.knowledgeType;
          const bonuses = computeKnowledgeBonuses({ knowledgeLevel: c.knowledgeLevel, knowledgeType: c.knowledgeType });
          const reply = JSON.stringify({
            type: "upgrade_knowledge_ack", ok: true,
            knowledgeLevel: c.knowledgeLevel,
            knowledgeType: c.knowledgeType,
            ...bonuses,
          });
          if (c.ws.readyState === 1) c.ws.send(reply);
          broadcastWorld(ws);
        }
      } else if (msg.type === "item_dropped" && username) {
        const c = worldClients.get(username);
        if (!c || !msg.item) return;
        const name = (msg.item.name || "").slice(0, 48);
        const icon = (msg.item.icon || "").slice(0, 8);
        const ix = Math.min(Math.max(msg.item.x || c.x, -500), 5000);
        const iy = Math.min(Math.max(msg.item.y || c.y, -500), 5000);
        if (!c._dropCooldown) c._dropCooldown = 0;
        const now = Date.now();
        if (now < c._dropCooldown) return;
        c._dropCooldown = now + 300;
        if (name.length === 0) return;
        const dropId = `drop_${++_dropIdCounter}`;
        const dropData = { id: dropId, x: ix, y: iy, name, icon, username, _droppedAt: now };
        worldDrops.push(dropData);
        const dropMsg = JSON.stringify({
          type: "item_dropped",
          username,
          item: { id: dropId, x: ix, y: iy, name, icon }
        });
        worldClients.forEach((cl) => {
          if (cl.ws !== ws && cl.ws.readyState === 1) cl.ws.send(dropMsg);
        });
      } else if (msg.type === "claim_gift" && username) {
        const c = worldClients.get(username);
        if (c) {
          const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
          if (requestId) {
            const cached = getIdempotentResult(username, `cg:${requestId}`);
            if (cached) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(cached)); return; }
          }
          const pData = memStore.get(username) || getDefaultPlayer(username);
          const result = claimReward(pData);
          memStore.set(username, pData);
          markDirty(username);
          if (result.claimed) {
            c.gems = (c.gems || 0) + result.reward.gems;
            c.gold = (c.gold || 0) + result.reward.gold;
            c.hammers = (c.hammers || 0) + result.reward.hammers;
            c.scrolls = (c.scrolls || 0) + result.reward.scrolls;
            recordEconomyEvent({ username, action: "claim_gift", deltas: result.reward, requestId });
          }
          const replyObj = { type: "claim_gift_ack", ...result };
          if (requestId) saveIdempotentResult(username, `cg:${requestId}`, replyObj);
          const reply = JSON.stringify(replyObj);
          if (c.ws.readyState === 1) c.ws.send(reply);
        }
      } else if (msg.type === "weapon_upgrade" && username) {
        const c = worldClients.get(username);
        if (c) {
          const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
          if (requestId) {
            const cached = getIdempotentResult(username, `wu:${requestId}`);
            if (cached) {
              if (c.ws.readyState === 1) c.ws.send(JSON.stringify(cached));
              return;
            }
          }
          const weaponId = msg.weaponId || c.equippedWeapon || "";
          if (!weaponId) {
            if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: "weapon_upgrade_ack", ok: false, reason: "اختر سلاحاً أولاً" }));
            return;
          }
          const pData = memStore.get(username) || getDefaultPlayer(username);
          const result = applyWeaponUpgrade(pData, weaponId);
          memStore.set(username, pData);
          markDirty(username);
          if (result.ok) {
            recordEconomyEvent({ username, action: "weapon_upgrade", deltas: { weaponId, starLevel: result.starLevel } , requestId });
            retention?.onEvent(username, "weapon_upgrade");
            // نجوم السلاح المعروضة للآخرين = نجوم السلاح المجهز فقط (ترقية سلاح في الحقيبة لا تغيّر مظهره)
            if (weaponId === c.equippedWeapon) {
              c.weaponStarLevel = result.starLevel;
              c.weaponGemLevel = result.gemLevel;
              if (c.partyCode) sendPartyState(c.partyCode);
            }
            c.weapons = pData.weapons; // مزامنة فورية — بدون هذا يبقى ضرر السلاح المُرقّى قديماً حتى إعادة الاتصال
            const glowMsg = JSON.stringify({
              type: "weapon_glow",
              username,
              weaponId,
              starLevel: result.starLevel,
              color: "#FFD700"
            });
            worldClients.forEach((cl) => { if (cl.ws.readyState === 1) cl.ws.send(glowMsg); });
          }
          const stats = computeWeaponDamageWithUpgrades(pData);
          const balances = result.ok ? {
            cash: pData.cash || 0,
            gems: pData.gems || 0,
            artifacts: pData.artifacts || 0,
            desertGem: pData.desertGem || 0,
          } : undefined;
          const replyObj = { type: "weapon_upgrade_ack", ...result, ...stats, ...(balances ? { balances } : {}) };
          if (requestId) saveIdempotentResult(username, `wu:${requestId}`, replyObj);
          const reply = JSON.stringify(replyObj);
          if (c.ws.readyState === 1) c.ws.send(reply);
        }
      } else if (msg.type === "upgrade_building" && username) {
        const c = worldClients.get(username);
        if (c) {
          const requestId = typeof msg.requestId === "string" ? msg.requestId : null;
          if (requestId) {
            const cached = getIdempotentResult(username, `ub:${requestId}`);
            if (cached) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(cached)); return; }
          }
          const buildingId = msg.buildingId;
          if (!buildingId || !BUILDING_DEFS[buildingId]) {
            if (c.ws.readyState === 1) c.ws.send(JSON.stringify({ type: "upgrade_building_ack", ok: false, reason: "مبنى غير معروف" }));
            return;
          }
          const pData = memStore.get(username) || getDefaultPlayer(username);
          const result = applyBuildingUpgrade(pData, buildingId);
          memStore.set(username, pData);
          markDirty(username);
          if (result.ok && c) {
            if (!c.buildings) c.buildings = {};
            c.buildings[buildingId] = result.newLevel;
            recordEconomyEvent({ username, action: "upgrade_building", deltas: { buildingId, level: result.newLevel }, requestId });
          }
          const replyObj = { type: "upgrade_building_ack", ...result };
          if (requestId) saveIdempotentResult(username, `ub:${requestId}`, replyObj);
          const reply = JSON.stringify(replyObj);
          if (c.ws.readyState === 1) c.ws.send(reply);
        }
      } else if ((msg.type === "research_start" || msg.type === "research_finish_now" || msg.type === "research_sync") && username) {
        // ⏳ البحث على الخادم: الكلفة ووقت الانتهاء والإنهاء بالجواهر كلها هنا.
        // العميل يعرض المؤقت ويخصم مؤقتًا، ثم يعتمد ما يرد في research_state.
        const c = worldClients.get(username);
        if (c) {
          const requestId = typeof msg.requestId === "string" ? msg.requestId.slice(0, 64) : null;
          const idemKey = requestId ? `rs:${requestId}` : null;
          if (idemKey) {
            const cached = getIdempotentResult(username, idemKey);
            if (cached) { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(cached)); return; }
          }
          const pData = memStore.get(username) || getDefaultPlayer(username);
          let result;
          if (msg.type === "research_start") {
            const categoryId = typeof msg.categoryId === "string" ? msg.categoryId : "";
            const skillId = typeof msg.skillId === "string" ? msg.skillId : "";
            result = startResearch(pData, categoryId, skillId);
            if (result.ok) recordEconomyEvent({ username, action: "research_start", deltas: { categoryId, skillId, cost: result.cost }, requestId });
          } else if (msg.type === "research_finish_now") {
            result = finishResearchNow(pData);
            if (result.ok && result.gems) recordEconomyEvent({ username, action: "research_finish_now", deltas: { gems: -result.gems }, requestId });
          } else {
            result = { ok: true, completed: settleResearch(pData), ...researchState(pData) };
          }
          memStore.set(username, pData);
          markDirty(username);
          c.research = { ...pData.research };
          const replyObj = { type: "research_state", action: msg.type, requestId, ...result };
          if (idemKey) saveIdempotentResult(username, idemKey, replyObj);
          if (c.ws.readyState === 1) c.ws.send(JSON.stringify(replyObj));
        }
      }

      } catch (err) {
        logger.error({ err: err.message, stack: err.stack, msgType: msg?.type, username }, "[WorldWS] unhandled error in message handler");
        captureException(err, { tags: { where: "worldHandler.message" }, extra: { msgType: msg?.type, username } });
      }
    });

    ws.on("close", () => {
      if (username) {
        const c = worldClients.get(username);
        // c.ws === ws: إغلاق اتصال قديم وصل متأخرًا بعد اتصال جديد لنفس اللاعب
        // (مثل إعادة الاتصال عند مغادرة الخريطة) لا يعلّم الاتصال الجديد كمنقطع
        if (c && c.ws === ws) {
          c._disconnectedAt = Date.now();
          // بعد مهلة الظهور: بث يُخرجه من قوائم الآخرين إن لم يعد
          const t = setTimeout(broadcastWorld, DISCONNECT_GRACE_MS + 50);
          if (t.unref) t.unref();
          // 👥 لم يعد بعد المهلة: يختفي من لوبي فريقه بدل أن يبقى «موجودًا» 30 ثانية
          if (c.partyCode) {
            const tp = setTimeout(() => { if (c._disconnectedAt && worldClients.get(username) === c) sendPartyState(c.partyCode); }, DISCONNECT_GRACE_MS + 50);
            if (tp.unref) tp.unref();
          }
          logger.info({ username }, "[WorldWS] disconnected (grace period 30s)");
        }
      }
    });

    ws.on("error", (err) => { logger.warn({ err: err.message }, "[WorldWS] Connection error"); });

    const list = [];
    worldClients.forEach((c) => {
      if (c.ws !== ws) list.push({
        username: c.username, x_position: c.x, y_position: c.y,
        army_power: c.army_power,
        kills: c.kills || 0,
        coinsEarned: c.coinsEarned || 0,
        unitLevel: c.unitLevel || 1,
        armyAlive: c.armyAlive ?? 8,
        color: c.color,
        hp: c.hp ?? c.br_hp ?? 120,
        maxHp: c.maxHp ?? 120,
        br_hp: c.br_hp ?? 120,
        br_alive: c.br_alive ?? true,
        armyYardLevel: c.armyYardLevel || 1,
        knowledgeLevel: c.knowledgeLevel || 1,
        knowledgeType: c.knowledgeType || "economic",
        equippedWeapon: c.equippedWeapon || "",
        heroId: c.heroId || "",
        weaponStarLevel: c.weaponStarLevel || 1,
        weaponGemLevel: c.weaponGemLevel || 1,
        repTitle: c.repTitle || "محايد",
        repIcon: c.repIcon || "😐",
        last_active: Date.now()
      });
    });
    ws.send(JSON.stringify({ type: "world_players", list }));
  };
}

module.exports = { createWorldHandler, newbieShieldReason, playerColor, normalizeMode, isRespawnPoint };

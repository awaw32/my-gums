"use strict";

const achievementStats = require("../achievementStats");

/**
 * server/logic/retention/hub.js
 * ============================================================================
 * 🔗 نقطة الربط لأنظمة الاحتفاظ: تذكرة الموسم، الزعيم العالمي، حرب القبائل،
 * ألبوم المجموعات، وخزانة الأشكال.
 * - handle(): رسائل WebSocket الخاصة بها (كلها تُحسم هنا على الخادم).
 * - onEvent(): يستدعيه worldHandler بعد كل حدث تحقق منه الخادم (قتل وحش،
 *   جولة نمط، فوز PvP…) فتتوزّع النقاط على الموسم والقبيلة والألبوم.
 * لا يوجد هنا أي رقم يُقرأ من العميل غير معرّفات الاختيار (المستوى، المجموعة…).
 * ============================================================================
 */

const { createWorldBoss } = require("./worldBoss");
const { createTribeWar } = require("./tribeWar");
const { createCollections } = require("./collections");
const { createDailyQuests } = require("./dailyQuests");
const { createNewbieEvent } = require("./newbieEvent");
const { createGateRun } = require("./gateRun");
const { createWeeklyEvent } = require("./weeklyEvent");
const { COSMETIC_ITEMS } = require("../cosmetics-shop");

const TYPES = new Set([
  "season_pass_get", "season_pass_claim", "season_pass_claim_all", "season_pass_unlock",
  "world_boss_get", "world_boss_attack", "world_boss_claim",
  "tribe_war_get", "tribe_war_claim",
  "album_get", "album_claim",
  "wardrobe_get", "wardrobe_equip", "wardrobe_unequip",
  "daily_quests_get", "daily_quests_claim",
  "newbie_get", "newbie_claim",
  "gate_run_get", "gate_run_start", "gate_run_claim",
  "weekly_event_get", "weekly_event_claim",
  "retention_summary",
]);

// المصادر التي قد تفتح شكلًا جديدًا (فحص رخيص لكن لا داعي له مع كل قتل وحش)
const COSMETIC_SOURCES = new Set(["daily_login", "br_reward", "achievement", "weapon_upgrade", "album", "join"]);

function createRetentionHub(deps) {
  const { memStore, markDirty, worldClients, seasonPass, cosmeticsShop, stateStore, getAlliance, settleLegacy } = deps;
  const worldBoss = createWorldBoss({ memStore, markDirty, stateStore, worldClients });
  const tribeWar = createTribeWar({ memStore, markDirty, stateStore, getAlliance });
  const collections = createCollections({ memStore, markDirty });
  const dailyQuests = createDailyQuests({ memStore, markDirty });
  const newbie = createNewbieEvent({ memStore, markDirty });
  const gateRun = createGateRun({ memStore, markDirty });
  let mailboxRef = deps.mailbox || null;
  const weeklyEvent = createWeeklyEvent({ memStore, markDirty, stateStore, getMailbox: () => mailboxRef });

  function sendTo(username, obj) {
    const c = worldClients?.get(username);
    if (c && c.ws && c.ws.readyState === 1) c.ws.send(JSON.stringify(obj));
  }

  function checkCosmetics(username) {
    if (!cosmeticsShop?.checkUnlocks) return;
    const fresh = cosmeticsShop.checkUnlocks(username);
    if (fresh.length) {
      const items = fresh.map(id => COSMETIC_ITEMS[id]).filter(Boolean);
      sendTo(username, { type: "cosmetic_unlocked", items, cosmetics: memStore.get(username)?.cosmetics || null });
    }
  }

  /** حدث موثوق من الخادم ← نقاط الموسم + نقاط القبيلة + الألبوم + الأشكال */
  function onEvent(username, source, data = {}) {
    if (!username || !memStore.get(username)) return;
    // 🏆 عدّادات الإنجازات الموثوقة (server/logic/achievementStats.js)
    const statKey = { pvp_win: "pvp", daily_login: "logins" }[source];
    if (statKey) { achievementStats.bump(memStore.get(username), statKey); markDirty?.(username); }
    try {
      const xp = seasonPass?.addXp?.(username, source, data.times || 1);
      if (xp && xp.tierUp) sendTo(username, { type: "season_pass_tier_up", tier: xp.tier });
      tribeWar.record(username, source, data);
      const questsDone = dailyQuests.record(username, source, data.times || 1);
      if (questsDone.length) sendTo(username, { type: "daily_quests_done", quests: questsDone, state: dailyQuests.getState(username) });
      const newbieDone = newbie.record(username, source, data.times || 1);
      if (newbieDone.length) sendTo(username, { type: "newbie_done", tasks: newbieDone });
      const weeklyReady = weeklyEvent.record(username, source, data);
      if (weeklyReady.length) sendTo(username, { type: "weekly_event_ready", milestones: weeklyReady });
      if (source === "monster_kill" && data.enemyId) {
        const found = collections.discover(username, "monsters", data.enemyId);
        if (found) {
          sendTo(username, { type: "album_discovered", ...found });
          const xp2 = seasonPass?.addXp?.(username, "album_entry");
          if (xp2 && xp2.tierUp) sendTo(username, { type: "season_pass_tier_up", tier: xp2.tier });
          checkCosmetics(username);
        }
      }
      if (COSMETIC_SOURCES.has(source)) checkCosmetics(username);
    } catch (e) {
      // لا نُفشل الحدث الأصلي (قتل/استلام) بسبب نظام جانبي
      require("../../logger").warn({ err: e.message, source }, "[Retention] onEvent failed");
    }
  }

  function summary(username) {
    const p = memStore.get(username);
    if (!p) return {};
    const boss = worldBoss.getBoss();
    return {
      seasonClaimable: !!seasonPass?.hasClaimable?.(p),
      bossAttacks: worldBoss.hasAttacksLeft(p),
      bossPending: !!p.worldBoss?.pending,
      bossHpPct: boss.maxHp ? Math.round((boss.hp / boss.maxHp) * 100) : 0,
      tribePending: !!p.tribeWar?.pending,
      inTribe: !!p.allianceId,
      albumClaimable: collections.hasClaimable(p),
      questsClaimable: dailyQuests.hasClaimable(p),
      newbie: (() => { const nb = newbie.getState(username); return nb.eligible ? { claimable: nb.claimable, dayNow: nb.dayNow } : null; })(),
      weeklyClaimable: weeklyEvent.hasClaimable(username),
      seasonTier: seasonPass?.getState ? (seasonPass.getState(username)?.tier || 0) : 0,
    };
  }

  function wardrobe(username) {
    const p = memStore.get(username);
    const cos = p?.cosmetics || {};
    const items = Object.values(COSMETIC_ITEMS).filter(i => i.category === "title" || i.category === "aura");
    return {
      items,
      owned: Array.isArray(cos.owned) ? cos.owned : [],
      equipped: { title: cos.titleColor || "", aura: cos.aura || "" },
    };
  }

  function syncWorldCosmetics(username) {
    const c = worldClients?.get(username);
    const p = memStore.get(username);
    if (c && p) c.cosmetics = p.cosmetics;
  }

  function handles(type) { return TYPES.has(type); }

  function handle(msg, username, send) {
    switch (msg.type) {
      case "season_pass_get":
        send({ type: "season_pass_full", state: seasonPass.getState(username) });
        break;
      case "season_pass_unlock": {
        const r = seasonPass.unlockPremium(username);
        send({ type: "season_pass_unlock_response", ...r });
        if (r.ok) send({ type: "season_pass_full", state: seasonPass.getState(username) });
        break;
      }
      case "season_pass_claim": {
        const r = seasonPass.claim(username, msg.tier, msg.track);
        send({ type: "season_pass_claim_response", ...r, state: seasonPass.getState(username) });
        if (r.ok && r.granted?.cosmetics) syncWorldCosmetics(username);
        break;
      }
      case "season_pass_claim_all": {
        const r = seasonPass.claimAll(username);
        send({ type: "season_pass_claim_response", ...r, all: true, state: seasonPass.getState(username) });
        if (r.ok && r.granted?.cosmetics) syncWorldCosmetics(username);
        break;
      }
      case "world_boss_get":
        send({ type: "world_boss_state", ...worldBoss.getState(username) });
        break;
      case "world_boss_attack": {
        const r = worldBoss.attack(username, msg.paid === true);
        send({ type: "world_boss_attack_response", ...r, top10: undefined });
        if (r.ok) {
          onEvent(username, "world_boss_attack", { damage: r.damage });
          if (r.killed) {
            const killMsg = JSON.stringify({ type: "world_boss_defeated", killer: username, boss: r.boss });
            worldClients?.forEach((c) => { if (c.ws && c.ws.readyState === 1) c.ws.send(killMsg); });
          }
        }
        break;
      }
      case "world_boss_claim": {
        const r = worldBoss.claim(username);
        send({ type: "world_boss_claim_response", ...r });
        if (r.ok) {
          const found = collections.discover(username, "bosses", r.bossId);
          if (found) send({ type: "album_discovered", ...found });
          checkCosmetics(username);
          send({ type: "world_boss_state", ...worldBoss.getState(username) });
        }
        break;
      }
      case "tribe_war_get":
        send({ type: "tribe_war_state", ...tribeWar.getState(username) });
        break;
      case "tribe_war_claim": {
        const r = tribeWar.claim(username);
        send({ type: "tribe_war_claim_response", ...r });
        if (r.ok) { checkCosmetics(username); send({ type: "tribe_war_state", ...tribeWar.getState(username) }); }
        break;
      }
      case "album_get":
        send({ type: "album_state", ...collections.getState(username) });
        break;
      case "album_claim": {
        const r = collections.claim(username, typeof msg.setId === "string" ? msg.setId.slice(0, 30) : "");
        send({ type: "album_claim_response", ...r });
        if (r.ok) { checkCosmetics(username); send({ type: "album_state", ...collections.getState(username) }); }
        break;
      }
      case "wardrobe_get":
        checkCosmetics(username);
        send({ type: "wardrobe_state", ...wardrobe(username) });
        break;
      case "wardrobe_equip": {
        const r = cosmeticsShop.equip(username, typeof msg.itemId === "string" ? msg.itemId.slice(0, 40) : "");
        if (r.ok) syncWorldCosmetics(username);
        send({ type: "wardrobe_state", ...wardrobe(username), ok: r.ok, reason: r.reason });
        break;
      }
      case "wardrobe_unequip": {
        const r = cosmeticsShop.unequip(username, msg.category);
        if (r.ok) syncWorldCosmetics(username);
        send({ type: "wardrobe_state", ...wardrobe(username), ok: r.ok, reason: r.reason });
        break;
      }
      case "daily_quests_get":
        send({ type: "daily_quests_state", ...dailyQuests.getState(username) });
        break;
      case "daily_quests_claim": {
        const r = dailyQuests.claim(username, typeof msg.id === "string" ? msg.id.slice(0, 20) : "");
        send({ type: "daily_quests_claim_response", ...r, state: dailyQuests.getState(username) });
        if (r.ok) onEvent(username, "daily_quest");
        break;
      }
      case "newbie_get":
        send({ type: "newbie_state", ...newbie.getState(username) });
        break;
      case "newbie_claim": {
        const r = newbie.claim(username, typeof msg.id === "string" ? msg.id.slice(0, 20) : "");
        send({ type: "newbie_claim_response", ...r, state: newbie.getState(username) });
        break;
      }
      case "gate_run_get":
        send({ type: "gate_run_state", state: gateRun.getState(username) });
        break;
      case "gate_run_start":
        gateRun.start(username, msg.level);
        break;
      case "gate_run_claim": {
        const r = gateRun.claim(username, msg.level);
        send({ type: "gate_run_claim_response", ...r, state: gateRun.getState(username) });
        break;
      }
      case "weekly_event_get":
        send({ type: "weekly_event_state", ...weeklyEvent.getState(username) });
        break;
      case "weekly_event_claim": {
        const r = weeklyEvent.claim(username, msg.index);
        send({ type: "weekly_event_claim_response", ...r, state: weeklyEvent.getState(username) });
        break;
      }
      case "retention_summary":
        send({ type: "retention_summary", ...summary(username) });
        break;
    }
  }

  function onJoin(username, send) {
    onEvent(username, "join");
    // 🎁 جوائز أنظمة دُمجت (موسم الحرب) بلغها اللاعب ولم يستلمها تُمنح مرة تلقائيًا
    try {
      const legacy = settleLegacy?.(username);
      if (legacy) send({ type: "legacy_reward_granted", granted: legacy, text: "جوائز موسم الحرب التي بلغتها (صار الموسم واحدًا: تذكرة الموسم)" });
    } catch (e) {
      require("../../logger").warn({ err: e.message }, "[Retention] legacy settle failed");
    }
    send({ type: "retention_summary", ...summary(username) });
  }

  let timer = null;
  /** فحص دوري (دقيقة): بداية أسبوع جديد ← تسوية الأسبوع السابق وظهور زعيم جديد */
  function start() {
    if (timer) return;
    timer = setInterval(() => {
      try {
        const bossTop = worldBoss.tick();
        const tribe = tribeWar.tick();
        const weekly = weeklyEvent.tick();
        if (bossTop || tribe || weekly) {
          for (const [username] of worldClients || []) sendTo(username, { type: "retention_summary", ...summary(username) });
        }
      } catch (e) {
        require("../../logger").warn({ err: e.message }, "[Retention] tick failed");
      }
    }, 60 * 1000);
    timer.unref?.();
  }

  function setMailbox(m) { mailboxRef = m; }

  return { handles, handle, onEvent, onJoin, start, summary, worldBoss, tribeWar, collections, dailyQuests, newbie, gateRun, weeklyEvent, setMailbox };
}

module.exports = { createRetentionHub, RETENTION_TYPES: TYPES };

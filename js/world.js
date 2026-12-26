import { noteOutgoing, leaderHiddenFromMonster, ambushStrike } from "./map-scenery.js";
import { GameEngine } from "./engine.js";
import { sampleSnap, TELEPORT_DIST, renderTime, smoothToward } from "./net-interp.js";
import { monsterClock } from "./monster-sync.js";
import { updateRemoteTroops, updateMyUnitInPvP } from "./combat/remote-army.js";
import {
  initCollisionGrid,
  markObstacle,
  computePath
} from "./pathfinding.js";
import { spawnMonsterDeathEffect, spawnComboEffect } from "./combat/combat-effects.js";
import { combatSound } from "./combat/combat-audio.js";
import { onKillStreak, bossFall } from "./combat/heroic-moments.js";
import { burstDrop, onDropCollected, chestBurst, DROP_REST_SEC } from "./combat/loot-fx.js";
import { dropKillLoot } from "./combat/kill-loot.js";
import { resetPouch } from "./ui/loot-pouch.js";
import { spawnWeaponHit, hitStyleFor } from "./combat/weapon-hit-fx.js";
import { kickHit, kickAttack, animFrame, sheetFrameBlend } from "./combat/entity-motion.js";
import { currentPerf } from "./perf-mode.js";
import { bowZoneFor, bowTargets, BOW_EXTRA_ARROW_MULT } from "./combat/bow-zone.js";
import { pushTrail, steerVelocity, shouldAdvanceWaypoint, arriveFactor, columnTarget, followStep, separation, FACE_MIN_VX } from "./combat/smooth-move.js";
import { drawFlashed } from "./combat/sprite-flash.js";
import { showPvPDefeat } from "./ui/context-menu.js";
import { pointInSafeZone } from "./world-ground.js";
import { powerIntervalMult, powerCrit, powerMoveMult, powerTakenMult } from "./modes/run-powers.js";
import { onPowerStrike, onHeroHit } from "./modes/run-power-effects.js";
import { heroHit, heroPveDamage, heroBuffMult, soldierHit } from "./damage.js";
import { computeWeaponDamage, applyRageMultiplier, computePvPDamage, rollCrit } from "./combat-engine.js";
import { WeaponAbilityManager } from "./combat/weapon-abilities.js";
import { gainUltCharge, CHARGE_HIT, CHARGE_EXTRA_ARROW, CHARGE_KILL } from "./combat/weapon-ult.js";
import { computeKnowledgeBonuses } from "./economy.js";
import { syncVitals, regenVitals, soldierScaleOf, heroBaseMaxHp, damageSoldier, capOpenHit, defenseCut, heroDodges } from "./vitals.js";
import { getVisualTroopCount, getTroopFormation } from "./combat/troop-visuals.js";
import { drawWeaponGlow, drawWeaponStarIcons } from "./combat/weapon-visuals.js";
import { titleView, titleId, cosmeticImage, auraColor, auraId, drawAura } from "./cosmetics-catalog.js";
import { spriteFactory } from "./sprite-factory.js";
import { IsometricSystem, DepthSorter } from "./isometric.js";
import { SOLDIER_ROLES, sanitizeFormation, roleHitMultiplier, roleDodges } from "./army.js";
import { getBossPhaseConfig, triggerBossPhase } from "./combat/epic-bosses.js";
import { installMapEvents, queueMonsterDamage, queueMonsterControl, sendMonsterKilled, isServerMonster, fitWorldMonster, clearMapEventUi, flushPendingLootCards, chestInReach } from "./map-events.js";
import { resetTeamRevive } from "./team-revive.js";
import { injectPartyMethods, injectPartyExtras } from "./world-party.js";
import { injectSocialMethods } from "./world-social.js";
import { injectModesMethods } from "./world-modes.js";
import { injectMonstersMethods } from "./world-monsters.js";
import { injectLootMethods } from "./world-loot.js";
import { injectBRMethods } from "./world-br.js";
import { injectRenderMethods } from "./world-render.js";
import { injectFxMethods } from "./world-fx.js";
import { injectInteractionMethods } from "./world-interaction.js";
import { injectPvPMenuMethods } from "./world-pvp-menu.js";
import { injectWipeHudMethods } from "./world-wipe-hud.js";
import { injectEntitiesMethods } from "./world-entities.js";
import { injectUpdateMethods } from "./world-update.js";
import { injectPvPCombatMethods, estimateEnemyBattle } from "./world-pvp-combat.js";
import { playGateReveal, gateModeFor } from "./ui/screen-transition.js";

// 🎞️ لوحات حركة (8 إطارات أفقية تواجه اليمين: 0-3 مشي، 4 وقوف، 5 تحضير، 6 ضربة، 7 تألم).
// foot = موضع القدمين من ارتفاع الإطار. إن لم تُحمَّل تُرسم الصورة الثابتة مع الحركة الإجرائية.
export const ANIM_SHEETS = {
  "armored-knight": { frames: 8, foot: 1.0 },
  "bandit-br": { frames: 8, foot: 1.0 },
  "cave-magma-golem": { frames: 8, foot: 0.99 },
  "cave-dark-spirit": { frames: 8, foot: 0.98 },
  "cave-fire-drake": { frames: 8, foot: 0.865 },
  "cave-fire-wolf": { frames: 8, foot: 0.94 },
  "cave-lava-scorpion": { frames: 8, foot: 0.785 },
  "dark-sorcerer": { frames: 8, foot: 0.995 },
  "desert-scorpion": { frames: 8, foot: 0.94 },
  "desert-thief": { frames: 8, foot: 1.0 },
  "final-boss": { frames: 8, foot: 1.0 },
  "fleet-knight": { frames: 8, foot: 1.0 },
  "giant-sand": { frames: 8, foot: 0.98 },
  "iron-knight": { frames: 8, foot: 1.0 },
  "leader-ally": { frames: 8, foot: 0.995 },
  "leader-enemy": { frames: 8, foot: 1.0 },
  "leader-player": { frames: 8, foot: 1.0 },
  "monster-1": { frames: 8, foot: 1.0 },
  "mountain-boss": { frames: 8, foot: 1.0 },
  "mountain-eagle": { frames: 8, foot: 0.785 },
  "mountain-warrior": { frames: 8, foot: 1.0 },
  "mystic-mage": { frames: 8, foot: 1.0 },
  "palace-boss": { frames: 8, foot: 1.0 },
  "palace-ghost": { frames: 8, foot: 0.985 },
  "plains-boss": { frames: 8, foot: 0.955 },
  "royal-rebel": { frames: 8, foot: 1.0 },
  "sand-dragon": { frames: 8, foot: 1.0 },
  "sand-sorcerer": { frames: 8, foot: 1.0 },
  "scorpion-elite": { frames: 8, foot: 0.975 },
  "shadow-knight": { frames: 8, foot: 1.0 },
  "soldier-enemy": { frames: 8, foot: 1.0 },
  "thief-assassin": { frames: 8, foot: 0.995 },
  "unit-archer": { frames: 8, foot: 1.0 },
  "unit-cavalry": { frames: 8, foot: 1.0 },
  "unit-scout": { frames: 8, foot: 1.0 },
  "unit-shield": { frames: 8, foot: 0.985 },
  "unit-siege": { frames: 8, foot: 1.0 },
  "unit-warrior": { frames: 8, foot: 1.0 },
  "wadi-boss": { frames: 8, foot: 0.985 },
  "map-boss": { frames: 8, foot: 0.985 }, // 👹 زعيم الخريطة: دقته أعلى لأنه يُرسم أكبر من غيره
  "war-sorcerer": { frames: 8, foot: 1.0 },
};
// 💥 لوحات تأثيرات الضرب (4 إطارات أفقية لكل صف): الأسلحة الستة + حرجة + غبار الموت + غبار الخطوة
export const FX_SHEET_KEYS = ["w1", "w2", "w3", "w4", "w5", "w6", "crit", "poof", "dust"];

// 🖼️ صور الخريطة: assets/images/map/{monsters,units,props}/<key>.webp
const MAP_MONSTER_KEYS = [
  "monster-1", "desert-scorpion", "scorpion-elite", "desert-thief", "thief-assassin", "palace-ghost",
  "shadow-knight", "armored-knight", "iron-knight", "fleet-knight", "mountain-eagle", "mountain-warrior",
  "sand-sorcerer", "war-sorcerer", "dark-sorcerer", "mystic-mage", "royal-rebel", "giant-sand", "sand-dragon",
  "wadi-boss", "palace-boss", "mountain-boss", "plains-boss", "final-boss", "map-boss",
  "cave-fire-wolf", "cave-lava-scorpion", "cave-dark-spirit", "cave-magma-golem", "cave-fire-drake",
];
const MAP_UNIT_KEYS = [
  "leader-player", "leader-enemy", "leader-ally", "soldier-enemy", "bandit-br", "unit-downed",
  "unit-warrior", "unit-archer", "unit-shield", "unit-cavalry", "unit-scout", "unit-siege",
];
export const MAP_PROP_KEYS = ["rocks", "palm", "bones", "pillars", "tent", "crates", "deadtree", "lava", "crystal", "chest", "chest-gold", "campfire", "cart",
  // 🏜️ تضاريس العالم المفتوح (لوحة صاحب المشروع 4×3، منظور 2.5D)
  "boulder", "rock-cluster", "mesa", "rock-arch", "cliff", "dune", "stones", "slab", "cactus", "thornbush", "pillar-buried", "bones-pile"];
// 🏰 معالم كبيرة + حصن واحة الأمان (fort-front = السور الأمامي يُرسم فوق الكائنات)
export const MAP_LANDMARK_KEYS = ["fort", "fort-front", "temple", "camp", "well", "skeleton"];
const MAP_SPRITE_PATHS = Object.fromEntries([
  ...MAP_MONSTER_KEYS.map((k) => [k, `assets/images/map/monsters/${k}.webp`]),
  ...MAP_UNIT_KEYS.map((k) => [k, `assets/images/map/units/${k}.webp`]),
  ...MAP_PROP_KEYS.map((k) => ["prop-" + k, `assets/images/map/props/${k}.webp`]),
  ...["extraction", "horde", "cave", "royale", "campaign", "oasis", "dunes", "cracked", "gravel"].map((k) => ["ground-" + k, `assets/images/map/ground/${k}.webp`]),
  ...MAP_LANDMARK_KEYS.map((k) => ["lm-" + k, `assets/images/map/landmarks/${k}.webp`]),
  ...FX_SHEET_KEYS.map((k) => ["fx-" + k, `assets/images/map/fx/${k}.webp`]),
]);
// مرسومة تواجه اليسار (عكس جيشك) فتُقلب عند الرسم
const MAP_SPRITES_FACE_LEFT = new Set(MAP_MONSTER_KEYS);

export class WorldMap {
  constructor(economy, username = "بطل الصحراء", apiBase = "", army = null) {
    this.username = username;
    this.economy = economy;
    this.apiBase = apiBase;
    this.army = army;
    this.W = 2400;
    this.H = 2400;
    this.engine = null;
    this.running = false;
    this.settings = {};

    // ==================== الملتيكاملة (WebSocket عبر NetworkSync) ====================
    this.netSync = null; // يُضبط من main.js بعد الإنشاء
    this.partyCode = null;
    this.store = null; // يُضبط من main.js
    this.otherPlayers = new Map();
    this.nearbyPlayer = null;
    this.combatCooldown = 0;
    this.engagementRadius = 80;
    this.onExit = null;
    this.sessionStats = { kills: 0, coinsEarned: 0, pvpWins: 0, upgradesToday: 0 };
    this._monstersSynced = false;
    this._pvpTarget = null;
    this._pvpAttackTarget = null;
    this._isPvPEngaged = false;
    this._pvpDamageCD = 0;
    this._pvpDamageInterval = 0.8;
    this._pvpResultSent = false;
    this._pvpFledTarget = null;
    this._pvpEscapeCheckTimer = 0;
    this._pvpDisabled = false;
    this._moveTargetX = null;
    this._moveTargetY = null;
    this._pvpParticles = [];
    this._pvpDefeatShown = false;
    this._pvpProtectionTimer = 0; // حماية بعد الموت بالثواني
    this._equippedWeapon = "";
    /** 🧍 البطل الذي اختاره اللاعب (js/combat/hero-rig.js HERO_CHOICES)، "" = الافتراضي */
    this._heroId = "";
    this._weaponStarLevel = 0;
    this._weaponGemLevel = 0;
    this._glowTime = 0;
    this._wipeFlag = false;
    this._allianceManager = null;
    this._upgradeTree = null;
    this._lastChallengeDate = null;
    this.images = new Map();
    this._preloadImages();

    // ── 2.5D Isometric + Sprite Factory ──
    this._iso = new IsometricSystem(this.W, this.H);
    this._depthSorter = new DepthSorter();
    this._spriteFrame = 0;
    this._spriteFrameTimer = 0;
    this._spriteFrameInterval = 0.15;
    this._isometricEnabled = true;

    // === القائد (الشيخ) ===
    this.leader = {
      x: this.W / 2,
      y: this.H / 2,
      speed: 140,
      path: null,
      pathIdx: 0,
      radius: 18,
      hp: 120,
      maxHp: 120,
      attackRange: 30,
      attackCD: 0,
      attackInterval: 0.8,
      baseDmg: 12,
      upgradeDmg: 0,
      upgradeDef: 0,
      fighting: null,
      isLeader: true,
      _posHistory: [],
      _maxHist: 50
    };

    this.armyUnits = [];
    this.monsters = [];
    this.drops = [];
    this.baseCamp = { x: this.W / 2, y: this.H / 2 + 200 };
    this.projectiles = [];
    this.spawnPoints = [];
    this.lastSpawn = 0;
    this.spawnInterval = 10;
    this.cameraMode = "follow";
    this.mapImage = null;
    // 🛡️ واحة الأمان: معين بشكل الحصن (مطابق لـ makeSafeZone في server/logic/safeZone.js)
    this.safeZone = { x: this.W / 2 - 240, y: this.H / 2 - 132, w: 480, h: 264, shape: "diamond" };
    this.worldFx = [];
    // 🧾 النصوص العائمة في نفس المكان كانت تتراكب (ضرر + «قتلت» + COMBO + غنيمة).
    // كل نص جديد قريب من نص حيّ يُرفع فوقه بدل أن يُكتب عليه.
    const fx = this.worldFx;
    const rawPush = fx.push.bind(fx);
    fx.push = (...items) => {
      for (const it of items) {
        if (it && it.text && typeof it.y === "number") {
          let guard = 0;
          while (guard++ < 6 && fx.some((o) => o !== it && o.text && o.life > 0.25 && Math.abs(o.x - it.x) < 60 && Math.abs(o.y - it.y) < 16)) it.y -= 18;
        }
      }
      return rawPush(...items);
    };
    this.sandParticles = this._initSandParticles(60);
    this._newbieShieldTimer = 120; // 2 دقيقة حماية للمبتدئين
    this._combatLog = [];

    // ==================== Battle Royale Mode ====================
    this.mode = "campaign";          // "campaign" | "battle_royale"
    this.matchStarted = false;
    this.matchEnded = false;
    this.matchTimer = 0;
    this.matchDuration = 600;        // 10 min default
    this.isAdmin = false;
    this.roomCode = "";
    this.brKills = 0;
    this.brAlivePlayers = [];
    this.bandits = [];
    this.killFeed = [];
    this.brMapSize = 2000;
    this.zone = {
      x: this.brMapSize / 2,
      y: this.brMapSize / 2,
      radius: this.brMapSize * 0.45,
      minRadius: 100,
      nextShrink: 30,
    };
    // ── Combat upgrades: Crit, Combo, Poison ──
    this._comboCount = 0;
    this._comboTimer = 0;
    this._comboThreshold = 3;
    this._poisonEffects = [];
    this._monsterAbilityTimers = {};
    this._sandstormActive = false;
    this._sandstormTimer = 0;
    this._stompSlowTimer = 0;
    this._telegraphs = [];

    // ── Weapon Abilities System ──
    this._weaponAbilities = new WeaponAbilityManager();

    this._onBRKillFeed = null;
    this._onCashEarned = null;
    this._events = null; // مرجع لـ EventManager
    this._onPvPWin = null;
    this._onPvPLose = null;
    this._onPvPReturn = null;
    this._onDropCollected = null;
    this._onTreasureOpened = null;
    this._onSelfStatsChanged = null;
    this.treasureChests = [];
    this._activeMode = null;
    this._invulnerableTimer = 0;
  }

  _sendWS(data) {
    noteOutgoing(this, data); // 🌿 الهجوم وفتح الصناديق يكشفان المختبئ محليًا (كما في الخادم)
    if (this.netSync) this.netSync.send(data);
  }

  /** 🍃 حفيف أوراق عند دخول شجيرة قريبة */
  _sceneryRustleSound(x, y) {
    combatSound(this, "rustle", { x, y, vol: 0.8 });
  }

  /** يُستدعى من handleNetMessage عند وصول pve_claim_reward_response — يُطبِّق
   *  مكافأة Horde/Cave/Extraction فعلياً فقط بعد تأكيد الخادم (حد أقصى يومي) */
  _handlePveRewardResponse(msg) {
    if (!msg.ok || !this.economy) {
      if (msg.reason === "daily_cap_reached" && this.store) {
        this.store.set('notification', { text: `⚠️ بلغت الحد الأقصى اليومي لمكافآت هذا الوضع`, t: Date.now() });
      }
      return;
    }
    if (msg.grantedGold) this.economy.addRaw("gold", msg.grantedGold);
    if (msg.grantedXp) this.economy.addXp(msg.grantedXp);
    // 🎁 صندوق نادر نهاية الجولة: الخادم أضافه لبياناته، ونضيفه هنا ليطابق الحفظ التالي
    if (msg.rareChest) {
      const rc = msg.rareChest;
      if (rc.item && typeof window !== "undefined" && window._inventory?._addItem) window._inventory._addItem(rc.item, rc.count || 1);
      else if (rc.resource) this.economy.addRaw(rc.resource, rc.count || 1);
      if (this.store) this.store.set('notification', { text: `🎁 صندوق نادر! حصلت على ${rc.label || "قطعة"}`, t: Date.now() });
    }
    if (msg.capped && this.store) {
      this.store.set('notification', { text: `⚠️ جزء من المكافأة قُصّ بسبب الحد الأقصى اليومي`, t: Date.now() });
    }
  }

  _preloadImages() {
    if (typeof window === "undefined" || typeof Image === "undefined") return;
    const v = window._buildId || Date.now();
    const keys = [
      "leader-player", "avatar-player", "soldier-player",
      "leader-enemy", "soldier-enemy", "bandit-br",
      "monster-1", "monster-2", "monster-3",
      "warrior-scimitar", "healer-oasis", "archer-desert", "camel-rider",
      "scorpion-elite", "sand-dragon", "giant-sand", "mystic-mage", "thief-assassin",
    ];
    // صور الخريطة المقصوصة من لوحات صاحب المشروع (وحوش، وحدات، زينة)
    for (const [key, path] of Object.entries(MAP_SPRITE_PATHS)) {
      const img = new Image();
      img.onload = () => this.images.set("map:" + key, img);
      img.onerror = () => {};
      img.src = path + "?v=" + v;
    }
    for (const key of keys) {
      const img = new Image();
      img.onload = () => this.images.set(key, img);
      img.onerror = () => {};
      const base = typeof ImageResolver !== 'undefined' ? ImageResolver.src(key) : ("assets/images/" + key + ".png");
      img.src = base + '?v=' + v;
    }
  }

  /**
   * 🖼️ صورة خريطة مقصوصة (assets/images/map): تُرسم بنسبتها الأصلية وأقدامها
   * عند footY، بارتفاع h. الوحوش مرسومة تواجه اليسار فتُقلب لتطابق facing.
   * تعيد false إن لم تُحمَّل الصورة بعد (فيستمر الرسم الاحتياطي).
   */
  /**
   * 🎞️ تحميل كسول للوحة الحركة: تُطلب أول مرة تظهر فيها الشخصية فقط (38 لوحة ≈ 3.5MB
   * لا داعي لتنزيلها كلها عند دخول الخريطة). حتى تصل تُرسم الصورة الثابتة.
   */
  _ensureAnimSheet(key) {
    const req = this._animRequested || (this._animRequested = new Set());
    if (req.has(key) || typeof Image === "undefined") return;
    req.add(key);
    const img = new Image();
    img.onload = () => this.images.set("map:anim-" + key, img);
    img.onerror = () => {};
    const v = (typeof window !== "undefined" && window._buildId) || "1";
    img.src = `assets/images/map/anim/${key}.webp?v=${v}`;
  }

  _drawMapSprite(ctx, key, h, footY = 0, flash = 0, anim = null) {
    // 🎞️ لوحة حركة حقيقية إن وُجدت: anim = الكائن (يُختار إطاره من حالته) أو { frame }
    if (anim) {
      const sheet = ANIM_SHEETS[key];
      if (sheet) this._ensureAnimSheet(key);
      const simg = sheet && this.images.get("map:anim-" + key);
      if (simg && simg.naturalWidth) {
        const frame = Math.max(0, Math.min(sheet.frames - 1, anim.frame ?? animFrame(anim)));
        const fw = simg.naturalWidth / sheet.frames, fh = simg.naturalHeight;
        const ratio = fw / fh;
        let dh = h * 1.08, dw = dh * ratio;
        if (ratio > 1.25) { dw = h * 1.25; dh = dw / ratio; }
        const y = footY - dh * sheet.foot;
        // 🎞️ الإطار السابق يتلاشى تحت الجديد بدل القفز (يُطفأ في وضع التوفير)
        const fb = currentPerf()?.low ? null : sheetFrameBlend(anim, frame, performance.now());
        const a0 = ctx.globalAlpha;
        if (fb && fb.prev >= 0) {
          ctx.globalAlpha = a0 * (1 - fb.blend);
          ctx.drawImage(simg, fw * fb.prev, 0, fw, fh, -dw / 2, y, dw, dh);
          ctx.globalAlpha = a0 * Math.min(1, 0.3 + fb.blend * 1.4);
        }
        ctx.drawImage(simg, fw * frame, 0, fw, fh, -dw / 2, y, dw, dh);
        ctx.globalAlpha = a0;
        if (flash > 0) drawFlashed(ctx, simg, -dw / 2, y, dw, dh, flash * 0.85, "#ffffff", [fw * frame, 0, fw, fh]);
        return true;
      }
    }
    const img = this.images.get("map:" + key);
    if (!img || !img.naturalWidth) return false;
    const ratio = img.naturalWidth / img.naturalHeight;
    let w = h * ratio;
    if (ratio > 1.25) { w = h * 1.25; h = w / ratio; } // المخلوقات العريضة (عقرب، ذئب) لا تتضخم
    if (MAP_SPRITES_FACE_LEFT.has(key)) ctx.scale(-1, 1);
    ctx.drawImage(img, -w / 2, footY - h, w, h);
    // ⚪ وميض أبيض لحظة تلقي الضربة (يبدأ قويًا ويخبو)
    if (flash > 0) drawFlashed(ctx, img, -w / 2, footY - h, w, h, flash * 0.85);
    if (MAP_SPRITES_FACE_LEFT.has(key)) ctx.scale(-1, 1);
    return true;
  }

  /**
   * 💨 غبار تحت الأقدام أثناء المشي: نفثات صغيرة تولد خلف الماشي وتكبر وتتلاشى،
   * فلا تبدو الأرجل ثابتة. ctx مُزاح إلى موضع الكائن؛ النفثات بإحداثيات العالم.
   */
  _drawFootDust(ctx, ent, footY = 0, size = 1) {
    const now = performance.now();
    const px = ent._dustPX, py = ent._dustPY;
    const moved = px === undefined ? 0 : Math.hypot(ent.x - px, ent.y - py);
    ent._dustPX = ent.x; ent._dustPY = ent.y;
    const puffs = ent._puffs || (ent._puffs = []);
    if (moved > 0.4 && now - (ent._lastPuff || 0) > 85 && puffs.length < 7) {
      ent._lastPuff = now;
      const back = px === undefined ? 0 : Math.sign(px - ent.x) || 0;
      puffs.push({ x: ent.x + back * 6 * size + (Math.random() - 0.5) * 6 * size, y: ent.y + footY, t: now });
    }
    if (!puffs.length) return;
    const dust = this.images.get("map:fx-dust");
    ctx.save();
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      const age = (now - p.t) / 520;
      if (age >= 1) { puffs.splice(i, 1); continue; }
      if (dust && dust.naturalWidth) {
        // 🎞️ نفثة الغبار المرسومة (4 إطارات) بدل الدائرة
        const fw = dust.naturalWidth / 4, fh = dust.naturalHeight;
        const s = 26 * size;
        ctx.globalAlpha = 0.9;
        ctx.drawImage(dust, fw * Math.min(3, Math.floor(age * 4)), 0, fw, fh, p.x - ent.x - s / 2, p.y - ent.y - s * 0.6, s, s);
        continue;
      }
      const r = (3 + age * 7) * size;
      ctx.globalAlpha = 0.6 * (1 - age);
      ctx.fillStyle = "#f4e7c9";
      ctx.beginPath();
      ctx.ellipse(p.x - ent.x, p.y - ent.y - age * 4 * size, r, r * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 🟫 أرضية النمط المرسومة (بلاط متكرر). تعيد false إن لم تُحمَّل بعد */
  _fillGround(ctx, name, scale = 1) {
    const img = this.images.get("map:ground-" + name);
    if (!img || !img.naturalWidth) return false;
    this._groundPatterns = this._groundPatterns || {};
    let pat = this._groundPatterns[name];
    if (!pat) {
      pat = ctx.createPattern(img, "repeat");
      if (!pat) return false;
      this._groundPatterns[name] = pat;
    }
    ctx.save();
    if (scale !== 1) ctx.scale(scale, scale);
    ctx.fillStyle = pat;
    ctx.fillRect(0, 0, this.W / scale, this.H / scale);
    ctx.restore();
    return true;
  }

  /**
   * 🌴 زينة ثابتة موزعة على أرض النمط (لا تصادم، للمنظر فقط): مواقع حتمية من
   * بذرة النمط فلا تقفز بين الإطارات. keys = أسماء من MAP_PROP_KEYS.
   */
  _drawGroundProps(ctx, seedName, keys, density = 1) {
    if (!keys?.length) return;
    const cacheKey = seedName + ":" + this.W + "x" + this.H;
    if (!this._propLayout || this._propLayout.key !== cacheKey) {
      let seed = 0;
      for (const ch of seedName) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
      const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
      const n = Math.round((this.W * this.H) / (420 * 420) * density);
      const items = [];
      for (let i = 0; i < n; i++) {
        items.push({ x: 60 + rand() * (this.W - 120), y: 60 + rand() * (this.H - 120), k: keys[Math.floor(rand() * keys.length)], s: 0.8 + rand() * 0.5, f: rand() < 0.5 ? -1 : 1 });
      }
      items.sort((a, b) => a.y - b.y);
      this._propLayout = { key: cacheKey, items };
    }
    for (const it of this._propLayout.items) {
      ctx.save();
      ctx.translate(it.x, it.y);
      ctx.globalAlpha = 0.95;
      ctx.scale(it.f, 1);
      this._drawMapSprite(ctx, "prop-" + it.k, 64 * it.s, 0);
      ctx.restore();
    }
  }

  _drawSprite(ctx, key, fallbackColor, radius) {
    if (this._drawMapSprite(ctx, key, radius * 2.9, radius * 0.75)) return;
    const img = this.images.get(key);
    if (img) {
      ctx.drawImage(img, -radius, -radius, radius * 2, radius * 2);
    } else {
      ctx.fillStyle = fallbackColor;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _initSandParticles(count) {
    const pts = [];
    for (let i = 0; i < count; i++) {
      pts.push({
        x: Math.random() * this.W,
        y: Math.random() * this.H,
        vx: (Math.random() - 0.5) * 30,
        vy: (Math.random() - 0.5) * 30,
        r: 1 + Math.random() * 2,
        alpha: 0.1 + Math.random() * 0.3,
      });
    }
    return pts;
  }

  // ==================== WebSocket — ملتيكاملة فورية (عبر NetworkSync) ====================
  startMultiplayerSync() {
    if (this.netSync) this.netSync.start();
  }

  stopMultiplayerSync() {
    if (this.netSync) this.netSync.stop();
  }

  // حركة سلسة للوحوش (تُستدعى من updateMonstersAI)
  _lerpMonsterPositions(dt) {
    const now = performance.now();
    // ⏱️ كل الجوالات ترسم الوحش عند الزمن نفسه من ساعة الخادم (js/monster-sync.js)،
    // متأخرًا بما يكفي لاهتزاز هذه الشبكة، فيمشي بسرعته الحقيقية بلا وقوف ولا قفز.
    // مؤشر عرض واحد للوحوش كلها (ساعة الخادم واحدة)، ولا يتجاوز أحدث لقطة وصلت.
    let latest = -Infinity;
    for (const m of this.monsters) {
      if (m._local || !m.alive || !m._snaps || !m._snaps.length) continue;
      const t = m._snaps[m._snaps.length - 1].t;
      if (t > latest) latest = t;
    }
    const at = renderTime(monsterClock(this), now, dt * 1000, latest === -Infinity ? undefined : latest);
    for (const m of this.monsters) {
      if (m._local || m._targetX == null || m._targetY == null) continue;
      const p = m._snaps && m.alive ? sampleSnap(m, at, 0, 0) : null;
      if (p) { m._targetX = p.x; m._targetY = p.y; }
      if (m.alive) smoothToward(m, m._targetX, m._targetY, dt);
    }
  }

  /**
   * 👆 لاعب تحت لمسة الإصبع: الجسم يُرسم فوق قدميه (p.y)، فنقيس من منتصف الجسم،
   * ونوسّع الهدف عند التصغير كي يبقى بحجم إصبع (~44px) على الشاشة.
   */
  findOtherPlayerAt(wx, wy) {
    return WorldMap.prototype.findOtherPlayerHit.call(this, wx, wy)?.player || null;
  }

  /**
   * مثل findOtherPlayerAt مع بُعد اللمسة عنه، ليقارن onTap بينه وبين وحش قريب.
   * لمس أحد جنوده يختار اللاعب نفسه: جيشه يمشي خلفه ويغطي مساحة أكبر من قائده،
   * وكان لمسه يحرّك جيشك إلى هناك بدل أن يفتح بطاقة صاحبه.
   * @returns {{player: object, dist: number} | null}
   */
  findOtherPlayerHit(wx, wy) {
    const zoom = this.engine?.camera?.zoom || 1;
    const leaderReach = Math.max(56, 44 / zoom);
    const troopReach = Math.max(30, 36 / zoom);
    let best = null;
    for (const [, p] of this.otherPlayers) {
      const d = Math.min(Math.hypot(p.x - wx, p.y - wy), Math.hypot(p.x - wx, p.y - 22 - wy));
      if (d < leaderReach && (!best || d < best.dist)) best = { player: p, dist: d };
      for (const t of p._troops || []) {
        if (!Number.isFinite(t?.x) || !Number.isFinite(t?.y)) continue;
        const td = Math.min(Math.hypot(t.x - wx, t.y - wy), Math.hypot(t.x - wx, t.y - 12 - wy));
        if (td < troopReach && (!best || td < best.dist)) best = { player: p, dist: td };
      }
    }
    return best;
  }

  resolvePvP(target, iWon, serverResult = null) {
    const tgt = target || this._pvpAttackTarget;
    if (!tgt) return;

    // 👑 في المعركة الملكية: الخادم يحسم المبارزة ويُخرج الخاسر (server/logic/brMatch.js)،
    // بلا مكاسب أو خسائر نقدية محلية
    if (this.mode === "battle_royale") {
      this._sendWS({ type: "resolve_pvp", target: tgt.username });
      this._pvpAttackTarget = null;
      this._isPvPEngaged = false;
      this._pvpDamageCD = 0;
      this._pvpResultSent = false;
      this._pvpParticles = [];
      return;
    }

    // ⚔️ المعركة المرئية انتهت. النتيجة والغنائم والخسائر يحسمها الخادم ويطبقها على
    // الطرفين (resolve_pvp ← pvp_result)، والعميل يعرضها فقط في _applyPvPResult
    // (js/world-pvp-combat.js). لا أرقام متفائلة محلية ولا حفظ فوري قد يسبق رد الخادم.
    const won = !!iWon;
    this.worldFx.push({
      x: this.leader.x, y: this.leader.y,
      text: won ? `⚔️ انتصرت على ${tgt.username}!` : `💥 هُزمت أمام ${tgt.username}!`,
      color: won ? "#4cd964" : "#ff4444", life: 2.5, maxLife: 2.5
    });
    if (!won) {
      this.leader.hp = 0;
      this._pvpDefeatShown = true; // لا تظهر شاشة «هُزم جيشك» العامة فوق بطاقة النتيجة
    }
    if (serverResult) {
      const replay = { ...serverResult, _replayed: true };
      setTimeout(() => this.netSync?._handleMessage?.(replay), 0);
    } else {
      const myPower = this.economy ? this.economy.power : 5000;
      const ratio = Math.max(0, (this.leader.hp || 0) / (this.leader.maxHp || 120));
      this._sendWS({ type: "resolve_pvp", target: tgt.username, myPower: Math.floor(myPower * ratio) });
    }

    this._pvpAttackTarget = null;
    this._isPvPEngaged = false;
    this._pvpDamageCD = 0;
    this._pvpResultSent = false;
    this._pvpParticles = [];
  }

  _showPvPDefeat(killerName, killerPower, lootTaken, powerLoss, enemyMaxHp, enemyDamage) {
    showPvPDefeat(this, killerName, killerPower, lootTaken, powerLoss, enemyMaxHp, enemyDamage);
  }

  computePvPStats() {
    const e = this.economy;
    const maxHp = heroBaseMaxHp(this);

    const weaponStats = computeWeaponDamage(this._equippedWeapon || "", this.army?.weapons || []);

    const { totalDamage } = heroHit(this);

    const rageResult = applyRageMultiplier(totalDamage, this.leader?.hp, this.leader?.maxHp || maxHp);

    const knowledgeBonuses = computeKnowledgeBonuses({
      knowledgeLevel: e?.knowledgeLevel || 1,
      knowledgeType: e?.knowledgeType || "economic",
    });

    return {
      maxHp,
      totalDamage: rageResult.damage,
      weaponStats,
      defenseBuffPercent: knowledgeBonuses.defensePercent,
      moveSpeedBuffPercent: knowledgeBonuses.moveSpeedPercent,
      rageActive: rageResult.rageActive,
    };
  }

  _getWeaponCritStats() {
    const result = computeWeaponDamage({
      equippedWeapon: this._equippedWeapon || "",
      weapons: this.army?.weapons || [],
    });
    return {
      critChance: result.critChance || 0,
      critMultiplier: result.critMultiplier || 1,
      weaponDamage: result.weaponDamage || 0,
    };
  }

  _rollCrit() {
    const stats = this._getWeaponCritStats();
    const crit = rollCrit(stats.critChance, stats.critMultiplier);
    return { ...crit, weaponDmg: stats.weaponDamage };
  }

  _applyMonsterAbility(monster, target) {
    if (!monster.ability || !monster.alive) return false;
    const ab = monster.ability;
    if (Math.random() >= ab.chance) return false;

    const abKey = `${monster.id}_${ab.type}`;
    const now = Date.now();
    if (this._monsterAbilityTimers[abKey] && now < this._monsterAbilityTimers[abKey]) return false;

    switch (ab.type) {
      case "heal": {
        const healAmt = Math.floor(monster.maxHp * (ab.healPercent || 0.3));
        monster.hp = Math.min(monster.maxHp, monster.hp + healAmt);
        this.worldFx.push({ x: monster.x, y: monster.y, text: `💚 +${healAmt}`, color: "#4cd964", life: 1, maxLife: 1 });
        this._monsterAbilityTimers[abKey] = now + 5000;
        return true;
      }
      case "shield": {
        monster._shieldTimer = 3;
        this.worldFx.push({ x: monster.x, y: monster.y, text: "🛡️ درع!", color: "#4a90d9", life: 1, maxLife: 1 });
        this._monsterAbilityTimers[abKey] = now + 6000;
        return true;
      }
      case "poison": {
        const dps = ab.poisonDps || 3;
        const dur = ab.poisonDuration || 3;
        this._poisonEffects.push({ target, dps, duration: dur, timer: dur, sourceId: monster.id });
        this.worldFx.push({ x: monster.x, y: monster.y, text: "☠️ سم!", color: "#a855f7", life: 1, maxLife: 1 });
        this._monsterAbilityTimers[abKey] = now + 4000;
        return true;
      }
      case "charge": {
        const mult = ab.chargeMultiplier || 2;
        const chargeDmg = Math.floor(capOpenHit(this, monster, monster.damage) * mult);
        if (target === this.leader) {
          this.damageHero(chargeDmg);
        } else {
          damageSoldier(this, target, chargeDmg);
        }
        this.worldFx.push({ x: monster.x, y: monster.y, text: `💥 ${chargeDmg}!`, color: "#ff4444", life: 1, maxLife: 1 });
        if (this.engine) this.engine.shake(6, 0.15);
        this._monsterAbilityTimers[abKey] = now + 8000;
        return true;
      }
      case "sandstorm": {
        this._sandstormActive = true;
        this._sandstormTimer = 3;
        this.worldFx.push({ x: monster.x, y: monster.y, text: "🌪️ عاصفة!", color: "#f39c12", life: 1.5, maxLife: 1.5 });
        if (this.engine) this.engine.shake(8, 0.3);
        this._monsterAbilityTimers[abKey] = now + 8000;
        return true;
      }
      case "phase": {
        monster._phaseTimer = 1.5;
        this.worldFx.push({ x: monster.x, y: monster.y, text: "👻 اختفى!", color: "#8e44ad", life: 1, maxLife: 1 });
        this._monsterAbilityTimers[abKey] = now + 6000;
        return true;
      }
      case "fire_breath": {
        const fbMult = ab.chargeMultiplier || 3;
        const fbDmg = Math.floor(capOpenHit(this, monster, monster.damage) * fbMult);
        this.worldFx.push({ x: monster.x, y: monster.y, text: `🔥 نفس النار ${fbDmg}!`, color: "#e74c3c", life: 1.5, maxLife: 1.5 });
        this._aoeDamageAll(fbDmg, monster);
        if (this.engine) this.engine.shake(10, 0.4);
        this._monsterAbilityTimers[abKey] = now + 10000;
        return true;
      }
      case "swoop": {
        const swMult = ab.chargeMultiplier || 3;
        const swDmg = Math.floor(capOpenHit(this, monster, monster.damage) * swMult);
        if (this.leader) this.damageHero(swDmg);
        this.worldFx.push({ x: monster.x, y: monster.y, text: `🦅 انقضاض ${swDmg}!`, color: "#ff6b6b", life: 1, maxLife: 1 });
        if (this.engine) this.engine.shake(8, 0.25);
        this._monsterAbilityTimers[abKey] = now + 9000;
        return true;
      }
      case "stomp": {
        const stompDmg = Math.floor(capOpenHit(this, monster, monster.damage) * 1.5);
        this._stompSlowTimer = 2;
        if (target === this.leader) {
          this.damageHero(stompDmg);
        } else if (target) {
          damageSoldier(this, target, stompDmg);
        }
        this.worldFx.push({ x: monster.x, y: monster.y, text: `🗿 دكة ${stompDmg}!`, color: "#c4a35a", life: 1, maxLife: 1 });
        if (this.engine) this.engine.shake(12, 0.35);
        this._monsterAbilityTimers[abKey] = now + 7000;
        return true;
      }
      case "aoe": {
        const aoeDmg = Math.floor(ab.aoeDamage ? capOpenHit(this, monster, ab.aoeDamage) : capOpenHit(this, monster, monster.damage) * 0.8);
        this.worldFx.push({ x: monster.x, y: monster.y, text: `💫 هجوم شامل ${aoeDmg}!`, color: "#9b59b6", life: 1.2, maxLife: 1.2 });
        this._aoeDamageAll(aoeDmg, monster);
        if (this.engine) this.engine.shake(8, 0.2);
        this._monsterAbilityTimers[abKey] = now + 8000;
        return true;
      }
      default:
        return false;
    }
  }

  _aoeDamageAll(dmg, _source) {
    if (this.leader) this.damageHero(Math.floor(dmg * 0.5));
    // كانت تقرأ army.units (لا وجود لها) فلا يصيب الهجوم الشامل أي جندي
    for (const u of this.armyUnits) if (u.hp > 0) damageSoldier(this, u, Math.floor(dmg * 0.3));
  }

  /**
   * إضرار كل الوحوش القريبة من نقطة معينة (لقدرات الأسلحة)
   */
  _aoeDamageNearby(x, y, radius, dmg) {
    for (const m of this.monsters) {
      if (!m.alive) continue;
      const dist = Math.hypot(m.x - x, m.y - y);
      if (dist <= radius) {
        const falloff = 1 - (dist / radius) * 0.5; // ضرر يقل مع البعد
        this.damageMonster(m, Math.floor(dmg * falloff), false, { style: "aoe", fromX: x, fromY: y });
      }
    }
  }

  _checkBossPhase(monster) {
    if (!monster.isBoss) return;
    const hpPct = monster.hp / monster.maxHp;
    const bossId = monster.enemyId || "";
    // الإعداد يُبنى جديدًا في كل نداء: يُحفظ مع الزعيم وإلا تكررت المرحلة وتضاعف ضرره مع كل ضربة
    if (monster._epicConfig === undefined) monster._epicConfig = getBossPhaseConfig(bossId);
    const epicConfig = monster._epicConfig;
    const phases = epicConfig ? epicConfig.phases : (monster._phases || null);
    if (!phases) return;

    for (const phase of phases) {
      if (hpPct <= phase.threshold && !phase.triggered) {
        phase.triggered = true;
        if (epicConfig) {
          triggerBossPhase(this, monster, phase, bossId);
          if (this._ui && this._ui.showNotification) {
            this._ui.showNotification(`💢 ${monster.name}: ${phase.name}!`, "battle", 3000);
          }
        } else {
          this.worldFx.push({ x: monster.x, y: monster.y, text: phase.message || "💢!", color: "#ff4444", life: 2, maxLife: 2 });
          if (phase.enrage) {
            monster.damage = Math.floor(monster.damage * (phase.enrage.damageMult || 1.5));
            this.worldFx.push({ x: monster.x, y: monster.y, text: "🔥 طيران!", color: "#ff8800", life: 2, maxLife: 2 });
          }
          if (this.engine) this.engine.shake(14, 0.5);
        }
      }
    }
  }

  estimateEnemyStats(target) {
    const u = target.unitLevel || 1;
    const ap = target.army_power || 5000;
    // الصحة نفسها التي يقاتل بها على الخادم (بطله + جيشه)، ونسبة دمه من سقفه هو
    const maxHp = estimateEnemyBattle(target).pool;
    const ratio = Math.max(0, Math.min(1, target._hp != null ? target._hp / maxHp : (target.hp ?? 120) / (target.maxHp || 120)));
    const effectivePower = Math.max(500, Math.floor(ap * ratio));
    return {
      maxHp,
      damage: 12 + Math.floor(effectivePower / 15) + u,
    };
  }

  checkCombatProximity(dt = 0.016) {
    // ⏱️ خطوة زمنية حقيقية: كانت 0.016 ثابتة فتصبح "حماية 30ث" بين 13ث و62ث
    // حسب معدل الإطارات. الآن تنتهي بعد 30ث فعلياً على أي جهاز.
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0.016;
    this.combatCooldown = Math.max(0, this.combatCooldown - step);
    this._pvpProtectionTimer = Math.max(0, this._pvpProtectionTimer - step);
    this.nearbyPlayer = null;

    let closest = null;
    let minDist = this.engagementRadius;
    for (const [, p] of this.otherPlayers) {
      const d = Math.hypot(p.x - this.leader.x, p.y - this.leader.y);
      if (d < minDist) {
        minDist = d;
        closest = p;
      }
    }
    this.nearbyPlayer = closest;
  }

  updateOtherPlayers(dt) {
    const now = performance.now();
    const dtMs = dt * 1000;
    for (const [, p] of this.otherPlayers) {
      // 🚪 قفزة بعيدة (إحياء/تبديل وضع): ننقله مباشرة بدل أن ينزلق عبر الخريطة
      if (Math.hypot(p.targetX - p.x, p.targetY - p.y) > TELEPORT_DIST) {
        p.x = p.targetX;
        p.y = p.targetY;
        if (p._snaps) p._snaps.length = 0;
        if (p._clock) p._clock.play = undefined;
        continue;
      }
      // 🎞️ استيفاء بين لقطات الخادم بسرعة ثابتة (net-interp.js) بدل الاندفاع نحو آخر موضع
      // ⏱️ بوقت جوال صاحبه (ct) على خط زمني هادئ: مخزن يكفي اهتزاز الشبكة، بلا
      // استقراء ولا قفزات، ثم تذويب أي تصحيح بدل القفز (smoothToward)
      let at;
      if (p._adaptive && p._clock) {
        const snaps = p._snaps;
        const latest = snaps && snaps.length ? snaps[snaps.length - 1].t : undefined;
        at = sampleSnap(p, renderTime(p._clock, now, dtMs, latest, snaps), 0, 0);
      } else {
        at = sampleSnap(p, now);
      }
      const tx = at ? at.x : p.targetX, ty = at ? at.y : p.targetY;
      const px = p.x;
      if (p._adaptive) smoothToward(p, tx, ty, dt);
      else { p.x = tx; p.y = ty; }
      // الاتجاه من الحركة الفعلية المتراكمة (لا يرتجف مع كل بكسل)
      p._faceAcc = (p._faceAcc || 0) * 0.8 + (p.x - px);
      if (Math.abs(p._faceAcc) > 0.8) p.facing = p._faceAcc >= 0 ? 1 : -1;
      updateRemoteTroops(this, p, dt);
    }
  }

  drawOtherPlayers(ctx) {
    for (const [, p] of this.otherPlayers) {
      const armyPower = p.army_power || 0;
      const armyCount = getVisualTroopCount(armyPower);

      for (let i = 0; i < armyCount; i++) {
        const pos = getTroopFormation(i, armyCount);
        ctx.save();
        ctx.translate(p.x + pos.ox, p.y + pos.oy);
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath();
        ctx.ellipse(0, 5, 6, 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.scale(p.facing || 1, 1);
        this._drawSprite(ctx, "soldier-enemy", p.color + "99", 8);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.beginPath();
      ctx.ellipse(0, p.radius * 0.5, p.radius * 0.7, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      // 🎭 هالة من خزانة الأشكال (تُفتح بالإنجازات والموسم) — بصري بحت
      drawAura(ctx, auraColor(p.cosmetics), p.radius, performance.now(), auraId(p.cosmetics));
      ctx.scale(p.facing || 1, 1);
      this._drawSprite(ctx, "leader-enemy", p.color, p.radius);
      ctx.restore();

      ctx.save();
      ctx.translate(p.x, p.y);
      // 🏜️ برستيج "ملك الظل"/"ملك الصحراء" (مستوى 4-5): لقب ذهبي يظهر للجميع بجانب الاسم
      const prestigeBonus = p.prestigeLevel >= 4 ? { icon: p.prestigeLevel >= 5 ? "👑" : "🌑", color: "#FFD700" } : null;
      // 🎨 لقب ملوّن من متجر المظاهر — بصري بحت، يظهر فقط إن لم يكن هناك لقب برستيج أقوى
      const title = !prestigeBonus ? titleView(p.cosmetics) : null;
      const titleColorHex = title ? title.color : null;
      // شارة اللقب المرسومة بجانب الاسم؛ الإيموجي احتياط حتى تُحمّل الصورة
      const badge = title ? cosmeticImage(titleId(p.cosmetics)) : null;
      const nameLabel = prestigeBonus ? `${prestigeBonus.icon} ${p.username}` : (title && !badge ? `${title.icon} ${p.username}` : p.username);
      ctx.fillStyle = prestigeBonus ? prestigeBonus.color : (titleColorHex || "#fff");
      ctx.font = "bold 11px Cairo, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(nameLabel, 0, -p.radius - 10);
      if (badge) {
        const tw = ctx.measureText(nameLabel).width;
        ctx.drawImage(badge, tw / 2 + 2, -p.radius - 24, 18, 18);
      }
      ctx.restore();

      const hp = p.hp ?? p._hp ?? 120;
      const maxHp = p.maxHp ?? 120;
      const hpRatio = Math.max(0, Math.min(1, hp / maxHp));
      const barW = p.radius * 2 + 4;
      ctx.save();
      ctx.translate(p.x, p.y - p.radius - 20);
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(-barW / 2, 0, barW, 4);
      ctx.fillStyle = hpRatio > 0.5 ? "#4cd964" : hpRatio > 0.25 ? "#ffaa00" : "#ff4444";
      ctx.fillRect(-barW / 2, 0, barW * hpRatio, 4);
      ctx.restore();

      const effective = Math.floor((p.army_power || 0) * Math.max(0, Math.min(1, hp / maxHp)));
      ctx.save();
      ctx.translate(p.x, p.y - p.radius - 32);
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fillRect(-28, 0, 56, 10);
      ctx.fillStyle = "#ffcc00";
      ctx.font = "bold 8px monospace";
      ctx.textAlign = "center";
      ctx.fillText(effective.toLocaleString(), 0, 8);
      ctx.restore();

      const wStar = p.weaponStarLevel || 1;
      if (wStar >= 2) {
        drawWeaponGlow(ctx, p.x, p.y, wStar, p.radius, this._glowTime || 0);
      }
      if (wStar >= 1) {
        drawWeaponStarIcons(ctx, p.x, p.y - p.radius - 44, wStar, 8);
      }
    }
  }

  // ==================== تهيئة الجيش ====================
  initArmyUnits(count) {
    this.armyUnits = [];
    // 🪖 تشكيلة اللاعب من ساحة الجيش (الأدوار المقفلة تعود للافتراضي)
    const roles = sanitizeFormation(this.army?.formation, this.army?.unitLevel || 1);
    const hpScale = soldierScaleOf(this); // ❤️ ترقيات الجنود والتدريب والثكنات (js/vitals.js)
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = 20 + Math.random() * 25;
      const roleKey = roles[i % roles.length];
      const role = SOLDIER_ROLES[roleKey];
      this.armyUnits.push({
        x: this.leader.x + Math.cos(a) * dist,
        y: this.leader.y + Math.sin(a) * dist,
        speed: role.speed + Math.random() * 10,
        radius: 10,
        baseHp: role.hp,
        hp: Math.round(role.hp * hpScale),
        maxHp: Math.round(role.hp * hpScale),
        baseDmg: role.baseDmg,
        dmgBonus: 0,
        defBonus: 0,
        attackCD: 0,
        attackRange: role.range,
        path: null,
        pathIdx: 0,
        fighting: null,
        facing: 1,
        role: roleKey,
        roleName: role.name,
        icon: role.icon,
        color: role.color,
        img: role.img || null,
        cd: role.cd || null,
      });
    }
  }

  /** ⛲ مركز واحة الأمان فيه بركة مرسومة: البداية بجانبها على العشب لا فوق الماء */
  _stepOutOfFortPool() {
    if (this._activeMode || this.mode === "battle_royale" || this.safeZone?.shape !== "diamond") return;
    const cx = this.safeZone.x + this.safeZone.w / 2, cy = this.safeZone.y + this.safeZone.h / 2;
    const dx = this.leader.x - cx, dy = this.leader.y - cy;
    if ((dx / 90) ** 2 + (dy / 50) ** 2 < 1) this.leader.y = cy - 60; // شمالها: جنوبها يختفي خلف السور الأمامي
  }

  start() {
    if (this.running) return;
    this.running = true;
    // 🧱 عناصر الخريطة (لوحة الحدث، بطاقات الغنيمة، الإنعاش) تظهر فقط مع هذا الصنف
    this._leavingMap = false;
    if (typeof document !== "undefined") document.body?.classList.add("dk-on-map");
    resetPouch(this);
    flushPendingLootCards(this);
    if (window._loadedPosition) {
      this.leader.x = window._loadedPosition.x;
      this.leader.y = window._loadedPosition.y;
      delete window._loadedPosition;
    }
    this._stepOutOfFortPool();

    const canvas = document.getElementById("gameCanvas");
    if (!canvas) return;
    canvas.classList.remove("hidden");

    this.engine = new GameEngine("gameCanvas");
    this.engine.camera.lookAt(this.leader.x, this.leader.y);

    this.engine.onTap((wx, wy) => this.onTap(wx, wy));

    const recenterBtn = document.getElementById("recenter-btn");
    if (recenterBtn) recenterBtn.onclick = () => this.recenterCamera();

    // أزرار PvP — هجوم / استعلام
    const pvpAttackBtn = document.getElementById("pvp-attack-btn");
    const pvpInspectBtn = document.getElementById("pvp-inspect-btn");
    const pvpContextBg = document.querySelector(".pvp-context-bg");
    if (pvpAttackBtn) pvpAttackBtn.onclick = () => this._onPvPAttack();
    if (pvpInspectBtn) pvpInspectBtn.onclick = () => this._onPvPInspect();
    if (pvpContextBg) pvpContextBg.onclick = () => this._hidePvPMenu();

    // PvP Inspect Popup
    const inspectClose = document.getElementById("pvp-inspect-close");
    const inspectPopup = document.getElementById("pvp-inspect-popup");
    if (inspectClose && inspectPopup) inspectClose.onclick = () => inspectPopup.classList.add("hidden");

    // Defeat modal
    const defeatReturnBtn = document.getElementById("pvp-defeat-return-btn");
    if (defeatReturnBtn) {
      defeatReturnBtn.onclick = () => {
        document.getElementById("pvp-defeat-modal")?.classList.add("hidden");
        if (this._onPvPReturn) this._onPvPReturn();
      };
    }

    const zoomInBtn = document.getElementById("zoom-in-btn");
    const zoomOutBtn = document.getElementById("zoom-out-btn");

    if (zoomInBtn) {
      zoomInBtn.onclick = () => {
        if (this.engine?.camera) this.engine.camera.zoom = Math.min(this.engine.camera.maxZoom, this.engine.camera.zoom * 1.25);
      };
      zoomInBtn.classList.remove("hidden");
    }
    if (zoomOutBtn) {
      zoomOutBtn.onclick = () => {
        if (this.engine?.camera) this.engine.camera.zoom = Math.max(this.engine.camera.minZoom, this.engine.camera.zoom / 1.25);
      };
      zoomOutBtn.classList.remove("hidden");
    }

    initCollisionGrid(this.W, this.H);
    this.initArmyUnits(8);

    // ── توليد شخصيات 2.5D + بلاطات أرضية ──
    try {
      spriteFactory.generateAll();
      this._iso.generateTileMap(Date.now() % 10000);
    } catch (e) {
      console.warn("[2.5D] Fallback to flat rendering:", e.message);
      this._isometricEnabled = false;
    }

    // 🐺 وحوش العالم من الخادم. الوحوش المحلية بديل للعب بلا اتصال فقط: كانت تظهر
    // فورًا بأنواع حسب مستوى كل لاعب ثم تتبدل، فلا تُولَّد إلا إن لم يصل الخادم خلال ثوانٍ
    if (!this.netSync) this.spawnMonsters();
    else {
      clearTimeout(this._monsterFallbackTimer);
      this._monsterFallbackTimer = setTimeout(() => {
        if (this.running && !this._monstersSynced && !this.netSync?.isConnected) this.spawnMonsters();
      }, 5000);
    }
    this.spawnTreasureChests(); // 🎁 صناديق الكنز في الخريطة

    // 🪨 عوائق/صخور الصحراء — مصفوفة واحدة تُستخدم لكل من التصادم والرسم البصري
    // (كانت سابقاً مجرد جدران خفية بلا أي تمثيل مرئي على الخريطة)
    this.MAP_OBSTACLES = [
      { x: 420, y: 380, r: 95 },
      { x: 780, y: 520, r: 70 },
      { x: 1150, y: 290, r: 110 },
      { x: 1420, y: 680, r: 85 },
      { x: 1680, y: 410, r: 65 },
      { x: 1950, y: 850, r: 120 },
      { x: 620, y: 920, r: 75 },
      { x: 1720, y: 1080, r: 100 },
      { x: 2100, y: 1450, r: 80 },
      { x: 450, y: 1550, r: 70 },
      { x: 890, y: 1680, r: 95 },
      { x: 1280, y: 1820, r: 65 },
      { x: 1850, y: 380, r: 45 },  // صخرة شمال شرق
      { x: 250, y: 800, r: 35 },   // صخرة غرب
      { x: 1500, y: 1900, r: 48 }, // صخرة جنوب
      { x: 750, y: 750, r: 30 },   // صخرة وسط غرب
      { x: 1600, y: 600, r: 35 },  // صخرة وسط شرق
      // 🏛️ معالم كبيرة في أطراف الصحراء (تُرسم بصورها في addObstaclesToSorter)
      { x: 1900, y: 1960, r: 75, landmark: "temple" },
      { x: 330, y: 1960, r: 70, landmark: "camp" },
      { x: 2130, y: 260, r: 45, landmark: "well" },
      { x: 820, y: 2160, r: 70, landmark: "skeleton" },
    ];
    for (const rock of this.MAP_OBSTACLES) {
      markObstacle(rock.x, rock.y, rock.r);
    }
    this._prerenderObstacleSprites();

    const img = new Image();
    img.onload = () => { 
      this.mapImage = img; 
      if (this.netSync) this.netSync.sendLoginNotification();
    };
    img.src = typeof ImageResolver !== 'undefined' ? ImageResolver.src('mapDesert') : "img/map.jpg";

    this.engine.start((dt, ctx, cam) => this.update(dt, ctx, cam));

    const exitBtn = document.getElementById("exit-world-btn");
    if (exitBtn) {
      this._boundExit = () => this.exitWorldMap();
      exitBtn.onclick = this._boundExit;
    }

    this.startMultiplayerSync();
  }

  recenterCamera() {
    if (this.engine?.camera && this.leader) {
      this.engine.camera.lookAt(this.leader.x, this.leader.y);
    }
  }

  stop() {
    this.running = false;
    // 🔇 صوت الخريطة (الريح والطبول والحوافر) ينقطع فورًا مع الخروج
    try { (typeof window !== "undefined" ? window._audio : null)?.stopMapAudio?.(); } catch { /* الصوت اختياري */ }
    // 🧱 لا يخرج شيء من واجهة الخريطة إلى الأراضي: لوحة القافلة/الزعيم، بطاقات
    // الغنيمة، بطاقة اللاعب، بطاقة السقوط، وإشعارات الخريطة الظاهرة
    resetTeamRevive(this);
    clearMapEventUi(this);
    this._hidePvPMenu?.();
    if (typeof document !== "undefined") {
      document.body?.classList.remove("dk-on-map");
      document.getElementById("raid-sheet")?.remove();
    }
    this._ui?.notifier?.clearScope?.("map");
    this.stopMultiplayerSync();
    this.otherPlayers.clear();
    const zoomInBtn = document.getElementById("zoom-in-btn");
    const zoomOutBtn = document.getElementById("zoom-out-btn");
    if (zoomInBtn) zoomInBtn.classList.add("hidden");
    if (zoomOutBtn) zoomOutBtn.classList.add("hidden");

    const exitBtn = document.getElementById("exit-world-btn");
    if (exitBtn && this._boundExit) {
      exitBtn.onclick = null;
      this._boundExit = null;
    }

    if (this.engine) {
      this.engine.stop();
      this.engine = null;
    }
  }

  respawnMonster(monster) {
    monster.alive = true;
    monster.hp = monster.maxHp;
    monster.x = monster.spawnX;
    monster.y = monster.spawnY;
    monster.attackCD = 0;
  }

  isInSafeZone(x, y) {
    // 👑 الواحة ليست على ساحة المعركة الملكية: كان مربعها يمنع القتال حيث تنتهي المنطقة
    if (this.mode === "battle_royale") return false;
    return pointInSafeZone(this.safeZone, x, y);
  }

  // ==================== الحركة والقتال ====================
  _updateComboTimer(dt) {
    if (this._comboTimer > 0) {
      this._comboTimer -= dt;
      if (this._comboTimer <= 0) {
        this._comboCount = 0;
      }
    }
  }

  _updatePoisonEffects(dt) {
    for (let i = this._poisonEffects.length - 1; i >= 0; i--) {
      const p = this._poisonEffects[i];
      p.timer -= dt;
      // ضرر السم كل إطار: كان يُحسب لإطار واحد من كل ثانية فيساوي صفرًا تقريبًا
      if (p.target === this.leader) this.damageHero(p.dps * dt);
      else damageSoldier(this, p.target, p.dps * dt);
      if (p.timer <= 0) {
        this._poisonEffects.splice(i, 1);
      }
    }
  }

  _syncBonuses() {
    let dmgBonus = 0, defBonus = 0;
    if (this._allianceManager) {
      dmgBonus = this._allianceManager.damageBonus;
      defBonus = this._allianceManager.defenseBonus;
    }
    if (this._upgradeTree) {
      dmgBonus += this._upgradeTree.getEffect("army");
      defBonus += this._upgradeTree.getEffect("defense");
    }
    const knowBonuses = computeKnowledgeBonuses({
      knowledgeLevel: this.economy?.knowledgeLevel || 1,
      knowledgeType: this.economy?.knowledgeType || "economic",
    });
    defBonus += knowBonuses.defensePercent + (Number(this.economy?.researchDefenseBonus) || 0); // بحث الدفاع كان في PvP فقط
    this.leader.upgradeDmg = dmgBonus; // العتاد والقدرات تُضرب فوقه (js/damage.js)
    // 🛡️ دفاع البطل نفسه (مستواه، مكافآته الدائمة، قدرة الدرع) + درع الشنطة. هذه الدالة
    // تعيد الحساب كل إطار، فكان الدرع يُمحى بعد لحظة من ارتدائه
    this.leader.upgradeDef = defBonus + (this._hero?.defense || 0) + this._gearDefense();
    for (const u of this.armyUnits) {
      u.dmgBonus = dmgBonus;
      u.defBonus = defBonus;
    }
  }

  /** 🛡️ دفاع العتاد: درع الشنطة طوال النمط، والدرع المستخدم من الحقيبة حتى تنتهي مدته */
  _gearDefense() {
    const timed = this._shieldBuff && this._shieldBuff.until > Date.now() ? this._shieldBuff.defense : 0;
    return timed + (this._activeMode ? this._loadoutDefense || 0 : 0);
  }

  /** أقرب وحش حيّ ضمن المدى (للهجوم التلقائي) */
  _nearestAutoTarget(range) {
    const h = this.leader;
    let best = null;
    let bestD = range;
    for (const m of this.monsters) {
      if (!m.alive || m._ally) continue;
      const d = Math.hypot(m.x - h.x, m.y - h.y);
      if (d < bestD) { bestD = d; best = m; }
    }
    return best;
  }

  updateLeader(dt) {
    this._syncBonuses();
    syncVitals(this); // ❤️ أي ترقية تصل لصحة البطل وجنوده فورًا
    const h = this.leader;

    // 🧵 أثر القائد للجيش التابع: نقطة كل بضع بكسلات يقطعها (لا كل إطار)
    pushTrail(h._posHistory, h.x, h.y);

    // ↔️ القائد ينظر لهدفه أثناء القتال، وإلا لجهة حركته الأفقية الواضحة
    // (عتبة السرعة تمنع الارتجاف يمينًا ويسارًا عند الحركة الرأسية أو التوقف)
    if (h.fighting && h.fighting.alive) {
      const fdx = h.fighting.x - h.x;
      if (Math.abs(fdx) > 2) h.facing = fdx >= 0 ? 1 : -1;
    } else if (Math.abs(h.vx || 0) > FACE_MIN_VX) {
      h.facing = h.vx >= 0 ? 1 : -1;
    }

    if (h.fighting && !h.fighting.alive) {
      // 🛡️ الهدف الميت (respawn يعيد استخدام نفس الكائن) لم يكن يُصفَّر أبداً —
      // فيعاود القائد/الجيش الاشتباك تلقائياً مع نفس الوحش عند عودته للحياة
      // بلا أي أمر جديد من اللاعب. الآن يُصفَّر فور موت الهدف.
      const deadTarget = h.fighting;
      h.fighting = null;
      this.armyUnits.forEach(u => { if (u.fighting === deadTarget) u.fighting = null; });
    }

    // 🎯 هجوم تلقائي في أنماط الحرب: القائد الواقف بلا أمر يشتبك مع أقرب وحش
    // قريب منه، فلا يحتاج اللاعب لنقر دقيق على كل وحش. الحركة بالنقر تلغيه.
    this._autoEngageT = (this._autoEngageT || 0) - dt;
    if ((this._activeMode || this.mode === "battle_royale") && !h.fighting && this._autoEngageT <= 0 && !(h.path && h.pathIdx < h.path.length)) {
      this._autoEngageT = 0.25;
      const m = this._nearestAutoTarget(170);
      if (m) this.engageMonster(m);
    }

    // 🏹 دائرة القوس: صغيرة في النجمة الأولى وتكبر مع النجوم (js/combat/bow-zone.js)
    const zone = bowZoneFor(this._equippedWeapon, this._weaponStarLevel || 1);
    this._bowZone = zone;
    if (this._bowFx) this._bowFx.shot = Math.max(0, this._bowFx.shot - dt * 2.5);

    if (h.fighting && h.fighting.alive) {
      const dx = h.fighting.x - h.x;
      const dy = h.fighting.y - h.y;
      const dist = Math.hypot(dx, dy);
      // القوس يرمي من حافة دائرته، فلا يمشي البطل حتى يلاصق الوحش
      const reach = zone ? zone.radius + (h.fighting.radius || 12) * 0.6 - 4 : h.attackRange;

      if (dist > reach) {
        const slowMult = (this._stompSlowTimer > 0 ? 0.5 : 1) * this._thirstSlowMult();
        // 🛡️ نتبع المسار المحسوب فعلياً (A*, من engageMonster) بدل الاندفاع بخط
        // مستقيم نحو الهدف — كان هذا يُعلِّق القائد على أي صخرة/عائق بالطريق.
        // نتحول لخط مستقيم فقط في الاقتراب الأخير القصير (لا مسار متبقٍّ، أو
        // المسافة أقل من خطوة واحدة) حيث لا حاجة لتفادي عوائق فعلياً.
        const hasPath = h.path && h.pathIdx < h.path.length;
        if (hasPath && shouldAdvanceWaypoint(h.x, h.y, h.path[h.pathIdx], h.path[h.pathIdx + 1], 10)) h.pathIdx++;
        if (h.path && h.pathIdx < h.path.length) {
          const wp = h.path[h.pathIdx];
          this._steerLeader(wp.x, wp.y, dt, slowMult, false);
        } else {
          this._steerLeader(h.fighting.x, h.fighting.y, dt, slowMult, false);
        }
      } else {
        this._brakeLeader(dt);
        h.attackCD -= dt;
        if (h.attackCD <= 0) {
          if (zone) this._bowVolley(zone, h.fighting);
          else this._leaderStrike(h.fighting);
          h.attackCD = h.attackInterval * powerIntervalMult(this);
        }
      }
      return;
    }

    // 🏹 بلا هدف محدد: أي عدو يدخل الدائرة يُرمى تلقائيًا، حتى والبطل يمشي
    if (zone) {
      h.attackCD -= dt;
      if (h.attackCD <= 0) {
        const inSafe = !this._activeMode && this.isInSafeZone(h.x, h.y);
        if (!inSafe && h.hp > 0 && this._bowVolley(zone, null)) h.attackCD = h.attackInterval * powerIntervalMult(this);
        else h.attackCD = 0.1; // نفحص من جديد قريبًا
      }
    }

    if (!h.path || h.pathIdx >= h.path.length) {
      this._moveTargetX = null;
      this._moveTargetY = null;
      this._brakeLeader(dt);
      return;
    }

    if (shouldAdvanceWaypoint(h.x, h.y, h.path[h.pathIdx], h.path[h.pathIdx + 1], h.pathIdx + 1 < h.path.length ? 10 : 6)) {
      h.pathIdx++;
      if (h.pathIdx >= h.path.length) { this._brakeLeader(dt); return; }
    }
    const target = h.path[h.pathIdx];
    const slowMult = (this._stompSlowTimer > 0 ? 0.5 : 1) * this._thirstSlowMult();
    this._steerLeader(target.x, target.y, dt, slowMult, h.pathIdx === h.path.length - 1);
  }

  /**
   * 🏃 يحرك القائد نحو (tx, ty) بسرعة تتسارع وتتباطأ بنعومة (js/combat/smooth-move.js)
   * arrive: آخر نقطة في المسار → يتباطأ قبلها بدل التوقف الفجائي.
   */
  _steerLeader(tx, ty, dt, slowMult = 1, arrive = false) {
    const h = this.leader;
    const dx = tx - h.x, dy = ty - h.y;
    const d = Math.hypot(dx, dy) || 1;
    const speed = h.speed * powerMoveMult(this) * slowMult * (arrive ? arriveFactor(d) : 1);
    const v = steerVelocity(h.vx, h.vy, dx / d, dy / d, speed, dt);
    h.vx = v.vx;
    h.vy = v.vy;
    let mx = h.vx * dt, my = h.vy * dt;
    // لا نتجاوز الهدف في إطار واحد
    const step = Math.hypot(mx, my);
    if (arrive && step > d) { mx *= d / step; my *= d / step; }
    this._trackLeaderProgress(this._applyLeaderMovement(mx, my), dt, Math.hypot(mx, my));
  }

  /** توقف ناعم: السرعة المسجلة تخمد (الموضع لا يتحرك بعد نهاية المسار) */
  _brakeLeader(dt) {
    const h = this.leader;
    const k = Math.exp(-dt * 18);
    h.vx = (h.vx || 0) * k;
    h.vy = (h.vy || 0) * k;
  }

  /**
   * 🏹 رمية من دائرة القوس: سهم على الهدف المفضل (أو أقرب عدو)، وأسهم إضافية
   * بنصف الضرر على أعداء آخرين داخلها حسب النجوم. تعيد true إن رُمي شيء.
   */
  _bowVolley(zone, preferred) {
    const h = this.leader;
    const targets = bowTargets(zone, h.x, h.y, this.monsters, zone.arrows, preferred);
    if (preferred && preferred.alive && !targets.includes(preferred)) targets.unshift(preferred);
    if (!targets.length) return false;
    this._leaderStrike(targets[0]);
    for (let i = 1; i < Math.min(targets.length, zone.arrows); i++) {
      this._leaderStrike(targets[i], BOW_EXTRA_ARROW_MULT);
    }
    this._bowFx = { shot: 1, target: targets[0] };
    return true;
  }

  /**
   * ⚔️ ضربة البطل الواحدة على هدف (قريبة أو سهم من القوس). dmgScale < 1 للأسهم
   * الإضافية في دائرة القوس.
   */
  _leaderStrike(target, dmgScale = 1) {
    const h = this.leader;
    if (!target || !target.alive) return;
    const playerDmg = heroHit(this);
    const rageResult = applyRageMultiplier(Math.floor(heroPveDamage(this, playerDmg) * heroBuffMult(this)), h.hp, h.maxHp);
    const critResult = rollCrit(playerDmg.weaponStats.critChance + powerCrit(this), playerDmg.weaponStats.critMultiplier);
    let totalDmg = computePvPDamage(rageResult.damage, critResult, playerDmg.weaponStats.weaponDamage);
    if (dmgScale !== 1) totalDmg = Math.max(1, Math.floor(totalDmg * dmgScale));

    // ── تطبيق قدرة السلاح السلبية ──
    const passiveResult = this._weaponAbilities.tryPassive(this._equippedWeapon, target, totalDmg);
    if (passiveResult) {
      this.worldFx.push({ x: target.x, y: target.y - 20, text: passiveResult.text, color: "#af52de", life: 1.2, maxLife: 1.2 });
      if (passiveResult.type === "stun" || passiveResult.type === "slow") queueMonsterControl(this, target, 1);
      if (passiveResult.type === "crit_boost") {
        totalDmg = Math.floor(totalDmg * (1 + passiveResult.bonusDamage));
      }
    }

    // ── تطبيق قدرة السلاح النشطة ──
    const activeResult = this._weaponAbilities.tryActive(this._equippedWeapon, target, totalDmg);
    if (activeResult) {
      this.worldFx.push({ x: target.x, y: target.y - 30, text: activeResult.text, color: "#ffd700", life: 1.5, maxLife: 1.5 });
      if (activeResult.extraDamage) {
        totalDmg += activeResult.extraDamage;
      }
      if (activeResult.damage) {
        totalDmg += activeResult.damage;
      }
      if (activeResult.stunDuration && target) {
        target._stunTimer = activeResult.stunDuration;
        queueMonsterControl(this, target, 2);
      }
      if (activeResult.selfDamagePercent && this.leader) {
        const selfDmg = Math.floor(this.leader.hp * activeResult.selfDamagePercent);
        this.leader.hp = Math.max(1, this.leader.hp - selfDmg);
        this.worldFx.push({ x: h.x, y: h.y - 15, text: `-${selfDmg} HP`, color: "#ff6b6b", life: 0.8, maxLife: 0.8 });
      }
      if (activeResult.radius && target) {
        this._aoeDamageNearby(target.x, target.y, activeResult.radius, activeResult.damage || totalDmg);
      }
    }

    // 🎬 اندفاعة القائد نحو هدفه + ضربة بتوقيع سلاحه
    kickAttack(h, target.x, target.y);
    // 🔊 صفير التلويح للأسلحة القريبة (القوسان لهما صوت إطلاق خاص)
    if (this._equippedWeapon !== "w2" && this._equippedWeapon !== "w5") {
      combatSound(this, "swing", { x: h.x, y: h.y, scale: this._equippedWeapon === "w6" ? 1.5 : this._equippedWeapon === "w4" ? 0.8 : 1, vol: 0.8 });
    }
    this.damageMonster(target, totalDmg, critResult.isCrit || (passiveResult?.type === "crit_boost"), {
      style: hitStyleFor(this._equippedWeapon), fromX: h.x, fromY: h.y,
    });
    gainUltCharge(this, dmgScale < 1 ? CHARGE_EXTRA_ARROW : CHARGE_HIT); // 💥 شحن الضربة القاضية
    onPowerStrike(this, target, totalDmg, dmgScale); // 🎴 قوى الجولة
    if (rageResult.rageActive) {
      this.worldFx.push({ x: h.x, y: h.y - 20, text: "🔥 غضب!", color: "#ff4444", life: 0.5, maxLife: 0.5 });
    }
  }

  /**
   * 🏃 انزلاق ناعم حول العوائق وتفادي الالتصاق بالصخور
   */
  _applyLeaderMovement(vx, vy) {
    const h = this.leader;
    if (!h) return 0;
    const startX = h.x, startY = h.y;
    const hr = 16;
    const obstacles = this.MAP_OBSTACLES || [];

    const collides = (x, y) => {
      for (let i = 0; i < obstacles.length; i++) {
        const rock = obstacles[i];
        const d = Math.hypot(x - rock.x, y - rock.y);
        if (d < rock.r + hr) return rock;
      }
      return null;
    };

    let newX = h.x + vx;
    let newY = h.y + vy;
    const hit = collides(newX, newY);

    if (!hit) {
      h.x = newX;
      h.y = newY;
    } else {
      let slid = false;
      // ⚠️ حركة محور بصفر إزاحة كانت تُعتبر "انزلاقاً ناجحاً" فتمنع محاولة
      // الانزلاق المماسي — سبب رئيسي للثبات عند حافة صخرة.
      if (Math.abs(vx) > 0.01 && !collides(newX, h.y)) {
        h.x = newX;
        slid = true;
      } else if (Math.abs(vy) > 0.01 && !collides(h.x, newY)) {
        h.y = newY;
        slid = true;
      }

      if (!slid && hit) {
        const dx = h.x - hit.x;
        const dy = h.y - hit.y;
        const dist = Math.hypot(dx, dy) || 1;
        const tx = -dy / dist;
        const ty = dx / dist;
        const dot = vx * tx + vy * ty;
        const step = Math.hypot(vx, vy) || 0.6;
        // عند التوجّه العمودي على الحافة يكون المسقط صفراً: نجرّب خطوة مماسية
        // بالحجم الكامل في الاتجاهين بدل التجمد في مكانه.
        // مسقط صغير (0.03px) كان يجعل القائد يزحف بلا فائدة؛ نضمن خطوة
        // مماسية ذات معنى حتى يخرج من زاوية الصخرة فعلياً.
        const magnitude = Math.max(Math.abs(dot), step * 0.5);
        if (!collides(h.x + tx * magnitude, h.y + ty * magnitude)) {
          h.x += tx * magnitude;
          h.y += ty * magnitude;
        } else if (!collides(h.x - tx * magnitude, h.y - ty * magnitude)) {
          h.x -= tx * magnitude;
          h.y -= ty * magnitude;
        }
      }
    }

    // 🚀 Unstuck: دفع هادئ بدون ارتداد إن حدث اختراق عميق (>1px)
    for (let i = 0; i < obstacles.length; i++) {
      const rock = obstacles[i];
      const dx = h.x - rock.x;
      const dy = h.y - rock.y;
      const dist = Math.hypot(dx, dy);
      const minD = rock.r + hr;
      if (dist < minD - 1) {
        const ang = dist > 0.001 ? Math.atan2(dy, dx) : 0;
        h.x = rock.x + Math.cos(ang) * minD;
        h.y = rock.y + Math.sin(ang) * minD;
      }
    }
    return Math.hypot(h.x - startX, h.y - startY);
  }

  /**
   * 🧭 حارس تقدّم القائد: أي وجهة يستحيل الوصول إليها كانت تُجمّده للأبد
   * (pathIdx لا يتقدم لأن المسافة > 8، والحركة صفر). بعد 0.35ث بلا تقدّم
   * نتجاوز الوجهة الحالية، وإن كانت الأخيرة نعيد حساب المسار نحو هدف النقر.
   */
  _trackLeaderProgress(moved, dt, step = 0) {
    const h = this.leader;
    if (!h || !h.path || h.pathIdx >= h.path.length) {
      if (h) { h._stuckTime = 0; h._repathCount = 0; }
      return;
    }
    // التقدّم الحقيقي يجب أن يقارب خطوة الحركة؛ 0.03px ليست تقدماً.
    const threshold = Math.max(0.4, step * 0.35);
    if (moved < threshold) h._stuckTime = (h._stuckTime || 0) + dt;
    else { h._stuckTime = 0; h._repathCount = 0; }
    if (h._stuckTime < 0.3) return;
    h._stuckTime = 0;

    // 🧭 المسار يصبح قديماً بعد الانزلاق حول صخرة: الـwaypoint التالي قد يكون
    // داخل الصخرة. الأصح إعادة الحساب من الموضع الحالي نحو هدف النقر، وتجاوز
    // الوجهة فقط إذا تكرّر الفشل بعد عدة إعادات حساب.
    const hasTarget = this._moveTargetX != null && this._moveTargetY != null;
    h._repathCount = (h._repathCount || 0) + 1;
    if (hasTarget && h._repathCount <= 6) {
      const repathed = computePath(h.x, h.y, this._moveTargetX, this._moveTargetY);
      if (repathed && repathed.length) {
        h.path = repathed;
        h.pathIdx = 0;
        return;
      }
    }
    h._repathCount = 0;
    h.pathIdx++;
  }

  // 🏜️ العطش المنخفض (<20) يبطئ الحركة 30% — تحفيز للعودة للواحة
  _thirstSlowMult() {
    return this.economy && this.economy.thirst < 20 ? 0.7 : 1;
  }

  updateArmy(dt) {
    this.armyUnits = this.armyUnits.filter(u => u.hp > 0);
    regenVitals(this, dt);
    // جمع تلقائي للـ drops عندما يمر الجيش فوقها
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (d.collected) continue;
      d.life = (d.life || 25) - dt;
      if (d.life <= 0) { this.drops.splice(i, 1); continue; }
      if ((d.age ?? 1) < DROP_REST_SEC) continue; // العملات تقفز وترتد أولًا (كانت تُلتقط في لحظة القتل فلا تُرى)
      if (Math.hypot(d.x - this.leader.x, d.y - this.leader.y) < 40 || this.armyUnits.some(u => Math.hypot(d.x - u.x, d.y - u.y) < 30)) {
        this.collectDrop(i);
      }
    }

    // 🎁 جمع تلقائي للصناديق عندما يصلها القائد أو أحد جنوده
    for (let i = this.treasureChests.length - 1; i >= 0; i--) {
      const c = this.treasureChests[i];
      if (c.opened || c._pendingAt) continue;
      if (chestInReach(c, this.leader, this.armyUnits)) this.openTreasureChest(i);
    }
    const h = this.leader;
    const history = h._posHistory;
    const leaderFlow = Math.hypot(h.vx || 0, h.vy || 0);
    const sep = separation(this.armyUnits);
    let freeIdx = 0;

    // ── في BR: الجيش يهاجم قطاع الطرق ──
    if (this.mode === "battle_royale") {
      for (const b of this.bandits) {
        if (!b.alive) continue;
        for (const u of this.armyUnits) {
          if (u.fighting && u.fighting.alive) continue;
          const d = Math.hypot(u.x - b.x, u.y - b.y);
          if (d < (u.attackRange || 25) + b.radius) {
            u.fighting = b;
          }
        }
      }
    }

    for (let i = 0; i < this.armyUnits.length; i++) {
      const unit = this.armyUnits[i];

      // ── اشتباك مع قطاع الطرق ──
      if (this.mode === "battle_royale" && unit.fighting && unit.fighting._isBandit !== undefined) {
        const b = unit.fighting;
        if (!b.alive) { unit.fighting = null; continue; }
        const dx = b.x - unit.x;
        const dy = b.y - unit.y;
        const dist = Math.hypot(dx, dy);
        const atkRange = unit.attackRange || 25;
        if (dist > atkRange + 5) {
          unit.facing = dx >= 0 ? 1 : -1;
          unit.x += (dx / dist) * unit.speed * dt;
          unit.y += (dy / dist) * unit.speed * dt;
        } else {
          unit.attackCD -= dt;
          if (unit.attackCD <= 0) {
            b.hp -= Math.max(1, Math.floor((unit.baseDmg + unit.dmgBonus) * 0.8));
            if (b.hp <= 0) {
              b.alive = false;
              this.createDrop(b.x, b.y, 15, 5);
              this.worldFx.push({ x: b.x, y: b.y, text: "💀 قطاع طرق!", color: "#ff6600", life: 1, maxLife: 1 });
              if (this.brKills !== undefined) this.brKills = (this.brKills || 0) + 1;
            }
            unit.attackCD = 0.8;
          }
        }
        continue;
      }

      // 🛡️ نفس إصلاح تصفير الهدف الميت عند القائد — بدون هذا يعاود الجيش
      // الاشتباك تلقائياً مع نفس الوحش عند إعادة إحيائه (respawn).
      if (unit.fighting && !unit.fighting.alive) { unit.fighting = null; }

      // ── اشتباك مع الوحوش (مع crit + أدوار) ──
      if (unit.fighting && unit.fighting.alive) {
        const dx = unit.fighting.x - unit.x;
        const dy = unit.fighting.y - unit.y;
        const dist = Math.hypot(dx, dy);
        const atkRange = unit.attackRange || 25;

        if (dist > atkRange) {
          // 🛡️ كل جندي يتجه لمكانه حول الوحش (حلقة) بدل أن يتكدس الجيش كله في نقطة واحدة
          const fx = unit.fighting;
          const slotA = (i / Math.max(1, this.armyUnits.length)) * Math.PI * 2 + (fx._slotSeed ?? (fx._slotSeed = Math.random() * 6.28));
          const slotR = Math.min(atkRange * 0.85, (fx.radius || 16) + 10);
          const sx = fx.x + Math.cos(slotA) * slotR - unit.x;
          const sy = fx.y + Math.sin(slotA) * slotR * 0.7 - unit.y;
          const sd = Math.hypot(sx, sy) || 1;
          unit.facing = dx >= 0 ? 1 : -1;
          const step = Math.min(sd, unit.speed * dt);
          unit.x += (sx / sd) * step;
          unit.y += (sy / sd) * step;
        } else {
          unit.facing = dx >= 0 ? 1 : -1;
          unit.attackCD -= dt;
          if (unit.attackCD <= 0) {
            const crit = this._rollCrit();
            const roleMult = roleHitMultiplier(unit, unit.fighting);
            const totalDmg = Math.floor(soldierHit(this, unit) * (unit.role === "shield" ? 0.7 : crit.multiplier) * roleMult);
            const isCrit = (crit.isCrit && unit.role !== "shield") || roleMult > 1;
            kickAttack(unit, unit.fighting.x, unit.fighting.y);
            this.damageMonster(unit.fighting, totalDmg, isCrit, { style: hitStyleFor(unit), fromX: unit.x, fromY: unit.y, scale: 0.85 });
            unit.attackCD = unit.cd || (unit.role === "archer" ? 1.0 : unit.role === "shield" ? 0.8 : 0.6);
          }
        }
        continue;
      }

      // ⚔️ في مواجهة لاعب آخر: الجنود الأحرار يندفعون نحو جيشه ويضربون (بصري؛ النتيجة من حلقة PvP)
      if (this._isPvPEngaged && this._pvpAttackTarget && updateMyUnitInPvP(this, unit, i, dt)) continue;

      // ── اتباع القائد: طابور من صفين على أثره، بنعومة (js/combat/smooth-move.js) ──
      // الأحرار فقط يُعدّون في الطابور كي لا تبقى فجوات مكان المشتبكين
      const slot = freeIdx++;
      let { x: tx, y: ty } = columnTarget(history, h.x, h.y, slot, h.facing || 1);

      // إبعاد الهدف عن الصخور مسبقاً لمنع التدافع الاهتزازي
      const obstacles = this.MAP_OBSTACLES || [];
      for (let j = 0; j < obstacles.length; j++) {
        const rock = obstacles[j];
        const td = Math.hypot(tx - rock.x, ty - rock.y);
        if (td < rock.r + 14) {
          const ang = td > 0.001 ? Math.atan2(ty - rock.y, tx - rock.x) : 0;
          tx = rock.x + Math.cos(ang) * (rock.r + 15);
          ty = rock.y + Math.sin(ang) * (rock.r + 15);
        }
      }

      followStep(unit, tx, ty, dt, { leaderSpeed: h.speed, flow: leaderFlow, sepX: sep[i].x * dt * 10, sepY: sep[i].y * dt * 10 });
      // واقفون مع القائد الواقف: ينظرون حيث ينظر
      if (leaderFlow < 5 && Math.hypot(unit.vx || 0, unit.vy || 0) < FACE_MIN_VX) unit.facing = h.facing || 1;
    }
  }

  updateMonstersAI(dt) {
    // 🧱 الكهف والحشد الفردي ومعركة القصة لها وحوش محلية يحرّكها الجوال. غارة الذهب
    // والحشد التعاوني والمعركة الملكية وحوشها مشتركة على الخادم (_monInst): نرسمها فقط.
    const connected = !!(this.netSync && this.netSync.isConnected && (!this._activeMode || this._monInst));
    // إذا السيرفر متصل، نسحب مواقع الوحوش من السيرفر (حركة سلسة)
    if (connected) {
      this._lerpMonsterPositions(dt);
    }
    this._monsterAI(dt, connected);
    this._updateMonsterFacing(connected);
  }

  /**
   * ↔️ الوحش ينظر لمن يطارده أو يضربه (القائد أو أقرب جندي)، وإلا لجهة سيره.
   * كان facing يُحدَّث فقط مع مواقع الخادم على الخريطة الرئيسية، فوحوش أنماط
   * الحرب (استخراج/حشد/كهف/الحملة) تبقى على وجه واحد وتمشي أو تضرب بظهرها.
   */
  _updateMonsterFacing(connected) {
    const leader = this.leader;
    for (const m of this.monsters) {
      if (!m.alive) continue;
      let tgt = leader, best = leader ? Math.hypot(m.x - leader.x, m.y - leader.y) : Infinity;
      for (const u of this.armyUnits) {
        const d = Math.hypot(m.x - u.x, m.y - u.y);
        if (d < best) { best = d; tgt = u; }
      }
      if (connected) {
        // على الخريطة الرئيسية الخادم يحرّك الوحوش وقد يهاجم لاعبين آخرين
        for (const [, p] of this.otherPlayers) {
          const d = Math.hypot(m.x - p.x, m.y - p.y);
          if (d < best) { best = d; tgt = p; }
        }
      }
      const calm = !!(m._peaceful || m.behavior === "retaliatory") && !(m._aggroTimer > 0) && m.hp >= (m.maxHp || 100);
      const engageRange = connected ? 90 : calm ? 40 : (m._aggressiveRange || 280);
      let dx = 0, thr = 0.15;
      if (tgt && best < engageRange) { dx = tgt.x - m.x; thr = 2; }
      else if (m._lastFaceX !== undefined) dx = m.x - m._lastFaceX;
      if (Math.abs(dx) > thr) m.facing = dx >= 0 ? 1 : -1;
      m._lastFaceX = m.x;
    }
  }

  _monsterAI(dt, connected) {
    for (const m of this.monsters) {
      if (!m.alive) {
        // في الحشد والكهف لا يعود الوحش الميت (كان يعود بعد 25ث فلا تنتهي الموجة
        // ولا يُفتح العمق التالي). الاستخراج يسمح بالعودة: وحوشه مصدر ذهب مستمر.
        if (this._activeMode && !this._activeMode.allowMonsterRespawn) continue;
        // 🐺 وحوش الخادم (العالم أو النمط المشترك) يحييها الخادم وحده للجميع
        if (connected && m._srv) continue;
        m.respawnTimer -= dt;
        if (m.respawnTimer <= 0) this.respawnMonster(m);
        continue;
      }

      // تقليل timers الوحوش
      if (m._shieldTimer > 0) m._shieldTimer -= dt;
      if (m._phaseTimer > 0) m._phaseTimer -= dt;

      // إذا السيرفر متصل — لا نحرك وحوش العالم محلياً (السيرفر هو المسؤول)؛
      // وحوش معركة القصة الخاصة (_local) تبقى محلية
      if (connected && m._srv) continue;

      let target = this.leader;
      let minDist = Math.hypot(m.x - this.leader.x, m.y - this.leader.y);
      // 🌿 بطلي مختبئ في شجيرة: الوحش العادي لا يراه ولا يرى جنوده حوله
      // (الزعيم لا يُخدع، ومن يلامس الشجيرة يراه — js/map-scenery.js)
      const hiddenFromMe = leaderHiddenFromMonster(this, m);
      if (hiddenFromMe) minDist = Infinity;

      for (const u of this.armyUnits) {
        if (hiddenFromMe && Math.hypot(u.x - this.leader.x, u.y - this.leader.y) < 160) continue;
        const d = Math.hypot(m.x - u.x, m.y - u.y);
        if (d < minDist) {
          minDist = d;
          target = u;
        }
      }

      // 🦁 تصنيف سلوك الوحش:
      // - وحوش رد فعل (retaliatory): تتجول بسلام ولا تهاجم إلا إذا هوجمت (aggroTimer > 0 أو نقصت صحتها)
      // - وحوش هجومية (aggressive): تكتشف اللاعب عند الاقتراب وتبادر بالمطاردة وتظهر مؤشراً تحذيرياً
      const isRetaliatory = !!(m._peaceful || m.behavior === "retaliatory");
      if (isRetaliatory && (!m._aggroTimer || m._aggroTimer <= 0) && (m.hp >= (m.maxHp || 100))) {
        // دورية سلمية
        if (!m._patrolTarget) {
          m._patrolTarget = {
            x: m.spawnX + (Math.random() - 0.5) * 120,
            y: m.spawnY + (Math.random() - 0.5) * 120,
          };
          m._idleTimer = 0;
        }
        const pdx = m._patrolTarget.x - m.x;
        const pdy = m._patrolTarget.y - m.y;
        const pdist = Math.hypot(pdx, pdy);
        if (pdist < 8) {
          m._idleTimer = (m._idleTimer || 0) + dt;
          if (m._idleTimer > 2) m._patrolTarget = null;
        } else {
          m.x += (pdx / pdist) * 14 * dt;
          m.y += (pdy / pdist) * 14 * dt;
        }
        continue;
      }
      if (m._aggroTimer > 0) m._aggroTimer -= dt;

      // نطاق الرؤية (Chase range) — حسب نوع الوحش
      let CHASE_RANGE = m._aggressiveRange || 280;

      if (minDist < CHASE_RANGE) {
        // ===== مطاردة سلسة (Chase) =====
        // 🔊 زئير عند بدء المطاردة (مرة كل 8 ثوانٍ لكل وحش كحد أقصى)
        if (!m._chasing) {
          m._chasing = true;
          const nowS = performance.now() / 1000;
          if (!(m._roarAt > nowS - 8)) {
            m._roarAt = nowS;
            combatSound(this, m.isBoss ? "roar-boss" : "roar", { x: m.x, y: m.y, scale: Math.max(0.8, Math.min(1.8, (m.radius || 16) / 16)), vol: m.isBoss ? 1 : 0.7 });
          }
        }
        if (m._stunTimer > 0) {
          m._stunTimer -= dt;
          continue;
        }

        const slowMult = m._slowMult || 1;

        // ⚠️ إظهار مؤشر تحذيري بصري قبل تنفيذ الهجوم
        if (minDist < 50 && m.attackCD <= 0.4 && !m._telegraphActive) {
          m._telegraphActive = true;
          this.worldFx.push({ x: m.x, y: m.y - 20, text: "⚠️", color: "#e74c3c", life: 0.4, maxLife: 0.4, size: 16 });
        }

        if (minDist < 30) {
          m.attackCD -= dt;
          if (m.attackCD <= 0) {
            m._telegraphActive = false;
            // قدرة الوحش الخاصة
            if (target === this.leader) this._lastHitBy = { name: m.name || "وحش", isPlayer: false };
            // الأتباع المستدعون بلا قدرة كانوا يطاردون ولا يضربون أبدًا
            if (!this._applyMonsterAbility(m, target)) {
              // هجوم عادي
              if (target === this.leader ? heroDodges(this) : roleDodges(target)) {
                this.worldFx.push({ x: target.x, y: target.y - 18, text: "تفادى!", color: "#9be7ff", life: 0.6, maxLife: 0.6 });
              } else if (target === this.leader) {
                this.damageHero(capOpenHit(this, m, m.damage));
                onHeroHit(this, m);
              } else {
                damageSoldier(this, target, capOpenHit(this, m, m.damage));
              }
              // تأثير هجوم عادي: مخالب الوحش + ارتداد الهدف
              kickAttack(m, target.x, target.y);
              kickHit(target, m.x, m.y, 0.8);
              spawnWeaponHit(this, { x: target.x ?? m.x, y: target.y ?? m.y, fromX: m.x, fromY: m.y, style: "monster", scale: Math.max(0.8, Math.min(1.6, (m.radius || 16) / 16)), bodyR: target.radius || 12 });
            }
            m.attackCD = m.ability?.type === "heal" ? 2.5 : m.ability?.type === "berserk" ? 0.7 : 1.0;
          }
          // تباطؤ تدريجي عند الاقتراب (حركة ناعمة حول الهدف)
          m._patrolTarget = null;
          m._idleTimer = 0;
        } else {
          // سير باتجاه الهدف مع سموث + تطبيق التباطؤ
          // البعيد لا يقل عن 35: كانت المعادلة تصير سالبة فوق 825 بكسل، فيهرب وحش الحشد
          // من البطل خارج الساحة ولا تنتهي الموجة أبدًا
          const speed = (35 + Math.max(0, (300 - minDist) / 300) * 20) * slowMult;
          if (!m._chaseTarget || Math.hypot(m._chaseTarget.x - target.x, m._chaseTarget.y - target.y) > 30) {
            m._chaseTarget = { x: target.x, y: target.y };
          } else if (!m._chaseTarget) {
            m._chaseTarget = { x: target.x, y: target.y };
          }
          // تحديث هدف المطاردة تدريجياً
          m._chaseTarget.x += (target.x - m._chaseTarget.x) * Math.min(1, dt * 3);
          m._chaseTarget.y += (target.y - m._chaseTarget.y) * Math.min(1, dt * 3);

          const dx = m._chaseTarget.x - m.x;
          const dy = m._chaseTarget.y - m.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1) {
            m.x += (dx / dist) * speed * dt;
            m.y += (dy / dist) * speed * dt;
          }
          m._patrolTarget = null;
          m._idleTimer = 0;
        }
      } else {
        // ===== دورية سلسة (Patrol) =====
        m._chasing = false;
        if (!m._patrolTarget) {
          // اختيار هدف دورية جديد
          m._patrolTarget = {
            x: m.spawnX + (Math.random() - 0.5) * 120,
            y: m.spawnY + (Math.random() - 0.5) * 120,
          };
          m._idleTimer = 0;
        }

        const dx = m._patrolTarget.x - m.x;
        const dy = m._patrolTarget.y - m.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 8) {
          // وصلنا لنقطة الدورية — توقف قصير ثم اختر هدفاً جديداً
          m._idleTimer = (m._idleTimer || 0) + dt;
          if (m._idleTimer > 1.5 + Math.random() * 2) {
            m._patrolTarget = null;
          }
        } else {
          // تحرك سلس نحو هدف الدورية
          const speed = 15 + Math.random() * 5; // سرعة متغيرة قليلاً
          m.x += (dx / dist) * speed * dt;
          m.y += (dy / dist) * speed * dt;
          m._idleTimer = 0;
        }
      }
      // 🛡️ الوحوش لا تدخل واحة الأمان: من عبر السور يُدفع لأقرب حافة خارجها
      if (!this._activeMode && this.mode !== "battle_royale") this._pushOutOfSafeZone(m);
    }
  }

  _pushOutOfSafeZone(m) {
    const z = this.safeZone;
    if (!z || !z.w || !this.isInSafeZone(m.x, m.y)) return;
    // ادفعه على الخط من مركز الواحة حتى يخرج من المعين (مع هامش نصف قطره)
    const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
    let dx = m.x - cx, dy = m.y - cy;
    if (Math.abs(dx) + Math.abs(dy) < 1) { dx = 1; dy = 0; }
    const k = 1 / (Math.abs(dx) / (z.w / 2) + Math.abs(dy) / (z.h / 2));
    const pad = 1 + ((m.radius || 12) + 6) / Math.min(z.w / 2, z.h / 2);
    m.x = cx + dx * k * pad;
    m.y = cy + dy * k * pad;
    m._chaseTarget = null;
    m._patrolTarget = null;
  }

  /**
   * hit (اختياري، بصري فقط): { style, fromX, fromY, scale } — يحدد شكل تأثير الضربة
   * (سلاح القائد، دور الجندي، قدرة منطقة) واتجاه ارتداد الوحش.
   */
  damageMonster(monster, dmg, isCrit = false, hit = null) {
    if (!monster || !monster.alive) return;

    // فيز (تجنب تام للهجمات)
    if (monster._phaseTimer > 0) return false;

    // شيلد الوحش
    if (monster._shieldTimer > 0) {
      dmg = Math.floor(dmg * 0.5);
    }

    // ☠️ «سهم السم» (القوس الطويل) يضعف دفاع هدفه. كان يظهر اسمه ولا يُحسب
    const weak = this._weaponAbilities?.getDamageModifiers(monster.id).defenseMultiplier ?? 1;
    if (weak < 1) dmg = Math.floor(dmg * (2 - Math.max(0.8, weak)));

    // دودج
    if (monster.ability?.type === "dodge" && Math.random() < (monster.ability.chance || 0)) {
      this.worldFx.push({ x: monster.x, y: monster.y, text: "💨 تفادى!", color: "#4a90d9", life: 0.8, maxLife: 0.8 });
      return;
    }

    // عاصفة رملية — تقلل الضرر 50%
    if (this._sandstormActive) {
      dmg = Math.floor(dmg * 0.5);
      this.worldFx.push({ x: monster.x, y: monster.y, text: "🌪️ عاصفة!", color: "#f39c12", life: 0.4, maxLife: 0.4 });
    }

    // ⚔️ وحش العالم: الضرر يُرسل للخادم دفعات فيطرحه من الصحة المشتركة (js/map-events.js)
    if (isServerMonster(this, monster)) fitWorldMonster(this, monster);
    queueMonsterDamage(this, monster, Math.min(dmg, Math.max(0, monster.hp)));
    // 🌿 أول ضربة من الاختباء أقوى. الخادم يضاعف الدفعة نفسها، فنرسل له الضرر الأصلي
    dmg = Math.floor(dmg * ambushStrike(this, isServerMonster(this, monster)));
    monster.hp -= dmg;
    monster._aggroTimer = 10; // رد فعل هجومي فوري للوحوش الدفاعية
    monster._selfHitAt = performance.now(); // صحته المحلية تبقى ظاهرة رغم مزامنة الخادم
    const finalDmg = dmg;

    // تحقق من مراحل الزعيم (Phases) — زعيم الخريطة الجماعي مراحله على الخادم (لا أتباع محليين)
    if (!monster.isMapBoss) this._checkBossPhase(monster);

    // تأثيرات ضرب: لكل سلاح شكله، والوحش يرتد بعيدًا عن الضارب ويومض
    const style = hit?.style || hitStyleFor(this._equippedWeapon);
    const fromX = hit?.fromX ?? this.leader?.x;
    const fromY = hit?.fromY ?? this.leader?.y;
    if (isCrit && this.engine) this.engine.freeze = 4; // hit-stop قصير للضربة الحرجة
    const shakeMul = spawnWeaponHit(this, { x: monster.x, y: monster.y, fromX, fromY, style, isCrit, scale: hit?.scale ?? 1, bodyR: monster.radius });
    kickHit(monster, fromX, fromY, isCrit ? 1.4 : style === "w6" ? 1.3 : 1);
    if (this.engine) {
      const shakeIntensity = (isCrit ? 8 : Math.min(4, Math.floor(dmg / 10))) * shakeMul;
      if (shakeIntensity > 0) this.engine.shake(shakeIntensity, 0.1);
    }

    // نص الضرر يظهر — الضربة الحرجة أكبر حجماً لإحساس "juice" أوضح
    const dmgText = isCrit ? `💥 ${finalDmg}!` : `-${finalDmg}`;
    const dmgColor = isCrit ? "#ffd700" : "#ff6b35";
    this.worldFx.push({ x: monster.x, y: monster.y - 10, text: dmgText, color: dmgColor, life: 0.8, maxLife: 0.8, size: isCrit ? 20 : 14 });

    if (monster.hp <= 0) {
      if (this._onMonsterKilled) this._onMonsterKilled(monster);
      if (this._activeMode) this._activeMode.onMonsterKilled(monster);
      if (this._ftue?.active) this._ftue.onMonsterKilled(monster);
      monster.alive = false;
      monster.respawnTimer = 25;

      this._comboCount++;
      this._comboTimer = 5;
      // 🎬 لحظات بطولية: لافتة سلسلة القتل، وتبطئة سقوط الزعيم، وتوقّف خاطف لكل قتلة
      onKillStreak(this, this._comboCount);
      if (monster.isBoss) bossFall(this, monster);
      else if (this.engine && !(this.engine.freeze > 0)) this.engine.freeze = 3;
      if (this._comboCount >= this._comboThreshold) {
        const comboMult = 1 + Math.floor(this._comboCount / 3) * 0.25;
        const bonusXp = Math.floor(10 * (comboMult - 1));
        if (this.economy) {
          this.economy.addXp(bonusXp);
          if (!hit?.ult) spawnComboEffect(this, monster.x, monster.y - 20, this._comboCount);
        }
      }

      this.sessionStats.kills++;
      if (!hit?.ult) gainUltCharge(this, CHARGE_KILL);
      monster._killCredited = true;
      // وحش الخادم (العالم أو النمط المشترك): الخادم يحسم موته للجميع. الوحوش المحلية
      // (الكهف، الحشد الفردي، القصة) لا تُرسل: أرقامها لا تعني شيئًا عنده
      sendMonsterKilled(this, monster);
      dropKillLoot(this, monster);

      spawnMonsterDeathEffect(this, monster);
      this._spawnDeathAnim?.(monster);
      if (this.engine) this.engine.shake(monster.isBoss ? 12 : 4, monster.isBoss ? 0.3 : 0.15);

      if (!hit?.ult) this.worldFx.push({ x: monster.x, y: monster.y, text: `⚔️ قتلت ${monster.name}`, color: "#FFD700", life: 1.5, maxLife: 1.5 });
    }
  }

  /**
   * 🤝 قتلة حسمها الخادم لي في نمط مشترك ولم تمت عندي بعد (ضربي وصل قبل أن
   * تنزل صحتها المحلية للصفر): العدادات نفسها التي يحتسبها damageMonster.
   */
  _creditServerKill(monster, quiet = false) {
    if (this._onMonsterKilled) this._onMonsterKilled(monster);
    if (this._activeMode) this._activeMode.onMonsterKilled(monster);
    dropKillLoot(this, monster);
    this.sessionStats.kills++;
    this._comboCount++;
    this._comboTimer = 5;
    if (!quiet) this.worldFx.push({ x: monster.x, y: monster.y, text: `⚔️ قتلت ${monster.name}`, color: "#FFD700", life: 1.5, maxLife: 1.5 });
  }

  damageHero(dmg) {
    if (this._invulnerableTimer > 0) return;
    // 🛡️ المنطقة الآمنة: لا ضرر إطلاقاً على اللاعب داخلها (وحوش/سموم/PvP).
    // الخادم يطبّق المنع نفسه على PvP وعلى مكافآت قتل الوحوش. لا يُطبَّق في
    // الأوضاع (الكهف/الاستخراج) ولا في باتل رويال لأن منطقة الواحة لا معنى لها هناك.
    if (
      !this._activeMode &&
      this.mode !== "battle_royale" &&
      typeof this.isInSafeZone === "function" &&
      this.isInSafeZone(this.leader.x, this.leader.y)
    ) return;
    // 🛡️ الدفاع المكتسب (شجرة الترقية + المعرفة + القبيلة) يخفف الضربة: كان محسوبًا
    // في leader.upgradeDef بلا أي أثر على ضرر الوحوش. تناقص متدرّج وحد أقصى 50%.
    const cut = this.mode === "battle_royale" ? 0 : defenseCut(this.leader.upgradeDef);
    this.leader.hp = Math.max(0, this.leader.hp - dmg * (1 - cut) * powerTakenMult(this));
  }

  createDrop(x, y, money, gold = 0) {
    // 💰 العملات تنفجر من مكان الموت وترتد (بصري؛ القيمة نفسها)
    this.drops.push(burstDrop({ x, y, money, gold, life: 25 }));
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.projectiles.splice(i, 1);
    }
  }

  updateFx(dt) {
    for (let i = this.worldFx.length - 1; i >= 0; i--) {
      this.worldFx[i].life -= dt;
      this.worldFx[i].y -= 20 * dt;
      if (this.worldFx[i].life <= 0) this.worldFx.splice(i, 1);
    }
  }

  enterWorldMap() {
    const canvas = document.getElementById("gameCanvas");
    if (canvas) canvas.classList.remove("hidden");
    if (!this.running) {
      // 🚪 باب القصر ينفتح على الخريطة/النمط بدل القفز المفاجئ (js/ui/screen-transition.js)
      playGateReveal({ mode: gateModeFor(this) });
      this.start();
    }
  }

  async exitWorldMap() {
    // 🚪 الباب يظهر عند الرجوع فقط إن كانت الخريطة مفتوحة فعلًا (لا عند Escape في القرية)
    this._exitFromMap = !!this.running;
    // انتظار رد المكافأة (حتى 2.5ث) والخريطة ما زالت ترسم: لا تظهر لوحة الحدث فيه
    this._leavingMap = true;
    clearMapEventUi(this);
    // 🧱 أي خطأ قبل stop() كان يترك الخريطة تعمل خلف الأراضي (ومعها لوحة القافلة
    // والزعيم فوق الموارد)، لأن goTo يكمل التنقل رغم الخطأ. الإيقاف مضمون الآن.
    try {
      await this._exitWorldMapBeforeStop();
    } catch (e) {
      console.warn("exitWorldMap:", e);
    }
    this.stop();
    // 🌐 stop() يقطع اتصال WebSocket مع مغادرة الخريطة؛ نعيده فورًا كما عند الدخول للعبة،
    // وإلا تتعطل بعد أول زيارة للخريطة كل ميزات شاشة القرية التي تعتمد عليه:
    // مهام اليوم، مركز الأحداث، الأصدقاء والفريق، التحالف والدردشة.
    if (this.netSync) this.netSync.start();
    const canvas = document.getElementById("gameCanvas");
    if (canvas) canvas.classList.add("hidden");
    if (this.onExit) this.onExit();
    if (this.store) this.store.set('players', []);
  }

  /** خطوات الخروج التي تسبق الإيقاف: إنهاء النمط، المكافآت المعلّقة، واجهة BR */
  async _exitWorldMapBeforeStop() {
    this.exitCurrentMode();
    if (this._onBeforeExit) { try { this._onBeforeExit(); } catch {} }
    const pvpModal = document.getElementById("pvp-defeat-modal");
    if (pvpModal) {
      pvpModal.classList.add("hidden");
      const returnBtn = document.getElementById("pvp-defeat-return-btn");
      if (returnBtn && returnBtn._pvpCountdown) { clearInterval(returnBtn._pvpCountdown); returnBtn._pvpCountdown = null; }
    }
    if (this.netSync) {
      this.netSync.sendWSUpdate({ force: true });
      this.netSync.send({ type: "leave" }, { queueable: false });
      // 💰 مكافأة الخروج/نهاية الجولة طُلبت للتو: ننتظر ردها قبل قطع الاتصال، وإلا
      // ضاع الرد ولم تُضف لرصيدك (والحفظ التالي يعيده بدونها)
      try {
        await Promise.all([this.netSync.sendPositionUpdate(), this.netSync.awaitRewardReplies?.(2500)]);
      } catch (e) {
        console.warn("exitWorldMap net:", e);
      }
    }
    this._pvpDisabled = false;
    if (this.mode === "battle_royale") {
      this.matchStarted = false;
      this.matchEnded = false;
      this.mode = "campaign";
      this.W = 2400;
      this.H = 2400;
      this.bandits = [];
      this.killFeed = [];
      // إخفاء واجهة BR
      document.getElementById("br-timer")?.classList.add("hidden");
      document.getElementById("br-players")?.classList.add("hidden");
      document.getElementById("br-kills")?.classList.add("hidden");
      document.getElementById("br-kill-feed")?.classList.add("hidden");
      document.getElementById("br-zone-warning")?.classList.add("hidden");
      document.getElementById("br-evacuate-btn")?.classList.add("hidden");
      this.brExtractionZone = null;
      this._brNearExtraction = false;
    }
  }
}

injectPartyMethods(WorldMap);
injectPartyExtras(WorldMap);
injectSocialMethods(WorldMap);
injectModesMethods(WorldMap);
injectMonstersMethods(WorldMap);
injectLootMethods(WorldMap);
injectBRMethods(WorldMap);
injectRenderMethods(WorldMap);
injectFxMethods(WorldMap);
injectInteractionMethods(WorldMap);
// 💰 بعد الجمع تطير العملات إلى القائد، والصندوق ينفجر بما منحه الخادم (بصري فقط)
{
  const collect = WorldMap.prototype.collectDrop;
  WorldMap.prototype.collectDrop = function (index) {
    const d = this.drops[index];
    const wasCollected = !!d?.collected;
    collect.call(this, index);
    if (d && !wasCollected && d.collected) onDropCollected(this, d);
  };
  const chestRes = WorldMap.prototype._handleChestResponse;
  WorldMap.prototype._handleChestResponse = function (msg) {
    const chest = msg?.chestId && this._pendingChests ? this._pendingChests.get(msg.chestId) : null;
    const r = chestRes.call(this, msg);
    if (msg?.ok && this.economy) {
      // 📜🔨 الخادم يضيف المخطوطات والمطارق لرصيده؛ نطبّقها محليًا أيضًا (الدالة الأصلية تطبّق 4 موارد فقط)
      for (const res of ["scrolls", "hammers"]) {
        const v = Number(msg.reward?.[res]) || 0;
        if (v > 0) this.economy.addRaw(res, v);
      }
    }
    if (msg?.ok) {
      const at = chest || this.leader;
      if (at) chestBurst(this, at.x, at.y, msg.reward || {});
    }
    return r;
  };
}
injectPvPMenuMethods(WorldMap);
injectWipeHudMethods(WorldMap);
injectEntitiesMethods(WorldMap);
injectUpdateMethods(WorldMap);
// 🗺️ أحداث الخريطة المشتركة من الخادم: صناديق، زعيم جماعي، قافلة، هجمات الوحوش
installMapEvents(WorldMap);
injectPvPCombatMethods(WorldMap);
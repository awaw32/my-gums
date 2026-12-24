import { drawDepositArt } from "../map-scenery.js";
import { showModeEndScreen, RES_IMG } from "../ui/mode-end-screen.js";
import { updateModeHud, showModeBanner, formatClock, drawPointer, renderLootBar } from "../ui/mode-hud.js";
import { RelicBag } from "./relic-loot.js";
import {
  raidCardActions, tickRaid, onRaidResult, onRaidGift, onRaidGiveOk, raidSurroundings, RAID_WARN_RANGE,
} from "./raid-client.js";

/** 📍 نقاط تسليم ثابتة يعرفها الجميع: اللاعبون يلتقون عندها (الغارة المشتركة) */
export const EXTRACTION_POINTS = [
  { x: 420, y: 420 }, { x: 1980, y: 420 }, { x: 420, y: 1980 },
  { x: 1980, y: 1980 }, { x: 1200, y: 360 }, { x: 1200, y: 2040 },
];

/** ⚡ الاندفاع الأخير: آخر 60 ثانية تُضاعف قيمة التسليم ×1.5 */
const RUSH_SECONDS = 60;
const RUSH_MULT = 1.5;
/** 🎒 تسليم ثقيل: حقيبة ممتلئة 75%+ = +25% (الطمع يُكافأ… والوحوش تلاحظك أبعد) */
const HEAVY_RATIO = 0.75;
const HEAVY_MULT = 1.25;
/** 🔗 سلسلة التسليم: +10% لكل تسليم متتالٍ بلا موت، حتى +50% */
const STREAK_STEP = 0.1;
const STREAK_MAX = 5;

export class ExtractionMode {
  // Extraction mode constants:
  // Map: 2400x2400, monster spawn margin 150px, deposit zone min distance 400px
  // Monsters: 15-24 count, reward 15-34 cash + 5-14 gold, peaceful
  // Deposit zone radius 60px, safe zone radius 80px
  // Time limit: 360s (6 min), max carry: 500 gold
  // Upgrades: bagSize 80/lvl, speed 120/lvl, depositReward 160/lvl
  constructor(world) {
    this.world = world;
    this.modeName = "extraction";
    this.allowMonsterRespawn = true; // وحوش مسالمة تعود: مصدر ذهب طوال الجولة
    this._carryingGold = 0;
    this._carryingMax = 500;
    this._depositZone = null;
    this._depositRadius = 60;
    this._peacefulRadius = 80;
    this._totalDeposited = 0;
    this._extractionTimer = 0;
    this._extractionTimeLimit = 360; // 6 دقائق (وقت كافٍ للاستخراج)
    this._extractionActive = true;
    this._downed = null;
    this._downExpired = false;
    this._extractionKills = 0;
    this._currentUpgrades = {
      bagSize: 1,
      speed: 1,
      depositReward: 1,
    };
    this._extractionLevel = 1;
    this._extractionXp = 0;
    this._extractionXpToNext = 100;
  }

  init() {
    const w = this.world;
    w.mode = "extraction";
    w._pvpDisabled = true;
    w._campaignMode = false;
    w.W = 2400;
    w.H = 2400;

    this._carryingGold = 0;
    this._totalDeposited = 0;
    this._extractionKills = 0;
    this._extractionTimer = this._extractionTimeLimit;
    this._extractionActive = true;
    this.world._sendWS?.({ type: "pve_run_start", mode: "extraction" }); // ⏱️ بداية الجولة بساعة الخادم
    this._downed = null;
    this._downExpired = false;
    this._trips = 0;
    this._relicsDelivered = 0;
    this._endShown = false;
    this._streak = 0;
    this._rushAnnounced = false;
    // 🏺 خانات الآثار: 4 + مستوى ترقية الحقيبة (حتى 7)
    this._relics = new RelicBag(Math.min(7, 3 + (this._currentUpgrades?.bagSize || 1)));
    this._runRecorded = false;
    // 🏆 المستوى والتطويرات تبقى بين الجولات (كانت تبدأ من الصفر في كل دخول)
    const saved = this.progress?.get("extraction");
    if (saved) {
      this._extractionLevel = saved.level || 1;
      this._extractionXp = saved.xp || 0;
      this._extractionXpToNext = Math.floor(100 * Math.pow(1.3, this._extractionLevel - 1));
      this._currentUpgrades = saved.upgrades; // نفس الكائن: الشراء من الشنطة ينعكس فورًا
      this._relics.capacity = Math.min(7, 3 + (this._currentUpgrades?.bagSize || 1));
    }

    w.leader.x = w.W / 2;
    w.leader.y = w.H / 2;
    w.leader.hp = w.leader.maxHp;
    w.leader.path = null;

    w.monsters = [];
    w.drops = [];
    w.treasureChests = [];
    w.armyUnits = [];
    w.initArmyUnits(8);

    // 🤝 متصل: وحوش الغارة مشتركة على الخادم (server/logic/modeMonsters.js) فيرى كل
    // اللاعبين الوحوش نفسها. بلا اتصال: وحوش محلية كما كانت (وبعد مهلة إن لم تصل)
    this._srvMonstersWait = w.netSync?.isConnected ? 3 : 0;
    if (!this._srvMonstersWait) this._spawnExtractionMonsters();
    this._placeDepositZone();

    this.worldFx_before = w.worldFx;
    showModeBanner("🪙 استخراج الذهب", "اجمع من الوحوش وسلّم قبل نهاية الوقت · الحقيبة الممتلئة تُكافأ أكثر", "gold", 2800);
  }

  /** مضاعف التسليم الحالي ومكوّناته (يُعرض في الواجهة قبل التسليم) */
  _depositBonus() {
    const weight = this._carryingGold / this._getMaxBag();
    const heavy = weight >= HEAVY_RATIO;
    const rush = this._extractionTimer <= RUSH_SECONDS;
    const streak = Math.min(this._streak || 0, STREAK_MAX);
    const mult = (heavy ? HEAVY_MULT : 1) * (rush ? RUSH_MULT : 1) * (1 + streak * STREAK_STEP);
    return { mult, heavy, rush, streak };
  }

  _spawnExtractionMonsters() {
    const w = this.world;
    const count = 15 + Math.floor(Math.random() * 10);
    for (let i = 0; i < count; i++) {
      let x, y;
      do {
        x = 150 + Math.random() * (w.W - 300);
        y = 150 + Math.random() * (w.H - 300);
      } while (w.isInSafeZone(x, y));
      const monster = w.createMonster(i, x, y);
      monster._peaceful = true;
      monster.rewardMoney = 15 + Math.floor(Math.random() * 20);
      monster.rewardGold = 5 + Math.floor(Math.random() * 10);
      w.monsters.push(monster);
    }
  }

  _placeDepositZone() {
    const prev = this._depositZone;
    const options = EXTRACTION_POINTS.filter((p) => !prev || p.x !== prev.x || p.y !== prev.y);
    const { x, y } = options[Math.floor(Math.random() * options.length)];
    this._depositZone = { x, y, radius: this._depositRadius };
    this._updateDepositZoneVisual();
  }

  _updateDepositZoneVisual() {
    const z = this._depositZone;
    if (z) {
      // إضافة مؤشر مرئي دائم للمنطقة
      this._depositZonePulse = 0;
      this.world.worldFx.push({
        x: z.x, y: z.y - 30,
        text: "📍 نقطة التسليم",
        color: "#4cd964", life: 4, maxLife: 4
      });
    }
  }

  drawBackground(ctx) {
    const w = this.world;
    // 🏜️ أرضية صحراوية فاتحة ومجسمة مع تموجات الكثبان
    const grad = ctx.createLinearGradient(0, 0, w.W, w.H);
    grad.addColorStop(0, "#F2DFC2");
    grad.addColorStop(0.5, "#E7CE9E");
    grad.addColorStop(1, "#DCBE86");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w.W, w.H);
    // 🏜️ أرض سوق القافلة؛ الخيام والنخيل والشجيرات صارت عناصر بعمقها (js/map-scenery.js)
    const painted = w._fillGround?.(ctx, "extraction");

    // خطوط وتموجات الكثبان الرملية
    ctx.save();
    ctx.strokeStyle = painted ? "rgba(0,0,0,0)" : "rgba(195, 160, 105, 0.22)";
    ctx.lineWidth = 18;
    for (let y = 100; y < w.H; y += 220) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(w.W * 0.3, y - 50, w.W * 0.7, y + 50, w.W, y);
      ctx.stroke();
    }
    ctx.restore();

    // رسم منطقة التسليم (وعربة القافلة في وسطها)
    this.drawDepositZone(ctx);
    const z = this._depositZone;
    if (z && !drawDepositArt(ctx, z.x, z.y)) {
      ctx.save();
      ctx.translate(z.x, z.y);
      w._drawMapSprite?.(ctx, "prop-cart", 96, 30);
      ctx.restore();
    }
  }

  // رسم نقطة التسليم على الخريطة
  drawDepositZone(ctx) {
    const z = this._depositZone;
    if (!z) return;
    const time = Date.now() * 0.002;
    this._depositZonePulse = (this._depositZonePulse || 0) + 0.02;

    ctx.save();
    ctx.translate(z.x, z.y);

    // دائرة خارجية متوهجة
    const pulse = 0.6 + Math.sin(time) * 0.3;
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, z.radius);
    grad.addColorStop(0, `rgba(76, 217, 100, ${pulse * 0.3})`);
    grad.addColorStop(0.5, `rgba(76, 217, 100, ${pulse * 0.15})`);
    grad.addColorStop(1, `rgba(76, 217, 100, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
    ctx.fill();

    // دائرة الحدود
    ctx.strokeStyle = `rgba(76, 217, 100, ${pulse * 0.7})`;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, z.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // أيقونة العلم في المنتصف
    ctx.fillStyle = `rgba(76, 217, 100, ${0.7 + Math.sin(time * 1.5) * 0.3})`;
    ctx.font = "24px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("📍", 0, 0);

    // علامة المسار (للإشارة للاعب إلى وجود نقطة تسليم)
    const w = this.world;
    const dist = Math.hypot(w.leader.x - z.x, w.leader.y - z.y);
    if (dist > 200) {
      ctx.strokeStyle = `rgba(76, 217, 100, ${0.2 + Math.sin(time * 2) * 0.1})`;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 8]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      const angle = Math.atan2(w.leader.y - z.y, w.leader.x - z.x);
      ctx.lineTo(Math.cos(angle) * z.radius * 0.6, Math.sin(angle) * z.radius * 0.6);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  // 🏴 الغارة المشتركة (js/modes/raid-client.js)
  // السقوط والإنعاش صارا لكل فريق في js/team-revive.js
  playerCardActions(p) { return raidCardActions(this, p); }
  onRaidResult(msg) { onRaidResult(this, msg); }
  onRaidGift(msg) { onRaidGift(this, msg); }
  onRaidGiveOk(msg) { onRaidGiveOk(this, msg); }

  update(dt) {
    if (!this._extractionActive) return;
    const w = this.world;
    tickRaid(this);
    if (this._srvMonstersWait > 0) {
      if (w._monInst) this._srvMonstersWait = 0;
      else if ((this._srvMonstersWait -= dt) <= 0 && !w.monsters.length) this._spawnExtractionMonsters();
    }

    this._extractionTimer -= dt;
    if (!this._rushAnnounced && this._extractionTimer <= RUSH_SECONDS && this._extractionTimer > 0) {
      this._rushAnnounced = true;
      if (w.engine) w.engine.shake(6, 0.25);
      showModeBanner("⚡ الاندفاع الأخير!", `دقيقة واحدة · كل تسليم ×${RUSH_MULT}`, "red", 2600);
    }
    if (this._extractionTimer <= 0) {
      this._extractionActive = false;
      this._recordRun();
      const bonus = this._totalDeposited > 0 ? Math.floor(this._totalDeposited * 0.2) : 0;
      if (bonus > 0) {
        // 🛡️ مكافأة إتمام الوقت تُطلب من الخادم بدل تطبيقها محلياً مباشرة
        if (w._sendWS) {
          w._sendWS({
            type: "pve_claim_reward", mode: "extraction",
            payload: { gold: bonus, deposited: this._totalDeposited },
          });
        }
        w.sessionStats.coinsEarned += bonus;
        w.worldFx.push({ x: w.leader.x, y: w.leader.y, text: `⏰ انتهى الوقت! مكافأة: +${bonus} 🪙 (بانتظار تأكيد الخادم)`, color: "#FFD700", life: 3, maxLife: 3 });
      }
      this._showEnd({ won: this._totalDeposited > 0, bonus, title: this._totalDeposited > 0 ? "انتهى الوقت: استخراج ناجح" : "انتهى الوقت ولم تسلّم شيئًا" });
      return;
    }

    // 💀 ساقط ينتظر إنعاش فريقه (js/team-revive.js): لا حركة ولا التقاط ولا تسليم
    if (w._teamDown) return;

    // تقليل السرعة حسب الوزن — مع تعويض جزئي من ترقية السرعة المشتراة
    const weight = this._carryingGold / this._getMaxBag();
    const speedMult = Math.max(0.4, 1 - weight * 0.6);
    w.leader.speed = this._getBaseSpeed() * speedMult;

    // تحديث الوحوش المسالمة — 💰 كلما ثقلت الحقيبة لاحظتك الوحوش من أبعد (حتى ×2).
    // وحوش الخادم يقرر هو من تلاحظ (بحقيبتك المعلنة raid_carry)؛ هنا التحذير المرئي فقط
    const noticeRadius = this._peacefulRadius * (1 + weight);
    for (const m of w.monsters) {
      if (!m.alive) continue;
      const dist = Math.hypot(m.x - w.leader.x, m.y - w.leader.y);
      if (dist < noticeRadius) {
        // التحذير مرة عند تحوّل الوحش لعدواني (كان يُضاف كل إطار: عشرات النصوص في الثانية)
        if (m._peaceful) w.worldFx.push({ x: m.x, y: m.y - 15, text: "⚠️", color: "#ff6b6b", life: 0.5, maxLife: 0.5 });
        m._peaceful = false;
      } else if (dist > noticeRadius * 2) {
        m._peaceful = true;
      }
    }

    // 🏺 التقاط الآثار بالمرور فوقها
    const loot = this._relics?.update(w.leader);
    if (loot?.picked) globalThis.window?._audio?.playSound?.("collect");
    if (loot?.picked) w.worldFx.push({ x: w.leader.x, y: w.leader.y - 34, text: `${loot.picked.icon} ${loot.picked.name} +${loot.picked.value}`, color: "#FFD700", life: 1.2, maxLife: 1.2 });

    // فحص الوصول لنقطة التسليم
    if (this._depositZone && this._hasCargo()) {
      const dz = this._depositZone;
      const dist = Math.hypot(w.leader.x - dz.x, w.leader.y - dz.y);
      if (dist < dz.radius) {
        this._depositGold();
      }
    }

    // تحديث نبض نقطة التسليم
    this._depositZonePulse = (this._depositZonePulse || 0) + dt;

    // سهم نقطة التسليم يُرسم في drawUI (drawPointer)
  }

  /** ذهب أو آثار محمولة تستحق التسليم */
  _hasCargo() {
    return this._carryingGold > 0 || (this._relics?.items.length || 0) > 0;
  }

  _depositGold() {
    if (!this._hasCargo()) return;
    const w = this.world;
    const rewardMult = 1 + (this._currentUpgrades.depositReward - 1) * 0.25;
    const bonus = this._depositBonus();
    const relics = this._relics ? this._relics.cashOut() : { value: 0, count: 0 };
    this._relicsDelivered = (this._relicsDelivered || 0) + relics.count;
    const deposited = Math.floor((this._carryingGold + relics.value) * rewardMult * bonus.mult);
    this._totalDeposited += deposited;
    const xpGain = Math.floor(deposited * 0.5);
    // 🛡️ الذهب/الخبرة الحقيقيان يُطلبان من الخادم بدل تطبيقهما محلياً مباشرة —
    // مستوى الاستخراج المحلي (_extractionXp) يبقى تقدماً زخرفياً للوضع نفسه فقط
    if (w._sendWS) {
      w._sendWS({
        type: "pve_claim_reward", mode: "extraction",
        // final:false = تسليم أثناء الجولة، فلا تُحتسب نقاط الموسم إلا عند نهايتها
        payload: { gold: deposited, xp: xpGain, deposited: this._totalDeposited, final: false },
      });
    }
    this._extractionXp += xpGain;
    // تأثير تسليم احترافي
    for (let i = 0; i < 5; i++) {
      setTimeout(() => {
        w.worldFx.push({
          x: w.leader.x + (Math.random() - 0.5) * 40,
          y: w.leader.y + (Math.random() - 0.5) * 40,
          text: "🪙", color: "#FFD700",
          life: 0.3 + Math.random() * 0.3, maxLife: 0.6
        });
      }, i * 100);
    }
    const tags = [relics.count > 0 && `🏺 ${relics.count} آثار`, bonus.heavy && "🎒 ثقيل", bonus.rush && "⚡ اندفاع", bonus.streak > 0 && `🔗 سلسلة ${bonus.streak + 1}`].filter(Boolean);
    showModeBanner(`✅ +${deposited} 🪙`, tags.length ? `${tags.join(" · ")} · ×${bonus.mult.toFixed(2)}` : "سلّم أكثر في المرة القادمة لمضاعف أعلى", "green", 1800);
    this._streak = (this._streak || 0) + 1;
    w.sessionStats.coinsEarned += deposited;
    this._carryingGold = 0;
    this._trips = (this._trips || 0) + 1;
    if (w._onSelfStatsChanged) w._onSelfStatsChanged();
    w._reportModeStats?.("extraction", { deposited: this._totalDeposited, trips: this._trips });

    // نقطة تسليم جديدة
    this._placeDepositZone();

    // زيادة المستوى
    this._checkLevelUp();
  }

  _checkLevelUp() {
    this._saveLevel();
    if (this._extractionXp >= this._extractionXpToNext) {
      this._extractionXp -= this._extractionXpToNext;
      this._extractionLevel++;
      this._extractionXpToNext = Math.floor(100 * Math.pow(1.3, this._extractionLevel - 1));
      this.world.worldFx.push({
        x: this.world.leader.x, y: this.world.leader.y - 30,
        text: `⬆️ مستوى الاستخراج ${this._extractionLevel}!`,
        color: "#FFD700", life: 2.5, maxLife: 2.5
      });
      this._saveLevel();
    }
  }

  _saveLevel() {
    const saved = this.progress?.get("extraction");
    if (!saved) return;
    saved.level = this._extractionLevel;
    saved.xp = this._extractionXp;
  }

  /** يسجّل الجولة مرة واحدة (نهاية الوقت أو الخروج) */
  _recordRun() {
    if (this._runRecorded) return;
    this._runRecorded = true;
    this.world._reportModeStats?.("extraction", { deposited: this._totalDeposited, trips: this._trips || 0 }, true);
  }

  onMonsterKilled(monster) {
    if (!this._extractionActive) return;
    this._extractionKills++;
    this._relics?.maybeDrop(monster.x, monster.y, 0.3);
    if (this.world._onSelfStatsChanged) this.world._onSelfStatsChanged();
    
    // 🟢 ملاحظة: الذهب يُضاف تلقائياً إلى المحمول عند التقاط الـ drop
    // (collectDrop في world.js يتعامل مع التحميل في نمط الاستخراج)
    // هذه الدالة تتعامل مع العدادات والتأثيرات فقط
    
    this.world.worldFx.push({
      x: monster.x, y: monster.y - 20,
      text: `💀 قتل!`,
      color: "#ff6b6b", life: 0.8, maxLife: 0.8
    });
  }

  /** 💀 الموت ينهي الجولة: يضيع المحمول، ويبقى ما سُلِّم (وصل الخادم عند كل تسليم) */
  onWipe() {
    if (!this._extractionActive) return true;
    this._streak = 0;
    const lostGold = this._carryingGold;
    const lostRelicValue = this._relics?.value || 0;
    const lostRelics = this._relics?.loseAll() || 0;
    this._carryingGold = 0;
    this._extractionActive = false;
    this._raidChase = null;
    this._recordRun();
    const hit = this.world._lastHitBy;
    this._showEnd({
      won: false,
      title: hit?.isPlayer ? "نُهبت حقيبتك" : "سقطت قبل التسليم",
      killer: { name: hit?.name || "الوحوش", icon: hit?.icon, isPlayer: !!hit?.isPlayer },
      lost: [
        { img: RES_IMG.gold, icon: "🪙", n: lostGold, label: "ذهب محمول", rarity: "gold" },
        { img: RES_IMG.relics, icon: "🏺", n: lostRelics, label: `آثار (${lostRelicValue} 🪙)`, rarity: "rare" },
      ],
    });
    return true;
  }

  /** 🏁 شاشة النهاية: ما سُلِّم في الجولة هو الغنيمة دائمًا */
  _showEnd({ won, bonus = 0, title, killer = null, lost = [] }) {
    if (this._endShown) return;
    this._endShown = true;
    showModeEndScreen(this.world, {
      won,
      mode: "extraction",
      title,
      sub: won ? `${this._trips || 0} رحلات تسليم` : this._totalDeposited > 0 ? "ما سلّمته قبل سقوطك وصلك كاملًا" : "سلّم ما تحمله مبكرًا كي لا يضيع",
      killer,
      stats: [
        { label: "القتلى", value: this._extractionKills },
        { label: "رحلات", value: this._trips || 0 },
        { label: "المستوى", value: this._extractionLevel },
      ],
      rewards: [
        { img: RES_IMG.gold, icon: "🪙", n: this._totalDeposited + bonus, label: "ذهب مُسلَّم", rarity: "gold" },
        { img: RES_IMG.relics, icon: "🏺", n: this._relicsDelivered || 0, label: "آثار", rarity: "rare" },
        { img: RES_IMG.xp, icon: "📜", n: Math.floor(this._totalDeposited * 0.5), label: "خبرة", rarity: "rare" },
      ],
      lost,
    });
  }

  _getMaxBag() {
    return this._carryingMax + (this._currentUpgrades.bagSize - 1) * 100;
  }

  /** 🏃 السرعة الأساسية قبل خصم الوزن — ترقية "السرعة" تزيدها فعلياً (كانت مشتراة بلا أي تأثير) */
  _getBaseSpeed() {
    return 140 + (this._currentUpgrades.speed - 1) * 12;
  }

  /** 🎮 بطاقة الاستخراج (DOM) + سهم نحو نقطة التسليم ما دمت تحمل ذهبًا */
  drawUI(ctx, cam) {
    const w = this.world;
    const max = this._getMaxBag();
    const weight = this._carryingGold / max;
    const b = this._depositBonus();
    const t = this._extractionTimer;
    const dz = this._depositZone;
    const dist = dz && w.leader ? Math.round(Math.hypot(w.leader.x - dz.x, w.leader.y - dz.y) / 10) : 0;
    const objective = !this._extractionActive
      ? "انتهت الجولة"
      : this._hasCargo()
        ? `📍 سلّم ${this._carryingGold + (this._relics?.value || 0)} 🪙 · ${dist} م · المضاعف ${b.mult.toFixed(2)}`
        : "⚔️ اصطد الوحوش واجمع الذهب";
    const chips = [
      { icon: "🎒", text: `${this._carryingGold}/${max}`, hot: b.heavy },
      { icon: "✅", text: `مُسلَّم ${this._totalDeposited}` },
    ];
    if (b.streak > 0) chips.push({ icon: "🔗", text: `×${b.streak + 1}` });
    if (b.rush) chips.push({ icon: "⚡", text: "اندفاع", hot: true });
    chips.push({ icon: "⭐", text: `مستوى الاستخراج ${this._extractionLevel}` });
    const near = raidSurroundings(w);
    if (near.allies > 0) chips.push({ icon: "🤝", text: `${near.allies}` });
    const strangerClose = near.nearestDist <= RAID_WARN_RANGE;
    if (strangerClose) chips.push({ icon: "⚠️", text: "غريب قريب", hot: true });
    const hpRatio = w.leader?.maxHp ? w.leader.hp / w.leader.maxHp : 1;
    updateModeHud({
      bigLabel: "الوقت",
      big: formatClock(t),
      objective,
      progress: weight,
      chips,
      alert: hpRatio < 0.3 || (t <= 10 && this._extractionActive) ? "danger" : b.rush || weight >= HEAVY_RATIO || strangerClose ? "warn" : "none",
    });
    if (this._extractionActive && this._hasCargo() && dz && w.leader) {
      drawPointer(ctx, cam, w.leader, dz, { icon: "📍", color: "#4cd964" });
    }
    if (this._relics) {
      this._relics.draw(ctx, cam);
      renderLootBar(this._relics, {
        label: "تُحسب عند التسليم",
        onDrop: (i) => this._relics.dropSlot(i, w.leader),
        onSwap: () => this._relics.acceptSwap(w.leader),
      });
    }
  }

  exit() {
    const w = this.world;
    w.mode = "campaign";
    w._pvpDisabled = false;
    // السرعة الأصلية يعيدها world-modes.js (_restoreAfterMode) — لا قيمة ثابتة هنا
    w.monsters = [];
    w.drops = [];
    w.treasureChests = [];
    // 🛡️ مكافأة الخروج المبكر تُطلب من الخادم بدل تطبيقها محلياً مباشرة.
    // فقط إن خرج قبل نهاية الوقت: بعد النهاية أُرسلت مكافأة الإتمام، فكان الخروج
    // يطلب مكافأة ثانية على نفس الذهب المُسلَّم.
    if (this._extractionActive && this._totalDeposited > 0 && w._sendWS) {
      const early = Math.floor(this._totalDeposited * 0.1);
      w._sendWS({
        type: "pve_claim_reward", mode: "extraction",
        payload: { gold: early, deposited: this._totalDeposited },
      });
      // 🏁 خرجت بنفسك بعد تسليم: هذا انتصار، فاعرض غنائمك (فوق صفحة الأراضي)
      this._showEnd({ won: true, bonus: early, title: "خرجت بغنائمك سالمًا" });
    }
    this._recordRun();
    this._carryingGold = 0;
    this._totalDeposited = 0;
    this._extractionActive = false;
  }

  /** حفظ تقدم نمط الاستخراج */
  getSaveData() {
    return {
      modeName: this.modeName,
      totalDeposited: this._totalDeposited,
      extractionLevel: this._extractionLevel,
      extractionXp: this._extractionXp,
      extractionKills: this._extractionKills,
      currentUpgrades: { ...this._currentUpgrades },
      extractionTimeLimit: this._extractionTimeLimit,
    };
  }

  /** استعادة تقدم نمط الاستخراج */
  loadState(data) {
    if (!data) return;
    this._totalDeposited = data.totalDeposited || 0;
    this._extractionLevel = data.extractionLevel || 1;
    this._extractionXp = data.extractionXp || 0;
    this._extractionKills = data.extractionKills || 0;
    if (data.currentUpgrades) {
      this._currentUpgrades = { ...this._currentUpgrades, ...data.currentUpgrades };
    }
    if (data.extractionTimeLimit) {
      this._extractionTimeLimit = data.extractionTimeLimit;
    }
  }
}

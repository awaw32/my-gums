import { drawLavaArt, drawTunnelArt } from "../map-scenery.js";
import { calculateEnemyPower } from "../enemies.js";
import { showModeEndScreen, RES_IMG } from "../ui/mode-end-screen.js";
import { updateModeHud, showModeBanner, drawPointer, renderLootBar } from "../ui/mode-hud.js";
import { RelicBag } from "./relic-loot.js";
import { drawCaveExitGate, EXIT_RADIUS } from "./cave-exit-gate.js";
import { healSquad, hitBasis } from "../vitals.js";
import { createRunPowers, powerGoldMult, depthStrength } from "./run-powers.js";
import { openPowerPick, tickPowerPick, closePowerPick, powerSummary } from "../ui/power-pick.js";

const MAX_DEPTH = 10;

export class CaveMode {
  constructor(world) {
    this.world = world;
    this.modeName = "cave";
    this._caveLevel = 1;
    this._caveDepth = 1;
    this._rareItemsCollected = 0;
    this._caveEntrances = [];
    this._lavaPools = [];
    this._tunnelLinks = [];
    this._darknessAlpha = 0;
    this._torchRadius = 120;
    this._exploredRooms = new Set();
    this._currentRoom = "entrance";
    this._caveExit = null;
    this._caveActive = false;
    this._caveMonstersKilled = 0;
    this._caveScore = 0;

    this._caveEnemies = [
      { id: "cave_fire_wolf", name: "ذئب النار", icon: "🐺🔥", hp: 80, damage: 14, color: "#ff6b35", radius: 14, speed: 110, level: 5, reward: { cash: 20, gold: 8 } },
      { id: "cave_lava_scorpion", name: "عقرب الحمم", icon: "🦂🌋", hp: 120, damage: 20, color: "#e74c3c", radius: 13, speed: 95, level: 8, reward: { cash: 35, gold: 12 } },
      { id: "cave_dark_spirit", name: "روح الظلام", icon: "👻🌑", hp: 60, damage: 18, color: "#2c3e50", radius: 11, speed: 130, level: 6, reward: { cash: 25, gold: 10 } },
      { id: "cave_magma_golem", name: "غول الماغما", icon: "🗿🔥", hp: 200, damage: 30, color: "#c0392b", radius: 22, speed: 60, level: 12, reward: { cash: 60, gold: 20 } },
      { id: "cave_fire_drake", name: "ثعبان النار", icon: "🐉🔥", hp: 350, damage: 45, color: "#d35400", radius: 20, speed: 85, level: 15, reward: { cash: 100, gold: 35 }, isBoss: true },
    ];
    this._goDeeperTimer = 0;
    this._tunnelCooldown = 0;
    this._caveVictoryAchieved = false;
  }

  init() {
    const w = this.world;
    w.mode = "cave";
    w._pvpDisabled = true;
    w._campaignMode = false;
    w.W = 2400;
    w.H = 2400;

    this._caveLevel = 1;
    this._caveDepth = 1;
    this._rareItemsCollected = 0;
    this._caveMonstersKilled = 0;
    this._caveScore = 0;
    this._caveActive = true;
    this.world._sendWS?.({ type: "pve_run_start", mode: "cave" }); // ⏱️ بداية الجولة بساعة الخادم
    this._caveVictoryAchieved = false;
    this._exploredRooms = new Set(["entrance"]);
    this._currentRoom = "entrance";
    this._relics = new RelicBag(4);
    this._lootGold = 0;
    this.powers = createRunPowers(); // 🎴 قوى هذه الرحلة

    w.leader.x = w.W / 2;
    w.leader.y = w.H - 200;
    w.leader.hp = w.leader.maxHp;
    w.leader.path = null;

    w.monsters = [];
    w.drops = [];
    w.treasureChests = [];
    w.armyUnits = [];
    w.initArmyUnits(8);

    this._generateCaveTerrain();
    this._spawnCaveMonsters();
    this._placeCaveTreasures();
    this._createCaveExit();
    this._floorTotal = w.monsters.length;
    this._applyDepthLight();
    showModeBanner("🕯️ الكهف", "طهّر كل طابق لتنزل أعمق · جوهرة نادرة تفتح بوابة الخروج", "purple", 2800);
  }

  /** 🔦 كلما نزلت أعمق ضاق ضوء الشعلة واشتد الظلام */
  _applyDepthLight() {
    this._torchRadius = Math.max(72, 130 - (this._caveDepth - 1) * 6);
    this._darknessAlpha = Math.min(0.88, 0.55 + this._caveDepth * 0.03);
  }

  _generateCaveTerrain() {
    const w = this.world;
    this._lavaPools = [];
    this._caveEntrances = [];
    this._tunnelLinks = [];

    // برك حمم
    for (let i = 0; i < 6; i++) {
      this._lavaPools.push({
        x: 200 + Math.random() * (w.W - 400),
        y: 200 + Math.random() * (w.H - 400),
        radius: 30 + Math.random() * 60,
        pulse: Math.random() * Math.PI * 2
      });
    }

    // أنفاق (warp points)
    const tunnelPairs = [
      [{ x: 300, y: 300 }, { x: w.W - 300, y: w.H - 300 }],
      [{ x: w.W - 200, y: 400 }, { x: 400, y: w.H - 400 }],
      [{ x: w.W / 2, y: 200 }, { x: w.W / 2, y: w.H - 200 }],
    ];
    for (const [a, b] of tunnelPairs) {
      this._tunnelLinks.push({ entrance: a, exit: b });
      this._caveEntrances.push(a);
    }
  }

  _depthToughness() {
    return depthStrength(this._caveDepth);
  }

  _spawnCaveMonsters() {
    const w = this.world;
    const count = 10 + this._caveDepth * 3;
    for (let i = 0; i < count; i++) {
      let x, y;
      do {
        x = 100 + Math.random() * (w.W - 200);
        y = 100 + Math.random() * (w.H - 200);
      } while (this._isNearLava(x, y) || this._isNearEntrance(x, y));
      const enemyDef = this._caveEnemies[Math.floor(Math.random() * (this._caveEnemies.length - 1))]; // exclude boss from random
      const scaled = calculateEnemyPower(enemyDef, this._caveDepth * 5);
      const monster = w.createMonster(i, x, y, enemyDef);
      // 🐺 صحة العمق أو عدة ضربات من البطل، أيهما أكبر. كانت صحة العمق وحدها فيموت كل
      // وحش من أول ضربة في كل الطوابق
      monster.hp = monster.maxHp = Math.max(scaled.hp, Math.round(monster.maxHp * 0.7 * this._depthToughness()));
      monster.damage = Math.min(scaled.damage, Math.ceil(hitBasis(w) * 0.07 * this._depthToughness())); // الوحش يعيش أطول، فضربته لها سقف
      monster.rewardMoney = scaled.reward.cash;
      monster.rewardGold = scaled.reward.gold;
      monster._caveMonster = true;
      monster._glowColor = enemyDef.color;
      w.monsters.push(monster);
    }
    // Boss في العمق — مضمون الظهور في العمق الأخير (10) كـ"حارس الكهف الأخير"
    const isFinalDepth = this._caveDepth >= 10;
    if (isFinalDepth || (this._caveDepth >= 2 && Math.random() < 0.3 + this._caveDepth * 0.05)) {
      const bossDef = this._caveEnemies[this._caveEnemies.length - 1];
      const scaled = calculateEnemyPower(bossDef, this._caveDepth * (isFinalDepth ? 10 : 7));
      const boss = w.createMonster('cave_boss', w.W / 2 + 200, w.H / 2, bossDef);
      boss.hp = boss.maxHp = Math.max(scaled.hp, Math.round(boss.maxHp / 22 * (isFinalDepth ? 22 : 12) * this._depthToughness()));
      boss.damage = Math.min(scaled.damage, Math.ceil(hitBasis(w) * 0.15 * this._depthToughness()));
      boss.rewardMoney = scaled.reward.cash * (isFinalDepth ? 6 : 3);
      boss.rewardGold = scaled.reward.gold * (isFinalDepth ? 6 : 3);
      boss.isBoss = true;
      boss._caveFinalBoss = isFinalDepth;
      boss.radius = bossDef.radius * (isFinalDepth ? 1.6 : 1.2);
      boss._caveMonster = true;
      boss._glowColor = bossDef.color;
      // 🔦 حارس الكهف الأخير يرى في الظلام دائماً — لا يمكن التسلل منه
      boss._aggressiveRange = isFinalDepth ? 400 : undefined;
      w.monsters.push(boss);
      w.worldFx.push({
        x: boss.x, y: boss.y - 20,
        text: isFinalDepth ? `🏆 حارس الكهف الأخير — ${bossDef.name} يظهر!` : `🔥 ${bossDef.name} يظهر!`,
        color: "#e74c3c", life: 3, maxLife: 3
      });
    }
  }

  /** الخادم قرر أن الصندوق يحوي جوهرة نادرة */
  onRareChest(_pos) {
    this._rareItemsCollected++;
    this.world._reportModeStats?.("cave", { depth: this._caveDepth, rare: this._rareItemsCollected });
    this._announceRare();
  }

  _placeCaveTreasures() {
    const w = this.world;
    // صناديق كنز كهفية
    for (let i = 0; i < 3 + this._caveDepth; i++) {
      let x, y;
      do {
        x = 150 + Math.random() * (w.W - 300);
        y = 150 + Math.random() * (w.H - 300);
      } while (this._isNearLava(x, y));
      w.treasureChests.push({
        x, y,
        opened: false,
        respawnTimer: 60,
        reward: {
          artifacts: Math.floor((1 + Math.random() * 4) * this._caveDepth),
          cash: Math.floor((80 + Math.random() * 200) * this._caveDepth),
          gold: Math.floor((20 + Math.random() * 60) * this._caveDepth),
          desertGem: Math.random() < 0.1 * this._caveDepth ? 1 : 0,
          rareItem: Math.random() < 0.05 ? true : false,
        }
      });
    }
  }

  _createCaveExit() {
    this._caveExit = { x: this.world.W / 2, y: this.world.H - 100 };
  }

  _isNearLava(x, y) {
    for (const p of this._lavaPools) {
      if (Math.hypot(p.x - x, p.y - y) < p.radius + 50) return true;
    }
    return false;
  }

  _isNearEntrance(x, y) {
    for (const e of this._tunnelLinks) {
      if (Math.hypot(e.entrance.x - x, e.entrance.y - y) < 80) return true;
      if (Math.hypot(e.exit.x - x, e.exit.y - y) < 80) return true;
    }
    if (this._caveExit && Math.hypot(this._caveExit.x - x, this._caveExit.y - y) < 80) return true;
    return false;
  }

  update(dt) {
    if (!this._caveActive) return;
    const w = this.world;

    // الظلام يُضبط مع كل طابق في _applyDepthLight

    // نبض برك الحمم
    for (const p of this._lavaPools) {
      p.pulse += dt * 2;
    }

    // 🔦 رؤية حقيقية: الوحوش خارج نطاق ضوء الشعلة "نائمة" ولا تلاحظ اللاعب
    // إلا بعد أن يكشفها الضوء عند الاقتراب — هذا ما يجعل الكهف مختلفاً فعلياً
    // عن باقي الأنماط (لم يكن الظلام السابق سوى تأثير بصري بلا أثر على اللعب)
    const visionRadius = this._torchRadius * 1.4;
    for (const m of w.monsters) {
      if (!m.alive || m._caveFinalBoss) continue; // حارس الكهف الأخير يرى دوماً بلا حاجة للشعلة
      const dist = Math.hypot(m.x - w.leader.x, m.y - w.leader.y);
      m._aggressiveRange = dist <= visionRadius ? 260 : 1;
    }

    // 🏺 التقاط الآثار بالمرور فوقها
    const loot = this._relics?.update(w.leader);
    if (loot?.picked) globalThis.window?._audio?.playSound?.("collect");
    if (loot?.picked) w.worldFx.push({ x: w.leader.x, y: w.leader.y - 34, text: `${loot.picked.icon} ${loot.picked.name} +${loot.picked.value}`, color: "#c39bff", life: 1.2, maxLife: 1.2 });

    // فحص tunnels
    for (const link of this._tunnelLinks) {
      const dist = Math.hypot(w.leader.x - link.entrance.x, w.leader.y - link.entrance.y);
      if (dist < 40) {
        if (!this._tunnelCooldown || this._tunnelCooldown <= 0) {
          w.leader.x = link.exit.x;
          w.leader.y = link.exit.y;
          w.leader.path = null;
          w.worldFx.push({
            x: w.leader.x, y: w.leader.y - 20,
            text: "🕳️ نفق سري!",
            color: "#9b59b6", life: 1.5, maxLife: 1.5
          });
          this._tunnelCooldown = 2;
        }
      }
    }
    this._tunnelCooldown = (this._tunnelCooldown || 0) - dt;

    // ضرر برك الحمم (والتحذير عند الاقتراب يظهر كتوهج على حواف الشاشة)
    this._nearLava = false;
    for (const p of this._lavaPools) {
      const dist = Math.hypot(w.leader.x - p.x, w.leader.y - p.y);
      if (dist < p.radius + 60) this._nearLava = true;
      if (dist < p.radius) {
        w.damageHero(8 * dt);
        w._lastHitBy = { name: "الحمم البركانية", icon: "🌋", isPlayer: false };
        if (Math.random() < 0.1) {
          w.worldFx.push({
            x: w.leader.x + (Math.random() - 0.5) * 20,
            y: w.leader.y + (Math.random() - 0.5) * 20,
            text: "🔥", color: "#ff6b35", life: 0.5, maxLife: 0.5
          });
        }
      }
    }

    // 🎁 صناديق الكهف: تُفتح مرة واحدة (لا تعود كل 90ث كما في العالم المفتوح،
    // فكان الكهف مزرعة كنوز لا تنتهي)، والصندوق النادر يمنح جوهرة نادرة فعلًا
    // (كانت علامة rareItem تُولَّد ولا يقرؤها أحد)
    for (const c of w.treasureChests) {
      if (!c.opened || c._caveCounted) continue;
      c._caveCounted = true;
      c.respawnTimer = Infinity;
    }

    // فحص الخروج من الكهف: يكفي جوهرة نادرة واحدة أو هزيمة الحارس الأخير
    // (كان الخروج يحتاج جوهرة فقط، فمن هزم الحارس بلا جوهرة يعلق في الكهف)
    if (this._caveExit) {
      const dist = Math.hypot(w.leader.x - this._caveExit.x, w.leader.y - this._caveExit.y);
      const canLeave = this._rareItemsCollected > 0 || this._caveVictoryAchieved;
      if (dist < EXIT_RADIUS && canLeave) {
        this._exitCave();
      } else if (dist < EXIT_RADIUS + 20 && (this._exitHintCooldown || 0) <= 0) {
        this._exitHintCooldown = 3;
        w.worldFx.push({ x: w.leader.x, y: w.leader.y - 30, text: "🔒 المخرج مغلق: اجمع جوهرة نادرة 💎 أو اهزم حارس الطابق الأخير", color: "#f39c12", life: 2.5, maxLife: 2.5 });
      }
    }
    this._exitHintCooldown = (this._exitHintCooldown || 0) - dt;

    // فحص timer للانتقال للعمق التالي
    if (tickPowerPick(this, dt)) return; // النزول ينتظر اختيارك
    if (this._goDeeperTimer > 0) {
      this._goDeeperTimer -= dt;
      if (this._goDeeperTimer <= 0 && this._caveActive && this._caveDepth < 10) {
        const alive = w.monsters.filter(m => m.alive !== false).length;
        // 🎴 قوة من ثلاث، ثم النزول
        if (alive === 0 && !openPowerPick(this, { title: `طهّرت الطابق ${this._caveDepth}`, onDone: () => this._goDeeper() })) this._goDeeper();
        this._goDeeperTimer = 0;
      }
    }

    // glow للوحوش الكهفية عند الرسم (سيتم رسمه في drawUI)
  }

  onMonsterKilled(monster) {
    if (!monster._caveMonster) return;
    const w = this.world;
    this._caveMonstersKilled++;
    this._caveScore += 10 + this._caveDepth * 5;
    // 🏺 الأعمق يُسقط آثارًا أثمن
    this._relics?.maybeDrop(monster.x, monster.y, 0.35, 1 + (this._caveDepth - 1) * 0.25);

    // 🏆 هزيمة حارس الكهف الأخير = شرط فوز حقيقي وواضح
    if (monster._caveFinalBoss) {
      this._caveVictoryAchieved = true;
      if (w.engine) w.engine.shake(12, 0.4);
      showModeBanner("🏆 سقط حارس الكهف!", "اخرج من البوابة 🚪 لمكافأة مضاعفة", "gold", 3000);
    }

    // كنز نادر من وحوش الكهف
    if (Math.random() < 0.15) {
      this._rareItemsCollected++;
      this._announceRare();
    }
    // التقدم للعمق التالي عند قتل كل الوحوش
    // نستخدم timer بدلاً من setTimeout لضمان الدقة
    // القتيل نفسه ما زال alive هنا (damageMonster يُطفئه بعد هذا النداء): كان يعدّ نفسه
    // فلا يُفتح الطابق التالي أبدًا
    const aliveMonsters = w.monsters.filter(m => m !== monster && m.alive !== false).length;
    if (aliveMonsters === 0 && this._caveActive && this._caveDepth < 10) {
      this._goDeeperTimer = 1.5; // 1.5 ثانية تأخير
    }
  }

  _announceRare() {
    const first = this._rareItemsCollected === 1;
    showModeBanner(`💎 جوهرة نادرة (${this._rareItemsCollected})`, first ? "بوابة الخروج 🚪 فُتحت — أو انزل أعمق لمكافأة أكبر" : "تخسرها كلها إن سقطت قبل الخروج", "purple", 2200);
  }

  _goDeeper() {
    this._caveDepth++;
    const w = this.world;
    w.leader.x = w.W / 2;
    w.leader.y = w.H - 200;
    healSquad(w, 1); // الطابق الجديد: دم كامل للبطل ولمن بقي من جنوده
    w.monsters = [];
    w.drops = [];
    // كنوز جديدة لكل عمق (كانت صناديق العمق الأول وحدها طوال الرحلة)
    w.treasureChests = w.treasureChests.filter(c => !c.opened);
    if (this._relics) this._relics.ground = []; // ما تُرك على الأرض يبقى في الطابق السابق
    this._placeCaveTreasures();
    w._reportModeStats?.("cave", { depth: this._caveDepth, rare: this._rareItemsCollected });
    this._applyDepthLight();
    this._spawnCaveMonsters();
    this._floorTotal = w.monsters.length;
    if (this._caveDepth >= MAX_DEPTH) showModeBanner("🐉 الطابق الأخير", "حارس الكهف ينتظرك… ويرى في الظلام", "red", 3000);
    else showModeBanner(`⬇️ العمق ${this._caveDepth}`, "الظلام أشد… والوحوش أقوى", "purple", 2200);
  }

  /** 🪙 ذهب التقطته: لا يُحسب إلا عند الخروج من البوابة */
  carryLoot(gold) {
    const got = Math.round(gold * powerGoldMult(this.world));
    this._lootGold = (this._lootGold || 0) + got;
    return `🪙 +${got}`;
  }

  pouchLabel() { return `🪙 ${this._lootGold || 0}`; }

  _exitCave() {
    if (!this._caveActive) return;
    closePowerPick(this);
    const w = this.world;
    const prevBest = this.progress?.get("cave")?.bestDepth || 0;
    this._recordRun();
    const newRecord = this._caveDepth > prevBest && prevBest > 0;
    const relics = this._relics ? this._relics.cashOut() : { value: 0, count: 0 };
    let bonus = Math.floor(this._caveScore * 0.2 + this._rareItemsCollected * 50 + this._caveDepth * 30 + relics.value);
    if (this._caveVictoryAchieved) bonus *= 2; // مضاعفة المكافأة لمن هزم حارس الكهف الأخير
    bonus += this._lootGold;
    const xpGain = Math.floor(this._caveScore * 0.3);

    // 🛡️ المكافأة تُطلب من الخادم (حد أقصى يومي + فحص معقولية depth/rareItems)
    // بدل تطبيقها محلياً مباشرة — انظر server/logic/pveModeRewards.js
    if (w._sendWS) {
      w._sendWS({
        type: "pve_claim_reward", mode: "cave",
        payload: { gold: bonus, xp: xpGain, depth: this._caveDepth, rareItems: this._rareItemsCollected },
      });
    }

    w.worldFx.push({
      x: w.leader.x, y: w.leader.y - 30,
      text: this._caveVictoryAchieved
        ? `🏆 انتصار! خرجت منتصراً بمكافأة مضاعفة: ${bonus} 🪙 | جوهرات نادرة: ${this._rareItemsCollected} 💎 (بانتظار تأكيد الخادم)`
        : `🚪 خرجت من الكهف! مكافأة: ${bonus} 🪙 | جوهرات نادرة: ${this._rareItemsCollected} 💎 (بانتظار تأكيد الخادم)`,
      color: "#FFD700", life: 3, maxLife: 3
    });
    if (typeof document !== "undefined") {
      showModeEndScreen(w, {
        won: true,
        mode: "cave",
        title: this._caveVictoryAchieved ? "هزمت حارس الكهف الأخير · المكافأة ×2" : "خرجت من الكهف بغنائمك",
        sub: newRecord ? "🎉 رقم قياسي جديد!" : `أعمق طابق لك: ${Math.max(prevBest, this._caveDepth)}`,
        powers: powerSummary(this),
        stats: [
          { label: "أقصى عمق", value: this._caveDepth },
          { label: "القتلى", value: this._caveMonstersKilled },
        ],
        rewards: [
          { img: RES_IMG.gold, icon: "🪙", n: bonus, label: "ذهب", rarity: "gold" },
          { img: RES_IMG.rare, icon: "💎", n: this._rareItemsCollected, label: "جوهرات نادرة", rarity: "epic" },
          { img: RES_IMG.relics, icon: "🏺", n: relics.count, label: "آثار", rarity: "rare" },
          { img: RES_IMG.xp, icon: "📜", n: xpGain, label: "خبرة", rarity: "rare" },
        ],
      });
    }
    this._caveActive = false;
    w.sessionStats.coinsEarned += bonus;
  }

  /** 🛡️ عقوبة الموت: تُفقد الجوهرات النادرة المحمولة (غير المسلَّمة بعد) — مثل عقوبة الذهب المحمول في نمط الاستخراج */
  onWipe() {
    const w = this.world;
    if (!this._caveActive) return true;
    closePowerPick(this);
    // 💀 الموت في الكهف ينهي الجولة: تضيع الآثار والجوهرات المحمولة (لم تخرج بها)
    const relicValue = this._relics?.value || 0;
    const lostRelics = this._relics?.loseAll() || 0;
    const lostRare = this._rareItemsCollected;
    this._rareItemsCollected = 0;
    this._caveActive = false;
    const prevBest = this.progress?.get("cave")?.bestDepth || 0;
    this._recordRun?.();
    const hit = w._lastHitBy;
    showModeEndScreen(w, {
      won: false,
      mode: "cave",
      title: `سقطت في الطابق ${this._caveDepth}`,
      sub: `أعمق طابق لك: ${Math.max(prevBest, this._caveDepth)} · الغنائم لا تُحسب إلا عند البوابة`,
      killer: { name: hit?.name || "ظلام الكهف", icon: hit?.icon, isPlayer: !!hit?.isPlayer },
      powers: powerSummary(this),
      stats: [
        { label: "أقصى عمق", value: this._caveDepth },
        { label: "القتلى", value: this._caveMonstersKilled },
      ],
      lost: [
        { img: RES_IMG.gold, icon: "🪙", n: this._lootGold, label: "ذهب محمول", rarity: "gold" },
        { img: RES_IMG.rare, icon: "💎", n: lostRare, label: "جوهرات نادرة", rarity: "epic" },
        { img: RES_IMG.relics, icon: "🏺", n: lostRelics, label: `آثار (${relicValue} 🪙)`, rarity: "rare" },
      ],
    });
    return true;
  }

  drawBackground(ctx) {
    const w = this.world;
    // 🪨 أرضية دهاليز صخرية مجسمة
    ctx.fillStyle = "#262330";
    ctx.fillRect(0, 0, w.W, w.H);
    // 🪨 البلورات والصواعد والفطر صارت عناصر بعمقها (js/map-scenery.js)
    const painted = w._fillGround?.(ctx, "cave");

    // بلاطات حجرية أرضية وتصدعات الكهف (فقط إن لم تُحمَّل الأرضية المرسومة)
    ctx.save();
    ctx.strokeStyle = "rgba(70, 60, 85, 0.4)";
    ctx.lineWidth = 1.5;
    const step = painted ? Infinity : 120;
    for (let x = 0; x < w.W; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, w.H);
      ctx.stroke();
    }
    for (let y = 0; y < w.H; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w.W, y);
      ctx.stroke();
    }
    ctx.restore();

    // برك الحمم
    for (const p of this._lavaPools) {
      const glow = 0.6 + Math.sin(p.pulse) * 0.3;
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
      grad.addColorStop(0, `rgba(255, 107, 53, ${glow})`);
      grad.addColorStop(0.5, `rgba(192, 57, 43, ${glow * 0.7})`);
      grad.addColorStop(1, `rgba(26, 26, 46, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();

      // قلب الحمم: فقاعات متحركة من رسومات صاحب المشروع، وإلا دائرة متوهجة
      if (!drawLavaArt(ctx, p.x, p.y, p.radius)) {
        ctx.fillStyle = `rgba(255, 165, 0, ${0.3 + Math.sin(p.pulse * 1.5) * 0.2})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // نقاط الأنفاق
    for (const link of this._tunnelLinks) {
      // 🕳️ فتحة نفق مرسومة عند المدخل والمخرج
      if (drawTunnelArt(ctx, link.entrance.x, link.entrance.y)) {
        drawTunnelArt(ctx, link.exit.x, link.exit.y);
        continue;
      }
      ctx.fillStyle = "rgba(155, 89, 182, 0.4)";
      ctx.beginPath();
      ctx.arc(link.entrance.x, link.entrance.y, 25, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(155, 89, 182, 0.6)";
      ctx.font = "18px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("🕳️", link.entrance.x, link.entrance.y + 6);
    }
  }

  drawDarkness(ctx) {
    // ظلام حول اللاعب
    const w = this.world;
    const grad = ctx.createRadialGradient(
      w.leader.x, w.leader.y, this._torchRadius,
      w.leader.x, w.leader.y, this._torchRadius * 2.5
    );
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, `rgba(0,0,0,${this._darknessAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w.W, w.H);
    // 🚪 بوابة الخروج فوق الظلام: تُرى من بعيد، مغلقة أو مفتوحة
    if (this._caveActive && this._caveExit) {
      const open = this._rareItemsCollected > 0 || this._caveVictoryAchieved;
      const d = w.leader ? Math.hypot(w.leader.x - this._caveExit.x, w.leader.y - this._caveExit.y) : Infinity;
      drawCaveExitGate(ctx, this._caveExit, { open, near: d < 160 });
    }
  }

  /** 🎮 بطاقة الكهف (DOM) + سهم نحو البوابة إن فُتحت ونحو أقرب صندوق لم يُفتح */
  drawUI(ctx, cam) {
    const w = this.world;
    const alive = w.monsters.filter(m => m.alive !== false).length;
    const total = Math.max(1, this._floorTotal || alive || 1);
    const canLeave = this._rareItemsCollected > 0 || this._caveVictoryAchieved;
    const finalFloor = this._caveDepth >= MAX_DEPTH;
    let objective;
    if (!this._caveActive) objective = "انتهت الرحلة";
    else if (this._caveVictoryAchieved) objective = "🏆 اخرج من البوابة 🚪 لمكافأة مضاعفة";
    else if (this.powers?.offer) objective = "✨ اختر قوتك";
    else if (this._goDeeperTimer > 0) objective = "⬇️ النزول للطابق التالي…";
    else if (alive > 0) objective = `${finalFloor ? "🐉 اهزم الحارس" : "طهّر الطابق"}: ${alive} متبقٍ${canLeave ? " · أو اخرج 🚪" : ""}`;
    else objective = finalFloor ? "اخرج من البوابة 🚪" : "⬇️ انزل أعمق";
    const chips = [
      { icon: "💎", text: this._rareItemsCollected, hot: this._rareItemsCollected > 0 },
      { icon: "⚔️", text: this._caveMonstersKilled },
      { icon: "🏆", text: this._caveScore },
    ];
    if (this._caveVictoryAchieved) chips.push({ icon: "✖️2", text: "مكافأة", hot: true });
    const hpRatio = w.leader?.maxHp ? w.leader.hp / w.leader.maxHp : 1;
    updateModeHud({
      bigLabel: "العمق",
      big: `${this._caveDepth}/${MAX_DEPTH}`,
      objective,
      progress: 1 - alive / total,
      chips,
      alert: hpRatio < 0.3 ? "danger" : this._nearLava ? "warn" : "none",
    });
    if (this._relics && w.leader) {
      const seeR = this._torchRadius * 1.8;
      this._relics.draw(ctx, cam, (x, y) => Math.hypot(x - w.leader.x, y - w.leader.y) < seeR);
      renderLootBar(this._relics, {
        label: "تُحسب عند الخروج 🚪",
        onDrop: (i) => this._relics.dropSlot(i, w.leader),
        onSwap: () => this._relics.acceptSwap(w.leader),
      });
    }
    if (!this._caveActive || !w.leader) return;
    // 🚪 السهم نحو المخرج دائمًا: أخضر إن فُتح، رمادي بقفل إن بقي مغلقًا
    if (this._caveExit) {
      drawPointer(ctx, cam, w.leader, this._caveExit, canLeave
        ? { icon: "🚪", color: "#2ecc71", radius: 84, minDist: 260 }
        : { icon: "🔒", color: "#9a8f86", radius: 84, minDist: 260 });
    }
    // 📦 أقرب صندوق مغلق — الظلام يخفيه، فالسهم دليل الاستكشاف
    let best = null;
    let bestD = Infinity;
    for (const c of w.treasureChests || []) {
      if (c.opened) continue;
      const d = Math.hypot(c.x - w.leader.x, c.y - w.leader.y);
      if (d < bestD) { bestD = d; best = c; }
    }
    if (best) drawPointer(ctx, cam, w.leader, best, { icon: "📦", color: "#c39bff", radius: 58, minDist: 150 });
  }

  exit() {
    const w = this.world;
    w.mode = "campaign";
    w._pvpDisabled = false;
    w.monsters = [];
    w.drops = [];
    w.treasureChests = [];
    if (this._caveActive) this._recordRun();
    closePowerPick(this);
    this._caveActive = false;
  }

  _recordRun() {
    if (this._runRecorded) return;
    this._runRecorded = true;
    this.world._reportModeStats?.("cave", { depth: this._caveDepth, rare: this._rareItemsCollected }, true);
  }

  /** حفظ تقدم نمط الكهف */
  getSaveData() {
    return {
      modeName: this.modeName,
      caveLevel: this._caveLevel,
      caveDepth: this._caveDepth,
      rareItemsCollected: this._rareItemsCollected,
      caveMonstersKilled: this._caveMonstersKilled,
      caveScore: this._caveScore,
    };
  }

  /** استعادة تقدم نمط الكهف */
  loadState(data) {
    if (!data) return;
    this._caveLevel = data.caveLevel || 1;
    this._caveDepth = data.caveDepth || 1;
    this._rareItemsCollected = data.rareItemsCollected || 0;
    this._caveMonstersKilled = data.caveMonstersKilled || 0;
    this._caveScore = data.caveScore || 0;
  }
}

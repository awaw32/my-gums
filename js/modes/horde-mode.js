import { showModeEndScreen, RES_IMG } from "../ui/mode-end-screen.js";
import { updateModeHud, showModeBanner, formatClock, drawPointer } from "../ui/mode-hud.js";
import { requestCoopJoin, isCoop, onCoopState, tickCoop, onCoopKill, interceptCoopDeath, coopHud } from "./horde-coop.js";
import { healSquad } from "../vitals.js";
import { createRunPowers, powerGoldMult, waveStrength } from "./run-powers.js";
import { openPowerPick, tickPowerPick, closePowerPick, powerSummary, PICK_DELAY_S } from "../ui/power-pick.js";

/** 🔥 الكومبو: كل قتلة خلال هذه المدة من السابقة ترفع العدّاد، وكل درجة تزيد نقاط القتلة 5% */
const COMBO_WINDOW = 2.5;
const COMBO_MAX_STEPS = 20;
/** 👹 موجة زعيم كل 5 موجات */
const BOSS_EVERY = 5;

export class HordeMode {
  constructor(world) {
    this.world = world;
    this.modeName = "horde";
    this._wave = 0;
    this._hordeKills = 0;
    this._survivalTime = 0;
    this._monstersAlive = 0;
    this._maxMonsters = 60;
    this._spawnTimer = 0;
    this._spawnInterval = 8;
    this._hordeActive = false;
    this._hordeOver = false;
    this._hordeScore = 0;
    this._initialCount = 8;
    this._hordeAggroRange = 3000; // الموجة كلها تهجم من أي مكان (مثل الحشد التعاوني في الخادم)
    this._waveDelayTimer = 0;
    this._waveDelayDuration = 3; // استراحة قصيرة بين الموجات (عدّ تنازلي ظاهر)
    this._maxWave = 20; // 20 موجة للفوز (توازن أفضل)
    this._totalSpawned = 0;
    this._waveSpawned = 0;
    this._waveKills = 0;
    this._combo = 0;
    this._comboTimer = 0;
    this._bestCombo = 0;
    this._boss = null;
  }

  init() {
    const w = this.world;
    w.mode = "horde";
    w._pvpDisabled = true; // 🛡️ متسق مع باقي الأنماط الخاصة — لا مقاطعة PvP أثناء التركيز على الموجات
    w._campaignMode = false;
    w.W = 2400;
    w.H = 2400;

    this._wave = 0;
    this._hordeKills = 0;
    this._survivalTime = 0;
    this._monstersAlive = 0;
    this._spawnTimer = 0;
    this._hordeActive = true;
    this.world._sendWS?.({ type: "pve_run_start", mode: "horde" }); // ⏱️ بداية الجولة بساعة الخادم
    this._runRecorded = false;
    requestCoopJoin(this); // 🌊🤝 إن كان في حزب: موجات مشتركة مع رفاقه
    this._hordeOver = false;
    this._hordeScore = 0;
    this._lootGold = 0;
    this._combo = 0;
    this._comboTimer = 0;
    this._bestCombo = 0;
    this._boss = null;
    this.powers = createRunPowers(); // 🎴 قوى هذه الجولة
    this._pickTitle = null;

    w.leader.x = w.W / 2;
    w.leader.y = w.H / 2;
    w.leader.hp = w.leader.maxHp;
    w.leader.path = null;

    w.monsters = [];
    w.drops = [];
    w.treasureChests = [];
    w.armyUnits = [];
    w.initArmyUnits(8);

    this._spawnInitialHorde();
  }

  _spawnInitialHorde() {
    const w = this.world;
    for (let i = 0; i < this._initialCount; i++) {
      const m = this._spawnHordeMonster(i);
      w.monsters.push(m);
    }
    this._wave = 1;
    this._monstersAlive = this._initialCount;
    this._waveSpawned = this._initialCount;
    this._waveKills = 0;
    showModeBanner("🌊 الحشد", `اصمد ${this._maxWave} موجة · زعيم كل ${BOSS_EVERY} موجات`, "red", 2600);
  }

  _spawnHordeMonster(id) {
    const w = this.world;
    let x, y;
    const angle = Math.random() * Math.PI * 2;
    const dist = 400 + Math.random() * 300;
    x = w.leader.x + Math.cos(angle) * dist;
    y = w.leader.y + Math.sin(angle) * dist;
    x = Math.max(50, Math.min(w.W - 50, x));
    y = Math.max(50, Math.min(w.H - 50, y));

    const monster = w.createMonster(id, x, y);
    monster._hordeMode = true;
    monster._hordeScale = 1;
    monster._aggressiveRange = this._hordeAggroRange;
    monster.rewardMoney = 5 + this._wave * 2;
    monster.rewardGold = 2 + this._wave;
    monster.radius = Math.max(8, monster.radius * 0.85);
    const strength = waveStrength(this._wave || 1);
    monster.hp = monster.maxHp = Math.max(1, Math.floor(monster.hp * strength));
    monster.damage = Math.max(1, Math.round(monster.damage * strength));
    return monster;
  }

  update(dt) {
    if (!this._hordeActive || this._hordeOver) return;
    const w = this.world;

    this._survivalTime += dt;
    if (this._comboTimer > 0) {
      this._comboTimer -= dt;
      if (this._comboTimer <= 0) this._combo = 0;
    }

    // 🌊🤝 الحشد التعاوني: الموجات والنهاية بيد الخادم
    if (isCoop(this)) {
      this._monstersAlive = 0;
      for (const m of w.monsters) if (m.alive) this._monstersAlive++;
      tickPowerPick(this, dt);
      tickCoop(this, dt);
      return;
    }

    // تحديث حالة الوحوش العدوانية
    this._monstersAlive = 0;
    for (const m of w.monsters) {
      if (!m.alive) continue;
      this._monstersAlive++;
    }

    // تأخير بين الموجات (وقت للراحة وجمع الغنائم)
    if (this._waveDelayTimer > 0) {
      if (tickPowerPick(this, dt)) return; // الموجة تنتظر اختيارك
      this._waveDelayTimer -= dt;
      if (this._pickTitle && this._waveDelayTimer <= this._waveDelayDuration - PICK_DELAY_S) {
        const title = this._pickTitle;
        this._pickTitle = null;
        openPowerPick(this, { title });
      }
      if (this._waveDelayTimer <= 0) {
        this._nextWave();
      }
      return;
    }

    // فحص إذا انتهت الموجة (كل الوحوش ماتت)
    if (this._monstersAlive === 0 && this._wave < this._maxWave) {
      // بدء تأخير قبل الموجة التالية
      this._waveDelayTimer = this._waveDelayDuration;
      // 🩹 استراحة المحارب: 10% من الدم بين الموجات
      const heal = healSquad(w, 0.1);
      const nextIsBoss = (this._wave + 1) % BOSS_EVERY === 0;
      showModeBanner(`✅ الموجة ${this._wave} انتهت`, nextIsBoss ? "👹 استعد… الزعيم قادم!" : `+${heal} ❤️ استراحة قصيرة`, nextIsBoss ? "red" : "green", 2200);
      this._pickTitle = `انتهت الموجة ${this._wave} · استعدت ${heal} من دمك`;
      return;
    }

    // فوز — أكملنا كل الموجات
    if (this._wave >= this._maxWave && this._monstersAlive === 0) {
      this._endHorde(true);
      return;
    }

    // فحص الخسارة
    if (w.leader.hp <= 0 && !this._hordeOver) {
      this._endHorde(false);
    }
  }

  _nextWave() {
    const w = this.world;
    this._wave++;
    
    // حساب عدد الوحوش — يزيد تدريجياً
    const spawnCount = Math.min(
      this._initialCount + Math.floor(this._wave * 1.5),
      this._maxMonsters
    );
    
    const startIdx = w.monsters.length;
    for (let i = 0; i < spawnCount; i++) {
      const m = this._spawnHordeMonster(startIdx + i);
      w.monsters.push(m);
    }
    const isBossWave = this._wave % BOSS_EVERY === 0;
    if (isBossWave) w.monsters.push(this._spawnBoss(startIdx + spawnCount));
    this._monstersAlive = spawnCount + (isBossWave ? 1 : 0);
    this._waveSpawned = this._monstersAlive;
    this._waveKills = 0;
    this._totalSpawned += this._monstersAlive;
    w._reportModeStats?.("horde", { wave: this._wave, kills: this._hordeKills });
    
    // تأثير وصول الموجة
    if (this.world && this.world.engine) this.world.engine.shake(isBossWave ? 12 : 6, isBossWave ? 0.4 : 0.2);

    if (isBossWave) showModeBanner("👹 موجة الزعيم!", `الموجة ${this._wave} · ${spawnCount} وحش وزعيمهم`, "red", 2800);
    else if (this._wave === this._maxWave) showModeBanner("⚔️ الموجة الأخيرة!", "اصمد واربح الحشد", "red", 2600);
    else showModeBanner(`🌊 الموجة ${this._wave}`, `${spawnCount} وحش قادم`, "red", 1800);
  }

  /** زعيم الموجة: أضخم وأقوى بكثير، وقتله يشفي القائد ويعطي نقاطًا كبيرة.
   *  لا نضع isBoss: تلك علامة زعماء الحملة (غنائم محلية وفصول القصة) */
  _spawnBoss(id) {
    const boss = this._spawnHordeMonster(id);
    const tier = this._wave / BOSS_EVERY; // 1..4
    boss.hp = Math.floor(boss.hp * (4 + tier * 3));
    boss.maxHp = boss.hp;
    boss.damage = Math.floor(boss.damage * (1.4 + tier * 0.15));
    boss.radius = Math.round(boss.radius * 1.8);
    boss.rewardMoney *= 5;
    boss.rewardGold *= 5;
    boss.name = `👹 زعيم الموجة ${this._wave}`;
    boss._hordeBoss = true;
    boss._aggressiveRange = 2000;
    this._boss = boss;
    return boss;
  }

  onMonsterKilled(monster) {
    if (!this._hordeActive || this._hordeOver) return;
    const w = this.world;
    if (isCoop(this)) onCoopKill(this, monster);
    this._hordeKills++;
    this._waveKills++;
    // 🔥 الكومبو: القتل المتتابع يضاعف النقاط حتى ×2
    this._combo = this._comboTimer > 0 ? this._combo + 1 : 1;
    this._comboTimer = COMBO_WINDOW;
    this._bestCombo = Math.max(this._bestCombo, this._combo);
    const comboMult = 1 + Math.min(this._combo - 1, COMBO_MAX_STEPS) * 0.05;
    this._hordeScore += Math.round((10 + this._wave * 2) * comboMult);
    if (this._combo === 10 || this._combo === 20 || this._combo === 40) {
      showModeBanner(`🔥 كومبو ×${this._combo}`, `النقاط ×${comboMult.toFixed(2)}`, "gold", 1400);
    }
    if (monster._hordeBoss) {
      this._boss = null;
      this._hordeScore += 150 * (this._wave / BOSS_EVERY);
      const heal = healSquad(w, 0.3);
      if (w.engine) w.engine.shake(10, 0.35);
      showModeBanner("🏆 سقط الزعيم!", `+${heal} ❤️ ونقاط مضاعفة`, "gold", 2400);
    }

    // إزالة التضاعف الأسي — بدلاً من ذلك نضيف نقاط ومكافآت أكثر
    // الوحوش الجديدة تأتي فقط مع الموجة الجديدة

    // الخبرة لا تُمنح هنا: كل قتلة تزيد النقاط (10 + 2×الموجة)، ومكافأة النهاية
    // تطلب من الخادم نصف النقاط خبرةً — أي نفس (5 + الموجة) لكل قتلة. كان منحها
    // هنا أيضًا على العميل مباشرة يضاعف خبرة الحشد ويتجاوز سقف الخادم اليومي.
    
    if (this._hordeKills % 5 === 0) {
      w._reportModeStats?.("horde", { wave: this._wave, kills: this._hordeKills });
    }
  }

  /** 🪙 ذهب التقطته: يُضاف لمكافأة النهاية فوزًا أو خسارة */
  carryLoot(gold) {
    const got = Math.round(gold * powerGoldMult(this.world));
    this._lootGold = (this._lootGold || 0) + got;
    return `🪙 +${got}`;
  }

  pouchLabel() { return `🪙 ${this._lootGold || 0}`; }

  _endHorde(won = false) {
    if (this._hordeOver) return;
    this._hordeOver = true;
    this._hordeActive = false;
    closePowerPick(this);
    const w = this.world;
    const prevBest = this.progress?.get("horde")?.bestWave || 0;
    this._recordRun();
    const newRecord = this._wave > prevBest && prevBest > 0;

    let bonus;
    if (won) {
      bonus = Math.floor(this._hordeScore * 0.2 + this._wave * 30 + this._hordeKills * 10 + 500);
    } else {
      bonus = Math.floor(this._hordeScore * 0.1 + this._wave * 20 + this._hordeKills * 5);
    }
    bonus += this._lootGold;
    const xpGain = Math.floor(this._hordeScore * 0.5);

    // 🛡️ المكافأة تُطلب من الخادم (حد أقصى يومي + فحص معقولية wave/kills) بدل
    // تطبيقها محلياً مباشرة — انظر server/logic/pveModeRewards.js
    if (w._sendWS) {
      w._sendWS({
        type: "pve_claim_reward", mode: "horde",
        payload: { gold: bonus, xp: xpGain, wave: this._wave, kills: this._hordeKills },
      });
    }

    const resultMsg = won
      ? `🎉 انتصرت في الحشد! كل ${this._maxWave} موجة`
      : `💀 انتهت الحشد! وصلت للموجة ${this._wave}`;

    w.worldFx.push({
      x: w.leader.x, y: w.leader.y - 30,
      text: `${resultMsg} | ${this._hordeKills} قتلى | مكافأة ${bonus} 🪙 (بانتظار تأكيد الخادم)`,
      color: "#FFD700", life: 4, maxLife: 4
    });

    // 🏆 شاشة نتيجة مخصصة بدل الاعتماد على النص العائم فقط
    if (typeof document !== "undefined") {
      const hit = w._lastHitBy;
      showModeEndScreen(w, {
        won,
        mode: "horde",
        title: won ? `أكملت كل ${this._maxWave} موجة` : `صمدت حتى الموجة ${this._wave}`,
        sub: newRecord ? "🎉 رقم قياسي جديد!" : `أفضل موجة لك: ${Math.max(prevBest, this._wave)}`,
        killer: won ? null : { name: hit?.name || "الحشد", icon: hit?.icon, isPlayer: !!hit?.isPlayer },
        stats: [
          { label: "الموجة", value: `${this._wave}/${this._maxWave}` },
          { label: "القتلى", value: this._hordeKills },
          { label: "الصمود", value: formatClock(this._survivalTime) },
          { label: "أعلى كومبو", value: `×${this._bestCombo}` },
        ],
        powers: powerSummary(this),
        // الحشد يكافئ الصمود نفسه: ما جمعته يصلك فوزًا أو خسارة
        rewards: [
          { img: RES_IMG.gold, icon: "🪙", n: bonus, label: "ذهب", rarity: "gold" },
          { img: RES_IMG.xp, icon: "📜", n: xpGain, label: "خبرة", rarity: "rare" },
        ],
      });
    }
  }

  /** حالة غرفة الحشد التعاوني من الخادم */
  onCoopState(msg) { onCoopState(this, msg); }

  /** في الحشد التعاوني: السقوط حتى الموجة التالية بدل نهاية الجولة */
  interceptDeath() { return interceptCoopDeath(this); }

  /** @returns {boolean} true إن كانت شاشة النتيجة المخصصة عُرضت (لمنع ازدواج شاشة الهزيمة العامة) */
  onWipe() {
    this._endHorde(false);
    return true;
  }

  drawBackground(ctx) {
    const w = this.world;
    // 🏛️ أرضية ساحة معركة قديمة مجسمة (ألواح صخرية رملية)
    ctx.fillStyle = "#E5D2B0";
    ctx.fillRect(0, 0, w.W, w.H);
    // 🏛️ بلاط حلبة الأطلال؛ الأعمدة والمجامر والبوابات عناصر بعمقها (js/map-scenery.js)
    const painted = w._fillGround?.(ctx, "horde");

    // شبكة الألواح الحجرية الكبيرة (فقط إن لم تُحمَّل الأرضية المرسومة)
    const tileSize = painted ? Infinity : 160;
    ctx.save();
    ctx.strokeStyle = "rgba(180, 145, 95, 0.25)";
    ctx.lineWidth = 2;
    for (let x = 0; x < w.W; x += tileSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, w.H);
      ctx.stroke();
    }
    for (let y = 0; y < w.H; y += tileSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w.W, y);
      ctx.stroke();
    }

    // دائرة الحلبة المركزية (ختم الحلبة المرسوم يغني عنها)
    if (painted) { ctx.restore(); return; }
    const cx = w.W / 2;
    const cy = w.H / 2;
    ctx.strokeStyle = "rgba(185, 120, 60, 0.35)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 350, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 700, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** 🎮 بطاقة الحشد (DOM) + سهم نحو الزعيم إن ابتعد */
  drawUI(ctx, cam) {
    const w = this.world;
    if (isCoop(this) && !this._hordeOver) {
      const h = coopHud(this);
      updateModeHud({
        bigLabel: "موجة الفريق",
        big: `${this._wave}/${this._maxWave}`,
        objective: h.objective,
        progress: h.progress,
        chips: h.chips,
        alert: this._coopDown ? "danger" : h.boss ? "warn" : "none",
      });
      if (h.boss && w.leader) drawPointer(ctx, cam, w.leader, h.boss, { icon: "👹", color: "#ff4d3d", minDist: 260 });
      return;
    }
    const boss = this._boss && this._boss.alive !== false && this._boss.hp > 0 ? this._boss : null;
    let objective;
    let progress;
    if (this._hordeOver) {
      objective = "انتهت الجولة";
      progress = this._wave / this._maxWave;
    } else if (this.powers?.offer) {
      objective = "✨ اختر قوتك";
      progress = 1;
    } else if (this._waveDelayTimer > 0) {
      const nextIsBoss = (this._wave + 1) % BOSS_EVERY === 0;
      objective = `${nextIsBoss ? "👹 الزعيم" : "🌊 الموجة التالية"} بعد ${Math.ceil(this._waveDelayTimer)}ث`;
      progress = 1 - this._waveDelayTimer / this._waveDelayDuration;
    } else if (boss) {
      objective = `👹 اهزم الزعيم · ${Math.ceil((boss.hp / boss.maxHp) * 100)}%`;
      progress = boss.hp / boss.maxHp;
    } else {
      objective = `اقضِ على الموجة: ${this._monstersAlive} متبقٍ`;
      progress = this._waveSpawned > 0 ? 1 - this._monstersAlive / this._waveSpawned : 0;
    }
    const hpRatio = w.leader?.maxHp ? w.leader.hp / w.leader.maxHp : 1;
    const chips = [
      { icon: "⚔️", text: this._hordeKills },
      { icon: "⏱", text: formatClock(this._survivalTime) },
      { icon: "🏆", text: this._hordeScore },
    ];
    if (this._combo >= 3) chips.unshift({ icon: "🔥", text: `×${this._combo}`, hot: true });
    updateModeHud({
      bigLabel: "الموجة",
      big: `${this._wave}/${this._maxWave}`,
      objective,
      progress,
      chips,
      alert: hpRatio < 0.3 ? "danger" : this._monstersAlive > 30 || boss ? "warn" : "none",
    });
    if (boss && w.leader) drawPointer(ctx, cam, w.leader, boss, { icon: "👹", color: "#ff4d3d", minDist: 260 });
  }

  exit() {
    const w = this.world;
    if (this._coop) w._sendWS?.({ type: "coop_horde_leave" });
    closePowerPick(this);
    this._coop = null;
    w._coopMates = null;
    w.mode = "campaign";
    w._pvpDisabled = false;
    w.monsters = [];
    w.drops = [];
    w.treasureChests = [];
    if (this._hordeActive && this._wave > 0) this._recordRun();
    this._hordeActive = false;
    this._hordeOver = false;
  }

  _recordRun() {
    if (this._runRecorded) return;
    this._runRecorded = true;
    this.world._reportModeStats?.("horde", { wave: this._wave, kills: this._hordeKills }, true);
  }

  /** حفظ تقدم نمط الحشد */
  getSaveData() {
    return {
      modeName: this.modeName,
      wave: this._wave,
      hordeKills: this._hordeKills,
      survivalTime: this._survivalTime,
      hordeScore: this._hordeScore,
      totalSpawned: this._totalSpawned,
    };
  }

  /** استعادة تقدم نمط الحشد */
  loadState(data) {
    if (!data) return;
    this._wave = data.wave || 0;
    this._hordeKills = data.hordeKills || 0;
    this._survivalTime = data.survivalTime || 0;
    this._hordeScore = data.hordeScore || 0;
    this._totalSpawned = data.totalSpawned || 0;
  }
}

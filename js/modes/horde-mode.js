import { showModeResultScreen } from "../ui/context-menu.js";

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
    this._hordeAggroRange = 500;
    this._waveDelayTimer = 0;
    this._waveDelayDuration = 2; // ثانيتين بين الموجات
    this._maxWave = 20; // 20 موجة للفوز (توازن أفضل)
    this._totalSpawned = 0;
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
    this._hordeOver = false;
    this._hordeScore = 0;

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
    w.worldFx.push({
      x: w.leader.x, y: w.leader.y - 30,
      text: `🌊 الموجة ${this._wave}!`,
      color: "#ff6b6b", life: 2, maxLife: 2
    });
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
    // وحوش الموجات المتأخرة أقوى
    if (this._wave > 5) {
      const waveMult = 1 + (this._wave - 5) * 0.05;
      monster.hp = Math.floor(monster.hp * waveMult);
      monster.maxHp = monster.hp;
      monster.damage = Math.floor(monster.damage * waveMult);
    }
    return monster;
  }

  update(dt) {
    if (!this._hordeActive || this._hordeOver) return;
    const w = this.world;

    this._survivalTime += dt;

    // تحديث حالة الوحوش العدوانية
    this._monstersAlive = 0;
    for (const m of w.monsters) {
      if (!m.alive) continue;
      this._monstersAlive++;
    }

    // تأخير بين الموجات (وقت للراحة وجمع الغنائم)
    if (this._waveDelayTimer > 0) {
      this._waveDelayTimer -= dt;
      if (this._waveDelayTimer <= 0) {
        this._nextWave();
      }
      return;
    }

    // فحص إذا انتهت الموجة (كل الوحوش ماتت)
    if (this._monstersAlive === 0 && this._wave < this._maxWave) {
      // بدء تأخير قبل الموجة التالية
      this._waveDelayTimer = this._waveDelayDuration;
      w.worldFx.push({
        x: w.leader.x, y: w.leader.y - 30,
        text: `⏳ الموجة ${this._wave} اكتملت! الموجة التالية بعد ${this._waveDelayDuration}ث`,
        color: "#4cd964", life: 2, maxLife: 2
      });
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
    this._monstersAlive = spawnCount;
    this._totalSpawned += spawnCount;
    w._reportModeStats?.("horde", { wave: this._wave, kills: this._hordeKills });
    
    // تأثير وصول الموجة
    if (this.world && this.world.engine) this.world.engine.shake(6, 0.2);
    
    w.worldFx.push({
      x: w.leader.x, y: w.leader.y - 30,
      text: `🌊 الموجة ${this._wave}/${this._maxWave}! (${spawnCount} وحش)`,
      color: "#ff6b6b", life: 3, maxLife: 3
    });
  }

  onMonsterKilled(monster) {
    if (!this._hordeActive || this._hordeOver) return;
    const w = this.world;
    this._hordeKills++;
    this._hordeScore += 10 + this._wave * 2;

    // إزالة التضاعف الأسي — بدلاً من ذلك نضيف نقاط ومكافآت أكثر
    // الوحوش الجديدة تأتي فقط مع الموجة الجديدة

    // الخبرة لا تُمنح هنا: كل قتلة تزيد النقاط (10 + 2×الموجة)، ومكافأة النهاية
    // تطلب من الخادم نصف النقاط خبرةً — أي نفس (5 + الموجة) لكل قتلة. كان منحها
    // هنا أيضًا على العميل مباشرة يضاعف خبرة الحشد ويتجاوز سقف الخادم اليومي.
    
    // تأثير كومبو كل 5 قتلى
    if (this._hordeKills % 5 === 0) {
      w._reportModeStats?.("horde", { wave: this._wave, kills: this._hordeKills });
      w.worldFx.push({
        x: monster.x, y: monster.y - 30,
        text: `🔥 ${this._hordeKills} قتلى! كومبو!`,
        color: "#ff6b6b", life: 1.5, maxLife: 1.5
      });
    }
  }

  _endHorde(won = false) {
    if (this._hordeOver) return;
    this._hordeOver = true;
    this._hordeActive = false;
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
      showModeResultScreen(w, {
        won,
        icon: won ? "🏆" : "🌊",
        title: won ? `انتصرت! أكملت كل ${this._maxWave} موجة` : `انتهى الحشد عند الموجة ${this._wave}`,
        stats: [
          { label: "الموجة المُحقّقة", value: `${this._wave} / ${this._maxWave}` },
          { label: "عدد القتلى", value: this._hordeKills },
          { label: "وقت الصمود", value: `${Math.floor(this._survivalTime)} ث` },
          { label: newRecord ? "🎉 رقم قياسي جديد!" : "أفضل موجة لك", value: Math.max(prevBest, this._wave) },
        ],
        rewardLine: `+${bonus} 🪙`,
      });
    }
  }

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

    // شبكة الألواح الحجرية الكبيرة
    const tileSize = 160;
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

    // دائرة الحلبة المركزية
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

  drawUI(ctx) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = window.devicePixelRatio || 1;
    ctx.scale(dpr, dpr);
    const cw = ctx.canvas.width / dpr;
    // 🛡️ إزاحة رأسية بمقدار ارتفاع الشريط العلوي كي لا يُخفي الشريط أعلى اللوحة
    const oy = 62;

    // لوحة الحالة أعلى اليسار (بمنأى عن لوحة اللاعبين/الخريطة المصغّرة على اليمين)
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    const panelW = 200;
    const panelH = this._hordeActive ? 130 : 100;
    ctx.fillRect(8, 8 + oy, panelW, panelH);

    ctx.fillStyle = "#ff6b6b";
    ctx.font = "bold 14px Cairo, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`🌊 الموجة ${this._wave}/${this._maxWave}`, 14, 28 + oy);

    ctx.fillStyle = "#fdcb6e";
    ctx.font = "bold 12px Cairo, sans-serif";
    ctx.fillText(`⚔️ ${this._hordeKills} قتلى`, 14, 48 + oy);

    ctx.fillStyle = "#ff9ff3";
    ctx.fillText(`👹 ${this._monstersAlive} حي`, 14, 68 + oy);

    ctx.fillStyle = "#4cd964";
    const mins = Math.floor(this._survivalTime / 60);
    const secs = Math.floor(this._survivalTime % 60);
    ctx.fillText(`⏱ ${mins}:${secs.toString().padStart(2, '0')}`, 14, 88 + oy);

    // شريط تقدم الموجات
    if (this._hordeActive) {
      const waveProgress = this._wave / this._maxWave;
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(18, 94 + oy, panelW - 20, 4);
      ctx.fillStyle = "#ff6b6b";
      ctx.fillRect(18, 94 + oy, (panelW - 20) * Math.min(1, waveProgress), 4);

      // عدد الوحوش المتبقية في هذه الموجة
      ctx.fillStyle = "#fdcb6e";
      ctx.font = "bold 10px Cairo, sans-serif";
      if (this._waveDelayTimer > 0) {
        ctx.fillText(`⏳ الموجة التالية بعد ${Math.ceil(this._waveDelayTimer)}ث`, 14, 114 + oy);
      } else {
        ctx.fillText(`🏆 اكمال ${this._maxWave} موجة للفوز`, 14, 114 + oy);
      }
    }

    // شريط XP
    ctx.fillStyle = "#f39c12";
    ctx.font = "bold 10px Cairo, sans-serif";
    ctx.fillText(`🏆 ${this._hordeScore} نقطة`, 14, panelH + 24 + oy);

    // تحذير إذا عدد الوحوش كبير
    if (this._monstersAlive > 30) {
      ctx.fillStyle = "rgba(255,0,0,0.7)";
      ctx.font = "bold 16px Cairo, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`⚠️ ${this._monstersAlive} وحش!`, cw / 2, 60 + oy);
    }

    ctx.restore();
  }

  exit() {
    const w = this.world;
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

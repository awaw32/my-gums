import { showWipeScreen } from "./ui/context-menu.js";
import { interceptTeamDeath } from "./team-revive.js";

export function injectWipeHudMethods(WorldMap) {
  WorldMap.prototype.checkWipe = function () {
    if (this.mode === "battle_royale") return;
    if (this.leader.hp <= 0 && this._pvpDefeatShown) return;
    // 💚 مع فريقك في الخريطة: الموت يصبح «سقوطًا» ينتظر إنعاش حليف (js/team-revive.js)
    if (this.leader.hp <= 0 && interceptTeamDeath(this)) return;
    // ثم قواعد النمط نفسه (الحشد التعاوني: متفرج حتى الموجة التالية)
    if (this.leader.hp <= 0 && this._activeMode?.interceptDeath?.()) return;
    if (this.leader.hp <= 0) {
      this._wipeFlag = true;
    }
    if (this._wipeFlag) {
      this._wipeFlag = false;
      this.onWipe();
    }
  };

  WorldMap.prototype.onWipe = function () {
    this._invulnerableTimer = 3;
    // 🛡️ إذا كان النمط النشط ينهي "جولته" بالموت (مثل الحشد) ويعرض شاشة نتيجة خاصة به،
    // نتجنب ازدواج شاشة الهزيمة العامة فوقها. الأنماط الأخرى (كهف/استخراج) تستمر جولتها
    // بعد الموت فتبقى شاشة الهزيمة العامة مناسبة لها كما هي.
    let modeHandledScreen = false;
    if (this._activeMode && typeof this._activeMode.onWipe === 'function') {
      modeHandledScreen = this._activeMode.onWipe() === true;
    }
    this._cancelPvPAttack();
    this._pvpDefeatShown = false;
    const pvpModal = document.getElementById("pvp-defeat-modal");
    if (pvpModal) {
      pvpModal.classList.add("hidden");
      const returnBtn = document.getElementById("pvp-defeat-return-btn");
      if (returnBtn && returnBtn._pvpCountdown) { clearInterval(returnBtn._pvpCountdown); returnBtn._pvpCountdown = null; }
    }
    // 🧱 داخل أنماط الحرب لكل نمط عقوبة موته الخاصة (الاستخراج: الذهب المحمول،
    // الكهف: الجوهرات النادرة، الحشد: نهاية الجولة). عقوبة العالم المفتوح (خصم
    // النقد، وخصم الخادم 15% ذهب و50% ماء مع صندوق موت على الخريطة) لا تخصّها.
    const inWarMode = !!this._activeMode;
    const lost = inWarMode ? 0 : this.sessionStats.coinsEarned;
    const killed = this.sessionStats.kills;
    if (this.economy && lost > 0) {
      this.economy.addRaw("cash", -lost);
      this.economy.addXp(-Math.floor(killed * 5));
      if (this.netSync) this.netSync.sendPositionUpdate();
    }
    // 💀 خوف الخسارة — إذا مات اللاعب خارج الواحة، يُخصم -15% ذهب و-50% ماء
    // فعلياً على الخادم (سيرفر-موثوق)، وينشأ صندوق (death_crate) مكان الموت
    // يظهر للجميع 3 دقائق. لا يُطبَّق أي خصم هنا على العميل مباشرة — فقط إشعار.
    if (!inWarMode && !this.isInSafeZone(this.leader.x, this.leader.y)) {
      this._sendWS({ type: "player_died", x: this.leader.x, y: this.leader.y });
      if (this.store) this.store.set('notification', { text: "😱 سقطت أمتعتك! عد قبل 3 دقائق!", t: Date.now() });
    }
    this.sessionStats = { kills: 0, coinsEarned: 0, pvpWins: 0, upgradesToday: 0 };
    this.leader.hp = this.leader.maxHp;
    this.leader.x = this.W / 2;
    this.leader.y = this.H / 2;
    this.leader.path = null;
    this.initArmyUnits(8);
    if (!modeHandledScreen) this._showWipeScreen(lost, killed);
    if (this.store) this.store.set("notification", { text: inWarMode ? "💀 هُزمت!" : `💀 هُزمت! خسرت ${lost} 💵`, t: Date.now() });
    if (this._onWipe) this._onWipe(lost, killed);
  };

  WorldMap.prototype._showWipeScreen = function (lost, killed) {
    showWipeScreen(this, lost, killed);
  };

  WorldMap.prototype.drawArmyHUD = function (dt, ctx) {
    const total = 8;
    const alive = this.armyUnits.length;
    ctx.save();
    // إعادة تعيين التحويلات للرسم في شاشة الفضاء
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = window.devicePixelRatio || 1;
    ctx.scale(dpr, dpr);
    const cw = ctx.canvas.width / dpr;
    // شارة «الجنود» بطابع خشبي بدل مستطيل رمادي بلا معنى
    const label = `⚔️ الجنود ${alive}/${total}`;
    ctx.font = "800 12px Cairo, sans-serif";
    const w = Math.ceil(ctx.measureText(label).width) + 20;
    const x = cw - 10 - w, y = 10, h = 26, r = 13;
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    ctx.fillStyle = "rgba(40,22,8,0.82)";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = alive > 0 ? "rgba(255,201,60,0.8)" : "#ff4444";
    ctx.stroke();
    ctx.fillStyle = alive > 0 ? "#fff3d6" : "#ff8a80";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + w / 2, y + h / 2 + 1);
    ctx.restore();
  };

  // 🏜️ عند انخفاض العطش (<20) يظهر تغبيش خفيف على أطراف الشاشة (دوار من العطش)
  // بدل فلتر blur حقيقي (مكلف على أجهزة الجوال الضعيفة) — نستخدم تدرجاً شفافاً.
  WorldMap.prototype.drawDehydrationVignette = function (ctx) {
    if (!this.economy || this.economy.thirst >= 20) return;
    const intensity = 1 - this.economy.thirst / 20; // 0 عند 20، 1 عند 0
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = window.devicePixelRatio || 1;
    ctx.scale(dpr, dpr);
    const cw = ctx.canvas.width / dpr;
    const ch = ctx.canvas.height / dpr;
    const grad = ctx.createRadialGradient(cw / 2, ch / 2, ch * 0.25, cw / 2, ch / 2, ch * 0.7);
    grad.addColorStop(0, "rgba(120,80,20,0)");
    grad.addColorStop(1, `rgba(120,80,20,${0.55 * intensity})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  };

  /**
   * 🏜️ عاصفة رملية عالمية — تعتيم بني شفاف (رؤية -70%) فوق الشاشة بالكامل،
   * تختلف عن drawDehydrationVignette (تدرج شعاعي محلي حول اللاعب) بأنها تغطية
   * مسطحة كاملة الشاشة تعكس حالة عالمية يبثّها السيرفر لكل اللاعبين معاً.
   */
  WorldMap.prototype.drawSandstormOverlay = function (ctx) {
    if (!this._globalSandstormActive) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const dpr = window.devicePixelRatio || 1;
    ctx.scale(dpr, dpr);
    const cw = ctx.canvas.width / dpr;
    const ch = ctx.canvas.height / dpr;
    ctx.fillStyle = "rgba(120, 90, 40, 0.5)";
    ctx.fillRect(0, 0, cw, ch);
    ctx.restore();
  };

  WorldMap.prototype.drawPvPMenu = function (ctx, cam) {
    const target = this._pvpTarget;
    if (!target) return;
    const sx = target.x - cam.x;
    const sy = target.y - cam.y;
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(sx - 38, sy - 48, 76, 22);
    ctx.fillStyle = "#FFD700";
    ctx.font = "bold 9px Cairo, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(`👤 ${target.username}`, sx, sy - 34);
    ctx.restore();
  };
}

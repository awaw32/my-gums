import { computePath } from "./pathfinding.js";
import { drawPathLine } from "./combat/combat-effects.js";
import { showPvPMenu, hidePvPMenu } from "./ui/context-menu.js";

/** مطابق لـ PVP_NEWBIE_PROTECT_LEVEL في server/network/worldHandler.js */
export const PVP_NEWBIE_LEVEL = 5;

export function injectPvPMenuMethods(WorldMap) {
  /**
   * 🛡️ بوابة PvP الموحّدة — نقطة واحدة تحكم كل مسارات بدء القتال
   * (قائمة الأهداف، نقر الخريطة، المطاردة). تُرجع "" إن كان مسموحاً،
   * أو نص سبب المنع المعروض للاعب.
   * الحدود تُقرأ من this.safeZone نفسه المستخدم في isInSafeZone، وهو مطابق
   * تماماً لـ SAFE_ZONE في الخادم (240×240 في مركز خريطة 2400).
   */
  WorldMap.prototype._pvpBlockReason = function (target) {
    if (this._pvpDisabled) return "❌ الهجوم معطّل في هذا النمط";
    if (target?._offMap) return "📍 ليس على خريطتك الآن";
    if (this._pvpProtectionTimer > 0) {
      const secs = Math.ceil(this._pvpProtectionTimer);
      return `🛡️ أنت محمي لمدة ${secs}ث — لا هجوم الآن`;
    }
    if (typeof this.isInSafeZone === "function" && this.isInSafeZone(this.leader.x, this.leader.y)) {
      return "🚫 المنطقة الآمنة — اخرج منها لبدء القتال";
    }
    if (target && typeof this.isInSafeZone === "function" && this.isInSafeZone(target.x, target.y)) {
      return "🛡️ الخصم داخل المنطقة الآمنة — لا يمكن مهاجمته";
    }
    // 🛡️ حماية المبتدئ في الاتجاهين (العالم المفتوح): نفس قاعدة الخادم PVP_NEWBIE_PROTECT_LEVEL
    if (target && this.mode !== "battle_royale" && !this._activeMode) {
      if ((Number(this.economy?.level) || 1) < PVP_NEWBIE_LEVEL) return `🛡️ حماية المبتدئ: تستطيع مهاجمة اللاعبين من المستوى ${PVP_NEWBIE_LEVEL}`;
      if (Number(target.level) > 0 && target.level < PVP_NEWBIE_LEVEL) return `🛡️ لاعب جديد — الحماية من الهجوم مفعّلة حتى المستوى ${PVP_NEWBIE_LEVEL}`;
    }
    return "";
  };

  WorldMap.prototype._notifyPvPBlock = function (text) {
    if (!text) return;
    if (this.store) this.store.set("notification", { text, t: Date.now() });
    this.worldFx.push({
      x: this.leader.x, y: this.leader.y - 30,
      text, color: "#ffd166", life: 1.8, maxLife: 1.8,
    });
  };

  WorldMap.prototype._startPvPPursuit = function (target) {
    // 🛡️ نفس البوابة: لا مطاردة تبدأ من داخل المنطقة الآمنة أو ضد خصم فيها
    const blockReason = this._pvpBlockReason(target);
    if (blockReason) {
      this._notifyPvPBlock(blockReason);
      return;
    }
    this._isPvPEngaged = false;
    this._pvpResultSent = false;
    this._pvpDamageCD = 0;
    this._pvpAttackTarget = target;
    this._pvpFledTarget = null;

    this.leader.path = computePath(this.leader.x, this.leader.y, target.x, target.y);
    this.leader.pathIdx = 0;
    this._moveTargetX = target.x;
    this._moveTargetY = target.y;
  };

  WorldMap.prototype._showPvPMenu = function (otherPlayer) {
    // 🃏 البطاقة نفسها في كل خريطة (صديق، فريق، مراسلة، الملف). أزرار النمط
    // (هاجم في الغارة، أعطِ باندج، أنعِش) تُضاف داخلها: _activeMode.playerCardActions.
    // حتى حيث الهجوم معطّل تُفتح البطاقة وزر الهجوم معطّل فيها
    showPvPMenu(this, otherPlayer);
  };

  /**
   * 👥 لمس اسم في قائمة «المتصلون» يفتح بطاقته (كانت الصفوف لا تستجيب للمس).
   * إن لم يكن على خريطتك الآن تُفتح البطاقة نفسها وزر الهجوم معطّل.
   * @param {string} name
   * @param {object} [info] صف القائمة (قوة، قتلات) لمن ليس على الخريطة
   */
  WorldMap.prototype.openPlayerCardByName = function (name, info) {
    if (!name || name === this.username) return;
    const live = this.otherPlayers?.get(name);
    if (live) { this._showPvPMenu(live); return; }
    showPvPMenu(this, {
      username: name,
      army_power: info?.army_power || 0,
      kills: info?.kills || 0,
      level: info?.level,
      _offMap: true,
    });
  };

  WorldMap.prototype._hidePvPMenu = function () {
    hidePvPMenu(this);
  };

  WorldMap.prototype._onPvPAttack = function () {
    const target = this._pvpTarget;
    if (!target) return;
    const blockReason = this._pvpBlockReason(target);
    if (blockReason) {
      this._hidePvPMenu();
      this._notifyPvPBlock(blockReason);
      return;
    }
    this._hidePvPMenu();
    this._startPvPAttack(target);
  };

  WorldMap.prototype._onPvPInspect = function () {
    const target = this._pvpTarget;
    if (!target) return;
    const popup = document.getElementById("pvp-inspect-popup");
    const nameEl = document.getElementById("pvp-inspect-name");
    const repEl = document.getElementById("pvp-inspect-rep");
    const powerEl = document.getElementById("pvp-inspect-power");
    const killsEl = document.getElementById("pvp-inspect-kills");
    const coinsEl = document.getElementById("pvp-inspect-coins");
    if (popup && nameEl) {
      nameEl.textContent = target.username || "—";
      if (repEl) repEl.textContent = `${target.repIcon || "😐"} ${target.repTitle || "محايد"}`;
      const est = this.estimateEnemyStats(target);
      if (powerEl) powerEl.textContent = `${target.army_power || 0} 👊 (DMG: ${est.damage} | HP: ${est.maxHp})`;
      if (killsEl) killsEl.textContent = target.kills || 0;
      if (coinsEl) coinsEl.textContent = target.coinsEarned || 0;
      popup.classList.remove("hidden");
    }
  };

  WorldMap.prototype._startPvPAttack = function (target) {
    const myStats = this.computePvPStats();
    this.leader.maxHp = myStats.maxHp;
    if (this.leader.hp > this.leader.maxHp) this.leader.hp = this.leader.maxHp;

    target._hp = null;
    this._pvpAttackTarget = target;
    this._isPvPEngaged = false;
    this._pvpDamageCD = 0;
    this._pvpResultSent = false;
    this._pvpFledTarget = null;
    this._pvpParticles = [];

    this.leader.path = computePath(this.leader.x, this.leader.y, target.x, target.y);
    this.leader.pathIdx = 0;
    this._moveTargetX = target.x;
    this._moveTargetY = target.y;
  };

  WorldMap.prototype._cancelPvPAttack = function () {
    this._pvpAttackTarget = null;
    this._isPvPEngaged = false;
    this._pvpDamageCD = 0;
    this._pvpResultSent = false;
    this._pvpFledTarget = null;
    this._pvpParticles = [];
  };

  WorldMap.prototype.findMonsterAt = function (x, y) {
    // 🛡️ نصف قطر الالتقاط = نصف قطر الوحش + هامش لمسة معقول (وليس 120px ثابتة
    // للجميع) — كانت لمسة قريبة من وحش (أو حتى نقرة لتحريك الجيش) تُفسَّر خطأً
    // كأمر هجوم على وحش لم يقصده اللاعب، خاصة حول وحوش صغيرة (نصف قطرها ~12-16px).
    const TOUCH_MARGIN = 36;
    let closest = null;
    let closestDist = Infinity;
    for (const m of this.monsters) {
      if (!m.alive) continue;
      const maxDist = (m.radius || 16) + TOUCH_MARGIN;
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < maxDist && d < closestDist) {
        closestDist = d;
        closest = m;
      }
    }
    return closest;
  };

  WorldMap.prototype.engageMonster = function (monster) {
    // 🛡️ لا قتال وحوش من داخل المنطقة الآمنة (نفس قاعدة PvP)
    if (typeof this.isInSafeZone === "function" && this.isInSafeZone(this.leader.x, this.leader.y)) {
      if (this.store) {
        this.store.set("notification", { text: "🛡️ المنطقة الآمنة — اخرج منها لقتال الوحوش", t: Date.now() });
      }
      return;
    }
    this.leader.fighting = monster;
    this.armyUnits.forEach(u => u.fighting = monster);
    // 🛡️ نفس نمط _startPvPPursuit — نحسب مساراً حقيقياً (A*) نحو الوحش بدل ترك
    // updateLeader يسير بخط مستقيم (كان يُعلق القائد في أي صخرة/عائق بالطريق).
    // updateLeader يتبع هذا المسار أثناء الاقتراب، ويتحول لخط مستقيم قصير فقط
    // عند الاقتراب الفعلي ضمن مدى الهجوم (المسافة قصيرة جداً بحيث لا تحتاج مساراً).
    this.leader.path = computePath(this.leader.x, this.leader.y, monster.x, monster.y);
    this.leader.pathIdx = 0;
  };

  WorldMap.prototype.drawPathLine = function (ctx, cam) {
    drawPathLine(this, ctx, cam);
  };
}

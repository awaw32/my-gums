import { ExtractionMode } from "./modes/extraction-mode.js";
import { HordeMode } from "./modes/horde-mode.js";
import { CaveMode } from "./modes/cave-mode.js";
import { mountModeHud, unmountModeHud } from "./ui/mode-hud.js";

export function injectModesMethods(WorldMap) {
  WorldMap.prototype.switchToMode = function (modeName) {
    // تنظيف أي وضع سابق (BR, campaign, etc.)
    if (this.mode === "battle_royale") {
      this.matchStarted = false;
      this.matchEnded = false;
      this.bandits = [];
      this.killFeed = [];
      document.getElementById("br-timer")?.classList.add("hidden");
      document.getElementById("br-players")?.classList.add("hidden");
      document.getElementById("br-kills")?.classList.add("hidden");
      document.getElementById("br-kill-feed")?.classList.add("hidden");
      document.getElementById("br-zone-warning")?.classList.add("hidden");
    }
    this.exitCurrentMode();
    let mode;
    switch (modeName) {
      case "extraction": mode = new ExtractionMode(this); break;
      case "horde": mode = new HordeMode(this); break;
      case "cave": mode = new CaveMode(this); break;
      default: return;
    }
    if (mode) {
      this._snapshotBeforeMode();
      mode.progress = this._modeProgress();
      // 🎮 واجهة النمط تُركَّب قبل init كي تظهر لافتة البداية
      mountModeHud(modeName);
      this._modeInitializing = true; // وحوش البداية تُضبط صحتها كوحوش نمط
      try { mode.init(); } finally { this._modeInitializing = false; }
      this._activeMode = mode;
      // واجهة مخصصة للأنماط (إخفاء «المتصلون» وأزرار PvP، ونقل الإشعارات): css/style-06-misc.css
      if (typeof document !== "undefined") document.body?.classList.add("dk-war-mode");
      this.enterWorldMap();
      // 💡 تلميح التحكم لأول 3 جولات: كيف يتحرك ويقاتل
      try {
        const n = Number(localStorage.getItem("dk_ctrl_hint") || 0);
        if (n < 3 && this.store) {
          localStorage.setItem("dk_ctrl_hint", String(n + 1));
          setTimeout(() => this.store.set("notification", { text: "👆 المس الأرض للتحرك · اقترب من وحش وسيهاجمه جيشك تلقائيًا", t: Date.now() }), 2800);
        }
      } catch { /* بلا تخزين */ }
    }
  };

  /**
   * 🧱 عزل الأنماط: كل نمط يغيّر موقع القائد ودمه وسرعته وجيشه وحجم الخريطة،
   * وعتاده يضيف بونصات. نحفظ الحالة قبل الدخول ونعيدها كما كانت عند الخروج،
   * فلا يتسرّب شيء من نمط إلى العالم المفتوح أو إلى نمط آخر (كان القائد يعود
   * بجيش النمط وموقعه وسرعة ثابتة 140، وبونصات العتاد تتراكم مع كل دخول).
   */
  WorldMap.prototype._snapshotBeforeMode = function () {
    if (this._preModeState) return; // تبديل نمط داخل نمط: نُبقي لقطة العالم الأصلية
    const l = this.leader || {};
    this._preModeState = {
      mode: this.mode,
      W: this.W, H: this.H,
      x: l.x, y: l.y, hp: l.hp, speed: l.speed,
      upgradeDmg: l.upgradeDmg, upgradeDef: l.upgradeDef,
      armyUnits: this.armyUnits,
      equippedWeapon: this._equippedWeapon,
      multiplier: this.economy ? this.economy.multiplier : undefined,
      safeZone: this.safeZone,
      // إحصاءات الجلسة تُحسب منها عقوبة موت العالم المفتوح: ما يُكسب في نمط لا يُخصم لاحقًا خارجه
      sessionStats: this.sessionStats ? { ...this.sessionStats } : undefined,
    };
    // المنطقة الآمنة تخص الواحة في العالم المفتوح. الأنماط تبدأ القائد في وسط
    // الخريطة، فكان يقف داخلها ويرى «اخرج منها لقتال الوحوش» في الحشد والاستخراج
    this.safeZone = { x: -1e6, y: -1e6, w: 0, h: 0 };
  };

  WorldMap.prototype._restoreAfterMode = function () {
    const s = this._preModeState;
    this._preModeState = null;
    if (!s) return;
    this.W = s.W; this.H = s.H;
    if (s.safeZone) this.safeZone = s.safeZone;
    if (s.sessionStats) this.sessionStats = s.sessionStats;
    if (this.leader) {
      if (Number.isFinite(s.x)) this.leader.x = s.x;
      if (Number.isFinite(s.y)) this.leader.y = s.y;
      if (Number.isFinite(s.hp)) this.leader.hp = Math.min(this.leader.maxHp || s.hp, s.hp);
      if (Number.isFinite(s.speed)) this.leader.speed = s.speed;
      if (s.upgradeDmg !== undefined) this.leader.upgradeDmg = s.upgradeDmg;
      if (s.upgradeDef !== undefined) this.leader.upgradeDef = s.upgradeDef;
      this.leader.path = null;
    }
    if (Array.isArray(s.armyUnits)) this.armyUnits = s.armyUnits;
    if (s.equippedWeapon !== undefined && this._equippedWeapon !== s.equippedWeapon) {
      this._equippedWeapon = s.equippedWeapon;
      if (this.syncWeaponVisuals) this.syncWeaponVisuals();
    }
    if (this.economy && s.multiplier !== undefined) this.economy.multiplier = s.multiplier;
    this._loadoutItems = [];
  };

  WorldMap.prototype.exitCurrentMode = function () {
    if (this._activeMode) {
      if (typeof this._activeMode.exit === 'function') this._activeMode.exit();
      this._activeMode = null;
      unmountModeHud();
      this._restoreAfterMode();
      if (typeof document !== "undefined") document.body?.classList.remove("dk-war-mode");
    }
  };

  /** 🏆 سجل الأنماط والتحديات اليومية (من الشنطة). null في الاختبارات بلا واجهة */
  WorldMap.prototype._modeProgress = function () {
    return (typeof window !== "undefined" && window._loadoutManager?.progress) || null;
  };

  /** تُستدعى من الأنماط: final=true عند نهاية الجولة (تُحتسب جولة ورقم قياسي) */
  WorldMap.prototype._reportModeStats = function (modeName, stats, final = false) {
    const prog = this._modeProgress();
    if (!prog) return;
    const done = final ? prog.recordRun(modeName, stats) : prog.trackStats(modeName, stats);
    for (const c of done) {
      if (c.claimed) continue;
      if (this.store) this.store.set('notification', { text: `🏆 تحدي اليوم مكتمل: ${c.text}!`, t: Date.now() });
      if (this.leader) this.worldFx.push({ x: this.leader.x, y: this.leader.y - 40, text: "🏆 تحدي مكتمل!", color: "#FFD700", life: 2.5, maxLife: 2.5 });
      this._sendWS({ type: "mode_challenge_claim", challengeId: c.id });
    }
    if (typeof window !== "undefined") window._markDirty?.();
  };

  WorldMap.prototype._handleChallengeResponse = function (msg) {
    const prog = this._modeProgress();
    if (msg.ok || msg.reason === "already_claimed") prog?.markClaimed(msg.challengeId);
    if (!msg.ok) return;
    const g = msg.granted || {};
    if (this.economy) {
      if (g.gold) this.economy.addRaw("gold", g.gold);
      if (g.gems) this.economy.addRaw("gems", g.gems);
    }
    if (this.store) this.store.set('notification', { text: `🎉 مكافأة التحدي: +${g.gold || 0} 🪙 +${g.gems || 0} 💎`, t: Date.now() });
  };

  /** 🏆 موسم الحرب: حالة من الخادم، ونقاط جولة، وجائزة مرحلة */
  WorldMap.prototype._handleWarSeason = function (season, gained = 0) {
    if (!season) return;
    this._warSeason = season;
    if (gained > 0 && this.store) {
      this.store.set('notification', { text: `🏆 +${gained} نقطة في موسم الحرب`, t: Date.now() });
    }
    this._ui?.renderWarSeason?.(); // يرسم البطاقة إن كانت صفحة الحرب مفتوحة
  };

  WorldMap.prototype._handleWarSeasonClaim = function (msg) {
    if (msg.ok && this.economy) {
      for (const [res, amt] of Object.entries(msg.granted || {})) {
        if (amt > 0) this.economy.addRaw(res, amt);
      }
      if (this.store) this.store.set('notification', { text: "🎁 استلمت جائزة موسم الحرب!", t: Date.now() });
      if (typeof window !== "undefined") window._markDirty?.();
    }
    this._handleWarSeason(msg.season);
  };
}

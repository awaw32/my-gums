import { ExtractionMode } from "./modes/extraction-mode.js";
import { HordeMode } from "./modes/horde-mode.js";
import { CaveMode } from "./modes/cave-mode.js";
import { mountModeHud, unmountModeHud } from "./ui/mode-hud.js";
import { resetTeamRevive } from "./team-revive.js";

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
      // ❤️ صحة القائد في الأنماط تنمو مع التطوير (مستوى، وحدات، تدريب، ساحة، برستيج، درع الاستخراج)
      if (this.leader && typeof this._modeLeaderMaxHp === "function") {
        this.leader.maxHp = this._modeLeaderMaxHp(modeName, mode.progress);
        this.leader.hp = this.leader.maxHp;
      }
      // 🎮 واجهة النمط تُركَّب قبل init كي تظهر لافتة البداية
      mountModeHud(modeName);
      this._modeInitializing = true; // وحوش البداية تُضبط صحتها كوحوش نمط
      try { mode.init(); } finally { this._modeInitializing = false; }
      this._activeMode = mode;
      this._activeModeName = modeName;
      // واجهة مخصصة للأنماط (إخفاء «المتصلون» وأزرار PvP، ونقل الإشعارات): css/style-06-misc.css
      if (typeof document !== "undefined") document.body?.classList.add("dk-war-mode");
      this.enterWorldMap();
      // 💡 تلميح التحكم لأول 3 جولات: كيف يتحرك ويقاتل
      try {
        const n = Number(localStorage.getItem("dk_ctrl_hint") || 0);
        if (n < 3 && this.store) {
          localStorage.setItem("dk_ctrl_hint", String(n + 1));
          setTimeout(() => this.store.set("notification", { text: "👆 المس الأرض للتحرك · اقترب من وحش وسيهاجمه جيشك تلقائيًا", t: Date.now(), scope: "map" }), 2800);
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
      x: l.x, y: l.y, hp: l.hp, maxHp: l.maxHp, speed: l.speed,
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
      if (Number.isFinite(s.maxHp)) this.leader.maxHp = s.maxHp;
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
    this._loadoutDefense = 0;
    this._loadoutDamage = null;
  };

  WorldMap.prototype.exitCurrentMode = function () {
    if (this._activeMode) {
      // ⚔️ قتلى آخر ثانية تُرسل الآن (لا تضيع إسقاطاتها مع الخروج)، ولا يبقى سقوط معلّق
      this._flushModeKills?.();
      resetTeamRevive(this);
      if (typeof this._activeMode.exit === 'function') this._activeMode.exit();
      this._activeMode = null;
      this._activeModeName = null;
      this._monInst = null; // وحوش النمط المشتركة تخص النمط: العالم يأخذ وحوشه من الخادم من جديد
      unmountModeHud();
      this._restoreAfterMode();
      if (typeof document !== "undefined") document.body?.classList.remove("dk-war-mode");
    }
  };

  /** ⚔️ قتلى الأنماط يعدّها الخادم: نجمعها ونرسلها دفعة كل ثانية (pve_kills).
   *  الخادم يقبل فقط ما يمكن قتله منذ بداية الجولة ويرمي الجواهر/المخطوطات بنفسه */
  WorldMap.prototype._queueModeKill = function () {
    const modeName = this._activeMode?.modeName;
    if (!modeName) return;
    if (this._modeKillQ && this._modeKillQ.mode !== modeName) this._flushModeKills();
    if (!this._modeKillQ) this._modeKillQ = { mode: modeName, n: 0 };
    this._modeKillQ.n++;
    if (!this._modeKillTimer) this._modeKillTimer = setTimeout(() => this._flushModeKills(), 1000);
  };

  WorldMap.prototype._flushModeKills = function () {
    if (this._modeKillTimer) { clearTimeout(this._modeKillTimer); this._modeKillTimer = null; }
    const q = this._modeKillQ;
    this._modeKillQ = null;
    if (q && q.n > 0) this._sendWS?.({ type: "pve_kills", mode: q.mode, n: Math.min(30, q.n) });
  };

  /** رد الخادم على قتلى الأنماط: إسقاطات جواهر/مخطوطات منحها هو */
  WorldMap.prototype._handleModeKillsAck = function (msg) {
    const g = msg?.granted;
    if (!g || !this.economy) return;
    if (g.gems > 0) this.economy.addRaw("gems", g.gems);
    if (g.scrolls > 0) this.economy.addRaw("scrolls", g.scrolls);
    if (g.hammers > 0) this.economy.addRaw("hammers", g.hammers);
    if (g.items && typeof window !== "undefined") window._applyServerItems?.(g.items);
    const parts = [g.gems > 0 ? `+${g.gems} 💎` : "", g.scrolls > 0 ? `+${g.scrolls} 📜` : "", g.hammers > 0 ? `+${g.hammers} 🔨` : ""].filter(Boolean).join(" ");
    if (parts && this.leader) this.worldFx.push({ x: this.leader.x, y: this.leader.y - 50, text: `🎁 ${parts}`, color: "#7fd8ff", life: 1.8, maxLife: 1.8 });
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

}

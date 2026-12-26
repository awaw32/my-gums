import { computePvPDamage, computePlayerMaxHp, computePlayerDamage } from "./combat-engine.js";
import { kickAttack, kickHit } from "./combat/entity-motion.js";
import { playChargeCry } from "./combat/remote-army.js";
import { spawnPvPParticles, updatePvPParticles, drawPvPParticles, spawnHitEffect } from "./combat/combat-effects.js";
import { AMBUSH_MULT, canAmbush } from "./map-cover.js";
import { ambushText } from "./map-scenery.js";
import { showPvPResult } from "./ui/pvp-result.js";

// مطابق لـ PVP_ARMY_HP_FACTOR في server/logic/combatResolver.js: الجيش يحمل الضربات
// فتستمر المعركة المتكافئة ~5 جولات (≈4 ثوانٍ مرئية) بدل الحسم من الضربة الأولى
export const PVP_ARMY_HP_FACTOR = 0.3;
const PVP_HIT_FACTOR = 0.6;
const BARRACKS_PVP_HP = 500;

/** تقدير معركة الخصم بنفس معادلات الخادم ومن حقوله المبثوثة (القوة، السلاح، المستويات) */
export function estimateEnemyBattle(target) {
  const ap = Math.max(0, target.army_power || 5000);
  const unitLevel = target.unitLevel || 1;
  const maxHp = computePlayerMaxHp({ playerLevel: target.level || 1, unitLevel, trainingLevel: 1, prestigeLevel: target.prestigeLevel || 0, armyYardLevel: target.armyYardLevel || 1 });
  const weapons = target.equippedWeapon ? [{ id: target.equippedWeapon, starLevel: target.weaponStarLevel || 1, gemLevel: target.weaponGemLevel || 1 }] : [];
  const { totalDamage } = computePlayerDamage({ equippedWeapon: target.equippedWeapon || "", weapons, playerLevel: target.level || 1, unitLevel, prestigeLevel: target.prestigeLevel || 0, armyPower: ap });
  return { pool: maxHp + Math.floor(ap * PVP_ARMY_HP_FACTOR), hit: Math.max(1, Math.floor(totalDamage * PVP_HIT_FACTOR)) };
}

export function injectPvPCombatMethods(WorldMap) {
  WorldMap.prototype.updatePvPCombat = function (dt) {
    if (this._pvpResultSent) return;
    const target = this._pvpAttackTarget;
    if (!target) return;

    // درع المبتدئين — حماية من PvP لأول دقيقتين
    if (this._newbieShieldTimer > 0) {
      this._newbieShieldTimer -= dt;
      if (this._newbieShieldTimer > 0) {
        this.worldFx.push({ x: this.leader.x, y: this.leader.y - 30, text: "🛡️ أنت محمي!", color: "#4a90d9", life: 0.3, maxLife: 0.3 });
        this._pvpResultSent = true;
        this._isPvPEngaged = false;
        this._pvpAttackTarget = null;
        if (this.store) this.store.set('notification', { text: "🛡️ درع المبتدئين يحميك! عد بعد دقيقتين.", t: Date.now() });
        return;
      }
    }

    // 🛡️ المنطقة الآمنة: الخادم يرفض أي PvP فيها، فكان العميل يعرض «انتصرت» ويضيف المال
    // محليًا ثم لا تصل نتيجة رسمية أبدًا. نمنع بدء المعركة هنا بالقاعدة نفسها.
    if (this.mode !== "battle_royale" && !this._activeMode && typeof this.isInSafeZone === "function" &&
        (this.isInSafeZone(this.leader.x, this.leader.y) || this.isInSafeZone(target.x, target.y))) {
      if (this._isPvPEngaged) { this._onPvPEscape(target); return; }
      if (Math.hypot(this.leader.x - target.x, this.leader.y - target.y) <= this.engagementRadius) {
        this._pvpAttackTarget = null;
        this._pvpPool = null;
        if (this.store) this.store.set('notification', { text: "🚫 المنطقة الآمنة — لا قتال بين اللاعبين هنا", t: Date.now() });
      }
      return;
    }

    const dist = Math.hypot(this.leader.x - target.x, this.leader.y - target.y);
    const inRange = dist <= this.engagementRadius;

    // ── Engagement check ──
    if (inRange) {
      // 📯 أول لحظة اشتباك: صيحة الهجوم (طبول، بوق، استلال السيوف) والجيشان يندفعان،
      // ونُبلغ الخصم (pvp_attack) فيرى جيشنا يهجم على شاشته أيضًا
      if (!this._isPvPEngaged) {
        playChargeCry(this, target.x, target.y);
        const ambush = canAmbush(this._scn?.tracker, Date.now()); // قبل الإرسال: الهجوم يكشفني
        this._sendWS?.({ type: "pvp_attack", target: target.username });
        // 🛡️ الخادم يحسم الفائز من البداية، والمعركة المرئية تنتهي بنتيجته (لا «صحّح الخادم»)
        if (this.mode !== "battle_royale" && this._sendWS) {
          this._pvpAwait = { opponent: target.username, at: performance.now(), result: null, rejected: false };
          this._sendWS({ type: "resolve_pvp", target: target.username, myPower: Math.floor((this.economy?.power || 5000) * Math.max(0, (this.leader.hp || 0) / (this.leader.maxHp || 120))) });
        }
        const me = this.computePvPStats();
        const myPower = this.economy ? this.economy.power : 5000;
        const hpRatio = Math.max(0.05, (this.leader.hp || 1) / (this.leader.maxHp || me.maxHp || 120));
        const foe = estimateEnemyBattle(target);
        if (ambush) ambushText(this);
        // ثكنات الفرسان: +500 صحة جيش لكل مستوى، كما يحسبها الخادم (server/db/buildings.js)
        const meMax = me.maxHp + Math.floor(myPower * PVP_ARMY_HP_FACTOR) + (Number(this.economy?.buildings?.troopBarracks) || 0) * BARRACKS_PVP_HP;
        this._pvpPool = { me: meMax * hpRatio, meMax, foe: foe.pool, foeMax: foe.pool, foeHit: foe.hit, opening: ambush ? AMBUSH_MULT : 1 };
      }
      this._isPvPEngaged = true;
    }

    if (!this._isPvPEngaged) return;

    // ── Escape detection (check ALL units every 0.5s) ──
    this._pvpEscapeCheckTimer += dt;
    if (this._pvpEscapeCheckTimer >= 0.5) {
      this._pvpEscapeCheckTimer = 0;
      if (this._checkPvPEscape(target)) {
        this._onPvPEscape(target);
        return;
      }
    }

    // ── Particles ──
    this.spawnPvPParticles(
      (this.leader.x + target.x) / 2 + (Math.random() - 0.5) * 30,
      (this.leader.y + target.y) / 2 + (Math.random() - 0.5) * 30
    );

    // ── Damage tick ──
    this._pvpDamageCD -= dt;
    if (this._pvpDamageCD <= 0) {
      this._pvpDamageCD = this._pvpDamageInterval;

      const myStats = this.computePvPStats();
      const enemyStats = this.estimateEnemyStats(target);
      const crit = this._rollCrit();

      let myDmg = computePvPDamage(Math.floor(myStats.totalDamage * PVP_HIT_FACTOR), crit, myStats.weaponStats.weaponDamage);
      // ⚖️ نفس نموذج الخادم (simulatePvPFull): صحة القائد + 30% من قوة الجيش لكل طرف،
      // فتطول المعركة جولات مرئية ويتوقع العميل الفائز نفسه غالبًا (كان يحسمها من ضربة واحدة)
      const pool = this._pvpPool || (this._pvpPool = { me: this.leader.hp, meMax: this.leader.maxHp || 120, foe: enemyStats.maxHp, foeMax: enemyStats.maxHp, foeHit: Math.floor(enemyStats.damage * PVP_HIT_FACTOR) });
      if (!pool.ticks) myDmg = Math.floor(myDmg * (pool.opening || 1)); // 🌿 ضربة الكمين الأولى
      pool.foe = Math.max(0, pool.foe - myDmg);
      pool.me = Math.max(0, pool.me - pool.foeHit * (0.9 + Math.random() * 0.2));
      // نتيجة الخادم معروفة: المعركة المرئية تتجه إليها (الخاسر يسقط، الفائز يبقى واقفًا)
      const aw = this._pvpAwait;
      pool.ticks = (pool.ticks || 0) + 1;
      if (aw && aw.rejected) {
        this._pvpAwait = null;
        this._onPvPEscape(target);
        return;
      }
      if (aw && aw.result) {
        const won = !!aw.result.won;
        const MIN_TICKS = 5;
        if (pool.ticks < MIN_TICKS) {
          if (won) { pool.me = Math.max(pool.me, pool.meMax * 0.25); pool.foe = Math.max(pool.foe, pool.foeMax * 0.08); }
          else { pool.foe = Math.max(pool.foe, pool.foeMax * 0.25); pool.me = Math.max(pool.me, pool.meMax * 0.08); }
        } else if (won) { pool.foe = 0; pool.me = Math.max(pool.me, pool.meMax * 0.15); }
        else { pool.me = 0; pool.foe = Math.max(pool.foe, pool.foeMax * 0.15); }
      } else if (aw) {
        // ننتظر الخادم: لا يسقط أحد قبل وصول النتيجة (وإن تأخرت كثيرًا نتوقف)
        pool.me = Math.max(pool.me, pool.meMax * 0.1);
        pool.foe = Math.max(pool.foe, pool.foeMax * 0.1);
        if (performance.now() - aw.at > 8000) { this._pvpAwait = null; this._onPvPEscape(target); return; }
      }
      target._hp = enemyStats.maxHp * (pool.foe / pool.foeMax);
      this.leader.hp = (this.leader.maxHp || 120) * (pool.me / pool.meMax);
      if (target._hp <= 0) target._hp = 0;
      if (this.leader.hp <= 0) this.leader.hp = 0;

      // تأثيرات مرئية
      const midX = (this.leader.x + target.x) / 2;
      const midY = (this.leader.y + target.y) / 2 - 20;
      kickAttack(this.leader, target.x, target.y);
      kickHit(target, this.leader.x, this.leader.y, crit.isCrit ? 1.3 : 1);
      spawnHitEffect(this, target.x, target.y, crit.isCrit, this._equippedWeapon, this.leader.x, this.leader.y);
      if (this.engine) {
        this.engine.shake(crit.isCrit ? 8 : 3, 0.08);
      }

      const dmgText = crit.isCrit ? `💥 CRIT ${myDmg}!` : `-${myDmg}`;
      this.worldFx.push({
        x: midX,
        y: midY,
        text: dmgText,
        color: crit.isCrit ? "#ffd700" : "#ff6b35",
        life: 0.8, maxLife: 0.8
      });

      if (this.leader.hp <= 0 || target._hp <= 0) {
        this._pvpResultSent = true;
        // سقوط الطرفين معًا: يفوز من بقي له نصيب أكبر (قاعدة الخادم نفسها)
        const aw2 = this._pvpAwait;
        const iWon = aw2?.result ? !!aw2.result.won
          : pool.foe <= 0 && (pool.me > 0 || pool.me / pool.meMax > pool.foe / pool.foeMax);
        this._pvpPool = null;
        this._pvpAwait = null;
        this.resolvePvP(target, iWon, aw2?.result || null);
        return;
      }
    }
  };

  /**
   * ⚔️ نتيجة الخادم الرسمية (pvp_result) للمهاجم والمدافع: مرآة لما طبّقه الخادم على
   * الرصيد، عقوبة القوة المؤقتة للخاسر، وبطاقة النتيجة الكاملة. تُستدعى مرة لكل معركة.
   */
  WorldMap.prototype._applyPvPResult = function (msg) {
    if (!msg) return;
    const key = `${msg.opponent}|${msg.side}|${msg.rounds}|${msg.cashDelta}`;
    if (this._lastPvPResultKey === key && performance.now() - (this._lastPvPResultAt || 0) < 5000) return;
    this._lastPvPResultKey = key;
    this._lastPvPResultAt = performance.now();
    const res = this.economy?.resources;
    if (res) {
      // الخادم أضاف/خصم هذا من سجل اللاعب فعلًا: نطابقه هنا بلا مضاعفات addRaw المحلية
      for (const [k, d] of [["cash", msg.cashDelta], ["gold", msg.goldDelta]]) {
        const v = Math.floor(Number(d) || 0);
        if (v && res[k] !== undefined) res[k] = Math.max(0, (Number(res[k]) || 0) + v);
      }
    }
    if (msg.won) {
      this.sessionStats.pvpWins = (this.sessionStats.pvpWins || 0) + 1;
      this._onPvPWin?.();
    } else {
      if (this.economy && msg.powerPenaltyPct) {
        this.economy.pvpPenalty = Math.max(0.1, (this.economy.pvpPenalty || 1) * (1 - msg.powerPenaltyPct / 100));
      }
      this._pvpProtectionTimer = 30;
      this._pvpDefeatShown = true;
      this._isPvPEngaged = false;
      this._pvpAttackTarget = null;
      if (this.leader) this.leader.hp = 0;
      this._onPvPLose?.();
    }
    const cash = Math.floor(Number(msg.cashDelta) || 0);
    this._ui?.logCombat?.(msg.won ? "win" : "lose", `${msg.won ? "⚔️ انتصرت على" : "💥 هُزمت أمام"} ${msg.opponent} | ${cash >= 0 ? "+" : ""}${cash} 💵`);
    if (typeof window !== "undefined") window._markDirty?.();
    showPvPResult(msg, { onReturn: () => this._onPvPReturn?.() });
  };

  WorldMap.prototype._checkPvPEscape = function (target) {
    if (!target) return true;
    const leaderIn = Math.hypot(this.leader.x - target.x, this.leader.y - target.y) <= this.engagementRadius;
    if (leaderIn) return false;
    for (const u of this.armyUnits) {
      if (u.hp > 0 && Math.hypot(u.x - target.x, u.y - target.y) <= this.engagementRadius) {
        return false;
      }
    }
    return true;
  };

  WorldMap.prototype._onPvPEscape = function (target) {
    this._isPvPEngaged = false;
    this._pvpAttackTarget = null;
    this._pvpFledTarget = target;
    this._pvpDamageCD = 0;
    this._pvpPool = null;
    this._pvpAwait = null;

    this.leader.path = null;
    this.leader.fighting = null;
    this.armyUnits.forEach(u => { u.fighting = null; });

    this.worldFx.push({
      x: this.leader.x, y: this.leader.y,
      text: "🛑 انسحاب! الجيش في الانتظار",
      color: "#ffaa00",
      life: 1.5, maxLife: 1.5
    });

    if (this.store) {
      this.store.set('notification', {
        text: `🛑 انسحبت من المعركة ضد ${target.username} — اضغط عليه للمطاردة`,
        t: Date.now()
      });
    }
  };

  // ==================== PvP Combat Particles ====================

  WorldMap.prototype.spawnPvPParticles = function (x, y) {
    spawnPvPParticles(this, x, y);
  };

  WorldMap.prototype.updatePvPParticles = function (dt) {
    updatePvPParticles(this, dt);
  };

  WorldMap.prototype.drawPvPParticles = function (ctx) {
    drawPvPParticles(this, ctx);
  };
}

import { drawWorldGround } from "./world-ground.js";
import { getBossPhaseConfig, updateBossEnrage } from "./combat/epic-bosses.js";
import { drawHitFx } from "./combat/weapon-hit-fx.js";
import { drawBowZone, drawBowMark, bowTargets } from "./combat/bow-zone.js";
import { updateWeaponUlt, ultBlock, currentUlt, inUltArea } from "./combat/weapon-ult.js";
import { drawUltGround, drawUltFront, drawUltReady } from "./combat/weapon-ult-fx.js";
import { updateCombatAudio } from "./combat/combat-audio.js";
import { heroicTimeScale, updateHeroic } from "./combat/heroic-moments.js";
import { updateLootFx, drawLootFly } from "./combat/loot-fx.js";
import { dropKillLoot } from "./combat/kill-loot.js";
import { drawPouch } from "./ui/loot-pouch.js";
import { beginNightLabels, flushNightLabels } from "./night-labels.js";
import { updateAmbience, drawAmbienceWorld, drawAmbienceScreen } from "./world-ambience.js";
import { updateScenery, drawSceneryGround, drawSceneryFx, drawSceneryScreen } from "./map-scenery.js";
import { updateFootprints, drawFootprints } from "./map-footprints.js";
import { drawMinesGround } from "./map-mines.js";
import { drawTreasureGround } from "./map-treasure.js";
import { drawStorm } from "./world-storm.js";
import { queueMonsterDamage, sendMonsterKilled, updateMapEvents } from "./map-events.js";
import { tickTeamRevive, drawTeamRevive } from "./team-revive.js";

// 🏜️ معدلات استنزاف العطش/الحرارة خارج الواحة — يفرغ العطش خلال ~200 ثانية تقريباً
// (كان 0.8/ث = 125 ثانية فقط، فيرى اللاعب نفسه فجأة بطيئاً ومشوَّشاً قبل أن يكمل نزهة قصيرة)
const THIRST_DRAIN_PER_SEC = 0.5;
const HEAT_GAIN_BASE_PER_SEC = 0.5;
const HEAT_GAIN_DEHYDRATED_PER_SEC = 1.2;

export function injectUpdateMethods(WorldMap) {
  /** 🏹 دائرة القوس تحت البطل + علامة على العدو المستهدف (js/combat/bow-zone.js) */
  WorldMap.prototype._drawBowZoneGround = function (ctx) {
    const zone = this._bowZone;
    const l = this.leader;
    if (!zone || !l || l.hp <= 0 || l.dead || l.downed) return;
    const t = (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;
    const hot = bowTargets(zone, l.x, l.y, this.monsters, 1).length > 0;
    drawBowZone(ctx, zone, l.x, l.y + l.radius * 0.5, { t, shot: this._bowFx?.shot || 0, hot });
    const tgt = this._bowFx?.target;
    if (hot && tgt && tgt.alive && (this._bowFx.shot > 0 || l.fighting === tgt)) drawBowMark(ctx, tgt, zone, t);
  };

  /** 💥 الضربة القاضية: مداها وهي جاهزة وعدو داخله، ثم نصفها الخلفي (js/combat/weapon-ult-fx.js) */
  WorldMap.prototype._drawUltGround = function (ctx) {
    const l = this.leader;
    if (l && !this._ultFx?.length && ultBlock(this) === null) {
      const ult = currentUlt(this);
      if (this.monsters.some((m) => m.alive && !m._ally && inUltArea(ult, l.x, l.y, m))) drawUltReady(ctx, l.x, l.y, ult, this._glowTime || 0);
    }
    drawUltGround(this, ctx);
  };

  /** القائد يمشي أو يقاتل الآن */
  WorldMap.prototype._leaderBusy = function () {
    const l = this.leader;
    return !!l && (!!l.fighting?.alive || Math.hypot(l.vx || 0, l.vy || 0) > 15);
  };

  WorldMap.prototype._followLeaderCamera = function (dt, cam) {
    if (!cam || !this.leader || cam.isometric) return;
    const inp = this.engine?._input;
    const now = Date.now();
    if ((inp?.down && inp.moved) || this.engine?._pinch?.active) this._camPanAt = now;
    if (now - (this._camPanAt || 0) < 2000) return;
    const tx = this.leader.x - cam.w / 2;
    const ty = this.leader.y - cam.h / 2;
    const k = Math.min(1, dt * 6);
    cam.x += (tx - cam.x) * k;
    cam.y += (ty - cam.y) * k;
  };

  /** نزيف الأسلحة وحرقها وتثبيتها وإبطاؤها على الوحوش (ويستدعيها scripts/br-sim.mjs) */
  WorldMap.prototype._updateWeaponEffects = function (dt) {
    // ── تحديث قدرات الأسلحة + تطبيق DOT على الوحوش ──
    if (this._weaponAbilities) {
      this._weaponAbilities.update(dt);
      // تطبيق الضرر المستمر (DOT) على الوحوش
      for (const m of this.monsters) {
        if (!m.alive) continue;
        const dotDmg = this._weaponAbilities.getDotDamage(m.id);
        if (dotDmg > 0) {
          queueMonsterDamage(this, m, Math.min(dotDmg, Math.max(0, m.hp)));
          m.hp -= dotDmg;
          m._selfHitAt = performance.now();
          this.worldFx.push({ x: m.x, y: m.y - 10, text: `-${Math.floor(dotDmg)}`, color: "#af52de", life: 0.5, maxLife: 0.5 });
          if (m.hp <= 0) {
            m.hp = 0;
            this._spawnDeathAnim?.(m);
            m.alive = false;
            m.respawnTimer = 25;
            if (this._onMonsterKilled) this._onMonsterKilled(m);
            if (this._activeMode) this._activeMode.onMonsterKilled(m);
            m._killCredited = true;
            // 🐺 وحش الخادم: الخادم يحسم القتل للجميع (كان يموت عندك فقط ثم يعود حيًا)
            sendMonsterKilled(this, m);
            this.sessionStats.kills++;
            dropKillLoot(this, m);
            this.worldFx.push({ x: m.x, y: m.y, text: `💀 ${m.name}`, color: "#FFD700", life: 1.5, maxLife: 1.5 });
          }
        }
        // تطبيق التأثيرات (stun/slow) على الوحوش
        const mods = this._weaponAbilities.getDamageModifiers(m.id);
        if (mods.stunned) {
          m._stunTimer = (m._stunTimer || 0) + dt;
        }
        if (mods.speedMultiplier < 1) {
          m._slowMult = mods.speedMultiplier;
        } else {
          m._slowMult = 1;
        }
      }
    }
  };

  WorldMap.prototype.update = function (dt, ctx, cam) {
    // ⏱️ لحظة حساب موضع القائد في هذا الإطار: تُرسل مع الموضع (ct) بدل لحظة الإرسال،
    // وإلا اختلف وقت اللقطة عن موضعها حتى إطار كامل فتتذبذب سرعتنا عند الآخرين
    this._simAt = performance.now();
    // 🎬 تبطئة لحظة سقوط الزعيم (تعمل بالزمن الحقيقي وتُرجع الزمن المُبطّأ)
    dt = heroicTimeScale(this, dt);
    this._glowTime = (this._glowTime || 0) + dt;

    if (this._invulnerableTimer > 0) {
      this._invulnerableTimer -= dt;
      if (this._invulnerableTimer <= 0) this._invulnerableTimer = 0;
    }

    // ── تحديث إطار الأنيميشن ──
    this._spriteFrameTimer += dt;
    if (this._spriteFrameTimer >= this._spriteFrameInterval) {
      this._spriteFrameTimer -= this._spriteFrameInterval;
      this._spriteFrame = (this._spriteFrame + 1) % 4;
    }

    // 🏜️ العطش والحرارة — يستنزفان طالما اللاعب خارج الواحة (على الخريطة).
    // هذه الدالة لا تُستدعى إطلاقاً إلا أثناء تشغيل الخريطة (this.running)، لذا
    // لا حاجة لشرط إضافي هنا.
    if (this.economy && !this._activeMode?.powers?.offer) { // لا عطش والبطاقات مفتوحة
      this.economy.drainThirst(THIRST_DRAIN_PER_SEC * dt);
      const heatRate = this.economy.thirst <= 0 ? HEAT_GAIN_DEHYDRATED_PER_SEC : HEAT_GAIN_BASE_PER_SEC;
      this.economy.gainHeat(heatRate * dt);
    }

    this.updateLeader(dt);
    this.updateArmy(dt);
    this.updateMonstersAI(dt);
    this.updateOtherPlayers(dt);
    this.updateProjectiles(dt);
    this.updateFx(dt);
    this.updateSandParticles(dt);
    this.updatePvPParticles(dt);
    this.checkCombatProximity(dt);
    this.updatePvPCombat(dt);
    this._updateComboTimer(dt);
    updateWeaponUlt(this, dt);
    updateCombatAudio(this, dt);
    updateHeroic(this, dt);
    updateLootFx(this, dt);
    updateAmbience(this, dt, cam);
    updateFootprints(this, dt);
    updateScenery(this, dt); // 🌿 الشجيرات المتحركة والاختباء (js/map-scenery.js)
    this._updatePoisonEffects(dt);
    updateMapEvents(this, dt);

    this._updateWeaponEffects(dt);

    // تحديث timers القدرات
    if (this._sandstormTimer > 0) {
      this._sandstormTimer -= dt;
      if (this._sandstormTimer <= 0) this._sandstormActive = false;
    }
    if (this._stompSlowTimer > 0) this._stompSlowTimer -= dt;

    // تحديث enrage timer للزعماء
    for (const m of this.monsters) {
      if (m.isBoss && m.alive && !m.isMapBoss) {
        const bossConfig = getBossPhaseConfig(m.enemyId || "");
        if (bossConfig) updateBossEnrage(this, m, bossConfig, dt);
      }
      if (m._summoned && m._lifetime !== undefined) {
        m._lifetime -= dt;
        if (m._lifetime <= 0) {
          m.alive = false;
          this.worldFx.push({ x: m.x, y: m.y, text: "💨 تلاشى!", color: "#888", life: 1, maxLife: 1 });
        }
      }
    }

    // تحديث telegraphs
    if (this._telegraphs) {
      for (let i = this._telegraphs.length - 1; i >= 0; i--) {
        this._telegraphs[i].life -= dt;
        if (this._telegraphs[i].life <= 0) this._telegraphs.splice(i, 1);
      }
    }

    // 💀 استلام صندوق الموت تلقائياً عند الاقتراب — السيرفر يتحقق من المسافة
    // فعلياً قبل إعطاء الذهب (لا يُعتمد على فحص القرب هنا إلا كمُشغِّل للطلب)
    if (this._activeCrates && this._activeCrates.size > 0) {
      for (const crate of this._activeCrates.values()) {
        if (crate._claimRequested) continue;
        if (Math.hypot(crate.x - this.leader.x, crate.y - this.leader.y) < 60) {
          crate._claimRequested = true;
          this._sendWS({ type: "death_crate_claim", crateId: crate.id });
        }
      }
    }

    this.checkWipe();
    // 🎁 إعادة ظهور صناديق الكنز بعد فتحها
    for (const c of this.treasureChests) {
      if (c.opened) {
        c.respawnTimer -= dt;
        if (c.respawnTimer <= 0) {
          c.opened = false;
          // اختيار موقع جديد عشوائي
          let nx, ny;
          do {
            nx = 150 + Math.random() * (this.W - 300);
            ny = 150 + Math.random() * (this.H - 300);
          } while (this.isInSafeZone(nx, ny));
          c.x = nx;
          c.y = ny;
          const levelScale = 1 + ((this.economy?.level || 1) - 1) * 0.15;
          c.reward = {
            artifacts: Math.max(1, Math.floor((1 + Math.random() * 3) * levelScale)),
            cash: Math.floor((50 + Math.random() * 200) * levelScale),
            gold: Math.floor((10 + Math.random() * 50) * levelScale),
            desertGem: Math.random() < 0.15 ? 1 : 0,
          };
        }
      }
    }
    if (this.mode === "battle_royale") this.updateBR(dt);
    tickTeamRevive(this, dt);
    if (this._activeMode) {
      this._activeMode.update(dt);
      // 🩹 عناصر العلاج المجهّزة لهذا النمط تُستهلك تلقائيًا عند انخفاض الدم
      if (typeof window !== "undefined") window._loadoutManager?.tick?.(this, dt);
    }
    if (this._ftue?.active) this._ftue.update(dt);

    // 🎥 في الأنماط تتبع الكاميرا القائد بنعومة (كان يخرج من الشاشة حتى يُضغط 📍).
    // سحب اللاعب للخريطة يوقف التتبع ثانيتين كي يستطيع النظر حوله.
    // في العالم المفتوح تتبعه وهو يمشي أو يقاتل فقط: الواقف يستطيع النظر حول الخريطة كما يشاء
    if (this._activeMode || this.mode === "battle_royale" || this._leaderBusy()) this._followLeaderCamera(dt, cam);

    // 🛡️ منع الكاميرا من الخروج عن حدود الخريطة الحالية إلى فراغ (تختلف الحدود حسب النمط)
    if (typeof cam.clamp === "function") cam.clamp(this.W, this.H);

    ctx.save();
    ctx.translate(-cam.x, -cam.y);

    // ── رسم الأرضية (الأوضاع الخاصة أو isometric tiles أو flat) ──
    if (this._activeMode && typeof this._activeMode.drawBackground === "function") {
      this._activeMode.drawBackground(ctx);
    } else if (drawWorldGround(this, ctx)) {
      // 🏜️ أرضية العالم بإحداثيات اللعب نفسها (js/world-ground.js)
    } else if (this._isometricEnabled && this._iso._generated) {
      this._iso.drawTiles(ctx);
    } else if (this.mapImage) {
      ctx.drawImage(this.mapImage, 0, 0, this.W, this.H);
    } else {
      ctx.fillStyle = "#c2a06e";
      ctx.fillRect(0, 0, this.W, this.H);
    }

    drawSceneryGround(this, ctx); // 🏝️ بركة الواحة، ختم الحلبة، مخلوقات الأرض
    drawFootprints(this, ctx); // 👣
    drawTreasureGround(this, ctx); // 🗺️ علامة الكنز
    drawMinesGround(this, ctx); // ⛏️ دائرة كل منجم
    this.drawSandParticles(ctx);
    // 🛡️ الواحة الآمنة تحت الكيانات وفوق الأرضية — كانت الدالة مكتوبة وغير مستدعاة
    this.drawSafeZone(ctx);
    this.drawPathLine(ctx, cam);
    this.drawBRZone(ctx);

    // 💥 آثار الضربات على الأرض (شقوق الفأس، موجة الغبار) تحت الكائنات
    drawHitFx(this, ctx, true);
    this._drawBowZoneGround(ctx);
    this._drawUltGround(ctx);

    // ── رسم الكائنات مع Depth Sorting ──
    beginNightLabels(this, cam);
    this._drawEntitiesSorted(ctx);
    // 🛡️ السور الأمامي وأبراجه ولافتة الواحة فوق الكائنات (منظور 2.5D)
    this.drawSafeZone(ctx, "front");

    drawSceneryFx(this, ctx); // 🍃 أوراق تتطاير عند دخول شجيرة + فراشات
    drawUltFront(this, ctx);
    this.drawPvPParticles(ctx);
    drawLootFly(this, ctx, dt);
    drawAmbienceWorld(this, ctx, cam);
    if (this._activeMode && this._activeMode.modeName === "cave") {
      this._activeMode.drawDarkness(ctx);
    }
    this._drawTelegraphs(ctx);
    this.drawWorldFx(ctx);
    // 🗺️ الخريطة المصغّرة الآن عنصر DOM واحد فقط (#mini-map) بدل نسختين متزاحمتين

    ctx.restore();

    drawAmbienceScreen(this, ctx, cam);
    flushNightLabels(this, ctx); // 🌙 الأسماء والقوة مقروءة فوق لون الليل
    drawStorm(this, ctx, cam); // 🏜️
    drawSceneryScreen(this, ctx); // 🌿 إطار الأوراق وشارة «مختبئ»
    this.drawArmyHUD(dt, ctx);
    this.drawDehydrationVignette(ctx);
    this.drawPvPMenu(ctx, cam);
    // 🛡️ واجهة BR (المؤقت/اللاعبون/القتلى) عنصر DOM واحد فقط (#br-timer/#br-players/#br-kills) — لا نسخة مكررة على الـ canvas
    if (this._activeMode) this._activeMode.drawUI(ctx, cam);
    drawPouch(this);
    // 🆘 سهم وعلامة لكل حليف ساقط ينتظر إنعاشك
    drawTeamRevive(this, ctx, cam);
  };
}

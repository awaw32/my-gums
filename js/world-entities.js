import { addSceneryToSorter, leaderHidden } from "./map-scenery.js";
import { drawWeaponGlow, drawWeaponStarIcons, drawWeaponSpecialEffect, WEAPON_ICONS } from "./combat/weapon-visuals.js";
import { stancePose, drawHeldWeapon, drawClassRing, drawSpeakingRing, isSpeaking } from "./combat/hero-weapon-look.js";
import { currentPerf } from "./perf-mode.js";
import { heroLookFor, heroSheet } from "./combat/hero-rig.js";
import { drawAnimatedHero, rigShadow } from "./combat/rig-anim.js";
import { monsterThreat, drawThreatBadge } from "./combat/monster-threat.js";
import { drawEmojiArt } from "./ui/emoji-canvas.js";
import { nightLabel } from "./night-labels.js";
import { spriteFactory, SpriteFactory } from "./sprite-factory.js";
import { stepMotion, getPose, applyPose } from "./combat/entity-motion.js";
import { spawnSheetFx } from "./combat/weapon-hit-fx.js";
import { combatSound } from "./combat/combat-audio.js";
import { drawDropCoins } from "./combat/loot-fx.js";
import { addMinesToSorter } from "./map-mines.js";
import { drawThiefSack } from "./map-thief.js";

const nowMs = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
const DEATH_ANIM_MS = 650;

export function injectEntitiesMethods(WorldMap) {
  /** 🎬 وضعية الحركة الإجرائية للكائن في هذا الإطار (مشي/تنفّس/اندفاعة/ارتداد) */
  WorldMap.prototype._poseFor = function (ent, size, key = null, sheetAnimated = false) {
    const now = nowMs();
    stepMotion(ent, now);
    // البطل المركّب يحرّك رجليه بإطاراته (sheetAnimated)، فيكفي القليل من القفز الإجرائي
    const animated = sheetAnimated || !!(key && this.images?.get?.("map:anim-" + key)?.naturalWidth);
    return getPose(ent, now, size, animated);
  };

  /**
   * 💀 سقوط الوحش عند موته بدل اختفائه فجأة: لقطة من صورته تميل وتغوص وتتلاشى.
   * الوحش نفسه قد يُعاد استخدامه عند الإحياء، لذا نحفظ ما نحتاجه فقط.
   */
  WorldMap.prototype._spawnDeathAnim = function (m) {
    if (!m) return;
    // 🔊 سقطة الوحش: أنين ثم ارتطام، والزعيم انهيار مدوٍّ
    combatSound(this, m.isBoss ? "death-boss" : "death", { x: m.x, y: m.y, scale: Math.max(0.8, Math.min(1.8, (m.radius || 16) / 16)), vol: 0.85 });
    if (!this.images?.get?.("map:" + m.imageKey)) {
      spawnSheetFx(this, "poof", m.x, m.y - (m.radius || 16) * 0.4, (m.radius || 16) * 4.2, { dur: 0.6 });
      return;
    }
    const list = this._deathAnims || (this._deathAnims = []);
    if (list.length > 24) list.shift();
    const face = m._mo ? Math.sign(m._mo.face || 1) : (m.facing || 1);
    list.push({ key: m.imageKey, x: m.x, y: m.y, r: m.radius || 16, face, t0: nowMs(), boss: !!m.isBoss });
    // 🎞️ سحابة رمل الموت المرسومة (إن حُمّلت)
    spawnSheetFx(this, "poof", m.x, m.y - (m.radius || 16) * 0.4, (m.radius || 16) * (m.isBoss ? 6 : 4.2), { dur: 0.6 });
  };

  WorldMap.prototype._drawDeathAnim = function (ctx, d, now) {
    const p = Math.min(1, (now - d.t0) / DEATH_ANIM_MS);
    const fall = 1 - Math.pow(1 - Math.min(1, p * 1.6), 3); // سقوط سريع ثم استقرار
    const foot = d.r * 0.75;
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.globalAlpha = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45;
    // ظل يصغر مع التلاشي
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.ellipse(0, d.r * 0.5, d.r * 0.7 * (1 - p * 0.5), 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // ينهار ويميل بعيدًا عن ضاربه (للخلف) ويغوص في الرمل
    ctx.translate(-d.face * fall * d.r * 0.3, foot + p * 3);
    ctx.rotate(-d.face * fall * 0.45);
    ctx.scale(d.face * (1 + 0.12 * fall), 1 - 0.45 * fall);
    ctx.translate(0, -foot);
    this._drawMapSprite?.(ctx, d.key, d.r * 2.9, foot, p < 0.25 ? 1 - p / 0.25 : 0, { frame: 7 });
    ctx.restore();
  };

  WorldMap.prototype._drawTelegraphs = function (ctx) {
    if (!this._telegraphs || this._telegraphs.length === 0) return;
    ctx.save();
    for (const t of this._telegraphs) {
      const alpha = Math.min(1, t.life / (t.maxLife || 1));
      ctx.globalAlpha = alpha * 0.35;
      if (t.w && t.h) {
        ctx.fillStyle = t.color || "#ff444466";
        ctx.fillRect(t.x, t.y, t.w, t.h);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.globalAlpha = alpha * 0.7;
        ctx.strokeRect(t.x, t.y, t.w, t.h);
      } else if (t.radius) {
        ctx.beginPath();
        ctx.arc(t.x, t.y, t.radius, 0, Math.PI * 2);
        ctx.fillStyle = t.color || "#ff444466";
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.globalAlpha = alpha * 0.7;
        ctx.stroke();
      }
    }
    ctx.restore();
  };

  /**
   * 🖼️ حجب الكيانات خارج نطاق رؤية الكاميرا (Frustum Culling) — شبكة أمان أداء
   * تستخدم camera.visible() الموجودة أصلاً في المحرك، بلا أي تغيير بصري.
   */
  WorldMap.prototype._isEntityVisible = function (x, y, margin = 150) {
    const visible = this.engine?.camera?.visible;
    if (typeof visible !== "function") return true; // بيئة بلا كاميرا (اختبارات مثلاً) — لا حجب
    return visible(x, y, margin);
  };

  /**
   * رسم جميع الكائنات مع ترتيب العمق (2.5D depth sorting).
   * الكائنات التي يبلغ عمقها (x+y) أقل تُرسم أولاً (خلف).
   */
  WorldMap.prototype._drawEntitiesSorted = function (ctx) {
    const ds = this._depthSorter;
    ds.clear();

    // إضافة الوحوش
    let caravanGuardsAlive = null;
    for (const m of this.monsters) {
      if (!m.alive) continue;
      if (!this._isEntityVisible(m.x, m.y, m.radius + 60)) continue;
      ds.add(m.x, m.y, (c) => this._drawMonsterEntity(c, m));
      if (m.isCaravanGuard) {
        if (!caravanGuardsAlive) caravanGuardsAlive = [];
        caravanGuardsAlive.push(m);
      }
    }

    // 🐫 أيقونة الجمل — تُرسم فوق حراس القافلة الأحياء لتمييزها بصرياً كقافلة تتحرك
    if (caravanGuardsAlive && caravanGuardsAlive.length > 0) {
      const cx = caravanGuardsAlive.reduce((s, g) => s + g.x, 0) / caravanGuardsAlive.length;
      const cy = caravanGuardsAlive.reduce((s, g) => s + g.y, 0) / caravanGuardsAlive.length;
      // 🧭 اتجاه حركة تقريبي مشتق من الفارق عن مركز الإطار السابق — القافلة
      // نفسها كانت أيقونة جمل ثابتة بلا أي مؤشر لوجهتها أو حلقة أرضية تُبرز
      // موقعها الدقيق وسط الحراس المتحركين.
      let dirX = 0, dirY = 0;
      if (this._caravanPrevCenter) {
        dirX = cx - this._caravanPrevCenter.x;
        dirY = cy - this._caravanPrevCenter.y;
      }
      this._caravanPrevCenter = { x: cx, y: cy };
      if (this._isEntityVisible(cx, cy, 80)) {
        ds.add(cx, cy, (c) => this._drawCaravanGroundRing(c, cx, cy, dirX, dirY));
        if (Math.abs(dirX) > 0.02) this._caravanFlip = dirX > 0; // رسمة الجمل تنظر يسارًا
        ds.add(cx, cy, (c) => this._drawCaravanIcon(c, cx, cy - 30));
      }
    } else {
      this._caravanPrevCenter = null;
    }

    // 🆘 أيقونة نداء النجدة — حمراء لمدة 60 ثانية عند مكان النداء
    if (this._tribeHelpMarker && Date.now() < this._tribeHelpMarker.expiresAt) {
      const marker = this._tribeHelpMarker;
      if (this._isEntityVisible(marker.x, marker.y, 80)) {
        ds.add(marker.x, marker.y - 30, (c) => this._drawTribeHelpMarker(c, marker));
      }
    } else if (this._tribeHelpMarker) {
      this._tribeHelpMarker = null;
    }

    // 💀 صناديق الموت — ذهب سقط من لاعبين ماتوا خارج الواحة، يظهر للجميع
    if (this._activeCrates && this._activeCrates.size > 0) {
      for (const crate of this._activeCrates.values()) {
        if (Date.now() >= crate.expiresAt) continue;
        if (!this._isEntityVisible(crate.x, crate.y, 80)) continue;
        ds.add(crate.x, crate.y - 20, (c) => this._drawDeathCrate(c, crate));
      }
    }

    // إضافة الـ drops
    for (const d of this.drops) {
      if (d.collected) continue;
      if (!this._isEntityVisible(d.x, d.y)) continue;
      ds.add(d.x, d.y, (c) => this._drawDropEntity(c, d));
    }

    addMinesToSorter(this, ds); // ⛏️

    // 🎁 إضافة صناديق الكنز
    for (const c of this.treasureChests) {
      if (c.opened) continue;
      if (!this._isEntityVisible(c.x, c.y)) continue;
      ds.add(c.x, c.y, (c2) => this._drawTreasureChestEntity(c2, c));
    }

    // إضافة الجنود
    for (const u of this.armyUnits) {
      if (!this._isEntityVisible(u.x, u.y, u.radius + 60)) continue;
      ds.add(u.x, u.y, (c) => this._drawArmyEntity(c, u));
    }

    // إضافة اللاعبين الآخرين
    for (const [, p] of this.otherPlayers) {
      if (!this._isEntityVisible(p.x, p.y, (p.radius || 20) + 100)) continue;
      // 🌿 رفيق مختبئ (يصل بعلامة hid من الخادم) يُرسم شفافًا
      ds.add(p.x, p.y, (c) => { if (p.hidden) c.globalAlpha = 0.5; this._drawOtherPlayerEntity(c, p); });
      // ⚔️ جنوده كيانات مستقلة بعمقها الخاص (يمشون خلفه ويندفعون للقتال)
      for (const t of p._troops || []) ds.add(t.x, t.y, (c) => this._drawRemoteTroop(c, p, t));
    }

    // إضافة قطاع الطرق (BR)
    if (this.mode === "battle_royale") {
      for (const b of this.bandits) {
        if (!b.alive) continue;
        if (!this._isEntityVisible(b.x, b.y, 80)) continue;
        ds.add(b.x, b.y, (c) => this._drawBanditEntity(c, b));
      }
    }

    // 💀 الوحوش الساقطة (تحت الأحياء في العمق نفسه)
    if (this._deathAnims && this._deathAnims.length) {
      const now = nowMs();
      this._deathAnims = this._deathAnims.filter((d) => now - d.t0 < DEATH_ANIM_MS);
      for (const d of this._deathAnims) {
        if (!this._isEntityVisible(d.x, d.y, d.r + 60)) continue;
        ds.add(d.x, d.y - 1, (c) => this._drawDeathAnim(c, d, now));
      }
    }

    // 🌴 النباتات والعناصر الطويلة مع الشخصيات حسب العمق (js/map-scenery.js):
    // ما يقف بطلك خلفه يصبح شفافًا فلا يضيع
    addSceneryToSorter(this, ds);
    this.addObstaclesToSorter?.(ds);

    // إضافة القائد بعمقه الحقيقي؛ مختبئًا يُرسم شفافًا
    const hidden = leaderHidden(this);
    ds.add(this.leader.x, this.leader.y + 0.5, (c) => { if (hidden) c.globalAlpha = 0.55; this.drawHero(c); });

    ds.drawAll(ctx);
  };

  /**
   * 🎬 يحدّد حالة حركة الكيان (وقوف/مشي/هجوم) اعتماداً على معطيات موجودة أصلاً —
   * بلا حاجة لتتبّع حالة جديدة معقّدة. يُستخدم مع كل استدعاءات spriteFactory.draw.
   */
  WorldMap.prototype._getAnimState = function (entity, isFighting) {
    if (isFighting) return "attack";
    const px = entity._animPrevX, py = entity._animPrevY;
    entity._animPrevX = entity.x;
    entity._animPrevY = entity.y;
    if (px === undefined) return "idle";
    const moved = Math.hypot(entity.x - px, entity.y - py) > 0.15;
    return moved ? "walk" : "idle";
  };

  /**
   * رسم وحش واحد
   */
  /** 🤖 خصم آلي في المعركة الملكية: يُرسم بطلًا كبقية اللاعبين، بشارة خطره بدل رقم الجيش */
  WorldMap.prototype._drawRivalEntity = function (ctx, m) {
    m.username = m.name;
    m.heroId = m.hero;
    m.equippedWeapon = m.weapon;
    m.weaponStarLevel = 1;
    m._noLabel = !this._claimLabelSpot(m.x, m.y); // متلاصقان: يُكتب اسم أحدهما فقط
    this._drawOtherPlayerEntity(ctx, m);
    if (m._noLabel) return;
    ctx.save();
    ctx.translate(m.x, m.y);
    const threat = this._monsterThreatFor?.(m);
    nightLabel(this, ctx, (c) => drawThreatBadge(c, threat, -m.radius - 28));
    ctx.restore();
  };

  WorldMap.prototype._drawMonsterEntity = function (ctx, m) {
    if (m._rival) { this._drawRivalEntity(ctx, m); return; }
    const useSprites = this._isometricEnabled && spriteFactory.isReady;
    const dir = SpriteFactory.vectorToDirection(
      m._chaseTarget ? m._chaseTarget.x - m.x : (m._patrolTarget ? m._patrolTarget.x - m.x : 0),
      m._chaseTarget ? m._chaseTarget.y - m.y : (m._patrolTarget ? m._patrolTarget.y - m.y : 0)
    );

    const pose = this._poseFor(m, m.radius, m.imageKey);
    const foot = m.radius * 0.75;

    ctx.save();
    ctx.translate(m.x, m.y);

    // ظل (يصغر حين يرتفع الوحش في خطوته)
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(0, m.radius * 0.5, m.radius * 0.7 * pose.shadow, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    this._drawFootDust?.(ctx, m, m.radius * 0.5, Math.max(0.7, Math.min(1.4, m.radius / 18)));

    // رسم الشخصية: صورة الوحش المرسومة إن حُمّلت، وإلا الرسم الإجرائي
    ctx.save();
    applyPose(ctx, pose, foot);
    const drewImg = this._drawMapSprite?.(ctx, m.imageKey, m.radius * 2.9, foot, pose.flash, m);
    ctx.restore();
    if (drewImg) {
      // رُسم الوحش
    } else if (useSprites) {
      const flipX = m.facing < 0;
      const spriteType =
        (m.imageKey === "monster-1" || m.imageKey === "desert-scorpion" || m.imageKey === "desert-thief" || m.imageKey === "wadi-boss" || m.imageKey === "scorpion-elite" || m.imageKey === "thief-assassin" || m.imageKey === "mountain-eagle")
          ? "wolf"
          : (m.imageKey === "monster-2" || m.imageKey === "palace-ghost" || m.imageKey === "shadow-knight" || m.imageKey === "sand-sorcerer" || m.imageKey === "war-sorcerer" || m.imageKey === "dark-sorcerer" || m.imageKey === "mystic-mage")
            ? "shadow"
            : "sandlord";
      const isAttacking = !!(m._chaseTarget && Math.hypot(m.x - m._chaseTarget.x, m.y - m._chaseTarget.y) < 30);
      const animState = this._getAnimState(m, isAttacking);
      spriteFactory.draw(ctx, spriteType, 0, 0, dir, animState, this._spriteFrame, 1.2, flipX);
    } else {
      ctx.scale(m.facing || 1, 1);
      this._drawSprite(ctx, m.imageKey, m.color, m.radius);
      ctx.scale(1 / (m.facing || 1), 1);
    }

    if (m.isThief) drawThiefSack(ctx, m);
    // زعيم الخريطة أطول من غيره: يُرفع شريطه واسمه فوق خوذته
    if (m.isMapBoss) ctx.translate(0, 36 - m.radius * 2.2);
    // HP bar
    // شريط الصحة فوق الرأس تماماً (كان يقطع الوجه/الكوفية)
    const hp = m.hp / m.maxHp;
    const mBarW = m.radius * 1.8;
    ctx.fillStyle = "rgba(40,20,8,0.55)";
    ctx.beginPath();
    ctx.roundRect(-mBarW / 2 - 1, -36, mBarW + 2, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = hp > 0.5 ? "#5fe06f" : "#ff5a4a";
    ctx.beginPath();
    ctx.roundRect(-mBarW / 2, -35, mBarW * hp, 3, 1.5);
    ctx.fill();

    // الاسم وشارة الخطر لا يتراكبان: وحشان متلاصقان يُكتب اسم أحدهما فقط
    if (this._claimLabelSpot(m.x, m.y)) {
      const threat = this._monsterThreatFor?.(m);
      nightLabel(this, ctx, (c) => {
        c.fillStyle = "#fff";
        c.font = "bold 11px Cairo, sans-serif";
        c.textAlign = "center";
        c.lineWidth = 3;
        c.strokeStyle = "rgba(40,20,8,0.75)";
        c.strokeText(m.name, 0, -42);
        c.fillText(m.name, 0, -42);

        // 💀 قوة الوحش ولون خطره مقارنةً بك
        drawThreatBadge(c, threat, -56);
      });
    }

    ctx.restore();
  };

  /**
   * 🏷️ يحجز مكان لافتة اسم في هذا الإطار؛ false إن كانت لافتة أخرى قريبة جدًا.
   * القائمة تُفرَّغ مع كل إطار جديد (الإطارات تفصلها 16ms على الأقل).
   */
  WorldMap.prototype._claimLabelSpot = function (x, y) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!this._labelSpots || now - (this._labelSpotsT || 0) > 10) {
      this._labelSpots = [];
    }
    this._labelSpotsT = now;
    for (const p of this._labelSpots) {
      if (Math.abs(p.x - x) < 56 && Math.abs(p.y - y) < 30) return false;
    }
    this._labelSpots.push({ x, y });
    return true;
  };

  /** خطر الوحش على قائدك (أرقامك تُحسب مرة كل ثانية) */
  WorldMap.prototype._monsterThreatFor = function (m) {
    if (!m || !m.alive) return null;
    const now = performance.now();
    let c = this._threatCache;
    if (!c || now - c.t > 1000) {
      c = this._threatCache = {
        t: now,
        myHit: this._modeHitDamage?.() || 1,
        myHp: this.leader?.maxHp || 120,
        myPower: this.economy?.power || 1,
      };
    }
    return monsterThreat({ monsterHp: m.maxHp, monsterDmg: m.damage, myHit: c.myHit, myHp: c.myHp, myPower: c.myPower });
  };

  /**
   * 🐫 أيقونة الجمل — تمييز بصري لقافلة الذهب المتحركة (لا تستبدل رسم الحراس أنفسهم)
   */
  WorldMap.prototype._drawCaravanIcon = function (ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    const bob = Math.sin(Date.now() * 0.002) * 3;
    // ✨ توهّج ذهبي خلف الجمل — يجعل القافلة مميزة وواضحة من مسافة على
    // الخريطة بدل رمز مسطّح يذوب وسط بقية الكيانات.
    const glowPulse = 0.5 + Math.sin(Date.now() * 0.004) * 0.15;
    const glow = ctx.createRadialGradient(0, bob, 2, 0, bob, 28);
    glow.addColorStop(0, `rgba(255,215,0,${0.35 * glowPulse})`);
    glow.addColorStop(1, "rgba(255,215,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, bob, 28, 0, Math.PI * 2);
    ctx.fill();

    drawEmojiArt(ctx, "🐫", 0, 6 + bob * 0.4, 56, { flip: !!this._caravanFlip });
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#FFD700";
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 2.5;
    ctx.font = "bold 10px Cairo, sans-serif";
    // فوق شريط صحة القافلة (map-events.js) كي لا يغطي أحدهما الآخر
    ctx.strokeText("قافلة ذهب", 0, -42);
    ctx.fillText("قافلة ذهب", 0, -42);
    ctx.restore();
  };

  /**
   * 🧭 حلقة أرضية نابضة + سهم اتجاه تقريبي — تُبرز الموقع الدقيق للقافلة
   * وسط حراسها المتحركين، وتلمّح لوجهة حركتها الحالية.
   */
  WorldMap.prototype._drawCaravanGroundRing = function (ctx, x, y, dirX, dirY) {
    ctx.save();
    ctx.translate(x, y);
    const pulse = 1 + Math.sin(Date.now() * 0.005) * 0.2;
    ctx.strokeStyle = "rgba(255,215,0,0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26 * pulse, 12 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();

    const mag = Math.hypot(dirX, dirY);
    if (mag > 0.15) {
      const angle = Math.atan2(dirY, dirX);
      ctx.rotate(angle);
      ctx.fillStyle = "#FFD700";
      ctx.beginPath();
      ctx.moveTo(34, 0);
      ctx.lineTo(24, -6);
      ctx.lineTo(24, 6);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  };

  /**
   * 💀 صندوق الموت — ذهب سقط من لاعب مات خارج الواحة، أول من يصله يأخذه
   */
  WorldMap.prototype._drawDeathCrate = function (ctx, crate) {
    ctx.save();
    ctx.translate(crate.x, crate.y - 20);
    const bob = Math.sin(Date.now() * 0.003) * 3;
    drawEmojiArt(ctx, "😱", 0, bob, 38); // حقيبة مفتوحة يتناثر منها الذهب
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 11px Cairo, sans-serif";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(40,20,8,0.8)";
    ctx.fillStyle = "#FFD700";
    const lost = String(crate.goldLost ?? "");
    const lw = ctx.measureText(lost).width;
    ctx.strokeText(lost, -7, -25 + bob);
    ctx.fillText(lost, -7, -25 + bob);
    drawEmojiArt(ctx, "🪙", lw / 2 + 2, -26 + bob, 14);
    ctx.restore();
  };

  /**
   * 🆘 أيقونة نداء النجدة — تنبيه أحمر نابض لمكان طلب أحد أعضاء القبيلة للنجدة
   */
  WorldMap.prototype._drawTribeHelpMarker = function (ctx, marker) {
    ctx.save();
    ctx.translate(marker.x, marker.y - 30);
    const pulse = 1 + Math.sin(Date.now() * 0.008) * 0.15;
    ctx.scale(pulse, pulse);
    drawEmojiArt(ctx, "🆘", 0, 0, 40);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 11px Cairo, sans-serif";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(40,10,5,0.85)";
    ctx.fillStyle = "#ff8a7a";
    ctx.strokeText(`نجدة: ${marker.playerName || ""}`, 0, -28);
    ctx.fillText(`نجدة: ${marker.playerName || ""}`, 0, -28);
    ctx.restore();
  };

  /**
   * رسم جندي واحد
   */
  WorldMap.prototype._drawArmyEntity = function (ctx, u) {
    const useSprites = this._isometricEnabled && spriteFactory.isReady;

    const unitKey = "unit-" + (u.role || "warrior");
    const pose = this._poseFor(u, u.radius, unitKey);
    const foot = u.radius * 0.6;

    ctx.save();
    ctx.translate(u.x, u.y);

    // ظل
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(0, foot, u.radius * 0.7 * pose.shadow, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    this._drawFootDust?.(ctx, u, foot, u.role === "cavalry" ? 1.1 : 0.85);

    // 🖼️ صورة الدور (مقاتل/قناص/درع/فارس/كشاف/حصار) إن حُمّلت
    ctx.save();
    applyPose(ctx, pose, foot);
    const drewImg = this._drawMapSprite?.(ctx, unitKey, u.role === "cavalry" ? 46 : 40, foot, pose.flash, u);
    ctx.restore();
    if (drewImg) {
      // رُسم الجندي
    } else if (useSprites) {
      const dir = SpriteFactory.vectorToDirection(
        u.fighting ? (u.fighting.x - u.x) : 0,
        u.fighting ? (u.fighting.y - u.y) : 0
      );
      const animState = this._getAnimState(u, !!u.fighting);
      spriteFactory.draw(ctx, "soldier", 0, 0, dir, animState, this._spriteFrame, 1, u.facing < 0);
    } else {
      ctx.scale(u.facing || 1, 1);
      this._drawSprite(ctx, "soldier-player", "#3d2b1f", u.radius);
      ctx.scale(1 / (u.facing || 1), 1);
    }

    // 🐎 شارة الدور للوحدات الخاصة (فارس/كشّاف/حصار) فوق شريط الصحة
    if (u.img && !drewImg) {
      ctx.font = "11px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(u.icon, 0, -34);
    }

    // شريط الصحة فوق الرأس (كان يقطع الوجه)
    const hp = u.hp / u.maxHp;
    const uBarW = u.radius * 1.7;
    ctx.fillStyle = "rgba(40,20,8,0.55)";
    ctx.beginPath();
    ctx.roundRect(-uBarW / 2, -30, uBarW, 4, 2);
    ctx.fill();
    ctx.fillStyle = hp > 0.5 ? "#5fe06f" : "#ffaa00";
    ctx.beginPath();
    ctx.roundRect(-uBarW / 2 + 0.5, -29.2, Math.max(0, uBarW - 1) * hp, 2.4, 1.2);
    ctx.fill();

    ctx.restore();
  };

  /** ⚔️ جندي من جيش لاعب آخر (js/combat/remote-army.js يحرّكه) */
  WorldMap.prototype._drawRemoteTroop = function (ctx, p, t) {
    const tp = this._poseFor(t, 10, "soldier-enemy");
    ctx.save();
    ctx.translate(t.x, t.y);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.ellipse(0, 5, 6 * tp.shadow, 2, 0, 0, Math.PI * 2);
    ctx.fill();
    this._drawFootDust?.(ctx, t, 4, 0.6);
    ctx.save();
    applyPose(ctx, tp, 4);
    const drew = this._drawMapSprite?.(ctx, "soldier-enemy", 28, 4, tp.flash, t);
    ctx.restore();
    if (!drew) {
      ctx.scale(t.facing || 1, 1);
      this._drawSprite(ctx, "soldier-enemy", p.color + "99", 8);
    }
    ctx.restore();
  };

  /**
   * رسم لاعب آخر
   */
  WorldMap.prototype._drawOtherPlayerEntity = function (ctx, p) {
    const useSprites = this._isometricEnabled && spriteFactory.isReady;
    // 🎬 نحسب حالة الحركة مرة واحدة للاعب الآخر ونشاركها مع جنوده الشبحيين
    // (يتحركون معاً أصلاً)، لتفادي تضارب تتبّع "آخر موضع" عند استدعائها مرتين
    const animState = this._getAnimState(p, false);

    // حليف (حزب/غارة) بعباءة زرقاء، وغيره قائد عدو
    const isAllyLeader = (this.partyMembers || []).includes(p.username) || this._raidAllies?.has(p.username) || this._coopMates?.has?.(p.username);
    const leaderKey = isAllyLeader ? "leader-ally" : "leader-enemy";
    // 🛡️ سلاحه المجهز يغيّر وقفته وما يحمله وحلقة لونه (يصل في world_players)
    const weaponId = p.equippedWeapon || "";
    const look = heroLookFor(weaponId, p.heroId);
    const pose = stancePose(this._poseFor(p, p.radius || 16, leaderKey, !!heroSheet(look.hero)), weaponId);
    const foot = (p.radius || 16) * 0.6;
    const swing = (p._mo?.atk || 0) > 0 ? 1 - p._mo.atk : null;

    ctx.save();
    ctx.translate(p.x, p.y);

    // ظل
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath();
    ctx.ellipse(0, p.radius * 0.5, p.radius * 0.7 * pose.shadow * rigShadow(p).w, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    this._drawFootDust?.(ctx, p, foot, 1);
    drawClassRing(ctx, weaponId, p.radius || 16, foot, this._glowTime || 0);

    // 🦾 البطل المركّب (لوحة البطل + السلاح في يده)، وإلا صورة القائد القديمة مع السلاح
    ctx.save();
    applyPose(ctx, pose, foot);
    ctx.translate(0, foot);
    let drewLeader = drawAnimatedHero(ctx, p, look, { height: 50, flash: pose.flash, trail: !currentPerf()?.low });
    ctx.restore();
    if (!drewLeader) {
      ctx.save();
      applyPose(ctx, pose, foot);
      const held = { weaponId, starLevel: p.weaponStarLevel || 1, radius: p.radius || 16, swing };
      drawHeldWeapon(ctx, { ...held, layer: "back" });
      drewLeader = this._drawMapSprite?.(ctx, leaderKey, 50, foot, pose.flash, p);
      if (drewLeader) drawHeldWeapon(ctx, { ...held, layer: "front" });
      ctx.restore();
    }
    if (drewLeader) {
      // رُسم القائد
    } else if (useSprites) {
      spriteFactory.draw(ctx, "leader", 0, 0, p.facing >= 0 ? "E" : "W", animState, this._spriteFrame, 1, p.facing < 0);
    } else {
      ctx.scale(p.facing || 1, 1);
      this._drawSprite(ctx, "leader-enemy", p.color, p.radius);
    }

    ctx.restore();

    // الاسم — 🏴 في غارة الاستخراج: الحليف أخضر بحلقة، والغريب أحمر
    ctx.save();
    ctx.translate(p.x, p.y);
    const inRaid = this.mode === "extraction";
    const ally = inRaid && this._raidAllies?.has(p.username);
    if (inRaid) {
      ctx.strokeStyle = ally ? "rgba(76,217,100,0.85)" : "rgba(255,77,61,0.8)";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, p.radius * 0.5, p.radius * 1.1, p.radius * 0.45, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // الأبطال صاروا بنفس الصور للحليف والخصم: لون الاسم يميّز الحليف خارج الغارة
    const nameColor = !inRaid ? (isAllyLeader ? "#9fd8ff" : "#fff") : ally ? "#7dffa0" : "#ff8a80";
    // أيقونة فئة السلاح قبل الاسم: تعرف من بعيد من الرامي ومن المحطّم
    const wIcon = WEAPON_ICONS[weaponId] ? WEAPON_ICONS[weaponId] + " " : "";
    const label = !inRaid ? wIcon + p.username : `${p.downed ? "💀" : ally ? "🤝" : "⚔️"} ${wIcon}${p.username}`;
    const showName = !p._noLabel;
    nightLabel(this, ctx, (c) => {
      c.fillStyle = nameColor;
      c.font = "bold 11px Cairo, sans-serif";
      c.textAlign = "center";
      c.strokeStyle = "rgba(0,0,0,0.7)";
      c.lineWidth = 3;
      if (inRaid) c.strokeText(label, 0, -p.radius - 10);
      if (showName) c.fillText(label, 0, -p.radius - 10);
    });
    ctx.restore();

    // HP bar
    const hp = p.hp ?? p._hp ?? 120;
    const maxHp = p.maxHp ?? 120;
    const hpRatio = Math.max(0, Math.min(1, hp / maxHp));
    const barW = p.radius * 2 + 4;
    ctx.save();
    ctx.translate(p.x, p.y - p.radius - 20);
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(-barW / 2, 0, barW, 4);
    ctx.fillStyle = hpRatio > 0.5 ? "#4cd964" : hpRatio > 0.25 ? "#ffaa00" : "#ff4444";
    ctx.fillRect(-barW / 2, 0, barW * hpRatio, 4);
    ctx.restore();

    // Power display
    if (!p._rival) {
      const effective = Math.floor((p.army_power || 0) * Math.max(0, Math.min(1, hp / maxHp)));
      ctx.save();
      ctx.translate(p.x, p.y - p.radius - 32);
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.fillRect(-28, 0, 56, 10);
      ctx.fillStyle = "#ffcc00";
      ctx.font = "bold 8px monospace";
      ctx.textAlign = "center";
      ctx.fillText(effective.toLocaleString(), 0, 8);
      ctx.restore();
    }

    // ✨ أثر السلاح الخاص (بريق/رياح/لهب…) — يُترك في وضع الأداء الموفّر
    if (weaponId && !currentPerf()?.low) {
      drawWeaponSpecialEffect(ctx, weaponId, p.x, p.y, p.weaponStarLevel || 1, this._glowTime || 0);
    }
    // 🎙️ يتكلم الآن في صوت الفريق
    if (isSpeaking(typeof window !== "undefined" ? window._voiceChat : null, p.username, this.username)) {
      drawSpeakingRing(ctx, p.x, p.y, p.radius || 16, this._glowTime || 0);
    }

    // Weapon glow
    const wStar = p.weaponStarLevel || 1;
    if (wStar >= 2) {
      drawWeaponGlow(ctx, p.x, p.y, wStar, p.radius, this._glowTime || 0);
    }
    if (wStar >= 1) {
      drawWeaponStarIcons(ctx, p.x, p.y - p.radius - 44, wStar, 8);
    }
  };

  /**
   * رسم قاطع طريق (BR)
   */
  WorldMap.prototype._drawBanditEntity = function (ctx, b) {
    const useSprites = this._isometricEnabled && spriteFactory.isReady;

    ctx.save();
    ctx.translate(b.x, b.y);

    ctx.fillStyle = "rgba(0,0,0,0.2)";
    ctx.beginPath();
    ctx.ellipse(0, 12, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 🎞️ لوحة حركة قاطع الطريق (مشي/ضربة/تألم) من لوحة صاحب المشروع، ثم البدائل القديمة
    ctx.save();
    const pose = this._poseFor(b, 14, "bandit-br");
    applyPose(ctx, pose, 14);
    const drewSheet = this._drawMapSprite?.(ctx, "bandit-br", 42, 14, pose.flash, b);
    ctx.restore();

    if (drewSheet) {
      // رُسم من اللوحة
    } else if (useSprites) {
      const animState = this._getAnimState(b, false);
      spriteFactory.draw(ctx, "bandit", 0, 0, "S", animState, this._spriteFrame, 1, b.facing < 0);
    } else {
      ctx.scale(b.facing || 1, 1);
      const banditImg = this.images.get("bandit-br");
      if (banditImg) {
        ctx.drawImage(banditImg, -14, -20, 28, 40);
      } else {
        ctx.fillStyle = "#4a4a3a";
        ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#8a7a5a";
        ctx.beginPath(); ctx.arc(0, -14, 7, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#222";
        ctx.fillRect(-8, -16, 16, 3);
        ctx.strokeStyle = "#666"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(15, -2); ctx.lineTo(25, -12); ctx.stroke();
      }
    }

    // HP bar
    const hpPct = b.hp / b.maxHp;
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(-14, -22, 28, 3);
    ctx.fillStyle = "#ff6600";
    ctx.fillRect(-14, -22, 28 * hpPct, 3);
    ctx.restore();
  };

  /**
   * رسم صندوق كنز 🎁
   */
  WorldMap.prototype._drawTreasureChestEntity = function (ctx, c) {
    const time = Date.now() * 0.003;
    const bobY = Math.sin(time + c.x * 0.01) * 3;
    const pulse = Math.sin(time * 1.5) * 0.15 + 0.85;

    ctx.save();
    ctx.translate(c.x, c.y + bobY);

    // 🟤 توهج ذهبي خلف الصندوق
    ctx.shadowColor = "#ffd700";
    ctx.shadowBlur = 18 * pulse;

    // 🖼️ صندوق الكنز المرسوم إن حُمّل
    if ((c.tier === "rare" && this._drawMapSprite?.(ctx, "prop-chest-gold", 46, 8)) || this._drawMapSprite?.(ctx, "prop-chest", 40, 8)) {
      ctx.restore();
      return;
    }

    // جسم الصندوق
    ctx.fillStyle = "#8B4513";
    ctx.beginPath();
    ctx.roundRect(-12, -10, 24, 18, 3);
    ctx.fill();

    // غطاء الصندوق
    ctx.fillStyle = "#A0522D";
    ctx.beginPath();
    ctx.roundRect(-13, -12, 26, 6, 2);
    ctx.fill();

    // إبزيم ذهبي
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#FFD700";
    ctx.beginPath();
    ctx.arc(0, -2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#DAA520";
    ctx.beginPath();
    ctx.arc(0, -2, 2, 0, Math.PI * 2);
    ctx.fill();

    // علامة استفهام فوق الصندوق
    ctx.fillStyle = "rgba(255,215,0," + (0.5 + Math.sin(time * 2) * 0.3) + ")";
    ctx.font = "bold 12px Cairo, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("❓", 0, -14);

    ctx.restore();
  };

  /**
   * رسم drop
   */
  WorldMap.prototype._drawDropEntity = function (ctx, d) {
    if (drawDropCoins(ctx, d)) return;
    ctx.save();
    ctx.translate(d.x, d.y);

    // Glow effect
    ctx.shadowColor = "#f1c40f";
    ctx.shadowBlur = 8;
    ctx.fillStyle = d.gold > 0 ? "#FFD700" : "#f1c40f";
    ctx.beginPath();
    const bobY = Math.sin(Date.now() * 0.003 + d.x) * 2;
    ctx.arc(0, bobY - 4, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Inner highlight
    ctx.fillStyle = "#fff8dc";
    ctx.beginPath();
    ctx.arc(-2, bobY - 6, 3, 0, Math.PI * 2);
    ctx.fill();

    // Label
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px Cairo";
    ctx.textAlign = "center";
    if (d.gold > 0 && d.money <= 0) {
      ctx.fillText("🪙", 0, -14);
    } else if (d.gold > 0) {
      ctx.fillText("+" + d.money + " 💵🪙", 0, -14);
    } else {
      ctx.fillText("+" + d.money, 0, -14);
    }
    ctx.restore();
  };
}

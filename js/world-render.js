import { drawWeaponGlow, drawWeaponStarIcons, drawWeaponOnHero, drawWeaponSpecialEffect } from "./combat/weapon-visuals.js";
import { spriteFactory, SpriteFactory } from "./sprite-factory.js";
import { auraColor, auraId, drawAura } from "./cosmetics-catalog.js";
import { applyPose } from "./combat/entity-motion.js";
import { drawSafeFort, drawSafeFortArt } from "./world-ground.js";
import { stancePose, drawHeldWeapon, drawClassRing, drawSpeakingRing, isSpeaking } from "./combat/hero-weapon-look.js";
import { heroLookFor, heroSheet } from "./combat/hero-rig.js";
import { drawAnimatedHero, rigShadow } from "./combat/rig-anim.js";
import { currentPerf } from "./perf-mode.js";

export function injectRenderMethods(WorldMap) {
  WorldMap.prototype.syncWeaponVisuals = function () {
    const weapons = this.army?.weapons || [];
    const equipped = weapons.find(w => w.id === this._equippedWeapon);
    if (equipped && equipped.owned) {
      this._weaponStarLevel = equipped.level || 1;
      this._weaponGemLevel = equipped.gemLevel || 1;
    } else {
      this._weaponStarLevel = 0;
      this._weaponGemLevel = 0;
    }
  };

  WorldMap.prototype.drawHero = function (ctx) {
    const l = this.leader;
    const useSprites = this._isometricEnabled && spriteFactory.isReady;
    const weaponId = this._equippedWeapon || "";
    // 🛡️ وقفة البطل حسب فئة سلاحه (js/combat/hero-weapon-look.js)
    const look = heroLookFor(weaponId, this._heroId);
    const pose = stancePose(this._poseFor ? this._poseFor(l, l.radius, "leader-player", !!heroSheet(look.hero)) : null, weaponId);
    const foot = l.radius * 0.6;
    const swing = (l._mo?.atk || 0) > 0 ? 1 - l._mo.atk : null;
    let heldOk = false;

    ctx.save();
    ctx.translate(l.x, l.y);

    // ظل (يتسع مع خطوة الجري ويخفت حين يرتفع الجسد)
    const sh = rigShadow(l);
    ctx.fillStyle = `rgba(0,0,0,${(0.3 * sh.a).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(0, foot, l.radius * 0.8 * (pose?.shadow ?? 1) * sh.w, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    this._drawFootDust?.(ctx, l, l.radius * 0.6, 1.2);
    // 🎭 هالتي المجهزة من خزانة الأشكال
    drawAura(ctx, auraColor(this._myCosmetics), l.radius, performance.now(), auraId(this._myCosmetics));
    drawClassRing(ctx, weaponId, l.radius, foot, this._glowTime || 0);

    // Glow للسلاح إذا كان 2★+
    if (this._weaponStarLevel >= 2) {
      drawWeaponGlow(ctx, 0, 0, this._weaponStarLevel, l.radius, this._glowTime || 0);
    }

    // 🖼️ صورة القائد المرسومة إن حُمّلت، وإلا الرسم الإجرائي
    // 🎬 الحركة الإجرائية: خطوة، تنفّس، استدارة ناعمة، اندفاعة الهجوم، ارتداد الضربة
    // 🦾 البطل المركّب: لوحة حركة البطل (حسب فئة السلاح) + صورة السلاح في يده لكل إطار
    const rigged = (() => {
      ctx.save();
      if (pose) applyPose(ctx, pose, foot);
      else ctx.scale(l.facing || 1, 1);
      ctx.translate(0, foot);
      const ok = drawAnimatedHero(ctx, l, look, { height: 52, flash: pose?.flash || 0, trail: !currentPerf()?.low });
      ctx.restore();
      return ok;
    })();
    if (rigged) heldOk = true;
    const drewImg = rigged || (() => {
      ctx.save();
      if (pose) applyPose(ctx, pose, foot);
      else ctx.scale(l.facing || 1, 1);
      const held = { weaponId, starLevel: this._weaponStarLevel || 1, radius: l.radius, swing };
      const backOk = drawHeldWeapon(ctx, { ...held, layer: "back" });
      const ok = this._drawMapSprite?.(ctx, "leader-player", 52, foot, pose?.flash || 0, l);
      heldOk = !!ok && backOk && drawHeldWeapon(ctx, { ...held, layer: "front" });
      ctx.restore();
      return ok;
    })();
    if (drewImg) {
      // رُسم القائد
    } else if (useSprites) {
      // تحديد الاتجاه من الحركة
      let dx = 0, dy = 0;
      if (l.fighting) {
        dx = l.fighting.x - l.x;
        dy = l.fighting.y - l.y;
      } else if (l.path && l.pathIdx < l.path.length) {
        dx = l.path[l.pathIdx].x - l.x;
        dy = l.path[l.pathIdx].y - l.y;
      }
      const dir = SpriteFactory.vectorToDirection(dx, dy);
      const animState = this._getAnimState(l, !!l.fighting);
      spriteFactory.draw(ctx, "leader", 0, 0, dir, animState, this._spriteFrame, 1.3, l.facing < 0);
    } else {
      // Fallback: الكود الأصلي
      ctx.scale(l.facing || 1, 1);
      this._drawSprite(ctx, "leader-player", "#2c1810", l.radius);
      ctx.scale(1 / (l.facing || 1), 1);

      // تاج ذهبي
      ctx.fillStyle = "#f5d76e";
      ctx.fillRect(-6, -l.radius - 8, 12, 8);
    }

    // Rage glow عندما HP < 30%
    const hpRatio = l.hp / l.maxHp;
    if (hpRatio < 0.3 && l.fighting) {
      const ragePulse = 0.3 + 0.2 * Math.sin(Date.now() * 0.008);
      ctx.save();
      ctx.shadowColor = "#ff0000";
      ctx.shadowBlur = 20 * ragePulse;
      ctx.fillStyle = `rgba(255,0,0,${ragePulse * 0.15})`;
      ctx.beginPath();
      ctx.arc(0, 0, l.radius * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // HP bar
    const hp = l.hp / l.maxHp;
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(-l.radius, -l.radius - 18, l.radius * 2, 4);
    ctx.fillStyle = hp > 0.5 ? "#4cd964" : "#ff4444";
    ctx.fillRect(-l.radius, -l.radius - 18, l.radius * 2 * hp, 4);

    ctx.restore();

    // 🎙️ يتكلم الآن في صوت الفريق
    if (isSpeaking(typeof window !== "undefined" ? window._voiceChat : null, this.username, this.username)) {
      drawSpeakingRing(ctx, l.x, l.y, l.radius, this._glowTime || 0);
    }

    // 🗡️ السلاح في اليد رُسم مع الجسد؛ إن لم تجهز صورته بعد: الأيقونة العائمة القديمة
    if (this._equippedWeapon && heldOk) {
      drawWeaponSpecialEffect(ctx, this._equippedWeapon, l.x, l.y, this._weaponStarLevel || 1, this._glowTime || 0);
    } else if (this._equippedWeapon) {
      // السلاح يتبع جسد القائد ويتأرجح نحو الهدف لحظة الضربة
      const atk = l._mo?.atk || 0;
      drawWeaponOnHero(ctx, this._equippedWeapon, l.x + (pose?.ox || 0), l.y + (pose?.oy || 0), l.radius, this._weaponStarLevel || 1, this._glowTime || 0,
        atk > 0 ? { swing: 1 - atk, dir: (l._mo?.ax || 0) >= 0 ? 1 : -1 } : null);
    }

    if (this._weaponStarLevel >= 1) {
      drawWeaponStarIcons(ctx, l.x, l.y - l.radius - 28, this._weaponStarLevel, 8);
    }
  };

  WorldMap.prototype.drawArmy = function (ctx) {
    for (const u of this.armyUnits) {
      ctx.save();
      ctx.translate(u.x, u.y);

      // ظل
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.beginPath();
      ctx.ellipse(0, u.radius * 0.6, u.radius * 0.7, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      // قلب الاتجاه
      ctx.scale(u.facing || 1, 1);
      this._drawSprite(ctx, "soldier-player", "#3d2b1f", u.radius);
      ctx.scale(1 / (u.facing || 1), 1);

      const hp = u.hp / u.maxHp;
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(-u.radius, -u.radius - 10, u.radius * 2, 3);
      ctx.fillStyle = hp > 0.5 ? "#4cd964" : "#ffaa00";
      ctx.fillRect(-u.radius, -u.radius - 10, u.radius * 2 * hp, 3);

      ctx.restore();
    }
  };

  WorldMap.prototype.drawMonsters = function (ctx) {
    for (const m of this.monsters) {
      if (!m.alive) continue;
      ctx.save();
      ctx.translate(m.x, m.y);

      // ظل
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.beginPath();
      ctx.ellipse(0, m.radius * 0.5, m.radius * 0.7, 3, 0, 0, Math.PI * 2);
      ctx.fill();

      // قلب الاتجاه
      ctx.scale(m.facing || 1, 1);
      this._drawSprite(ctx, m.imageKey, m.color, m.radius);
      ctx.scale(1 / (m.facing || 1), 1);

      const hp = m.hp / m.maxHp;
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(-m.radius, -m.radius - 12, m.radius * 2, 4);
      ctx.fillStyle = hp > 0.5 ? "#4cd964" : "#ff4444";
      ctx.fillRect(-m.radius, -m.radius - 12, m.radius * 2 * hp, 4);

      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px Cairo, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(m.name, 0, -m.radius - 18);

      ctx.restore();
    }
  };

  /**
   * 🛡️ المنطقة الآمنة (الواحة المحصّنة) — مرسومة الآن بصرياً على الخريطة.
   * كانت `this.safeZone` تُستخدم في منطق الدفاع فقط (isInSafeZone) بلا أي
   * تمثيل مرئي، فلم يكن اللاعب يعرف أين ينتهي الحماية. الرسم: ملء أخضر
   * شفيف + حدود ذهبية نابضة + تسمية "منطقة آمنة"، ويتغيّر اللون إلى الذهبي
   * الصلب عندما يكون بطلك داخلها ليشعر بالفارق فوراً.
   */
  WorldMap.prototype.drawSafeZone = function (ctx, part = "back") {
    // 🏜️ لا منطقة آمنة في باتل رويال ولا في أوضاع الحرب — الواحة تخصّ الخريطة الرئيسية فقط.
    if (this.mode === "battle_royale" || this._activeMode) return;
    const z = this.safeZone;
    if (!z || !z.w) return;
    // 🛡️ حصن مسوّر بمنظور 2.5D على المربع نفسه الذي يتحقق منه الخادم (js/world-ground.js)
    const inside = this.isInSafeZone(this.leader.x, this.leader.y);
    // 🏰 صورة الحصن (منظور 2.5D) إن حُمّلت، وإلا الحصن المرسوم برمجيًا
    if (drawSafeFortArt(this, ctx, z, inside, Date.now(), part)) return;
    if (part === "back" && z.shape !== "diamond") {
      // 🌴 نخيل الواحة حول الأسوار (زينة بلا تصادم)
      const cx = z.x + z.w / 2, cy = z.y + z.h / 2, R = z.w / 2 + 105;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.39;
        ctx.save();
        ctx.translate(cx + Math.cos(a) * R, cy + Math.sin(a) * R * 0.9);
        if (i % 2) ctx.scale(-1, 1);
        this._drawMapSprite?.(ctx, "prop-palm", 78 + (i % 3) * 10, 0);
        ctx.restore();
      }
    }
    drawSafeFort(ctx, z, inside, Date.now(), part);
  };

  WorldMap.prototype.drawDrops = function (ctx) {
    for (const d of this.drops) {
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.fillStyle = "#f1c40f";
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 10px Cairo";
      ctx.textAlign = "center";
      ctx.fillText("+" + d.money, 0, -14);
      ctx.restore();
    }
  };

  WorldMap.prototype.drawProjectiles = function (ctx) {
    ctx.fillStyle = "#e74c3c";
    for (const p of this.projectiles) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  WorldMap.prototype.drawWorldFx = function (ctx) {
    for (const fx of this.worldFx) {
      const alpha = fx.life / fx.maxLife;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fx.color;
      ctx.font = `bold ${fx.size || 14}px Cairo, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(fx.text, fx.x, fx.y - (1 - alpha) * 20);
      ctx.globalAlpha = 1;
    }
  };
}

"use strict";

import { spawnWeaponHit, hitStyleFor, updateHitFx, drawHitFx } from "./weapon-hit-fx.js";

export function drawPathLine(worldMap, ctx, _cam) {
  const h = worldMap.leader;

  if (worldMap._pvpAttackTarget) {
    const t = worldMap._pvpAttackTarget;
    ctx.save();
    ctx.strokeStyle = "rgba(255,50,50,0.5)";
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(h.x, h.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // خط متقطع متحرك (نبض)
    const pulse = 0.5 + 0.5 * Math.sin(Date.now() * 0.005);
    ctx.strokeStyle = `rgba(255,200,50,${pulse * 0.3})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(h.x, h.y);
    ctx.lineTo(t.x, t.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (h.path && h.pathIdx < h.path.length && worldMap._moveTargetX != null) {
    ctx.save();
    ctx.strokeStyle = "rgba(80,220,100,0.25)";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(h.x, h.y);
    ctx.lineTo(worldMap._moveTargetX, worldMap._moveTargetY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
}

// ==================== جزيئات الضربات ====================

/**
 * ضربة عامة (تُبقي التوقيع القديم): تأثير السلاح المجهز إن وُجد، وإلا لكمة.
 * التأثيرات الخاصة بكل سلاح في weapon-hit-fx.js.
 */
export function spawnHitEffect(worldMap, x, y, isCrit, weaponId, fromX, fromY) {
  // 🎯 Hit-stop بصري فقط عند الضربة الحرجة — 4 إطارات (~66ms عند 60fps)
  if (isCrit && worldMap.engine) {
    worldMap.engine.freeze = 4;
  }
  return spawnWeaponHit(worldMap, { x, y, fromX, fromY, style: hitStyleFor(weaponId), isCrit });
}

export function spawnMonsterDeathEffect(worldMap, monster) {
  const count = 12;
  const isBoss = monster.isBoss;
  const total = isBoss ? 30 : count;
  for (let i = 0; i < total; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = isBoss ? 60 + Math.random() * 200 : 30 + Math.random() * 100;
    const colors = isBoss
      ? ["#ffd700", "#ff6b35", "#ff4444", "#fff8dc"]
      : ["#d4a76a", "#c0392b", "#e67e22"];
    worldMap._pvpParticles.push({
      x: monster.x, y: monster.y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 50,
      life: 0.8 + Math.random() * 0.6,
      maxLife: 1.4,
      r: isBoss ? 3 + Math.random() * 6 : 2 + Math.random() * 3,
      color: colors[Math.floor(Math.random() * colors.length)],
      gravity: 100,
      spark: isBoss,
    });
  }
}

export function spawnComboEffect(worldMap, x, y, comboCount) {
  const text = comboCount >= 5 ? `🔥 COMBO x${comboCount}!` : `⚡ x${comboCount}`;
  const color = comboCount >= 5 ? "#ff4444" : comboCount >= 3 ? "#ffaa00" : "#4cd964";
  const size = Math.min(comboCount, 10) * 2 + 14;
  worldMap.worldFx.push({
    x, y,
    text,
    color,
    life: 1.5,
    maxLife: 1.5,
    size,
    isCombo: true,
  });
}

export function spawnXpBurst(worldMap, x, y, amount) {
  for (let i = 0; i < 4; i++) {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.8;
    const speed = 30 + Math.random() * 40;
    worldMap._pvpParticles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.6 + Math.random() * 0.3,
      maxLife: 0.9,
      r: 2 + Math.random() * 2,
      color: "#a855f7",
      gravity: -20,
      spark: false,
    });
  }
  worldMap.worldFx.push({
    x, y,
    text: `✨ +${amount} XP`,
    color: "#a855f7",
    life: 1.2,
    maxLife: 1.2,
  });
}

// ==================== PvP legacy functions ====================

export function spawnPvPParticles(worldMap, x, y) {
  for (let i = 0; i < 2; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 30 + Math.random() * 60;
    worldMap._pvpParticles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 20,
      life: 0.4 + Math.random() * 0.3,
      maxLife: 0.7,
      r: 1 + Math.random() * 2,
      color: Math.random() < 0.5 ? "#d4a76a" : "#ffdd44",
      gravity: 50,
      spark: false,
    });
  }
}

export function updatePvPParticles(worldMap, dt) {
  updateHitFx(worldMap, dt);
  const particles = worldMap._pvpParticles;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    if (p.drag) {
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k;
      p.vy *= k;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += (p.gravity ?? 50) * dt;
    if (p.spin) p.rot = (p.rot || 0) + p.spin * dt;
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
    }
  }
}

export function drawPvPParticles(worldMap, ctx) {
  const particles = worldMap._pvpParticles;
  if (particles.length) {
    ctx.save();
    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.shadowBlur = 0;
      if (p.spark) {
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 6;
      }
      switch (p.shape) {
        case "spark": {
          // شرارة ممدودة على اتجاه سرعتها
          const sp = Math.hypot(p.vx, p.vy) || 1;
          const len = Math.min(14, 3 + sp * 0.035) * (0.5 + alpha * 0.5);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.r;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - (p.vx / sp) * len, p.y - (p.vy / sp) * len);
          ctx.stroke();
          break;
        }
        case "chip": {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot || 0);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.r, -p.r * 0.45, p.r * 2, p.r * 0.9);
          ctx.restore();
          break;
        }
        case "smoke": {
          const grow = 1 + (1 - alpha) * 1.6;
          ctx.globalAlpha = alpha * 0.7;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * grow, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case "ember": {
          ctx.globalCompositeOperation = "lighter";
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * (0.4 + alpha * 0.6), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalCompositeOperation = "source-over";
          break;
        }
        default:
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r * alpha, 0, Math.PI * 2);
          ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  drawHitFx(worldMap, ctx);
}

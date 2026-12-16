"use strict";
const { pointInSafeZone } = require("./safeZone");

const { getEnemyForLevel, calculateEnemyPower } = require("../data/enemies");
const metrics = require("../metrics");
const { MONSTER_TICK_MS, createMonsterBroadcaster } = require("./monsterSync");

// 🏜️ عاصفة رملية عالمية — كل 20 دقيقة لمدة 90 ثانية، رؤية أقل ووحوش نادرة x2
const SANDSTORM_INTERVAL_MS = 20 * 60 * 1000;
const SANDSTORM_DURATION_MS = 90 * 1000;
const SANDSTORM_WARNING_MS = 15 * 1000; // تحذير قبل 15 ثانية من البدء

function createCombatLoop(deps) {
  const { TICK_MS, worldMonsters, worldClients, SAFE_ZONE, WORLD_W2, WORLD_H2, broadcastBus, isOwner = true, caravanManager = null } = deps;

  let lastTickTime = performance.now();
  let globalSandstormActive = false;

  function getAveragePlayerLevel() {
    const clients = Array.from(worldClients.values());
    if (clients.length === 0) return 1;
    const total = clients.reduce((sum, c) => sum + (c.level || 1), 0);
    return Math.floor(total / clients.length);
  }

  function spawnMonster(id, nearOasis = false) {
    let x, y;
    let tries = 0;
    do {
      if (nearOasis && tries < 25) {
        const angle = Math.random() * Math.PI * 2;
        const dist = 260 + Math.random() * 260;
        x = Math.max(150, Math.min(WORLD_W2 - 150, (WORLD_W2 / 2) + Math.cos(angle) * dist));
        y = Math.max(150, Math.min(WORLD_H2 - 150, (WORLD_H2 / 2) + Math.sin(angle) * dist));
      } else {
        x = 150 + Math.random() * (WORLD_W2 - 300);
        y = 150 + Math.random() * (WORLD_H2 - 300);
      }
      tries++;
    } while (pointInSafeZone(SAFE_ZONE, x, y) || pointInSafeZone(SAFE_ZONE, x, y + 60));
    const playerLevel = getAveragePlayerLevel();
    const enemy = getEnemyForLevel(playerLevel);
    const scaled = calculateEnemyPower(enemy, playerLevel);
    return {
      id,
      enemyId: enemy.id,
      name: enemy.name,
      color: enemy.color,
      radius: enemy.radius,
      hp: scaled.hp,
      maxHp: scaled.hp,
      damage: scaled.damage,
      rewardMoney: scaled.reward.cash || 5,
      rewardGold: scaled.reward.gold || 1,
      // 📜💎 المخطوطات والجواهر المعلنة في تعريف الوحش (data/enemies.js) — كانت
      // تُفقد هنا ولا تصل إلى computeMonsterReward، فلا تُمنح للاعب أبدًا
      rewardScrolls: scaled.reward.scrolls || 0,
      rewardGems: scaled.reward.gems || 0,
      isBoss: !!enemy.isBoss,
      x, y, spawnX: x, spawnY: y,
      alive: true, respawnTimer: 0,
      _spawnTime: Date.now(),
    };
  }

  function gameTick() {
    const now = performance.now();
    const drift = now - lastTickTime - TICK_MS;
    if (metrics.enabled) {
      metrics.setTickDrift(drift);
    }
    lastTickTime = now;

    // Dynamic tick: إذا ما فيه عملاء عالم، نوفر CPU
    if (worldClients.size === 0) return;
  }

  function initWorldMonsters() {
    // 🐫 حراس القافلة قد يُضافون عند الإقلاع قبل أول لاعب: لا يمنعون توليد وحوش البرية
    // (كان أي حارس في القائمة يجعل العالم بلا وحوش عادية حتى إعادة تشغيل الخادم)
    if (worldMonsters.some((m) => !m.isCaravanGuard)) return;
    for (let i = 0; i < 18; i++) {
      // أول 6 وحوش حول محيط الواحة لتظهر فوراً عند الخروج من المنطقة الآمنة
      worldMonsters.push(spawnMonster(i, i < 6));
    }
  }

  // Self-correcting tick loop — يعوّض الـ drift تلقائياً
  let tickTimer = null;
  let expectedTickTime = performance.now();

  function scheduleNextTick() {
    const now = performance.now();
    const drift = now - expectedTickTime;
    const nextDelay = Math.max(0, TICK_MS - drift);
    expectedTickTime += TICK_MS;
    tickTimer = setTimeout(() => {
      gameTick();
      scheduleNextTick();
    }, nextDelay);
  }

  // 🌐 نسخ التحجيم الأفقي غير المالكة للمحاكاة (isOwner=false) لا تُشغّل حلقات المحاكاة إطلاقاً —
  // فقط تُرحّل ما يصلها عبر broadcastBus. النسخة الافتراضية (نسخة واحدة، isOwner=true) لا تتأثر.
  if (isOwner) {
    scheduleNextTick();
  }

  // 🐺 وحوش العالم تتحرك وتُبث 10 مرات/ث (كانت 3 مرات): أقل من فاصل الرسم المتأخر
  // في الجوال، فلا يصل الوحش لآخر لقطة ويقف ثم يقفز.
  const DT = MONSTER_TICK_MS / 1000;
  const nextMonsterMessage = createMonsterBroadcaster();
  const monsterInterval = isOwner ? setInterval(() => {
    // 🐫 حراس القافلة يتحركون كوحدة واحدة من A إلى B (وليس دورية عشوائية حول
    // نقطة الظهور) — يُحدَّثون هنا مرة واحدة قبل حلقة الوحوش العادية.
    if (caravanManager) caravanManager.stepCaravanGuards(DT);

    for (const m of worldMonsters) {
      if (!m.alive) {
        // 🏜️ أثناء العاصفة الرملية العالمية: الوحوش تُعاد x2 أسرع (أشبه بمضاعفة الظهور)
        m.respawnTimer -= globalSandstormActive ? DT * 2 : DT;
        if (m.respawnTimer <= 0) {
          if (m.isCaravanGuard) continue; // حراس القافلة لا يُعاد إحياؤهم — القافلة تنتهي بموتهم
          m.alive = true; m.hp = m.maxHp;
          m.x = m.spawnX; m.y = m.spawnY;
          m._spawnTime = Date.now();
        }
      } else if (!m.isCaravanGuard) {
        if (!m._patrolTarget || Math.hypot(m.x - m._patrolTarget.x, m.y - m._patrolTarget.y) < 12) {
          m._patrolTarget = {
            x: m.spawnX + (Math.random() - 0.5) * 150,
            y: m.spawnY + (Math.random() - 0.5) * 150,
          };
          m._patrolSpeed = 12 + Math.random() * 8;
        }
        const dx = m._patrolTarget.x - m.x;
        const dy = m._patrolTarget.y - m.y;
        const dist = Math.hypot(dx, dy);
        if (dist > 2) {
          const step = Math.min(dist, (m._patrolSpeed || 16) * DT);
          m.x += (dx / dist) * step;
          m.y += (dy / dist) * step;
        }
      }
      if (m._shieldTimer !== undefined) m._shieldTimer = Math.max(0, m._shieldTimer - DT);
      if (m._phaseTimer !== undefined) m._phaseTimer = Math.max(0, m._phaseTimer - DT);
      if (m._sandstormTimer !== undefined) m._sandstormTimer = Math.max(0, m._sandstormTimer - DT);
    }
    // 📡 القائمة الكاملة عند تغيّر التشكيلة، وإلا المواضع فقط (server/logic/monsterSync.js)
    if (worldClients.size === 0) return;
    const out = nextMonsterMessage(worldMonsters);
    const msg = JSON.stringify(out);
    worldClients.forEach((c) => { if (c.ws.readyState === 1 && !c._disconnectedAt) c.ws.send(msg); });
    if (broadcastBus) broadcastBus.publish(out.type, out);
  }, MONSTER_TICK_MS) : null;

  const poisonInterval = isOwner ? setInterval(() => {
    worldClients.forEach((c, name) => {
      if (!c._poisonEffects || c._poisonEffects.length === 0) return;
      if (c.hp <= 0) { c._poisonEffects = []; return; }
      let totalDmg = 0;
      for (let i = c._poisonEffects.length - 1; i >= 0; i--) {
        const p = c._poisonEffects[i];
        p.timer -= 0.3;
        const dmg = Math.floor(p.dps * 0.3);
        if (dmg > 0) totalDmg += dmg;
        if (p.timer <= 0) c._poisonEffects.splice(i, 1);
      }
      if (totalDmg > 0) {
        c.hp = Math.max(0, c.hp - totalDmg);
        const poisonMsg = JSON.stringify({ type: "poison_tick", username: name, hp: Math.floor(c.hp), maxHp: c.maxHp || 120, damage: totalDmg });
        worldClients.forEach((cl) => { if (cl.ws.readyState === 1) cl.ws.send(poisonMsg); });
        if (broadcastBus) broadcastBus.publish("poison_tick", { username: name, hp: Math.floor(c.hp), maxHp: c.maxHp || 120, damage: totalDmg });
      }
    });
  }, 300) : null;

  // 🏜️ عاصفة رملية عالمية — تبث لجميع المتصلين، وتُدار على النسخة المالكة فقط
  function broadcastToAll(message) {
    const msg = JSON.stringify(message);
    worldClients.forEach((c) => { if (c.ws.readyState === 1) c.ws.send(msg); });
  }

  function scheduleNextSandstorm() {
    setTimeout(() => {
      broadcastToAll({ type: "sandstorm_warning" });
      setTimeout(() => {
        globalSandstormActive = true;
        broadcastToAll({ type: "sandstorm_start", durationMs: SANDSTORM_DURATION_MS });
        setTimeout(() => {
          globalSandstormActive = false;
          broadcastToAll({ type: "sandstorm_end" });
          scheduleNextSandstorm();
        }, SANDSTORM_DURATION_MS);
      }, SANDSTORM_WARNING_MS);
    }, SANDSTORM_INTERVAL_MS - SANDSTORM_WARNING_MS);
  }
  if (isOwner) scheduleNextSandstorm();

  function isSandstormActive() {
    return globalSandstormActive;
  }

  return {
    tickTimer,
    monsterInterval,
    poisonInterval,
    initWorldMonsters,
    gameTick,
    isSandstormActive,
  };
}

module.exports = { createCombatLoop };

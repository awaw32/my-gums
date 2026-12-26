"use strict";
const { pointInSafeZone } = require("./safeZone");

const { getEnemyForLevel, calculateEnemyPower } = require("../data/enemies");
const metrics = require("../metrics");
const { MONSTER_TICK_MS, createMonsterBroadcaster, wantsWorldMonsters } = require("./monsterSync");
const { AGGRO_RANGE, eligiblePlayers, stepWildMonster, stepCaravanGuard, resetCombatState } = require("./monsterCombat");
const { stormAt, STORM_AGGRO_MULT } = require("./worldClock");
const mapCover = require("./mapCover");

/** وحوش لا تُحيا بعد موتها: تنتهي بنهاية حدثها (قافلة/زعيم الخريطة) */
function isEventMonster(m) {
  return !!(m.isCaravanGuard || m.isRaider || m.isMapBoss || m.isThief);
}

/** رسالة هجمات الوحوش في هذه الدورة: [[id, dmg, [أهداف], قدرة, نصف قطر]] */
function attacksMessage(events, now = Date.now()) {
  return {
    type: "mon_atk", t: now,
    a: events.map((e) => [e.id, e.dmg || 0, e.tg || [], e.ab || "", e.r || 0]),
  };
}

function createCombatLoop(deps) {
  const { TICK_MS, worldMonsters, worldClients, SAFE_ZONE, WORLD_W2, WORLD_H2, broadcastBus, isOwner = true, caravanManager = null, mapBoss = null, mapChests = null, mapMines = null, mapThief = null, mapTreasure = null } = deps;

  let lastTickTime = performance.now();
  let globalSandstormActive = false;
  let stormPhase = null; // آخر مرحلة أُعلنت (null = لم تبدأ الدورات بعد)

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
  function sendAll(out, filter = wantsWorldMonsters) {
    const msg = JSON.stringify(out);
    worldClients.forEach((c) => { if (c.ws.readyState === 1 && !c._disconnectedAt && filter(c)) c.ws.send(msg); });
    if (broadcastBus) broadcastBus.publish(out.type, out);
  }

  /** 🏜️ العاصفة الرملية من ساعة العالم (server/logic/worldClock.js): تُعلن عند تغيّر مرحلتها */
  function stepSandstorm(now) {
    const st = stormAt(now);
    globalSandstormActive = st.phase === "active";
    if (st.phase === stormPhase) return;
    const prev = stormPhase;
    stormPhase = st.phase;
    if (st.phase === "warning") sendAll({ type: "sandstorm_warning", startsAt: st.startsAt, now });
    else if (st.phase === "active") sendAll({ type: "sandstorm_start", durationMs: st.endsAt - now, now });
    else if (prev === "active") sendAll({ type: "sandstorm_end", now });
  }

  /** دورة وحوش واحدة (10/ث). مفصولة عن المؤقّت لتُختبر مباشرة. */
  function monsterStep(dt = DT, now = Date.now()) {
    const events = [];
    stepSandstorm(now);
    const aggro = globalSandstormActive ? AGGRO_RANGE * STORM_AGGRO_MULT : AGGRO_RANGE;
    // 🐫 القافلة: حراسها يتحركون كوحدة A→B، وقطاع الطرق يهاجمونها
    if (caravanManager) {
      const ev = caravanManager.stepCaravanGuards(dt, now);
      if (Array.isArray(ev)) events.push(...ev);
    }
    const players = eligiblePlayers(worldClients, SAFE_ZONE);
    for (const m of worldMonsters) {
      if (!m.alive) {
        if (isEventMonster(m)) continue;
        // 🏜️ أثناء العاصفة الرملية العالمية: الوحوش تُعاد x2 أسرع (أشبه بمضاعفة الظهور)
        m.respawnTimer -= globalSandstormActive ? dt * 2 : dt;
        if (m.respawnTimer <= 0) {
          m.alive = true; m.hp = m.maxHp = m._baseHp || m.maxHp;
          m.x = m.spawnX; m.y = m.spawnY;
          m._spawnTime = now;
          resetCombatState(m);
        }
      } else if (m.isMapBoss || m.isRaider || m.isThief) {
        // يحرّكها حدثها (mapBoss / caravanManager / mapThief)
      } else if (m.isCaravanGuard) {
        const ev = stepCaravanGuard(m, players, dt, now);
        if (ev) events.push(ev);
      } else {
        // ⚔️ يطارد أقرب لاعب متصل (أو من ضربه) ويضربه، ويعود لموطنه إن ابتعد
        const ev = stepWildMonster(m, players, dt, now, SAFE_ZONE, Math.random, aggro);
        if (ev) events.push(ev);
      }
      // 👹 الزعيم يزأر فيكشف المختبئين حوله (server/logic/mapCover.js)
      if (m.alive && m.isBoss) {
        const roar = mapCover.bossRoar(m, players.map((p) => p.c), now);
        if (roar) events.push(roar);
      }
      if (m._shieldTimer !== undefined) m._shieldTimer = Math.max(0, m._shieldTimer - dt);
      if (m._phaseTimer !== undefined) m._phaseTimer = Math.max(0, m._phaseTimer - dt);
      if (m._sandstormTimer !== undefined) m._sandstormTimer = Math.max(0, m._sandstormTimer - dt);
    }
    // 👹 زعيم الخريطة الجماعي: الجدولة والضربة الأرضية
    if (mapBoss) {
      const ev = mapBoss.step(dt, now);
      if (Array.isArray(ev)) events.push(...ev);
    }
    // 🎁 صناديق جديدة ظهرت مكان ما فُتح
    mapThief?.step(dt, now); // 🏃 لص الذهب الهارب
    mapTreasure?.step(now); // 🗺️ حفر الكنز مع الفريق
    mapMines?.step(now); // ⛏️ جمع المناجم والتنافس عليها
    if (mapChests && mapChests.step().length && worldClients.size) sendAll(mapChests.listMessage(), () => true);
    if (worldClients.size === 0) return events;
    // 📡 القائمة الكاملة عند تغيّر التشكيلة، وإلا المواضع فقط (server/logic/monsterSync.js)
    sendAll(nextMonsterMessage(worldMonsters, now));
    if (events.length) sendAll(attacksMessage(events, now));
    return events;
  }

  const monsterInterval = isOwner ? setInterval(() => monsterStep(), MONSTER_TICK_MS) : null;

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

  function isSandstormActive() {
    return globalSandstormActive;
  }

  return {
    tickTimer,
    monsterInterval,
    poisonInterval,
    initWorldMonsters,
    gameTick,
    monsterStep,
    isSandstormActive,
  };
}

module.exports = { createCombatLoop, attacksMessage, isEventMonster };

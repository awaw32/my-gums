"use strict";
const mapCover = require("./mapCover");
/**
 * =============================================================================
 *  🐺🤝 وحوش الأنماط المشتركة: الخادم هو المرجع الوحيد
 * =============================================================================
 *  كل نمط يرى فيه اللاعبون بعضهم له «نسخة» (instance) واحدة من الوحوش على الخادم:
 *    - extraction       غارة الذهب: كل من فيها يرى الآخرين، فكلهم يرون الوحوش نفسها
 *    - horde:<حزب>      الحشد التعاوني: موجات الفريق كلها وحوش واحدة للجميع
 *    - br:<مباراة>      المعركة الملكية: قطاع الطرق
 *  كانت هذه الوحوش تُولَّد عشوائيًا على كل جوال، فيرى اللاعب رفيقه يقاتل وحشًا
 *  غير موجود عنده، وتختلف الأعداد والأماكن والصحة بين الجوالات.
 *
 *  الآن الخادم يولّد الوحوش ويحرّكها ويقرر من تهاجم، والصحة واحدة (ضرر الجميع
 *  يُطرح منها بعد دلو الضرر نفسه في العالم المفتوح)، والموت يُحسم هنا.
 *  العميل يرسم فقط (الاستيفاء نفسه في js/monster-sync.js).
 *
 *  الرسائل (كلها تحمل k = مفتاح النسخة):
 *    mode_monsters { k, t, list }   القائمة الكاملة (الهوية)
 *    mode_mon_pos  { k, t, p }      المواضع والصحة والحياة 20/ث
 *    mode_mon_atk  { k, t, a }      الهجمات [[id, ضرر, [أهداف], قدرة؟, نصف قطر؟]]
 *    mode_mon_kill { k, id, by }    من حسم القتل
 * =============================================================================
 */

const { ENEMY_TYPES, getEnemyForLevel, calculateEnemyPower } = require("../data/enemies");
const { publicMonster, rosterSignature } = require("./monsterSync");
const mc = require("./monsterCombat");
const { controlFactor } = require("./weaponUlt");
const { waveStrength } = require("./coopHorde");
const rv = require("./brRivals");

const FULL_EVERY_MS = 10000;
/** نسخة بلا لاعبين تبقى قليلًا (انقطاع شبكة قصير لا يمسح الوحوش) */
const EMPTY_TTL_MS = 20000;
/** الوحش الميت في الحشد/المعركة يُحذف من القائمة بعد مشهد سقوطه */
const DEAD_REMOVE_MS = 1500;
const HIT_RANGE = 260;
const SPAWN_GRACE_MS = 600;
const BOUND_PAD = 40;

/** إعدادات كل نوع نسخة */
const KINDS = {
  // 🪙 غارة الذهب: وحوش مسالمة تعود بعد موتها (مصدر ذهب طوال الجولة)
  extraction: { W: 2400, H: 2400, peaceful: true, noticeR: 80, aggro: 0, leash: 420, chase: 46, respawnS: 20 },
  // 🌊 الحشد التعاوني: كل الوحوش تطارد الفريق
  horde: { W: 2400, H: 2400, aggro: 3000, leash: Infinity, chase: 56 },
  // 👑 المعركة الملكية: قطاع طرق يظهرون من الأطراف
  br: { W: 2000, H: 2000, aggro: 400, leash: Infinity, chase: 82 },
};

function kindOf(key) {
  return String(key || "").split(":")[0];
}

/** عدد ضربات القائد المعتادة التي يتحملها الوحش في الأنماط (نفس js/world-monsters.js) */
function modeHits(level, boss = false) {
  return boss ? 22 : 3 + Math.min(3, Math.floor(level / 15));
}

/** صحة وحش نمط: لا تقل عن عدة ضربات من أقوى عضو، فلا يموت بضربة لأحد */
function modeMonsterHp(baseHp, level, hitDmg, boss = false) {
  return Math.max(1, Math.round(Math.max(baseHp, hitDmg * modeHits(level, boss))));
}

/** عدد وحوش الغارة: 16 ويزيد مع عدد اللاعبين حتى 32 */
function extractionCount(members) {
  return Math.max(16, Math.min(32, 16 + 4 * (Math.max(1, members) - 1)));
}

/** قطاع الطرق الأحياء في المعركة الملكية: 3 ويزيد مع اللاعبين */
function brBanditTarget(members) {
  return Math.min(10, 3 + Math.floor(Math.max(1, members) / 2));
}

/**
 * @param {object} deps
 * @param {Map} deps.worldClients
 * @param {(c) => string|null} deps.keyOf مفتاح نسخة اللاعب (أو null إن كانت وحوشه خاصة به)
 * @param {(username) => {level:number, dmg:number, basis?:number, strike?:number}} deps.statsOf إحصاءات الخادم الموثوقة (strike = أثر السلاح على خصوم المعركة الملكية)
 * @param {{take:(u:string, d:number)=>number}} deps.ledger دلو الضرر المشترك مع العالم المفتوح
 * @param {(key) => object|null} [deps.hordeRoom] غرفة الحشد التعاوني لمفتاح horde:<حزب>
 * @param {(key) => object|null} [deps.brMatch] مباراة br:<معرّف> (server/logic/brMatch.js) لخصومها الآليين
 * @param {(inst, mon, killer) => void} [deps.onKill]
 */
function createModeMonsters({ worldClients, keyOf, statsOf, ledger, hordeRoom = () => null, brMatch = () => null, onKill = () => {}, now = () => Date.now(), rand = Math.random }) {
  /** @type {Map<string, object>} */
  const instances = new Map();
  /** username → مفتاح نسخته الحالية */
  const memberKey = new Map();

  function membersInfo(inst) {
    let level = 1, sum = 0, n = 0, dmg = 1, basis = 1, strikeDmg = 1;
    for (const name of inst.members) {
      const s = statsOf(name) || {};
      const lv = Math.max(1, Number(s.level) || 1);
      sum += lv; n++;
      dmg = Math.max(dmg, Number(s.dmg) || 1);
      basis = Math.max(basis, Number(s.basis) || Number(s.dmg) || 1);
      strikeDmg = Math.max(strikeDmg, (Number(s.dmg) || 1) * (Number(s.strike) || 1));
    }
    if (n) level = Math.max(1, Math.round(sum / n));
    return { level, dmg, basis, strikeDmg, n };
  }

  function clampPos(inst, v, max) {
    return Math.max(BOUND_PAD, Math.min(max - BOUND_PAD, v));
  }

  function baseMonster(inst, enemy, level, x, y, extra = {}) {
    const { basis } = membersInfo(inst);
    const scaled = calculateEnemyPower(enemy, level);
    const hp = modeMonsterHp(scaled.hp, level, basis, !!extra.boss);
    return {
      id: `${inst.prefix}${inst.seq++}`,
      enemyId: enemy.id,
      name: enemy.name,
      color: enemy.color,
      radius: enemy.radius,
      hp, maxHp: hp,
      damage: Math.max(1, Math.round(scaled.damage)),
      rewardMoney: scaled.reward.cash || 5,
      rewardGold: scaled.reward.gold || 1,
      isBoss: false,
      x: clampPos(inst, x, inst.W), y: clampPos(inst, y, inst.H),
      spawnX: clampPos(inst, x, inst.W), spawnY: clampPos(inst, y, inst.H),
      alive: true, respawnTimer: 0,
      _spawnTime: now(),
      ...extra,
    };
  }

  // ───────────────────────── 🪙 الغارة ─────────────────────────

  function spawnExtraction(inst) {
    const { level } = membersInfo(inst);
    const enemy = getEnemyForLevel(level);
    const x = 150 + rand() * (inst.W - 300);
    const y = 150 + rand() * (inst.H - 300);
    const m = baseMonster(inst, enemy, level, x, y, { peaceful: true });
    m.rewardMoney = 15 + Math.floor(rand() * 20);
    m.rewardGold = 5 + Math.floor(rand() * 10);
    inst.monsters.push(m);
    return m;
  }

  function topUpExtraction(inst) {
    const want = extractionCount(inst.members.size);
    while (inst.monsters.length < want) spawnExtraction(inst);
  }

  /** الوحش العائد يأخذ قوة الفريق الحالي (قد يكون دخل لاعب أقوى) */
  function reviveExtraction(inst, m) {
    const { level, basis } = membersInfo(inst);
    const enemy = ENEMY_TYPES[m.enemyId] || getEnemyForLevel(level);
    const scaled = calculateEnemyPower(enemy, level);
    m.maxHp = modeMonsterHp(scaled.hp, level, basis);
    m.hp = m.maxHp;
    m.damage = Math.max(1, Math.round(scaled.damage));
    m.alive = true;
    m.respawnTimer = 0;
    m.x = m.spawnX; m.y = m.spawnY;
    m._spawnTime = now();
    mc.resetCombatState(m);
  }

  // ───────────────────────── 🌊 الحشد التعاوني ─────────────────────────

  /** موجة الفريق: حصة كل عضو تظهر حوله، والزعيم وسطهم. تُستدعى كل دورة (متكررة بأمان) */
  function syncHorde(inst) {
    const room = hordeRoom(inst.key);
    if (!room || room.phase !== "fight") return;
    const players = memberPositions(inst);
    if (!players.length) return;
    const fresh = inst.wave !== room.wave;
    if (fresh) {
      inst.wave = room.wave;
      inst.spawned = 0;
      inst.bossSpawned = false;
      // بقايا الموجة السابقة (نادرة) تُحذف: الموجة الجديدة تبدأ نظيفة
      inst.monsters = inst.monsters.filter((m) => !m.alive && now() - (m._diedAt || 0) < DEAD_REMOVE_MS);
    }
    const quota = Math.max(0, Math.min(200, room.quota || 0));
    const { level } = membersInfo(inst);
    let i = 0;
    while (inst.spawned < quota) {
      const p = players[(inst.spawned + i++) % players.length];
      spawnHordeMonster(inst, level, p);
      inst.spawned++;
    }
    if (room.boss && !inst.bossSpawned) {
      inst.bossSpawned = true;
      const cx = players.reduce((s, p) => s + p.x, 0) / players.length;
      const cy = players.reduce((s, p) => s + p.y, 0) / players.length;
      const a = rand() * Math.PI * 2;
      const b = hordeMonster(inst, level, cx + Math.cos(a) * 520, cy + Math.sin(a) * 520);
      const tier = room.wave / 5;
      // صحة زعيم الحشد الفردي نفسها (js/modes/horde-mode.js) وتكبر مع الفريق. كانت رقمًا
      // ثابتًا للموجة (6000) فيسقط الزعيم بضربة واحدة أمام لاعب متوسط
      b.hp = b.maxHp = Math.round(Math.max(room.boss.maxHp || room.boss.hp || 1, b.hp * (4 + tier * 3) * (1 + 0.75 * (players.length - 1))));
      room.boss.hp = room.boss.maxHp = b.hp;
      b.damage = Math.floor(b.damage * (1.4 + tier * 0.15));
      b.radius = Math.round(b.radius * 1.8);
      b.rewardMoney *= 5;
      b.rewardGold *= 5;
      b.name = `👹 زعيم الموجة ${room.wave}`;
      b.tag = "boss";
      inst.monsters.push(b);
    }
  }

  function hordeMonster(inst, level, x, y) {
    const enemy = getEnemyForLevel(level);
    const m = baseMonster(inst, enemy, level, x, y);
    const wave = inst.wave || 1;
    m.rewardMoney = 5 + wave * 2;
    m.rewardGold = 2 + wave;
    m.radius = Math.max(8, Math.round(m.radius * 0.85));
    const k = waveStrength(wave);
    m.hp = m.maxHp = Math.max(1, Math.floor(m.hp * k));
    m.damage = Math.max(1, Math.round(m.damage * k));
    return m;
  }

  function spawnHordeMonster(inst, level, p) {
    const a = rand() * Math.PI * 2;
    const d = 400 + rand() * 300;
    const m = hordeMonster(inst, level, p.x + Math.cos(a) * d, p.y + Math.sin(a) * d);
    inst.monsters.push(m);
    return m;
  }

  // ───────────────────────── 👑 المعركة الملكية ─────────────────────────

  function spawnBandit(inst) {
    const { level } = membersInfo(inst);
    const edge = Math.floor(rand() * 4);
    const pad = 50;
    let x, y;
    if (edge === 0) { x = rand() * inst.W; y = pad; }
    else if (edge === 1) { x = inst.W - pad; y = rand() * inst.H; }
    else if (edge === 2) { x = rand() * inst.W; y = inst.H - pad; }
    else { x = pad; y = rand() * inst.H; }
    const enemy = ENEMY_TYPES.bandit || getEnemyForLevel(level);
    // أرقام قطاع الطرق القديمة في js/world-br.js (القائد في المعركة صحته 120 ثابتة)
    const m = baseMonster(inst, enemy, level, x, y);
    m.hp = m.maxHp = 40 + level * 3;
    m.damage = rv.BANDIT_DAMAGE;
    m.rewardMoney = 15;
    m.rewardGold = 5;
    m.radius = 14;
    m.name = enemy.name || "قاطع طريق";
    inst.monsters.push(m);
    return m;
  }

  function topUpBandits(inst) {
    const alive = inst.monsters.filter((m) => m.alive && m.tag !== "rival").length;
    for (let i = alive; i < brBanditTarget(inst.members.size); i++) spawnBandit(inst);
  }

  /** 🤖 كل آلي حيّ في المباراة له جسد في النسخة (يعود جسده إن أُنشئت النسخة من جديد) */
  function syncRivals(inst, match, t) {
    const have = new Set(inst.monsters.filter((m) => m.tag === "rival").map((m) => m.name));
    for (const name of match.rivals) {
      if (have.has(name)) continue;
      const { level, strikeDmg } = membersInfo(inst);
      const base = baseMonster(inst, ENEMY_TYPES.bandit, level, 0, 0);
      inst.monsters.push(rv.makeRival(base, name, { level, hitDmg: strikeDmg, zone: rv.zoneAt(t - match.startedAt, inst.W), humans: memberPositions(inst), rand }));
    }
  }

  // ───────────────────────── الذكاء ─────────────────────────

  function memberPositions(inst) {
    const out = [];
    const t = now();
    for (const name of inst.members) {
      const c = worldClients.get(name);
      if (!c || c._disconnectedAt) continue;
      if (Number(c.downedUntil) > t) continue;
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      const kind = kindOf(inst.key);
      out.push({ name, c, x: c.x, y: c.y, carry: Number(c.raidCarry) || 0, hiddenFrom: (m) => mapCover.hiddenFromMonster(c, m, t, kind) });
    }
    return out;
  }

  /** الوحش المسالم يلاحظ من اقترب منه (أبعد كلما ثقلت حقيبته) أو من ضربه */
  function peacefulCandidates(cfg, m, players, t) {
    return players.filter((p) => {
      if (p.hiddenFrom?.(m)) return false;
      if (m._aggro && m._aggro.until > t && m._aggro.username === p.name) return true;
      const notice = cfg.noticeR * (1 + Math.min(1, p.carry / 500));
      return Math.hypot(p.x - m.x, p.y - m.y) < notice;
    });
  }

  function stepMonster(inst, cfg, m, players, dt, t) {
    // 💫 مثبَّت أو مبطَّأ بضربة قاضية (server/logic/weaponUlt.js)
    const ctl = controlFactor(m, t);
    if (!ctl) return null;
    const cands = cfg.peaceful ? peacefulCandidates(cfg, m, players, t) : players;
    const target = mc.pickTarget(m, cands, t, cfg.peaceful ? 1e9 : cfg.aggro, cfg.leash);
    if (!target) {
      m._target = null;
      const home = Math.hypot(m.x - m.spawnX, m.y - m.spawnY);
      if (cfg.leash !== Infinity && home > 60) {
        mc.moveToward(m, m.spawnX, m.spawnY, 60, dt, null);
        m._patrolTarget = null;
      } else {
        mc.moveToward(m, ...patrolPoint(m), m._patrolSpeed || 16, dt, null);
      }
      return null;
    }
    m._target = target.name;
    const reach = mc.attackReach(m);
    const left = mc.moveToward(m, target.x, target.y, cfg.chase * ctl, dt, null, reach * 0.8);
    m.x = clampPos(inst, m.x, inst.W);
    m.y = clampPos(inst, m.y, inst.H);
    m._atkCd = Math.max(0, (m._atkCd || 0) - dt);
    if (left <= reach && m._atkCd <= 0) {
      m._atkCd = mc.ATTACK_COOLDOWN_S;
      return { id: m.id, tg: [target.name], dmg: Math.max(1, Math.round(m.damage || 1)) };
    }
    return null;
  }

  function patrolPoint(m) {
    if (!m._patrolTarget || Math.hypot(m.x - m._patrolTarget.x, m.y - m._patrolTarget.y) < 10) {
      m._patrolTarget = { x: m.spawnX + (rand() - 0.5) * 150, y: m.spawnY + (rand() - 0.5) * 150 };
      m._patrolSpeed = 16 * (0.8 + rand() * 0.5);
    }
    return [m._patrolTarget.x, m._patrolTarget.y];
  }

  // ───────────────────────── العضوية ─────────────────────────

  function createInstance(key) {
    const kind = kindOf(key);
    const cfg = KINDS[kind];
    if (!cfg) return null;
    const inst = {
      key, kind, W: cfg.W, H: cfg.H,
      prefix: `${kind[0]}${(Date.now() % 100000).toString(36)}_`,
      seq: 1, monsters: [], members: new Set(), emptySince: 0,
      lastSig: null, lastFullAt: 0, wave: 0, spawned: 0, bossSpawned: false,
    };
    instances.set(key, inst);
    return inst;
  }

  /** يحدّث من في كل نسخة. يعيد من انضم حديثًا [{inst, name}] (يحتاجون القائمة الكاملة) */
  function refreshMembers(t) {
    const joined = [];
    const seen = new Set();
    worldClients.forEach((c, name) => {
      if (!c || c._disconnectedAt) return;
      const key = keyOf(c);
      if (!key) return;
      seen.add(name);
      let inst = instances.get(key);
      if (!inst) inst = createInstance(key);
      if (!inst) return;
      const prev = memberKey.get(name);
      if (prev !== key) {
        if (prev) instances.get(prev)?.members.delete(name);
        memberKey.set(name, key);
      }
      if (!inst.members.has(name)) {
        inst.members.add(name);
        joined.push({ inst, name });
      }
    });
    for (const [name, key] of memberKey) {
      if (seen.has(name)) continue;
      memberKey.delete(name);
      instances.get(key)?.members.delete(name);
    }
    for (const [key, inst] of instances) {
      if (inst.members.size) { inst.emptySince = 0; continue; }
      if (!inst.emptySince) inst.emptySince = t;
      if (t - inst.emptySince > EMPTY_TTL_MS) instances.delete(key);
    }
    return joined;
  }

  // ───────────────────────── البث ─────────────────────────

  function fullMessage(inst, t) {
    return { type: "mode_monsters", k: inst.key, t, list: inst.monsters.map((m) => ({ ...publicMonster(m), ...(m.tag ? { tag: m.tag } : {}), ...(m.tag === "rival" ? { hero: m.hero, weapon: m.weapon } : {}), ...(m.peaceful ? { peaceful: true } : {}) })) };
  }

  function posMessage(inst, t) {
    return {
      type: "mode_mon_pos", k: inst.key, t,
      p: inst.monsters.map((m) => [m.id, Math.round(m.x * 10) / 10, Math.round(m.y * 10) / 10, Math.max(0, Math.round(m.hp)), m.alive ? 1 : 0]),
    };
  }

  function sendTo(name, text) {
    const c = worldClients.get(name);
    if (c && !c._disconnectedAt && c.ws && c.ws.readyState === 1) c.ws.send(text);
  }

  function sendInst(inst, obj) {
    const text = JSON.stringify(obj);
    for (const name of inst.members) sendTo(name, text);
  }

  // ───────────────────────── الدورة ─────────────────────────

  /** دورة واحدة لكل النسخ (كل 50ms). تعيد عدد الرسائل المرسلة (للاختبارات) */
  function step(dt, t = now()) {
    const joined = refreshMembers(t);
    let sent = 0;
    for (const inst of instances.values()) {
      if (!inst.members.size) continue;
      const cfg = KINDS[inst.kind];
      if (inst.kind === "extraction") topUpExtraction(inst);
      else if (inst.kind === "horde") syncHorde(inst);
      else if (inst.kind === "br") topUpBandits(inst);
      const match = inst.kind === "br" ? brMatch(inst.key) : null;
      if (match) syncRivals(inst, match, t);
      const rivals = match ? inst.monsters.filter((m) => m.tag === "rival") : [];
      const zone = match ? rv.zoneAt(t - match.startedAt, inst.W) : null;

      const players = memberPositions(inst);
      const events = [];
      for (let i = inst.monsters.length - 1; i >= 0; i--) {
        const m = inst.monsters[i];
        if (!m.alive) {
          if (cfg.respawnS) {
            m.respawnTimer -= dt;
            if (m.respawnTimer <= 0) reviveExtraction(inst, m);
          } else if (t - (m._diedAt || 0) > DEAD_REMOVE_MS) {
            inst.monsters.splice(i, 1);
          }
          continue;
        }
        if (m.tag === "rival") {
          if (!match) continue;
          const r = rv.stepRival(m, { players, rivals, zone, age: t - match.startedAt, dt, t, rand });
          if (r.ev) events.push(r.ev);
          for (const d of r.dead) killMonster(inst, d.m, t, d.by);
          if (match.ended) break;
          continue;
        }
        const ev = stepMonster(inst, cfg, m, players, dt, t);
        if (ev) events.push(ev);
        // 👹 زعيم الموجة يزأر فيكشف المختبئين حوله (server/logic/mapCover.js)
        if (m.tag === "boss") {
          const roar = mapCover.bossRoar(m, players.map((p) => p.c), t);
          if (roar) events.push(roar);
        }
      }

      const sig = rosterSignature(inst.monsters);
      if (sig !== inst.lastSig || t - inst.lastFullAt >= FULL_EVERY_MS) {
        inst.lastSig = sig;
        inst.lastFullAt = t;
        sendInst(inst, fullMessage(inst, t));
      } else {
        sendInst(inst, posMessage(inst, t));
      }
      sent++;
      if (events.length) {
        sendInst(inst, { type: "mode_mon_atk", k: inst.key, t, a: events.map((e) => (e.ab ? [e.id, e.dmg, e.tg, e.ab, e.r] : [e.id, e.dmg, e.tg])) });
        sent++;
      }
    }
    // من انضم الآن يأخذ القائمة الكاملة فورًا (لا ينتظر تغيّر التشكيلة)
    for (const { inst, name } of joined) {
      if (instances.get(inst.key) === inst) sendTo(name, JSON.stringify(fullMessage(inst, t)));
    }
    return sent;
  }

  function instanceOf(username) {
    const key = memberKey.get(username);
    return key ? instances.get(key) || null : null;
  }

  function killMonster(inst, m, t, by = null) {
    m.alive = false;
    m.hp = 0;
    m._diedAt = t;
    m.respawnTimer = KINDS[inst.kind].respawnS || 0;
    const killer = by || m._lastHitBy || null;
    sendInst(inst, { type: "mode_mon_kill", k: inst.key, id: m.id, by: killer || "" });
    try { onKill(inst, m, killer); } catch { /* المكافأة لا توقف الدورة */ }
    mc.resetCombatState(m);
  }

  /**
   * ضرر لاعب على وحش في نسخته. يعيد { applied, killed, reason }.
   * الحراس نفسها في العالم المفتوح: المسافة، مهلة الظهور، ودلو الضرر.
   */
  function hit(c, id, wanted, t = now(), { free = false } = {}) {
    const inst = c && instanceOf(c.username);
    if (!inst) return { applied: 0, reason: "no_instance" };
    const m = inst.monsters.find((x) => x.id === id);
    if (!m || !m.alive) return { applied: 0, reason: "gone" };
    if (Number(c.downedUntil) > t) return { applied: 0, reason: "downed" };
    if (!Number.isFinite(c.x) || Math.hypot(c.x - m.x, c.y - m.y) > HIT_RANGE + (m.radius || 0)) return { applied: 0, reason: "too_far" };
    if (t - (m._spawnTime || 0) < SPAWN_GRACE_MS) return { applied: 0, reason: "just_spawned" };
    const want = Math.min(Math.max(0, Math.floor(Number(wanted) || 0)), Math.ceil(m.hp));
    const got = free ? want : ledger.take(c.username, want);
    if (!got) return { applied: 0, reason: "budget" };
    const killed = mc.applyDamage(m, c.username, got, t);
    if (killed) killMonster(inst, m, t);
    return { applied: got, killed, monster: m };
  }

  /** القائمة الكاملة لنسخة اللاعب (طلبها لأنه وجد رقمًا لا يعرفه) */
  function rosterFor(username, t = now()) {
    const inst = instanceOf(username);
    return inst ? fullMessage(inst, t) : null;
  }

  return { instances, step, hit, instanceOf, rosterFor, refreshMembers, KINDS };
}

module.exports = {
  KINDS, FULL_EVERY_MS, EMPTY_TTL_MS, HIT_RANGE,
  kindOf, modeHits, modeMonsterHp, extractionCount, brBanditTarget, createModeMonsters,
};

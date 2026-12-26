"use strict";

/**
 * =============================================================================
 *  🌊🤝 الحشد التعاوني: أعضاء الحزب الواحد يصمدون الموجات معًا
 * =============================================================================
 *  الخادم يدير «غرفة» لكل كود حزب فيها لاعبان أو أكثر في نمط الحشد:
 *    - رقم الموجة ومرحلتها (قتال / استراحة / انتهت) بساعة الخادم
 *    - حصة الوحوش: كل عضو يُطلق حصته قربه، والموجة لا تنتهي إلا حين يبلغ
 *      مجموع قتلى الفريق حصة الموجة كاملة
 *    - زعيم الموجة: صحته عند الخادم ومضاعفة بعدد الأعضاء؛ كل عضو يرسل ضرره
 *      (مقيّدًا بسقف في الثانية) والخادم يعلن سقوطه للجميع
 *    - الساقط يخرج حتى الموجة التالية ويعود بنصف صحته؛ إن سقط الجميع انتهت
 *
 *  المكافأة تبقى لكل لاعب عبر pve_claim_reward بسقفه اليومي (pveModeRewards).
 *  وحوش الموجة والزعيم على الخادم (server/logic/modeMonsters.js): الجميع يرى
 *  الوحوش نفسها، والقتل يُحسب هنا مباشرة (creditKill). reportKills/hitBoss
 *  تبقيان للجوالات القديمة فقط.
 * =============================================================================
 */

const COOP_MODE = "horde";
const COOP_MAX_WAVE = 20;
const COOP_BOSS_EVERY = 5;
/** الاستراحة: مهلة اختيار قوة من ثلاث (js/modes/run-powers.js)، وتقصر حين يختار الجميع */
const COOP_REST_MS = 12000;
const COOP_REST_PICKED_MS = 1500;
/** كل قوة اختارها العضو ترفع سقف ضرره المقبول، حتى هذا الحد */
const POWER_HEADROOM_PER_PICK = 0.12;
const POWER_HEADROOM_MAX = 2.5;
const COOP_MAX_MEMBERS = 6;
const COOP_MAX_KILLS_PER_SEC = 4;
const COOP_KILL_BURST = 10;
const COOP_BOSS_BASE_HP = 3000;
const COOP_BOSS_DPS_FLOOR = 400;

/** حصة الفريق من الوحوش في الموجة (العميل الفردي: 8 + 1.5×الموجة) */
function waveQuota(wave, members) {
  const perPlayer = Math.min(8 + Math.floor(wave * 1.5), 60);
  return Math.ceil(perPlayer * members * 0.8);
}

/** قوة وحوش الموجة — مطابقة لـ js/modes/run-powers.js */
function waveStrength(wave) {
  const n = Math.max(1, wave || 1) - 1;
  return 0.4 + n * 0.035 + n * n * 0.0055;
}

function isBossWave(wave) {
  return wave % COOP_BOSS_EVERY === 0;
}

function bossHp(wave, members) {
  const tier = wave / COOP_BOSS_EVERY;
  return Math.round(COOP_BOSS_BASE_HP * (1 + tier) * (1 + 0.75 * (members - 1)));
}

/** أقصى ضرر يقبله الخادم من لاعب واحد على الزعيم في الثانية */
function bossDpsCap(power) {
  const p = Number(power) || 0;
  return Math.max(COOP_BOSS_DPS_FLOOR, Math.round(p * 0.6));
}

function createCoopHorde({ now = () => Date.now() } = {}) {
  /** @type {Map<string, object>} كود الحزب ← الغرفة */
  const rooms = new Map();

  function memberOf(room, username) {
    return room.members.get(username) || null;
  }

  function startWave(room, wave, t) {
    const n = Math.max(1, room.members.size);
    room.wave = wave;
    room.phase = "fight";
    room.restUntil = 0;
    room.quota = waveQuota(wave, n);
    room.waveKills = 0;
    room.boss = isBossWave(wave) ? { hp: bossHp(wave, n), maxHp: bossHp(wave, n) } : null;
    for (const m of room.members.values()) {
      m.waveKills = 0;
      m.down = false;
    }
    room.startedWaveAt = t;
    room.dirty = true;
  }

  function shareFor(room) {
    return Math.ceil(room.quota / Math.max(1, room.members.size));
  }

  function publicState(room) {
    return {
      type: "coop_horde_state",
      code: room.code,
      wave: room.wave,
      maxWave: COOP_MAX_WAVE,
      phase: room.phase,
      restMs: room.phase === "rest" ? Math.max(0, room.restUntil - now()) : 0,
      quota: room.quota,
      share: shareFor(room),
      waveKills: room.waveKills,
      boss: room.boss ? { hp: Math.max(0, Math.round(room.boss.hp)), maxHp: room.boss.maxHp } : null,
      won: !!room.won,
      members: Array.from(room.members.values()).map((m) => ({
        username: m.username, kills: m.kills, down: !!m.down, picked: !!m.picked,
      })),
    };
  }

  /** عضو يدخل الحشد ومعه كود حزب. يُرجع الغرفة أو null إن لم يكن في حزب */
  function join(c) {
    if (!c || !c.username || !c.partyCode) return null;
    leave(c.username);
    const t = now();
    let room = rooms.get(c.partyCode);
    if (room && room.phase === "over") { rooms.delete(c.partyCode); room = null; }
    if (!room) {
      room = { code: c.partyCode, members: new Map(), wave: 0, phase: "fight", quota: 0, waveKills: 0, boss: null, createdAt: t };
      rooms.set(c.partyCode, room);
    }
    if (room.members.size >= COOP_MAX_MEMBERS) return null;
    room.members.set(c.username, {
      username: c.username, kills: 0, waveKills: 0, down: false, picks: 0, picked: false,
      power: Number(c.army_power) || 0, bossWindow: [],
    });
    if (room.wave === 0) startWave(room, 1, t);
    else room.quota = Math.max(room.quota, waveQuota(room.wave, room.members.size));
    room.dirty = true;
    return room;
  }

  function leave(username) {
    for (const [code, room] of rooms) {
      if (!room.members.delete(username)) continue;
      room.dirty = true;
      if (room.members.size === 0) rooms.delete(code);
      else { checkWipe(room); shortenRest(room); }
      return room;
    }
    return null;
  }

  function roomOf(username) {
    for (const room of rooms.values()) if (room.members.has(username)) return room;
    return null;
  }

  function checkWaveDone(room, t) {
    if (room.phase !== "fight") return;
    if (room.waveKills < room.quota) return;
    if (room.boss && room.boss.hp > 0) return;
    if (room.wave >= COOP_MAX_WAVE) {
      room.phase = "over";
      room.won = true;
    } else {
      room.phase = "rest";
      room.restUntil = t + COOP_REST_MS;
      for (const m of room.members.values()) m.picked = false;
    }
    room.dirty = true;
  }

  function checkWipe(room) {
    if (room.phase === "over" || room.members.size === 0) return;
    const allDown = Array.from(room.members.values()).every((m) => m.down);
    if (allDown) {
      room.phase = "over";
      room.won = false;
      room.dirty = true;
    }
  }

  /** @returns {{ok:boolean, reason?:string, accepted?:number}} */
  function reportKills(username, count) {
    const room = roomOf(username);
    if (!room) return { ok: false, reason: "no_room" };
    const m = memberOf(room, username);
    if (room.phase !== "fight") return { ok: false, reason: "not_fighting" };
    if (m.down) return { ok: false, reason: "down" };
    const t = now();
    let n = Math.max(0, Math.min(20, Math.floor(Number(count) || 0)));
    // معدل متوسط منذ بداية الموجة مع دفعة أولى (ضربة جماعية تقتل عدة وحوش معًا)
    const budget = Math.floor(((t - (room.startedWaveAt || t)) / 1000) * COOP_MAX_KILLS_PER_SEC) + COOP_KILL_BURST;
    n = Math.min(n, budget - m.waveKills);
    // حصة العضو مع هامش صغير: لا يُنهي عضو واحد موجة الفريق وحده بأرقام مختلقة
    n = Math.min(n, shareFor(room) + 3 - m.waveKills);
    if (n <= 0) return { ok: false, reason: "rate" };
    m.waveKills += n;
    m.kills += n;
    room.waveKills = Math.min(room.quota, room.waveKills + n);
    room.dirty = true;
    checkWaveDone(room, t);
    return { ok: true, accepted: n };
  }

  /** ضرر على زعيم الموجة المشترك. @returns {{ok:boolean, applied?:number, killed?:boolean}} */
  function hitBoss(username, dmg) {
    const room = roomOf(username);
    if (!room || !room.boss || room.boss.hp <= 0 || room.phase !== "fight") return { ok: false };
    const m = memberOf(room, username);
    if (m.down) return { ok: false };
    const t = now();
    m.bossWindow = m.bossWindow.filter((x) => t - x.t < 1000);
    const used = m.bossWindow.reduce((s, x) => s + x.d, 0);
    const room_left = bossDpsCap(m.power) - used;
    const d = Math.max(0, Math.min(room_left, Math.floor(Number(dmg) || 0)));
    if (d <= 0) return { ok: false };
    m.bossWindow.push({ t, d });
    room.boss.hp -= d;
    const killed = room.boss.hp <= 0;
    if (killed) room.boss.hp = 0;
    room.dirty = true;
    checkWaveDone(room, t);
    return { ok: true, applied: d, killed };
  }

  /**
   * قتلة حسمها الخادم نفسه (وحوش الموجة على الخادم: server/logic/modeMonsters.js).
   * لا حد معدل هنا: الخادم رأى الوحش يموت.
   */
  function creditKill(username, { boss = false } = {}) {
    const room = roomOf(username);
    if (!room || room.phase !== "fight") return { ok: false };
    const m = memberOf(room, username);
    if (boss) {
      if (room.boss) room.boss.hp = 0;
    } else {
      m.waveKills++;
      room.waveKills = Math.min(room.quota, room.waveKills + 1);
    }
    m.kills++;
    room.dirty = true;
    checkWaveDone(room, now());
    return { ok: true };
  }

  /** الكل اختار: لا ننتظر بقية المهلة */
  function shortenRest(room) {
    if (room.phase !== "rest" || !Array.from(room.members.values()).every((m) => m.picked)) return;
    room.restUntil = Math.min(room.restUntil, now() + COOP_REST_PICKED_MS);
    room.dirty = true;
  }

  /** 🎴 العضو اختار قوته في هذه الاستراحة (مرة واحدة لكل موجة) */
  function powerPicked(username) {
    const room = roomOf(username);
    if (!room || room.phase !== "rest") return false;
    const m = memberOf(room, username);
    if (m.picked) return false;
    m.picked = true;
    m.picks++;
    room.dirty = true;
    shortenRest(room);
    return true;
  }

  /** مضاعف سقف الضرر لمن اختار قوى في جولة الفريق (الخادم يعدّ الاختيارات بنفسه) */
  function powerHeadroom(username) {
    const m = roomOf(username)?.members.get(username);
    return Math.min(POWER_HEADROOM_MAX, 1 + (m?.picks || 0) * POWER_HEADROOM_PER_PICK);
  }

  function markDown(username) {
    const room = roomOf(username);
    if (!room || room.phase === "over") return null;
    const m = memberOf(room, username);
    m.down = true;
    room.dirty = true;
    checkWipe(room);
    return room;
  }

  /** كل 100ms: إنهاء الاستراحة وبدء الموجة التالية. يُرجع الغرف التي تغيّرت */
  function tick() {
    const t = now();
    const changed = [];
    for (const [code, room] of rooms) {
      if (room.phase === "rest" && t >= room.restUntil) startWave(room, room.wave + 1, t);
      if (room.dirty) { room.dirty = false; changed.push(room); }
      // غرفة انتهت ولم يعد أحد يلعبها: تُحذف بعد دقيقة
      if (room.phase === "over") {
        room.overAt = room.overAt || t;
        if (t - room.overAt > 60000) rooms.delete(code);
      }
    }
    return changed;
  }

  return { rooms, join, leave, roomOf, reportKills, hitBoss, creditKill, powerPicked, powerHeadroom, markDown, tick, publicState, shareFor };
}

module.exports = {
  COOP_MODE, COOP_MAX_WAVE, COOP_BOSS_EVERY, COOP_REST_MS, COOP_REST_PICKED_MS, COOP_MAX_MEMBERS,
  waveQuota, waveStrength, isBossWave, bossHp, bossDpsCap, createCoopHorde,
};

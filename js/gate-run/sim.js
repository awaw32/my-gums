/**
 * 🚪 «طريق البوابات» — قواعد اللعبة وحدها (بلا رسم ولا DOM، فتُختبر في Node).
 *
 * ثلاثة مسارات أمام الملك وهجّانته، وعليه أن يوزّع وقته بينها:
 *   اليسار : بوابات «+1» تقترب؛ كل بوابة تمر بها تضيف هجّانًا يرسل محاربين.
 *   الوسط  : بوابة «×» تضاعف كل جندي يعبرها، وخلفها حشد العدو ثم زعيمه.
 *   اليمين : قافلة وكنز ولوح أثري بعدّاد؛ كسرها يرفع رقم بوابة الوسط ويرقّي الجيش.
 * الفوز: سقوط الزعيم. الخسارة: وصول الحشد (أو الزعيم) إلى بوابة الوسط.
 *
 * الجندي المرسوم يحمل وزنًا `w` (كم جنديًا يمثّل) كي تكبر الأرقام بلا حدّ
 * ويبقى عدد المرسوم على الشاشة محدودًا.
 */

import { ARMY_NAMES } from "./cast.js";

export const LANE_X = 3.9; // مركز المسارين الجانبيين (الوسط = 0)
export const MID_HALF = 2.1; // نصف عرض مسار الوسط
export const SIDE_HALF = 1.6;
export const PLAYER_MAX_X = 4.2;
export const GATE_Z = 7.5;
export const HORDE_Z = 17.5; // بداية الحشد
export const COLS = 14;
export const ROWS = 50;
export const ROW_GAP = 0.34;
export const MAX_LEVEL = 25;
export const MAX_RANK = 10;
const RANK_HP = 0.04; // زيادة صلابة العدو مع كل شدة
/** ومع كل خمس شدات ينضم هجّان إلى الملك من البداية (مع كل ثلاث كانت الشدة العالية أسهل من الأولى) */
export const rankRiders = (rank) => Math.floor((Number(rank) || 0) / 5);
export const MAX_DRAWN_RIDERS = 14;

const COL_W = (MID_HALF * 2 - 0.25) / COLS;
const TIER_POWER = [1, 1.15, 1.35, 1.6]; // قوة الجندي بحسب صنف الجيش
const SOLDIER_SPEED = 8.5;
const SOLDIER_GAP = 0.3;
const FIRE_EVERY = 0.55;
const HIT_EVERY = 0.1; // زمن اشتباك الجندي الأول في الصف
const MAX_SOLDIERS = 620;
const PLUS_GAP = 1.6;
const PLUS_SPEED = 1.75;
const BLOCK_Z = 13.5;
const BLOCK_GAP = 4.6;
const BOSS_SLAM_EVERY = 2.6;

export const colX = (c) => (c - (COLS - 1) / 2) * COL_W;

/** تخفيف المحاولة التالية بعد كل خسارة، حتى النصف */
export const easeAfter = (losses) => Math.min(0.5, Math.max(0, Number(losses) || 0) * 0.15);

/** أرقام المستوى (1..25 = خمس قرى × خمسة مبانٍ). تُضبط هنا وحدها. */
export function levelConfig(level) {
  const L = Math.max(1, Math.min(MAX_LEVEL, Math.floor(Number(level) || 1)));
  const t = (L - 1) / (MAX_LEVEL - 1);
  const finalMult = L === MAX_LEVEL ? 88 : Math.round(16 + 66 * t);
  const enemyHp = 5 + 27 * Math.pow(t, 1.15);
  return {
    level: L,
    enemyHp,
    bossHp: enemyHp * COLS * 12,
    advance: 0.33 + 0.1 * t,
    startMult: 2,
    blocks: [
      { kind: "cargo", hp: Math.round(14 + 10 * t), mult: 4 },
      { kind: "chest", hp: Math.round(60 + 50 * t), mult: 9 },
      { kind: "tablet", hp: Math.round(190 + 230 * t), mult: finalMult },
    ],
  };
}

/** مستوى الصعوبة من ترتيب القرية والمبنى */
export function levelForBuilding(villageIndex, slotIndex) {
  const v = Math.max(0, Number(villageIndex) || 0);
  const s = Math.max(0, Math.min(4, Number(slotIndex) || 0));
  return Math.min(MAX_LEVEL, v * 5 + s + 1);
}

/** موضع الهجّان رقم i حول الملك: جناحان ثم صفوف خلفه (الملك في 0،0) */
export function riderOffset(i) {
  if (i < 4) {
    const step = [-1, 1, -2, 2][i];
    return { x: step * 0.72, z: -Math.abs(step) * 0.3 };
  }
  const row = 1 + Math.floor((i - 4) / 5);
  const k = (i - 4) % 5;
  const step = Math.ceil(k / 2) * (k % 2 ? -1 : 1);
  return { x: step * 0.72, z: -Math.abs(step) * 0.2 - row * 0.95 };
}

/**
 * @param {object} o
 * @param {number} o.level
 * @param {number} [o.startRiders] هجّانة البداية (قوة جيشك الزائدة تعطي أكثر)
 * @param {number} [o.rank] شدة التحدي اليومي: 0 .. MAX_RANK
 * @param {number} [o.ease] تخفيف بعد الخسارة: 0 .. 0.5
 * @param {() => number} [o.rand]
 */
export function createSim(o = {}) {
  const rand = o.rand || Math.random;
  const cfg = levelConfig(o.level);
  const ease = 1 - Math.max(0, Math.min(0.5, Number(o.ease) || 0));
  const hard = ease * (1 + RANK_HP * Math.max(0, Math.min(MAX_RANK, Math.floor(Number(o.rank) || 0))));
  const enemyHp = cfg.enemyHp * hard;
  const bossMax = cfg.bossHp * hard;

  const s = {
    cfg,
    time: 0,
    status: "play", // play | won | lost
    x: 0,
    riders: Math.max(1, Math.min(7, Math.floor(o.startRiders || 1))),
    mult: cfg.startMult,
    soldiers: [],
    plus: [],
    blocks: [],
    blocksBroken: 0,
    tier: 0, // صنف الجيش (cast.js ← ARMY_NAMES)
    // الحشد: لكل عمود موضع أول صف، وكم صفًا سقط منه، وصحة أول واحد
    front: new Float32Array(COLS).fill(HORDE_Z),
    fallen: new Int16Array(COLS),
    headHp: new Float32Array(COLS).fill(enemyHp),
    boss: { z: HORDE_Z + ROWS * ROW_GAP + 0.6, hp: bossMax, max: bossMax, slamIn: BOSS_SLAM_EVERY, engaged: false },
    minFront: HORDE_Z,
    enemyHp,
    enemyTotal: COLS * ROWS * enemyHp + bossMax,
    events: [],
  };

  let fireIn = 0.25;
  let plusSeq = 0;
  let colCursor = 0;
  const colHit = new Float32Array(COLS);
  const columns = Array.from({ length: COLS }, () => []);

  const emit = (type, data) => { if (s.events.length < 160) s.events.push({ type, ...data }); };

  const pushPlus = (z) => {
    plusSeq++;
    s.plus.push({ id: plusSeq, z, amount: plusSeq % 7 === 0 ? 3 : 1 });
  };
  for (let i = 0; i < 24; i++) pushPlus(3 + i * PLUS_GAP);

  const pushBlock = (b, i) => s.blocks.push({
    kind: b.kind, hp: b.hp, max: b.hp, mult: b.mult || 0, riders: b.riders || 0, z: BLOCK_Z + i * BLOCK_GAP,
  });
  cfg.blocks.forEach(pushBlock);

  function fire() {
    const drawn = Math.min(MAX_DRAWN_RIDERS, s.riders);
    const per = drawn <= 5 ? 3 : drawn <= 9 ? 2 : 1;
    const w = (3 * s.riders * TIER_POWER[s.tier]) / (drawn * per);
    for (let i = 0; i < drawn; i++) {
      const c = riderOffset(i);
      for (let k = 0; k < per; k++) {
        s.soldiers.push({
          x: s.x + c.x + (k - (per - 1) / 2) * 0.24, z: 0.9 + c.z - Math.abs(k - (per - 1) / 2) * 0.12,
          w, tier: s.tier, col: -1, age: 0, flash: 0, dead: false,
        });
      }
    }
    emit("fire", { count: drawn });
  }

  /** عبور بوابة الوسط: الوزن يُضرب، ويُقسم على عدد مرسوم معقول */
  function multiply(sol) {
    const total = sol.w * s.mult;
    const room = MAX_SOLDIERS - s.soldiers.length;
    const k = Math.max(1, Math.min(6, s.mult, room));
    for (let i = 0; i < k; i++) {
      const col = colCursor;
      // 5 أولي مع 14 فيمر على كل الأعمدة قبل أن يكرر
      colCursor = (colCursor + 5) % COLS;
      const n = i === 0 ? sol : { x: 0, z: 0, w: 0, tier: sol.tier, col: 0, age: 0, flash: 0, dead: false };
      n.x = colX(col) * 0.55 + sol.x * 0.45;
      n.z = GATE_Z + 0.05 - (i === 0 ? 0 : rand() * 0.8);
      n.w = total / k;
      n.col = col;
      n.flash = 1;
      if (i > 0) s.soldiers.push(n);
    }
    emit("multiply", { x: sol.x });
  }

  function hitBlock(sol) {
    const b = s.blocks[0];
    b.hp -= sol.w;
    sol.dead = true;
    emit("blockHit", { x: sol.x, z: sol.z });
    if (b.hp > 0) return;
    s.blocks.shift();
    s.blocksBroken++;
    s.tier = Math.min(ARMY_NAMES.length - 1, s.blocksBroken);
    if (b.mult) s.mult = Math.max(s.mult, b.mult);
    if (b.riders) s.riders += b.riders;
    emit("blockBreak", { z: b.z, kind: b.kind, mult: b.mult, riders: b.riders });
    // بعد اللوح: قوافل هجّانة لا تنتهي، وكل واحد أصلب من سابقه
    if (s.blocks.length < 2) {
      const n = s.blocksBroken;
      pushBlock({ kind: "cargo", hp: Math.round(120 + n * 70), riders: 3 }, 2);
    }
  }

  function stepSoldiers(dt) {
    for (const c of columns) c.length = 0;
    // الطول يُثبَّت أولًا: المضاعفة تضيف جنودًا داخل الحلقة
    const n0 = s.soldiers.length;
    for (let i = 0; i < n0; i++) {
      const sol = s.soldiers[i];
      sol.age += dt;
      if (sol.flash > 0) sol.flash = Math.max(0, sol.flash - dt * 2.6);
      if (sol.col >= 0) continue;
      sol.z += SOLDIER_SPEED * dt;
      const inMid = Math.abs(sol.x) < MID_HALF + 0.1;
      if (inMid) {
        if (sol.z >= GATE_Z) multiply(sol);
      } else {
        // جدار المسار يعيد من على الحافة إلى الداخل
        const cx = Math.sign(sol.x) * LANE_X;
        const lim = SIDE_HALF - 0.1;
        if (sol.z > GATE_Z - 2) sol.x += (Math.max(cx - lim, Math.min(cx + lim, sol.x)) - sol.x) * Math.min(1, dt * 8);
        if (sol.x > 0 && s.blocks.length && sol.z >= s.blocks[0].z - 0.95) hitBlock(sol);
        else if (sol.z > 34) sol.dead = true;
      }
    }
    for (const sol of s.soldiers) if (sol.col >= 0 && !sol.dead) columns[sol.col].push(sol);
  }

  function stepFight(dt) {
    const v = cfg.advance * (1 + s.time / 90);
    const boss = s.boss;
    let alive = 0;
    let maxFront = -Infinity;
    for (let c = 0; c < COLS; c++) if (s.fallen[c] < ROWS) { alive++; maxFront = Math.max(maxFront, s.front[c]); }
    boss.engaged = alive === 0;
    let bossTouched = false;

    for (let c = 0; c < COLS; c++) {
      const list = columns[c];
      list.sort((a, b) => b.z - a.z);
      const has = s.fallen[c] < ROWS;
      const wall = has ? s.front[c] : boss.z - 0.7;
      let limit = wall - SOLDIER_GAP;
      let contact = false;
      const tx = colX(c);
      for (let i = 0; i < list.length; i++) {
        const sol = list[i];
        // امتلأ العمود حتى البوابة: ينضم الوزن لمن أمامه بدل أن يتراكم خارج المسار
        if (limit < GATE_Z - 0.2 && i > 0) { list[i - 1].w += sol.w; sol.dead = true; continue; }
        const nz = sol.z + SOLDIER_SPEED * dt;
        if (nz >= limit) {
          // تراجع بلا قفز حين يدفع الحشد الصف للخلف
          sol.z = Math.max(limit, sol.z - 3 * dt);
          if (i === 0) contact = true;
        } else sol.z = nz;
        sol.x += (tx - sol.x) * Math.min(1, dt * 5);
        limit = sol.z - SOLDIER_GAP;
      }

      colHit[c] -= dt;
      if (contact && colHit[c] <= 0) {
        colHit[c] = HIT_EVERY * (0.8 + rand() * 0.4);
        const sol = list[0];
        if (has) {
          // الوزن الزائد يكمل في الصف التالي (حتى 3 في الضربة) فيُرى أثر الأرقام الكبيرة
          for (let k = 0; k < 3 && sol.w > 1e-6 && s.fallen[c] < ROWS; k++) {
            const d = Math.min(sol.w, s.headHp[c]);
            sol.w -= d;
            s.headHp[c] -= d;
            if (s.headHp[c] <= 1e-6) {
              emit("kill", { x: tx, z: s.front[c] });
              s.fallen[c]++;
              s.front[c] += ROW_GAP;
              s.headHp[c] = enemyHp;
            }
          }
        } else {
          const d = Math.min(sol.w, boss.hp, boss.max / 480);
          boss.hp -= d;
          sol.w = 0;
          bossTouched = true;
          emit("bossHit", { x: tx, z: boss.z - 0.6 });
        }
        if (sol.w <= 1e-6) { sol.dead = true; emit("fall", { x: sol.x, z: sol.z }); }
      }
      // عمود بلا مقاومة يتقدم، ولا يسبق أكثر الأعمدة تأخرًا بمسافة كبيرة
      if (has && !contact && (s.front[c] > maxFront - 3.2)) s.front[c] -= v * dt;
      if (has) s.minFront = Math.min(s.minFront, s.front[c]);
    }

    if (boss.engaged) {
      if (!bossTouched) boss.z -= v * 1.5 * dt;
      boss.slamIn -= dt;
      if (boss.slamIn <= 0) {
        boss.slamIn = BOSS_SLAM_EVERY;
        for (const list of columns) for (const sol of list) {
          if (!sol.dead && sol.z > boss.z - 2.2 && rand() < 0.6) { sol.dead = true; emit("fall", { x: sol.x, z: sol.z, thrown: true }); }
        }
        emit("slam", { z: boss.z - 1.2 });
      }
      s.minFront = Math.min(s.minFront, boss.z - 0.7);
      if (boss.hp <= 1e-6) { boss.hp = 0; s.status = "won"; emit("won", {}); }
      else if (boss.z - 0.7 <= GATE_Z) { s.status = "lost"; emit("lost", {}); }
    } else {
      // الزعيم خلف جيشه مباشرة حتى يسقطوا كلهم
      let rear = -Infinity;
      for (let c = 0; c < COLS; c++) if (s.fallen[c] < ROWS) rear = Math.max(rear, s.front[c] + (ROWS - s.fallen[c]) * ROW_GAP);
      const target = rear + 0.6;
      boss.z += Math.max(-v * 2 * dt, Math.min(0, target - boss.z));
      for (let c = 0; c < COLS; c++) {
        if (s.fallen[c] < ROWS && s.front[c] <= GATE_Z + 0.15) { s.status = "lost"; emit("lost", {}); break; }
      }
    }
  }

  function stepPlus(dt) {
    for (const p of s.plus) {
      const before = p.z;
      p.z -= PLUS_SPEED * dt;
      if (before > 0.4 && p.z <= 0.4 && Math.abs(s.x + LANE_X) < 1.5) {
        p.taken = true;
        s.riders += p.amount;
        emit("plus", { amount: p.amount, z: p.z });
      }
    }
    const last = s.plus[s.plus.length - 1];
    if (s.plus.some((p) => p.taken || p.z < -5)) s.plus = s.plus.filter((p) => !p.taken && p.z >= -5);
    while (s.plus.length < 24) pushPlus((s.plus.length ? s.plus[s.plus.length - 1].z : last.z) + PLUS_GAP);
  }

  /** نسبة ما بقي من العدو (حشد + زعيم) لشريط الأعلى */
  s.remaining = () => {
    let hp = s.boss.hp;
    for (let c = 0; c < COLS; c++) {
      const left = ROWS - s.fallen[c];
      if (left > 0) hp += (left - 1) * enemyHp + s.headHp[c];
    }
    return hp;
  };

  /** 3 نجوم إن لم يقترب الحشد، ونجمة إن فزت على حافة البوابة */
  s.stars = () => (s.status !== "won" ? 0 : s.minFront > GATE_Z + 5.5 ? 3 : s.minFront > GATE_Z + 2.5 ? 2 : 1);

  s.step = (dt, targetX) => {
    if (s.status !== "play") return s;
    s.time += dt;
    const tx = Math.max(-PLAYER_MAX_X, Math.min(PLAYER_MAX_X, Number(targetX) || 0));
    s.x += (tx - s.x) * Math.min(1, dt * 14);
    fireIn -= dt;
    if (fireIn <= 0) { fireIn += FIRE_EVERY; fire(); }
    stepPlus(dt);
    for (let i = 0; i < s.blocks.length; i++) {
      const b = s.blocks[i];
      const goal = BLOCK_Z + i * BLOCK_GAP;
      if (b.z > goal) b.z = Math.max(goal, b.z - 6 * dt);
    }
    stepSoldiers(dt);
    stepFight(dt);
    s.soldiers = s.soldiers.filter((x) => !x.dead);
    return s;
  };
  return s;
}

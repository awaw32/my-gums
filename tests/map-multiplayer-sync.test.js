// @vitest-environment jsdom
/**
 * 🗺️ تزامن الخريطة بين لاعبين: نفس الوحوش للجميع، وحركة سلسة للاعبين الآخرين
 * تحت تأخير واهتزاز شبكة الجوال، وبطاقة/دعوة الفريق.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createRequire } from "node:module";
import {
  pushSnap, sampleSnap, createClock, remoteToLocal, touchClock, renderTime, smoothToward, skipIdle,
} from "../js/net-interp.js";
import { applyMonsterRoster, applyMonsterPositions, SELF_HIT_HOLD_MS } from "../js/monster-sync.js";
import { WorldMap } from "../js/world.js";
import { showInviteToast, INVITE_TIMEOUT_S } from "../js/world-party.js";

const require = createRequire(import.meta.url);
const monsterSync = require("../server/logic/monsterSync.js");
const { createCombatLoop } = require("../server/logic/combatLoop.js");
const { makeSafeZone } = require("../server/logic/safeZone.js");

/** عالم عميل مبسّط بوحوش ولّدها جواله محليًا (كما كان يحدث قبل وصول الخادم) */
function clientWorld(localMonsters = []) {
  return {
    monsters: localMonsters.map((m) => ({ ...m })),
    _getMonsterImageKey: (id) => `img-${id}`,
    _spawnDeathAnim: vi.fn(),
  };
}

function serverMonsters() {
  return [
    { id: 0, enemyId: "desert_wolf", name: "ذئب", radius: 14, hp: 80, maxHp: 80, damage: 5, x: 500, y: 600, spawnX: 500, spawnY: 600, alive: true, respawnTimer: 0, _patrolTarget: { x: 1, y: 2 }, _spawnTime: 1 },
    { id: 1, enemyId: "desert_scorpion", name: "عقرب", radius: 12, hp: 60, maxHp: 60, damage: 7, x: 900, y: 300, spawnX: 900, spawnY: 300, alive: false, respawnTimer: 12.3 },
  ];
}

describe("🐺 الخادم: رسائل الوحوش", () => {
  it("لا يرسل الحقول الداخلية (_patrolTarget…) ويُبقي الهوية كاملة", () => {
    const msg = monsterSync.fullRosterMessage(serverMonsters(), 1000);
    expect(msg.type).toBe("world_monsters");
    expect(msg.t).toBe(1000);
    expect(Object.keys(msg.list[0]).some((k) => k.startsWith("_"))).toBe(false);
    expect(msg.list[0]).toMatchObject({ id: 0, enemyId: "desert_wolf", name: "ذئب", x: 500, alive: true });
  });

  it("القائمة الكاملة عند تغيّر التشكيلة، والمواضع فقط بينهما", () => {
    const list = serverMonsters();
    const next = monsterSync.createMonsterBroadcaster();
    expect(next(list, 0).type).toBe("world_monsters");
    const pos = next(list, 100);
    expect(pos.type).toBe("mon_pos");
    expect(pos.p[0]).toEqual([0, 500, 600, 80, 1]);
    // الموت/الإحياء يصلان في mon_pos (الحقل الخامس) بلا قائمة كاملة
    list[0].alive = false; // قُتل
    const dead = next(list, 200);
    expect(dead.type).toBe("mon_pos");
    expect(dead.p[0][4]).toBe(0);
    // وحش جديد (حدث/قافلة) أو تغيّر نوعه: قائمة كاملة
    list.push({ ...list[0], id: 9, enemyId: "desert_wolf", alive: true });
    expect(next(list, 250).type).toBe("world_monsters");
    expect(next(list, 300).type).toBe("mon_pos");
    expect(next(list, 300 + monsterSync.FULL_ROSTER_EVERY_MS).type).toBe("world_monsters");
  });

  it("حراس القافلة عند الإقلاع لا يمنعون توليد وحوش البرية", () => {
    const worldMonsters = [{ id: "caravan_1_guard0", isCaravanGuard: true, alive: true, x: 1, y: 1 }];
    const loop = createCombatLoop({
      TICK_MS: 50, worldMonsters, worldClients: new Map(), SAFE_ZONE: makeSafeZone(2400, 2400),
      WORLD_W2: 2400, WORLD_H2: 2400, isOwner: false,
    });
    loop.initWorldMonsters();
    expect(worldMonsters.filter((m) => !m.isCaravanGuard)).toHaveLength(18);
    loop.initWorldMonsters(); // لا تكرار
    expect(worldMonsters).toHaveLength(19);
  });
});

describe("🐺 العميل: الوحوش نفسها عند كل اللاعبين", () => {
  it("جوالان بمستويين مختلفين ولّدا وحوشًا مختلفة محليًا يصبحان متطابقين بعد قائمة الخادم", () => {
    // قبل الإصلاح: الموضع فقط كان يُنسخ، فيبقى النوع/الاسم/الصورة من توليد كل جوال
    const lowLevel = clientWorld([{ id: 0, enemyId: "desert_wolf", name: "ذئب", x: 10, y: 10, hp: 30, maxHp: 30, alive: true }]);
    const highLevel = clientWorld([{ id: 0, enemyId: "sand_dragon", name: "تنين", x: 2000, y: 40, hp: 900, maxHp: 900, alive: true }]);
    const msg = monsterSync.fullRosterMessage(serverMonsters(), 5000);
    for (const w of [lowLevel, highLevel]) applyMonsterRoster(w, msg.list, msg.t, 100);
    const view = (w) => w.monsters.map((m) => `${m.id}:${m.enemyId}:${m.name}:${m.maxHp}:${m.alive}:${m.imageKey}`).sort();
    expect(view(lowLevel)).toEqual(view(highLevel));
    expect(view(lowLevel)[0]).toBe("0:desert_wolf:ذئب:80:true:img-desert_wolf");
    expect(lowLevel.monsters.every((m) => m._srv)).toBe(true);
  });

  it("وحوش معركة القصة الخاصة (_local) لا يمسها الخادم، ووحوش النمط السابق تُحذف", () => {
    const w = clientWorld([
      { id: "c_boss", enemyId: "wadi_boss", _local: true, alive: true, x: 1, y: 1 },
      { id: 7, enemyId: "cave_fire_wolf", alive: true, x: 1, y: 1 }, // بقايا نمط
    ]);
    applyMonsterRoster(w, monsterSync.fullRosterMessage(serverMonsters(), 1).list, 1, 0);
    expect(w.monsters.map((m) => m.id).sort()).toEqual([0, 1, "c_boss"].sort());
  });

  it("المواضع تحدّث الوحش، والرقم المجهول يطلب القائمة الكاملة", () => {
    const w = clientWorld();
    applyMonsterRoster(w, monsterSync.fullRosterMessage(serverMonsters(), 1000).list, 1000, 0);
    expect(applyMonsterPositions(w, [[0, 510, 600, 80, 1], [1, 900, 300, 0, 0]], 1100, 100)).toBe(false);
    expect(w.monsters.find((m) => m.id === 0)._targetX).toBe(510);
    expect(applyMonsterPositions(w, [[0, 520, 600, 80, 1], [1, 900, 300, 0, 0], [99, 1, 1, 5, 1]], 1200, 200)).toBe(true);
  });

  it("الإحياء من الخادم ينقل الوحش لنقطة ظهوره فورًا، والموت يشغّل حركة الموت", () => {
    const w = clientWorld();
    applyMonsterRoster(w, monsterSync.fullRosterMessage(serverMonsters(), 1000).list, 1000, 0);
    const scorp = w.monsters.find((m) => m.id === 1);
    applyMonsterPositions(w, [[0, 500, 600, 80, 0], [1, 905, 310, 60, 1]], 1100, 100);
    expect(scorp.alive).toBe(true);
    expect([scorp.x, scorp.y]).toEqual([905, 310]);
    expect(w._spawnDeathAnim).toHaveBeenCalledTimes(1);
  });

  it("ضرباتي تبقى على شريط صحة الوحش وسط القتال ولا تعود ممتلئة كل لقطة", () => {
    const w = clientWorld();
    applyMonsterRoster(w, monsterSync.fullRosterMessage(serverMonsters(), 1000).list, 1000, 0);
    const wolf = w.monsters.find((m) => m.id === 0);
    wolf.hp = 30; wolf._selfHitAt = 50;
    applyMonsterPositions(w, [[0, 500, 600, 80, 1], [1, 900, 300, 0, 0]], 1100, 100);
    expect(wolf.hp).toBe(30);
    applyMonsterPositions(w, [[0, 500, 600, 80, 1], [1, 900, 300, 0, 0]], 1200, 50 + SELF_HIT_HOLD_MS + 1);
    expect(wolf.hp).toBe(80); // ترك القتال: صحة الخادم
  });
});

/** محاكاة: لاعب يمشي 140px/s، يرسل كل 50ms، والخادم يبث كل 50ms، وشبكة الجوال متذبذبة */
function simulateRemoteWalk({ latency, jitter, seed = 1 }) {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const SPEED = 140;
  // ما يصل الجوال: [وقت الوصول بساعته, x, ct]
  const arrivals = [];
  let lastArrival = 0;
  for (let ct = 0; ct <= 6000; ct += 50) {
    const x = 100 + SPEED * ct / 1000;
    const broadcastAt = Math.ceil((ct + 10) / 50) * 50; // الخادم يجمع كل 50ms
    const arrive = Math.max(lastArrival, broadcastAt + latency + rand() * jitter); // ترتيب TCP
    lastArrival = arrive;
    arrivals.push([arrive + 50000, x, ct + 7000]); // ساعتا الجهازين مختلفتان
  }
  const ent = { x: 100, y: 0 };
  const clock = createClock(50);
  const speeds = [];
  let ai = 0;
  let prevX = null;
  const FRAME = 1000 / 30;
  for (let now = 50000; now < 50000 + 6000; now += FRAME) {
    while (ai < arrivals.length && arrivals[ai][0] <= now) {
      const [at, x, ct] = arrivals[ai++];
      remoteToLocal(clock, ct, at); // تحديث الإزاحة والاهتزاز عند الوصول
      pushSnap(ent, x, 0, ct);       // اللقطة محفوظة بوقت أخذها (ساعة المصدر)
    }
    const dt = FRAME / 1000;
    const snaps = ent._snaps;
    const latest = snaps && snaps.length ? snaps[snaps.length - 1].t : undefined;
    const p = sampleSnap(ent, renderTime(clock, now, FRAME, latest), 0, 0);
    if (p) smoothToward(ent, p.x, p.y, dt);
    if (prevX !== null && now > 51500 && now < 55000) speeds.push((ent.x - prevX) / dt);
    prevX = ent.x;
  }
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  const sd = Math.sqrt(speeds.reduce((a, b) => a + (b - mean) ** 2, 0) / speeds.length);
  return { mean, cv: sd / mean, stalls: speeds.filter((v) => v < 20).length, maxSpeed: Math.max(...speeds) };
}

describe("🎞️ حركة اللاعب الآخر تحت شبكة جوال", () => {
  it("شبكة جيدة: سرعة ثابتة بلا وقوف ولا قفز", () => {
    const r = simulateRemoteWalk({ latency: 40, jitter: 30 });
    expect(r.mean).toBeGreaterThan(130);
    expect(r.mean).toBeLessThan(150);
    expect(r.cv).toBeLessThan(0.05);
    expect(r.stalls).toBe(0);
  });

  it("شبكة متذبذبة (اهتزاز 200ms): يتسع التأخير بدل الوقوف والقفز", () => {
    for (const seed of [1, 7, 42]) {
      const r = simulateRemoteWalk({ latency: 120, jitter: 200, seed });
      expect(r.stalls).toBe(0);
      expect(r.cv).toBeLessThan(0.12);
      // أسوأ لحاق بعد رسالة متأخرة جدًا: قصير ومحدود (لا قفزة)
      expect(r.maxSpeed).toBeLessThan(140 * 1.8);
    }
  });

  it("الساعة تتبع أسرع وصول وتعيد المزامنة إذا أعاد المرسل تحميل الصفحة", () => {
    const c = createClock(100);
    expect(remoteToLocal(c, 1000, 5000)).toBe(5000);
    expect(remoteToLocal(c, 1100, 5150)).toBeCloseTo(5100, 0); // تأخر 50ms عن الأسرع
    expect(c.jit).toBeGreaterThan(0);
    // ساعة المرسل بدأت من الصفر
    expect(remoteToLocal(c, 20, 9000)).toBe(9000);
    expect(c.resets).toBe(1);
    // بعد إعادة التحميل تتقدم الساعة الجديدة من الصفر: لا مزامنة جديدة مع كل رسالة
    remoteToLocal(c, 70, 9050);
    remoteToLocal(c, 120, 9100);
    expect(c.resets).toBe(1);
  });

  it("بعد إعادة تحميل المرسل تتراكم اللقطات من جديد ويمشي بسلاسة", () => {
    const c = createClock(50);
    const ent = { x: 0, y: 0 };
    // جلسة قديمة طويلة (ct ≈ 600000) ثم جوال أعاد التحميل (ct يبدأ من 100)
    const arrivals = [[1000, 0, 600000]];
    for (let i = 0; i < 80; i++) arrivals.push([2000 + i * 50 + 60, i * 7, 100 + i * 50]);
    const r = runPipeline(c, ent, arrivals, { from: 2800, to: 2000 + 80 * 50 });
    expect(c.resets).toBe(1);
    expect(ent._snaps.length).toBeGreaterThan(10);
    expect(r.mean).toBeGreaterThan(120);
    expect(r.mean).toBeLessThan(160);
  });

/** يشغّل خط الاستيفاء الكامل (وصول ← ساعة/لقطات ← مؤشر عرض ← رسم) على جدول وصولات */
function runPipeline(clock, ent, arrivals, { from, to, frameMs = 1000 / 30 } = {}) {
  let ai = 0, prevX = null, maxBack = 0, maxJump = 0;
  const speeds = [];
  for (let now = arrivals[0][0] - 100; now < to; now += frameMs) {
    while (ai < arrivals.length && arrivals[ai][0] <= now) {
      const [at, x, ct, beat] = arrivals[ai++];
      if (beat) { touchClock(clock, at); continue; } // نبضة: الرسالة وصلت والموضع لم يتغير
      const resets = clock.resets;
      remoteToLocal(clock, ct, at);
      if (clock.resets !== resets) ent._snaps = [];
      if (clock.play === undefined || ct >= clock.play - 5) pushSnap(ent, x, 0, ct);
    }
    const dt = frameMs / 1000;
    const snaps = ent._snaps;
    const latest = snaps && snaps.length ? snaps[snaps.length - 1].t : undefined;
    const p = sampleSnap(ent, renderTime(clock, now, frameMs, latest), 0, 0);
    const px = ent.x;
    if (p) smoothToward(ent, p.x, p.y, dt);
    maxBack = Math.min(maxBack, ent.x - px);
    maxJump = Math.max(maxJump, ent.x - px);
    if (prevX !== null && from != null && now >= from && now <= to - 500) speeds.push((ent.x - prevX) / dt);
    prevX = ent.x;
  }
  const mean = speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  return { mean, maxBack, maxJump, x: ent.x };
}

describe("🎞️ حالات الشبكة الصعبة (الخط الزمني المضاد للاهتزاز)", () => {
  it("الوقوف الطويل ثم المشي: ينطلق فورًا بلا زحف ولا قفزة", () => {
    const OFF = 40000, SPEED = 140;
    const arrivals = [[1000 + OFF, 100, 1000]];
    for (let t = 1050; t < 3000; t += 50) arrivals.push([t + OFF, 0, 0, true]); // نبضات وقوف
    for (let t = 3000; t <= 5000; t += 50) arrivals.push([t + OFF, 100 + (SPEED * (t - 3000)) / 1000, t]);
    const clock = createClock(50);
    const ent = { x: 100, y: 0 };
    const startAt = 3000 + OFF;
    const r = runPipeline(clock, ent, arrivals, { from: startAt + 300, to: startAt + 1800 });
    expect(r.maxBack).toBeGreaterThan(-0.01); // لا يرجع للخلف
    expect(r.maxJump).toBeLessThan(14);       // لا قفزات (المشي الطبيعي ~4.7px في الإطار)
    expect(r.mean).toBeGreaterThan(125);      // يتحرك بسرعته فور بدء المشي
    expect(r.mean).toBeLessThan(175);
  });

  it("انقطاع 400ms ثم وصول اللقطات متأخرة: لا رجوع للخلف ولا قفز", () => {
    const OFF = 40000, SPEED = 140;
    const arrivals = [];
    let prevAt = 0;
    for (let ct = 0; ct <= 3500; ct += 50) {
      const x = 100 + (SPEED * ct) / 1000;
      const b = Math.ceil((ct + 10) / 50) * 50;
      let at = b + 50 + (b >= 1000 && b < 1400 ? 450 : 0);
      at = Math.max(prevAt, at); prevAt = at; // ترتيب TCP
      arrivals.push([at + OFF, x, ct + 1000]);
    }
    const clock = createClock(50);
    const ent = { x: 100, y: 0 };
    const r = runPipeline(clock, ent, arrivals, { from: OFF + 500, to: OFF + 3200 });
    expect(r.maxBack).toBeGreaterThanOrEqual(0);
    expect(r.maxJump).toBeLessThan(20); // لا قفزة أعنف من ~إطارين عاديين
    expect(r.mean).toBeGreaterThan(105);
  });
});

describe("⏩ لا تأخر متراكم بعد الوقفات القصيرة", () => {
  /** يمشي، يقف 500ms (بلا رسائل)، ثم يمشي: كم يتأخر الرسم عن صاحبه بعد الوقفة؟ */
  function lagAfterPause({ withSnaps }) {
    const OFF = 40000, SPEED = 140, LAT = 60;
    const arrivals = [];
    let x = 100;
    for (let t = 0; t <= 1000; t += 50) { x = 100 + SPEED * t / 1000; arrivals.push([t + LAT + OFF, x, t]); }
    const stopX = x;
    for (let t = 1550; t <= 3500; t += 50) arrivals.push([t + LAT + OFF, stopX + SPEED * (t - 1500) / 1000, t]);
    const clock = createClock(50);
    const ent = { x: 100, y: 0, _vEst: SPEED };
    let ai = 0;
    const lags = [];
    for (let now = OFF; now < OFF + 3500; now += 1000 / 60) {
      while (ai < arrivals.length && arrivals[ai][0] <= now) {
        const [at, ax, ct] = arrivals[ai++];
        remoteToLocal(clock, ct, at);
        pushSnap(ent, ax, 0, ct);
      }
      const snaps = ent._snaps;
      const latest = snaps && snaps.length ? snaps[snaps.length - 1].t : undefined;
      const p = sampleSnap(ent, renderTime(clock, now, 1000 / 60, latest, withSnaps ? snaps : undefined), 0, 0);
      if (p) smoothToward(ent, p.x, p.y, 1 / 60);
      const src = now - OFF;
      if (src > 2000 && src < 3000) {
        // موضع صاحبه الحقيقي الآن ← كم ms خلفه نرسمه
        const truthX = stopX + SPEED * (src - 1500) / 1000;
        lags.push((truthX - ent.x) / SPEED * 1000);
      }
    }
    return lags.reduce((a, b) => a + b, 0) / lags.length;
  }

  it("بعد وقفة 500ms يعود التأخر لمستواه فورًا (كان يبقى ~نصف ثانية)", () => {
    const fixed = lagAfterPause({ withSnaps: true });
    const old = lagAfterPause({ withSnaps: false });
    expect(fixed).toBeLessThan(200);
    expect(old - fixed).toBeGreaterThan(150);
  });

  it("skipIdle يقفز فوق الوقوف فقط، لا فوق الحركة", () => {
    const snaps = [{ t: 0, x: 0, y: 0 }, { t: 100, x: 10, y: 0 }, { t: 600, x: 10, y: 0 }, { t: 650, x: 17, y: 0 }];
    expect(skipIdle(100, 900, snaps)).toBe(600);   // وقوف 100→600: يقفز
    expect(skipIdle(20, 900, snaps)).toBe(20);     // داخل حركة: لا يقفز
    expect(skipIdle(150, 400, snaps)).toBe(400);   // لا يتجاوز الهدف
  });
});

describe("🎞️ بداية المشي بعد الوقوف", () => {
  it("بداية المشي بعد وقوف طويل لا تزحف ثم تندفع", () => {
    const e = { _vEst: 140 };
    pushSnap(e, 100, 0, 0);       // آخر رسالة وهو واقف
    pushSnap(e, 107, 0, 200);     // بدأ المشي قبل ~50ms من هذه اللقطة
    pushSnap(e, 121, 0, 300);
    // قبل البداية المقدّرة ما زال واقفًا، وبعدها يمشي بسرعته
    expect(sampleSnap(e, 140 + 140)).toEqual({ x: 100, y: 0 });
    const a = sampleSnap(e, 250 + 140).x, b = sampleSnap(e, 290 + 140).x;
    expect((b - a) / 0.04).toBeGreaterThan(120);
  });
});
});

describe("👆 بطاقة اللاعب ودعوة الفريق", () => {
  afterEach(() => { document.body.innerHTML = ""; vi.useRealTimers(); });

  it("لمس جسم اللاعب (فوق قدميه) يجده، وعند التصغير يتسع الهدف", () => {
    const other = { username: "b", x: 1000, y: 1000 };
    const w = { otherPlayers: new Map([["b", other]]), engine: { camera: { zoom: 1 } } };
    const find = (x, y) => WorldMap.prototype.findOtherPlayerAt.call(w, x, y);
    expect(find(1000, 940)).toBe(other); // الرأس
    expect(find(1000, 1080)).toBe(null);
    w.engine.camera.zoom = 0.5;
    expect(find(1000, 1080)).toBe(other); // 80px عالمي = 40px على الشاشة
  });

  it("نافذة الدعوة فيها قبول ورفض، والرفض يُبلغ صاحب الدعوة", () => {
    const onAccept = vi.fn(), onDecline = vi.fn();
    showInviteToast("ناصر", { onAccept, onDecline });
    const el = document.getElementById("party-invite-toast");
    expect(el.textContent).toContain("ناصر");
    el.querySelector(".party-invite-no").click();
    expect(onDecline).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
    expect(document.getElementById("party-invite-toast")).toBeNull();
  });

  it("القبول ينضم مرة واحدة، وتجاهل الدعوة يُعد رفضًا بعد المهلة", () => {
    vi.useFakeTimers();
    const onAccept = vi.fn(), onDecline = vi.fn();
    showInviteToast("a", { onAccept, onDecline });
    const yes = document.querySelector(".party-invite-join");
    yes.click(); yes.click();
    expect(onAccept).toHaveBeenCalledTimes(1);
    showInviteToast("b", { onAccept, onDecline });
    vi.advanceTimersByTime(INVITE_TIMEOUT_S * 1000 + 10);
    expect(onDecline).toHaveBeenCalledTimes(1);
  });
});

describe("📱 بطاقة اللاعب لا تُغلق بنقرة اللمسة نفسها", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("نقرة الخلفية فور الفتح (بقية لمسة الخريطة) تُتجاهل، وبعدها تُغلق", async () => {
    const { openPlayerCard, CARD_GHOST_CLICK_MS } = await import("../js/ui/social-ui.js");
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(1000);
    const world = { store: { set() {}, get() { return null; }, on() { return null; } }, economy: { power: 1000 }, partyMembers: [] };
    openPlayerCard(world, { username: "b", army_power: 900, x: 1, y: 1 });
    const wrap = document.getElementById("so-card");
    wrap.click(); // اللمسة التي فتحتها
    expect(document.getElementById("so-card")).not.toBeNull();
    now.mockReturnValue(1000 + CARD_GHOST_CLICK_MS + 1);
    wrap.click();
    expect(document.getElementById("so-card")).toBeNull();
    now.mockRestore();
  });
});

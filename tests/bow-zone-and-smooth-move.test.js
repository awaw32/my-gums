import { describe, it, expect } from "vitest";
import { bowZoneFor, bowTargets, isBow, isZoneEnemy } from "../js/combat/bow-zone.js";
import {
  steerVelocity, shouldAdvanceWaypoint, pushTrail, pointBehind, columnTarget, followStep, separation, arriveFactor,
} from "../js/combat/smooth-move.js";

describe("🏹 دائرة القوس", () => {
  it("القوسان فقط لهما دائرة، صغيرة في النجمة الأولى وتكبر مع النجوم", () => {
    expect(isBow("w2")).toBe(true);
    expect(isBow("w5")).toBe(true);
    for (const w of ["", "w1", "w3", "w4", "w6"]) expect(bowZoneFor(w, 3)).toBeNull();
    const r = [1, 2, 3, 4, 5].map((s) => bowZoneFor("w2", s).radius);
    for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThan(r[i - 1]);
    expect(r[0]).toBeLessThanOrEqual(80); // «دائرة صغيرة» في البداية
    expect(bowZoneFor("w5", 1).radius).toBeGreaterThan(bowZoneFor("w2", 1).radius);
    // النجمة 0 (لم تُقرأ بعد) تعامل كالأولى، وما فوق 5 لا يكبر بلا حد
    expect(bowZoneFor("w2", 0).radius).toBe(r[0]);
    expect(bowZoneFor("w2", 99).radius).toBe(r[4]);
  });

  it("سهام إضافية مع النجوم: 1 ثم 2 من النجمة 3 ثم 3 في النجمة 5", () => {
    expect([1, 2, 3, 4, 5].map((s) => bowZoneFor("w2", s).arrows)).toEqual([1, 1, 2, 2, 3]);
  });

  it("يرمي فقط الأعداء داخل الدائرة، الأقرب أولًا، ويتجاهل الحلفاء والمسالمين", () => {
    const z = bowZoneFor("w2", 1);
    const near = { alive: true, x: 30, y: 0, radius: 10 };
    const mid = { alive: true, x: 60, y: 0, radius: 10 };
    const far = { alive: true, x: z.radius + 40, y: 0, radius: 10 };
    const dead = { alive: false, x: 5, y: 0 };
    const ally = { alive: true, x: 5, y: 0, _ally: true };
    const calm = { alive: true, x: 8, y: 0, _peaceful: true };
    const angry = { alive: true, x: 70, y: 0, _peaceful: true, _aggroTimer: 2 };
    expect(isZoneEnemy(calm)).toBe(false);
    expect(isZoneEnemy(angry)).toBe(true);
    const all = [far, mid, dead, ally, calm, near, angry];
    expect(bowTargets(z, 0, 0, all, 1)).toEqual([near]);
    expect(bowTargets(z, 0, 0, all, 3)).toEqual([near, mid, angry]);
    expect(bowTargets(z, 0, 0, [far], 1)).toEqual([]);
    // الهدف الذي اختاره اللاعب أولًا ما دام داخلها
    expect(bowTargets(z, 0, 0, all, 2, mid)[0]).toBe(mid);
  });
});

describe("🏃 حركة ناعمة", () => {
  it("السرعة تتسارع تدريجيًا ولا تقفز للقصوى في إطار واحد", () => {
    let v = { vx: 0, vy: 0 };
    v = steerVelocity(v.vx, v.vy, 1, 0, 140, 1 / 60);
    expect(v.vx).toBeGreaterThan(0);
    expect(v.vx).toBeLessThan(70);
    for (let i = 0; i < 60; i++) v = steerVelocity(v.vx, v.vy, 1, 0, 140, 1 / 60);
    expect(v.vx).toBeGreaterThan(135);
  });

  it("يتجاوز نقطة المسار حين يعبرها بدل الدوران حولها", () => {
    const wp = { x: 100, y: 0 }, next = { x: 100, y: 100 };
    expect(shouldAdvanceWaypoint(50, 0, wp, next)).toBe(false);
    expect(shouldAdvanceWaypoint(95, 0, wp, next)).toBe(true);            // قريب
    expect(shouldAdvanceWaypoint(112, 14, wp, next)).toBe(true);           // تخطاها نحو التالية
    expect(shouldAdvanceWaypoint(112, -14, wp, null)).toBe(false);         // الأخيرة: لا تُتجاوز إلا بالوصول
    expect(arriveFactor(0)).toBeCloseTo(0.3);
    expect(arriveFactor(1000)).toBe(1);
  });

  it("الأثر يُسجَّل بالمسافة لا بالإطار، ويُمسح عند الانتقال", () => {
    const trail = [];
    pushTrail(trail, 0, 0);
    for (let i = 0; i < 60; i++) pushTrail(trail, 0, 0); // وقوف 60 إطارًا
    expect(trail.length).toBe(1);
    for (let x = 1; x <= 60; x++) pushTrail(trail, x, 0);
    expect(trail.length).toBe(11); // كل 6px نقطة
    pushTrail(trail, 1000, 1000);
    expect(trail.length).toBe(1);
  });

  it("الجنود طابور خلف البطل على أثره بمسافات ثابتة، ويبقى الشكل حين يقف", () => {
    const trail = [];
    for (let x = 0; x <= 300; x += 2) pushTrail(trail, x, 0); // البطل مشى يمينًا حتى 300
    const p = pointBehind(trail, 300, 0, 50, 1);
    expect(p.x).toBeCloseTo(250, 0);
    const a = columnTarget(trail, 300, 0, 0, 1), b = columnTarget(trail, 300, 0, 1, 1);
    const c = columnTarget(trail, 300, 0, 2, 1);
    expect(a.x).toBeLessThan(300);
    expect(a.x).toBeCloseTo(b.x, 0);      // نفس الصف
    expect(Math.sign(a.y)).toBe(-Math.sign(b.y)); // جهتان
    expect(c.x).toBeLessThan(a.x);         // الصف التالي أبعد
    // أثر فارغ (بعد انتقال): خلف وجه البطل
    const back = pointBehind([], 100, 100, 30, -1);
    expect(back.x).toBeGreaterThan(100);
  });

  it("الجندي يصل لخانته بلا تجاوز واهتزاز، والبطيء يلحق", () => {
    const u = { x: 0, y: 0, speed: 80, facing: 1 };
    let maxX = 0;
    for (let i = 0; i < 180; i++) { followStep(u, 100, 0, 1 / 60, { leaderSpeed: 140 }); maxX = Math.max(maxX, u.x); }
    expect(u.x).toBeGreaterThan(97);
    expect(maxX).toBeLessThan(103);
    // البطيء (80) يلحق بسرعة أكبر من سرعته حين يتأخر كثيرًا
    const slow = { x: 0, y: 0, speed: 80 };
    for (let i = 0; i < 10; i++) followStep(slow, 400, 0, 1 / 60, { leaderSpeed: 140 });
    expect(Math.hypot(slow.vx, slow.vy)).toBeGreaterThan(80);
    // اتجاه الوجه لا يتبدل مع انجراف صغير
    const s = { x: 0, y: 0, speed: 120, facing: 1, vx: 0, vy: 0 };
    followStep(s, -1, 30, 1 / 60, {});
    expect(s.facing).toBe(1);
  });

  it("التباعد يدفع الجنود المتلاصقين بعيدًا عن بعض", () => {
    const sep = separation([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 200, y: 0 }]);
    expect(sep[0].x).toBeLessThan(0);
    expect(sep[1].x).toBeGreaterThan(0);
    expect(sep[2]).toEqual({ x: 0, y: 0 });
  });
});

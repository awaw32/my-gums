import { describe, it, expect } from "vitest";
import {
  rigAnimate, blendRig, frameTween, pushSwingTrail, rigShadow,
  RUN_STEP_PX, WALK_STEP_PX, ATTACK_MS, SETTLE_MS,
} from "../js/combat/rig-anim.js";
import { stepMotion, getPose, sheetFrameBlend } from "../js/combat/entity-motion.js";
import { STATE_FRAMES, rigFor } from "../js/combat/hero-rig.js";

const mover = (speed, dist = 0, extra = {}) => ({ _mo: { speed, dist, atk: 0, hit: 0, ...extra } });

describe("🎞️ تحريك البطل المركّب بسلاسة", () => {
  it("مشي بطيء بإطاري المشي وجري سريع بإطاري الجري، بعتبتين", () => {
    const e = mover(40);
    expect([2, 3]).toContain(rigAnimate(e, 0).frame);
    e._mo.speed = 140;
    expect([4, 5]).toContain(rigAnimate(e, 16).frame);
    // بين العتبتين يبقى جريًا (لا يتأرجح)
    e._mo.speed = 75;
    expect([4, 5]).toContain(rigAnimate(e, 32).frame);
    e._mo.speed = 50;
    expect([2, 3]).toContain(rigAnimate(e, 48).frame);
  });

  it("الخطوة تتبدل بالمسافة لا بالزمن", () => {
    const e = mover(140, 1);
    const f1 = rigAnimate(e, 0).frame;
    expect(rigAnimate(e, 500).frame).toBe(f1); // الزمن وحده لا يبدّل الخطوة
    e._mo.dist = 1 + RUN_STEP_PX;
    expect(rigAnimate(e, 516).frame).not.toBe(f1);
    expect(WALK_STEP_PX).toBeLessThan(RUN_STEP_PX);
  });

  it("الضربة: تهيئة ثم ضربة ثم متابعة ثم حراسة ثم عودة", () => {
    const e = mover(0);
    rigAnimate(e, 0);
    e._mo.atk = 1;
    const seq = [0, 100, 200, 330, ATTACK_MS + 20].map((t) => rigAnimate(e, 1000 + t).frame);
    expect(seq.slice(0, 4)).toEqual([STATE_FRAMES.windup, STATE_FRAMES.strike, STATE_FRAMES.follow, 11]);
    expect(STATE_FRAMES.idle).toContain(seq[4]);
  });

  it("انتقال ناعم: الإطار السابق يبقى مع نسبة مزج تصل إلى 1", () => {
    const e = mover(0);
    rigAnimate(e, 0);
    e._mo.atk = 1;
    const a = rigAnimate(e, 1000, 52, 0);
    expect(a.prevFrame).toBeGreaterThanOrEqual(0);
    expect(a.blend).toBeLessThan(1);
    // السلاح بين وضعيتي الإطارين لا قافز إلى الجديد
    expect(a.rig.angle).not.toBe(rigFor(STATE_FRAMES.windup, 0).angle);
    expect(rigAnimate(e, 1070, 52, 0).blend).toBe(1);
  });

  it("الإصابة والسقوط لهما الأولوية", () => {
    expect(rigAnimate(mover(140, 0, { hit: 0.8 }), 0).frame).toBe(STATE_FRAMES.hurt);
    expect(rigAnimate({ downed: true }, 0).frame).toBe(STATE_FRAMES.down);
  });

  it("توقف بعد جري = انحناءة كبح قصيرة ثم وقوف", () => {
    const e = mover(140, 5);
    rigAnimate(e, 0);
    e._mo.speed = 0;
    expect(rigAnimate(e, 20).frame).toBe(6);
    expect(STATE_FRAMES.idle).toContain(rigAnimate(e, 40 + SETTLE_MS).frame);
  });

  it("الظل يتسع أثناء الجري", () => {
    const e = mover(140, 3);
    rigAnimate(e, 0);
    expect(rigShadow(e).w).toBeGreaterThan(1);
    expect(rigShadow({}).w).toBe(1);
  });

  it("blendRig يدور بأقصر طريق ويحترم الطرفين", () => {
    const a = { x: 0, y: 0, angle: 170, scale: 1, inFront: false };
    const b = { x: 1, y: 1, angle: -170, scale: 2, inFront: true };
    const m = blendRig(a, b, 0.5);
    expect(Math.abs(Math.abs(m.angle) - 180)).toBeLessThan(0.01);
    expect(m.x).toBe(0.5);
    expect(blendRig(a, b, 1)).toBe(b);
  });

  it("frameTween ينتقل ثم يستقر", () => {
    const h = {};
    frameTween(h, 0, 0);
    const mid = frameTween(h, 1, 100, 200);
    expect(mid.prevFrame).toBe(0);
    const mid2 = frameTween(h, 1, 200, 200);
    expect(mid2.blend).toBeGreaterThan(0.4);
    expect(frameTween(h, 1, 400, 200).prevFrame).toBe(-1);
  });

  it("أثر النصل يُمسح بعد عمره", () => {
    const tr = [];
    pushSwingTrail(tr, { x: 0, y: 0, hx: 0, hy: 5 }, 0, true);
    pushSwingTrail(tr, { x: 5, y: 0, hx: 0, hy: 5 }, 10, true);
    expect(tr).toHaveLength(2);
    pushSwingTrail(tr, null, 500, false);
    expect(tr).toHaveLength(0);
  });
});

describe("🏃 مع لوحة الحركة الإضافية", () => {
  const withMove = async () => {
    const rig = await import("../js/combat/hero-rig.js");
    return rig;
  };
  it("الأطر الوسيطة تُستعمل فقط إن حُمّلت اللوحة، وإلا البديل الأساسي", async () => {
    const { MOVE_FRAMES } = await withMove();
    // في الاختبار لا تُحمّل الصور: البطل يبقى على الإطارات الأساسية
    const e = mover(140, 3);
    expect([4, 5]).toContain(rigAnimate(e, 0, 52, 0, "prince").frame);
    expect(MOVE_FRAMES.run).toHaveLength(4);
  });
  it("مراحل الضربة بلوحة الحركة تنتهي في الوقت نفسه", async () => {
    const { MOVE_ATTACK_PHASES } = await import("../js/combat/rig-anim.js");
    for (const ph of Object.values(MOVE_ATTACK_PHASES)) expect(ph[ph.length - 1][0]).toBe(ATTACK_MS);
  });
});

describe("↗️ ميل التسارع وانتقال لوحات الحركة", () => {
  it("الانطلاق يميل للأمام والكبح للخلف", () => {
    const e = { x: 0, y: 0, facing: 1, hp: 10 };
    stepMotion(e, 0);
    for (let t = 16; t <= 160; t += 16) { e.x += 3; stepMotion(e, t); }
    const go = getPose(e, 160, 16, true).rot;
    for (let t = 176; t <= 260; t += 16) stepMotion(e, t);
    const brake = getPose(e, 260, 16, true).rot;
    expect(go).toBeGreaterThan(0);
    expect(brake).toBeLessThan(go);
  });

  it("sheetFrameBlend يمزج الإطار السابق ثم يتوقف", () => {
    const e = {};
    sheetFrameBlend(e, 4, 0);
    const b = sheetFrameBlend(e, 0, 100);
    expect(b.prev).toBe(4);
    expect(sheetFrameBlend(e, 0, 300).prev).toBe(-1);
    expect(sheetFrameBlend({ frame: 7 }, 7, 0).prev).toBe(-1);
  });
});

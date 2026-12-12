import { describe, it, expect } from "vitest";
import { stepMotion, getPose, kickHit, kickAttack } from "../js/combat/entity-motion.js";
import { spawnWeaponHit, hitStyleFor, updateHitFx, HIT_STYLES } from "../js/combat/weapon-hit-fx.js";
import { weaponSwingPose } from "../js/combat/weapon-visuals.js";
import { updatePvPParticles } from "../js/combat/combat-effects.js";

/** يحرّك الكائن خطوة بخطوة بمعدل 60 إطار/ث ويعيد الوقت النهائي */
function walk(ent, frames, vx, t0 = 1000) {
  let t = t0;
  stepMotion(ent, t);
  for (let i = 0; i < frames; i++) {
    t += 1000 / 60;
    ent.x += vx / 60;
    stepMotion(ent, t);
  }
  return t;
}

describe("🎬 الحركة الإجرائية", () => {
  it("الكائن الماشي يقفز ويتمايل، والواقف يتنفّس فقط", () => {
    const walker = { id: "a", x: 0, y: 0, facing: 1, hp: 10 };
    let maxLift = 0, maxRot = 0;
    let t = walk(walker, 5, 40);
    for (let i = 0; i < 30; i++) {
      t += 1000 / 60;
      walker.x += 40 / 60;
      stepMotion(walker, t);
      const p = getPose(walker, t, 16);
      maxLift = Math.max(maxLift, -p.oy);
      maxRot = Math.max(maxRot, Math.abs(p.rot));
    }
    expect(maxLift).toBeGreaterThan(1.5);
    expect(maxRot).toBeGreaterThan(0.03);

    const idle = { id: "b", x: 0, y: 0, facing: 1, hp: 10 };
    const t2 = walk(idle, 30, 0);
    const p = getPose(idle, t2, 16);
    expect(Math.abs(p.oy)).toBeLessThan(0.01);
    expect(Math.abs(p.rot)).toBeLessThan(0.001);
    expect(Math.abs(p.sy - 1)).toBeLessThan(0.03);
  });

  it("الاستدارة ناعمة: لا تنقلب فورًا، وتكتمل خلال ربع ثانية", () => {
    const e = { id: "c", x: 0, y: 0, facing: 1, hp: 10 };
    let t = walk(e, 2, 0);
    e.facing = -1;
    t += 1000 / 60;
    stepMotion(e, t);
    expect(getPose(e, t).face).toBeGreaterThan(-1);
    for (let i = 0; i < 15; i++) { t += 1000 / 60; stepMotion(e, t); }
    expect(getPose(e, t).face).toBe(-1);
  });

  it("الضربة ترد الكائن بعيدًا عن الضارب وتومضه ثم تزول", () => {
    const e = { id: "d", x: 100, y: 100, facing: 1, hp: 10 };
    let t = walk(e, 2, 0);
    kickHit(e, 50, 100);
    const p = getPose(e, t);
    expect(p.ox).toBeGreaterThan(2);
    expect(p.flash).toBe(1);
    for (let i = 0; i < 30; i++) { t += 1000 / 60; stepMotion(e, t); }
    const after = getPose(e, t);
    expect(after.flash).toBe(0);
    expect(Math.abs(after.ox)).toBeLessThan(0.01);
  });

  it("نقص الصحة القادم من الخادم يومض الكائن أيضًا", () => {
    const e = { id: "e", x: 0, y: 0, facing: 1, hp: 100 };
    let t = walk(e, 2, 0);
    e.hp = 80;
    t += 1000 / 60;
    stepMotion(e, t);
    expect(getPose(e, t).flash).toBeGreaterThan(0.5);
  });

  it("الهجوم يندفع نحو الهدف ثم يعود", () => {
    const e = { id: "f", x: 0, y: 0, facing: 1, hp: 10 };
    let t = walk(e, 2, 0);
    kickAttack(e, -100, 0);
    let minOx = 0;
    for (let i = 0; i < 20; i++) { t += 1000 / 60; stepMotion(e, t); minOx = Math.min(minOx, getPose(e, t).ox); }
    expect(minOx).toBeLessThan(-3);
    expect(Math.abs(getPose(e, t).ox)).toBeLessThan(0.01);
  });

  it("الانتقال البعيد (إحياء) لا يُحسب مشيًا", () => {
    const e = { id: "g", x: 0, y: 0, facing: 1, hp: 10 };
    let t = walk(e, 2, 0);
    e.x = 2000;
    t += 1000 / 60;
    stepMotion(e, t);
    expect(e._mo.speed).toBeLessThan(1);
  });
});

describe("💥 تأثير ضرب لكل سلاح", () => {
  const seq = () => { let s = 1; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };
  const run = (style, isCrit = false) => {
    const w = { _pvpParticles: [] };
    const shake = spawnWeaponHit(w, { x: 300, y: 300, fromX: 200, fromY: 300, style, isCrit, rng: seq() });
    // نُكمل الطيران حتى تنفجر الإصابة
    for (let i = 0; i < 30; i++) updatePvPParticles(w, 1 / 60);
    return { w, shake };
  };
  const signature = (style) => {
    const w = { _pvpParticles: [] };
    spawnWeaponHit(w, { x: 300, y: 300, fromX: 200, fromY: 300, style, rng: seq() });
    for (let i = 0; i < 40 && w._hitFx.some((f) => f.type === "proj"); i++) updateHitFx(w, 1 / 60);
    const types = w._hitFx.map((f) => f.type).sort().join(",");
    const shapes = [...new Set(w._pvpParticles.map((p) => p.shape || "dot"))].sort().join(",");
    return types + "|" + shapes;
  };

  it("الأسلحة الستة لها ستة توقيعات بصرية مختلفة", () => {
    const sigs = ["w1", "w2", "w3", "w4", "w5", "w6"].map(signature);
    expect(new Set(sigs).size).toBe(6);
  });

  it("القوسان يطلقان سهمًا يطير أولًا ثم ينفجر عند الهدف", () => {
    for (const style of ["w2", "w5"]) {
      const w = { _pvpParticles: [] };
      spawnWeaponHit(w, { x: 400, y: 300, fromX: 200, fromY: 300, style, rng: seq() });
      expect(w._hitFx.map((f) => f.type)).toEqual(["proj"]);
      expect(w._pvpParticles.length).toBe(0);
      for (let i = 0; i < 30 && w._hitFx.some((f) => f.type === "proj"); i++) updateHitFx(w, 1 / 60);
      expect(w._hitFx.some((f) => f.type !== "proj")).toBe(true);
      expect(w._pvpParticles.length).toBeGreaterThan(0);
    }
  });

  it("القوس الناري يخرج جمرًا صاعدًا ودخانًا", () => {
    const { w } = run("w5");
    // الجمر جاذبيته سالبة (يصعد)
    expect(w._pvpParticles.some((p) => p.shape === "ember")).toBe(true);
  });

  it("الفأس أثقل اهتزازًا من القوس", () => {
    expect(run("w6").shake).toBeGreaterThan(run("w2").shake);
  });

  it("الضربة الحرجة أكبر: وميض أبيض وحلقة ذهبية إضافيان", () => {
    const w = { _pvpParticles: [] };
    spawnWeaponHit(w, { x: 300, y: 300, fromX: 200, fromY: 300, style: "w1", isCrit: true, rng: seq() });
    expect(w._hitFx.some((f) => f.type === "flash" && f.color === "#ffffff")).toBe(true);
    expect(w._hitFx.some((f) => f.type === "ring" && f.color === "#ffd700")).toBe(true);
  });

  it("مصدر الضربة يحدد النمط: سلاح، دور جندي، أو لكمة بلا سلاح", () => {
    expect(hitStyleFor("w3")).toBe("w3");
    expect(hitStyleFor("")).toBe("fist");
    expect(hitStyleFor("unknown")).toBe("fist");
    expect(hitStyleFor({ role: "archer" })).toBe("unit-archer");
    expect(hitStyleFor({ role: "mystery" })).toBe("unit-warrior");
    for (const k of Object.keys(HIT_STYLES)) expect(() => run(k)).not.toThrow();
  });

  it("الجسيمات محدودة العدد مهما كثرت الضربات", () => {
    const w = { _pvpParticles: [] };
    for (let i = 0; i < 300; i++) spawnWeaponHit(w, { x: 300, y: 300, fromX: 250, fromY: 300, style: "w6", isCrit: true });
    expect(w._pvpParticles.length).toBeLessThanOrEqual(420);
    expect(w._hitFx.length).toBeLessThanOrEqual(140);
  });

  it("إحداثيات غير صالحة لا تكسر شيئًا", () => {
    const w = { _pvpParticles: [] };
    expect(() => spawnWeaponHit(w, { x: NaN, y: 1, style: "w1" })).not.toThrow();
    expect(w._hitFx).toBeUndefined();
  });
});

describe("🗡️ أرجحة السلاح فوق القائد", () => {
  it("يُرفع للخلف ثم يهوي نحو الهدف ثم يعود لمكانه", () => {
    expect(weaponSwingPose(0.25, 1).angle).toBeLessThan(0);
    expect(weaponSwingPose(0.55, 1).angle).toBeGreaterThan(0);
    expect(weaponSwingPose(0.55, -1).angle).toBeLessThan(0);
    expect(weaponSwingPose(1, 1)).toEqual({ angle: 0, dx: 0, dy: 0 });
  });
});

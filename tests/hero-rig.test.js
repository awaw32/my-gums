// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, existsSync } from "fs";
import {
  FRAMES, CELL, FRAME_RIG, KIND_RIG, WEAPON_RIG, HERO_SHEETS, GAME_WEAPON_CELL, HERO_CHOICES, validHero, GAME_WEAPON_FX,
  MOVE_FRAME_RIG, HERO_FRAME_RIG, ALL_FRAMES, MOVE_SHEETS, MOVE_FALLBACK, rigFor, heroFrame, heroLookFor, setOverride, clearOverrides, exportOverrides, drawRiggedHero, STATE_FRAMES,
} from "../js/combat/hero-rig.js";

const webpSize = (path) => {
  const buf = readFileSync(path);
  return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
};

describe("🦾 لوحات الأبطال والأسلحة", () => {
  it("كل لوحة شريط 16 خلية مربعة بعد إزالة الخلفية", () => {
    for (const n of [...HERO_SHEETS.map((h) => "hero-" + h), "weapons"]) {
      const p = `assets/images/map/heroes/${n}.webp`;
      expect(existsSync(p), p).toBe(true);
      expect(webpSize(p), n).toEqual({ w: CELL * FRAMES, h: CELL });
    }
    // لوحات الحركة الإضافية بالحجم نفسه، ولكل إطار منها إعداد سلاح وبديل من اللوحة الأساسية
    for (const h of MOVE_SHEETS) expect(webpSize(`assets/images/map/heroes/hero-${h}-move.webp`), h).toEqual({ w: CELL * FRAMES, h: CELL });
    expect(MOVE_FRAME_RIG).toHaveLength(FRAMES);
    expect(MOVE_FALLBACK).toHaveLength(FRAMES);
    const fx = webpSize("assets/images/map/heroes/weapon-fx.webp");
    expect(fx.w).toBe(fx.h * 16);
  });

  it("إعداد لكل إطار من 0 إلى 15 فيه x,y,angle,scale,inFront، والنسب داخل الخلية", () => {
    expect(FRAME_RIG).toHaveLength(FRAMES);
    for (const r of FRAME_RIG) {
      expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x).toBeLessThanOrEqual(1);
      expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y).toBeLessThanOrEqual(1);
      expect(typeof r.angle).toBe("number");
      expect(r.scale).toBeGreaterThan(0);
      expect(typeof r.inFront).toBe("boolean");
    }
    expect(WEAPON_RIG).toHaveLength(16);
    for (const w of WEAPON_RIG) expect(KIND_RIG[w.kind], w.name).toBeTruthy();
  });

  it("الإعداد يُدمج: إطار ← نوع السلاح ← تعديلات الضبط الحي", () => {
    clearOverrides();
    expect(rigFor(0, 0)).toEqual(FRAME_RIG[0]); // سيف = الأساس
    const bow = rigFor(0, 12);
    expect(bow.angle).toBe(KIND_RIG.bow[0].angle);
    expect(bow.x).toBe(FRAME_RIG[0].x);
    setOverride("weapon", 12, 0, { angle: -77 });
    expect(rigFor(0, 12).angle).toBe(-77);
    expect(rigFor(0, 13).angle).toBe(KIND_RIG.bow[0].angle); // سلاح آخر من نفس النوع لا يتأثر
    setOverride("kind", "bow", 3, { scale: 0.9 });
    expect(rigFor(3, 13).scale).toBe(0.9);
    expect(JSON.parse(localStorage.getItem("dk_rig_overrides")).weapon["12"]["0"].angle).toBe(-77);
    expect(exportOverrides()).toContain("-77");
    clearOverrides();
    expect(rigFor(0, 12).angle).toBe(KIND_RIG.bow[0].angle);
    // إطار خارج المدى يُقصّ
    expect(rigFor(99, 0)).toEqual(MOVE_FRAME_RIG[15]);
    expect(rigFor(16, 0)).toEqual(MOVE_FRAME_RIG[0]);
  });
  it("قبضة البطل الخاصة تعلو الأساس ولا تغيّر غيره، وزاوية نوع السلاح تعلوها", () => {
    for (const [hero, frames] of Object.entries(HERO_FRAME_RIG)) {
      expect(HERO_SHEETS).toContain(hero);
      for (const [f, r] of Object.entries(frames)) {
        expect(Number(f)).toBeLessThan(ALL_FRAMES);
        expect(r.x).toBeGreaterThan(0); expect(r.x).toBeLessThan(1);
        expect(r.y).toBeGreaterThan(0); expect(r.y).toBeLessThan(1);
      }
    }
    expect(rigFor(10, 0, "warden")).toEqual({ ...FRAME_RIG[10], ...HERO_FRAME_RIG.warden[10] });
    expect(rigFor(10, 0, "lion")).toEqual(FRAME_RIG[10]);
    expect(rigFor(10, 8, "warden").angle).toBe(KIND_RIG.pole[10].angle);
    expect(rigFor(10, 8, "warden").x).toBe(HERO_FRAME_RIG.warden[10].x);
  });
});

describe("🎬 اختيار الإطار والمظهر في اللعبة", () => {
  beforeEach(() => clearOverrides());

  it("الحالة → الإطار: وقوف، مشي، تحضير/ضربة/متابعة، ألم، سقوط", () => {
    expect(STATE_FRAMES.idle).toContain(heroFrame({ _mo: { speed: 0, atk: 0, hit: 0, phase: 0 } }, 0));
    expect(STATE_FRAMES.walk).toContain(heroFrame({ _mo: { speed: 40, atk: 0, hit: 0, phase: 1 } }));
    expect(heroFrame({ _mo: { speed: 0, atk: 0.9, hit: 0 } })).toBe(STATE_FRAMES.windup);
    expect(heroFrame({ _mo: { speed: 0, atk: 0.55, hit: 0 } })).toBe(STATE_FRAMES.strike);
    expect(heroFrame({ _mo: { speed: 0, atk: 0.3, hit: 0 } })).toBe(STATE_FRAMES.follow);
    expect(heroFrame({ _mo: { speed: 0, atk: 0, hit: 0.8 } })).toBe(STATE_FRAMES.hurt);
    expect(heroFrame({ downed: true })).toBe(STATE_FRAMES.down);
  });

  it("البطل من اختيار اللاعب لا من سلاحه: تغيير السلاح لا يغيّر الشخصية", () => {
    for (const h of HERO_CHOICES) {
      expect(HERO_SHEETS).toContain(h.id);
      for (const w of ["", "w1", "w2", "w6"]) expect(heroLookFor(w, h.id).hero).toBe(h.id);
    }
    // بلا اختيار = الأمير مهما كان السلاح
    for (const w of ["w1", "w2", "w4", "w5", "w6"]) expect(heroLookFor(w).hero).toBe("prince");
    expect(heroLookFor("w2", "<script>").hero).toBe("prince");
    expect(validHero("lion")).toBe("lion");
    expect(validHero("")).toBe("prince");
  });

  it("كل سلاح في اللعبة له خانة سلاح وأثر، وبلا سلاح = الأمير بيدين خاليتين", () => {
    for (const w of ["w1", "w2", "w3", "w4", "w5", "w6"]) {
      const l = heroLookFor(w);
      expect(HERO_SHEETS).toContain(l.hero);
      expect(l.weapon).toBe(GAME_WEAPON_CELL[w]);
      expect(l.fx).toBe(GAME_WEAPON_FX[w]);
    }
    expect(WEAPON_RIG[heroLookFor("w2").weapon].kind).toBe("bow");
    expect(WEAPON_RIG[heroLookFor("w6").weapon].kind).toBe("heavy");
    expect(heroLookFor("")).toEqual({ hero: "prince", weapon: -1, fx: -1 });
    expect(heroLookFor("<x>")).toEqual({ hero: "prince", weapon: -1, fx: -1 });
  });

  it("قبل تحميل الصور يعيد false فيبقى الرسم القديم", () => {
    const ctx = new Proxy({}, { get: () => () => {} });
    expect(drawRiggedHero(ctx, { hero: "prince", weapon: 0, frame: 0 })).toBe(false);
  });
});

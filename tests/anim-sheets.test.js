// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { ANIM_SHEETS } from "../js/world.js";

describe("🎞️ لوحات حركة الشخصيات", () => {
  it("كل لوحة مسجلة لها ملف، وموضع القدمين معقول", () => {
    const keys = Object.keys(ANIM_SHEETS);
    expect(keys.length).toBeGreaterThanOrEqual(30);
    for (const k of keys) {
      expect(existsSync(`assets/images/map/anim/${k}.webp`), k).toBe(true);
      expect(ANIM_SHEETS[k].frames).toBe(8);
      expect(ANIM_SHEETS[k].foot).toBeGreaterThan(0.5);
      expect(ANIM_SHEETS[k].foot).toBeLessThanOrEqual(1);
    }
  });

  it("جيشك وقادة اللاعبين وجندي العدو لهم لوحات", () => {
    for (const k of ["unit-warrior", "unit-archer", "unit-shield", "unit-cavalry", "unit-scout", "unit-siege", "leader-player", "leader-ally", "leader-enemy", "soldier-enemy"]) {
      expect(ANIM_SHEETS[k], k).toBeTruthy();
    }
  });

  it("كل لوحة 8 إطارات متساوية العرض", () => {
    for (const k of Object.keys(ANIM_SHEETS)) {
      const buf = readFileSync(`assets/images/map/anim/${k}.webp`);
      // VP8X: العرض والارتفاع في البايتات 24..29 (24 بت، +1)
      const w = 1 + buf.readUIntLE(24, 3), h = 1 + buf.readUIntLE(27, 3);
      expect(h, k).toBe(k === "map-boss" ? 300 : 200); // زعيم الخريطة يُرسم أكبر من غيره
      expect(w % 8, k).toBe(0);
    }
  });
});

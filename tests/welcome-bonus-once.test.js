import { describe, it, expect } from "vitest";
import { isReturningPlayer } from "../js/save.js";

describe("الرصيد الترحيبي مرة واحدة", () => {
  it("حساب جديد يأخذه، ومن أعاد الدخول قبل أول خبرة لا يأخذه ثانية", () => {
    const fresh = { level: 1, xp: 0, buildings: {} };
    expect(isReturningPlayer(fresh, true)).toBe(false);
    expect(isReturningPlayer(fresh, undefined)).toBe(false);
    expect(isReturningPlayer(fresh, false)).toBe(true);
  });
  it("من عنده تقدم محلي يبقى لاعبًا قديمًا", () => {
    expect(isReturningPlayer({ level: 1, xp: 5 }, undefined)).toBe(true);
    expect(isReturningPlayer({ level: 3, xp: 0 }, true)).toBe(true);
  });
});

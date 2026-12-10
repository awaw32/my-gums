import { describe, it, expect } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { sanitizePlayerData } = require("../server/validation/player.js");

describe("المال عدد صحيح في الحفظ", () => {
  it("يقرّب الكسر للأسفل", () => {
    expect(sanitizePlayerData({ cash: 1234.987 }).cash).toBe(1234);
  });
  it("يترك العدد الصحيح كما هو", () => {
    expect(sanitizePlayerData({ cash: 500 }).cash).toBe(500);
  });
  it("لا يضيف cash إن لم يُرسل", () => {
    expect("cash" in sanitizePlayerData({ gold: 3 })).toBe(false);
  });
  it("ما زال يرفض السالب", () => {
    expect(() => sanitizePlayerData({ cash: -1 })).toThrow();
  });
});

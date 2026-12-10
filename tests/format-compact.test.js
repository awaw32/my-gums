import { describe, it, expect } from "vitest";
import { formatCompact } from "../js/economy.js";

describe("formatCompact", () => {
  it("يبقي الأرقام الصغيرة كما هي", () => {
    expect(formatCompact(0)).toBe("0");
    expect(formatCompact(999)).toBe("999");
  });
  it("يضيف K من 1000 ويبقى قصيرًا", () => {
    expect(formatCompact(1000)).toBe("1K");
    expect(formatCompact(1250)).toBe("1.2K");
    expect(formatCompact(12345)).toBe("12.3K");
    expect(formatCompact(987654)).toBe("987K");
    expect(formatCompact(999999)).toBe("999K");
  });
  it("ينتقل إلى M وB", () => {
    expect(formatCompact(1500000)).toBe("1.5M");
    expect(formatCompact(2e9)).toBe("2B");
  });
});

// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { computeToday } from "../js/ui/today-panel.js";
import { EventManager } from "../js/events.js";

describe("لوحة «اليوم»", () => {
  afterEach(() => { delete window._loadoutManager; });

  it("تجمع الهدية والتحديات وتعد المنجز", () => {
    window._loadoutManager = { progress: { getDailyChallenges: () => [
      { id: "a", mode: "horde", text: "x", progress: 5, target: 5, done: true },
      { id: "b", mode: "cave", text: "y", progress: 1, target: 3, done: false },
    ] } };
    const ui = { dailyLogin: { lastClaimDate: "" } };
    const t = computeToday(ui);
    expect(t.total).toBe(3);
    expect(t.done).toBe(1);
    expect(t.items.filter(i => i.kind === "challenge")).toHaveLength(2);
    expect(t.hasReady).toBe(true);
  });

  it("الهدية المستلمة اليوم لا تُظهر تنبيهًا", () => {
    const t = computeToday({ dailyLogin: { lastClaimDate: new Date().toDateString() } });
    expect(t.hasReady).toBe(false);
    expect(t.done).toBe(1);
  });
});

describe("الحدث القادم", () => {
  it("حدث الأسبوع القادم يبدأ خلال أسبوع على الأكثر", () => {
    const up = new EventManager().getUpcoming();
    expect(up.title).toBeTruthy();
    expect(up.startsIn).toBeGreaterThan(0);
    expect(up.startsIn).toBeLessThanOrEqual(7 * 86400);
  });
});

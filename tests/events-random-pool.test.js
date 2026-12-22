import { describe, it, expect } from "vitest";
import { EventManager } from "../js/events.js";

// 🎲 الدوران العشوائي كل 5 دقائق كان يشمل أحداث القوة الطويلة (24 ساعة):
// سباق الإبل (×2) وأسبوع القوة (+50%). فكانت قوة اللاعب تتقلب فجأة بلا اختياره،
// ويمكن أن تجتمع مع حدث الأسبوع (×1.5 × ×2 = ×3) فتُخترق بوابات القوة.
describe("🎲 مجموعة الأحداث العشوائية (كل 5 دقائق)", () => {
  it("لا تتضمن أحداث القوة الطويلة (power_week / camel_race)", () => {
    const ev = new EventManager();
    const ids = ev.getRandomPool().map(e => e.id);
    expect(ids).not.toContain("power_week");
    expect(ids).not.toContain("camel_race");
    expect(ids.length).toBeGreaterThan(0);
  });

  it("تتضمن الأحداث القصيرة (gold_rush / xp_boost / pvp_tournament / oasis_bonus)", () => {
    const ev = new EventManager();
    const ids = ev.getRandomPool().map(e => e.id);
    for (const id of ["gold_rush", "xp_boost", "pvp_tournament", "oasis_bonus"]) {
      expect(ids).toContain(id);
    }
  });

  it("تستبعد الحدث النشط حاليًا", () => {
    const ev = new EventManager();
    ev.startEvent("gold_rush");
    expect(ev.getRandomPool().map(e => e.id)).not.toContain("gold_rush");
  });

  it("حدث الأسبوع يبقى ممكنًا في الدوران الحتمي ويكون للجميع", () => {
    const ev = new EventManager();
    const started = ev.ensureWeeklyEvent();
    expect(started).toBeTruthy();
    expect(ev.getRandomPool().map(e => e.id)).not.toContain(started.id);
  });

  it("أحداث القوة الطويلة ما زالت تعمل عند بدئها صراحة", () => {
    const ev = new EventManager();
    expect(ev.startEvent("camel_race")).toBe(true);
    expect(ev.getMult("mult_power")).toBe(2);
    expect(ev.startEvent("power_week")).toBe(true);
    expect(ev.getMult("mult_power")).toBe(3);
  });
});

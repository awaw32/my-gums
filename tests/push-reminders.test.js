import { describe, it, expect } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { pickReminder, recordSent, isQuietHour, MAX_PER_DAY } = require("../server/reminderPush.js");

const DAY = 86400000;
const HOUR = 3600000;
// 2026-12-10 12:00 UTC = 15:00 بتوقيت السعودية (خارج ساعات النوم)
const NOON = Date.UTC(2026, 11, 10, 12, 0, 0);

describe("الإشعارات الذكية", () => {
  it("لا تذكير للاعب نشط اليوم ولا هدية له", () => {
    expect(pickReminder({ last_active: NOON - HOUR, lastGiftClaimedTimestamp: Date.now() }, NOON)).toBeNull();
  });
  it("تذكير للغائب منذ يوم", () => {
    const m = pickReminder({ last_active: NOON - DAY, lastGiftClaimedTimestamp: Date.now() }, NOON);
    expect(m?.title).toBeTruthy();
  });
  it("لا إزعاج لمن غاب أكثر من أسبوعين", () => {
    expect(pickReminder({ last_active: NOON - 15 * DAY, lastGiftClaimedTimestamp: Date.now() }, NOON)).toBeNull();
  });
  it("لا شيء في ساعات النوم بتوقيت السعودية", () => {
    const night = Date.UTC(2026, 11, 10, 22, 0, 0); // 01:00 فجرًا بالسعودية
    expect(isQuietHour(night)).toBe(true);
    expect(isQuietHour(NOON)).toBe(false);
    expect(pickReminder({ last_active: night - DAY, lastGiftClaimedTimestamp: Date.now() }, night)).toBeNull();
  });
  it("اكتمال البحث له الأولوية", () => {
    const p = { last_active: NOON - 2 * HOUR, lastGiftClaimedTimestamp: Date.now(), researchActive: { cat: "a", skill: "b", endsAt: NOON - 10 * 60000 } };
    expect(pickReminder(p, NOON).key).toBe(`research:${NOON - 10 * 60000}`);
  });
  it("الحدث نفسه لا يُرسل مرتين، وساعتان بين كل إشعارين، و3 يوميًا كحد", () => {
    const p = { last_active: NOON - DAY, lastGiftClaimedTimestamp: Date.now(), researchActive: { endsAt: NOON - 60000 } };
    const first = pickReminder(p, NOON);
    recordSent(p, first.key, NOON);
    expect(pickReminder(p, NOON + HOUR)).toBeNull(); // أقل من ساعتين
    const second = pickReminder(p, NOON + 2 * HOUR);
    expect(second.key).not.toBe(first.key);
    recordSent(p, second.key, NOON + 2 * HOUR);
    const third = pickReminder(p, NOON + 4 * HOUR);
    recordSent(p, third.key, NOON + 4 * HOUR);
    expect(p.pushLog.count).toBe(MAX_PER_DAY);
    expect(pickReminder(p, NOON + 6 * HOUR)).toBeNull();
  });
  it("خزنة الاستثمار الممتلئة", () => {
    const p = { last_active: NOON - 2 * HOUR, lastGiftClaimedTimestamp: Date.now(), investments: { levels: { well: 2 }, lastTs: NOON - 9 * HOUR } };
    expect(pickReminder(p, NOON).key.startsWith("invest:")).toBe(true);
  });
  it("جائزة زعيم معلّقة", () => {
    const p = { last_active: NOON - 2 * HOUR, lastGiftClaimedTimestamp: Date.now(), worldBoss: { pending: { weekKey: 5, rank: 2 } } };
    expect(pickReminder(p, NOON).key).toBe("bosspending:5");
  });
});

import { describe, it, expect } from "vitest";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { pickReminder } = require("../server/reminderPush.js");

const DAY = 86400000;

describe("تذكيرات الإشعارات", () => {
  it("لا تذكير للاعب نشط اليوم ولا هدية له", () => {
    const now = Date.now();
    expect(pickReminder({ last_active: now - 3600000, lastGiftClaimedTimestamp: now }, now)).toBeNull();
  });
  it("تذكير بتحديات الحرب للغائب منذ يوم", () => {
    const now = Date.now();
    const m = pickReminder({ last_active: now - DAY, lastGiftClaimedTimestamp: now }, now);
    expect(m?.title).toBeTruthy();
  });
  it("لا إزعاج لمن غاب أكثر من أسبوع", () => {
    const now = Date.now();
    expect(pickReminder({ last_active: now - 10 * DAY, lastGiftClaimedTimestamp: now }, now)).toBeNull();
  });
});

import { describe, it, expect } from "vitest";
import friendGifts from "../server/logic/friendGifts.js";
const { recordPlayMates, sendGift, giftStatus, MAX_SENDS_PER_DAY } = friendGifts;

function env() {
  const memStore = new Map();
  const gdp = (u) => ({ username: u, gold: 0 });
  return { memStore, gdp, dirty() {} };
}

describe("🎁 هدية صديق يومية", () => {
  it("الأصدقاء من لعبوا معًا في حزب، والهدية مرة لكل صديق في اليوم", () => {
    const { memStore, gdp, dirty } = env();
    recordPlayMates(memStore, gdp, dirty, ["a", "b"]);
    expect(giftStatus(memStore, gdp, "a").mates).toEqual(["b"]);
    const r = sendGift(memStore, gdp, dirty, "a", "b", 1000);
    expect(r.ok).toBe(true);
    expect(memStore.get("b").gold).toBe(100);
    expect(sendGift(memStore, gdp, dirty, "a", "b", 2000).reason).toBe("already_sent");
    expect(sendGift(memStore, gdp, dirty, "a", "b", 1000 + 86400000).ok).toBe(true);
  });
  it("لا هدية لغير الرفاق ولا للنفس", () => {
    const { memStore, gdp, dirty } = env();
    memStore.set("c", gdp("c"));
    expect(sendGift(memStore, gdp, dirty, "a", "c").reason).toBe("not_mate");
    expect(sendGift(memStore, gdp, dirty, "a", "a").reason).toBe("invalid_target");
  });
  it(`حد ${MAX_SENDS_PER_DAY} هدايا في اليوم`, () => {
    const { memStore, gdp, dirty } = env();
    const names = ["me", "m1", "m2", "m3", "m4", "m5", "m6"];
    recordPlayMates(memStore, gdp, dirty, names);
    const ok = names.slice(1).map((n) => sendGift(memStore, gdp, dirty, "me", n, 5000).ok);
    expect(ok.filter(Boolean).length).toBe(MAX_SENDS_PER_DAY);
  });
});

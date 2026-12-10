import { describe, it, expect } from "vitest";
import { RelicBag, rollRelic, RELIC_TYPES } from "../js/modes/relic-loot.js";

const at = (x, y) => ({ x, y });

describe("🏺 حقيبة آثار الأنماط", () => {
  it("rollRelic يحترم الندرة والمقياس", () => {
    expect(rollRelic(1, () => 0).type).toBe(RELIC_TYPES[0].id);
    const crown = rollRelic(2, () => 0.9999);
    expect(crown.type).toBe("crown");
    expect(crown.value).toBe(RELIC_TYPES[3].value * 2);
  });

  it("يلتقط بالمرور فوق الأثر حتى تمتلئ الخانات", () => {
    const bag = new RelicBag(2);
    bag.ground.push({ x: 0, y: 0, relic: { type: "jar", value: 40 }, droppedAt: 0 });
    bag.ground.push({ x: 10, y: 0, relic: { type: "jar", value: 40 }, droppedAt: 0 });
    bag.ground.push({ x: 20, y: 0, relic: { type: "jar", value: 40 }, droppedAt: 0 });
    bag.update(at(0, 0), 10_000);
    bag.update(at(0, 0), 10_000);
    const r = bag.update(at(0, 0), 10_000);
    expect(bag.items.length).toBe(2);
    expect(bag.ground.length).toBe(1);
    expect(r.offer).toBeUndefined(); // ليس أثمن من الموجود: لا عرض استبدال
  });

  it("الحقيبة الممتلئة تعرض استبدال الأرخص بالأثمن، والقبول يُسقط القديم", () => {
    const bag = new RelicBag(1);
    bag.items.push({ type: "jar", value: 40 });
    bag.ground.push({ x: 0, y: 0, relic: { type: "crown", value: 320 }, droppedAt: 0 });
    const r = bag.update(at(0, 0), 10_000);
    expect(r.offer.take.value).toBe(320);
    expect(bag.acceptSwap(at(5, 5), 10_000)).toBe(true);
    expect(bag.items[0].value).toBe(320);
    expect(bag.ground[0].relic.value).toBe(40);
    // الأثر المرمي لا يُلتقط فورًا
    bag.items = [];
    bag.update(at(5, 5), 10_500);
    expect(bag.items.length).toBe(0);
    bag.update(at(5, 5), 20_000);
    expect(bag.items.length).toBe(1);
  });

  it("رمي خانة، والإخراج يعيد القيمة، والموت يضيّعها", () => {
    const bag = new RelicBag(3);
    bag.items.push({ value: 40 }, { value: 90 });
    expect(bag.dropSlot(0, at(1, 1), 0).value).toBe(40);
    expect(bag.value).toBe(90);
    expect(bag.cashOut()).toEqual({ value: 90, count: 1 });
    bag.items.push({ value: 160 });
    expect(bag.loseAll()).toBe(1);
    expect(bag.value).toBe(0);
  });
});

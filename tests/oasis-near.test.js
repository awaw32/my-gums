import { describe, it, expect } from "vitest";
import { OasisManager } from "../js/oasis-manager.js";

const eco = (power) => ({ power, gold: 0, water: 0, addXp() {} });

describe("تلميح «اقتربت» للواحات", () => {
  it("يظهر من 90% من القوة المطلوبة", () => {
    const m = new OasisManager(eco(7300)); // واحة النخيل تحتاج 8000
    expect(m.getNearOasis()).toMatchObject({ id: 2, gap: 700 });
    expect(m.getBlockReason(2).code).toBe("power_near");
  });
  it("لا يظهر تحت 90% ولا بعد بلوغ القوة", () => {
    expect(new OasisManager(eco(7000)).getNearOasis()).toBeNull();
    expect(new OasisManager(eco(7000)).getBlockReason(2).code).toBe("power");
    expect(new OasisManager(eco(8000)).getNearOasis()).toBeNull();
  });
});

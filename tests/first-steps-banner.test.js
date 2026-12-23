// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { FirstStepsManager } from "../js/first-steps.js";

// 🧭 أُعيد تفعيل بانر «خطواتك الأولى» بعد بيانات الإنتاج (14 لاعبًا تحت المستوى 6).
describe("🧭 بانر خطواتك الأولى", () => {
  it("يعرض الهدف الأول عند البدء، والضغط عليه ينفّذ الانتقال", () => {
    localStorage.clear();
    document.body.innerHTML = "";
    const economy = { resources: { cash: 0, gems: 0 } };
    const m = new FirstStepsManager(economy);
    const b = document.getElementById("first-steps-banner");
    expect(b).toBeTruthy();
    expect(b.dataset.scope).toBe("village");
    expect(b.textContent).toContain("درّب جيشك");
    expect(b.textContent).toContain("1/3");

    let went = null;
    m._onGoto = (id) => { went = id; };
    b.click();
    expect(went).toBe("train");
  });

  it("بعد أول خطوة ينتقل للخطوة الثانية داخل الخريطة", async () => {
    localStorage.clear();
    document.body.innerHTML = "";
    const economy = { resources: { cash: 0, gems: 0 } };
    const m = new FirstStepsManager(economy);
    m._send = () => {};
    await m.notify("train");
    const b = document.getElementById("first-steps-banner");
    expect(b.textContent).toContain("اقتل أول وحش");
    expect(b.dataset.scope).toBe("world");
    expect(b.textContent).toContain("2/3");
  });

  it("يختفي نهائياً بعد إكمال الخطوات الثلاث", async () => {
    localStorage.clear();
    document.body.innerHTML = "";
    const economy = { resources: { cash: 0, gems: 0 } };
    const m = new FirstStepsManager(economy);
    m._send = () => {};
    await m.notify("train");
    await m.notify("kill");
    await m.notify("equip");
    expect(m.done).toBe(true);
    expect(document.getElementById("first-steps-banner")).toBeNull();
  });
});

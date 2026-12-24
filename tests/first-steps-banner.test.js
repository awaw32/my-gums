// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { FirstStepsManager } from "../js/first-steps.js";
import { withFirstStep } from "../js/ui/lands-guide.js";

const banner = () => document.getElementById("first-steps-banner");
function create() {
  const m = new FirstStepsManager({ resources: { cash: 0, gems: 0 } });
  m._send = () => {};
  return m;
}

describe("🧭 خطواتك الأولى", () => {
  beforeEach(() => { localStorage.clear(); document.body.innerHTML = ""; });

  it("خطوة التدريب بطاقة في الأراضي بلا بانر عائم، والضغط ينفّذ الانتقال", () => {
    const m = create();
    expect(banner()).toBeNull();
    expect(m.guideCard().title).toBe("درّب جيشك");
    expect(m.guideCard().val).toBe("1/3");
    expect(m.guideCard().need).toContain("+300");
    let went = null;
    m._onGoto = (id) => { went = id; };
    m.goto();
    expect(went).toBe("train");
  });

  it("خطوة القتال تظهر بانرًا داخل الخريطة ثم يختفي بعدها", async () => {
    const m = create();
    await m.notify("train");
    expect(banner().textContent).toContain("اقتل أول وحش");
    expect(banner().dataset.scope).toBe("world");
    await m.notify("kill");
    expect(banner()).toBeNull();
    expect(m.guideCard().title).toBe("جهّز سلاحاً");
    await m.notify("equip");
    expect(m.done).toBe(true);
    expect(m.guideCard()).toBeNull();
  });

  it("البطاقة لا تظهر قبل بناء أول مبنى، وبعده لا يزيد الصف على ثلاث", () => {
    const card = { key: "first_step" };
    const steps = [{ key: "build" }, { key: "upgrade" }, { key: "move" }];
    expect(withFirstStep(steps, card, { buildings: [{ state: "locked" }] })).toEqual(steps);
    const v = { buildings: [{ state: "ready" }, { state: "locked" }] };
    expect(withFirstStep(steps, card, v).map((s) => s.key)).toEqual(["first_step", "build", "upgrade"]);
    expect(withFirstStep(steps, null, v)).toEqual(steps);
  });
});

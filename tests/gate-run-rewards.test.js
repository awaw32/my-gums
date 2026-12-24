import { describe, it, expect } from "vitest";
const { createGateRun, stageReward, STAGES, MIN_RUN_MS } = require("../server/logic/retention/gateRun");
const fs = require("fs");
import { LANE_X, MAX_LEVEL, createSim } from "../js/gate-run/sim.js";

function setup(p = {}) {
  let t = 1_700_000_000_000;
  const memStore = new Map([["n", { username: "n", gold: 0, cash: 0, gems: 0, ...p }]]);
  const g = createGateRun({ memStore, now: () => t });
  const win = (level) => { g.start("n", level); t += MIN_RUN_MS; return g.claim("n", level); };
  return { g, me: () => memStore.get("n"), wait: (ms) => { t += ms; }, win };
}

describe("جوائز مراحل طريق البوابات (الخادم)", () => {
  it("تدفع جائزة المرحلة مرة واحدة ثم تفتح التالية", () => {
    const { g, me, win } = setup();
    expect(win(1)).toMatchObject({ ok: true, granted: stageReward(1) });
    expect(me().gold).toBe(stageReward(1).gold);
    expect(g.claim("n", 1)).toMatchObject({ ok: false, reason: "not_started" });
    expect(win(1).ok).toBe(false);
    expect(me().gold).toBe(stageReward(1).gold);
    expect(g.getState("n")).toMatchObject({ best: 1, next: 2 });
  });

  it("ترفض القفز فوق المراحل، والطلب بلا بداية، والفوز الأسرع من الممكن", () => {
    const { g, me, wait } = setup();
    expect(g.claim("n", 1).reason).toBe("not_started");
    expect(g.start("n", 25).ok).toBe(false);
    for (const bad of ["1", NaN, null, -1, 1.5, {}]) expect(g.start("n", bad).ok).toBe(false);
    g.start("n", 1);
    wait(MIN_RUN_MS - 1);
    expect(g.claim("n", 1).reason).toBe("too_fast");
    expect(me()).toMatchObject({ gold: 0, cash: 0, gems: 0 });
  });

  it("مجموع الجوائز محدود، وبعد المرحلة الأخيرة لا شيء يُدفع", () => {
    const { g, me, win } = setup();
    for (let l = 1; l <= STAGES; l++) expect(win(l).ok).toBe(true);
    const total = { ...me() };
    expect(total.gems).toBe(100);
    expect(total.gold).toBeLessThan(7000);
    expect(win(STAGES)).toMatchObject({ ok: true, granted: null });
    expect(me().gold).toBe(total.gold);
    expect(g.getState("n").reward).toBeNull();
  });

  it("الحفظ من العميل لا يغيّر المرحلة، وعدد المراحل مطابق للعبة", () => {
    expect(fs.readFileSync("server/routes/api.js", "utf8")).toMatch(/SERVER_OWNED_SAVE_KEYS = new Set\(\[[^\]]*"gateRun"/);
    expect(STAGES).toBe(MAX_LEVEL);
  });

  it("الحد الأدنى للزمن لا يظلم أسرع لاعب", () => {
    let seed = 5;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let fastest = Infinity;
    for (const guns of [2, 4, 6, 8, 12]) for (const breaks of [0, 1, 2, 3]) {
      const s = createSim({ level: 1, ease: 0.4, rand });
      while (s.status === "play" && s.time < 90) {
        s.step(1 / 30, s.blocksBroken < breaks && s.cannons >= guns ? LANE_X : s.cannons < guns ? -LANE_X : 0);
        s.events.length = 0;
      }
      if (s.status === "won") fastest = Math.min(fastest, s.time);
    }
    expect(fastest * 1000).toBeGreaterThan(MIN_RUN_MS);
  });
});

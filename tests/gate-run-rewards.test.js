import { describe, it, expect } from "vitest";
const { createGateRun, ROUNDS, MAX_RANK, MIN_RUN_MS } = require("../server/logic/retention/gateRun");
const { upgradeCost, VILLAGES } = require("../server/logic/villageServer");
const { DAY_MS } = require("../server/logic/retention/common");
const fs = require("fs");
import { LANE_X, MAX_RANK as CLIENT_MAX_RANK, createSim, easeAfter } from "../js/gate-run/sim.js";

function setup(p = {}) {
  let t = 20000 * DAY_MS + 1000;
  const memStore = new Map([["n", { username: "n", gold: 0, cash: 0, gems: 0, scrolls: 0, hammers: 0, ...p }]]);
  const g = createGateRun({ memStore, now: () => t });
  const win = () => { const s = g.getState("n"); t += MIN_RUN_MS; return g.claim("n", s.day, s.next); };
  return { g, me: () => memStore.get("n"), wait: (ms) => { t += ms; }, win, st: () => g.getState("n") };
}
const village = (id, levels = {}) => ({ villageSrv: { current: id, levels: { [id]: levels }, completed: [] } });

describe("التحدي اليومي لطريق البوابات (الخادم)", () => {
  it("جائزة الجولة تكفي لترقية المبنى الذي يحرسه حارسها", () => {
    const { me, win, st } = setup(village("palace_ruins", { b1: 4 }));
    const cost = upgradeCost(VILLAGES[1].buildings[0], 4);
    expect(st()).toMatchObject({ village: 1, next: 1, done: 0, reward: cost });
    expect(win()).toMatchObject({ ok: true, granted: cost });
    expect(me()).toMatchObject(cost);
  });

  it("خمس جولات في اليوم بالترتيب، ثم لا شيء حتى الغد", () => {
    const { g, me, win, wait, st } = setup();
    for (let i = 1; i <= ROUNDS; i++) { expect(st().next).toBe(i); expect(win().ok).toBe(true); }
    expect(st()).toMatchObject({ done: 5, next: null, reward: null });
    const { cash, gems } = me();
    wait(MIN_RUN_MS);
    expect(g.claim("n", st().day, 6).ok).toBe(false);
    expect(g.claim("n", st().day + 1, 1).reason).toBe("expired");
    expect(me()).toMatchObject({ cash, gems: 5 });
    expect(gems).toBe(5);
    wait(DAY_MS);
    expect(st()).toMatchObject({ done: 0, next: 1, rank: 1 });
  });

  it("الطلب المكرر بعد انقطاع الشبكة لا يدفع مرتين، ويعيد نفس الجائزة", () => {
    const { g, me, win, st } = setup();
    const first = win();
    const { cash } = me();
    expect(g.claim("n", first.day, 1)).toMatchObject({ ok: true, again: true, granted: first.granted });
    expect(me().cash).toBe(cash);
    expect(st().done).toBe(1);
  });

  it("الفوز يُقبل بعد إعادة تشغيل الخادم وبعد منتصف الليل", () => {
    const { me, wait, st, g } = setup();
    const { day } = st();
    wait(DAY_MS);
    const afterRestart = createGateRun({ memStore: new Map([["n", me()]]), now: () => (day + 1) * DAY_MS + 5000 });
    expect(afterRestart.claim("n", day, 1).ok).toBe(true);
    expect(g.claim("n", day - 1, 1).reason).toBe("expired");
  });

  it("ترفض القفز فوق الجولات، والأرقام الفاسدة، والفوز الأسرع من الممكن", () => {
    const { g, me, win, st } = setup();
    const { day } = st();
    expect(g.claim("n", day, 2).reason).toBe("wrong_round");
    for (const bad of ["1", NaN, null, -1, 0, 1.5, {}]) {
      expect(g.claim("n", day, bad).ok).toBe(false);
      expect(g.claim("n", bad, 1).ok).toBe(false);
    }
    expect(me()).toMatchObject({ gold: 0, cash: 0, gems: 0 });
    win();
    expect(g.claim("n", day, 2).reason).toBe("too_fast");
  });

  it("الشدة تزيد كل يوم مكتمل حتى حدها، وتعود للصفر في القرية التالية", () => {
    const { me, win, wait, st } = setup(village("wadi", { b1: 3 }));
    const base = st().reward.cash;
    for (let d = 0; d < MAX_RANK + 2; d++) { for (let i = 0; i < ROUNDS; i++) win(); wait(DAY_MS); }
    expect(st().rank).toBe(MAX_RANK);
    expect(st().reward.cash / base).toBeCloseTo(1.5, 1);
    me().villageSrv.current = "mountain";
    expect(st()).toMatchObject({ rank: 0, village: 2 });
    expect(MAX_RANK).toBe(CLIENT_MAX_RANK);
  });

  it("المبنى المكتمل تبقى له جائزة، والحفظ من العميل لا يغيّر السجل", () => {
    const max = Object.fromEntries(VILLAGES[4].buildings.map((b) => [b.id, b.maxLevel]));
    const { st, win } = setup(village("throne", max));
    for (let i = 0; i < ROUNDS; i++) { expect(st().reward.cash).toBeGreaterThan(0); win(); }
    expect(fs.readFileSync("server/routes/api.js", "utf8")).toMatch(/SERVER_OWNED_SAVE_KEYS = new Set\(\[[^\]]*"gateRun"/);
  });

  it("الحد الأدنى للزمن لا يظلم أسرع لاعب", () => {
    let seed = 5;
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    let fastest = Infinity;
    for (const guns of [4, 6, 8, 12]) for (const breaks of [0, 1, 2, 3]) {
      const s = createSim({ level: 1, ease: easeAfter(9), startRiders: 4, rand });
      while (s.status === "play" && s.time < 90) {
        s.step(1 / 30, s.blocksBroken < breaks && s.riders >= guns ? LANE_X : s.riders < guns ? -LANE_X : 0);
        s.events.length = 0;
      }
      if (s.status === "won") fastest = Math.min(fastest, s.time);
    }
    expect(fastest * 1000).toBeGreaterThan(MIN_RUN_MS);
  });
});

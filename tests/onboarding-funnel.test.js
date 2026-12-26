import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ob = require("../server/logic/onboarding.js");
const { createAnalytics } = require("../server/logic/analytics.js");
const { createMemoryStateStore } = require("../server/db/globalState.js");
const { SERVER_OWNED_SAVE_KEYS } = require("../server/routes/api.js");

const H = 3600 * 1000;
const DAY = 24 * H;
const NOW = Date.UTC(2026, 11, 26, 12);

function player(createdAgo, idle, steps = [], extra = {}) {
  const p = { createdAt: NOW - createdAgo, last_active: NOW - idle, ...extra };
  ob.begin(p, p.createdAt);
  steps.forEach((s, i) => ob.mark(p, s, p.createdAt + (i + 1) * 60000));
  return p;
}
const built = { villageSrv: { levels: { wadi: { b1: 1 } } } };
const step = (r, id) => r.steps.find((s) => s.id === id);

describe("🚪 أين يتوقف اللاعبون الجدد", () => {
  it("كل متوقف يُعدّ مرة واحدة عند أول خطوة لم يكملها، والنشط لا يُعدّ متوقفًا", () => {
    const r = ob.computeOnboarding([
      player(3 * DAY, 3 * DAY),
      player(3 * DAY, 2 * DAY, ["entered", "story"]),
      player(2 * DAY, 2 * DAY - H, ["entered", "story"]),
      player(2 * H, H, ["entered", "story"]),
      player(3 * DAY, H, ["entered", "story", "raid_open", "raid_won"], { ...built, unitLevel: 2, kills: 4, equippedWeapon: "sword", level: 6 }),
    ], { now: NOW, openedIn: () => 10 })[7];
    expect(r).toMatchObject({ registered: 5, opened: 10, openedPct: 50, finished: 1, worst: "raid_open", returnCohort: 4 });
    expect(step(r, "entered")).toMatchObject({ reached: 4, stopped: 1, pct: 80 });
    expect(step(r, "raid_open")).toMatchObject({ reached: 1, stopped: 2, playing: 1 });
    expect(step(r, "entered").medianSec).toBe(60);
    expect(r.steps.reduce((n, s) => n + s.stopped + s.playing, 0) + r.finished).toBe(r.registered);
    expect(r.milestones.find((m) => m.id === "level5").reached).toBe(1);
  });

  it("بلاغ جوال ضائع يُستنتج من خطوة بعده، وخطوات الخادم لا تُستنتج", () => {
    const r = ob.computeOnboarding([player(2 * DAY, 2 * DAY, [], { kills: 1 })], { now: NOW })[7];
    expect(step(r, "raid_won").reached).toBe(1);
    expect(step(r, "built")).toMatchObject({ reached: 0, stopped: 1 });
  });

  it("الحسابات القديمة خارج الحساب، والفترات بتاريخ التسجيل", () => {
    const old = { createdAt: NOW - H, last_active: NOW };
    expect(ob.mark(old, "entered")).toBe(false);
    expect(ob.sync(old)).toBe(false);
    expect(old.ftue).toBeUndefined();
    const r = ob.computeOnboarding([old, player(H, 0), player(3 * DAY, 0), player(20 * DAY, 0)], { now: NOW });
    expect([r[1].registered, r[7].registered, r[30].registered]).toEqual([1, 2, 3]);
  });

  it("الجوال يبلّغ عن خطواته فقط، والسجل ملك الخادم", () => {
    const p = player(H, 0);
    expect(ob.markFromClient(p, "built")).toBe(false);
    expect(ob.markFromClient(p, "constructor")).toBe(false);
    expect(ob.markFromClient(p, "story", NOW)).toBe(true);
    expect(ob.markFromClient(p, "story", NOW + 5)).toBe(false);
    expect(p.ftue.story).toBe(NOW);
    expect(SERVER_OWNED_SAVE_KEYS.has("ftue")).toBe(true);
  });
});

describe("📈 عدّادات الأيام السابقة", () => {
  it("تبقى بعد منتصف الليل وبعد إعادة التشغيل، 30 يومًا فقط", () => {
    const store = createMemoryStateStore();
    let now = NOW;
    const make = () => createAnalytics({ stateStore: store, nowFn: () => now });
    const a = make();
    a.track("login_seen");
    a.track("login_seen");
    now += DAY;
    a.track("login_seen");
    now += DAY;
    const b = make(); // أُعيد التشغيل في يوم ثالث
    b.track("login_seen");
    expect(b.getDaily(4).map((d) => d.counters.login_seen)).toEqual([0, 2, 1, 1]);
    now += 29 * DAY;
    expect(make().getDaily(30).reduce((n, d) => n + d.counters.login_seen, 0)).toBe(1);
  });
});

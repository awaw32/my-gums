import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { AchievementManager } from "../js/achievements.js";
const require = createRequire(import.meta.url);
const { createDailyQuests, questsFor, ALL_DONE_REWARD } = require("../server/logic/retention/dailyQuests.js");
const { createRetentionHub } = require("../server/logic/retention/hub.js");
const { createMemoryStateStore } = require("../server/db/globalState.js");

function setup() {
  const memStore = new Map([["u", { username: "u", gold: 0, cash: 0, gems: 0, scrolls: 0, hammers: 0 }]]);
  const dq = createDailyQuests({ memStore, markDirty: () => {} });
  return { memStore, dq };
}

describe("📜 مهام اليوم (الخادم)", () => {
  it("ثلاث مهام ثابتة طوال اليوم وتتبدل أهدافها مع الأيام", () => {
    const a = questsFor(100), b = questsFor(100), c = questsFor(101);
    expect(a.map(q => q.id)).toEqual(["gift", "kills", "modes"]);
    expect(a).toEqual(b);
    expect(a.some((q, i) => q.target !== c[i].target)).toBe(true);
  });

  it("التقدم من الأحداث الموثوقة فقط، والاستلام يمنح على الخادم مرة واحدة", () => {
    const { memStore, dq } = setup();
    expect(dq.claim("u", "gift").reason).toBe("incomplete");
    const done = dq.record("u", "daily_login");
    expect(done.map(d => d.id)).toEqual(["gift"]);
    expect(dq.hasClaimable(memStore.get("u"))).toBe(true);
    const r = dq.claim("u", "gift");
    expect(r.ok).toBe(true);
    expect(memStore.get("u").gold).toBe(r.granted.gold);
    expect(dq.claim("u", "gift").reason).toBe("already_claimed");
    expect(dq.record("u", "unknown_source")).toEqual([]);
  });

  it("صندوق الإتمام بعد استلام المهام الثلاث فقط", () => {
    const { memStore, dq } = setup();
    expect(dq.claim("u", "bonus").reason).toBe("incomplete");
    dq.record("u", "daily_login");
    dq.record("u", "monster_kill", 50);
    dq.record("u", "mode_run", 5);
    for (const id of ["gift", "kills", "modes"]) expect(dq.claim("u", id).ok).toBe(true);
    expect(dq.getState("u").bonus.ready).toBe(true);
    const b = dq.claim("u", "bonus");
    expect(b.granted).toEqual(ALL_DONE_REWARD);
    expect(memStore.get("u").gems).toBe(ALL_DONE_REWARD.gems);
    expect(dq.hasClaimable(memStore.get("u"))).toBe(false);
  });

  it("يتجدد في يوم جديد", () => {
    const { dq } = setup();
    const day = 24 * 60 * 60 * 1000;
    dq.record("u", "daily_login", 1, 5 * day);
    expect(dq.getState("u", 5 * day).quests[0].done).toBe(true);
    expect(dq.getState("u", 6 * day).quests[0].done).toBe(false);
  });

  it("مركز الأحداث يمرّر الأحداث ويرد على الاستلام ويبلغ الاكتمال", () => {
    const memStore = new Map([["u", { username: "u", gold: 0 }]]);
    const sent = [];
    const ws = { readyState: 1, send: (s) => sent.push(JSON.parse(s)) };
    const hub = createRetentionHub({ memStore, markDirty: () => {}, worldClients: new Map([["u", { ws }]]), stateStore: createMemoryStateStore(), getAlliance: () => null });
    hub.onEvent("u", "daily_login");
    expect(sent.find(m => m.type === "daily_quests_done")?.quests[0].id).toBe("gift");
    expect(hub.summary("u").questsClaimable).toBe(true);
    const out = [];
    hub.handle({ type: "daily_quests_claim", id: "gift" }, "u", (m) => out.push(m));
    expect(out[0].type).toBe("daily_quests_claim_response");
    expect(out[0].ok).toBe(true);
    expect(memStore.get("u").gold).toBeGreaterThan(0);
  });

  it("تسوية الأنظمة المدموجة تُرسل مرة عند الدخول", () => {
    const memStore = new Map([["u", { username: "u" }]]);
    let calls = 0;
    const hub = createRetentionHub({ memStore, markDirty: () => {}, worldClients: new Map(), stateStore: createMemoryStateStore(), getAlliance: () => null,
      settleLegacy: () => (calls++ ? null : { gold: 1000 }) });
    const out = [];
    hub.onJoin("u", (m) => out.push(m));
    hub.onJoin("u", (m) => out.push(m));
    expect(out.filter(m => m.type === "legacy_reward_granted")).toHaveLength(1);
  });
});

describe("🏆 استلام الإنجازات (العميل)", () => {
  const eco = () => ({ resources: { gold: 0, gems: 0, cash: 0 }, addRaw() {} });

  it("already_claimed من الخادم يعلّمها مستلمة بدل زر عالق", () => {
    const am = new AchievementManager(eco());
    am.updateProgress("kills", 1);
    am._handleClaimResponse({ ok: false, reason: "already_claimed", achievementId: "first_kill" });
    expect(am.getAll().find(a => a.id === "first_kill").claimed).toBe(true);
  });

  it("المنح بأرقام الخادم حرفيًا", () => {
    const e = eco();
    const am = new AchievementManager(e);
    am.updateProgress("kills", 1);
    am._handleClaimResponse({ ok: true, achievementId: "first_kill", granted: { gold: 50 } });
    expect(e.resources.gold).toBe(50);
  });

  it("قائمة الخادم عند الدخول تصلح ما ضاع من الحفظ", () => {
    const am = new AchievementManager(eco());
    expect(am.syncClaimed(["kill_10", "nope"])).toBe(1);
    const a = am.getAll().find(x => x.id === "kill_10");
    expect(a.claimed && a.completed).toBe(true);
  });

  it("بلا اتصال: يبلغ الواجهة بدل الصمت", () => {
    const am = new AchievementManager(eco(), { isConnected: false });
    am.updateProgress("kills", 1);
    let got = null;
    am._onClaimResponse = (m) => { got = m; };
    expect(am.claim("first_kill")).toBe(false);
    expect(got.reason).toBe("offline");
  });
});

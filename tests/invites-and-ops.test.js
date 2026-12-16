import { describe, it, expect } from "vitest";
import invitesMod from "../server/logic/invites.js";
import friendsMod from "../server/logic/friends.js";
import opsMod from "../server/logic/opsMonitor.js";
import apiMod from "../server/routes/api.js";
import adminStatsMod from "../server/routes/adminStats.js";
import { inviteLink, pendingInvite, captureInviteFromUrl, inviteMessage } from "../js/share.js";

const { createInvites, INVITE_LEVEL, MAX_REWARDED_INVITES, INVITER_REWARD } = invitesMod;
const { createFriends } = friendsMod;
const { createOpsMonitor, computePlayerStats } = opsMod;

function setup() {
  const memStore = new Map([["host", { username: "host", pid: 12345678, level: 20 }], ["newbie", { username: "newbie", level: 1 }]]);
  const mails = [];
  const mailbox = { send: (u, m) => { mails.push([u, m]); return { id: mails.length }; } };
  const playerIds = { usernameOf: (pid) => (String(pid) === "12345678" ? "host" : null) };
  const friends = createFriends({ memStore, playerIds });
  const inv = createInvites({ memStore, mailbox, friends, playerIds });
  return { memStore, mails, inv };
}

describe("👥 دعوة الأصدقاء", () => {
  it("التسجيل برابط الدعوة يربط الصداقة ويرسل هدية بلا جواهر للمدعو", () => {
    const { memStore, mails, inv } = setup();
    expect(inv.onRegister("newbie", memStore.get("newbie"), "12345678")).toBe("host");
    expect(memStore.get("newbie").invitedBy).toBe("host");
    expect(memStore.get("host").invites.n).toBe(1);
    expect(memStore.get("host").friends).toContain("newbie");
    const gift = mails.find(([u, m]) => u === "newbie" && m.reward);
    expect(gift[1].reward.gems).toBeUndefined();
  });

  it("الداعي يُكافأ مرة واحدة حين يبلغ المدعو المستوى 5", () => {
    const { memStore, mails, inv } = setup();
    inv.onRegister("newbie", memStore.get("newbie"), "12345678");
    const p = memStore.get("newbie");
    expect(inv.checkMilestone("newbie", p)).toBe(false);
    p.level = INVITE_LEVEL;
    expect(inv.checkMilestone("newbie", p)).toBe(true);
    expect(inv.checkMilestone("newbie", p)).toBe(false);
    const rewards = mails.filter(([u, m]) => u === "host" && m.reward);
    expect(rewards).toHaveLength(1);
    expect(rewards[0][1].reward).toEqual(INVITER_REWARD);
  });

  it("لا دعوة لنفسك ولا لرمز مجهول، والجوائز لها سقف", () => {
    const { memStore, inv } = setup();
    expect(inv.onRegister("host", memStore.get("host"), "12345678")).toBe(null);
    expect(inv.onRegister("newbie", memStore.get("newbie"), "99999999")).toBe(null);
    memStore.get("host").invites = { n: 50, rewarded: MAX_REWARDED_INVITES };
    const p = { username: "x", level: 9, invitedBy: "host" };
    expect(inv.checkMilestone("x", p)).toBe(false);
  });

  it("حقول الدعوة ملك الخادم ولا تُقبل من الحفظ", () => {
    for (const k of ["invitedBy", "inviteRewarded", "invites", "createdAt"]) expect(apiMod.SERVER_OWNED_SAVE_KEYS.has(k)).toBe(true);
  });

  it("رابط الدعوة ورمزه المحفوظ", () => {
    expect(inviteLink(12345678)).toMatch(/\/\?invite=12345678$/);
    expect(inviteMessage(12345678)).toContain("invite=12345678");
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
    const win = { location: { href: "https://d-king.online/?invite=12345678#x" }, localStorage: storage, history: { replaceState: () => {} } };
    expect(captureInviteFromUrl(win)).toBe("12345678");
    expect(pendingInvite(storage)).toBe("12345678");
    expect(pendingInvite(storage, Date.now() + 8 * 24 * 3600 * 1000)).toBe(null);
  });
});

describe("📈 مراقبة التشغيل", () => {
  it("إحصاءات اللاعبين: النشطون والجدد والعائدون والمستويات", () => {
    const now = 10 * 24 * 3600 * 1000;
    const H = 3600 * 1000;
    const stats = computePlayerStats([
      { username: "a", level: 3, last_active: now - H, createdAt: now - 2 * H, army_power: 100 },
      { username: "b", level: 30, last_active: now - 3 * 24 * H, createdAt: now - 4 * 24 * H, army_power: 900, isGuest: true },
      { username: "c", level: 60, last_active: now - 9 * 24 * H, createdAt: now - 5 * 24 * H, army_power: 500 },
    ], { now, online: 1 });
    expect(stats.total).toBe(3);
    expect(stats.active24).toBe(1);
    expect(stats.active7).toBe(2);
    expect(stats.new24).toBe(1);
    expect(stats.guests).toBe(1);
    expect(stats.returnCohort).toBe(2);
    expect(stats.returnRate).toBe(50);
    expect(stats.top[0].name).toBe("b");
    expect(stats.levels.find((l) => l.label === "1-5").count).toBe(1);
  });

  it("الأخطاء المتكررة تُجمع وتطلق تنبيهًا واحدًا", () => {
    const calls = [];
    const ops = createOpsMonitor({ webhookUrl: () => "https://hook.example/x", fetchImpl: (u, o) => { calls.push(JSON.parse(o.body)); return Promise.resolve(); } });
    for (let i = 0; i < 30; i++) ops.recordClientError({ type: "js", message: "boom at x" });
    const sum = ops.errorSummary();
    expect(sum[0].count).toBe(30);
    expect(calls).toHaveLength(1);
    expect(calls[0].content).toContain("boom");
  });

  it("لوحة الإحصاءات تتطلب مفتاح الإدارة", async () => {
    const handle = adminStatsMod.createAdminStatsRoutes({
      memStore: new Map(), databaseHelper: { countStoredPlayers: () => 0, getBackupStatus: () => ({ files: [] }) },
      opsMonitor: createOpsMonitor({ webhookUrl: () => "" }), adminKey: () => "secret",
    });
    const res = () => { const r = { code: 0, body: "" }; r.writeHead = (c) => { r.code = c; }; r.end = (b) => { r.body = b || ""; }; return r; };
    const r1 = res();
    await handle({ url: "/api/admin/stats", method: "GET", headers: {} }, r1);
    expect(r1.code).toBe(401);
    const r2 = res();
    await handle({ url: "/api/admin/stats", method: "GET", headers: { authorization: "Bearer secret" } }, r2);
    expect(r2.code).toBe(200);
    expect(JSON.parse(r2.body).players.total).toBe(0);
  });
});

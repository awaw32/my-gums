// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRequire } from "module";
import { teamButton, teamNote } from "../js/ui/social-ui.js";
import { lobbyChatMessages, lobbyChatStripHtml, openLobbyChat, closeLobbyChat, unesc } from "../js/ui/lobby-chat.js";

const require = createRequire(import.meta.url);
const { inviteStatus, createTeamInvites, PENDING_TTL_MS } = require("../server/logic/teamInvite.js");
const { createWorldHandler } = require("../server/network/worldHandler.js");
const { createFriends } = require("../server/logic/friends.js");
const { createPlayerIds } = require("../server/logic/playerIds.js");

/* ───────────── القرار نفسه (server/logic/teamInvite.js) ───────────── */

function clientsOf(spec) {
  const m = new Map();
  for (const [name, c] of Object.entries(spec)) m.set(name, { username: name, ...c });
  return m;
}
const membersOf = (clients) => (code) => [...clients.values()].filter((c) => c.partyCode === code && !c._disconnectedAt).map((c) => c.username);
const status = (clients, from, to, isPending) => inviteStatus({ from, to, clients, membersOf: membersOf(clients), max: 4, isPending });

describe("👥 حالة الدعوة: ادعُ أم اطلب الانضمام", () => {
  it("نفسي، غير متصل، ومنقطع", () => {
    const c = clientsOf({ a: {}, b: { _disconnectedAt: 1 } });
    expect(status(c, "a", "a").status).toBe("self");
    expect(status(c, "a", "zzz")).toMatchObject({ status: "offline", ok: false, reason: "اللاعب غير متصل الآن" });
    expect(status(c, "a", "b").status).toBe("offline");
  });

  it("لاعب حرّ في العالم المفتوح: ادعُ لفريقك", () => {
    const c = clientsOf({ a: {}, b: { mode: "campaign" } });
    expect(status(c, "a", "b")).toMatchObject({ status: "invite", ok: true, kind: "invite", reason: "" });
  });

  it("داخل مباراة: «يلعب الآن» مع اسم النمط", () => {
    for (const [mode, name] of [["horde", "الحشد"], ["extraction", "غارة الذهب"], ["cave", "الكهف"], ["battle_royale", "المعركة الملكية"], ["story", "القصة"]]) {
      const r = status(clientsOf({ a: {}, b: { mode } }), "a", "b");
      expect(r).toMatchObject({ status: "playing", ok: false });
      expect(r.reason).toContain("يلعب الآن");
      expect(r.reason).toContain(name);
    }
  });

  it("معي في الفريق", () => {
    const c = clientsOf({ a: { partyCode: "X" }, b: { partyCode: "X" } });
    expect(status(c, "a", "b").status).toBe("mate");
  });

  it("في فريق آخر فيه مكان: اطلب الانضمام، والعدد ظاهر", () => {
    const c = clientsOf({ a: {}, b: { partyCode: "T" }, c: { partyCode: "T" } });
    expect(status(c, "a", "b")).toMatchObject({ status: "ask_join", ok: true, kind: "ask_join", count: 2, max: 4, code: "T" });
  });

  it("فريقه مكتمل: لا طلب، والسبب «فريقه مكتمل العدد»", () => {
    const c = clientsOf({ a: {}, b: { partyCode: "T" }, c: { partyCode: "T" }, d: { partyCode: "T" }, e: { partyCode: "T" } });
    expect(status(c, "a", "b")).toMatchObject({ status: "full", ok: false, count: 4, reason: "فريقه مكتمل العدد" });
  });

  it("غرفة فيها هو وحده تُعامل كأنه بلا فريق (ادعُ)", () => {
    const c = clientsOf({ a: {}, b: { partyCode: "SOLO" } });
    expect(status(c, "a", "b").status).toBe("invite");
  });

  it("فريقي مكتمل: لا أدعو أحدًا", () => {
    const c = clientsOf({ a: { partyCode: "M" }, x: { partyCode: "M" }, y: { partyCode: "M" }, z: { partyCode: "M" }, b: {} });
    expect(status(c, "a", "b")).toMatchObject({ status: "my_full", ok: false, reason: "فريقك مكتمل العدد" });
  });

  it("دعوته قبل قليل: بانتظار رده", () => {
    const c = clientsOf({ a: {}, b: {} });
    expect(status(c, "a", "b", () => true)).toMatchObject({ status: "invited", ok: false });
  });

  it("الأولوية: غير متصل قبل «يلعب»، و«يلعب» قبل «فريقه مكتمل»", () => {
    const c = clientsOf({ a: {}, b: { partyCode: "T", mode: "horde" }, c: { partyCode: "T" }, d: { partyCode: "T" }, e: { partyCode: "T" } });
    expect(status(c, "a", "b").status).toBe("playing");
    c.get("b")._disconnectedAt = 5;
    expect(status(c, "a", "b").status).toBe("offline");
  });
});

describe("⏳ الطلبات المعلّقة", () => {
  it("تُسجّل وتُؤخذ مرة واحدة بنوعها، وتنتهي بعد دقيقة، وتسقط بمغادرة اللاعب", () => {
    let t = 0;
    const p = createTeamInvites({ now: () => t });
    p.record("a", "b", "ask_join", "T");
    expect(p.isPending("a", "b")).toBe(true);
    expect(p.isPending("b", "a")).toBe(false);
    expect(p.take("a", "b", "invite")).toBe(null);
    expect(p.take("a", "b", "ask_join")).toMatchObject({ code: "T" });
    expect(p.take("a", "b", "ask_join")).toBe(null);
    p.record("a", "b", "invite");
    t += PENDING_TTL_MS + 1;
    expect(p.isPending("a", "b")).toBe(false);
    p.record("a", "b", "invite");
    p.record("c", "a", "invite");
    p.forget("a");
    expect(p.size()).toBe(0);
  });
});

/* ───────────── عبر worldHandler الحقيقي ───────────── */

describe("🌐 الدعوة وطلب الانضمام عبر WebSocket", () => {
  let worldClients, handle, memStore;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-18T10:00:00Z"));
    memStore = new Map();
    for (const n of ["alice", "bob", "carol", "dave", "erin", "fay"]) memStore.set(n, { username: n, level: 5 });
    worldClients = new Map();
    const ids = createPlayerIds({ memStore });
    ids.migrate();
    const friends = createFriends({ memStore, playerIds: ids });
    const noop = () => ({ cash: 0, gold: 0, hammers: 0 });
    handle = createWorldHandler({
      partyCountdownMs: 0,
      worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters() {} },
      memStore, getDefaultPlayer: (u) => ({ username: u }), markDirty() {},
      computeArmyYardUpgradeCost: noop, computeArmyYardStats: () => ({}), computeKnowledgeUpgradeCost: noop,
      computeKnowledgeBonuses: () => ({}), claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
      computeWeaponDamageWithUpgrades: () => ({}), applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [],
      warManager: { handleMessage: () => null }, broadcastBus: null, playerIds: ids, friends,
    });
  });
  afterEach(() => vi.useRealTimers());

  const tick = () => vi.setSystemTime(Date.now() + 4000); // مهلة الدعوات 3ث

  function connect(username) {
    const ws = { received: [], readyState: 1, send(m) { this.received.push(JSON.parse(m)); }, close() {} };
    ws.on = (ev, cb) => { if (ev === "message") ws._onMessage = cb; };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => { ws._onMessage(Buffer.from(JSON.stringify(msg))); };
    send({ type: "join", username });
    return { ws, send, last: (type) => [...ws.received].reverse().find((m) => m.type === type) };
  }
  /** فريق بقائد وأعضاء عبر الدعوة الحقيقية */
  function team(leader, ...others) {
    for (const o of others) {
      tick();
      leader.send({ type: "party_invite", to: o.name });
      o.c.send({ type: "party_join", partyCode: o.c.last("party_invite_received").code });
    }
  }

  it("بطاقة اللاعب تحمل حالة الفريق: ادعُ، ثم «بانتظار رده» بعد الدعوة", () => {
    const a = connect("alice");
    connect("bob");
    a.send({ type: "player_card_req", to: "bob" });
    expect(a.last("player_card").team).toMatchObject({ status: "invite", max: 4 });
    a.send({ type: "party_invite", to: "bob" });
    expect(a.last("party_invite_sent").to).toBe("bob");
    tick();
    a.send({ type: "player_card_req", to: "bob" });
    expect(a.last("player_card").team.status).toBe("invited");
    a.send({ type: "party_invite", to: "bob" });
    expect(a.last("party_invite_failed").reason).toBe("أرسلت له قبل قليل، انتظر رده");
  });

  it("دعوة من يلعب الآن تُرفض بسبب واضح، ولا تصله", () => {
    const a = connect("alice");
    const b = connect("bob");
    worldClients.get("bob").mode = "horde";
    a.send({ type: "party_invite", to: "bob" });
    expect(a.last("party_invite_failed")).toMatchObject({ status: "playing" });
    expect(a.last("party_invite_failed").reason).toContain("يلعب الآن في الحشد");
    expect(b.last("party_invite_received")).toBeUndefined();
    a.send({ type: "player_card_req", to: "bob" });
    expect(a.last("player_card").team.status).toBe("playing");
  });

  it("دعوة غير المتصل ونفسي", () => {
    const a = connect("alice");
    a.send({ type: "party_invite", to: "nobody" });
    expect(a.last("party_invite_failed").reason).toBe("اللاعب غير متصل الآن");
    a.send({ type: "party_invite", to: "alice" });
    expect(a.last("party_invite_failed").status).toBe("self");
  });

  it("من في فريق آخر: الدعوة تُوجَّه لطلب الانضمام، والطلب يصله، وقبوله يُدخلني فريقه", () => {
    const a = connect("alice");
    const b = connect("bob");
    const c = connect("carol");
    team(b, { name: "carol", c });
    const code = worldClients.get("bob").partyCode;
    expect(worldClients.get("carol").partyCode).toBe(code);
    tick();
    a.send({ type: "player_card_req", to: "bob" });
    expect(a.last("player_card").team).toMatchObject({ status: "ask_join", count: 2, max: 4 });
    a.send({ type: "party_invite", to: "bob" });
    expect(a.last("party_invite_failed").reason).toContain("اطلب الانضمام");
    tick();
    a.send({ type: "party_join_ask", to: "bob" });
    expect(a.last("party_join_ask_sent").to).toBe("bob");
    expect(b.last("party_join_asked")).toMatchObject({ from: "alice", count: 2, max: 4 });
    b.send({ type: "party_join_ask_reply", from: "alice", accept: true });
    expect(worldClients.get("alice").partyCode).toBe(code);
    expect(a.last("party_join_ask_ok")).toMatchObject({ by: "bob", code });
    expect(c.last("party_member_joined").username).toBe("alice");
    expect(a.last("party_state").members.sort()).toEqual(["alice", "bob", "carol"]);
    // ردّ مكرر لا يفعل شيئًا
    const n = a.ws.received.length;
    b.send({ type: "party_join_ask_reply", from: "alice", accept: true });
    expect(a.ws.received.length).toBe(n);
  });

  it("رفض طلب الانضمام يُبلغ الطالب ولا يُدخله", () => {
    const a = connect("alice");
    const b = connect("bob");
    const c = connect("carol");
    team(b, { name: "carol", c });
    tick();
    a.send({ type: "party_join_ask", to: "bob" });
    b.send({ type: "party_join_ask_reply", from: "alice", accept: false });
    expect(a.last("party_invite_failed").reason).toContain("اعتذر");
    expect(worldClients.get("alice").partyCode).toBeFalsy();
  });

  it("قبول مزوّر بلا طلب لا يُدخل أحدًا فريقًا", () => {
    connect("alice");
    const b = connect("bob");
    b.send({ type: "party_join_ask_reply", from: "alice", accept: true });
    expect(worldClients.get("alice").partyCode).toBeFalsy();
  });

  it("فريق مكتمل: البطاقة «فريقه مكتمل»، والطلب يُرفض، والفريق الذي اكتمل بعد الطلب يرفض القبول", () => {
    const a = connect("alice");
    const b = connect("bob");
    const c = connect("carol");
    const d = connect("dave");
    const e = connect("erin");
    team(b, { name: "carol", c }, { name: "dave", c: d });
    tick();
    a.send({ type: "party_join_ask", to: "bob" }); // 3/4: مقبول الطلب
    expect(b.last("party_join_asked")).toMatchObject({ from: "alice", count: 3 });
    team(b, { name: "erin", c: e }); // اكتمل 4/4 قبل الرد
    b.send({ type: "party_join_ask_reply", from: "alice", accept: true });
    expect(worldClients.get("alice").partyCode).toBeFalsy();
    expect(a.last("party_invite_failed").reason).toContain("مكتمل");
    tick();
    const f = connect("fay");
    f.send({ type: "player_card_req", to: "bob" });
    expect(f.last("player_card").team).toMatchObject({ status: "full", count: 4 });
    f.send({ type: "party_join_ask", to: "bob" });
    expect(f.last("party_invite_failed").reason).toBe("فريقه مكتمل العدد");
  });

  it("فريقي مكتمل: لا دعوة جديدة", () => {
    const a = connect("alice");
    const b = connect("bob"); const c = connect("carol"); const d = connect("dave");
    connect("erin");
    team(a, { name: "bob", c: b }, { name: "carol", c }, { name: "dave", c: d });
    tick();
    a.send({ type: "party_invite", to: "erin" });
    expect(a.last("party_invite_failed").reason).toBe("فريقك مكتمل العدد");
  });

  it("طالب الانضمام دخل مباراة قبل القبول: لا يُسحب منها", () => {
    const a = connect("alice");
    const b = connect("bob");
    const c = connect("carol");
    team(b, { name: "carol", c });
    tick();
    a.send({ type: "party_join_ask", to: "bob" });
    worldClients.get("alice").mode = "cave";
    b.send({ type: "party_join_ask_reply", from: "alice", accept: true });
    expect(worldClients.get("alice").partyCode).toBeFalsy();
    expect(b.last("party_invite_failed").reason).toContain("دخل مباراة");
  });
});

/* ───────────── الواجهة ───────────── */

describe("🃏 زر الفريق في بطاقة اللاعب", () => {
  it("كل حالة لها زرها ونصها", () => {
    expect(teamButton(null)).toContain('data-act="invite"');
    expect(teamButton({ team: { status: "invite" } })).toContain("ادعُ لفريقك");
    expect(teamButton({ team: { status: "ask_join", count: 2, max: 4 } })).toMatch(/data-act="askjoin"[^]*اطلب الانضمام لفريقه 2\/4/);
    const full = teamButton({ team: { status: "full", count: 4, max: 4, reason: "فريقه مكتمل العدد" } });
    expect(full).toContain("disabled");
    expect(full).toContain("فريقه مكتمل 4/4");
    expect(teamButton({ team: { status: "playing" } })).toMatch(/disabled[^]*يلعب الآن/);
    expect(teamButton({ team: { status: "offline" } })).toContain("غير متصل");
    expect(teamButton({ team: { status: "my_full", count: 4, max: 4 } })).toContain("فريقك مكتمل");
    expect(teamButton({ team: { status: "invited" } })).toContain("بانتظار رده");
    expect(teamButton({ team: { status: "self" } })).toBe("");
    expect(teamButton({ team: { status: "mate" } })).toContain("في فريقك");
  });

  it("السبب يظهر نصًّا تحت الأزرار حين يتعطل الزر فقط", () => {
    expect(teamNote({ team: { status: "playing", reason: "يلعب الآن في الكهف، ادعه حين ينتهي" } })).toContain("يلعب الآن في الكهف");
    expect(teamNote({ team: { status: "invite", reason: "" } })).toBe("");
    expect(teamNote({ team: { status: "full", reason: "فريقه مكتمل العدد" } }, true)).toBe("");
  });
});

describe("💬 شات لوبي الحرب", () => {
  const cache = [
    { username: "bob", msg: "مرحبا", channel: "general" },
    { username: "carol", msg: "سر", channel: "whisper" },
    { username: "dave", msg: "فريق", channel: "party" },
    { username: "&lt;x&gt;", msg: "a &amp; b", channel: "general" },
  ];
  afterEach(() => closeLobbyChat());

  it("القنوات: العام بلا همس، والفريق وحده، وفك تهريب الخادم", () => {
    expect(lobbyChatMessages(cache, "general").map((m) => m.username)).toEqual(["bob", "&lt;x&gt;"]);
    expect(lobbyChatMessages(cache, "party").map((m) => m.username)).toEqual(["dave"]);
    expect(unesc("a &amp; b &lt;i&gt;")).toBe("a & b <i>");
  });

  it("الشريط يعرض آخر رسالة عامة بأمان", () => {
    const html = lobbyChatStripHtml({ _chatMessageCache: cache });
    expect(html).toContain('data-act="wl-chat"');
    expect(html).toContain("&lt;x&gt;");
    expect(html).not.toContain("<x>");
    expect(lobbyChatStripHtml({})).toContain("ادعُ لاعبين");
  });

  it("لمس اسم يفتح بطاقته، واسمي لا يُلمس، والإرسال للقناة المختارة", () => {
    const sent = [];
    const opened = [];
    const ui = {
      _chatMessageCache: cache.concat([{ username: "me", msg: "أنا", channel: "general" }]),
      world: { username: "me", partyCode: "P", sendChat: (channel, message) => { sent.push({ type: "chat", message, channel }); return true; }, openPlayerCardByName: (n) => opened.push(n) },
    };
    const root = openLobbyChat(ui);
    const names = [...root.querySelectorAll(".lc-name")];
    expect(names.map((n) => n.textContent)).toEqual(["bob", "<x>", "me"]);
    expect(root.querySelector(".lc-name.me").dataset.name).toBeUndefined();
    names[0].click();
    expect(opened).toEqual(["bob"]);
    root.querySelector('.lc-tab[data-ch="party"]').click();
    expect([...root.querySelectorAll(".lc-name")].map((n) => n.textContent)).toEqual(["dave"]);
    root.querySelector(".lc-input").value = "يلا";
    root.querySelector(".lc-form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(sent).toEqual([{ type: "chat", message: "يلا", channel: "party" }]);
    // رسالة جديدة تظهر فورًا
    ui._chatMessageCache.push({ username: "erin", msg: "هلا", channel: "party" });
    window.dispatchEvent(new CustomEvent("dk-chat"));
    expect(root.textContent).toContain("erin");
  });

  it("بلا فريق: تبويب الفريق معطّل", () => {
    const root = openLobbyChat({ _chatMessageCache: [], world: { username: "me" } });
    expect(root.querySelector('.lc-tab[data-ch="party"]').disabled).toBe(true);
    expect(root.querySelector(".lc-empty")).toBeTruthy();
  });
});

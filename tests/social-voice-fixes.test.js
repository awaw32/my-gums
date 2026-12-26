// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "module";
import { VoiceChat } from "../js/voice-chat.js";
import { injectSocialMethods } from "../js/world-social.js";
import { openDm, closeDm, openDmName } from "../js/ui/dm-chat.js";
import { peerMuteBtn } from "../js/ui/voice-ui.js";
import { AudioManager } from "../js/audio.js";

const require = createRequire(import.meta.url);
const { createDirectChat, MAX_PER_CHAT, MAX_TOTAL } = require("../server/logic/directChat.js");
const { voiceIceServers } = require("../server/logic/voiceSignal.js");
const { createPartyLobby } = require("../server/logic/partyLobby.js");
const { createFriends } = require("../server/logic/friends.js");
const { createWorldHandler } = require("../server/network/worldHandler.js");

/* ───────────── الخادم الحقيقي ───────────── */
function makeEnv(names = []) {
  const worldClients = new Map();
  const memStore = new Map(names.map((n) => [n, { username: n, level: 1, army_power: 5000 }]));
  const friends = createFriends({ memStore });
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} }, memStore, friends,
    getDefaultPlayer: (username) => ({ username, army_power: 5000 }), markDirty: () => {},
    computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null }, broadcastBus: null,
  });
  const connect = (username) => {
    const h = {};
    const received = [];
    const ws = { readyState: 1, send: (m) => received.push(JSON.parse(m)), on: (e, cb) => { (h[e] = h[e] || []).push(cb); }, close: () => {} };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => h.message.forEach((f) => f(Buffer.from(JSON.stringify(msg))));
    send({ type: "join", username });
    const last = (type) => received.filter((m) => m.type === type).at(-1);
    return { send, received, last, drop: () => { ws.readyState = 3; h.close.forEach((f) => f()); } };
  };
  return { connect, friends, worldClients, memStore };
}
const team = (a, ...rest) => {
  a.send({ type: "party_create" });
  const code = a.last("party_created").code;
  rest.forEach((x) => x.send({ type: "party_join", partyCode: code }));
  return code;
};

describe("👥 العودة بعد انقطاع أو خروج من الخريطة", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("العائد خلال المهلة يستلم فريقه، والقائد يبقى قائدًا، والزملاء يرونه من جديد", () => {
    const { connect } = makeEnv();
    const a = connect("a"); const b = connect("b");
    const code = team(a, b);
    a.drop();
    vi.advanceTimersByTime(4100);
    expect(b.last("party_state").members).toEqual(["b"]);
    expect(b.last("party_state").lobby.leader).toBe("a");
    const a2 = connect("a");
    expect(a2.last("party_state")).toMatchObject({ code, members: ["a", "b"] });
    expect(b.last("party_state").members).toEqual(["a", "b"]);
    expect(b.last("party_state").lobby.leader).toBe("a");
  });

  it("انقطاع قصير لا يُخرج أحدًا من لوبي الزملاء", () => {
    const { connect } = makeEnv();
    const a = connect("a"); const b = connect("b");
    team(a, b);
    a.drop();
    vi.advanceTimersByTime(1000);
    connect("a");
    vi.advanceTimersByTime(5000);
    expect(b.last("party_state").members).toEqual(["a", "b"]);
  });

  it("اتصال جديد قبل إغلاق القديم يُبقي الفريق، ومن لا فريق له يُبلَّغ صراحة", () => {
    const { connect } = makeEnv();
    const a = connect("a"); const b = connect("b");
    const code = team(a, b);
    expect(connect("a").last("party_state")).toMatchObject({ code, members: ["a", "b"] });
    expect(connect("z").last("party_state")).toMatchObject({ code: null, members: [] });
  });

  it("الخروج من الخريطة بعد الجولة لا يُخرج من الفريق ولا من صوته، ومن لم يعد يُخرج", () => {
    const { connect, worldClients } = makeEnv();
    const a = connect("a"); const b = connect("b");
    const code = team(a, b);
    a.send({ type: "voice_join" }); b.send({ type: "voice_join" });
    a.send({ type: "leave" }); a.drop();
    expect(worldClients.has("a")).toBe(false);
    const a2 = connect("a");
    expect(a2.last("party_state")).toMatchObject({ code, members: ["b", "a"], lobby: { leader: "a" } });
    vi.advanceTimersByTime(20000);
    expect(b.last("party_state").members).toEqual(["b", "a"]);
    expect(b.last("voice_peer_left")).toBeUndefined();
    a2.send({ type: "leave" }); a2.drop();
    vi.advanceTimersByTime(20000);
    expect(b.last("party_state")).toMatchObject({ members: ["b"], lobby: { leader: "b" } });
    expect(b.last("voice_peer_left").username).toBe("a");
  });

  it("خرج الفريق كله معًا بعد الجولة: يعودون لنفس الفريق ونفس القائد", () => {
    const { connect } = makeEnv();
    const a = connect("a"); const b = connect("b");
    const code = team(a, b);
    a.send({ type: "leave" }); b.send({ type: "leave" });
    const b2 = connect("b");
    connect("a");
    expect(b2.last("party_state")).toMatchObject({ code, members: ["b", "a"], lobby: { leader: "a" } });
  });

  it("قائد غادر فعلًا يُستبدل، ومنقطع قبل لحظات لا", () => {
    const l = createPartyLobby();
    l.syncMembers("P", ["a", "b"]);
    l.syncMembers("P", ["b"], ["a"]);
    expect(l.snapshot("P").leader).toBe("a");
    l.syncMembers("P", ["b"]);
    expect(l.snapshot("P").leader).toBe("b");
  });
});

describe("✉️ الدعوات", () => {
  it("بعد الرفض يمكن دعوته من جديد فورًا (كانت «انتظر رده» دقيقة كاملة)", () => {
    const { connect } = makeEnv(["a", "b"]);
    const a = connect("a"); const b = connect("b");
    a.send({ type: "party_invite", to: "b" });
    const inv = b.last("party_invite_received");
    a.send({ type: "player_card_req", to: "b" });
    expect(a.last("player_card").team.status).toBe("invited");
    b.send({ type: "party_invite_decline", from: "a", code: inv.code });
    expect(a.last("party_invite_declined").by).toBe("b");
    a.send({ type: "player_card_req", to: "b" });
    expect(a.last("player_card").team.status).toBe("invite");
  });
});

describe("💌 الدردشة الخاصة", () => {
  it("تصل الطرفين فقط، وتُحفظ، وتُقرأ", () => {
    const { connect } = makeEnv(["a", "b", "z"]);
    const a = connect("a"); const b = connect("b"); const z = connect("z");
    a.send({ type: "chat", channel: "whisper", target: "b", message: "هلا <b>" });
    expect(b.last("broadcast_chat")).toMatchObject({ channel: "whisper", username: "a", to: "b", message: "هلا &lt;b&gt;" });
    expect(a.last("broadcast_chat").to).toBe("b");
    expect(z.last("broadcast_chat")).toBeUndefined();
    b.send({ type: "dm_list_req" });
    expect(b.last("dm_list")).toMatchObject({ unread: 1, list: [{ with: "a", unread: 1, online: true }] });
    b.send({ type: "dm_open", with: "a" });
    expect(b.last("dm_history")).toMatchObject({ with: "a", list: [{ mine: false, m: "هلا <b>" }] });
    expect(b.last("dm_list").unread).toBe(0);
  });

  it("اسم خاطئ أو غريب غير متصل: يُبلَّغ المرسل ولا يرى رسالته كأنها وصلت", () => {
    const { connect } = makeEnv(["a", "off"]);
    const a = connect("a");
    a.send({ type: "chat", channel: "whisper", target: "nobody", message: "x" });
    expect(a.last("chat_failed").reason).toContain("لا يوجد لاعب");
    expect(a.last("broadcast_chat")).toBeUndefined();
  });

  it("الصديق غير المتصل يجدها عند دخوله، والغريب غير المتصل لا تُرسل له", () => {
    const { connect, friends } = makeEnv(["a", "f", "s"]);
    friends.request("a", "f"); friends.accept("f", "a");
    const a = connect("a");
    a.send({ type: "chat", channel: "whisper", target: "f", message: "وينك؟" });
    expect(connect("f").last("dm_list")).toMatchObject({ unread: 1, list: [{ with: "a", last: "وينك؟" }] });
    a.send({ type: "chat", channel: "whisper", target: "s", message: "x" });
    expect(a.last("chat_failed")).toBeTruthy();
  });

  it("الحدود: 30 لكل محادثة و120 للاعب، والأقدم يُحذف", () => {
    let t = 0;
    const memStore = new Map(["a", "b", "c", "d", "e", "f"].map((n) => [n, { username: n }]));
    const dc = createDirectChat({ memStore, isOnline: () => true, now: () => ++t });
    for (const n of ["b", "c", "d", "e", "f"]) for (let i = 0; i < 40; i++) dc.send("a", n, `${n}${i}`);
    expect(memStore.get("b").dms).toHaveLength(MAX_PER_CHAT);
    expect(memStore.get("b").dms[0].m).toBe("b10");
    expect(memStore.get("a").dms).toHaveLength(MAX_TOTAL);
    expect(dc.history("a", "b")).toHaveLength(0);
  });
});

describe("🎙️ الصوت في الخادم", () => {
  it("تجاوز حد الدخول يُبلَّغ به، والدخول السريع مرتين يعمل", () => {
    const { connect } = makeEnv();
    const a = connect("a"); team(a);
    for (let i = 0; i < 5; i++) { a.send({ type: "voice_join" }); a.send({ type: "voice_leave" }); }
    expect(a.received.filter((m) => m.type === "voice_peers")).toHaveLength(5);
    expect(a.last("voice_error")).toBeUndefined();
    a.send({ type: "voice_join" });
    expect(a.last("voice_error").reason).toContain("تمهّل");
  });

  it("TURN من البيئة بكلمة سر مؤقتة لا تكشف السر", () => {
    expect(voiceIceServers({ env: {} })).toHaveLength(1);
    const [, turn] = voiceIceServers({ env: { TURN_URLS: "turn:t:3478, http://x", TURN_SECRET: "سر" }, now: 0 });
    expect(turn).toMatchObject({ urls: ["turn:t:3478"], username: "43200:voice" });
    expect(turn.credential).toMatch(/^[\w+/]{27}=$/);
  });
});

/* ───────────── العميل ───────────── */
class PC {
  constructor(cfg) { this.cfg = cfg; this.ice = []; this.signalingState = "stable"; PC.all.push(this); }
  addTransceiver() { this.tr = { mid: "0", sender: { replaceTrack: async () => {} } }; return this.tr; }
  getTransceivers() { return [this.tr || this.addTransceiver()]; }
  async createOffer() { return { sdp: "o" }; }
  async createAnswer() { return { sdp: "a" }; }
  async setLocalDescription(d) { this.signalingState = d.sdp === "o" ? "have-local-offer" : "stable"; }
  async setRemoteDescription(d) { this.remote = d; this.signalingState = "stable"; }
  async addIceCandidate(c) { if (!this.remote) throw new Error("no remote"); this.ice.push(c); }
  close() { this.closed = true; }
  to(s) { this.connectionState = s; this.onconnectionstatechange?.(); }
}
PC.all = [];
function voice(me = "a", data = {}) {
  PC.all = [];
  const sent = []; const timers = new Map(); let id = 0;
  const audios = [];
  const v = new VoiceChat((m) => sent.push(m), {
    RTCPeerConnection: PC, me: () => me, createMeter: () => ({ level: () => 0.5, close() {} }),
    createAudio: () => { const a = { remove() {} }; audios.push(a); return a; },
    storage: { getItem: (k) => data[k] ?? null, setItem: (k, x) => { data[k] = x; } },
    setInterval: () => 1, clearInterval: () => {},
    setTimeout: (f) => { timers.set(++id, f); return id; }, clearTimeout: (i) => timers.delete(i),
  });
  const fire = () => { const l = [...timers.values()]; timers.clear(); l.forEach((f) => f()); };
  return { v, sent, fire, audios, data, offers: () => sent.filter((m) => m.data?.kind === "offer").length };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("🎙️ كتم لاعب بعينه", () => {
  it("يكتم صوته وحده، لا يظهر متكلمًا، ويُحفظ ويُطبق على اتصاله الجديد", async () => {
    const { v, audios, data } = voice();
    await v.start();
    await v.handle({ type: "voice_peers", peers: ["b", "c"] });
    PC.all.forEach((p) => p.ontrack({ streams: [{}] }));
    expect(v.setPeerMuted("b")).toBe(true);
    expect(audios.map((a) => a.muted)).toEqual([true, false]);
    v._tickMeters();
    expect(v.state().speaking).toEqual(["c"]);
    const w = voice("a", data);
    await w.v.start();
    await w.v.handle({ type: "voice_peers", peers: ["b"] });
    PC.all[0].ontrack({ streams: [{}] });
    expect(w.audios[0].muted).toBe(true);
    expect(peerMuteBtn(w.v, "b")).toContain("أعد صوته");
    expect(w.v.setPeerMuted("b")).toBe(false);
    expect(w.audios[0].muted).toBe(false);
  });
});

describe("🎙️ ثبات الاتصال", () => {
  it("فشل الاتصال: صاحب العرض يعيد المحاولة ثم تظهر failed", async () => {
    const { v, fire, offers } = voice();
    await v.start();
    await v.handle({ type: "voice_peers", peers: ["b"], ice: [{ urls: "turn:x" }] });
    expect(PC.all[0].cfg.iceServers).toEqual([{ urls: "turn:x" }]);
    for (let i = 0; i < 3; i++) { PC.all.at(-1).to("failed"); fire(); await flush(); }
    expect(offers()).toBe(4);
    PC.all.at(-1).to("failed"); fire(); await flush();
    expect(offers()).toBe(4);
    expect(v.state().links).toEqual({ b: "failed" });
  });

  it("عرض لم يكتمل خلال المهلة يُعاد، والمتصل لا", async () => {
    const { v, fire, offers } = voice();
    await v.start();
    await v.handle({ type: "voice_peers", peers: ["b"] });
    fire(); fire(); await flush(); // المهلة ثم إعادة المحاولة
    expect(offers()).toBe(2);
    PC.all.at(-1).to("connected");
    fire(); await flush();
    expect(offers()).toBe(2);
    expect(v.state().links).toEqual({ b: "connected" });
  });

  it("مرشح يصل قبل الجواب لا يضيع", async () => {
    const { v } = voice();
    await v.start();
    await v.handle({ type: "voice_peers", peers: ["b"] });
    await v.handle({ type: "voice_signal", from: "b", data: { kind: "ice", candidate: { c: 1 } } });
    expect(PC.all[0].ice).toEqual([]);
    await v.handle({ type: "voice_signal", from: "b", data: { kind: "answer", sdp: "a" } });
    expect(PC.all[0].ice).toEqual([{ c: 1 }]);
  });

  it("عرضان متقاطعان: الاسم الأصغر يُبقي عرضه والأكبر يقبل", async () => {
    for (const [me, other, answers] of [["a", "b", 0], ["b", "a", 1]]) {
      const { v, sent } = voice(me);
      await v.start();
      await v.handle({ type: "voice_peers", peers: [other] });
      await v.handle({ type: "voice_signal", from: other, data: { kind: "offer", sdp: "o" } });
      expect(sent.filter((m) => m.data?.kind === "answer")).toHaveLength(answers);
    }
  });

  it("انقطاع اللعبة يعلّق الصوت ويستأنفه في نفس الفريق فقط، ومغادرتي لا تستأنفه", async () => {
    const { v, sent } = voice();
    await v.start();
    v.suspend();
    expect(v.active).toBe(false);
    v.suspend(); // فشلت محاولة اتصال ثانية
    expect(await v.resume(true)).toBe(true);
    expect(sent.filter((m) => m.type === "voice_join")).toHaveLength(2);
    v.suspend();
    expect(await v.resume(false)).toBe(false);
    await v.start(); v.stop();
    expect(await v.resume(true)).toBe(false);
  });
});

describe("🔉 أصوات اللعبة تنخفض وزميل يتكلم", () => {
  it("تنخفض وتعود، والكتم الكامل يبقى صفرًا", () => {
    const am = new AudioManager();
    const g = () => ({ gain: { value: 1, setTargetAtTime(v) { this.value = v; } } });
    am.ctx = { currentTime: 0 }; am.sfxGain = g(); am.musicGain = g();
    am.setSfxVolume(0.5);
    am.setVoiceDuck(true);
    expect(am.sfxGain.gain.value).toBeCloseTo(0.2);
    am.setVoiceDuck(false);
    expect(am.sfxGain.gain.value).toBe(0.5);
    am.toggleMute(); am.setVoiceDuck(true);
    expect(am.sfxGain.gain.value).toBe(0);
  });
});

describe("💬 الشات في العميل", () => {
  function world(connected = true) {
    class W {}
    injectSocialMethods(W);
    const w = new W();
    const st = {}; const subs = {};
    w.sent = []; w.notes = [];
    w._sendWS = (m) => w.sent.push(m);
    w.netSync = { isConnected: connected };
    w.store = {
      get: (k) => st[k], set: (k, v) => { st[k] = v; if (k === "notification") w.notes.push(v.text); (subs[k] || []).forEach((f) => f(v)); },
      on: (k, f) => { (subs[k] = subs[k] || []).push(f); return () => { subs[k] = subs[k].filter((x) => x !== f); }; },
    };
    return w;
  }

  it("الرسالة السريعة أو بلا اتصال لا تُرسل ويُعرف السبب (تبقى في الخانة)", () => {
    const w = world();
    expect(w.sendChat("general", " هلا ")).toBe(true);
    expect(w.sendChat("general", "ثانية")).toBe(false);
    expect(w.sent).toEqual([{ type: "chat", channel: "general", message: "هلا" }]);
    expect(w.notes[0]).toContain("تمهّل");
    expect(world(false).sendChat("general", "x")).toBe(false);
  });

  it("تحديث الأصدقاء الدوري لا يعيد الرسم إن لم يتغير شيء", () => {
    const w = world();
    let n = 0;
    w.store.on("friends", () => n++);
    const msg = (o, l) => ({ type: "friends_state", friends: [{ username: "b", online: o, lastActive: l }], incoming: [], outgoing: [] });
    w._onSocial(msg(true, 1)); w._onSocial(msg(true, 2));
    expect(n).toBe(1);
    w._onSocial(msg(false, 2));
    expect(n).toBe(2);
  });

  it("نافذة المحادثة: القائمة ثم اللاعب، والرسالة نص لا HTML", () => {
    const w = world();
    w._onDm({ type: "dm_list", unread: 1, list: [{ with: "b", last: "هلا", unread: 1, t: 1, online: true }] });
    expect(w.notes[0]).toContain("1");
    const root = openDm(w);
    root.querySelector(".dm-row").click();
    expect(openDmName()).toBe("b");
    expect(w.sent.at(-1)).toEqual({ type: "dm_open", with: "b" });
    w._onDm({ type: "dm_history", with: "b", online: true, list: [{ mine: false, m: "<img src=x>", t: 1 }] });
    expect(root.querySelector(".dm-msg span").textContent).toBe("<img src=x>");
    expect(root.querySelector(".dm-msg img")).toBeNull();
    root.querySelector(".lc-input").value = "أهلين";
    root.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(w.sent.at(-1)).toEqual({ type: "chat", channel: "whisper", message: "أهلين", target: "b" });
    closeDm();
    expect(openDmName()).toBe("");
  });
});

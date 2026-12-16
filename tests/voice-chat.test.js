import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { VoiceChat } from "../js/voice-chat.js";

const require = createRequire(import.meta.url);
const { createVoiceRooms, VOICE_MAX_PEERS } = require("../server/logic/voiceSignal.js");
const { createWorldHandler } = require("../server/network/worldHandler.js");

describe("🎙️ غرف الصوت (الخادم يمرر الإشارات فقط)", () => {
  it("الغرفة هي كود الحزب، ومن لا حزب له لا يدخل، والحد 6", () => {
    const v = createVoiceRooms();
    expect(v.join("a", null).ok).toBe(false);
    expect(v.join("a", "P")).toMatchObject({ ok: true, peers: [] });
    expect(v.join("b", "P").peers).toEqual(["a"]);
    for (let i = 0; i < VOICE_MAX_PEERS - 2; i++) v.join(`u${i}`, "P");
    expect(v.join("late", "P").ok).toBe(false);
    expect(v.leave("a").peers).not.toContain("a");
  });

  it("الإشارة تمر فقط بين أعضاء الغرفة نفسها وبأنواع وحجم محددين", () => {
    const v = createVoiceRooms();
    v.join("a", "P"); v.join("b", "P"); v.join("x", "Q");
    expect(v.signalBlock("a", "b", { kind: "offer", sdp: "v=0" })).toBeNull();
    expect(v.signalBlock("a", "x", { kind: "offer", sdp: "v=0" })).toBe("not_in_room");
    expect(v.signalBlock("a", "b", { kind: "audio", data: "..." })).toBe("bad_signal");
    expect(v.signalBlock("a", "b", { kind: "offer", sdp: "x".repeat(20000) })).toBe("too_big");
  });
});

function makeEnv() {
  const worldClients = new Map();
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} }, memStore: new Map(),
    getDefaultPlayer: (username) => ({ username, army_power: 5000 }), markDirty: () => {},
    computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null }, broadcastBus: null,
  });
  const connect = (username) => {
    const received = [];
    const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), on: (e, cb) => { if (e === "message") ws._m = cb; }, close: () => {} };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => ws._m(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username });
    received.length = 0;
    return { send, received };
  };
  return { connect };
}

describe("🎙️ رسائل الصوت في worldHandler الحقيقي", () => {
  it("عضوا الحزب يتبادلان الإشارات، والغريب لا يصله شيء", () => {
    const { connect } = makeEnv();
    const a = connect("va"); const b = connect("vb"); const z = connect("vz");
    a.send({ type: "party_create" });
    const code = a.received.find((m) => m.type === "party_created").code;
    b.send({ type: "party_join", partyCode: code });
    a.send({ type: "voice_join" });
    b.send({ type: "voice_join" });
    expect(b.received.find((m) => m.type === "voice_peers").peers).toEqual(["va"]);
    expect(a.received.some((m) => m.type === "voice_peer_joined" && m.username === "vb")).toBe(true);
    b.send({ type: "voice_signal", to: "va", data: { kind: "offer", sdp: "v=0" } });
    expect(a.received.find((m) => m.type === "voice_signal")).toMatchObject({ from: "vb", data: { kind: "offer" } });
    z.send({ type: "voice_join" });
    expect(z.received.find((m) => m.type === "voice_error")).toBeTruthy();
    z.send({ type: "voice_signal", to: "va", data: { kind: "offer", sdp: "evil" } });
    expect(a.received.filter((m) => m.type === "voice_signal").length).toBe(1);
    b.send({ type: "voice_leave" });
    expect(a.received.some((m) => m.type === "voice_peer_left" && m.username === "vb")).toBe(true);
  });

  it("قائمة من في الصوت تصل كل أعضاء الفريق، ومغادرة الفريق تُخرج من الصوت", () => {
    const { connect } = makeEnv();
    const a = connect("ra"); const b = connect("rb"); const z = connect("rz");
    a.send({ type: "party_create" });
    const code = a.received.find((m) => m.type === "party_created").code;
    b.send({ type: "party_join", partyCode: code });
    a.send({ type: "voice_join" });
    expect(b.received.filter((m) => m.type === "voice_roster").at(-1).members).toEqual(["ra"]);
    expect(z.received.some((m) => m.type === "voice_roster")).toBe(false);
    b.send({ type: "voice_join" });
    expect(a.received.filter((m) => m.type === "voice_roster").at(-1).members).toEqual(["ra", "rb"]);
    a.send({ type: "party_leave" });
    expect(b.received.some((m) => m.type === "voice_peer_left" && m.username === "ra")).toBe(true);
    expect(b.received.filter((m) => m.type === "voice_roster").at(-1).members).toEqual(["rb"]);
  });
});

describe("💬 دردشة الفريق في الخادم", () => {
  it("تصل أعضاء الفريق فقط، ومن لا فريق له لا يرسل فيها", () => {
    const { connect } = makeEnv();
    const a = connect("ca"); const b = connect("cb"); const z = connect("cz");
    a.send({ type: "party_create" });
    const code = a.received.find((m) => m.type === "party_created").code;
    b.send({ type: "party_join", partyCode: code });
    a.send({ type: "chat", channel: "party", message: "جاهز؟" });
    const got = (c) => c.received.filter((m) => m.type === "broadcast_chat" && m.channel === "party");
    expect(got(b)[0]).toMatchObject({ username: "ca", message: "جاهز؟" });
    expect(got(a)).toHaveLength(1);
    expect(got(z)).toHaveLength(0);
    z.send({ type: "chat", channel: "party", message: "مرحبا" });
    expect(got(a)).toHaveLength(1);
    expect(z.received.some((m) => m.type === "broadcast_chat")).toBe(false);
  });
});

class FakeSender {
  constructor() { this.track = null; }
  async replaceTrack(t) { this.track = t; }
}
class FakePC {
  constructor() { this.trs = []; this.remote = null; this.local = null; this.ice = []; FakePC.all.push(this); }
  addTransceiver(kind, opts) { const tr = { kind, direction: opts?.direction, sender: new FakeSender(), mid: "0" }; this.trs.push(tr); return tr; }
  getTransceivers() { return this.trs; }
  async createOffer() { return { type: "offer", sdp: "offer-sdp" }; }
  async createAnswer() { return { type: "answer", sdp: "answer-sdp" }; }
  async setLocalDescription(d) { this.local = d; }
  async setRemoteDescription(d) {
    this.remote = d;
    // المستقبل: العرض يُنشئ transceiver «استقبال فقط» حتى نغيّره
    if (d.type === "offer" && !this.trs.length) this.trs.push({ kind: "audio", direction: "recvonly", sender: new FakeSender(), mid: "0" });
  }
  async addIceCandidate(c) { this.ice.push(c); }
  close() { this.closed = true; }
}
FakePC.all = [];

const fakeStream = () => {
  const track = { kind: "audio", enabled: true, stop() { this.stopped = true; } };
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
};

function makeVoice(over = {}) {
  const sent = [];
  const stream = fakeStream();
  const calls = { gum: 0, audios: [], meters: new Map(), timers: new Set() };
  let t = 1000;
  const storage = over.storage || { data: {}, getItem(k) { return this.data[k] ?? null; }, setItem(k, v) { this.data[k] = v; } };
  const v = new VoiceChat((m) => sent.push(m), {
    RTCPeerConnection: FakePC,
    getUserMedia: over.getUserMedia || (async () => { calls.gum++; return stream; }),
    createAudio: () => { const a = { removed: false, remove() { this.removed = true; } }; calls.audios.push(a); return a; },
    createMeter: (s) => { const m = { lv: 0, level() { return this.lv; }, close() { this.closed = true; } }; calls.meters.set(s, m); return m; },
    storage,
    setInterval: () => { const id = {}; calls.timers.add(id); return id; },
    clearInterval: (id) => calls.timers.delete(id),
    now: () => t,
  });
  return { v, sent, stream, calls, storage, advance: (ms) => { t += ms; } };
}

describe("🎙️ صوت الفريق (العميل)", () => {
  it("الداخل يرسل عرضًا لكل عضو، ويرد على العرض بجواب، والخروج ينظف كل شيء", async () => {
    const { v, sent, stream, calls } = makeVoice();
    await v.start();
    expect(sent[0]).toEqual({ type: "voice_join" });
    await v.handle({ type: "voice_peers", peers: ["p1", "p2"] });
    expect(sent.filter((m) => m.data?.kind === "offer").map((m) => m.to)).toEqual(["p1", "p2"]);
    expect(v.peers.get("p1").pc.trs[0].direction).toBe("sendrecv");
    await v.handle({ type: "voice_signal", from: "p3", data: { kind: "offer", sdp: "x" } });
    expect(sent.find((m) => m.data?.kind === "answer")).toMatchObject({ to: "p3" });
    expect(v.peers.get("p3").pc.trs[0].direction).toBe("sendrecv");
    await v.handle({ type: "voice_signal", from: "p1", data: { kind: "answer", sdp: "y" } });
    expect(v.peers.get("p1").pc.remote).toEqual({ type: "answer", sdp: "y" });
    v.peers.get("p1").pc.ontrack({ streams: [{ id: "remote" }] });
    await v.handle({ type: "voice_peer_left", username: "p2" });
    expect(v.peers.has("p2")).toBe(false);
    v.setContext("lobby");
    await v.setMode("open");
    const pcs = [...v.peers.values()].map((p) => p.pc);
    v.stop();
    expect(sent.at(-1)).toEqual({ type: "voice_leave" });
    expect(stream.track.stopped).toBe(true);
    expect(v.peers.size).toBe(0);
    expect(pcs.every((pc) => pc.closed)).toBe(true);
    expect(calls.audios.every((a) => a.removed)).toBe(true);
    expect([...calls.meters.values()].every((m) => m.closed)).toBe(true);
    expect(calls.timers.size).toBe(0);
    expect(v.state()).toMatchObject({ active: false, transmitting: false, peers: [] });
  });

  it("الانضمام استماع فقط: لا يُطلب الميكروفون حتى يختار اللاعب التحدث", async () => {
    const { v, calls } = makeVoice();
    v.setContext("lobby");
    await v.start();
    await v.handle({ type: "voice_peers", peers: ["p1"] });
    expect(calls.gum).toBe(0);
    expect(v.state()).toMatchObject({ mode: "muted", transmitting: false, micReady: false });
    expect(v.peers.get("p1").sender.track).toBe(null);
    await v.setMode("open");
    expect(calls.gum).toBe(1);
    // الميكروفون يُضاف لكل اتصال قائم بلا إعادة تفاوض
    expect(v.peers.get("p1").sender.track).toBe(v.micTrack);
    expect(v.micTrack.enabled).toBe(true);
  });

  it("حالة الميكروفون منفصلة بين اللوبي واللعب، والمخفي يكتم دائمًا", async () => {
    const { v } = makeVoice();
    await v.start();
    v.setContext("lobby");
    await v.setMode("open");
    expect(v.transmitting).toBe(true);
    v.setContext("game");
    expect(v.mode).toBe("ptt");
    expect(v.transmitting).toBe(false);
    expect(v.micTrack.enabled).toBe(false);
    await v.pttDown();
    expect(v.micTrack.enabled).toBe(true);
    v.pttUp();
    expect(v.micTrack.enabled).toBe(false);
    await v.pttDown();
    v.setContext("hidden");
    expect(v.transmitting).toBe(false);
    expect(v.pttHeld).toBe(false);
    v.setContext("lobby");
    expect(v.transmitting).toBe(true);
    expect(v.modes).toEqual({ lobby: "open", game: "ptt" });
  });

  it("«مفتوح» لا يُستعاد في جلسة جديدة، و«اضغط وتحدث» يُحفظ", async () => {
    const a = makeVoice();
    await a.v.start();
    a.v.setContext("lobby");
    await a.v.setMode("open");
    a.v.setContext("game");
    await a.v.setMode("muted");
    a.v.stop();
    expect(a.v.modes.lobby).toBe("muted");
    const b = makeVoice({ storage: a.storage });
    expect(b.v.modes).toEqual({ lobby: "muted", game: "muted" });
    b.v.setContext("game");
    await b.v.start();
    await b.v.setMode("ptt");
    expect(makeVoice({ storage: a.storage }).v.modes.game).toBe("ptt");
  });

  it("رفض الميكروفون يعيد الحالة إلى مكتوم ولا يرسل شيئًا", async () => {
    const { v } = makeVoice({ getUserMedia: async () => { throw new Error("denied"); } });
    await v.start();
    v.setContext("lobby");
    await expect(v.setMode("open")).rejects.toThrow("denied");
    expect(v.state()).toMatchObject({ mode: "muted", transmitting: false, micReady: false });
    v.setContext("game");
    await expect(v.pttDown()).rejects.toThrow("denied");
    expect(v.pttHeld).toBe(false);
  });

  it("مؤشر المتحدث: يضيء لمن يرتفع صوته وينطفئ بعد لحظة، ولا يضيء لي وأنا مكتوم", async () => {
    const { v, calls, stream, advance } = makeVoice();
    const changes = [];
    v.onChange = (st) => changes.push(st.speaking);
    await v.start();
    await v.handle({ type: "voice_peers", peers: ["p1"] });
    const remote = { id: "r1" };
    v.peers.get("p1").pc.ontrack({ streams: [remote] });
    calls.meters.get(remote).lv = 0.2;
    v._tickMeters();
    expect(v.state().speaking).toEqual(["p1"]);
    calls.meters.get(remote).lv = 0;
    advance(300); v._tickMeters();
    expect(v.state().speaking).toEqual(["p1"]);
    advance(300); v._tickMeters();
    expect(v.state().speaking).toEqual([]);
    v.setContext("lobby");
    await v.setMode("open");
    await v.setMode("muted");
    calls.meters.get(stream).lv = 0.5;
    v._tickMeters();
    expect(v.state().speaking).toEqual([]);
    await v.setMode("open");
    v._tickMeters();
    expect(v.state().speaking).toEqual([""]);
  });

  it("عرض جديد من نفس الشخص يغلق اتصاله القديم أولًا (لا اتصال عالق)", async () => {
    const { v } = makeVoice();
    await v.start();
    await v.handle({ type: "voice_signal", from: "p1", data: { kind: "offer", sdp: "a" } });
    const old = v.peers.get("p1").pc;
    await v.handle({ type: "voice_signal", from: "p1", data: { kind: "offer", sdp: "b" } });
    expect(old.closed).toBe(true);
    expect(v.peers.get("p1").pc).not.toBe(old);
  });
});

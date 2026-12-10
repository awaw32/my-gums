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
});

class FakePC {
  constructor() { this.tracks = []; this.remote = null; this.local = null; this.ice = []; FakePC.all.push(this); }
  addTrack(t) { this.tracks.push(t); }
  async createOffer() { return { type: "offer", sdp: "offer-sdp" }; }
  async createAnswer() { return { type: "answer", sdp: "answer-sdp" }; }
  async setLocalDescription(d) { this.local = d; }
  async setRemoteDescription(d) { this.remote = d; }
  async addIceCandidate(c) { this.ice.push(c); }
  close() { this.closed = true; }
}
FakePC.all = [];

const fakeStream = () => {
  const track = { enabled: true, stop() { this.stopped = true; } };
  return { track, getTracks: () => [track], getAudioTracks: () => [track] };
};

describe("🎙️ الشات الصوتي (العميل)", () => {
  it("الداخل يرسل عرضًا لكل عضو، ويرد على العرض بجواب، والكتم يوقف الميكروفون", async () => {
    const sent = [];
    const stream = fakeStream();
    const v = new VoiceChat((m) => sent.push(m), { RTCPeerConnection: FakePC, getUserMedia: async () => stream, createAudio: () => ({}) });
    await v.start();
    expect(sent[0]).toEqual({ type: "voice_join" });
    await v.handle({ type: "voice_peers", peers: ["p1", "p2"] });
    expect(sent.filter((m) => m.data?.kind === "offer").map((m) => m.to)).toEqual(["p1", "p2"]);
    await v.handle({ type: "voice_signal", from: "p3", data: { kind: "offer", sdp: "x" } });
    expect(sent.find((m) => m.data?.kind === "answer")).toMatchObject({ to: "p3" });
    await v.handle({ type: "voice_signal", from: "p1", data: { kind: "answer", sdp: "y" } });
    expect(v.peers.get("p1").pc.remote).toEqual({ type: "answer", sdp: "y" });
    v.toggleMute();
    expect(stream.track.enabled).toBe(false);
    await v.handle({ type: "voice_peer_left", username: "p2" });
    expect(v.peers.has("p2")).toBe(false);
    v.stop();
    expect(sent.at(-1)).toEqual({ type: "voice_leave" });
    expect(stream.track.stopped).toBe(true);
    expect(v.peers.size).toBe(0);
  });
});

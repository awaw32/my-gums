// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import {
  WEAPON_LOOKS, weaponLook, NO_WEAPON_LOOK, stancePose, gripMotion, drawHeldWeapon,
  drawClassRing, isSpeaking, weaponBadgeHtml,
} from "../js/combat/hero-weapon-look.js";
import { VoiceChat } from "../js/voice-chat.js";
import { voiceLobbyHtml, paintVoiceLive } from "../js/ui/voice-ui.js";
import { memberWeapon, mountFriendsPanel } from "../js/ui/social-ui.js";
import { injectSocialMethods } from "../js/world-social.js";
import { injectPartyExtras } from "../js/world-party.js";
import { GameStore } from "../js/game-store.js";

const require = createRequire(import.meta.url);
const { partyLooks } = require("../server/logic/partyMatch.js");

const IDS = ["w1", "w2", "w3", "w4", "w5", "w6"];

describe("🛡️ مظهر البطل يختلف بحسب السلاح", () => {
  it("لكل سلاح فئة ولون ووقفة وطريقة حمل مختلفة", () => {
    const cls = new Set(IDS.map((w) => weaponLook(w).cls));
    const colors = new Set(IDS.map((w) => weaponLook(w).color));
    const stances = new Set(IDS.map((w) => JSON.stringify(weaponLook(w).stance)));
    const grips = new Set(IDS.map((w) => JSON.stringify(weaponLook(w).grip)));
    expect(cls.size).toBe(6);
    expect(colors.size).toBe(6);
    expect(stances.size).toBe(6);
    expect(grips.size).toBeGreaterThanOrEqual(5); // القوسان يتشابهان في المسكة، ويختلفان باللون والوقفة
    expect(weaponLook("")).toBe(NO_WEAPON_LOOK);
    expect(weaponLook("bogus")).toBe(NO_WEAPON_LOOK);
  });

  it("الوقفة تُطبق على وضعية الحركة دون تعديل الأصل، والفأس أعرض من القوس", () => {
    const base = { ox: 0, oy: 0, sx: 1, sy: 1, rot: 0, face: 1, shadow: 1, flash: 0 };
    const axe = stancePose(base, "w6");
    const bow = stancePose(base, "w2");
    expect(base.sx).toBe(1);
    expect(axe.sx).toBeGreaterThan(bow.sx);
    // الميل يتبع اتجاه الوجه
    expect(Math.sign(stancePose({ ...base, face: -1 }, "w6").rot)).toBe(-1);
    expect(stancePose(base, "")).toEqual(base);
    expect(stancePose(null, "w1")).toBe(null);
  });

  it("السلاح القريب يتأرجح لحظة الضربة، والقوس يرتد فقط", () => {
    expect(gripMotion(WEAPON_LOOKS.w1, 0.45).angle).not.toBe(0);
    const bow = gripMotion(WEAPON_LOOKS.w2, 0.5);
    expect(bow.angle).toBe(0);
    expect(bow.dx).toBeLessThan(0);
    expect(gripMotion(WEAPON_LOOKS.w1, null)).toEqual({ angle: 0, dx: 0, dy: 0 });
  });

  it("بلا صورة جاهزة يعيد false فيبقى البديل القديم (أيقونة عائمة)", () => {
    const ctx = new Proxy({}, { get: () => () => {} });
    expect(drawHeldWeapon(ctx, { weaponId: "", radius: 16 })).toBe(false);
    // jsdom لا يفك صور SVG، فالصورة لا تكتمل
    expect(drawHeldWeapon(ctx, { weaponId: "w1", radius: 16 })).toBe(false);
    // الطبقة الخلفية لسلاح يُحمل أمام الجسد: لا شيء يُرسم لكنها «نجحت»
    expect(drawHeldWeapon(ctx, { weaponId: "w1", radius: 16, layer: "back" })).toBe(true);
    const calls = [];
    const rec = new Proxy({}, { get: (_, k) => (...a) => calls.push(k), set: () => true });
    drawClassRing(rec, "", 16, 9);
    expect(calls).toHaveLength(0);
    drawClassRing(rec, "w3", 16, 9);
    expect(calls).toContain("ellipse");
  });

  it("مؤشر يتكلم: أنا = المفتاح الفارغ، والآخرون بأسمائهم، ولا شيء بلا صوت", () => {
    const voice = { active: true, speaking: new Set(["", "pal"]) };
    expect(isSpeaking(voice, "me", "me")).toBe(true);
    expect(isSpeaking(voice, "pal", "me")).toBe(true);
    expect(isSpeaking(voice, "other", "me")).toBe(false);
    expect(isSpeaking({ ...voice, active: false }, "pal", "me")).toBe(false);
    expect(isSpeaking(null, "pal", "me")).toBe(false);
  });

  it("شارة اللوبي تحمل اسم الفئة ونجوم السلاح", () => {
    const h = weaponBadgeHtml("w6", 3);
    expect(h).toContain(WEAPON_LOOKS.w6.cls);
    expect(h).toContain("★★★");
    expect(weaponBadgeHtml("", 1)).toContain("بلا سلاح");
  });
});

describe("📡 سلاح كل عضو يصل للوبي الفريق من الخادم", () => {
  it("partyLooks يقرأ حالة الخادم الموثوقة ويقصّ القيم الغريبة", () => {
    const clients = new Map([
      ["a", { equippedWeapon: "w4", weaponStarLevel: 3, heroId: "lion" }],
      ["b", { equippedWeapon: "<img>", weaponStarLevel: 99, heroId: "<img>" }],
      ["c", { equippedWeapon: "w2", weaponStarLevel: 42 }],
    ]);
    expect(partyLooks(clients, ["a", "b", "c", "gone"])).toEqual({
      a: { w: "w4", s: 3, h: "lion" },
      b: { w: "", s: 0, h: "" },
      c: { w: "w2", s: 5, h: "" },
    });
  });

  it("party_state.looks يُحفظ في العالم ويرسم سلاح كل عضو في بطاقته", () => {
    class W {
      constructor() { this.sent = []; this.store = new GameStore(); this.username = "me"; this.netSync = { isConnected: true }; }
      _sendWS(m) { this.sent.push(m); }
    }
    injectSocialMethods(W);
    injectPartyExtras(W);
    const w = new W();
    w._equippedWeapon = "w1";
    w._weaponStarLevel = 2;
    w._onPartyState("AB12", ["me", "pal", "bare"], { pal: { w: "w6", s: 4, h: "horned" }, bare: { w: "", s: 0 } });
    expect(memberWeapon(w, "pal")).toEqual({ w: "w6", s: 4 });
    expect(memberWeapon(w, "me")).toEqual({ w: "w1", s: 2 }); // أنا من حالتي المحلية
    expect(memberWeapon(w, "bare").w).toBe("");
    document.body.innerHTML = "";
    const el = document.createElement("div");
    document.body.appendChild(el);
    mountFriendsPanel(el, w);
    // كل مقعد يرسم بطل صاحبه المركّب بحسب سلاحه (js/combat/hero-rig.js)
    const pal = el.querySelector('.lb-seat[data-voice-name="pal"]');
    expect(pal.querySelector("canvas.lb-hero").dataset.hero).toBe("horned");
    expect(pal.querySelector("canvas.lb-hero").dataset.weapon).toBe("6");
    expect(pal.textContent).toContain(WEAPON_LOOKS.w6.cls);
    expect(el.querySelector('.lb-seat[data-voice-name="me"] canvas').dataset.weapon).toBe("0");
    expect(el.querySelector('.lb-seat[data-voice-name="bare"] canvas').dataset.weapon).toBe("-1");
    // مغادرة الفريق تمسح الأسلحة
    w._onPartyState(null, [], { pal: { w: "w6", s: 4 } });
    expect(w.partyLooks).toEqual({});
  });
});

// ── صوت اللوبي: كتم افتراضي، اضغط وتحدث، مفتوح مع كتم بلمسة ──
class FakePC {
  constructor() { this.trs = []; }
  addTransceiver() { const tr = { sender: { replaceTrack: async () => {} } }; this.trs.push(tr); return tr; }
  getTransceivers() { return this.trs; }
  close() {}
}
function makeVoice() {
  const track = { kind: "audio", enabled: true, stop() {} };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const sent = [];
  const v = new VoiceChat((m) => sent.push(m), {
    RTCPeerConnection: FakePC,
    getUserMedia: async () => stream,
    createAudio: () => ({ remove() {} }),
    createMeter: () => ({ level: () => 0, close() {} }),
    storage: null,
    setInterval: () => ({}),
    clearInterval: () => {},
    now: () => 0,
  });
  return { v, track, sent };
}

describe("🎙️ صوت اللوبي", () => {
  beforeEach(() => { document.body.innerHTML = ""; });

  it("الدخول مكتوم: لا ميكروفون ولا صوت يخرج حتى يختار اللاعب", async () => {
    const { v } = makeVoice();
    v.setContext("lobby");
    await v.start();
    expect(v.modes.lobby).toBe("muted");
    expect(v.transmitting).toBe(false);
    expect(v.micTrack).toBe(null);
  });

  it("مفتوح + كتم بلمسة: يكتم ويعيد دون تغيير الوضع، ويبقى مكتومًا عند تبديل الشاشة", async () => {
    const { v, track } = makeVoice();
    v.setContext("lobby");
    await v.start();
    await v.setMode("open");
    expect(v.transmitting).toBe(true);
    expect(track.enabled).toBe(true);
    expect(v.toggleHush()).toBe(true);
    expect(v.modes.lobby).toBe("open");
    expect(v.transmitting).toBe(false);
    expect(track.enabled).toBe(false);
    v.setContext("hidden");
    v.setContext("lobby");
    expect(v.transmitting).toBe(false); // لا يُفتح وحده بعد الكتم
    expect(v.toggleHush()).toBe(false);
    expect(v.transmitting).toBe(true);
    // اختيار وضع جديد يلغي الكتم السريع، والكتم السريع لا يعمل خارج «مفتوح»
    v.toggleHush();
    await v.setMode("ptt");
    expect(v.hushed).toBe(false);
    expect(v.toggleHush()).toBe(false);
    v.stop();
    expect(v.modes.lobby).toBe("ptt");
  });

  it("اضغط وتحدث: زر كبير دائري يُمسك، ومفتوح: زر كتم بلمسة، ومكتوم: تلميح فقط", () => {
    const base = { active: true, peers: ["pal"], speaking: [], transmitting: false };
    const voice = (lobby, extra = {}) => ({ supported: true, state: () => ({ ...base, modes: { lobby, game: "ptt" }, ...extra }) });
    const ptt = voiceLobbyHtml({ username: "me" }, voice("ptt"));
    expect(ptt).toContain("so-ptt-big");
    expect(ptt).toContain("data-ptt");
    const open = voiceLobbyHtml({ username: "me" }, voice("open", { transmitting: true }));
    expect(open).toContain('data-act="voice-hush"');
    expect(open).not.toContain("data-ptt");
    const muted = voiceLobbyHtml({ username: "me" }, voice("muted"));
    expect(muted).not.toContain("so-ptt-big");
    expect(muted).toContain("ميكروفونك مغلق");
    // التحديث الحي بلا إعادة رسم
    document.body.innerHTML = open;
    paintVoiceLive({ ...base, modes: { lobby: "open", game: "ptt" }, hushed: true, transmitting: false }, "me");
    const b = document.querySelector('[data-act="voice-hush"]');
    expect(b.classList.contains("muted")).toBe(true);
    expect(b.textContent).toContain("مكتوم");
  });
});

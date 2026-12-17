// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { injectSocialMethods, PARTY_CHAT_MAX } from "../js/world-social.js";
import { mountFriendsPanel } from "../js/ui/social-ui.js";
import { detectVoiceContext, paintSpeaking, voiceLobbyHtml, voiceLobbyKey, mountVoiceUI } from "../js/ui/voice-ui.js";
import { GameStore } from "../js/game-store.js";

class FakeWorld {
  constructor() { this.sent = []; this.store = new GameStore(); this.username = "me"; this.netSync = { isConnected: true }; }
  _sendWS(m) { this.sent.push(m); }
}
injectSocialMethods(FakeWorld);

const fakeVoice = (st = {}) => ({
  supported: true,
  active: false,
  mode: "muted",
  pttHeld: false,
  context: "hidden",
  state() { return { active: false, peers: [], speaking: [], modes: { lobby: "muted", game: "ptt" }, transmitting: false, ...st }; },
  setContext(c) { this.context = c; },
  stop() { this.stopped = true; },
});

beforeEach(() => { document.body.innerHTML = ""; delete window._voiceChat; });

describe("💬 دردشة الفريق (العميل)", () => {
  it("ترسل على قناة الفريق فقط حين يكون لك فريق، وتُمسح عند تغيّر الفريق", () => {
    const w = new FakeWorld();
    expect(w.sendPartyChat("مرحبا")).toBe(false);
    w.partyCode = "AB12";
    expect(w.sendPartyChat("  جاهز؟ ")).toBe(true);
    expect(w.sent.at(-1)).toEqual({ type: "chat", channel: "party", message: "جاهز؟" });
    for (let i = 0; i < PARTY_CHAT_MAX + 5; i++) w._onPartyChat({ username: "x", message: `m${i}` });
    expect(w.partyChatLog()).toHaveLength(PARTY_CHAT_MAX);
    w.partyCode = "ZZ99";
    expect(w.partyChatLog()).toEqual([]);
  });
});

describe("👥 لوبي الفريق في لوحة الأصدقاء", () => {
  it("رقمك أولًا ثم الأصدقاء ثم الفريق (مع الصوت والدردشة وأزرار البدء) ورابط الدعوة آخرًا", () => {
    const w = new FakeWorld();
    w.partyCode = "AB12";
    w.partyMembers = ["me", "pal"];
    w._voiceRoster = ["pal"];
    w._onPartyChat({ username: "pal", message: "<b>هيا</b>" });
    window._voiceChat = fakeVoice();
    const el = document.createElement("div");
    document.body.appendChild(el);
    mountFriendsPanel(el, w);
    const order = [...el.querySelectorAll(".so-panel > section")].map((x) => x.classList[1] || x.classList[0]);
    expect(order.indexOf("so-idcard")).toBe(0);
    expect(order.indexOf("so-friends")).toBeLessThan(order.indexOf("so-team"));
    expect(el.querySelector('[data-act="voice-join"]')).toBeTruthy();
    expect(el.querySelector(".so-voice").textContent).toContain("pal");
    expect(el.querySelector('.lb-seat[data-voice-name="pal"]').dataset.inRoster).toBe("1");
    expect(el.querySelector(".so-pchat-log").innerHTML).toContain("&lt;b&gt;");
    // زر البدء مقفل حتى يختار القائد النمط ويكون الجميع جاهزًا
    expect(el.querySelector('[data-act="start"]').disabled).toBe(true);
    // الإرسال من اللوبي
    el.querySelector(".so-chat-input").value = "نبدأ الحشد";
    el.querySelector(".so-chat-input").dispatchEvent(new Event("input", { bubbles: true }));
    el.querySelector(".so-pchat-form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(w.sent.some((m) => m.channel === "party" && m.message === "نبدأ الحشد")).toBe(true);
  });

  it("بلا فريق: بطاقة الرقم أولًا ولا صوت ولا دردشة", () => {
    const w = new FakeWorld();
    const el = document.createElement("div");
    document.body.appendChild(el);
    mountFriendsPanel(el, w);
    expect(el.querySelector(".so-panel > section").classList.contains("so-idcard")).toBe(true);
    expect(el.querySelector(".so-voice")).toBe(null);
    expect(el.querySelector(".so-pchat")).toBe(null);
  });

  it("قسم الصوت: مكتوم افتراضيًا، وزر «اضغط مطولًا» يظهر في وضعه فقط", () => {
    const w = new FakeWorld();
    const on = fakeVoice({ active: true, peers: ["pal"] });
    expect(voiceLobbyHtml(w, on)).toContain('data-mode="muted" aria-pressed="true"');
    expect(voiceLobbyHtml(w, on)).not.toContain("data-ptt");
    const ptt = fakeVoice({ active: true, peers: [], modes: { lobby: "ptt", game: "ptt" } });
    expect(voiceLobbyHtml(w, ptt)).toContain("data-ptt");
    expect(voiceLobbyKey(on.state())).not.toBe(voiceLobbyKey(ptt.state()));
  });
});

describe("🎙️ سياق الصوت ومؤشر المتحدث", () => {
  it("اللوبي الظاهر = lobby، أزرار الخريطة = game، غير ذلك hidden", () => {
    document.body.innerHTML = `<div id="world-buttons" class="hidden"><div id="voice-dock"><button>x</button></div></div>`;
    // jsdom لا يحسب التخطيط: نعدّ العنصر ظاهرًا إن كان له مستطيل
    const show = (el, yes) => { el.getClientRects = () => (yes ? [{}] : []); };
    const dock = document.getElementById("voice-dock");
    show(dock, true);
    expect(detectVoiceContext()).toBe("hidden");
    document.getElementById("world-buttons").classList.remove("hidden");
    expect(detectVoiceContext()).toBe("game");
    const lobby = document.createElement("div");
    lobby.className = "so-voice";
    show(lobby, true);
    document.body.appendChild(lobby);
    expect(detectVoiceContext()).toBe("lobby");
    show(lobby, false);
    expect(detectVoiceContext()).toBe("game");
  });

  it("يضيء صورة من يتكلم («» = أنا) ويعلّم من في الصوت", () => {
    document.body.innerHTML = `<span data-voice-name="me"></span><span data-voice-name="pal"></span><span data-voice-name="x"></span>`;
    paintSpeaking({ active: true, peers: ["pal"], speaking: ["", "pal"] }, "me");
    const [a, b, c] = document.querySelectorAll("[data-voice-name]");
    expect(a.classList.contains("is-speaking") && b.classList.contains("is-speaking")).toBe(true);
    expect(c.classList.contains("is-speaking") || c.classList.contains("in-voice")).toBe(false);
  });

  it("الشريط يختفي بلا فريق، ويظهر زر الانضمام مع فريق", () => {
    document.body.innerHTML = `<div id="world-buttons"></div>`;
    const w = new FakeWorld();
    const v = fakeVoice();
    const ui = mountVoiceUI(v, w);
    ui.render();
    expect(ui.dock.classList.contains("hidden")).toBe(true);
    w.partyCode = "AB12";
    ui.render();
    expect(ui.dock.classList.contains("hidden")).toBe(false);
    expect(ui.dock.querySelector('[data-vd="join"]')).toBeTruthy();
  });
});

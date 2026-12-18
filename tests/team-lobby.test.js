// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { createRequire } from "module";
import { mountFriendsPanel } from "../js/ui/social-ui.js";
import { friendPresence, currentStep, lobbyState, shortName, NAME_MAX } from "../js/ui/team-lobby.js";
import { injectSocialMethods } from "../js/world-social.js";
import { injectPartyExtras, injectPartyMethods } from "../js/world-party.js";
import { GameStore } from "../js/game-store.js";

const require = createRequire(import.meta.url);
const { createPartyLobby } = require("../server/logic/partyLobby.js");

describe("🏕️ حالة اللوبي على الخادم", () => {
  it("⏳ العدّ التنازلي: رمز واحد، يظهر في اللقطة، ويُلغى بإلغاء الجاهزية أو المغادرة", () => {
    let t = 1000;
    const L = createPartyLobby({ now: () => t });
    L.syncMembers("AB", ["a", "b"]);
    L.setReady("AB", "a", true); L.setReady("AB", "b", true);
    const tok = L.beginCountdown("AB", 3000);
    expect(tok).toBeTruthy();
    expect(L.beginCountdown("AB", 3000)).toBe(null); // عدّ جارٍ
    t += 1000;
    expect(L.snapshot("AB").countdown).toBe(2000);
    L.setReady("AB", "b", false);
    expect(L.countdownToken("AB", tok)).toBe(false);
    expect(L.snapshot("AB").countdown).toBe(0);
    L.setReady("AB", "b", true);
    const tok2 = L.beginCountdown("AB", 3000);
    L.syncMembers("AB", ["a"]);
    expect(L.countdownToken("AB", tok2)).toBe(false);
  });

  it("القائد أول عضو، ويخلفه التالي عند مغادرته", () => {
    const L = createPartyLobby();
    L.syncMembers("AB", ["a", "b"]);
    expect(L.snapshot("AB").leader).toBe("a");
    L.syncMembers("AB", ["b", "c"]);
    expect(L.snapshot("AB").leader).toBe("b");
    L.syncMembers("AB", []);
    expect(L._lobbies.has("AB")).toBe(false);
  });

  it("القائد وحده يختار النمط، وتغييره يلغي جاهزية الجميع", () => {
    const L = createPartyLobby();
    L.syncMembers("AB", ["a", "b"]);
    expect(L.setMode("AB", "b", "horde")).toBe(false);
    expect(L.setMode("AB", "a", "cave")).toBe(false); // نمط غير متاح للفرق
    L.setReady("AB", "a", true); L.setReady("AB", "b", true);
    expect(L.setMode("AB", "a", "horde")).toBe(true);
    expect(L.snapshot("AB")).toMatchObject({ mode: "horde", ready: [] });
  });

  it("البدء: لاعبان على الأقل، نمط، والكل جاهز", () => {
    const L = createPartyLobby();
    L.syncMembers("AB", ["a"]);
    expect(L.canStart("AB", ["a"], "horde").ok).toBe(false);
    L.syncMembers("AB", ["a", "b"]);
    L.setReady("AB", "a", true);
    const w = L.canStart("AB", ["a", "b"], "horde");
    expect(w.ok).toBe(false);
    expect(w.waiting).toEqual(["b"]);
    L.setReady("AB", "b", true);
    expect(L.canStart("AB", ["a", "b"], "")).toMatchObject({ ok: false, reason: "اختر النمط أولًا" });
    expect(L.canStart("AB", ["a", "b"], "extraction")).toEqual({ ok: true, mode: "extraction" });
    L.setMode("AB", "a", "horde"); // يلغي الجاهزية
    expect(L.canStart("AB", ["a", "b"]).ok).toBe(false);
    L.setReady("AB", "a", true); L.setReady("AB", "b", true);
    expect(L.canStart("AB", ["a", "b"]).mode).toBe("horde");
    L.started("AB");
    expect(L.snapshot("AB").ready).toEqual([]);
  });

  it("تغيير السلاح يلغي جاهزية صاحبه فقط، ومغادرة عضو تحذف جاهزيته", () => {
    const L = createPartyLobby();
    L.syncMembers("AB", ["a", "b"]);
    L.setReady("AB", "a", true); L.setReady("AB", "b", true);
    L.unready("AB", "b");
    expect(L.snapshot("AB").ready).toEqual(["a"]);
    L.syncMembers("AB", ["b"]);
    expect(L.snapshot("AB").ready).toEqual([]);
  });

  it("المقاعد المفتوحة والتجنيد: للقائد فقط، والتجنيد مرة كل 30ث، والفريق الممتلئ يُغلق", () => {
    let t = 1000;
    const L = createPartyLobby({ now: () => t });
    const members = { AB: ["a", "b"], CD: ["c", "d", "e", "f"] };
    L.syncMembers("AB", members.AB); L.syncMembers("CD", members.CD);
    expect(L.setOpen("AB", "b", true)).toBe(false);
    expect(L.setOpen("AB", "a", true)).toBe(true);
    L.setOpen("CD", "c", true);
    L.syncMembers("CD", members.CD);
    expect(L.openList((c) => members[c] || [])).toEqual([{ code: "AB", leader: "a", mode: "", count: 2 }]);
    expect(L.canRecruit("AB", "b")).toBe(false);
    expect(L.canRecruit("AB", "a")).toBe(true);
    expect(L.canRecruit("AB", "a")).toBe(false);
    t += 31000;
    expect(L.canRecruit("AB", "a")).toBe(true);
  });
});

describe("🏕️ واجهة اللوبي", () => {
  class W {
    constructor() { this.sent = []; this.store = new GameStore(); this.username = "me"; this.netSync = { isConnected: true }; }
    _sendWS(m) { this.sent.push(m); }
  }
  injectSocialMethods(W);
  injectPartyExtras(W);
  injectPartyMethods(W);
  beforeEach(() => { document.body.innerHTML = ""; delete window._voiceChat; });

  const mount = (w) => {
    const el = document.createElement("div");
    document.body.appendChild(el);
    mountFriendsPanel(el, w);
    return el;
  };

  it("حالة الصديق: في معركة / في لوبي / متصل / غير متصل", () => {
    expect(friendPresence({ online: true, mode: "horde" }).key).toBe("battle");
    expect(friendPresence({ online: true, mode: "campaign", inParty: true }).key).toBe("lobby");
    expect(friendPresence({ online: true, mode: "campaign" }).key).toBe("on");
    expect(friendPresence({ online: false }).key).toBe("off");
  });

  it("الخطوات بالترتيب: السلاح ← الأصدقاء ← النمط ← جاهز", () => {
    const w = new W();
    w._onPartyState("AB", ["me"], {}, { leader: "me", mode: "", ready: [], open: false });
    expect(currentStep(w)).toBe(1);
    w._equippedWeapon = "w2";
    expect(currentStep(w)).toBe(2);
    w._onPartyState("AB", ["me", "pal"], {}, { leader: "me", mode: "", ready: [], open: false });
    expect(currentStep(w)).toBe(3);
    w._onPartyState("AB", ["me", "pal"], {}, { leader: "me", mode: "horde", ready: [], open: false });
    expect(currentStep(w)).toBe(4);
  });

  it("مقاعد بأبطال وجاهزية وتاج القائد، وأزرار ترسل للخادم", () => {
    const w = new W();
    w._equippedWeapon = "w1";
    w.army = { weapons: [{ id: "w1", owned: true, name: "سيف بدوي" }, { id: "w6", owned: true, name: "فأس" }, { id: "w2", owned: false }] };
    w._friends = { friends: [
      { username: "fighter", online: true, mode: "horde" },
      { username: "camper", online: true, mode: "campaign", inParty: true },
      { username: "free", online: true, mode: "campaign" },
      { username: "gone", online: false },
    ], incoming: [], outgoing: [] };
    w._onPartyState("AB", ["me", "pal"], { pal: { w: "w5", s: 2, h: "ember" } }, { leader: "me", mode: "horde", ready: ["pal"], open: false });
    let el = mount(w);
    const seats = el.querySelectorAll(".lb-seats .lb-seat");
    expect(seats).toHaveLength(4);
    expect(el.querySelectorAll(".lb-seats .lb-empty")).toHaveLength(2);
    const pal = el.querySelector('.lb-seat[data-voice-name="pal"]');
    expect(pal.classList.contains("ready")).toBe(true);
    expect(pal.querySelector("canvas").dataset.hero).toBe("ember");
    expect(el.querySelector('.lb-seat[data-voice-name="me"] .lb-crown')).toBeTruthy();
    // السلاح يُعرض فقط مع نجومه، والتغيير من مكتبة الأسلحة
    expect(el.querySelector('[data-act="lb-equip"]')).toBe(null);
    expect(el.querySelector(".lb-wcard").textContent).toContain("سيف بدوي");
    expect(pal.querySelector("canvas").dataset.stars).toBe("2");
    // حالة الأصدقاء، والدعوة للمتصل فقط
    const fs = [...el.querySelectorAll(".lb-fr")].map((r) => r.className);
    expect(fs.join(" ")).toContain("is-battle");
    expect(fs.join(" ")).toContain("is-lobby");
    expect(el.querySelector('.lb-fr.is-off [data-act="invite"]').disabled).toBe(true);
    // البدء مقفل: أنا لست جاهزًا
    expect(el.querySelector('[data-act="start"]').disabled).toBe(true);
    expect(el.querySelector(".lb-hint").textContent).toContain("أنت");
    el.querySelector('[data-act="lb-ready"]').click();
    expect(w.sent.at(-1)).toEqual({ type: "party_ready", ready: true });
    el.querySelector('[data-act="lb-mode"][data-mode="extraction"]').click();
    expect(w.sent.at(-1)).toEqual({ type: "party_set_mode", mode: "extraction" });
    el.querySelector('[data-act="lb-recruit"]').click();
    expect(w.sent.at(-1)).toEqual({ type: "party_recruit" });
    el.querySelector('[data-act="lb-open"]').click();
    expect(w.sent.at(-1)).toEqual({ type: "party_open", open: true });
    // «تغيير / ترقية» يغلق اللوحة ويفتح مكتبة الأسلحة
    let opened = 0;
    w._ui = { _openWeaponsLibrary: () => { opened++; } };
    el.querySelector('[data-act="lb-weapons"]').click();
    expect(opened).toBe(1);
    el = mount(w);
    // الكل جاهز: البدء متاح
    w._onPartyState("AB", ["me", "pal"], {}, { leader: "me", mode: "horde", ready: ["me", "pal"], open: false });
    expect(el.querySelector('[data-act="start"]').disabled).toBe(false);
  });

  it("غير القائد: النمط يختاره القائد، ولا أدوات تجنيد", () => {
    const w = new W();
    w._onPartyState("AB", ["boss", "me"], {}, { leader: "boss", mode: "", ready: [], open: false });
    const el = mount(w);
    expect(el.querySelector('[data-act="lb-mode"]').disabled).toBe(true);
    expect(el.querySelector('[data-act="lb-recruit"]')).toBe(null);
    // البدء للقائد وحده، ولو كان الكل جاهزًا
    w._onPartyState("AB", ["boss", "me"], {}, { leader: "boss", mode: "horde", ready: ["boss", "me"], open: false });
    expect(el.querySelector('[data-act="start"]').disabled).toBe(true);
    expect(el.querySelector(".lb-hint").textContent).toContain("القائد");
    expect(el.querySelector(".lb-mnote").textContent).toContain("صانع الغرفة");
    expect(lobbyState(w).leader).toBe("boss");
  });

  it("بلا فريق: قائمة الفرق المفتوحة مع «انضم»", () => {
    const w = new W();
    const el = mount(w);
    expect(w.sent.some((m) => m.type === "party_open_list")).toBe(true);
    w._onPartyOpenList([{ code: "ZZ99", leader: "boss", mode: "horde", count: 2 }]);
    const btn = el.querySelector('[data-act="lb-join"]');
    expect(btn.dataset.code).toBe("ZZ99");
    btn.click();
    expect(w.sent.at(-1)).toEqual({ type: "party_join", partyCode: "ZZ99" });
  });

  it("العدّ التنازلي يظهر للجميع، والاسم الطويل يُختصر", () => {
    const w = new W();
    w._onPartyState("AB", ["me", "عبدالرحمن_المحارب_الكبير"], {}, { leader: "me", mode: "horde", ready: ["me", "عبدالرحمن_المحارب_الكبير"], open: false, countdown: 2500 });
    const el = mount(w);
    const cd = el.querySelector(".lb-cd");
    expect(cd).toBeTruthy();
    expect(cd.querySelector("b").textContent).toBe("3");
    expect(el.querySelector('[data-act="start"]').disabled).toBe(true);
    expect(el.querySelector('[data-act="lb-ready"]').disabled).toBe(true);
    const nm = el.querySelector('.lb-seat[data-voice-name="عبدالرحمن_المحارب_الكبير"] .lb-name');
    expect(Array.from(nm.textContent)).toHaveLength(NAME_MAX);
    expect(nm.textContent.endsWith("…")).toBe(true);
    expect(nm.title).toBe("عبدالرحمن_المحارب_الكبير");
    expect(shortName("قصير")).toBe("قصير");
  });
});

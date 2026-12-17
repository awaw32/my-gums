// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { openWarLobby, closeWarLobby, visibleMembers, mainAction, warLobbyMode } from "../js/ui/war-lobby.js";
import { injectSocialMethods } from "../js/world-social.js";
import { injectPartyExtras, injectPartyMethods } from "../js/world-party.js";
import { GameStore } from "../js/game-store.js";
import { detectVoiceContext } from "../js/ui/voice-ui.js";

class W {
  constructor() { this.sent = []; this.store = new GameStore(); this.username = "me"; this.netSync = { isConnected: true }; this._equippedWeapon = "w1"; }
  _sendWS(m) { this.sent.push(m); }
}
injectSocialMethods(W);
injectPartyExtras(W);
injectPartyMethods(W);

describe("⚔️ لوبي الحرب (صفحة كاملة)", () => {
  beforeEach(() => { document.body.innerHTML = ""; delete window._voiceChat; localStorage.clear(); });

  it("وحدك: بطلك وحده في الوسط، و«ابدأ» يدخل النمط المختار مباشرة", () => {
    const w = new W();
    const calls = [];
    const ui = { world: w, enterHorde: () => calls.push("horde"), enterCave: () => calls.push("cave"), showScreen: (s) => calls.push("screen:" + s) };
    const root = openWarLobby(ui);
    expect(root.querySelectorAll(".wl-seats .lb-seat:not(.wl-add)")).toHaveLength(1);
    expect(root.querySelector('[data-act="wl-listen"]')).toBe(null); // الصوت للفريق فقط
    expect(root.querySelector('[data-act="wl-fdrop"]')).toBeTruthy(); // زر الأصدقاء دائمًا
    // النمط من اليمين: نافذة البطاقات ثم اختيار الكهف
    root.querySelector('[data-act="wl-modes"]').click();
    root.querySelector('[data-act="wl-pick"][data-mode="cave"]').click();
    expect(warLobbyMode(w)).toBe("cave");
    expect(root.querySelector(".wl-mode b").textContent).toBe("الكهف");
    root.querySelector('[data-act="wl-start"]').click();
    expect(calls).toEqual(["cave"]);
    expect(document.getElementById("war-lobby")).toBe(null);
  });

  it("الفريق: القائد يبدأ (ويُعلَن جاهزًا)، ومن انضم يرى «جاهز» ولا يختار النمط", () => {
    const w = new W();
    w._onPartyState("AB", ["me", "pal"], { pal: { w: "w5", s: 2 } }, { leader: "me", mode: "horde", ready: ["pal"], open: false });
    const root = openWarLobby({ world: w });
    expect(root.querySelectorAll(".wl-seats .lb-seat:not(.wl-add)")).toHaveLength(2);
    expect(root.querySelector('[data-act="wl-listen"]')).toBeTruthy();
    expect(detectVoiceContext()).not.toBe("game");
    const start = root.querySelector('[data-act="wl-start"]');
    expect(start.disabled).toBe(false);
    start.click();
    expect(w.sent.slice(-2)).toEqual([{ type: "party_ready", ready: true }, { type: "party_start_mode", mode: "horde" }]);

    w._onPartyState("AB", ["boss", "me"], {}, { leader: "boss", mode: "", ready: [], open: false });
    expect(root.querySelector('[data-act="wl-modes"]').disabled).toBe(true);
    const a = mainAction(w, true);
    expect(a.act).toBe("wl-ready");
    root.querySelector('[data-act="wl-ready"]').click();
    expect(w.sent.at(-1)).toEqual({ type: "party_ready", ready: true });
    closeWarLobby();
  });

  it("أكثر من 4: يظهر 4 فقط مع زر «تبديل»", () => {
    const w = new W();
    w.partyCode = "AB";
    w.partyMembers = ["a", "b", "c", "d", "e"];
    expect(visibleMembers(w, 0).list).toEqual(["a", "b", "c", "d"]);
    expect(visibleMembers(w, 1)).toMatchObject({ list: ["e"], page: 1, pages: 2 });
    expect(visibleMembers(w, 2).page).toBe(0);
    w._onPartyState("AB", w.partyMembers, {}, { leader: "a", mode: "horde", ready: [], open: false });
    const root = openWarLobby({ world: w });
    expect(root.querySelectorAll(".wl-seats .lb-seat:not(.wl-add)")).toHaveLength(4);
    root.querySelector('[data-act="wl-page"]').click();
    expect(root.querySelectorAll(".wl-seats .lb-seat:not(.wl-add)")).toHaveLength(1);
  });

  it("👥 زر الأصدقاء يفتح قائمة منسدلة: المتصلون مع «ادعُ» ثم غير المتصلين، والبحث يضيف صديقًا", () => {
    const w = new W();
    w._friends = { friends: [
      { username: "على", online: true, level: 7 },
      { username: "نائم", online: false, lastActive: Date.now() - 3 * 3600e3, level: 3 },
    ], incoming: [], outgoing: [], max: 100 };
    w.store.set("playerSearch", { q: "123", list: [{ username: "جديد", relation: "none", level: 2 }] });
    const root = openWarLobby({ world: w });
    expect(root.querySelector(".wl-fbadge").textContent).toBe("1");
    root.querySelector('[data-act="wl-fdrop"]').click();
    const drop = root.querySelector(".wl-fdrop");
    expect(drop).toBeTruthy();
    expect(drop.querySelectorAll(".wl-flist:not(.off) .wl-frow.is-on")).toHaveLength(1);
    expect(drop.querySelector(".wl-flist.off").textContent).toContain("نائم");
    expect(document.getElementById("party-overlay")).toBe(null); // بلا صفحة جانبية
    root.querySelector('[data-act="wl-finvite"]').click();
    expect(w.sent.at(-1)).toMatchObject({ type: "party_invite", to: "على" });
    // البحث داخل القائمة
    const inp = root.querySelector(".wl-fsearch-input");
    inp.value = "123";
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    root.querySelector(".wl-fsearch").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    w.store.set("playerSearch", { q: "123", list: [{ username: "جديد", relation: "none", level: 2 }] });
    root.querySelector('[data-act="wl-fadd"]').click();
    expect(w.sent.at(-1)).toMatchObject({ type: "friend_request" });
    // لمسة خارج القائمة تغلقها
    root.querySelector(".wl-stage").click();
    expect(root.querySelector(".wl-fdrop")).toBe(null);
    closeWarLobby();
  });
});

// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { createPartyMatch, partyMembers } from "../server/logic/partyMatch.js";
import { rememberMates, getRecentMates } from "../js/world-party.js";

describe("البحث السريع عن فريق", () => {
  it("لاعب واحد ينتظر، والثاني يكوّن الفريق ويُفرَغ الطابور", () => {
    const pm = createPartyMatch();
    expect(pm.enqueue("a", "horde")).toEqual({ ok: true, waiting: 1 });
    const r = pm.enqueue("b", "horde");
    expect(r.group).toEqual(["a", "b"]);
    expect(pm.waitingCount("horde")).toBe(0);
  });

  it("الأنماط منفصلة، والنمط غير الجماعي مرفوض", () => {
    const pm = createPartyMatch();
    pm.enqueue("a", "horde");
    expect(pm.enqueue("b", "extraction").group).toBeUndefined();
    expect(pm.enqueue("c", "cave").ok).toBe(false);
  });

  it("الإلغاء وغير المتصلين والانتهاء بعد دقيقة يخرجونه من الطابور", () => {
    let t = 0;
    const pm = createPartyMatch({ now: () => t });
    pm.enqueue("a", "horde");
    pm.cancel("a");
    expect(pm.enqueue("b", "horde").group).toBeUndefined();
    expect(pm.enqueue("c", "horde", (n) => n !== "b").group).toBeUndefined();
    t = 61000;
    expect(pm.enqueue("d", "horde").group).toBeUndefined();
  });

  it("الدعوات محدودة المعدل", () => {
    let t = 0;
    const pm = createPartyMatch({ now: () => t });
    expect(pm.canInvite("a")).toBe(true);
    expect(pm.canInvite("a")).toBe(false);
    t = 3500;
    expect(pm.canInvite("a")).toBe(true);
  });

  it("أعضاء الحزب لا يشملون المنقطعين", () => {
    const clients = new Map([
      ["a", { username: "a", partyCode: "X" }],
      ["b", { username: "b", partyCode: "X", _disconnectedAt: 1 }],
      ["c", { username: "c", partyCode: "Y" }],
    ]);
    expect(partyMembers(clients, "X")).toEqual(["a"]);
    expect(partyMembers(clients, null)).toEqual([]);
  });
});

describe("رفاق اللعب الأخيرون", () => {
  beforeEach(() => localStorage.clear());
  it("يحفظ الرفاق بلا اللاعب نفسه والأحدث أولًا بلا تكرار", () => {
    rememberMates(["me", "x", "y"], "me", 1);
    rememberMates(["me", "y"], "me", 2);
    expect(getRecentMates().map((m) => m.name)).toEqual(["y", "x"]);
  });
});

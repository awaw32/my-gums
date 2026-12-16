/**
 * 📡 حجم بث الخريطة المشتركة: القائمة الكاملة عند التغيّر فقط، wpos بمن تحرك لمن
 * يشاركه خريطته، والوحوش لمن في العالم المفتوح فقط، ورسالة الموضع الصاعدة مختصرة.
 */
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { NetworkSync } from "../js/network-sync.js";

const require = createRequire(import.meta.url);
const playerSync = require("../server/logic/playerSync.js");
const { wantsWorldMonsters } = require("../server/logic/monsterSync.js");

const entry = (username, x, extra = {}) => ({ username, mode: "campaign", x_position: x, y_position: 0, ct: x, pt: 0, hp: 100, army_power: 5000, kills: 0, cosmetics: null, ...extra });

describe("📦 playerSync", () => {
  it("قائمة كاملة عند الدخول وتغيّر المعلومات، وإلا من تحرك فقط", () => {
    const plan = playerSync.createPlayerBroadcaster({ fullEveryMs: 2000 });
    expect(plan([entry("a", 1), entry("b", 1)], 0).full).toBe(true);
    let r = plan([entry("a", 2), entry("b", 1)], 50);
    expect(r.full).toBe(false);
    expect([...r.moved]).toEqual(["a"]);
    r = plan([entry("a", 2), entry("b", 1, { kills: 1 })], 100);
    expect(r.full).toBe(true); // تغيّرت معلومة غير الموضع
    r = plan([entry("a", 2), entry("b", 1, { kills: 1 })], 150);
    expect(r.full).toBe(false);
    expect(r.moved.size).toBe(0);
    expect(plan([entry("a", 2)], 200).full).toBe(true); // خرج لاعب
    expect(plan([entry("a", 2)], 2300).full).toBe(true); // دوري للأمان
  });

  it("الصحة وحدها حركة لا هوية (لا قائمة كاملة مع كل ضربة)", () => {
    const plan = playerSync.createPlayerBroadcaster();
    plan([entry("a", 1)], 0);
    const r = plan([entry("a", 1, { hp: 50 })], 50);
    expect(r.full).toBe(false);
    expect(r.moved.has("a")).toBe(true);
  });

  it("wpos لكل مشاهد: نفس الخريطة فقط، والحشد لأعضاء الحزب فقط، ورسالة واحدة مشتركة", () => {
    const cA = { username: "a", mode: "campaign" };
    const cB = { username: "b", mode: "campaign" };
    const cCave = { username: "c", mode: "cave" };
    const h1 = { username: "h1", mode: "horde", partyCode: "P" };
    const h2 = { username: "h2", mode: "horde", partyCode: "P" };
    const h3 = { username: "h3", mode: "horde", partyCode: "Q" };
    const entries = [
      { ...entry("a", 5), _c: cA }, { ...entry("b", 6), _c: cB }, { ...entry("c", 7, { mode: "cave" }), _c: cCave },
      { ...entry("h1", 1, { mode: "horde" }), _c: h1 }, { ...entry("h2", 2, { mode: "horde" }), _c: h2 }, { ...entry("h3", 3, { mode: "horde" }), _c: h3 },
    ];
    const moved = new Set(["a", "b", "c", "h1", "h2", "h3"]);
    const out = playerSync.positionMessages([cA, cB, cCave, h1, h2, h3], entries, moved);
    expect(JSON.parse(out.get(cA)).p.map((r) => r[0])).toEqual(["b"]);
    expect(JSON.parse(out.get(cB)).p.map((r) => r[0])).toEqual(["a"]);
    expect(out.get(cCave)).toBe(null);
    expect(JSON.parse(out.get(h1)).p.map((r) => r[0])).toEqual(["h2"]);
    expect(out.get(h3)).toBe(null);
  });

  it("الوحوش لمن في العالم المفتوح والمتصل فقط", () => {
    expect(wantsWorldMonsters({ mode: "campaign" })).toBe(true);
    expect(wantsWorldMonsters({})).toBe(true);
    expect(wantsWorldMonsters({ mode: "cave" })).toBe(false);
    expect(wantsWorldMonsters({ mode: "campaign", _disconnectedAt: 1 })).toBe(false);
  });
});

describe("⬆️ رسالة الموضع الصاعدة", () => {
  it("تحمل ما يقرؤه الخادم فقط (بلا القوة والسلاح واللقب كل 50ms)", () => {
    // Node 20 بلا WebSocket عام (تستعمل الشيفرة WebSocket.OPEN فقط)
    if (typeof globalThis.WebSocket === "undefined") vi.stubGlobal("WebSocket", { OPEN: 1 });
    const sent = [];
    const ns = new NetworkSync("", "me");
    ns._ws = { readyState: 1, send: (d) => sent.push(JSON.parse(d)) };
    ns.world = {
      mode: "campaign", leader: { x: 10.04, y: 20, hp: 90.6, maxHp: 120 },
      sessionStats: { kills: 2, coinsEarned: 5 }, armyUnits: [{ hp: 1 }, { hp: 0 }],
      economy: { power: 9999 }, _equippedWeapon: "w1", _reputation: { getTitle: () => ({ name: "x", icon: "y" }) },
    };
    ns.sendWSUpdate();
    expect(sent[0]).toMatchObject({ type: "update", x_position: 10, y_position: 20, hp: 90, maxHp: 120, kills: 2, armyAlive: 1 });
    for (const k of ["army_power", "equippedWeapon", "repTitle", "knowledgeType", "weaponStarLevel"]) expect(sent[0]).not.toHaveProperty(k);
    expect(JSON.stringify(sent[0]).length).toBeLessThan(170);
  });
});

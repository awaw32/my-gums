import { describe, it, expect, vi } from "vitest";
import { raidCarryValue, raidSurroundings, onRaidResult, tickRaid, raidCardActions } from "../js/modes/raid-client.js";
import { RelicBag } from "../js/modes/relic-loot.js";

function makeMode() {
  const sent = [];
  const world = {
    leader: { x: 100, y: 100, hp: 50, maxHp: 200 },
    otherPlayers: new Map(),
    _raidAllies: new Set(["friend"]),
    _sendWS: (m) => sent.push(m),
    movePlayerTo: vi.fn(),
    worldFx: [],
  };
  const relics = new RelicBag(2);
  return { mode: { world, _carryingGold: 120, _relics: relics, _extractionActive: true }, sent };
}

describe("🏴 غارة الاستخراج (العميل)", () => {
  it("قيمة الحقيبة = الذهب المحمول + الآثار", () => {
    const { mode } = makeMode();
    mode._relics.items.push({ value: 80 });
    expect(raidCarryValue(mode)).toBe(200);
    expect(raidCarryValue(null)).toBe(0);
  });

  it("يميّز الحلفاء عن أقرب غريب", () => {
    const { mode } = makeMode();
    mode.world.otherPlayers.set("friend", { username: "friend", x: 110, y: 100 });
    mode.world.otherPlayers.set("enemy", { username: "enemy", x: 400, y: 100 });
    const s = raidSurroundings(mode.world);
    expect(s.allies).toBe(1);
    expect(s.strangers).toBe(1);
    expect(s.nearestStranger.username).toBe("enemy");
    expect(Math.round(s.nearestDist)).toBe(300);
  });

  it("الفوز يضع الغنيمة في خانة، والخسارة تُسقط القائد وتسجّل الخصم", () => {
    const { mode } = makeMode();
    onRaidResult(mode, { won: true, opponent: "enemy", loot: 350 });
    expect(mode._relics.items[0]).toMatchObject({ icon: "👜", value: 350 });
    onRaidResult(mode, { won: false, opponent: "enemy", loot: 470 });
    // الهزيمة تُسقط القائد فتنتهي الجولة بشاشة تذكر اسم الخصم
    expect(mode.world.leader.hp).toBe(0);
    expect(mode.world._lastHitBy).toMatchObject({ name: "enemy", isPlayer: true });
  });

  it("المطاردة ترسل الهجوم عند الاقتراب فقط", () => {
    const { mode, sent } = makeMode();
    mode.world.otherPlayers.set("enemy", { username: "enemy", x: 500, y: 100 });
    mode._raidChase = { name: "enemy", until: Date.now() + 5000 };
    tickRaid(mode);
    expect(sent.length).toBe(0);
    expect(mode.world.movePlayerTo).toHaveBeenCalled();
    mode.world.otherPlayers.get("enemy").x = 250;
    tickRaid(mode);
    expect(sent).toEqual([{ type: "raid_attack", target: "enemy" }]);
    expect(mode._raidChase).toBe(null);
  });
});

describe("🃏 أزرار الغارة داخل بطاقة اللاعب الموحّدة", () => {
  it("الغريب: «هاجم» يبدأ المطاردة، والحليف: أعطِ باندج بلا هجوم", () => {
    const { mode, sent } = makeMode();
    const stranger = { username: "x", x: 150, y: 100 };
    mode.world.otherPlayers.set("x", stranger);
    const acts = raidCardActions(mode, stranger);
    expect(acts.attack.label).toContain("هاجم");
    acts.attack.onClick();
    expect(sent.at(-1)).toEqual({ type: "raid_attack", target: "x" });
    const ally = raidCardActions(mode, { username: "friend", x: 110, y: 100 });
    expect(ally.attack).toBeNull();
    expect(ally.extra.map((a) => a.label).join(" ")).toContain("أعطِ");
    // الحليف الساقط: زر الإنعاش يضيفه نظام الفريق، لا الغارة
    expect(raidCardActions(mode, { username: "friend", x: 110, y: 100, downed: true }).extra).toHaveLength(0);
  });
});

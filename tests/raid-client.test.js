import { describe, it, expect, vi } from "vitest";
import { raidCarryValue, raidSurroundings, onRaidResult, tickRaid, interceptRaidDeath, tickDowned, onRaidRevived, onRaidDownAck } from "../js/modes/raid-client.js";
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

describe("💚 السقوط والإنعاش (العميل)", () => {
  it("مع حليف حاضر: الموت يصبح سقوطًا ويُبلَّغ الخادم", () => {
    const { mode, sent } = makeMode();
    mode.world.otherPlayers.set("friend", { username: "friend", x: 110, y: 100 });
    mode.world.leader.hp = 0;
    expect(interceptRaidDeath(mode)).toBe(true);
    expect(mode.world.leader.hp).toBe(1);
    expect(sent.at(-1)).toEqual({ type: "raid_down" });
    expect(tickDowned(mode)).toBe(true);
  });

  it("بلا حليف أو بقتل لاعب: موت عادي", () => {
    const { mode } = makeMode();
    expect(interceptRaidDeath(mode)).toBe(false);
    mode.world.otherPlayers.set("friend", { username: "friend", x: 110, y: 100 });
    mode.world._lastHitBy = { isPlayer: true };
    expect(interceptRaidDeath(mode)).toBe(false);
  });

  it("الإنعاش يعيد ثلث الدم، وانتهاء المهلة يعيد الموت", () => {
    const { mode } = makeMode();
    mode.world.otherPlayers.set("friend", { username: "friend", x: 110, y: 100 });
    interceptRaidDeath(mode);
    onRaidDownAck(mode, { ok: true, ms: 25000 });
    onRaidRevived(mode, { from: "friend", hpRatio: 0.35 });
    expect(mode._downed).toBeNull();
    expect(mode.world.leader.hp).toBe(70);

    interceptRaidDeath(mode);
    mode._downed.until = Date.now() - 1;
    tickDowned(mode);
    expect(mode.world.leader.hp).toBe(0);
    expect(interceptRaidDeath(mode)).toBe(false); // يمر للموت العادي
  });
});

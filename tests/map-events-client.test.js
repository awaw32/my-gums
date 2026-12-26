// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import {
  queueMonsterDamage, flushMonsterDamage, applyMonsterAttacks, applyServerChests,
  handleMapEventMessage, eventHudModel, installMapEvents, rewardText,
} from "../js/map-events.js";
import { animFrame, getPose, kickHit } from "../js/combat/entity-motion.js";
import { applyMonsterPositions, applyMonsterRoster } from "../js/monster-sync.js";

// 🗺️ العميل: الضرر يُرسل دفعات، هجمات الوحوش من الخادم، صناديق الخادم، لوحة الحدث

function world(extra = {}) {
  const sent = [];
  const w = {
    sent,
    netSync: { isConnected: true, username: "me" },
    _sendWS: (m) => sent.push(m),
    leader: { x: 100, y: 100, hp: 200, maxHp: 200, radius: 12 },
    armyUnits: [],
    monsters: [],
    otherPlayers: new Map(),
    worldFx: [],
    treasureChests: [],
    economy: { added: {}, addRaw(k, v) { this.added[k] = (this.added[k] || 0) + v; } },
    store: { last: null, set(k, v) { this.last = v; } },
    damageHero(d) { this.leader.hp -= d; },
    ...extra,
  };
  return w;
}

describe("⚔️ ضرر الوحوش دفعات للخادم", () => {
  it("يجمع ضربات الوحش نفسه ويرسلها رسالة واحدة", () => {
    const w = world();
    const m = { id: 3, _srv: true, alive: true, hp: 100 };
    queueMonsterDamage(w, m, 20);
    queueMonsterDamage(w, m, 15.4);
    expect(flushMonsterDamage(w, true)).toEqual({ type: "monster_dmg", h: [[3, 35]] });
    expect(flushMonsterDamage(w, true)).toBeNull();
  });

  it("وحوش الأنماط والقصة المحلية لا تُرسل", () => {
    const w = world({ _activeMode: { modeName: "horde" } });
    queueMonsterDamage(w, { id: 1, _srv: true }, 50);
    const w2 = world();
    queueMonsterDamage(w2, { id: 2, _local: true }, 50);
    expect(flushMonsterDamage(w, true)).toBeNull();
    expect(flushMonsterDamage(w2, true)).toBeNull();
  });

  it("صحة الخادم المشتركة تنزل عند الجميع، وضربتي الأخيرة لا يقفز شريطها للأعلى", () => {
    const w = world();
    applyMonsterRoster(w, [{ id: 1, enemyId: "desert_wolf", x: 10, y: 10, hp: 100, maxHp: 100, alive: true }], 0, 0);
    const m = w.monsters[0];
    applyMonsterPositions(w, [[1, 10, 10, 60, 1]], 0, 50);
    expect(m.hp).toBe(60); // ضرر لاعب آخر يظهر عندي
    m.hp = 40; m._selfHitAt = 100; // ضربتي لم تصل الخادم بعد
    applyMonsterPositions(w, [[1, 10, 10, 60, 1]], 0, 200);
    expect(m.hp).toBe(40);
    applyMonsterPositions(w, [[1, 10, 10, 60, 1]], 0, 2000);
    expect(m.hp).toBe(60); // الخادم المرجع بعد ذلك
  });
});

describe("🐺 هجمات الوحوش من الخادم", () => {
  it("الهجوم عليّ يصيب أقرب ما عندي (قائد أو جندي)", () => {
    const w = world();
    w.monsters.push({ id: 5, alive: true, x: 130, y: 100, name: "ذئب", radius: 14 });
    w.armyUnits.push({ x: 128, y: 100, hp: 40, role: "warrior" });
    expect(applyMonsterAttacks(w, [[5, 9, ["me"], "", 0]])).toBe(1);
    expect(w.armyUnits[0].hp).toBe(31);
    expect(w.leader.hp).toBe(200);
  });

  it("الضربة الأرضية للزعيم تصيب قائدي والجنود في مداها", () => {
    const w = world();
    w.monsters.push({ id: "b", isMapBoss: true, alive: true, x: 150, y: 100, radius: 40 });
    w.armyUnits.push({ x: 160, y: 100, hp: 100 }, { x: 900, y: 900, hp: 100 });
    applyMonsterAttacks(w, [["b", 30, ["me", "x"], "slam", 120]]);
    expect(w.leader.hp).toBe(170);
    expect(w.armyUnits.map((u) => u.hp)).toEqual([85, 100]);
    expect(w._slamRings).toHaveLength(1);
  });

  it("زعيم الخريطة له صورته، ويهوي بمطرقته مع كل ضربة أرضية حتى وهو يُضرب", () => {
    const w = world();
    applyMonsterRoster(w, [{ id: "mb", enemyId: "wadi_boss", isMapBoss: true, isBoss: true, alive: true, x: 150, y: 100, radius: 40, hp: 100, maxHp: 100 }]);
    const m = w.monsters.find((x) => x.id === "mb");
    expect(m.imageKey).toBe("map-boss");
    applyMonsterAttacks(w, [["mb", 30, ["x"], "slam", 120]]);
    expect(animFrame(m)).toBe(5);
    kickHit(m, 100, 100);
    expect(getPose(m, performance.now(), 40).flash).toBeLessThan(0.3);
    m._mo.atk = 0.5;
    expect(animFrame(m)).toBe(6);
  });

  it("هجوم على لاعب آخر لا يمسّني", () => {
    const w = world();
    w.monsters.push({ id: 5, alive: true, x: 130, y: 100 });
    w.otherPlayers.set("x", { x: 140, y: 100 });
    expect(applyMonsterAttacks(w, [[5, 9, ["x"], "", 0]])).toBe(0);
    expect(w.leader.hp).toBe(200);
  });
});

describe("🎁 صناديق الخادم", () => {
  it("تحل محل الصناديق المحلية، وتختفي عند الجميع حين يأخذها أحد", () => {
    const w = world({ treasureChests: [{ id: "local", x: 1, y: 1 }] });
    handleMapEventMessage(w, { type: "map_chests", list: [{ id: "mc1", x: 500, y: 500, tier: "rare" }, { id: "mc2", x: 800, y: 500, tier: "common" }] });
    expect(w.treasureChests.map((c) => c.id)).toEqual(["mc1", "mc2"]);
    expect(w.treasureChests[0]).toMatchObject({ _srv: true, tier: "rare" });
    handleMapEventMessage(w, { type: "map_chest_taken", id: "mc1" });
    expect(w.treasureChests.map((c) => c.id)).toEqual(["mc2"]);
  });

  it("الفتح طلب للخادم، والمكافأة تُضاف عند الرد فقط", () => {
    class WorldMap {}
    WorldMap.prototype.spawnTreasureChests = function () { this.treasureChests = [{ id: "offline" }]; };
    WorldMap.prototype.openTreasureChest = function () { this.localOpened = true; };
    WorldMap.prototype._drawTreasureChestEntity = function () {};
    installMapEvents(WorldMap);
    const w = Object.assign(new WorldMap(), world());
    applyServerChests(w, [{ id: "mc1", x: 100, y: 110, tier: "common" }]);
    w.openTreasureChest(0);
    expect(w.sent.at(-1)).toEqual({ type: "map_chest_open", id: "mc1" });
    w.openTreasureChest(0); // لا طلب مكرر أثناء الانتظار
    expect(w.sent.filter((m) => m.type === "map_chest_open")).toHaveLength(1);
    expect(w.economy.added.cash).toBeUndefined();
    handleMapEventMessage(w, { type: "map_chest_open_response", id: "mc1", ok: true, tier: "common", reward: { cash: 120, gold: 30, artifacts: 2 } });
    expect(w.economy.added).toMatchObject({ cash: 120, gold: 30, artifacts: 2 });
    expect(w.treasureChests).toHaveLength(0);
    expect(document.querySelector(".dk-loot-card")).toBeTruthy();
    // بعد العودة من نمط حرب: صناديق الخادم تعود لا صناديق محلية
    w.spawnTreasureChests();
    expect(w.treasureChests._srv).toBe(true);
  });
});

describe("🪧 لوحة الحدث", () => {
  it("الزعيم النشط أولًا ثم القافلة ثم موعد الزعيم", () => {
    const w = world();
    expect(eventHudModel(w)).toBeNull();
    handleMapEventMessage(w, { type: "map_boss", phase: "soon", at: 90000, x: 600, y: 600, name: "ذئب الواحة" });
    expect(eventHudModel(w, 0).title).toContain("1:30");
    handleMapEventMessage(w, { type: "caravan_state", active: true, id: "c", x: 120, y: 100, hp: 500, maxHp: 1000, escorts: 2, raiders: 1 });
    expect(eventHudModel(w, 0)).toMatchObject({ kind: "caravan", pct: 0.5 });
    handleMapEventMessage(w, { type: "map_boss", phase: "active", id: "b", x: 600, y: 600, hp: 250, maxHp: 1000, endsAt: 60000, name: "👹 ذئب", top: [{ n: "me", p: 40 }] });
    const m = eventHudModel(w, 0);
    expect(m).toMatchObject({ kind: "boss", pct: 0.25 });
    expect(m.line).toContain("40%");
  });

  it("جائزة الزعيم تُضاف وتظهر بطاقة", () => {
    const w = world();
    handleMapEventMessage(w, { type: "map_boss_reward", name: "👹 ذئب", reward: { gold: 900, gems: 20, scrolls: 2 }, share: 60, rank: 1, team: true });
    expect(w.economy.added).toMatchObject({ gold: 900, gems: 20, scrolls: 2 });
    expect(rewardText({ gold: 900, gems: 20 })).toBe("🪙 +900  💎 +20");
  });
});

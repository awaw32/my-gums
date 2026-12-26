import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import * as C from "../js/combat/weapon-ult.js";

const require = createRequire(import.meta.url);
const P = require("../server/logic/ultPvp.js");
const S = require("../server/logic/weaponUlt.js");
const { simulatePvPFull } = require("../server/logic/combatResolver.js");
const { createWorldHandler } = require("../server/network/worldHandler.js");

function duel(weaponId, stars, victims, extra = {}) {
  const c = { username: "a", x: 1000, y: 1000, mode: "extraction" };
  const got = [], own = [];
  const k = S.createUltCaster({ arenaOf: () => null, foesOf: () => victims, onHits: (_, m) => own.push(m), onPlayerHit: (v, _, m) => got.push([v.username, m.p]), ...extra });
  const run = (from = 0) => { k.cast(c, { weaponId, stars, heroDamage: 1e9 }, from); for (let t = from; t <= from + 4000; t += 50) k.step(t); };
  return { c, got, own, run };
}
const at = (username, x = 1030) => ({ username, x, y: 1000 });

describe("💥⚔️ الضربة القاضية على اللاعبين", () => {
  it("أرقام العميل مطابقة للخادم", () => {
    expect(C.ULT_PVP_SHARE).toEqual(P.ULT_PVP_SHARE);
    expect(C.ULT_PVP_FLOOR).toBe(P.ULT_PVP_FLOOR);
  });

  it("كل سلاح يأخذ النصيب نفسه عند النجمة نفسها مهما كانت قوة صاحبه", () => {
    for (const id of Object.keys(S.ULTS)) {
      for (const stars of [2, 5]) {
        const v = at("v"), e = duel(id, stars, [v]);
        e.run();
        expect(e.got.reduce((s, r) => s + r[1], 0), id).toBeCloseTo(P.ULT_PVP_SHARE[stars], 2);
        expect(P.woundMult(v, 1000)).toBeCloseTo(1 - P.ULT_PVP_SHARE[stars], 2);
      }
    }
  });

  it("من أصيب محمي من ضربة ثانية، والبعيد لا يصاب", () => {
    const v = at("v"), far = at("f", 1600);
    const first = duel("w3", 5, [v, far]), second = duel("w6", 5, [v]);
    first.run();
    second.run(1000);
    expect(first.got.map((r) => r[0])).toEqual(["v"]);
    expect(second.got).toHaveLength(0);
    second.c._ultAt = -1e9;
    second.run(P.ULT_PVP_GUARD_MS + 1000);
    expect(second.got).toHaveLength(1);
  });

  it("الجريح يدخل المعركة بصحة أقل، ثم يلتئم الجرح", () => {
    const p = { army_power: 10000, level: 10 };
    const full = simulatePvPFull({ ...p }, { ...p }).defenderHpStart;
    const hurt = { ...p, _ultWound: { share: 0.2, until: Date.now() + 5000 } };
    expect(simulatePvPFull({ ...p }, hurt).defenderHpStart / full).toBeCloseTo(0.8, 2);
    hurt._ultWound.until = Date.now() - 1;
    expect(simulatePvPFull({ ...p }, hurt).defenderHpStart).toBe(full);
  });

  it("العميل: ينقص الدم ولا يسقط، ومن بقي له القليل لا ينقص", () => {
    const w = { leader: { x: 0, y: 0, hp: 100, maxHp: 100 }, worldFx: [], otherPlayers: new Map() };
    const hit = { type: "weapon_ult_hurt", by: "b", w: "w3", p: 0.2, n: 0 };
    C.handleUltMessage(w, hit);
    expect(w.leader.hp).toBe(80);
    w.leader.hp = 15;
    C.handleUltMessage(w, hit);
    expect(w.leader.hp).toBe(10);
    w.leader.hp = 4;
    C.handleUltMessage(w, hit);
    expect(w.leader.hp).toBe(4);
  });
});

describe("💥⚔️ من تصيبه الضربة، عبر worldHandler", () => {
  function setup(mode, over = {}) {
    const worldClients = new Map();
    const player = (username) => ({ username, army_power: 5000, level: 20, equippedWeapon: "w3", weapons: [{ id: "w3", level: 5 }], ...over[username] });
    const memStore = new Map(["a", "b", "c"].map((n) => [n, player(n)]));
    const handle = createWorldHandler({
      worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} }, memStore,
      getDefaultPlayer: player, markDirty: () => {},
      computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
      computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
      claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
      computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
      applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null }, broadcastBus: null, brFill: 0,
    });
    const out = {};
    ["a", "b", "c"].forEach((username, i) => {
      const received = [];
      const ws = { readyState: 1, send: (m) => received.push(JSON.parse(m)), on: (ev, cb) => { if (ev === "message") ws._m = cb; }, close: () => {} };
      handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
      const send = (msg) => ws._m(Buffer.from(JSON.stringify(msg)));
      send({ type: "join", username, mode, x_position: 320, y_position: 300 });
      Object.assign(worldClients.get(username), { x: 320 + i * 20, y: 300, mode, protectedUntil: 0 });
      out[username] = { send, received, client: worldClients.get(username), hurt: () => received.filter((m) => m.type === "weapon_ult_hurt").length };
    });
    return { ...out, fire: (msg = {}) => { out.a.send({ type: "weapon_ult", ...msg }); handle._ultCaster.step(Date.now() + 1000); } };
  }

  it("العالم المفتوح: من يطارده وحده، لا من يقف بجانبه", () => {
    const none = setup("campaign");
    none.fire();
    expect([none.b.hurt(), none.c.hurt()]).toEqual([0, 0]);
    const e = setup("campaign");
    e.fire({ t: "b" });
    expect([e.b.hurt(), e.c.hurt()]).toEqual([1, 0]);
    expect(e.a.received.find((m) => m.type === "weapon_ult_hit").p).toEqual([["b", 0.2]]);
    expect(e.c.received.find((m) => m.type === "weapon_ult_seen").p).toEqual([["b", 0.2]]);
  });

  it("العالم المفتوح: المبتدئ والحليف محميان", () => {
    const e = setup("campaign", { b: { level: 1 } });
    e.fire({ t: "b" });
    expect(e.b.hurt()).toBe(0);
    const ally = setup("campaign", { a: { allianceId: "x" }, b: { allianceId: "x" } });
    ally.fire({ t: "b" });
    expect(ally.b.hurt()).toBe(0);
  });

  it("الغارة: الغرباء لا الحلفاء ولا المحمي", () => {
    const e = setup("extraction", { a: { allianceId: "x" }, b: { allianceId: "x" } });
    e.fire();
    expect([e.b.hurt(), e.c.hurt()]).toEqual([0, 1]);
    const p = setup("extraction");
    p.c.client.protectedUntil = Date.now() + 60000;
    p.fire();
    expect([p.b.hurt(), p.c.hurt()]).toEqual([1, 0]);
  });

  it("المعركة الملكية: كل حيّ في مباراتي، والحشد بلا أذى", () => {
    const e = setup("battle_royale");
    e.a.send({ type: "br_match_start", mapSize: 2000, matchDuration: 600 });
    e.c.send({ type: "br_player_eliminated", playerId: "c", by: "zone" });
    e.fire();
    expect([e.b.hurt(), e.c.hurt()]).toEqual([1, 0]);
    const h = setup("horde");
    h.fire();
    expect([h.b.hurt(), h.c.hurt()]).toEqual([0, 0]);
  });
});

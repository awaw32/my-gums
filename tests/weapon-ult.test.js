import { describe, it, expect } from "vitest";
import S from "../server/logic/weaponUlt.js";
import * as C from "../js/combat/weapon-ult.js";
import monsterCombat from "../server/logic/monsterCombat.js";
import { createWorldHandler } from "../server/network/worldHandler.js";
import { ULT_ART, ultArtStage, ultArtKeys } from "../js/combat/weapon-ult-fx.js";
import { existsSync } from "node:fs";

const mon = (id, x, y, extra = {}) => ({ id, x, y, hp: 1000, maxHp: 1000, radius: 12, alive: true, ...extra });

describe("💥 الضربة القاضية: القواعد", () => {
  it("أرقام العميل مطابقة للخادم", () => {
    expect(C.ULTS).toEqual(S.ULTS);
    for (const k of ["ULT_TIERS", "ULT_SQUASH", "ULT_EXECUTE_AT"]) expect(C[k]).toEqual(S[k]);
    for (const id of Object.keys(S.ULTS)) for (let s = 0; s <= 5; s++) expect(C.ultFor(id, s)).toEqual(S.ultFor(id, s));
    expect(Object.keys(C.ULT_INFO)).toEqual(Object.keys(S.ULTS));
    expect(C.CAST_GAP_MS).toBeGreaterThan(S.ULT_MIN_GAP_MS);
  });

  it("مغلقة قبل نجمة الفتح، وتكبر بعدها", () => {
    expect(S.ultFor("w1", 1)).toBeNull();
    expect(S.ultFor("w6", 1)).toBeNull();
    expect(S.ultFor("constructor", 5)).toBeNull();
    // كل سلاح يفتح عند نجمتين، وكل نجمة أكبر وأقوى مما قبلها حتى الماكس
    for (const id of Object.keys(S.ULTS)) {
      for (let s = 3; s <= 5; s++) {
        const a = S.ultFor(id, s - 1), b = S.ultFor(id, s);
        expect(b.radius).toBeGreaterThan(a.radius);
        expect(b.power).toBeGreaterThan(a.power);
      }
      expect(S.ultFor(id, 4).max).toBe(false);
      expect(S.ultFor(id, 5).max).toBe(true);
    }
  });

  it("أكبر دائرة تبقى داخل مدى الضرر المسموح على الخادم (260)", () => {
    for (const id of Object.keys(S.ULTS)) expect(S.ultFor(id, 5).radius).toBeLessThan(260);
  });
});

function caster(monsters) {
  const hits = [];
  const c = { username: "a", x: 1000, y: 1000 };
  const k = S.createUltCaster({
    arenaOf: () => ({ monsters, hit: (m, dmg, t) => { const before = m.hp; const killed = monsterCombat.applyDamage(m, "a", dmg, t); if (killed) m.alive = false; return { applied: before - m.hp, killed }; } }),
    onHits: (_c, msg) => hits.push(msg),
  });
  const run = (weaponId, stars, heroDamage = 100, ms = 4000) => {
    const r = k.cast(c, { weaponId, stars, heroDamage }, 0);
    for (let t = 0; t <= ms; t += 50) k.step(t);
    return r;
  };
  return { c, k, hits, run };
}

describe("💥 الضربة القاضية: التنفيذ على الخادم", () => {
  it("تصيب من داخل الدائرة فقط", () => {
    const near = mon(1, 1050, 1000), far = mon(2, 1300, 1000);
    const e = caster([near, far]);
    e.run("w1", 3);
    expect(near.hp).toBe(1000 - 3 * 90);
    expect(far.hp).toBe(1000);
  });

  it("الحرق يلاحق من أصابه الانفجار ولا يصيب من دخل بعده", () => {
    const burned = mon(1, 1050, 1000), late = mon(2, 1500, 1000);
    const e = caster([burned, late]);
    e.k.cast(e.c, { weaponId: "w5", stars: 3, heroDamage: 100 }, 0);
    e.k.step(500);
    burned.x = 1600; late.x = 1010;
    for (let t = 550; t < 4000; t += 50) e.k.step(t);
    expect(burned.hp).toBe(1000 - 160 - 4 * 40);
    expect(late.hp).toBe(1000);
  });

  it("الإجهاز يضاعف الضرر على من أوشك على السقوط", () => {
    const u = S.ultFor("w4", 3);
    expect(S.ultDamage(u, 1, 100, mon(1, 0, 0, { hp: 200 }))).toBe(2 * S.ultDamage(u, 1, 100, mon(1, 0, 0)));
  });

  it("الفأس تدفع وتثبّت الوحش العادي لا الزعيم", () => {
    const m = mon(1, 1050, 1000), boss = mon(2, 1050, 1010, { isBoss: true });
    const e = caster([m, boss]);
    e.k.cast(e.c, { weaponId: "w6", stars: 3, heroDamage: 100 }, 0);
    e.k.step(500);
    expect(m.x).toBeCloseTo(1110);
    expect(S.controlFactor(m, 600)).toBe(0);
    expect(S.controlFactor(m, 3000)).toBe(1);
    expect(boss.x).toBe(1050);
    expect(boss.hp).toBeLessThan(1000);
    expect(S.controlFactor(boss, 600)).toBe(1);
  });

  it("المثبَّت لا يهاجم ولا يتحرك", () => {
    const m = mon(1, 1000, 1000, { damage: 5, spawnX: 1000, spawnY: 1000, _stunUntil: 5000 });
    const p = [{ name: "a", x: 1010, y: 1000 }];
    expect(monsterCombat.stepWildMonster(m, p, 0.05, 1000, null)).toBeNull();
    expect(monsterCombat.stepWildMonster(m, p, 0.05, 6000, null)).toMatchObject({ tg: ["a"] });
  });

  it("الخصم الآلي لا يسقط من ضربة واحدة كاملة", () => {
    const r = mon(1, 1040, 1000, { tag: "rival" });
    caster([r]).run("w6", 5, 5000);
    expect(r.hp).toBe(550);
  });

  it("لا تُعاد قبل الفاصل، وتُلغى إن سقط صاحبها أو بدّل نمطه", () => {
    const m = mon(1, 1050, 1000);
    const e = caster([m]);
    expect(e.k.cast(e.c, { weaponId: "w1", stars: 2, heroDamage: 10 }, 0).ok).toBe(true);
    expect(e.k.cast(e.c, { weaponId: "w1", stars: 2, heroDamage: 10 }, 5000).reason).toBe("cooldown");
    e.c.mode = "horde";
    e.k.step(2000);
    expect(m.hp).toBe(1000);
    expect(e.k.active).toHaveLength(0);
  });
});

describe("💥 الضربة القاضية عبر worldHandler", () => {
  function setup(level) {
    const worldClients = new Map();
    const player = (username) => ({ username, army_power: 5000, level: 5, equippedWeapon: "w6", weapons: [{ id: "w6", level }] });
    const memStore = new Map([["a", player("a")], ["b", player("b")]]);
    const monsters = [mon(1, 300, 300, { hp: 1e6, maxHp: 1e6, enemyId: "x" })];
    const handle = createWorldHandler({
      worldMonsters: monsters, worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} }, memStore,
      getDefaultPlayer: player, markDirty: () => {},
      computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
      computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
      claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
      computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
      applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null }, broadcastBus: null,
    });
    const connect = (username) => {
      const received = [];
      const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), on: (ev, cb) => { if (ev === "message") ws._m = cb; }, close: () => {} };
      handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
      const send = (msg) => ws._m(Buffer.from(JSON.stringify(msg)));
      send({ type: "join", username, x_position: 320, y_position: 300 });
      Object.assign(worldClients.get(username), { x: 320, y: 300 });
      return { send, received };
    };
    return { handle, connect, monsters };
  }
  const of = (c, type) => c.received.filter((m) => m.type === type);

  it("الضرر من حفظ الخادم لا من الرسالة، ومن حوله يرى الهالة", () => {
    const { handle, connect, monsters } = setup(3);
    const a = connect("a"), b = connect("b");
    a.send({ type: "weapon_ult", dmg: 1e9, stars: 5, radius: 9999 });
    expect(of(b, "weapon_ult_fx")).toMatchObject([{ by: "a", w: "w6", s: 3 }]);
    handle._ultCaster.step(Date.now() + 1000);
    const [hit] = of(a, "weapon_ult_hit");
    expect(hit.h[0][0]).toBe(1);
    expect(monsters[0].hp).toBe(1e6 - hit.h[0][1]);
    expect(hit.h[0][1]).toBeLessThan(5000);
    // من حوله يرى أرقام القوة نفسها، بلا رسالة الاحتساب الخاصة بصاحبها
    expect(of(b, "weapon_ult_seen")).toMatchObject([{ by: "a", w: "w6", h: hit.h }]);
    expect(of(b, "weapon_ult_hit")).toHaveLength(0);
    a.send({ type: "weapon_ult" });
    expect(of(a, "weapon_ult_failed")).toMatchObject([{ reason: "cooldown" }]);
  });

  it("سلاح لم يبلغ نجمة الفتح يُرفض", () => {
    const { connect } = setup(1);
    const a = connect("a"), b = connect("b");
    a.send({ type: "weapon_ult" });
    expect(of(a, "weapon_ult_failed")).toMatchObject([{ reason: "locked" }]);
    expect(of(b, "weapon_ult_fx")).toHaveLength(0);
  });
});

describe("💥 الضربة القاضية: العميل", () => {
  function world(level = 3, extra = {}) {
    const w = {
      _equippedWeapon: "w3", army: { weapons: [{ id: "w3", level }], unitLevel: 1 }, economy: { level: 1, power: 100 },
      leader: { x: 500, y: 500, hp: 100, maxHp: 100 }, monsters: [], worldFx: [], sent: [], hurt: [], W: 2400, H: 2400,
      _activeMode: {}, netSync: { isConnected: false }, _sendWS(m) { this.sent.push(m); },
      damageMonster(m, d) { this.hurt.push([m.id, d]); }, ...extra,
    };
    return w;
  }

  it("تُشحن بالضرب، ولا تُشحن قبل فتحها", () => {
    const w = world(3), locked = world(1);
    for (let i = 0; i < 15; i++) { C.gainUltCharge(w, C.CHARGE_HIT); C.gainUltCharge(locked, C.CHARGE_HIT); }
    expect(w._ultCharge).toBe(100);
    expect(locked._ultCharge || 0).toBe(0);
    expect(C.ultBlock(w)).toBeNull();
    expect(C.ultBlock(locked)).toBe("locked");
  });

  it("كل ترقية تخبر اللاعب بما صارت إليه ضربته", () => {
    expect(C.ultUpgradeText("w2", 1)).toBe("");
    expect(C.ultUpgradeText("w2", 2)).toContain("فُتحت");
    expect(C.ultUpgradeText("w2", 4)).toContain("عنيفة");
    expect(C.ultUpgradeText("w2", 5)).toContain("ماكس");
  });

  it("ضربة لاعب آخر تُعرض أرقامها ولا تُحتسب لي", () => {
    const m = { id: 7, x: 520, y: 500, hp: 900, maxHp: 1000, alive: true, radius: 12, _srv: true };
    const w = world(3, { monsters: [m], otherPlayers: new Map([["b", { x: 510, y: 500 }]]), _creditServerKill: () => { throw new Error("لا احتساب"); } });
    C.handleUltMessage(w, { type: "weapon_ult_seen", by: "b", w: "w2", h: [[7, 321, 1]] });
    expect(w.worldFx.some((f) => f.text === "-321")).toBe(true);
    expect(m.hp).toBe(900);
  });

  it("الوحش المحلي يُضرب هنا، ووحش الخادم يُترك للخادم", () => {
    const w = world(3, { _ultCharge: 100, netSync: { isConnected: true }, _monInst: "extraction" });
    w.monsters = [mon("local", 540, 500, { _local: true }), mon("srv", 540, 510, { _srv: true, _inst: "extraction" })];
    expect(C.castWeaponUlt(w)).toBe(true);
    expect(w.sent).toEqual([{ type: "weapon_ult" }]);
    for (let i = 0; i < 40; i++) C.updateWeaponUlt(w, 0.05);
    expect(w.hurt.map((h) => h[0])).toEqual(["local"]);
    expect(w.monsters[0]._stunTimer).toBe(2);
    expect(C.castWeaponUlt(w)).toBe(false);
  });

  it("رفض الخادم يعيد الشحن", () => {
    const w = world(3, { _ultCharge: 100, netSync: { isConnected: true } });
    C.castWeaponUlt(w);
    C.handleUltMessage(w, { type: "weapon_ult_failed", reason: "safe_zone" });
    expect(C.ultBlock(w)).toBeNull();
    expect(w._ultFx).toHaveLength(0);
  });

  it("قتلة الخادم تُحتسب مرة واحدة", () => {
    let credited = 0;
    const w = world(3, { _creditServerKill: () => { credited++; } });
    w.monsters = [mon(7, 540, 500, { _srv: true, alive: false })];
    const msg = { type: "weapon_ult_hit", w: "w3", h: [[7, 50, 1]] };
    C.handleUltMessage(w, msg);
    C.handleUltMessage(w, msg);
    expect(credited).toBe(1);
  });
});

describe("🎨 لوحات الضربة القاضية", () => {
  it("هالة الماكس تُطلب عند 5 نجوم فقط، والسهام للقوس الطويل", () => {
    expect(ultArtKeys("w1", 4)).toEqual(["ult-w1"]);
    expect(ultArtKeys("w1", 5)).toEqual(["ult-w1", "ult-w1-max"]);
    expect(ultArtKeys("w2", 2)).toEqual(["ult-w2", "ult-arrows"]);
    expect(ultArtKeys("w9", 5)).toEqual([]);
  });

  it("لكل سلاح لوحة، وذروتها تبدأ قبل أول نبضة ضرر بقليل", () => {
    expect(Object.keys(ULT_ART)).toEqual(Object.keys(C.ULTS));
    for (const [id, art] of Object.entries(ULT_ART)) {
      for (const k of ultArtKeys(id, 5)) expect(existsSync(`assets/images/map/fx/${k}.webp`), k).toBe(true);
      const first = C.ULTS[id].pulses[0][0];
      expect(art.at[1]).toBeLessThanOrEqual(first);
      expect(first - art.at[1]).toBeLessThan(0.2);
      expect(ultArtStage(id, 0).i).toBe(0);
      expect(ultArtStage(id, first).i).toBe(1);
      expect(ultArtStage(id, 99).i).toBe(3);
    }
  });
});

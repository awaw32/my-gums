import { describe, it, expect } from "vitest";
import { createModeMonsters, extractionCount, modeMonsterHp, kindOf } from "../server/logic/modeMonsters.js";
import { createDamageLedger } from "../server/logic/monsterCombat.js";
import { createWorldHandler } from "../server/network/worldHandler.js";
import { hitBasis } from "../js/vitals.js";
import { applyMonsterRoster, applyMonsterPositions, applyModeKill, acceptsModeInstance, releaseModeMonsters } from "../js/monster-sync.js";
import { isServerMonster, flushMonsterDamage, queueMonsterDamage, applyMonsterAttacks, sendMonsterKilled } from "../js/map-events.js";

// ─────────────────────────── الخادم: النسخ ───────────────────────────

function fakeClient(username, mode, x = 1200, y = 1200, extra = {}) {
  const received = [];
  return { username, mode, x, y, received, ws: { readyState: 1, send: (m) => received.push(JSON.parse(m)) }, ...extra };
}

function env({ keyOf, hordeRoom } = {}) {
  const worldClients = new Map();
  let t = 10000;
  const kills = [];
  const ledger = createDamageLedger({ getCap: () => 100000, now: () => t });
  const mm = createModeMonsters({
    worldClients,
    keyOf: keyOf || ((c) => (c.mode === "extraction" ? "extraction" : null)),
    statsOf: () => ({ level: 10, dmg: 50 }),
    ledger,
    hordeRoom: hordeRoom || (() => null),
    onKill: (inst, m, by) => kills.push({ key: inst.key, id: m.id, by }),
    now: () => t,
  });
  const add = (c) => { worldClients.set(c.username, c); return c; };
  return { worldClients, mm, add, kills, tick: (ms = 50) => { t += ms; mm.step(ms / 1000, t); }, now: () => t };
}

const last = (c, type) => c.received.filter((m) => m.type === type).pop();

describe("🐺🤝 وحوش الأنماط المشتركة (الخادم)", () => {
  it("لاعبا غارة الذهب يستلمان القائمة نفسها بالأرقام والمواضع نفسها", () => {
    const e = env();
    const a = e.add(fakeClient("a", "extraction"));
    const b = e.add(fakeClient("b", "extraction", 600, 600));
    e.tick();
    const la = last(a, "mode_monsters");
    const lb = last(b, "mode_monsters");
    expect(la.k).toBe("extraction");
    expect(la.list.length).toBe(extractionCount(2));
    expect(lb.list).toEqual(la.list);
    // وحوش الغارة مسالمة: لا تهاجم من لم يقترب منها
    expect(la.list.every((m) => m.peaceful)).toBe(true);
  });

  it("ضرر أحدهما يُطرح من الصحة المشتركة ويصل للآخر، والقتل يُحسم مرة واحدة", () => {
    const e = env();
    const a = e.add(fakeClient("a", "extraction"));
    const b = e.add(fakeClient("b", "extraction"));
    e.tick();
    const inst = e.mm.instanceOf("a");
    const m = inst.monsters[0];
    a.x = m.x + 20; a.y = m.y;
    e.tick(700); // بعد مهلة الظهور
    const r = e.mm.hit(a, m.id, 10);
    expect(r.applied).toBe(10);
    e.tick();
    const rowB = last(b, "mode_mon_pos").p.find((row) => row[0] === m.id);
    expect(rowB[3]).toBe(m.maxHp - 10);
    e.mm.hit(a, m.id, m.hp);
    expect(m.alive).toBe(false);
    expect(e.kills).toEqual([{ key: "extraction", id: m.id, by: "a" }]);
    expect(last(b, "mode_mon_kill")).toMatchObject({ id: m.id, by: "a" });
    // لا قتل ثانٍ لوحش ميت
    expect(e.mm.hit(b, m.id, 50).applied).toBe(0);
  });

  it("الضرر من بعيد أو فوق دلو اللاعب لا يُقبل", () => {
    const e = env();
    const a = e.add(fakeClient("a", "extraction", 50, 50));
    e.tick(700);
    const m = e.mm.instanceOf("a").monsters.find((x) => Math.hypot(x.x - 50, x.y - 50) > 400);
    expect(e.mm.hit(a, m.id, 10).reason).toBe("too_far");
  });

  it("وحش الغارة يعود بعد موته في موضعه للجميع", () => {
    const e = env();
    const a = e.add(fakeClient("a", "extraction"));
    e.tick();
    e.tick(700);
    const m = e.mm.instanceOf("a").monsters[0];
    a.x = m.x; a.y = m.y;
    e.mm.hit(a, m.id, m.hp);
    expect(m.alive).toBe(false);
    for (let i = 0; i < 25 * 20; i++) e.tick();
    expect(m.alive).toBe(true);
    expect(m.hp).toBe(m.maxHp);
  });

  it("من خرج من النمط لا يستلم شيئًا، والنسخة الفارغة تُحذف بعد المهلة", () => {
    const e = env();
    const a = e.add(fakeClient("a", "extraction"));
    e.tick();
    a.mode = "campaign";
    a.received.length = 0;
    e.tick();
    expect(a.received.length).toBe(0);
    for (let i = 0; i < 25; i++) e.tick(1000);
    expect(e.mm.instances.size).toBe(0);
  });

  it("الوحش يهاجم من ضربه ويصل الهجوم لكل من في النسخة", () => {
    const e = env();
    const a = e.add(fakeClient("a", "extraction"));
    const b = e.add(fakeClient("b", "extraction"));
    e.tick(700);
    const m = e.mm.instanceOf("a").monsters[0];
    a.x = m.x + 25; a.y = m.y;
    e.mm.hit(a, m.id, 1);
    for (let i = 0; i < 40; i++) e.tick();
    const atk = b.received.filter((x) => x.type === "mode_mon_atk").flatMap((x) => x.a);
    expect(atk.some((row) => row[0] === m.id && row[2][0] === "a")).toBe(true);
  });

  it("الحشد التعاوني: موجة الفريق وحوش خادم واحدة، والزعيم وحش مشترك بصحة الغرفة", () => {
    const room = { code: "P1", phase: "fight", wave: 5, quota: 6, boss: { hp: 9000, maxHp: 9000 } };
    const e = env({
      keyOf: (c) => (c.mode === "horde" ? "horde:P1" : null),
      hordeRoom: (key) => (key === "horde:P1" ? room : null),
    });
    const a = e.add(fakeClient("a", "horde", 1000, 1000));
    const b = e.add(fakeClient("b", "horde", 1400, 1400));
    e.tick();
    const list = last(a, "mode_monsters").list;
    expect(list.length).toBe(7);
    expect(list.filter((m) => m.tag === "boss")).toHaveLength(1);
    expect(list.find((m) => m.tag === "boss").maxHp).toBe(9000);
    expect(last(b, "mode_monsters").list).toEqual(list);
    // موجة جديدة تستبدل الوحوش
    room.wave = 6; room.quota = 4; room.boss = null;
    e.tick();
    expect(e.mm.instanceOf("a").monsters.filter((m) => m.alive)).toHaveLength(4);
  });

  it("صحة وحش النمط لا تقل عن عدة ضربات من أقوى عضو", () => {
    expect(modeMonsterHp(10, 10, 100)).toBe(300);
    expect(modeMonsterHp(10, 10, 100, true)).toBe(2200);
    expect(kindOf("horde:ABC")).toBe("horde");
  });
});

// ─────────────────────────── worldHandler الحقيقي ───────────────────────────

function makeHandler() {
  const worldClients = new Map();
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} }, memStore: new Map(),
    getDefaultPlayer: (username) => ({ username, army_power: 5000, level: 5 }), markDirty: () => {},
    computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null }, broadcastBus: null,
  });
  const connect = (username, mode) => {
    const received = [];
    const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), on: (ev, cb) => { if (ev === "message") ws._m = cb; }, close: () => {} };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => ws._m(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username, mode, x_position: 1200, y_position: 1200 });
    return { ws, send, received };
  };
  return { handle, connect, worldClients };
}

describe("🐺🤝 وحوش الأنماط عبر worldHandler", () => {
  it("لاعبان في غارة الذهب يريان الوحوش نفسها، وضرب أحدهما يصل للآخر", () => {
    const { handle, connect, worldClients } = makeHandler();
    const a = connect("ra", "extraction");
    const b = connect("rb", "extraction");
    const mm = handle._modeMonsters;
    mm.step(0.05);
    const la = last(a, "mode_monsters");
    expect(la.list.length).toBeGreaterThan(0);
    expect(last(b, "mode_monsters").list.map((m) => m.id)).toEqual(la.list.map((m) => m.id));
    const m = mm.instanceOf("ra").monsters[0];
    m._spawnTime = 0;
    const ca = worldClients.get("ra");
    ca.x = m.x; ca.y = m.y;
    a.send({ type: "mode_mon_dmg", h: [[m.id, 5]] });
    expect(m.hp).toBe(m.maxHp - 5);
    a.send({ type: "mode_mon_killed", id: m.id });
    expect(m.alive).toBe(false);
    expect(last(b, "mode_mon_kill")).toMatchObject({ k: "extraction", id: m.id, by: "ra" });
  });

  it("الحشد التعاوني: القتل على الخادم يتقدم بموجة الفريق بلا أرقام من الجوال", () => {
    const { handle, connect } = makeHandler();
    const a = connect("ha", "horde");
    a.send({ type: "party_create" });
    const code = a.received.find((m) => m.type === "party_created").code;
    const b = connect("hb", "horde");
    b.send({ type: "party_join", partyCode: code });
    a.send({ type: "coop_horde_join" });
    b.send({ type: "coop_horde_join" });
    const mm = handle._modeMonsters;
    mm.step(0.05);
    const inst = mm.instanceOf("ha");
    expect(inst.key).toBe(`horde:${code}`);
    const room = handle._coopHorde.roomOf("ha");
    expect(inst.monsters.length).toBe(room.quota);
    // رقم القتلى من الجوال لم يعد يُقبل
    a.send({ type: "coop_horde_kill", n: 20 });
    expect(room.waveKills).toBe(0);
    const ca = { username: "ha", x: 0, y: 0 };
    for (const m of inst.monsters) {
      m._spawnTime = 0;
      m.hp = 1; // دلو الضرر الحقيقي للاعب ضعيف؛ نختبر حساب القتل لا الدلو
      ca.x = m.x; ca.y = m.y;
      mm.hit(ca, m.id, 1);
    }
    expect(room.waveKills).toBe(room.quota);
    expect(room.phase).toBe("rest");
  });

  it("لاعب الكهف والحشد الفردي لا يدخلان أي نسخة مشتركة", () => {
    const { handle, connect } = makeHandler();
    const a = connect("c1", "cave");
    const b = connect("h1", "horde");
    handle._modeMonsters.step(0.05);
    expect(a.received.some((m) => m.type === "mode_monsters")).toBe(false);
    expect(b.received.some((m) => m.type === "mode_monsters")).toBe(false);
  });

  it("معركة القصة وضع خاص: لا يُرى صاحبها على العالم المفتوح", () => {
    const { connect, worldClients } = makeHandler();
    const a = connect("st", "campaign");
    a.send({ type: "update", mode: "story", x_position: 1200, y_position: 1200 });
    expect(worldClients.get("st").mode).toBe("story");
  });
});

// ─────────────────────────── العميل ───────────────────────────

function fakeWorld(o = {}) {
  const sent = [];
  return {
    monsters: [], sent, mode: "extraction", _activeMode: {}, _activeModeName: "extraction",
    netSync: { isConnected: true, username: "me" }, leader: { x: 0, y: 0, hp: 1000, maxHp: 1000 }, armyUnits: [],
    _sendWS: (m) => sent.push(m), damageHero(d) { this.leader.hp -= d; }, ...o,
  };
}

const srvMon = (id, o = {}) => ({ id, enemyId: "desert_wolf", name: "ذئب", x: 10, y: 10, hp: 100, maxHp: 100, alive: true, ...o });

describe("🐺🤝 وحوش الأنماط المشتركة (العميل)", () => {
  it("يقبل النسخة التي هو فيها فقط", () => {
    const w = fakeWorld();
    expect(acceptsModeInstance(w, "extraction")).toBe(true);
    expect(acceptsModeInstance(w, "horde:X")).toBe(false);
    expect(acceptsModeInstance({ mode: "battle_royale" }, "br:1")).toBe(true);
    // قائمة العالم المفتوح لا تدخل النمط
    expect(applyMonsterRoster(w, [srvMon(1)], 0, 0)).toBe(false);
    expect(applyMonsterRoster(w, [srvMon("x1")], 0, 0, "extraction")).toBe(true);
    expect(w._monInst).toBe("extraction");
    expect(w.monsters[0]._srv && w.monsters[0]._inst).toBe("extraction");
  });

  it("القائمة تستبدل الوحوش المحلية، والمواضع تحدّث الصحة والموت", () => {
    const w = fakeWorld();
    w.monsters.push({ id: 3, alive: true, hp: 5 });
    applyMonsterRoster(w, [srvMon("x1"), srvMon("x2", { tag: "boss" })], 0, 0, "extraction");
    expect(w.monsters.map((m) => m.id)).toEqual(["x1", "x2"]);
    expect(w.monsters[1]._hordeBoss).toBe(true);
    applyMonsterPositions(w, [["x1", 12, 12, 40, 1], ["x2", 10, 10, 0, 0]], 0, 0, "extraction");
    expect(w.monsters[0].hp).toBe(40);
    expect(w.monsters[1].alive).toBe(false);
  });

  it("ضرري يُرسل كـ mode_mon_dmg، وموتي المحلي كـ mode_mon_killed", () => {
    const w = fakeWorld();
    applyMonsterRoster(w, [srvMon("x1")], 0, 0, "extraction");
    const m = w.monsters[0];
    expect(isServerMonster(w, m)).toBe(true);
    queueMonsterDamage(w, m, 30);
    expect(flushMonsterDamage(w, true)).toEqual({ type: "mode_mon_dmg", h: [["x1", 30]] });
    expect(sendMonsterKilled(w, m)).toBe(true);
    expect(w.sent.pop()).toEqual({ type: "mode_mon_killed", id: "x1" });
  });

  it("قتلة حسمها الخادم لي تُحتسب مرة واحدة، ولغيري لا تُحتسب لي", () => {
    let credited = 0;
    const w = fakeWorld({ _creditServerKill: () => credited++ });
    applyMonsterRoster(w, [srvMon("x1"), srvMon("x2")], 0, 0, "extraction");
    expect(applyModeKill(w, "extraction", "x1", "me")).toBe(true);
    expect(applyModeKill(w, "extraction", "x1", "me")).toBe(false);
    expect(applyModeKill(w, "extraction", "x2", "other")).toBe(false);
    expect(credited).toBe(1);
    expect(w.monsters.every((m) => !m.alive)).toBe(true);
  });

  it("ضربة وحش النمط محدودة بنسبة من صحة قائدي", () => {
    const w = fakeWorld();
    applyMonsterRoster(w, [srvMon("x1", { x: 0, y: 0 })], 0, 0, "extraction");
    applyMonsterAttacks(w, [["x1", 999999, ["me"]]], "extraction");
    const hit = Math.ceil(hitBasis(w) * 0.08);
    expect(hit).toBeLessThan(80); // من طوّر دمه يتحمل ضربات أكثر من غيره
    expect(w.leader.hp).toBe(1000 - hit);
    // هجمات نسخة أخرى أو هجمات العالم لا تُطبق هنا
    applyMonsterAttacks(w, [["x1", 50, ["me"]]], "horde:Z");
    applyMonsterAttacks(w, [["x1", 50, ["me"]]]);
    expect(w.leader.hp).toBe(1000 - hit);
  });

  it("تحرير الوحوش يعيدها محلية", () => {
    const w = fakeWorld();
    applyMonsterRoster(w, [srvMon("x1")], 0, 0, "extraction");
    releaseModeMonsters(w);
    expect(w.monsters[0]._srv).toBe(false);
    expect(w._monInst).toBe(null);
  });
});

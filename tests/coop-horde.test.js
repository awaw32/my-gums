import { describe, it, expect, vi } from "vitest";
import { createCoopHorde, waveQuota, bossHp, bossDpsCap, COOP_REST_MS, COOP_MAX_WAVE } from "../server/logic/coopHorde.js";
import { createWorldHandler } from "../server/network/worldHandler.js";
import { visibleFor } from "../server/logic/proximity.js";
import { onCoopState, interceptCoopDeath, onCoopKill, tickCoop, isCoop, coopHud } from "../js/modes/horde-coop.js";

vi.mock("../js/ui/mode-hud.js", () => ({ showModeBanner: () => {}, updateModeHud: () => {}, formatClock: () => "", drawPointer: () => {} }));

const client = (username, partyCode = "ABC123", power = 5000) => ({ username, partyCode, army_power: power });

describe("🌊🤝 غرفة الحشد التعاوني (الخادم)", () => {
  it("عضوا حزب يدخلان غرفة واحدة بموجة مشتركة وحصة لكل منهما", () => {
    let t = 1000;
    const co = createCoopHorde({ now: () => t });
    co.join(client("a"));
    const room = co.join(client("b"));
    expect(room.members.size).toBe(2);
    expect(room.wave).toBe(1);
    expect(room.quota).toBe(waveQuota(1, 2));
    expect(co.shareFor(room)).toBe(Math.ceil(waveQuota(1, 2) / 2));
    expect(co.join({ username: "solo" })).toBeNull(); // بلا حزب: حشد فردي
  });

  it("الموجة تنتهي فقط بقتلى الفريق كله، ثم استراحة ثم الموجة التالية", () => {
    let t = 1000;
    const co = createCoopHorde({ now: () => t });
    co.join(client("a"));
    const room = co.join(client("b"));
    const share = co.shareFor(room);
    // عضو واحد لا يستطيع إنهاء موجة الفريق وحده
    for (let i = 0; i < 20; i++) { co.reportKills("a", 4); t += 1000; }
    expect(room.waveKills).toBeLessThanOrEqual(share + 3);
    expect(room.phase).toBe("fight");
    for (let i = 0; i < 20; i++) { co.reportKills("b", 4); t += 1000; }
    expect(room.phase).toBe("rest");
    t += COOP_REST_MS + 1;
    co.tick();
    expect(room.wave).toBe(2);
    expect(room.phase).toBe("fight");
    expect(room.waveKills).toBe(0);
  });

  it("معدل القتلى محدود: دفعة أولى ثم 4 في الثانية", () => {
    let t = 5000;
    const co = createCoopHorde({ now: () => t });
    co.join(client("a"));
    const room = co.join(client("b"));
    room.quota = 200; // حصة كبيرة حتى يظهر حد المعدل وحده
    expect(co.reportKills("a", 20).accepted).toBe(10);
    expect(co.reportKills("a", 1).ok).toBe(false);
    t += 1000;
    expect(co.reportKills("a", 20).accepted).toBe(4);
  });

  it("زعيم الموجة: صحة مشتركة مضاعفة بالأعضاء، وضرر محدود لكل لاعب", () => {
    let t = 1000;
    const co = createCoopHorde({ now: () => t });
    co.join(client("a", "P", 1000));
    const room = co.join(client("b", "P", 1000));
    room.wave = 4; room.phase = "rest"; room.restUntil = t;
    co.tick();
    expect(room.wave).toBe(5);
    expect(room.boss.maxHp).toBe(bossHp(5, 2));
    const cap = bossDpsCap(1000);
    expect(co.hitBoss("a", 999999).applied).toBe(cap);
    expect(co.hitBoss("a", 10).ok).toBe(false); // تجاوز سقف الثانية
    // القتلى وحدها لا تنهي موجة الزعيم
    for (let i = 0; i < 30; i++) { co.reportKills("a", 4); co.reportKills("b", 4); t += 1000; }
    expect(room.phase).toBe("fight");
    while (room.boss.hp > 0) { co.hitBoss("a", cap); co.hitBoss("b", cap); t += 1000; }
    expect(room.phase).toBe("rest");
  });

  it("الساقط يعود في الموجة التالية، وسقوط الجميع ينهي الجولة", () => {
    let t = 1000;
    const co = createCoopHorde({ now: () => t });
    co.join(client("a"));
    const room = co.join(client("b"));
    co.markDown("a");
    expect(room.phase).toBe("fight");
    expect(co.reportKills("a", 1).reason).toBe("down");
    room.phase = "rest"; room.restUntil = t; co.tick();
    expect(room.members.get("a").down).toBe(false);
    co.markDown("a"); co.markDown("b");
    expect(room.phase).toBe("over");
    expect(room.won).toBe(false);
  });

  it("الموجة الأخيرة فوز للفريق، ومغادرة آخر عضو تحذف الغرفة", () => {
    const co = createCoopHorde({ now: () => 1000 });
    co.join(client("a"));
    const room = co.join(client("b"));
    room.wave = COOP_MAX_WAVE; room.quota = 1; room.boss = null;
    co.reportKills("a", 1);
    expect(room.phase).toBe("over");
    expect(room.won).toBe(true);
    co.leave("a"); co.leave("b");
    expect(co.rooms.size).toBe(0);
  });
});

describe("🌊🤝 رؤية رفاق الفريق في الحشد", () => {
  it("في الحشد لا يُرى إلا أعضاء الحزب", () => {
    const viewer = { username: "a", mode: "horde", partyCode: "P", x: 0, y: 0 };
    const mate = { username: "b", mode: "horde", partyCode: "P", x: 10, y: 10 };
    const stranger = { username: "c", mode: "horde", partyCode: "Q", x: 10, y: 10 };
    const entries = [mate, stranger].map((c) => ({ username: c.username, mode: c.mode, _c: c }));
    expect(visibleFor(viewer, entries).map((e) => e.username)).toEqual(["b"]);
  });
});

function makeEnv() {
  const worldClients = new Map();
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} }, memStore: new Map(),
    getDefaultPlayer: (username) => ({ username, army_power: 5000 }), markDirty: () => {},
    computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null }, broadcastBus: null,
  });
  const connect = (username, mode) => {
    const received = [];
    const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), on: (e, cb) => { if (e === "message") ws._m = cb; }, close: () => {} };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => ws._m(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username, mode });
    return { ws, send, received };
  };
  return { connect, worldClients };
}

describe("🌊🤝 رسائل الحشد التعاوني في worldHandler الحقيقي", () => {
  it("عضوا الحزب في الحشد يستلمان حالة غرفة مشتركة", () => {
    const { connect } = makeEnv();
    const a = connect("ha", "horde");
    a.send({ type: "party_create" });
    const code = a.received.find((m) => m.type === "party_created").code;
    const b = connect("hb", "horde");
    b.send({ type: "party_join", partyCode: code });
    a.send({ type: "coop_horde_join" });
    b.send({ type: "coop_horde_join" });
    const st = a.received.filter((m) => m.type === "coop_horde_state").pop();
    expect(st.members.map((m) => m.username).sort()).toEqual(["ha", "hb"]);
    expect(st.wave).toBe(1);
  });

  it("بلا حزب يرد الخادم بأن الحشد فردي", () => {
    const { connect } = makeEnv();
    const a = connect("solo1", "horde");
    a.send({ type: "coop_horde_join" });
    expect(a.received.some((m) => m.type === "coop_horde_solo")).toBe(true);
  });
});

function fakeMode() {
  const sent = [];
  const mode = {
    world: { username: "me", monsters: [], leader: { hp: 100, maxHp: 200 }, _sendWS: (m) => sent.push(m) },
    sent, _wave: 0, _waveKills: 0, _totalSpawned: 0, _hordeOver: false, _waveDelayTimer: 0,
    _coopPendingKills: 0, _coopKillT: 0, _coopBossT: 0,
    _spawnHordeMonster(id) { return { id, alive: true, hp: 10, _hordeMode: true }; },
    _spawnBoss(id) { const b = { id, alive: true, hp: 1, maxHp: 1, _hordeBoss: true, _hordeMode: true }; this._boss = b; return b; },
    onMonsterKilled() {},
    _endHorde(won) { this._hordeOver = true; this.endedWon = won; },
  };
  return mode;
}

const state = (o = {}) => ({ type: "coop_horde_state", wave: 1, phase: "fight", quota: 10, share: 5, waveKills: 0, boss: null,
  members: [{ username: "me", kills: 0, down: false }, { username: "friend", kills: 0, down: false }], ...o });

describe("🌊🤝 الحشد التعاوني (العميل)", () => {
  it("حالة الفريق تزيل وحوش الجولة الفردية (وحوش الفريق من الخادم) وتُظهر رفيقي", () => {
    const mode = fakeMode();
    mode.world.monsters.push({ id: "old", alive: true, _hordeMode: true });
    mode.world.monsters.push({ id: "h1", alive: true, _hordeMode: true, _srv: true, _inst: "horde:X" });
    onCoopState(mode, state());
    expect(isCoop(mode)).toBe(true);
    expect(mode.world.monsters.map((m) => m.id)).toEqual(["h1"]);
    expect([...mode.world._coopMates]).toEqual(["friend"]);
  });

  it("القتلى لا تُرسل من الجوال (الخادم يحسبها)، والسقوط يُبلغ الخادم ويعود بنصف الصحة", () => {
    const mode = fakeMode();
    onCoopState(mode, state());
    onCoopKill(mode, {}); onCoopKill(mode, {});
    tickCoop(mode, 0.6);
    expect(mode.sent.some((m) => m.type === "coop_horde_kill")).toBe(false);
    mode.world.leader.hp = 0;
    expect(interceptCoopDeath(mode)).toBe(true);
    expect(mode.sent.some((m) => m.type === "coop_horde_down")).toBe(true);
    expect(mode.world.leader.hp).toBe(1);
    onCoopState(mode, state({ wave: 2 }));
    expect(mode.world.leader.hp).toBe(100);
  });

  it("زعيم الفريق هو الوحش المشترك من الخادم، والواجهة تقرأ صحته منه", () => {
    const mode = fakeMode();
    onCoopState(mode, state({ wave: 5, boss: { hp: 5000, maxHp: 5000 } }));
    mode.world.monsters.push({ id: "b1", alive: true, hp: 4200, maxHp: 5000, _hordeBoss: true, _srv: true });
    tickCoop(mode, 0.3);
    expect(mode._boss.id).toBe("b1");
    expect(mode.sent.some((m) => m.type === "coop_horde_boss_hit")).toBe(false);
    expect(coopHud(mode).objective).toContain("84%");
  });

  it("إن غادر الرفاق تصبح وحوش الفريق محلية فلا تتجمد", () => {
    const mode = fakeMode();
    onCoopState(mode, state());
    mode.world._monInst = "horde:X";
    mode.world.monsters.push({ id: "h1", alive: true, _srv: true, _inst: "horde:X", _snaps: [{}] });
    onCoopState(mode, state({ members: [{ username: "me", kills: 0, down: false }] }));
    expect(mode.world.monsters[0]._srv).toBe(false);
    expect(mode.world._monInst).toBe(null);
  });

  it("نهاية الغرفة تنهي الجولة بالنتيجة نفسها لكل الفريق", () => {
    const mode = fakeMode();
    onCoopState(mode, state());
    onCoopState(mode, state({ phase: "over", won: true, wave: 20 }));
    expect(mode.endedWon).toBe(true);
  });
});

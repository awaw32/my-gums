import { describe, it, expect, vi, afterEach } from "vitest";
import * as srv from "../server/logic/mapCover.js";
import * as cli from "../js/map-cover.js";
import { ambushStrike, noteOutgoing } from "../js/map-scenery.js";
import { simulatePvPFull } from "../server/logic/combatResolver.js";
import { createWorldHandler } from "../server/network/worldHandler.js";
import { createModeMonsters } from "../server/logic/modeMonsters.js";
import { applyMonsterAttacks } from "../js/map-events.js";
import { STORM_SIGHT } from "../server/logic/worldClock.js";

// 🗡️ الكمين، 👹 الزئير الكاشف، ⏳ حد الاختباء، 🏜️ إخفاء البعيد في العاصفة

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const cover = (key, i = 0) => { const [k, x, y] = srv.MAP_COVERS[key][i]; return { x, y, r: srv.COVER_R[k] }; };
const hider = (key = "campaign", mode = key) => { const c = cover(key); return { username: "h", mode, x: c.x, y: c.y }; };

describe("⏳ حد مدة الاختباء", () => {
  it("ينكشف بعد 30ث، ولا تخفيه الشجيرة نفسها حتى يغادرها 20ث، وغيرها تخفيه", () => {
    const p = hider();
    srv.isHidden(p, 0);
    expect(srv.isHidden(p, 600)).toBe(true);
    expect(srv.isHidden(p, 30_500)).toBe(true);
    expect(srv.isHidden(p, 30_600)).toBe(false);
    expect(p._revealWhy).toBe("tired");
    for (let t = 31_000; t <= 90_000; t += 1000) expect(srv.isHidden(p, t)).toBe(false); // باقٍ فيها
    const other = cover("campaign", 1);
    p.x = other.x; p.y = other.y;
    srv.isHidden(p, 90_100);
    expect(srv.isHidden(p, 90_800)).toBe(true);
    const c = cover("campaign");
    p.x = c.x; p.y = c.y;
    srv.isHidden(p, 95_000);
    expect(srv.isHidden(p, 100_000)).toBe(false); // عاد قبل انتهاء الراحة
    srv.isHidden(p, 111_000);
    expect(srv.isHidden(p, 111_700)).toBe(true);
  });

  it("المتتبع المحلي يعطي نتيجة الخادم نفسها طوال الوقت", () => {
    const p = hider();
    const c = cover("campaign");
    const tr = cli.createHideTracker();
    for (let t = 0; t < 120_000; t += 100) {
      p.x = t > 50_000 && t < 80_000 ? c.x + 300 : c.x;
      if (t === 10_000) { srv.reveal(p, t); cli.revealHide(tr, t); }
      expect(cli.trackHide(tr, "campaign", p.x, p.y, t).hidden, `t=${t}`).toBe(srv.isHidden(p, t));
    }
  });
});

describe("🗡️ الكمين", () => {
  it("أول ضربة فقط، وتبقى مهلة قصيرة بعد الخروج من الشجيرة", () => {
    const p = hider();
    srv.isHidden(p, 0); srv.isHidden(p, 700);
    expect(srv.strike(p, 800)).toBe(true);
    expect(srv.strike(p, 900)).toBe(false);
    const q = hider();
    srv.isHidden(q, 0); srv.isHidden(q, 1000);
    q.x += 200;
    expect(srv.strike(q, 2400)).toBe(true);
    const late = hider();
    srv.isHidden(late, 0); srv.isHidden(late, 1000);
    late.x += 200;
    expect(srv.strike(late, 2600)).toBe(false);
  });

  it("من كشفه ضرر أو زئير لا يحصل على كمين", () => {
    const p = hider();
    srv.isHidden(p, 0); srv.isHidden(p, 700);
    srv.reveal(p, 750);
    expect(srv.strike(p, 800)).toBe(false);
  });

  it("يقلب معركة متكافئة لصالح المهاجم، ولا يهزم من هو أقوى بكثير", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.999); // بلا ضربات حرجة
    const a = { army_power: 5000, level: 10 }, b = { army_power: 5000, level: 10 };
    expect(simulatePvPFull(a, b).attackerWon).toBe(false);
    expect(simulatePvPFull(a, b, { openingMult: srv.AMBUSH_MULT }).attackerWon).toBe(true);
    expect(simulatePvPFull(a, { ...b, army_power: 20000 }, { openingMult: srv.AMBUSH_MULT }).attackerWon).toBe(false);
  });

  it("على الجوال: دفعة الضرر الأولى فقط، ووحش محلي يكشف البطل فورًا", () => {
    const tr = cli.createHideTracker();
    const world = () => ({ _scn: { key: "campaign", tracker: { ...tr, seenAt: 1000 } }, leader: { x: 0, y: 0 }, worldFx: [] });
    const w = world();
    expect(ambushStrike(w, true, 1100)).toBe(1.5);
    expect(ambushStrike(w, true, 1150)).toBe(1.5);
    noteOutgoing(w, { type: "monster_dmg" });
    expect(ambushStrike(w, true, 1200)).toBe(1);
    expect(w.worldFx).toHaveLength(1);
    const l = world();
    expect(ambushStrike(l, false, 1100)).toBe(1.5);
    expect(l._scn.tracker.blockUntil).toBe(1100 + cli.REVEAL_BLOCK_MS);
    expect(ambushStrike(l, false, 1300)).toBe(1);
  });
});

describe("👹 زئير الزعيم", () => {
  it("لا يزأر بلا مختبئ قريب؛ ثم إنذار ثانية فكشف كل من في مداه", () => {
    const p = hider();
    const far = { ...hider(), username: "far", ...cover("campaign", 10) };
    const boss = { id: "b", alive: true, isBoss: true, x: p.x + 200, y: p.y };
    const open = { username: "o", mode: "campaign", x: p.x + 250, y: p.y };
    srv.isHidden(p, 0); srv.isHidden(far, 0);
    expect(srv.bossRoar(boss, [open], 0)).toBe(null);
    expect(srv.bossRoar(boss, [open], 9000)).toBe(null);
    expect(srv.bossRoar(boss, [open, p, far], 9000)).toMatchObject({ id: "b", ab: "roar", r: srv.ROAR_R, tg: [] });
    expect(srv.isHidden(p, 9900)).toBe(true);
    expect(srv.bossRoar(boss, [open, p, far], 10_000)).toBe(null);
    expect(srv.isHidden(p, 10_000)).toBe(false);
    expect(p._revealWhy).toBe("roar");
    expect(srv.isHidden(far, 10_000)).toBe(true);
    srv.isHidden(p, 15_001);
    expect(srv.isHidden(p, 16_000)).toBe(true);
    expect(srv.bossRoar(boss, [p], 16_000)).toBe(null); // ينتظر 20ث بين زئيرين
    expect(srv.bossRoar(boss, [p], 30_000)).toBeTruthy();
  });

  it("زعيم الحشد التعاوني يزأر ويصل الحدث للجوال", () => {
    const c = cover("horde");
    const got = [];
    const cl = { username: "h", mode: "horde", x: c.x, y: c.y, ws: { readyState: 1, send: (m) => got.push(JSON.parse(m)) } };
    let t = 1000;
    const mm = createModeMonsters({
      worldClients: new Map([["h", cl]]), keyOf: () => "horde:P", statsOf: () => ({ level: 1, dmg: 10 }), ledger: { take: (_, d) => d },
      hordeRoom: () => ({ phase: "fight", wave: 5, quota: 0, boss: { hp: 500, maxHp: 500 } }), now: () => t,
    });
    for (let i = 0; i < 240; i++) {
      t += 50; mm.step(0.05, t);
      const b = mm.instances.get("horde:P").monsters[0];
      b.x = c.x + 300; b.y = c.y;
    }
    const row = got.filter((m) => m.type === "mode_mon_atk").flatMap((m) => m.a).find((a) => a[3] === "roar");
    expect(row?.[4]).toBe(srv.ROAR_R);
    expect(cl._revealWhy).toBe("roar");
    const w = { _monInst: "horde:P", _activeMode: {}, monsters: [{ id: row[0], alive: true, x: 5, y: 6 }], leader: { x: 0, y: 0 } };
    applyMonsterAttacks(w, [row], "horde:P");
    expect(w._roarRings).toEqual([{ x: 5, y: 6, r: srv.ROAR_R, t: 0 }]);
  });
});

// ── تكامل مع الخادم ──
function makeEnv({ storm = () => false, monsters = [] } = {}) {
  const worldClients = new Map();
  const cost = () => ({ cash: 0, gold: 0, hammers: 0 });
  const handle = createWorldHandler({
    worldMonsters: monsters, worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {}, isSandstormActive: storm },
    memStore: new Map(), getDefaultPlayer: (u) => ({ username: u, army_power: 5000 }), markDirty: () => {},
    computeArmyYardUpgradeCost: cost, computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: cost, computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [],
    applyResearchUpgrade: () => ({ ok: false }), warManager: { handleMessage: () => null },
    broadcastBus: null, deathManager: { isInSafeZone: () => false, getActiveCrates: () => [] },
  });
  const join = (username, x, y) => {
    const received = [];
    const ws = { readyState: 1, send: (m) => received.push(JSON.parse(m)), close: () => {} };
    ws.on = (ev, cb) => { if (ev === "message") ws._onMessage = cb; };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username, x_position: x, y_position: y });
    return { send, received };
  };
  return { worldClients, join };
}

describe("📡 الخادم", () => {
  it("يرسل ساعته عند الدخول، ويضاعف أول دفعة ضرر من الاختباء فقط", () => {
    vi.useFakeTimers();
    const c = cover("campaign");
    const mon = { id: "m1", enemyId: "x", name: "m", alive: true, hp: 5000, maxHp: 5000, x: c.x + 100, y: c.y, radius: 14, _spawnTime: 0 };
    const { join } = makeEnv({ monsters: [mon] });
    const h = join("h", c.x, c.y);
    expect(h.received.find((m) => m.type === "world_clock")?.now).toBe(Date.now());
    vi.advanceTimersByTime(900);
    h.send({ type: "monster_dmg", h: [["m1", 20]] });
    expect(mon.hp).toBe(4970);
    h.send({ type: "monster_dmg", h: [["m1", 20]] });
    expect(mon.hp).toBe(4950);
  });

  it("المختبئ الساكن يُبلَّغ بانكشافه بعد 30ث ويراه العدو، بلا أي حركة على الخريطة", () => {
    vi.useFakeTimers();
    const c = cover("campaign");
    const { join } = makeEnv();
    const h = join("h", c.x, c.y);
    const e = join("e", c.x + 300, c.y);
    const sees = () => e.received.filter((m) => m.type === "world_players").at(-1).list.some((p) => p.username === "h");
    vi.advanceTimersByTime(2000);
    expect(sees()).toBe(false);
    vi.advanceTimersByTime(29_500);
    expect(h.received.filter((m) => m.type === "cover_state").at(-1)).toMatchObject({ hidden: false, why: "tired" });
    expect(sees()).toBe(true);
  });

  it("معركة من الاختباء تصل للطرفين بعلامة كمين", () => {
    vi.useFakeTimers();
    const c = cover("campaign");
    const { join, worldClients } = makeEnv();
    const h = join("h", c.x, c.y);
    const e = join("e", c.x + 70, c.y);
    for (const cl of worldClients.values()) cl.level = 30;
    vi.advanceTimersByTime(900);
    h.send({ type: "pvp_attack", target: "e" });
    h.send({ type: "resolve_pvp", target: "e" });
    expect(e.received.find((m) => m.type === "pvp_notify")).toMatchObject({ attacker: "h", ambush: true });
    expect(h.received.find((m) => m.type === "pvp_result")).toMatchObject({ side: "attack", ambush: true });
    expect(e.received.find((m) => m.type === "pvp_result")).toMatchObject({ side: "defense", ambush: true });
  });

  it("في العاصفة: الغريب البعيد لا يصل، والرفيق يصل، ومن يقترب يظهر فورًا", () => {
    vi.useFakeTimers();
    let on = false;
    const { join, worldClients } = makeEnv({ storm: () => on });
    const v = join("v", 1000, 300);
    const far = join("far", 1000 + STORM_SIGHT + 30, 300);
    join("mate", 1900, 300);
    worldClients.get("v").partyCode = "P"; worldClients.get("mate").partyCode = "P";
    const seen = () => v.received.filter((m) => m.type === "world_players").at(-1).list.map((p) => p.username).sort();
    const move = (x) => far.send({ type: "update", mode: "campaign", x_position: x, y_position: 300 });
    vi.advanceTimersByTime(100);
    expect(seen()).toEqual(["far", "mate", "v"]);
    on = true;
    move(1000 + STORM_SIGHT + 28);
    vi.advanceTimersByTime(100);
    expect(seen()).toEqual(["mate", "v"]);
    vi.advanceTimersByTime(500);
    move(1000 + STORM_SIGHT - 10);
    vi.advanceTimersByTime(100);
    expect(seen()).toEqual(["far", "mate", "v"]);
    on = false;
    move(1000 + STORM_SIGHT + 20);
    vi.advanceTimersByTime(100);
    expect(seen()).toEqual(["far", "mate", "v"]);
  });
});

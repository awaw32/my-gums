import { describe, it, expect } from "vitest";
import { createWorldHandler } from "../server/network/worldHandler.js";
import { createPveModeRewards } from "../server/logic/pveModeRewards.js";
import { createMapChests } from "../server/logic/mapChests.js";
import { createMapBoss, bossHpFor, nextSpawnAt, WARNING_MS, LIFETIME_MS, DAILY_REWARDS } from "../server/logic/mapBoss.js";
import { createCaravanManager, ESCORT_MIN_MS } from "../server/logic/caravan-manager.js";
import { createCombatLoop } from "../server/logic/combatLoop.js";
import { makeSafeZone } from "../server/logic/safeZone.js";
import * as mc from "../server/logic/monsterCombat.js";
import { publicMonster } from "../server/logic/monsterSync.js";

// ⚔️ قتال وحوش العالم المفتوح على الخادم، زعيم الخريطة الجماعي، القافلة، والصناديق المشتركة

const SAFE = makeSafeZone(2400, 2400);

function fakeWs() {
  const received = [];
  return { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), close() {} };
}

function env({ players = {}, monsters = [], withChests = false } = {}) {
  const worldClients = new Map();
  const memStore = new Map(Object.entries(players));
  const getDefaultPlayer = (username) => ({ username, level: 1, army_power: 5000 });
  const markDirty = () => {};
  const noop = () => ({ cash: 0, gold: 0, hammers: 0 });
  const pveModeRewards = createPveModeRewards({ memStore, getDefaultPlayer, markDirty });
  const mapChests = withChests ? createMapChests({ safeZone: SAFE, rand: (() => { let i = 0; return () => ((i++ * 0.37) % 1); })() }) : null;
  mapChests?.init();
  const handle = createWorldHandler({
    worldMonsters: monsters, worldDrops: [], worldClients, combatSystem: { initWorldMonsters() {} }, memStore,
    getDefaultPlayer, markDirty, computeArmyYardUpgradeCost: noop, computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: noop, computeKnowledgeBonuses: () => ({}), claimReward: () => ({ ok: false }),
    applyWeaponUpgrade: () => ({ ok: false }), computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null },
    broadcastBus: null, deathManager: { isInSafeZone: (x, y) => Math.hypot(x - 1200, y - 1200) < 100, getActiveCrates: () => [] },
    pveModeRewards, mapChests,
  });
  function join(username, x, y) {
    const ws = fakeWs();
    ws.on = (ev, cb) => { if (ev === "message") ws._m = cb; };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" }, headers: {} });
    const send = (msg) => ws._m(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username, x_position: x, y_position: y });
    const c = worldClients.get(username);
    if (c) { c.x = x; c.y = y; c.mode = "campaign"; }
    return { ws, send, c };
  }
  return { worldClients, memStore, join, mapChests };
}

const wolf = (over = {}) => ({
  id: 7, enemyId: "desert_wolf", name: "ذئب", radius: 14, hp: 1000, maxHp: 1000, damage: 9,
  rewardMoney: 100, rewardGold: 40, x: 600, y: 600, spawnX: 600, spawnY: 600, alive: true, _spawnTime: 0, ...over,
});

describe("⚔️ دلو الضرر", () => {
  it("يقبل ضرر اللاعب الشريف ويقص الأرقام المعدّلة", () => {
    let t = 0;
    const ledger = mc.createDamageLedger({ getCap: () => 100, now: () => t });
    expect(ledger.take("a", 300)).toBe(300); // دلو ممتلئ عند أول ضربة (4 ث)
    expect(ledger.take("a", 999999)).toBe(100);
    expect(ledger.take("a", 50)).toBe(0);
    t += 1000;
    expect(ledger.take("a", 999999)).toBe(100);
    t += 60000;
    expect(ledger.take("a", 999999)).toBe(400); // لا يتجاوز سعة الدلو
  });

  it("السقف من إحصاءات الخادم: الأقوى سقفه أعلى", () => {
    const weak = mc.dpsCapFromStats({ totalDamage: 30, critMultiplier: 1.5, weaponDamage: 5 }, 3);
    const strong = mc.dpsCapFromStats({ totalDamage: 5000, critMultiplier: 2, weaponDamage: 200 }, 60);
    expect(strong).toBeGreaterThan(weak * 50);
  });
});

describe("⚔️ الصحة المشتركة عبر monster_dmg", () => {
  it("ضرر لاعب يُطرح من صحة الوحش على الخادم ويصل للجميع مع المواضع", () => {
    const mon = wolf({ hp: 20000, maxHp: 20000 });
    const e = env({ monsters: [mon], players: { a: { username: "a", level: 10, army_power: 20000 } } });
    const a = e.join("a", 620, 600);
    a.send({ type: "monster_dmg", h: [[7, 250]] });
    expect(mon.hp).toBe(19750);
    expect(publicMonster(mon).hp).toBe(19750);
  });

  it("رقم ضرر خيالي من جوال معدّل يُقص بسقف اللاعب", () => {
    const mon = wolf({ hp: 1e9, maxHp: 1e9 });
    const e = env({ monsters: [mon], players: { a: { username: "a", level: 1, army_power: 1000 } } });
    const a = e.join("a", 620, 600);
    a.send({ type: "monster_dmg", h: [[7, 1e8]] });
    const dealt = 1e9 - mon.hp;
    expect(dealt).toBeGreaterThan(0);
    expect(dealt).toBeLessThan(5000);
  });

  it("لا ضرر من الواحة ولا من بعيد", () => {
    const mon = wolf({ x: 1210, y: 1200, spawnX: 1210, spawnY: 1200 });
    const e = env({ monsters: [mon] });
    const a = e.join("a", 1200, 1200);
    a.send({ type: "monster_dmg", h: [[7, 100]] });
    expect(mon.hp).toBe(1000);
    const far = wolf({ id: 8 });
    const e2 = env({ monsters: [far] });
    const b = e2.join("b", 1500, 600);
    b.send({ type: "monster_dmg", h: [[8, 100]] });
    expect(far.hp).toBe(1000);
  });

  it("الغنيمة بنسبة الضرر: القاتل الأول يأخذ نصيبه والمساعد يأخذ نصيبه", () => {
    const mon = wolf({ hp: 1e5, maxHp: 1e5 });
    const lvl = { level: 10, army_power: 200000 };
    const e = env({ monsters: [mon], players: { a: { username: "a", ...lvl }, b: { username: "b", ...lvl } } });
    const a = e.join("a", 620, 600);
    const b = e.join("b", 580, 600);
    a.send({ type: "monster_dmg", h: [[7, 60000]] });
    b.send({ type: "monster_dmg", h: [[7, 40000]] });
    expect(mon.alive).toBe(false);
    const killed = b.ws.received.find((m) => m.type === "monster_killed");
    expect(killed.killedBy).toBe("a");
    expect(killed.share).toBe(60);
    const assist = b.ws.received.find((m) => m.type === "monster_assist");
    expect(assist.share).toBe(40);
    expect(assist.loot.cash).toBeGreaterThan(0);
    expect(a.ws.received.find((m) => m.type === "monster_assist")).toBeUndefined();
    // المجموع لا يتجاوز غنيمة القتل الواحد (اقتصاد محايد)
    expect(killed.loot.cash + assist.loot.cash).toBeLessThanOrEqual(Math.floor(100 * 1.2) + 1);
  });

  it("monster_killed لا يقتل وحشًا صحته أكبر من قدرة اللاعب، ويخبره أنه نجا", () => {
    const mon = wolf({ hp: 1e9, maxHp: 1e9 });
    const e = env({ monsters: [mon], players: { a: { username: "a", level: 1, army_power: 1000 } } });
    const a = e.join("a", 620, 600);
    a.send({ type: "monster_killed", id: 7 });
    expect(mon.alive).toBe(true);
    expect(a.ws.received.find((m) => m.type === "monster_hit")?.survived).toBe(true);
  });

  it("monster_killed يحسم القتل حين يكفي ضرر اللاعب", () => {
    const mon = wolf({ hp: 40 });
    const e = env({ monsters: [mon], players: { a: { username: "a", level: 5, army_power: 5000 } } });
    const a = e.join("a", 620, 600);
    a.send({ type: "monster_killed", id: 7 });
    expect(mon.alive).toBe(false);
    expect(a.ws.received.find((m) => m.type === "monster_killed")?.killedBy).toBe("a");
    expect(e.memStore.get("a").kills).toBe(1);
  });
});

describe("🐺 ذكاء الوحوش على الخادم", () => {
  it("يطارد أقرب لاعب متصل ويضربه، ولا يدخل الواحة", () => {
    const m = wolf({ x: 600, y: 600 });
    const players = [{ name: "a", x: 700, y: 600 }];
    let ev = null;
    for (let i = 0; i < 40 && !ev; i++) ev = mc.stepWildMonster(m, players, 0.1, 1000 + i * 100, SAFE, () => 0.5);
    expect(m.x).toBeGreaterThan(640);
    expect(ev).toEqual({ id: 7, tg: ["a"], dmg: 9 });
  });

  it("يترك اللاعب البعيد عن موطنه ويعود ويتعافى", () => {
    const m = wolf({ x: 1100, y: 600, hp: 200 });
    const players = [{ name: "a", x: 1150, y: 600 }];
    const ev = mc.stepWildMonster(m, players, 0.1, 0, SAFE, () => 0.5);
    expect(ev).toBeNull();
    expect(m.x).toBeLessThan(1100);
    expect(m.hp).toBeGreaterThan(200);
  });

  it("اللاعب داخل الواحة أو في نمط حرب ليس هدفًا", () => {
    const clients = new Map([
      ["in", { x: 1200, y: 1200, mode: "campaign" }],
      ["mode", { x: 600, y: 600, mode: "horde" }],
      ["out", { x: 600, y: 650, mode: "campaign" }],
    ]);
    expect(mc.eligiblePlayers(clients, SAFE).map((p) => p.name)).toEqual(["out"]);
  });

  it("دورة الخادم ترسل mon_atk لمن في مدى الوحش", () => {
    const ws = fakeWs();
    const worldClients = new Map([["a", { ws, x: 620, y: 600, mode: "campaign", level: 1 }]]);
    const worldMonsters = [wolf()];
    const loop = createCombatLoop({ TICK_MS: 50, worldMonsters, worldClients, SAFE_ZONE: SAFE, WORLD_W2: 2400, WORLD_H2: 2400, isOwner: false });
    let atk = null;
    for (let i = 0; i < 20 && !atk; i++) {
      loop.monsterStep(0.1, 1000 + i * 100);
      atk = ws.received.find((m) => m.type === "mon_atk");
    }
    expect(atk.a[0]).toEqual([7, 9, ["a"], "", 0]);
  });
});

describe("👹 زعيم الخريطة الجماعي", () => {
  function bossEnv(names = ["a", "b"], party = {}) {
    const out = [];
    const sent = {};
    const worldMonsters = [];
    const worldClients = new Map(names.map((n, i) => [n, { x: 600 + i * 10, y: 600, mode: "campaign", partyCode: party[n] || null }]));
    const memStore = new Map(names.map((n) => [n, { username: n, level: 20 }]));
    const boss = createMapBoss({
      worldMonsters, worldClients, memStore, markDirty() {}, safeZone: SAFE,
      dpsEstimate: () => 100, broadcast: (o) => out.push(o), sendTo: (n, o) => { (sent[n] = sent[n] || []).push(o); },
      rand: () => 0,
    });
    return { boss, out, sent, worldMonsters, worldClients, memStore };
  }

  it("لا يقدر أقوى لاعب وحده على إسقاطه قبل هروبه، وفريق من ثلاثة يقدر", () => {
    const hp = bossHpFor([100, 100, 100]);
    expect(hp / 100).toBeGreaterThan(LIFETIME_MS / 1000); // وحده
    expect(hp / 300).toBeLessThan(LIFETIME_MS / 1000 * 0.6); // ثلاثة
  });

  it("يُعلن قبل ظهوره ثم يظهر في الساحة ويضرب ضربة أرضية", () => {
    const e = bossEnv();
    const at = nextSpawnAt(0);
    e.boss.step(0.1, at - WARNING_MS);
    expect(e.out.at(-1)).toMatchObject({ type: "map_boss", phase: "soon", x: 600, y: 600, name: "زعيم الصحراء" });
    e.boss.step(0.1, at);
    const b = e.worldMonsters[0];
    expect(b).toMatchObject({ isMapBoss: true, isBoss: true, alive: true, maxHp: bossHpFor([100, 100]) });
    let slam = [];
    for (let i = 1; i <= 40 && !slam.length; i++) slam = e.boss.step(0.1, at + i * 100);
    expect(slam[0]).toMatchObject({ id: b.id, ab: "slam" });
    expect(slam[0].tg.sort()).toEqual(["a", "b"]);
  });

  it("الجائزة لمن ضرب 3% فأكثر، بمكافأة فريق، وحد يومي", () => {
    const e = bossEnv(["a", "b", "c"], { a: "P1", b: "P1" });
    const at = nextSpawnAt(0);
    e.boss.step(0, at - WARNING_MS);
    e.boss.step(0, at);
    const b = e.worldMonsters[0];
    mc.applyDamage(b, "a", b.maxHp * 0.6, at);
    mc.applyDamage(b, "b", b.maxHp * 0.39, at);
    mc.applyDamage(b, "c", b.maxHp * 0.01, at);
    const granted = e.boss.onKilled(b, at + 1000);
    expect(granted.map((g) => g.username)).toEqual(["a", "b"]);
    expect(granted[0].team).toBe(true);
    expect(e.memStore.get("a").gems).toBe(20); // 10 + 10 للأول
    expect(e.memStore.get("c").gems).toBeUndefined();
    expect(e.sent.a.at(-1)).toMatchObject({ type: "map_boss_reward", rank: 1, team: true });
    expect(e.worldMonsters).toHaveLength(0);
    expect(e.out.at(-1).phase).toBe("defeated");
    e.memStore.get("a").mapEvents.boss = DAILY_REWARDS;
    e.boss.forceSoon(at + 2000);
    e.boss.step(0, at + 2000 + WARNING_MS);
    const b2 = e.worldMonsters[0];
    mc.applyDamage(b2, "a", b2.maxHp, at + 3000);
    const g2 = e.boss.onKilled(b2, at + 3000 + WARNING_MS);
    expect(g2[0].capped).toBe(true);
  });

  it("يهرب بعد انتهاء وقته بلا جوائز", () => {
    const e = bossEnv();
    const at = nextSpawnAt(0);
    e.boss.step(0, at - WARNING_MS);
    e.boss.step(0, at);
    e.boss.step(0, at + LIFETIME_MS + 1);
    expect(e.worldMonsters).toHaveLength(0);
    expect(e.out.at(-1).phase).toBe("escaped");
  });

  it("لا يظهر حين لا يوجد أحد على الخريطة", () => {
    const e = bossEnv([]);
    const at = nextSpawnAt(0);
    e.boss.step(0, at - WARNING_MS);
    expect(e.boss.state.phase).toBe("idle");
  });
});

describe("🐫 القافلة: مرافقة وغزو", () => {
  function cvEnv() {
    const ws = { a: fakeWs(), b: fakeWs(), far: fakeWs() };
    const worldClients = new Map([
      ["a", { ws: ws.a, x: 0, y: 0, mode: "campaign", partyCode: "P" }],
      ["b", { ws: ws.b, x: 0, y: 0, mode: "campaign", partyCode: "P" }],
      ["far", { ws: ws.far, x: 2300, y: 2300, mode: "campaign" }],
    ]);
    const memStore = new Map([["a", { level: 10 }], ["b", { level: 10 }], ["far", { level: 10 }]]);
    const worldMonsters = [];
    const seq = [0, 0.1, 1, 0.9];
    let i = 0;
    const cm = createCaravanManager({ worldMonsters, worldClients, WORLD_W2: 2400, WORLD_H2: 2400, memStore, safeZone: SAFE, rand: () => seq[i++ % seq.length] });
    return { cm, ws, worldClients, memStore, worldMonsters };
  }
  const follow = (e) => { const cv = e.cm.getActiveCaravan(); for (const n of ["a", "b"]) { const c = e.worldClients.get(n); c.x = cv.x + 30; c.y = cv.y; } };

  it("المرافقون يأخذون الجائزة عند الوصول، بمكافأة الفريق، والبعيد لا يأخذ", () => {
    const e = cvEnv();
    let t = 1000;
    e.cm.spawnCaravan(t);
    const cv = e.cm.getActiveCaravan();
    // قطاع الطرق يُقتلون فورًا كي تصل القافلة
    while (e.cm.getActiveCaravan()) {
      follow(e);
      t += 100;
      e.cm.stepCaravanGuards(0.1, t);
      for (const m of e.worldMonsters) if (m.isRaider) m.alive = false;
      if (t > 1000 + 400000) break;
    }
    expect(t - 1000).toBeGreaterThan(ESCORT_MIN_MS);
    const reward = e.ws.a.received.find((m) => m.type === "caravan_reward");
    expect(reward).toMatchObject({ outcome: "arrived", team: true });
    expect(reward.reward.gold).toBeGreaterThan(0);
    expect(e.memStore.get("a").mapEvents.escort).toBe(1);
    expect(e.ws.far.received.find((m) => m.type === "caravan_reward")).toBeUndefined();
    expect(e.ws.far.received.find((m) => m.type === "caravan_despawn" && m.id === cv.id)?.reason).toBe("arrived");
  });

  it("قطاع الطرق يهاجمونها، وإن سقطت صحتها تضيع على الجميع", () => {
    const e = cvEnv();
    let t = 1000;
    e.cm.spawnCaravan(t);
    const id = e.cm.getActiveCaravan().id;
    while (e.cm.getActiveCaravan() && t < 1000 + 300000) { t += 100; e.cm.stepCaravanGuards(0.1, t); }
    expect(e.ws.a.received.some((m) => m.type === "caravan_raid")).toBe(true);
    expect(e.ws.a.received.find((m) => m.type === "caravan_despawn" && m.id === id)?.reason).toBe("lost");
    expect(e.ws.a.received.find((m) => m.type === "caravan_reward")).toBeUndefined();
    expect(e.worldMonsters).toHaveLength(0);
  });
});

describe("🎁 صناديق الخريطة المشتركة", () => {
  it("الخادم يضع الصناديق خارج الواحة ويرسلها عند الدخول", () => {
    const e = env({ withChests: true });
    const a = e.join("a", 500, 500);
    const list = a.ws.received.find((m) => m.type === "map_chests").list;
    expect(list.length).toBe(8);
    for (const c of list) expect(Math.abs(c.x - 1200) / 240 + Math.abs(c.y - 1200) / 132).toBeGreaterThan(1);
  });

  it("الفتح فقط بجوار صندوق قائم، وأول من يفتحه يأخذه ويختفي عند الجميع", () => {
    const e = env({ withChests: true, players: { a: { username: "a", level: 5 }, b: { username: "b", level: 5 } } });
    const chest = e.mapChests.list()[0];
    const a = e.join("a", chest.x + 10, chest.y);
    const b = e.join("b", 100, 100);
    b.send({ type: "map_chest_open", id: chest.id });
    expect(b.ws.received.find((m) => m.type === "map_chest_open_response")).toMatchObject({ ok: false, reason: "too_far" });
    a.send({ type: "map_chest_open", id: chest.id });
    const ok = a.ws.received.find((m) => m.type === "map_chest_open_response");
    expect(ok.ok).toBe(true);
    expect(ok.reward.cash).toBeGreaterThan(0);
    expect(b.ws.received.find((m) => m.type === "map_chest_taken")?.id).toBe(chest.id);
    a.send({ type: "map_chest_open", id: chest.id });
    expect(a.ws.received.filter((m) => m.type === "map_chest_open_response").at(-1)).toMatchObject({ ok: false, reason: "gone" });
  });

  it("صندوق «عالم» بلا صندوق حقيقي (chest_open القديم) مرفوض، والكهف يبقى كما هو", () => {
    const e = env({ withChests: true });
    const a = e.join("a", 500, 500);
    a.send({ type: "chest_open", context: "world", chestId: "x" });
    expect(a.ws.received.find((m) => m.type === "chest_open_response")).toMatchObject({ ok: false, reason: "use_map_chest" });
    a.send({ type: "chest_open", context: "cave", chestId: "y", depth: 1 });
    expect(a.ws.received.filter((m) => m.type === "chest_open_response").at(-1).ok).toBe(true);
  });

  it("يظهر صندوق بديل بعد 90 ثانية", () => {
    let t = 0;
    const mcx = createMapChests({ safeZone: SAFE, now: () => t });
    mcx.init();
    mcx.take(mcx.list()[0].id);
    expect(mcx.size).toBe(7);
    t += 89000;
    expect(mcx.step()).toHaveLength(0);
    t += 2000;
    expect(mcx.step()).toHaveLength(1);
    expect(mcx.size).toBe(8);
  });
});

import { describe, it, expect, vi, afterEach } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { createBrMatches, clampDuration, BR_MAX_DURATION_MS } = require("../server/logic/brMatch.js");
const { createWorldHandler } = require("../server/network/worldHandler.js");
const { createBattleRoyaleRewards } = require("../server/logic/battleRoyaleRewards.js");

describe("👑 مباراة المعركة الملكية على الخادم", () => {
  it("آخر حيّ هو الفائز، والقتلى تُحسب لمن أسقط خصمه", () => {
    const br = createBrMatches({ now: () => 1000 });
    br.start("m1", ["a", "b", "c"], 600);
    expect(br.eliminate("b", "a")).toMatchObject({ ok: true, killer: "a", ended: false });
    const r = br.eliminate("c", "zone");
    expect(r.ended).toBe(true);
    expect(r.match.winner).toBe("a");
    expect(br.killsOf("a")).toBe(1);
    expect(br.outcomeOf("a")).toBe("winner");
    expect(br.outcomeOf("b")).toBe("eliminated");
    // لا يسقط مرتين ولا يُحسب قتيل لساقط
    expect(br.eliminate("b", "a").ok).toBe(false);
  });

  it("المُخلي يخرج بمكافأته ولا يُحسب فائزًا، ومباراة الفرد لا تُحسم بالبقاء", () => {
    const br = createBrMatches({ now: () => 1000 });
    br.start("m1", ["a", "b"], 600);
    const r = br.extract("a");
    expect(r.ended).toBe(true);
    expect(r.match.winner).toBe("b");
    expect(br.outcomeOf("a")).toBe("extracted");
    const solo = createBrMatches({ now: () => 1000 });
    solo.start("s", ["x"], 600);
    expect(solo.matchOf("x").ended).toBe(false);
  });

  it("المبارزة: نفس المباراة، قريبان، وفاصل بين الهجمات", () => {
    let t = 1000;
    const br = createBrMatches({ now: () => t });
    br.start("m1", ["a", "b"], 600);
    br.start("m2", ["z", "y"], 600);
    expect(br.duelBlock("a", "z", 0, 0, 10, 10)).toBe("الخصم ليس في مباراتك");
    expect(br.duelBlock("a", "b", 0, 0, 900, 0)).toBe("اقترب أكثر من خصمك");
    expect(br.duelBlock("a", "b", 0, 0, 50, 0)).toBeNull();
    expect(br.duelBlock("a", "b", 0, 0, 50, 0)).toBe("انتظر قليلًا قبل الهجوم");
    t += 6000;
    expect(br.duelBlock("a", "b", 0, 0, 50, 0)).toBeNull();
  });

  it("انتهاء الوقت يحسم المباراة بلا فائز، والمدة محدودة", () => {
    let t = 1000;
    const br = createBrMatches({ now: () => t });
    br.start("m1", ["a", "b"], 60);
    t += 60_000 + 31_000;
    const ended = br.tick();
    expect(ended.map((m) => m.id)).toEqual(["m1"]);
    expect(br.matchOf("a").winner).toBeNull();
    expect(clampDuration(99999)).toBe(BR_MAX_DURATION_MS);
  });
});

function makeEnv() {
  const worldClients = new Map();
  const memStore = new Map();
  const getDefaultPlayer = (username) => ({ username, gems: 0, gold: 0, army_power: 5000 });
  const battleRoyaleRewards = createBattleRoyaleRewards({ memStore, getDefaultPlayer, markDirty: () => {} });
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} },
    memStore, getDefaultPlayer, markDirty: () => {},
    computeArmyYardUpgradeCost: () => ({}), computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: () => ({}), computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [], warManager: { handleMessage: () => null },
    broadcastBus: null, battleRoyaleRewards, brFill: 0,
  });
  function connect(username, power = 5000) {
    const received = [];
    const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), close: () => {} };
    ws.on = (ev, cb) => { if (ev === "message") ws._onMessage = cb; };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username, mode: "battle_royale", army_power: power, x_position: 1200, y_position: 1200 });
    received.length = 0;
    return { ws, send, received };
  }
  return { connect, worldClients, memStore };
}

describe("👑 ساحة المعركة الملكية على الجوال", () => {
  it("مربع الواحة الآمنة لا يمنع القتال فيها", async () => {
    const { WorldMap } = await import("../js/world.js");
    const w = { safeZone: { x: 1080, y: 1080, w: 240, h: 240 }, mode: "campaign" };
    const inside = () => WorldMap.prototype.isInSafeZone.call(w, 1200, 1200);
    expect(inside()).toBe(true);
    w.mode = "battle_royale";
    expect(inside()).toBe(false);
  });
});

describe("👑 المعركة الملكية عبر worldHandler الحقيقي", () => {
  afterEach(() => vi.useRealTimers());

  it("من سقط في مباراة يبدأ التي بعدها من جديد", () => {
    const env = makeEnv();
    const a = env.connect("bri");
    env.connect("brj");
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
    a.send({ type: "update", mode: "battle_royale", x_position: 1200, y_position: 1200, br_hp: 0, br_alive: false });
    a.send({ type: "br_player_eliminated", playerId: "bri", by: "zone" });
    a.received.length = 0;
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
    expect(a.received.find((m) => m.type === "br_match_start")?.alive).toBeGreaterThanOrEqual(1);
    expect(env.worldClients.get("bri").br_alive).toBe(true);
  });

  it("لا يستطيع لاعبٌ إعلان سقوط غيره ولا إعلان نهاية المباراة للجميع", () => {
    const env = makeEnv();
    const a = env.connect("bra");
    const b = env.connect("brb");
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
    b.received.length = 0;
    a.send({ type: "br_player_eliminated", playerId: "brb", by: "bra" });
    a.send({ type: "br_match_end", winner: "bra", kills: 9 });
    expect(b.received.some((m) => m.type === "br_player_eliminated" || m.type === "br_match_end" || m.type === "br_match_result")).toBe(false);
  });

  it("من يبدأ بعد غيره بثوانٍ ينضم لمباراته، ومن تأخر كثيرًا يبدأ مباراة جديدة", () => {
    vi.useFakeTimers();
    vi.setSystemTime(9_000_000);
    const env = makeEnv();
    const start = { type: "br_match_start", mapSize: 2000, matchDuration: 600 };
    const last = (p) => p.received.filter((m) => m.type === "br_match_start").at(-1);
    const a = env.connect("bri");
    a.send(start);
    vi.setSystemTime(9_000_000 + 8000);
    const b = env.connect("brj");
    b.send(start);
    expect(last(b).matchId).toBe(last(a).matchId);
    expect(last(b)).toMatchObject({ elapsed: 8, alive: 2, total: 2 });
    // متأخر: مباراة جديدة، ولا يُمسّ عدّاد من هم في الأولى
    vi.setSystemTime(9_000_000 + 40_000);
    a.received.length = 0;
    const c = env.connect("brk");
    c.send(start);
    expect(last(c).matchId).not.toBe(last(b).matchId);
    expect(a.received.some((m) => m.type === "br_match_start")).toBe(false);
  });

  it("من سقط لا يعود للمباراة نفسها، وفريق آخر لا يدخلها", () => {
    const br = createBrMatches({ now: () => 1000 });
    const m = br.start("m1", ["a", "b", "c"], 600);
    br.eliminate("b", "a");
    expect(br.openMatchFor("b", () => true)).toBeNull();
    expect(br.openMatchFor("x", () => false)).toBeNull();
    expect(br.openMatchFor("x", (u) => u === "a")).toBe(m);
  });

  it("سقوط الخصم الوحيد يعلن الفائز من الخادم لكل الأعضاء", () => {
    const env = makeEnv();
    const a = env.connect("brc");
    const b = env.connect("brd");
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
    b.send({ type: "br_player_eliminated", playerId: "brd", by: "zone" });
    const res = a.received.find((m) => m.type === "br_match_result");
    expect(res.winner).toBe("brc");
    expect(b.received.find((m) => m.type === "br_match_result").winner).toBe("brc");
  });

  it("الخادم يسجل الانتصار والقتلى في سجل اللاعب (لا يكتبها الحفظ)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(7_000_000);
    const env = makeEnv();
    env.memStore.set("brg", { username: "brg", brWins: 2, brKills: 5 });
    env.memStore.set("brh", { username: "brh", brWins: 0, brKills: 0 });
    const a = env.connect("brg", 900000);
    env.connect("brh", 1000);
    env.worldClients.get("brg").army_power = 900000;
    env.worldClients.get("brh").army_power = 500;
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
    a.send({ type: "resolve_pvp", target: "brh" });
    expect(env.memStore.get("brg")).toMatchObject({ brWins: 3, brKills: 6 });
    expect(env.memStore.get("brh")).toMatchObject({ brWins: 0, brKills: 0 });
  });

  it("المبارزة يحسمها الخادم، والقتيل يُحسب للفائز في المكافأة", () => {
    vi.useFakeTimers();
    vi.setSystemTime(5_000_000);
    const env = makeEnv();
    const a = env.connect("bre", 900000);
    const b = env.connect("brf", 1000);
    // القوة تأتي من الخادم (آخر حفظ موثوق) لا من رسالة اللاعب
    env.worldClients.get("bre").army_power = 900000;
    env.worldClients.get("brf").army_power = 500;
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
    a.send({ type: "resolve_pvp", target: "brf" });
    const duel = a.received.find((m) => m.type === "br_duel_result");
    expect(duel).toMatchObject({ ok: true, won: true });
    expect(b.received.find((m) => m.type === "br_player_eliminated")).toMatchObject({ playerId: "brf", by: "bre" });
    expect(a.received.find((m) => m.type === "br_match_result").winner).toBe("bre");
    vi.setSystemTime(5_000_000 + 60_000);
    a.send({ type: "br_claim_reward", gems: 9999, gold: 9999, kills: 15 });
    const claim = a.received.find((m) => m.type === "br_claim_reward_response");
    expect(claim).toMatchObject({ ok: true, grantedGems: 125, grantedGold: 130 });
    b.send({ type: "br_claim_reward", gems: 100, gold: 100, kills: 0 });
    expect(b.received.find((m) => m.type === "br_claim_reward_response")).toMatchObject({ ok: false, reason: "not_winner" });
  });
});

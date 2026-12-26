import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const { plausibleBrClaim, MIN_MATCH_AGE_MS } = require("../server/logic/battleRoyaleRewards.js");
const { createWorldHandler } = require("../server/network/worldHandler.js");
const { createBattleRoyaleRewards } = require("../server/logic/battleRoyaleRewards.js");

const T0 = 1_000_000_000;

describe("plausibleBrClaim", () => {
  it("يرفض المطالبة بلا مباراة بدأها الخادم", () => {
    expect(plausibleBrClaim({ matchStartedAt: undefined, requestedGems: 100 }).reason).toBe("no_active_match");
  });
  it("يرفض المباراة الأقصر من 30 ثانية", () => {
    const r = plausibleBrClaim({ matchStartedAt: T0, now: T0 + 5000, kills: 0, requestedGems: 50, requestedGold: 100 });
    expect(r.reason).toBe("match_too_short");
  });
  it("يرفض المطالبة بعد انتهاء صلاحية المباراة", () => {
    const r = plausibleBrClaim({ matchStartedAt: T0, now: T0 + 21 * 60 * 1000, kills: 0 });
    expect(r.reason).toBe("match_expired");
  });
  it("يحدّ القتلى بزمن المباراة (قتيل كل 5 ثوانٍ)", () => {
    // 40 ثانية → 8 قتلى كحد أقصى مهما ادّعى العميل
    const r = plausibleBrClaim({ matchStartedAt: T0, now: T0 + 40_000, kills: 20, requestedGems: 9999, requestedGold: 9999 });
    expect(r.ok).toBe(true);
    expect(r.allowedKills).toBe(8);
    expect(r.gems).toBe(100 + 8 * 25);
    expect(r.gold).toBe(100 + 8 * 30);
  });
  it("لا يقصّ مكافأة لاعب شريف (إخلاء بـ3 قتلى بعد 4 دقائق)", () => {
    const gems = 50 + 3 * 25;
    const gold = 100 + 3 * 30;
    const r = plausibleBrClaim({ matchStartedAt: T0, now: T0 + 240_000, kills: 3, requestedGems: gems, requestedGold: gold });
    expect(r).toMatchObject({ ok: true, gems, gold });
  });
  it("لا يقصّ مكافأة الفوز (معادلة 100+10ق / 50+5ق)", () => {
    const r = plausibleBrClaim({ matchStartedAt: T0, now: T0 + 300_000, kills: 5, requestedGems: 150, requestedGold: 75 });
    expect(r).toMatchObject({ ok: true, gems: 150, gold: 75 });
  });
  it("عميل قديم بلا kills: السقف بالزمن فقط", () => {
    const r = plausibleBrClaim({ matchStartedAt: T0, now: T0 + MIN_MATCH_AGE_MS, requestedGems: 9999, requestedGold: 0 });
    expect(r.allowedKills).toBe(6);
    expect(r.gems).toBe(100 + 6 * 25);
  });
});

function makeEnv() {
  const worldClients = new Map();
  const memStore = new Map();
  const getDefaultPlayer = (username) => ({ username, gems: 0, gold: 0, army_power: 5000 });
  const markDirty = () => {};
  const noopCost = () => ({ cash: 0, gold: 0, hammers: 0 });
  const battleRoyaleRewards = createBattleRoyaleRewards({ memStore, getDefaultPlayer, markDirty });
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} },
    memStore, getDefaultPlayer, markDirty,
    computeArmyYardUpgradeCost: noopCost, computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: noopCost, computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [],
    applyResearchUpgrade: () => ({ ok: false }), warManager: { handleMessage: () => null },
    broadcastBus: null, battleRoyaleRewards, brFill: 0,
  });
  function connect(username) {
    const received = [];
    const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), close: () => {} };
    ws.on = (ev, cb) => { if (ev === "message") ws._onMessage = cb; };
    handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
    const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
    send({ type: "join", username });
    received.length = 0;
    return { ws, send };
  }
  return { connect, memStore };
}

describe("br_claim_reward عبر worldHandler الحقيقي", () => {
  let env;
  beforeEach(() => { env = makeEnv(); });

  it("بداية مباراة من لاعب آخر في الساحة العامة لا تُصفّر توقيت مباراتك", () => {
    const a = env.connect("pub_a");
    const b = env.connect("pub_b");
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 60 });
    // b يبدأ مباراة بعد a مباشرة؛ مباراة a تبقى كما هي
    b.send({ type: "br_match_start", mapSize: 100, matchDuration: 60 });
    expect(b.ws.received.some((m) => m.type === "br_match_start")).toBe(true);
    a.send({ type: "br_claim_reward", gems: 50, gold: 100, kills: 0 });
    const res = a.ws.received.find((m) => m.type === "br_claim_reward_response");
    expect(res.reason).toBe("match_too_short");
  });

  it("يرفض المطالبة بلا بداية مباراة", () => {
    const a = env.connect("p_nomatch");
    a.send({ type: "br_claim_reward", gems: 500, gold: 500, kills: 10 });
    const res = a.ws.received.find((m) => m.type === "br_claim_reward_response");
    expect(res).toMatchObject({ ok: false, reason: "no_active_match" });
  });

  it("يرفض المطالبة فور بداية المباراة", () => {
    const a = env.connect("p_fast");
    a.send({ type: "br_match_start", mapSize: 100, matchDuration: 60 });
    a.send({ type: "br_claim_reward", gems: 550, gold: 700, kills: 20 });
    const res = a.ws.received.find((m) => m.type === "br_claim_reward_response");
    expect(res).toMatchObject({ ok: false, reason: "match_too_short" });
    expect(env.memStore.get("p_fast")?.gems || 0).toBe(0);
  });

  describe("بمرور الوقت", () => {
    beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(T0); });
    afterEach(() => { vi.useRealTimers(); });

    it("لا مكافأة لمن بقي حيًا دون فوز أو إخلاء", () => {
      const a = env.connect("p_alive");
      a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
      vi.setSystemTime(T0 + 60_000);
      a.send({ type: "br_claim_reward", gems: 500, gold: 500, kills: 0 });
      const res = a.ws.received.find((m) => m.type === "br_claim_reward_response");
      expect(res).toMatchObject({ ok: false, reason: "not_winner" });
    });

    it("يصرف مكافأة الإخلاء بقتلى الخادم لا بقتلى العميل، ومرة واحدة فقط", () => {
      const a = env.connect("p_ok");
      a.send({ type: "br_match_start", mapSize: 100, matchDuration: 600 });
      vi.setSystemTime(T0 + 60_000);
      a.send({ type: "br_match_end", reason: "extraction" });
      // العميل يدّعي 20 قتيلًا، والخادم لم يسجل أي مبارزة: تُحسب صفرًا
      a.send({ type: "br_claim_reward", gems: 9999, gold: 9999, kills: 20 });
      const res = a.ws.received.find((m) => m.type === "br_claim_reward_response");
      expect(res).toMatchObject({ ok: true, grantedGems: 100, grantedGold: 100, capped: true });

      vi.setSystemTime(T0 + 70_000);
      a.ws.received.length = 0;
      a.send({ type: "br_claim_reward", gems: 50, gold: 100, kills: 0 });
      const again = a.ws.received.find((m) => m.type === "br_claim_reward_response");
      expect(again).toMatchObject({ ok: false, reason: "no_active_match" });
    });
  });
});

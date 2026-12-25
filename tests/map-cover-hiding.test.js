import { describe, it, expect, vi, afterEach } from "vitest";
import * as srv from "../server/logic/mapCover.js";
import * as cli from "../js/map-cover.js";
import { MAP_OBSTACLES } from "../server/logic/mapObstacles.js";
import { pickTarget } from "../server/logic/monsterCombat.js";
import { createWorldHandler } from "../server/network/worldHandler.js";
import { SCENERY, PONDS } from "../js/map-scenery.js";
import { EXTRACTION_POINTS } from "../js/modes/extraction-mode.js";
import fs from "node:fs";

// 🌿 الاختباء بين الشجيرات: الخادم وحده يقرر، والمختبئ لا يصل موضعه للأعداء.

afterEach(() => vi.useRealTimers());

const firstCover = (key) => {
  const [k, x, y] = srv.MAP_COVERS[key][0];
  return { k, x, y, r: srv.COVER_R[k] };
};

describe("🗺️ أماكن الاختباء", () => {
  it("قائمة العميل مطابقة حرفيًا لقائمة الخادم", () => {
    expect(cli.MAP_COVERS).toEqual(srv.MAP_COVERS);
    expect(cli.COVER_R).toEqual(srv.COVER_R);
    for (const m of ["campaign", "extraction", "battle_royale", "horde", "cave", "story", "arena"]) {
      expect(cli.mapKeyForMode(m)).toBe(srv.mapKeyForMode(m));
    }
    expect(cli.HIDE_SETTLE_MS).toBe(srv.HIDE_SETTLE_MS);
    for (const k of ["REVEAL_BLOCK_MS", "CAMP_MS", "HIDE_MAX_MS", "COVER_REST_MS", "AMBUSH_MULT", "AMBUSH_GRACE_MS",
      "ROAR_R", "ROAR_FIRST_MS", "ROAR_EVERY_MS", "ROAR_WINDUP_MS"]) {
      expect(srv[k], k).toBeGreaterThan(0);
      expect(cli[k], k).toBe(srv[k]);
    }
  });

  it("كل خريطة فيها أماكن اختباء، والمعركة الملكية أكثرها", () => {
    for (const key of ["campaign", "extraction", "br", "horde", "cave"]) expect(srv.MAP_COVERS[key].length).toBeGreaterThan(5);
    expect(srv.MAP_COVERS.br.length).toBeGreaterThan(srv.MAP_COVERS.horde.length);
  });

  it("لا شجيرة داخل صخرة ولا داخل واحة الحصن ولا فوق نقطة تسليم الغارة", () => {
    for (const key of Object.keys(srv.MAP_COVERS)) {
      for (const [k, x, y] of srv.MAP_COVERS[key]) {
        for (const o of MAP_OBSTACLES) expect(Math.hypot(x - o.x, y - o.y)).toBeGreaterThan(o.r + srv.COVER_R[k]);
      }
    }
    for (const [, x, y] of srv.MAP_COVERS.campaign) expect(Math.hypot(x - 1200, y - 1200)).toBeGreaterThan(380);
    for (const [, x, y] of srv.MAP_COVERS.extraction) {
      for (const p of EXTRACTION_POINTS) expect(Math.hypot(x - p.x, y - p.y)).toBeGreaterThan(200);
    }
  });

  it("coverAt يجد الشجيرة من مركزها، ولا شيء خارجها", () => {
    const c = firstCover("campaign");
    expect(srv.coverAt("campaign", c.x, c.y)).toBe(0);
    expect(srv.coverAt("campaign", c.x + c.r + 2, c.y)).toBe(-1);
    expect(srv.coverAt("campaign", c.x, c.y + c.r * 0.8)).toBe(-1); // البيضاوي أقصر عموديًا
    expect(srv.coverAt(null, c.x, c.y)).toBe(-1);
  });

  it("صور النباتات والعناصر موجودة لكل ما تستخدمه الخرائط", () => {
    for (const k of Object.keys(srv.COVER_R)) expect(fs.existsSync(`assets/images/map/cover/${k}.webp`)).toBe(true);
    for (const key of Object.keys(SCENERY)) {
      for (const [k] of SCENERY[key]) expect(fs.existsSync(`assets/images/map/scenery/${k}.webp`), k).toBe(true);
    }
    for (const f of ["pond", "arena-seal", "deposit", "tunnel-hole"]) expect(fs.existsSync(`assets/images/map/scenery/${f}.webp`)).toBe(true);
    for (const f of ["hide-leaves", "hide-straw", "hide-sand", "env-torch", "env-brazier", "env-lava", "env-sparkle", "env-sandstorm"]) {
      expect(fs.existsSync(`assets/images/map/fx/${f}.webp`)).toBe(true);
    }
    expect(PONDS.campaign).toBeTruthy();
  });
});

describe("👁️ قواعد الاختباء", () => {
  const at = (c, extra = {}) => ({ username: "p" + Math.random(), mode: "campaign", x: c.x, y: c.y, ...extra });

  it("يختبئ بعد 0.6ث داخل الشجيرة، وينكشف بالهجوم ولا يختبئ 5ث", () => {
    const c = firstCover("campaign");
    const p = at(c);
    expect(srv.isHidden(p, 1000)).toBe(false);
    expect(srv.isHidden(p, 1500)).toBe(false);
    expect(srv.isHidden(p, 1700)).toBe(true);
    srv.reveal(p, 2000);
    expect(srv.isHidden(p, 2700)).toBe(false);
    expect(srv.isHidden(p, 6900)).toBe(false);
    expect(srv.isHidden(p, 7700)).toBe(true);
  });

  it("الخروج من الشجيرة أو السقوط أو وضع بلا اختباء = ظاهر", () => {
    const c = firstCover("campaign");
    const p = at(c);
    srv.isHidden(p, 0);
    expect(srv.isHidden(p, 1000)).toBe(true);
    p.x += 200;
    expect(srv.isHidden(p, 1100)).toBe(false);
    const q = at(c, { downedUntil: 99999 });
    srv.isHidden(q, 0);
    expect(srv.isHidden(q, 1000)).toBe(false);
    const s = at(c, { mode: "story" });
    srv.isHidden(s, 0);
    expect(srv.isHidden(s, 1000)).toBe(false);
  });

  it("العدو البعيد لا يرى المختبئ؛ رفيقه ومن يلامس الشجيرة ومن معه فيها يرونه", () => {
    const c = firstCover("campaign");
    const hider = at(c);
    srv.isHidden(hider, 0);
    const far = { mode: "campaign", x: c.x + 300, y: c.y };
    const touching = { mode: "campaign", x: c.x + c.r + 40, y: c.y };
    const inside = at(c);
    srv.hideState(inside, 0);
    expect(srv.canSee(far, hider, 1000)).toBe(false);
    expect(srv.canSee(far, hider, 1000, true)).toBe(true);
    expect(srv.canSee(touching, hider, 1000)).toBe(true);
    expect(srv.canSee(inside, hider, 1000)).toBe(true);
  });

  it("الوحش العادي لا يرى المختبئ؛ الزعيم يراه، ووحوش الحشد تشمّه بعد 8ث", () => {
    const c = firstCover("horde");
    const p = { mode: "horde", x: c.x, y: c.y };
    srv.isHidden(p, 0);
    const m = { x: c.x + 200, y: c.y };
    expect(srv.hiddenFromMonster(p, m, 1000, "horde")).toBe(true);
    expect(srv.hiddenFromMonster(p, { ...m, isBoss: true }, 1000, "horde")).toBe(false);
    expect(srv.hiddenFromMonster(p, { x: c.x + 30, y: c.y }, 1000, "horde")).toBe(false);
    expect(srv.hiddenFromMonster(p, m, 9000, "horde")).toBe(false);
  });

  it("pickTarget يتجاهل المختبئ ويختار غيره", () => {
    const m = { x: 500, y: 500, spawnX: 500, spawnY: 500 };
    const players = [
      { name: "hidden", x: 520, y: 500, hiddenFrom: () => true },
      { name: "open", x: 600, y: 500, hiddenFrom: () => false },
    ];
    expect(pickTarget(m, players, Date.now()).name).toBe("open");
    m._aggro = { username: "hidden", until: Date.now() + 5000 };
    expect(pickTarget(m, players, Date.now()).name).toBe("open");
  });

  it("حركة المختبئ تهز الشجيرة (مع حد للتكرار)، والتخييم الطويل يهزها وحده", () => {
    const c = firstCover("campaign");
    const p = at(c);
    srv.isHidden(p, 0);
    expect(srv.rustles([p], 1000)).toHaveLength(0);
    p.x += 10;
    expect(srv.rustles([p], 1100)).toHaveLength(1);
    p.x -= 10;
    expect(srv.rustles([p], 1300)).toHaveLength(0); // أقل من 0.7ث
    expect(srv.rustles([p], 22000)).toHaveLength(1); // تخييم
  });

  it("المتتبع المحلي يتبع القواعد نفسها", () => {
    const c = firstCover("extraction");
    const tr = cli.createHideTracker();
    cli.trackHide(tr, "extraction", c.x, c.y, 0);
    expect(cli.trackHide(tr, "extraction", c.x, c.y, 700).hidden).toBe(true);
    cli.revealHide(tr, 800);
    expect(cli.trackHide(tr, "extraction", c.x, c.y, 2000).hidden).toBe(false);
    expect(cli.trackHide(tr, "extraction", c.x, c.y, 5900).hidden).toBe(true);
  });
});

// ── تكامل مع بث الخادم ──
function makeEnv() {
  const worldClients = new Map();
  const memStore = new Map();
  const noopCost = () => ({ cash: 0, gold: 0, hammers: 0 });
  const handle = createWorldHandler({
    worldMonsters: [], worldDrops: [], worldClients, combatSystem: { initWorldMonsters: () => {} },
    memStore, getDefaultPlayer: (u) => ({ username: u, army_power: 5000 }), markDirty: () => {},
    computeArmyYardUpgradeCost: noopCost, computeArmyYardStats: () => ({ maxTroops: 8, hpBonus: 0 }),
    computeKnowledgeUpgradeCost: noopCost, computeKnowledgeBonuses: () => ({}),
    claimReward: () => ({ ok: false }), applyWeaponUpgrade: () => ({ ok: false }),
    computeWeaponDamageWithUpgrades: () => ({ weaponDamage: 0, critChance: 0, critMultiplier: 1 }),
    applyBuildingUpgrade: () => ({ ok: false }), BUILDING_DEFS: [],
    applyResearchUpgrade: () => ({ ok: false }), warManager: { handleMessage: () => null },
    broadcastBus: null, deathManager: { isInSafeZone: () => false, getActiveCrates: () => [] },
  });
  return { worldClients, handle };
}

function join(handle, username, x, y) {
  const received = [];
  const ws = { received, readyState: 1, send: (m) => received.push(JSON.parse(m)), close: () => {} };
  ws.on = (ev, cb) => { if (ev === "message") ws._onMessage = cb; };
  handle(ws, { socket: { remoteAddress: "127.0.0.1" } });
  const send = (msg) => ws._onMessage(Buffer.from(JSON.stringify(msg)));
  send({ type: "join", username, x_position: x, y_position: y });
  received.length = 0;
  return { ws, send, received };
}

describe("📡 البث يخفي المختبئ عن الأعداء فقط", () => {
  it("العدو البعيد لا يستلم المختبئ، ورفيقه يستلمه بعلامة hid، والمختبئ يعرف حالته", () => {
    vi.useFakeTimers();
    const c = firstCover("campaign");
    const { handle, worldClients } = makeEnv();
    const hider = join(handle, "hider", c.x, c.y);
    const enemy = join(handle, "enemy", c.x + 320, c.y);
    const mate = join(handle, "mate", c.x - 320, c.y);
    worldClients.get("hider").partyCode = "P1";
    worldClients.get("mate").partyCode = "P1";
    vi.advanceTimersByTime(60);
    expect(enemy.received.filter((m) => m.type === "world_players").at(-1).list.map((e) => e.username)).toContain("hider");
    vi.advanceTimersByTime(900);
    const seen = enemy.received.filter((m) => m.type === "world_players").at(-1).list.map((e) => e.username);
    expect(seen).not.toContain("hider");
    const mateRow = mate.received.filter((m) => m.type === "world_players").at(-1).list.find((e) => e.username === "hider");
    expect(mateRow?.hid).toBe(1);
    expect(hider.received.filter((m) => m.type === "cover_state").at(-1)).toMatchObject({ hidden: true });
  });

  it("الهجوم على مختبئ لا يُرى يُرفض", () => {
    vi.useFakeTimers();
    const c = firstCover("extraction");
    const { handle, worldClients } = makeEnv();
    const hider = join(handle, "h2", 400, 400);
    hider.send({ type: "update", mode: "extraction", x_position: c.x, y_position: c.y });
    const enemy = join(handle, "e2", 400, 400);
    enemy.send({ type: "update", mode: "extraction", x_position: c.x + 200, y_position: c.y });
    vi.advanceTimersByTime(900);
    expect(worldClients.get("h2").x).toBe(c.x);
    enemy.send({ type: "raid_attack", target: "h2" });
    expect(enemy.received.find((m) => m.type === "raid_attack_failed")?.reason).toBe("الخصم مختبئ");
  });
});

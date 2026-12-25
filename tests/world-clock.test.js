import { describe, it, expect, afterEach } from "vitest";
import * as srv from "../server/logic/worldClock.js";
import * as cli from "../js/world-clock.js";
import { SPAWN_OFFSET_MS, CYCLE_MS, LIFETIME_MS, WARNING_MS } from "../server/logic/mapBoss.js";
import { createCombatLoop } from "../server/logic/combatLoop.js";
import { stepWildMonster, AGGRO_RANGE } from "../server/logic/monsterCombat.js";
import { updateFootprints, MAX_PRINTS, PRINT_LIFE_S } from "../js/map-footprints.js";
import { stormOnMap } from "../js/world-storm.js";

// 🕰️ ساعة واحدة لكل اللاعبين: الليل والنهار والعاصفة

const BASE = 1_800_000_000_000 - (1_800_000_000_000 % (60 * 60 * 1000));
const STORM = BASE + srv.STORM_OFFSET_MS;

afterEach(() => cli.syncWorldClock(Date.now()));

describe("🕰️ ساعة العالم", () => {
  it("العميل والخادم يحسبان الساعة والعاصفة نفسها", () => {
    for (const k of ["DAY_MS", "STORM_EVERY_MS", "STORM_OFFSET_MS", "STORM_MS", "STORM_WARN_MS", "STORM_SIGHT"]) expect(cli[k], k).toBe(srv[k]);
    for (let t = BASE; t < BASE + 60 * 60 * 1000; t += 7919) {
      expect(cli.hourAt(t)).toBe(srv.hourAt(t));
      expect(cli.stormAt(t)).toEqual(srv.stormAt(t));
    }
  });

  it("جوال ساعته خاطئة يرى ساعة الخادم", () => {
    cli.syncWorldClock(BASE, 5_000);
    expect(cli.worldNow(6_000)).toBe(BASE + 1_000);
    cli.syncWorldClock("x", 1);
    expect(cli.worldNow(6_000)).toBe(BASE + 1_000);
  });

  it("إنذار ثم عاصفة 90ث ثم هدوء، وتشتد تدريجيًا", () => {
    expect(srv.stormAt(STORM - 16_000).phase).toBe("calm");
    expect(srv.stormAt(STORM - 15_000).phase).toBe("warning");
    expect(srv.stormAt(STORM)).toEqual({ phase: "active", startsAt: STORM, endsAt: STORM + 90_000 });
    expect(srv.stormAt(STORM + 90_000).phase).toBe("calm");
    expect(cli.stormStrength(STORM)).toBe(0);
    expect(cli.stormStrength(STORM + 30_000)).toBe(1);
    expect(cli.stormStrength(STORM + 89_000)).toBeCloseTo(0.2);
  });

  it("العاصفة لا تتزامن مع زعيم الخريطة", () => {
    for (let t = BASE; t < BASE + 60 * 60 * 1000; t += 1000) {
      const since = (t - SPAWN_OFFSET_MS + WARNING_MS) % CYCLE_MS;
      if (since < WARNING_MS + LIFETIME_MS) expect(srv.stormAt(t).phase).toBe("calm");
    }
  });

  it("لون الوقت ينتقل بنعومة بلا قفزات", () => {
    let prev = cli.timeTint(0)[3];
    for (let h = 0; h <= 24; h += 0.05) {
      const a = cli.timeTint(h)?.[3] ?? 0;
      expect(Math.abs(a - prev)).toBeLessThan(0.02);
      prev = a;
    }
    expect(cli.nightness(12)).toBe(0);
    expect(cli.nightness(0)).toBe(1);
  });
});

describe("🏜️ العاصفة على الخادم", () => {
  const client = (extra = {}) => { const got = []; return { got, mode: "campaign", x: 300, y: 300, ws: { readyState: 1, send: (m) => got.push(JSON.parse(m)) }, ...extra }; };

  it("تُعلن مرة عند كل مرحلة لمن في العالم المفتوح فقط", () => {
    const a = client(), cave = client({ mode: "cave" });
    const loop = createCombatLoop({ TICK_MS: 50, worldMonsters: [], worldClients: new Map([["a", a], ["c", cave]]), SAFE_ZONE: null, WORLD_W2: 2400, WORLD_H2: 2400, isOwner: false });
    for (const dt of [-60_000, -15_000, -5_000, 0, 1_000, 45_000]) loop.monsterStep(0.05, STORM + dt);
    expect(loop.isSandstormActive()).toBe(true);
    loop.monsterStep(0.05, STORM + 90_000);
    expect(loop.isSandstormActive()).toBe(false);
    const types = (c) => c.got.filter((m) => m.type.startsWith("sandstorm")).map((m) => m.type);
    expect(types(a)).toEqual(["sandstorm_warning", "sandstorm_start", "sandstorm_end"]);
    expect(types(cave)).toEqual([]);
  });

  it("الوحش يلاحظ من مسافة أقصر", () => {
    const mon = () => ({ id: 1, x: 500, y: 500, spawnX: 500, spawnY: 500, alive: true, hp: 10, maxHp: 10, damage: 1 });
    const p = [{ name: "a", x: 500 + AGGRO_RANGE - 10, y: 500 }];
    const calm = mon(), storm = mon();
    stepWildMonster(calm, p, 0.05, 1, null);
    stepWildMonster(storm, p, 0.05, 1, null, Math.random, AGGRO_RANGE * srv.STORM_AGGRO_MULT);
    expect(calm._target).toBe("a");
    expect(storm._target).toBe(null);
  });

  it("تُرسم في العالم المفتوح فقط", () => {
    const t = STORM + 30_000;
    expect(stormOnMap({ mode: "campaign" }, t)).toBe(1);
    expect(stormOnMap({ mode: "cave" }, t)).toBe(0);
    expect(stormOnMap({ mode: "campaign", _campaignMode: true }, t)).toBe(0);
  });
});

describe("👣 آثار الأقدام", () => {
  const world = (extra = {}) => ({ mode: "extraction", leader: { x: 0, y: 0 }, otherPlayers: new Map(), monsters: [], ...extra });

  it("خطوات متبادلة يمينًا ويسارًا ثم تختفي", () => {
    const w = world();
    for (let i = 0; i < 20; i++) { w.leader.x += 10; updateFootprints(w, 0.05); }
    expect(w._prints.length).toBeGreaterThan(5);
    expect(w._prints[0].y).not.toBe(w._prints[1].y);
    updateFootprints(w, PRINT_LIFE_S + 1);
    expect(w._prints).toHaveLength(0);
  });

  it("لا أثر لقفزة موضع، ولا في الكهف، ولا يتجاوز الحد", () => {
    const w = world();
    updateFootprints(w, 0.05);
    w.leader.x += 900;
    updateFootprints(w, 0.05);
    expect(w._prints).toHaveLength(0);
    for (let i = 0; i < 900; i++) { w.leader.x += 20; updateFootprints(w, 0.001); }
    expect(w._prints.length).toBeLessThanOrEqual(MAX_PRINTS);
    w.mode = "cave";
    updateFootprints(w, 0.05);
    expect(w._prints).toHaveLength(0);
  });
});

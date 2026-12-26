import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { THIEF_HITS, onThiefMessage, thiefHud } from "../js/map-thief.js";
import { onTreasureMessage, shownTreasure, treasureHud, piecesText } from "../js/map-treasure.js";
import { MAP_EVENT_TYPES, fitWorldMonster } from "../js/map-events.js";
const require = createRequire(import.meta.url);
const thiefSrv = require("../server/logic/mapThief.js");
const { createMapThief, potFor, LIFETIME_MS, DAILY_THIEVES } = thiefSrv;
const { createMapTreasure, treasureReward, PIECES, DAILY_PIECES, DIG_MS, HELP_SHARE } = require("../server/logic/mapTreasure.js");
const { applyDamage } = require("../server/logic/monsterCombat.js");
const { MAP_OBSTACLES, nearObstacle } = require("../server/logic/mapObstacles.js");
const { makeSafeZone, pointInSafeZone } = require("../server/logic/safeZone.js");
const { isEventMonster } = require("../server/logic/combatLoop.js");
const { publicMonster } = require("../server/logic/monsterSync.js");
const { SERVER_OWNED_SAVE_KEYS } = require("../server/routes/api.js");

const T0 = 1_800_000_000_000;
const ZONE = makeSafeZone(2400, 2400);
/** عشوائية ثابتة البذرة */
function rng(seed) { let s = seed; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }

function world(seed = 7, extra = {}) {
  const e = { t: T0, mons: [], clients: new Map(), store: new Map(), sent: [], casts: [], pieces: [] };
  e.add = (name, over = {}, data = {}) => {
    const c = { username: name, x: 1500, y: 1450, mode: "campaign", onMap: true, ...over };
    e.clients.set(name, c);
    e.store.set(name, { level: 10, gold: 0, ...data });
    return c;
  };
  const deps = { worldMonsters: e.mons, worldClients: e.clients, memStore: e.store, safeZone: ZONE, rand: rng(seed), sendTo: (n, m) => e.sent.push([n, m]), broadcast: (m) => e.casts.push(m), ...extra };
  e.thief = createMapThief({ ...deps, onCaught: (n) => e.pieces.push(n) });
  e.treasure = createMapTreasure({ ...deps });
  e.appear = () => { e.thief.step(0.05, e.t); e.thief.soon(e.t); e.thief.step(0.05, e.t); return e.thief.thief; };
  e.of = (n, type) => e.sent.filter(([a, m]) => a === n && m.type === type).map(([, m]) => m);
  return e;
}

describe("🏃 لص الذهب الهارب", () => {
  it("يظهر قرب لاعب على الخريطة فقط، ولا يزاحم الزعيم، ولا يحييه نظام الوحوش", () => {
    const e = world();
    expect(e.appear()).toBe(null);
    e.add("home", { onMap: false });
    expect(e.appear()).toBe(null);
    const c = e.add("a");
    const m = e.appear();
    expect(Math.hypot(m.x - c.x, m.y - c.y)).toBeLessThan(430);
    expect(isEventMonster(m)).toBe(true);
    expect(publicMonster(m).isThief).toBe(true);
    const busy = world(7, { isBusy: () => true });
    busy.add("a");
    expect(busy.appear()).toBe(null);
  });

  it("يهرب بلا دخول صخرة أو واحة أو خروج عن الخريطة، ثم يختفي بعد مهلته", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const e = world(seed);
      const c = e.add("a", { x: 400 + seed * 130, y: 1500 });
      const m = e.appear();
      expect(m).toBeTruthy();
      const end = e.t + LIFETIME_MS;
      while (e.t < end - 100) {
        e.t += 50;
        const d = Math.hypot(m.x - c.x, m.y - c.y) || 1;
        c.x += ((m.x - c.x) / d) * 7; c.y += ((m.y - c.y) / d) * 7;
        e.thief.step(0.05, e.t);
        if (nearObstacle(m.x, m.y, 20, MAP_OBSTACLES) || pointInSafeZone(ZONE, m.x, m.y) || m.x < 80 || m.y < 80 || m.x > 2320 || m.y > 2320) throw new Error(`خارج الأرض ${seed}: ${m.x},${m.y}`);
      }
      e.t = end + 50;
      e.thief.step(0.05, e.t);
      expect(e.thief.thief).toBe(null);
      expect(e.mons.length).toBe(0);
      expect(e.store.get("a").gold).toBe(0);
    }
  });

  it("من يطارده وحده بسرعة البطل يمسكه غالبًا قبل هروبه، لكن ليس فورًا", () => {
    let caught = 0;
    const times = [];
    for (let seed = 1; seed <= 20; seed++) {
      const e = world(seed);
      const c = e.add("a");
      const m = e.appear();
      m.hp = m.maxHp = THIEF_HITS;
      let cd = 0;
      const t0 = e.t;
      while (e.thief.thief && e.t - t0 < LIFETIME_MS + 200) {
        e.t += 50; cd -= 0.05;
        const d = Math.hypot(m.x - c.x, m.y - c.y);
        if (d > 30) { c.x += ((m.x - c.x) / d) * 7; c.y += ((m.y - c.y) / d) * 7; }
        else if (cd <= 0) { cd = 0.8; if (applyDamage(m, "a", 1, e.t)) { e.thief.onKilled(m, e.t); caught++; times.push((e.t - t0) / 1000); break; } }
        e.thief.step(0.05, e.t);
      }
    }
    console.info("caught", caught, "of 20, seconds", times.map(Math.round).join(","));
    expect(caught).toBeGreaterThanOrEqual(13);
    expect(Math.min(...times)).toBeGreaterThan(6);
  });

  it("كل ضربة تنثر ذهبًا، ومجموع ما يأخذه من أمسكه وحده = الكيس، وقطعة خريطة", () => {
    const e = world();
    e.add("a");
    const m = e.appear();
    applyDamage(m, "a", 50, e.t);
    e.thief.step(0.05, e.t += 50);
    const pot = potFor(10);
    expect(e.of("a", "thief_drop").length).toBe(1);
    expect(e.store.get("a").gold).toBe(Math.round(pot * 0.25));
    applyDamage(m, "a", 50, e.t);
    e.thief.onKilled(m, e.t);
    expect(Math.abs(e.store.get("a").gold - pot)).toBeLessThanOrEqual(2);
    expect(e.pieces).toEqual(["a"]);
    m.alive = false;
    expect(e.thief.onKilled(m, e.t)).toEqual([]); // لا يُدفع مرتين
    e.thief.step(0.05, e.t += 2000);
    expect(e.mons.length).toBe(0);
  });

  it("الفريق يقتسم الكيس بنسبة الضرر مع مكافأة، والحد اليومي يوقف الدفع", () => {
    const e = world();
    e.add("a", { partyCode: "X" });
    e.add("b", { partyCode: "X" }, { mapEvents: { day: Math.floor(T0 / 86400000), boss: 0, escort: 0, thief: DAILY_THIEVES } });
    const m = e.appear();
    applyDamage(m, "a", 50, e.t);
    applyDamage(m, "b", 50, e.t);
    e.thief.onKilled(m, e.t);
    expect(e.of("a", "thief_reward")[0].team).toBe(true);
    expect(e.store.get("a").gold).toBeGreaterThan(potFor(10) * 0.5);
    expect(e.store.get("b").gold).toBe(0);
    expect(e.of("b", "thief_capped").length).toBe(1);
    expect(e.store.get("a").mapEvents.thief).toBe(1);
  });

  it("العميل: صحته مطابقة للخادم، والذهب يصل الرصيد مرة، واللوحة تتبعه", () => {
    expect(THIEF_HITS).toBe(thiefSrv.THIEF_HITS);
    for (const t of ["map_thief", "thief_drop", "treasure_dig"]) expect(MAP_EVENT_TYPES.has(t)).toBe(true);
    const got = [];
    const w = { leader: { x: 0, y: 0 }, monsters: [], drops: [], economy: { addRaw: (k, v) => got.push([k, v]) }, createDrop(x, y, c, g) { this.drops.push({ x, y, gold: g }); } };
    onThiefMessage(w, { type: "map_thief", phase: "active", id: "t", x: 500, y: 0, left: 30000, born: true });
    expect(thiefHud(w).kind).toBe("thief");
    onThiefMessage(w, { type: "thief_drop", x: 1, y: 1, gold: 30 });
    expect(got).toEqual([["gold", 30]]);
    expect(w.drops[0].credited).toBe(true);
    onThiefMessage(w, { type: "map_thief", phase: "escaped" });
    expect(thiefHud(w)).toBe(null);
    expect(typeof fitWorldMonster).toBe("function");
  });
});

describe("🗺️ خريطة الكنز", () => {
  function dig(e, sec) { for (let i = 0; i < sec * 2; i++) e.treasure.step(e.t += 500); }
  function full(e, n) { for (let i = 0; i < PIECES; i++) e.treasure.addPiece(n, e.t); return e.store.get(n).treasure.spot; }

  it("محفوظ عند الخادم ولا يُقبل من الجوال", () => expect(SERVER_OWNED_SAVE_KEYS.has("treasure")).toBe(true));

  it("أربع قطع تفتح مكانًا خاليًا بعيدًا، ولا قطع جديدة حتى يُحفر، وحد يومي", () => {
    for (let seed = 1; seed < 30; seed++) {
      const e = world(seed);
      const c = e.add("a");
      const s = full(e, "a");
      expect(nearObstacle(s.x, s.y, 60, MAP_OBSTACLES)).toBe(false);
      expect(pointInSafeZone(ZONE, s.x, s.y)).toBe(false);
      expect(Math.hypot(s.x - c.x, s.y - c.y)).toBeGreaterThan(500);
      expect(e.treasure.addPiece("a", e.t)).toBe(false);
    }
    const e = world();
    e.add("a");
    let n = 0;
    for (let i = 0; i < 40; i++) { if (e.treasure.addPiece("a", e.t)) n++; const t = e.store.get("a").treasure; t.spot = null; }
    expect(n).toBe(DAILY_PIECES);
  });

  it("يحفر صاحبها 10 ثوانٍ فيأخذ الجائزة مرة، ومن في قريته أو بعيد لا يحفر", () => {
    const e = world();
    const c = e.add("a");
    const s = full(e, "a");
    dig(e, 15);
    expect(e.of("a", "treasure_reward").length).toBe(0);
    c.x = s.x; c.y = s.y;
    c.onMap = false;
    dig(e, 15);
    expect(e.of("a", "treasure_reward").length).toBe(0);
    c.onMap = true;
    dig(e, DIG_MS / 1000 - 1);
    expect(e.of("a", "treasure_reward").length).toBe(0);
    dig(e, 3);
    expect(e.of("a", "treasure_reward").length).toBe(1);
    expect(e.store.get("a").gold).toBe(treasureReward(10).gold);
    expect(e.store.get("a").treasure.spot).toBe(null);
    dig(e, 20);
    expect(e.of("a", "treasure_reward").length).toBe(1);
  });

  it("رفيق الفريق يرى العلامة ويسرّع الحفر ويأخذ نصيبًا، والغريب لا يأخذ شيئًا", () => {
    const e = world();
    const a = e.add("a", { partyCode: "X" }), b = e.add("b", { partyCode: "X" }), z = e.add("z");
    const s = full(e, "a");
    dig(e, 1);
    expect(e.of("b", "treasure_dig")[0]).toMatchObject({ owner: "a", x: s.x, y: s.y });
    expect(e.of("z", "treasure_dig").length).toBe(0);
    for (const c of [a, b, z]) { c.x = s.x; c.y = s.y; }
    dig(e, 7.5);
    expect(e.of("a", "treasure_reward")[0].helpers).toBe(1);
    expect(e.store.get("b").gold / e.store.get("a").gold).toBeCloseTo(HELP_SHARE, 1);
    expect(e.store.get("z").gold).toBe(0);
    dig(e, 1);
    expect(e.of("b", "treasure_dig").pop().owner).toBe(null);
  });

  it("العميل: القطع في الصرّة، والعلامة لي ثم لرفيقي، والجائزة تصل الرصيد مرة", () => {
    const got = {};
    const w = { leader: { x: 0, y: 0 }, worldFx: [], running: false, netSync: { username: "me" }, economy: { addRaw: (k, v) => { got[k] = (got[k] || 0) + v; } } };
    onTreasureMessage(w, { type: "treasure_state", pieces: 2, need: 4, got: true });
    expect(piecesText(w)).toBe("🗺️ 2/4");
    onTreasureMessage(w, { type: "treasure_dig", owner: "pal", x: 900, y: 0, k: 0 });
    expect(shownTreasure(w).owner).toBe("pal");
    onTreasureMessage(w, { type: "treasure_state", pieces: 0, spot: { x: 50, y: 0 }, got: true, full: true });
    expect(shownTreasure(w).mine).toBe(true);
    expect(piecesText(w)).toBe("");
    expect(treasureHud(w, { near: true }).kind).toBe("treasure");
    onTreasureMessage(w, { type: "treasure_reward", x: 50, y: 0, reward: { gold: 100, gems: 8 }, helpers: 0 });
    expect(got).toEqual({ gold: 100, gems: 8 });
  });
});

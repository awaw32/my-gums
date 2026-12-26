import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { applyMines, onMineNote, onMineGot, mineStatus } from "../js/map-mines.js";
const require = createRequire(import.meta.url);
const { createMapMines, portionFor, MINES, MINE_RADIUS, STOCK, REFILL_MS, DAILY_PORTIONS } = require("../server/logic/mapMines.js");
const { MAP_OBSTACLES, nearObstacle } = require("../server/logic/mapObstacles.js");
const { MAP_COVERS } = require("../server/logic/mapCover.js");
const { makeSafeZone, pointInSafeZone } = require("../server/logic/safeZone.js");

const DAY0 = 1_800_000_000_000;
function setup(extra = {}) {
  const env = { t: DAY0, clients: new Map(), store: new Map(), sent: [], casts: [] };
  env.mines = createMapMines({
    worldClients: env.clients, memStore: env.store, now: () => env.t,
    sendTo: (n, m) => env.sent.push([n, m]), broadcast: (m) => env.casts.push(m), ...extra,
  });
  env.add = (name, over = {}, data = {}) => {
    const c = { username: name, x: MINES[0].x, y: MINES[0].y, mode: "campaign", onMap: true, ...over };
    env.clients.set(name, c);
    env.store.set(name, { level: 10, gold: 0, salt: 0, copper: 0, ...data });
    return c;
  };
  env.run = (sec) => { for (let i = 0; i < sec * 2; i++) { env.t += 500; env.mines.step(env.t); } };
  env.gold = (n) => env.store.get(n).gold;
  env.last = () => env.casts[env.casts.length - 1].list[0];
  env.note = (n) => env.sent.filter(([a, m]) => a === n && m.type === "mine_note").pop()?.[1].s;
  return env;
}
const P = portionFor("gold", 10);

describe("⛏️ مناجم الخريطة", () => {
  it("أماكنها خالية: لا صخرة ولا شجيرة ولا واحة داخل الدائرة", () => {
    const z = makeSafeZone(2400, 2400);
    for (const m of MINES) {
      expect(nearObstacle(m.x, m.y, MINE_RADIUS, MAP_OBSTACLES)).toBe(false);
      for (const [, x, y] of MAP_COVERS.campaign) expect(Math.hypot(m.x - x, m.y - y)).toBeGreaterThan(MINE_RADIUS + 40);
      for (let a = 0; a < 6.3; a += 0.2) expect(pointInSafeZone(z, m.x + Math.cos(a) * 160, m.y + Math.sin(a) * 160)).toBe(false);
    }
  });

  it("الواقف داخل الدائرة يجمع حصة كل 3 ثوانٍ، والبعيد أو من في نمط آخر لا يجمع", () => {
    const e = setup();
    e.add("a");
    e.add("far", { x: MINES[0].x + MINE_RADIUS + 5 });
    e.add("cave", { mode: "cave" });
    e.run(9.5);
    expect(e.gold("a")).toBe(3 * P);
    expect(e.gold("far") + e.gold("cave")).toBe(0);
    expect(e.last().stock).toBe(STOCK - 3);
  });

  it("خصمان: يتوقف الجمع عندهما ويتسرب المخزون، ويعود لمن بقي", () => {
    const e = setup();
    e.add("a");
    const b = e.add("b");
    e.run(9.5);
    expect(e.gold("a") + e.gold("b")).toBe(0);
    expect(e.note("a")).toBe("contest");
    expect(e.last().contested).toBe(true);
    expect(e.last().stock).toBeLessThan(STOCK);
    b.x = 0; // هُزم وعاد لقريته
    e.run(4);
    expect(e.gold("a")).toBe(P);
    expect(e.last().contested).toBe(false);
    expect(e.note("b")).toBe("out");
  });

  it("من عاد لقريته يبقى متصلًا بآخر موضع: لا يجمع ولا يعطّل غيره", () => {
    const e = setup();
    e.add("a");
    e.add("home", { onMap: false });
    e.run(4);
    expect(e.gold("a")).toBe(P);
    expect(e.gold("home")).toBe(0);
  });

  it("المهزوم الواقف على شاشة الهزيمة لا يجمع ولا يعطّل الفائز حتى يغادر ويعود", () => {
    const e = setup();
    e.add("win");
    const lose = e.add("lose", { minesLost: true });
    e.run(9.5);
    expect(e.gold("win")).toBe(3 * P);
    expect(e.gold("lose")).toBe(0);
    lose.x = 0;
    e.run(1);
    lose.x = MINES[0].x;
    e.run(1);
    expect(e.note("win")).toBe("contest");
  });

  it("رفيقا الفريق أو القبيلة يجمعان معًا، والمحمي لا يعطّل أحدًا", () => {
    for (const [over, data, extra] of [[{ partyCode: "X" }, {}, {}], [{}, { allianceId: "t1" }, {}], [{}, {}, { shielded: () => true }]]) {
      const e = setup(extra);
      e.add("a", over, data);
      e.add("b", over, data);
      e.run(4);
      expect(e.gold("a")).toBe(P);
      expect(e.gold("b")).toBe(P);
    }
  });

  it("ينضب ثم يعود ممتلئًا بعد المهلة", () => {
    const e = setup();
    e.add("a");
    e.run(3 * STOCK + 5);
    expect(e.gold("a")).toBe(STOCK * P);
    expect(e.last().back).toBeGreaterThan(0);
    expect(e.note("a")).toBe("empty");
    e.run(REFILL_MS / 1000 + 5);
    expect(e.gold("a")).toBeGreaterThan(STOCK * P);
  });

  it("السقف اليومي يوقف الجمع، ويعود في اليوم التالي", () => {
    const e = setup();
    e.add("a");
    e.run(1);
    e.store.get("a").mapEvents = { day: Math.floor(e.t / 86400000), boss: 0, escort: 0, mines: { gold: DAILY_PORTIONS - 1 } };
    e.run(12);
    expect(e.gold("a")).toBe(P);
    expect(e.note("a")).toBe("capped");
    e.clients.get("a").x = 0;
    e.t += 86400000;
    e.run(1);
    e.clients.get("a").x = MINES[0].x;
    e.run(5);
    expect(e.gold("a")).toBe(2 * P);
  });

  it("العميل: الحصة تصل الرصيد مرة، والحالة تتبع الخادم", () => {
    const got = {};
    const w = { leader: { x: 0, y: 0 }, worldFx: [], economy: { addRaw: (k, v) => { got[k] = (got[k] || 0) + v; } } };
    const e = setup();
    applyMines(w, e.mines.publicState());
    const m = w._mines.list[0];
    expect(mineStatus(w, m)).toBe("idle");
    onMineNote(w, { id: "gold", s: "gather" });
    expect(mineStatus(w, m)).toBe("gather");
    onMineGot(w, { id: "gold", got: { gold: 7, gems: 99 } });
    expect(got).toEqual({ gold: 7 });
    expect(w._pouch.gold).toBe(7);
    // حدث يضاعف الذهب: المعروض يساوي ما دخل الرصيد
    const eco = { resources: { gold: 10 }, addRaw(k, v) { this.resources[k] += v * 2; } };
    const w2 = { leader: { x: 0, y: 0 }, worldFx: [], economy: eco };
    onMineGot(w2, { id: "gold", got: { gold: 7 } });
    expect(w2._pouch.gold).toBe(14);
    expect(w2.worldFx[0].text).toContain("+14");
    onMineNote(w, { id: "", s: "out" });
    m.contested = true;
    expect(mineStatus(w, m)).toBe("contest");
  });
});

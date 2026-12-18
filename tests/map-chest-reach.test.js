// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createMapChests, OPEN_RANGE, ROCK_CLEARANCE } from "../server/logic/mapChests.js";
import { MAP_OBSTACLES, nearObstacle } from "../server/logic/mapObstacles.js";
import { makeSafeZone } from "../server/logic/safeZone.js";
import { chestInReach, SRV_CHEST_REACH, handleMapEventMessage, updateEventHud } from "../js/map-events.js";

// 🎁 صندوق ملاصق لصخرة كان لا يُبلغ فيعلق عنده القائد والجيش

describe("🪨 صناديق الخادم بعيدة عن الصخور", () => {
  it("قائمة صخور الخادم تطابق MAP_OBSTACLES في js/world.js", () => {
    const src = readFileSync(resolve(process.cwd(), "js/world.js"), "utf8");
    const blk = src.slice(src.indexOf("this.MAP_OBSTACLES = ["), src.indexOf("];", src.indexOf("this.MAP_OBSTACLES = [")));
    const client = [...blk.matchAll(/\{ x: (\d+), y: (\d+), r: (\d+)/g)].map((m) => ({ x: +m[1], y: +m[2], r: +m[3] }));
    expect(client.length).toBeGreaterThan(10);
    expect(MAP_OBSTACLES.map((o) => ({ x: o.x, y: o.y, r: o.r }))).toEqual(client);
  });

  it("كل الصناديق (الأولى والبديلة) خارج الصخور بفراغ كافٍ", () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let t = 0;
    const mc = createMapChests({ safeZone: makeSafeZone(2400, 2400), rand, now: () => t });
    mc.init();
    for (let round = 0; round < 60; round++) {
      for (const c of mc.list()) expect(nearObstacle(c.x, c.y, ROCK_CLEARANCE)).toBe(false);
      mc.take(mc.list()[0].id);
      t += 100000;
      mc.step();
    }
  });
});

describe("🎁 الجمع التلقائي يبلغ صندوق الخادم", () => {
  it("صندوق الخادم يُطلب من 60 (الخادم يقبل حتى 70)", () => {
    expect(SRV_CHEST_REACH).toBeLessThan(OPEN_RANGE);
    const c = { x: 100, y: 100, _srv: true };
    expect(chestInReach(c, { x: 150, y: 100 })).toBe(true);
    expect(chestInReach(c, { x: 170, y: 100 })).toBe(false);
  });
  it("الصندوق المحلي يأخذه جندي يمر فوقه", () => {
    const c = { x: 100, y: 100 };
    expect(chestInReach(c, { x: 300, y: 300 }, [{ x: 110, y: 105, hp: 10 }])).toBe(true);
    expect(chestInReach(c, { x: 300, y: 300 }, [{ x: 110, y: 105, dead: true }])).toBe(false);
  });
  it("رفض الخادم (نمط آخر) لا يُعاد كل إطار", () => {
    const chest = { id: "mc1", x: 0, y: 0, _srv: true, _pendingAt: 5 };
    const w = { treasureChests: Object.assign([chest], { _srv: true }), store: { set() {} } };
    handleMapEventMessage(w, { type: "map_chest_open_response", id: "mc1", ok: false, reason: "wrong_mode" });
    expect(chest._pendingAt).toBe(0);
    expect(chest._retryAfter).toBeGreaterThan(performance.now());
  });
});

describe("🐫 لوحة القافلة لا تبقى بعد الخروج", () => {
  it("أثناء الخروج (انتظار المكافأة) لا تظهر اللوحة", () => {
    const w = { running: true, _activeCaravan: { maxHp: 1000, hp: 900, x: 0, y: 0 }, leader: { x: 0, y: 0 } };
    updateEventHud(w, 10000);
    expect(document.getElementById("dk-map-event").classList.contains("show")).toBe(true);
    w._leavingMap = true;
    updateEventHud(w, 20000);
    expect(document.getElementById("dk-map-event").classList.contains("show")).toBe(false);
  });
  it("«الخروج للقائمة» في شاشة هزيمة الجيش يوقف الخريطة كاملة", async () => {
    const { showWipeScreen } = await import("../js/ui/context-menu.js");
    let full = 0, onlyUi = 0;
    showWipeScreen({ exitWorldMap: () => full++, onExit: () => onlyUi++ }, 0, 0);
    document.getElementById("wipe-exit-btn").click();
    expect(full).toBe(1);
    expect(onlyUi).toBe(0);
  });
});

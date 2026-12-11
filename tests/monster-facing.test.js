// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { WorldMap } from "../js/world.js";

/** عالم مبسّط: قائد وجيش ووحوش، ونستدعي تحديث الاتجاه وحده */
function face(world, connected = false) {
  WorldMap.prototype._updateMonsterFacing.call(world, connected);
}
function makeWorld(monster, extra = {}) {
  return { leader: { x: 500, y: 500 }, armyUnits: [], otherPlayers: new Map(), monsters: [monster], ...extra };
}
const mon = (o) => ({ alive: true, x: 600, y: 500, hp: 10, maxHp: 10, facing: 1, ...o });

describe("↔️ الوحوش تنظر لهدفها في كل الأنماط", () => {
  it("الوحش المهاجم ينظر للقائد الذي على يساره", () => {
    const m = mon();
    face(makeWorld(m));
    expect(m.facing).toBe(-1);
  });

  it("ينظر لأقرب جندي إن كان أقرب من القائد", () => {
    const m = mon({ x: 300 });
    face(makeWorld(m, { leader: { x: 100, y: 500 }, armyUnits: [{ x: 360, y: 500 }] }));
    expect(m.facing).toBe(1);
  });

  it("الوحش البعيد (دورية) ينظر لجهة سيره لا للقائد", () => {
    const m = mon({ x: 2000, facing: 1 });
    const w = makeWorld(m);
    face(w);
    m.x -= 5; // يمشي يسارًا
    face(w);
    expect(m.facing).toBe(-1);
    m.x += 5; // ثم يمينًا
    face(w);
    expect(m.facing).toBe(1);
  });

  it("الوحش المسالم لا يلتفت للقائد إلا ملاصقًا أو بعد أن يُضرب", () => {
    const m = mon({ x: 700, behavior: "retaliatory" });
    const w = makeWorld(m);
    face(w);
    expect(m.facing).toBe(1); // بعيد 200 ولم يُضرب: بلا تغيير
    m._aggroTimer = 5;
    face(w);
    expect(m.facing).toBe(-1);
  });

  it("على الخريطة المتصلة ينظر للاعب آخر يقاتله", () => {
    const m = mon({ x: 1000 });
    const other = new Map([["p", { x: 1050, y: 500 }]]);
    face(makeWorld(m, { otherPlayers: other }), true);
    expect(m.facing).toBe(1);
  });
});

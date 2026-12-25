import { describe, it, expect } from "vitest";
import { ambienceOn, updateAmbience, drawAmbienceWorld, drawAmbienceScreen } from "../js/world-ambience.js";
import { timeTint, DAY_MS } from "../js/world-clock.js";

function ctxStub() {
  const noop = () => {};
  const t = { canvas: { width: 100, height: 100 }, fills: 0 };
  return new Proxy(t, {
    get: (o, k) => (k in o ? o[k] : k === "createRadialGradient" ? () => ({ addColorStop: noop }) : k === "fillRect" ? () => { o.fills++; } : noop),
    set: (o, k, v) => { o[k] = v; return true; },
  });
}
const cam = { x: 0, y: 0, w: 800, h: 600, zoom: 1 };

describe("living world ambience", () => {
  it("is off in the dark cave, the isometric camera, or when disabled", () => {
    expect(ambienceOn({}, cam)).toBe(true);
    expect(ambienceOn({ _activeMode: { modeName: "cave" } }, cam)).toBe(false);
    expect(ambienceOn({}, { ...cam, isometric: true })).toBe(false);
    expect(ambienceOn({ settings: { ambience: false } }, cam)).toBe(false);
  });

  it("keeps a few clouds, sends bird flocks and dust devils over time, all capped", () => {
    const w = {};
    let flocks = 0, devils = 0;
    for (let i = 0; i < 60 * 120; i++) {
      updateAmbience(w, 1 / 60, cam);
      flocks = Math.max(flocks, w._amb.flocks.length);
      devils = Math.max(devils, w._amb.devils.length);
      expect(w._amb.clouds.length).toBeLessThanOrEqual(3);
    }
    expect(flocks).toBeGreaterThan(0);
    expect(flocks).toBeLessThanOrEqual(2);
    expect(devils).toBe(1);
    expect(() => drawAmbienceWorld(w, ctxStub(), cam)).not.toThrow();
  });

  it("tints by the shared world hour: clear day, golden afternoon, blue night", () => {
    expect(timeTint(12)).toBeNull();
    expect(timeTint(17)[0]).toBe(255);
    expect(timeTint(23)[2]).toBeGreaterThan(100);
    expect(timeTint(3)).toEqual(timeTint(23));
    const c = ctxStub();
    drawAmbienceScreen({}, c, cam, DAY_MS / 2);
    expect(c.fills).toBe(0);
    drawAmbienceScreen({}, c, cam, DAY_MS * 22 / 24);
    expect(c.fills).toBe(1);
  });
});

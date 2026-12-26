// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { removeWarLobby } from "../js/dom-utils.js";
import { WorldMap } from "../js/world.js";
import { pointInSafeZone } from "../server/logic/safeZone.js";

describe("لوبي الحرب لا يبقى فوق الجولة", () => {
  beforeEach(() => { document.body.innerHTML = ""; });

  it("يُزال مع تنظيف مستمعيه", () => {
    const el = document.createElement("div");
    el.id = "war-lobby";
    let cleaned = 0;
    el._wlCleanup = () => { cleaned++; };
    document.body.appendChild(el);
    removeWarLobby();
    expect(document.getElementById("war-lobby")).toBeNull();
    expect(cleaned).toBe(1);
    expect(() => removeWarLobby()).not.toThrow();
  });
});

describe("البداية بجانب بركة الواحة لا فوق الماء", () => {
  const zone = { x: 960, y: 1068, w: 480, h: 264, shape: "diamond" };
  const step = (leader, extra = {}) => {
    WorldMap.prototype._stepOutOfFortPool.call({ safeZone: zone, leader, ...extra });
    return leader;
  };

  it("ينزل عن المركز ويبقى داخل منطقة الأمان", () => {
    const l = step({ x: 1200, y: 1200 });
    expect(l.y).toBeLessThan(1150);
    expect(pointInSafeZone(zone, l.x, l.y)).toBe(true);
  });

  it("لا يحرّك من هو خارج البركة أو داخل نمط", () => {
    expect(step({ x: 1200, y: 1290 })).toEqual({ x: 1200, y: 1290 });
    expect(step({ x: 1200, y: 1200 }, { _activeMode: {} })).toEqual({ x: 1200, y: 1200 });
    expect(step({ x: 1200, y: 1200 }, { mode: "battle_royale" })).toEqual({ x: 1200, y: 1200 });
  });
});

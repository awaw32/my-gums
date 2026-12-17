// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { drawCaveExitGate, EXIT_RADIUS } from "../js/modes/cave-exit-gate.js";
import { mountModeHud, unmountModeHud, renderLootBar } from "../js/ui/mode-hud.js";

function mockCtx() {
  const grad = { addColorStop: vi.fn() };
  const calls = [];
  return new Proxy({ calls }, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => grad;
      if (k === "measureText") return (s) => ({ width: String(s).length * 8 });
      return (...a) => { calls.push([k, ...a]); };
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

describe("بوابة الخروج من الكهف", () => {
  it("تُرسم مغلقة بقفل ولافتة «المخرج مغلق»", () => {
    const ctx = mockCtx();
    drawCaveExitGate(ctx, { x: 1200, y: 2300 }, { open: false });
    const texts = ctx.calls.filter(c => c[0] === "fillText").map(c => c[1]);
    expect(texts).toContain("🔒");
    expect(texts.some(t => t.includes("المخرج مغلق"))).toBe(true);
  });

  it("تُرسم مفتوحة بلافتة «المخرج» وتعليمات الوقوف في الدائرة", () => {
    const ctx = mockCtx();
    drawCaveExitGate(ctx, { x: 100, y: 100 }, { open: true });
    const texts = ctx.calls.filter(c => c[0] === "fillText").map(c => c[1]);
    expect(texts).not.toContain("🔒");
    expect(texts.some(t => t.includes("قف داخل الدائرة"))).toBe(true);
    expect(EXIT_RADIUS).toBe(50);
  });
});

describe("زر الحقيبة في بطاقة النمط", () => {
  it("يظهر عدد الآثار المحمولة على الزر حتى والحقيبة مطوية", () => {
    localStorage.removeItem("mh_collapsed");
    mountModeHud("cave");
    const root = document.getElementById("mode-hud");
    expect(root.classList.contains("mh-has-bag")).toBe(false);
    const bag = { capacity: 4, items: [{ type: "coin", name: "عملة", icon: "🪙", value: 40 }], value: 40, swapOffer: null };
    renderLootBar(bag, {});
    expect(root.classList.contains("mh-has-bag")).toBe(true);
    expect(root.querySelector(".mh-bag-n").textContent).toBe("1/4");
    expect(root.querySelector(".mh-loot-title").textContent).toContain("الحقيبة");
    unmountModeHud();
  });
});

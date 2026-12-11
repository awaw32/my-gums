import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { COSMETIC_VIEW, titleView, auraColor } from "../js/cosmetics-catalog.js";
import { bundleText, timeLeft } from "../js/ui/retention-ui.js";
import { computeToday } from "../js/ui/today-panel.js";
const require = createRequire(import.meta.url);
const { COSMETIC_ITEMS } = require("../server/logic/cosmetics-shop.js");

describe("كتالوج الأشكال: العميل يطابق الخادم", () => {
  it("كل لقب وهالة في الخادم له نفس الأيقونة واللون في العميل", () => {
    const server = Object.values(COSMETIC_ITEMS).filter(i => i.category === "title" || i.category === "aura");
    expect(Object.keys(COSMETIC_VIEW).sort()).toEqual(server.map(i => i.id).sort());
    for (const i of server) {
      expect(COSMETIC_VIEW[i.id]).toEqual({ category: i.category, icon: i.icon, color: i.color });
    }
  });
  it("قراءة اللقب والهالة المجهزين", () => {
    expect(titleView({ titleColor: "title_br_champion" }).icon).toBe("🏆");
    expect(titleView({ titleColor: "aura_veteran" })).toBeNull();
    expect(auraColor({ aura: "aura_desert_king" })).toBe("#ffd700");
    expect(auraColor(null)).toBeNull();
  });
});

describe("نصوص مركز الأحداث", () => {
  it("نص حزمة المكافأة", () => {
    const t = bundleText({ gold: 500, gems: 10, items: { bandage: 2 }, cosmetics: ["x"] });
    for (const part of ["🪙 500", "💎 10", "🩹 باندج ×2", "🎭 شكل جديد"]) expect(t).toContain(part);
    expect(bundleText({ gold: 500 })).toBe("🪙 500");
    expect(bundleText({ items: { heal_potion: 1 } })).toBe("🧪 جرعة علاج ×1");
    expect(bundleText(null)).toBe("");
  });
  it("الوقت المتبقي", () => {
    expect(timeLeft(0)).toBe("انتهى");
    expect(timeLeft(2 * 86400000 + 5 * 3600000)).toBe("2ي 5س");
    expect(timeLeft(90 * 60000)).toBe("1س 30د");
    expect(timeLeft(20000)).toBe("1د");
  });
});

describe("لوحة «اليوم» تعرض الزعيم والجوائز", () => {
  it("بنود من ملخص الخادم", () => {
    const had = typeof window !== "undefined";
    if (!had) globalThis.window = {};
    window._retentionUI = { summary: { bossAttacks: true, bossHpPct: 80, seasonClaimable: true, bossPending: false } };
    const t = computeToday({});
    expect(t.items.find(i => i.key === "boss").open).toBe("boss");
    expect(t.items.find(i => i.key === "season_pass").ready).toBe(true);
    delete window._retentionUI;
    if (!had) delete globalThis.window;
  });
});

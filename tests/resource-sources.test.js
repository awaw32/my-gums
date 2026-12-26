// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { missingResources, needAttr, needOrDisabled, RESOURCE_SOURCES } from "../js/ui/resource-sources.js";
import { DESTINATIONS } from "../js/ui/goto.js";
import { RESOURCE_TYPES } from "../js/economy.js";
import { formatCount } from "../js/ui/mode-end-screen.js";

const eco = (res) => ({ resources: res, canAfford: (k, v) => (res[k] || 0) >= v });

describe("🧭 من أين أجلب المورد", () => {
  it("يحسب كل مورد ناقص وكميته (مع الكمية والاسم القديم artifact)", () => {
    const m = missingResources(eco({ cash: 50, gold: 20, artifacts: 0 }), { cash: 100, gold: 10, artifact: 2 }, 1);
    expect(m).toEqual([
      { res: "cash", need: 100, have: 50, missing: 50 },
      { res: "artifacts", need: 2, have: 0, missing: 2 },
    ]);
    expect(missingResources(eco({ cash: 150 }), { cash: 100 }, 2)[0].missing).toBe(50);
  });

  it("الزر يحمل data-need عند النقص، وdisabled حين لا يكون السبب موارد", () => {
    expect(needAttr(eco({ cash: 500 }), { cash: 100 })).toBe("");
    expect(needAttr(eco({ cash: 0 }), { cash: 100 })).toContain(`data-need='{"cash":100}'`);
    expect(needOrDisabled(eco({ cash: 500 }), { cash: 100 }, "x")).toBe("disabled");
    expect(needOrDisabled(eco({}), { gold: 5 }, "ترقية")).toContain('data-need-title="ترقية"');
  });

  it("لكل مورد في الاقتصاد مصدر واحد على الأقل، وكل مصدر وجهة معروفة", () => {
    for (const res of Object.keys(RESOURCE_TYPES)) {
      expect(RESOURCE_SOURCES[res]?.length, res).toBeGreaterThan(0);
      for (const s of RESOURCE_SOURCES[res]) expect(DESTINATIONS[s.dest], `${res}→${s.dest}`).toBeTruthy();
    }
  });

  it("أعداد الغنائم مختصرة كما في البطاقات", () => {
    expect(formatCount(820)).toBe("820");
    expect(formatCount(14000)).toBe("14.0K");
    expect(formatCount(250000)).toBe("250K");
    expect(formatCount(2500000)).toBe("2.5M");
  });
});

describe("💪 من أين أرفع قوتي + طيّ بطاقة النمط", () => {
  it("كل مصدر للقوة يقود إلى وجهة معروفة", async () => {
    const { POWER_SOURCES } = await import("../js/ui/resource-sources.js");
    expect(POWER_SOURCES.length).toBeGreaterThan(2);
    for (const s of POWER_SOURCES) expect(DESTINATIONS[s.dest]).toBeTruthy();
  });

  it("نافذة القوة تعرض الناقص وتُغلق", async () => {
    if (typeof document === "undefined") return;
    const { showPowerSources } = await import("../js/ui/resource-sources.js");
    const el = showPowerSources({}, 7000, 5740, { title: "قوتك لا تكفي" });
    expect(el.textContent).toContain("قوتك لا تكفي");
    expect(el.querySelectorAll(".rso-go").length).toBeGreaterThan(2);
    el.querySelector("[data-close]").click();
    expect(document.getElementById("res-source-overlay")).toBeNull();
  });

  it("حقيبة النمط زر: مغلقة في بداية كل جولة، تُفتح بلمسة وتُغلق بلمس الخريطة", async () => {
    if (typeof document === "undefined") return;
    const { mountModeHud, unmountModeHud, isModeHudCollapsed } = await import("../js/ui/mode-hud.js");
    mountModeHud("extraction");
    expect(isModeHudCollapsed()).toBe(true);
    document.querySelector(".mh-toggle").click();
    expect(isModeHudCollapsed()).toBe(false);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(isModeHudCollapsed()).toBe(true);
    document.querySelector(".mh-toggle").click();
    unmountModeHud();
    mountModeHud("cave");
    expect(isModeHudCollapsed()).toBe(true);
    unmountModeHud();
  });
});

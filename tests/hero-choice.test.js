// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { HERO_CHOICES } from "../js/combat/hero-rig.js";
import { weaponBuyBlock } from "../js/ui/desert-kingdom-ui.js";
const require = createRequire(import.meta.url);
const { HERO_IDS, sanitizeHero, applyHeroChoice } = require("../server/logic/heroChoice.js");

describe("🧍 اختيار البطل على الخادم", () => {
  it("قائمة الخادم = قائمة العميل", () => {
    expect(HERO_IDS).toEqual(HERO_CHOICES.map((h) => h.id));
  });
  it("يحفظ البطل الصالح ويرفض الغريب دون لمس الحالة", () => {
    const c = {}, p = {};
    expect(applyHeroChoice(c, p, "lion")).toEqual({ ok: true, heroId: "lion" });
    expect(c.heroId).toBe("lion");
    expect(p.heroId).toBe("lion");
    expect(applyHeroChoice(c, p, "<img>").ok).toBe(false);
    expect(p.heroId).toBe("lion");
    expect(applyHeroChoice(c, p, "").ok).toBe(true); // رجوع للافتراضي
    expect(sanitizeHero("x")).toBe("");
  });
});

describe("🛒 سبب تعذّر شراء السلاح", () => {
  const w = { owned: false, requireLevel: 6, cashPrice: 2000 };
  it("المستوى أولًا، ثم المال الناقص بالضبط", () => {
    expect(weaponBuyBlock(w, { resources: { cash: 99999 } }, 3)).toMatchObject({ ok: false, reason: "level" });
    expect(weaponBuyBlock(w, { resources: { cash: 99999 } }, 3).text).toContain("6");
    const c = weaponBuyBlock(w, { resources: { cash: 1500 } }, 6);
    expect(c.reason).toBe("cash");
    expect(c.text).toContain("500");
    expect(weaponBuyBlock(w, { resources: { cash: 2000 } }, 6).ok).toBe(true);
    expect(weaponBuyBlock({ ...w, owned: true }, {}, 1).ok).toBe(false);
  });
});

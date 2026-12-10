import { describe, it, expect } from "vitest";
import { ResearchTree, researchDuration, finishNowGems } from "../js/research-tree.js";
import { formatDuration } from "../js/ui/research-tree-ui.js";

function makeTree(res = { cash: 1e6, gold: 1e6, gems: 100 }) {
  const economy = {
    resources: { ...res },
    canAfford(k, v) { return (this.resources[k] || 0) >= v; },
    spend(k, v) { this.resources[k] -= v; },
  };
  const rt = new ResearchTree(economy);
  rt.academyLevel = 10;
  rt.palaceLevel = 20;
  return { rt, economy };
}

describe("🌳 شجرة البحوث: الوقت والفروع", () => {
  it("البحث يأخذ وقتًا: المستوى لا يرتفع إلا عند انتهائه", () => {
    const { rt, economy } = makeTree();
    expect(rt.upgrade("military", "desertShield", 1000)).toBe(true);
    expect(economy.resources.cash).toBe(1e6 - 200); // الكلفة تُدفع عند البدء
    expect(rt.getLevel("military", "desertShield")).toBe(0);
    expect(rt.tick(1000 + 29000)).toBe(null);
    const done = rt.tick(1000 + researchDuration(0) * 1000);
    expect(done).toMatchObject({ cat: "military", skill: "desertShield", level: 1 });
    expect(rt.getLevel("military", "desertShield")).toBe(1);
    expect(rt.active).toBe(null);
  });

  it("بحث واحد في كل وقت، والعقدة التالية في الفرع مقفلة حتى تُفتح سابقتها", () => {
    const { rt } = makeTree();
    expect(rt.canUpgrade("military", "pursuitTactic")).toMatchObject({ allowed: false, locked: true });
    rt.upgrade("economic", "insight", 0);
    expect(rt.canUpgrade("military", "desertShield")).toMatchObject({ allowed: false, busy: true });
    rt.tick(1e9);
    expect(rt.canUpgrade("economic", "trade").allowed).toBe(true);
  });

  it("الإنهاء الفوري بالجواهر: جوهرة لكل دقيقة متبقية", () => {
    const { rt, economy } = makeTree({ cash: 1e6, gold: 1e6, gems: 3 });
    rt.research["military.desertShield"] = 10;
    rt.upgrade("military", "desertShield", 0);
    const left = rt.remainingMs(0);
    expect(finishNowGems(left)).toBe(Math.ceil(left / 60000));
    const r = rt.finishNow(0);
    if (finishNowGems(left) > 3) {
      expect(r.ok).toBe(false);
    } else {
      expect(r.ok).toBe(true);
      expect(rt.getLevel("military", "desertShield")).toBe(11);
      expect(economy.resources.gems).toBe(3 - r.gems);
    }
  });

  it("البحث الجاري يُحفظ ويُستعاد", () => {
    const { rt } = makeTree();
    rt.upgrade("military", "desertShield", 5000);
    const { rt: rt2 } = makeTree();
    rt2.loadState(JSON.parse(JSON.stringify(rt.getSaveData())));
    expect(rt2.active).toMatchObject({ cat: "military", skill: "desertShield", endsAt: rt.active.endsAt });
  });

  it("المدد تكبر مع المستوى ولها سقف، وتُعرض بالعربية", () => {
    expect(researchDuration(0)).toBe(30);
    expect(researchDuration(5)).toBeGreaterThan(researchDuration(4));
    expect(researchDuration(40)).toBe(6 * 3600);
    expect(formatDuration(45)).toBe("45ث");
    expect(formatDuration(200)).toBe("3د 20ث");
    expect(formatDuration(3900)).toBe("1س 5د");
  });
});

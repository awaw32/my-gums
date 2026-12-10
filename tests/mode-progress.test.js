import { describe, it, expect } from "vitest";
import { ModeProgress, EXTRACTION_UPGRADE_MAX } from "../js/mode-progress.js";

const day = new Date(2026, 11, 10);

describe("تقدم الأنماط", () => {
  it("يحفظ أفضل رقم لكل نمط ويحسب عدد الجولات", () => {
    const p = new ModeProgress();
    expect(p.isFirstTime("horde")).toBe(true);
    p.recordRun("horde", { wave: 6, kills: 30 }, day);
    p.recordRun("horde", { wave: 3, kills: 50 }, day);
    expect(p.get("horde")).toMatchObject({ plays: 2, bestWave: 6, bestKills: 50 });
    expect(p.isFirstTime("horde")).toBe(false);
    expect(p.isFirstTime("cave")).toBe(true);
  });

  it("تطويرات الاستخراج تُشترى بالذهب وتتوقف عند الحد الأقصى", () => {
    const p = new ModeProgress();
    const eco = { resources: { gold: 100000 }, addRaw(t, a) { this.resources[t] += a; } };
    expect(p.buyUpgrade("bagSize", eco)).toBe(true);
    expect(eco.resources.gold).toBe(100000 - 80);
    for (let i = 0; i < 20; i++) p.buyUpgrade("bagSize", eco);
    expect(p.get("extraction").upgrades.bagSize).toBe(EXTRACTION_UPGRADE_MAX);
    expect(p.buyUpgrade("bagSize", eco)).toBe(false);
    const poor = { resources: { gold: 0 }, addRaw() {} };
    expect(p.buyUpgrade("speed", poor)).toBe(false);
  });

  it("3 تحديات يومية، واحد لكل نمط، ثابتة طوال اليوم", () => {
    const p = new ModeProgress();
    const a = p.getDailyChallenges(day);
    expect(a.map(c => c.mode)).toEqual(["extraction", "horde", "cave"]);
    expect(p.getDailyChallenges(day).map(c => c.id)).toEqual(a.map(c => c.id));
  });

  it("يكتمل التحدي عند بلوغ الهدف مرة واحدة", () => {
    const p = new ModeProgress();
    const c = p.getDailyChallenges(day).find(x => x.mode === "cave");
    const done = p.trackStats("cave", { [c.stat]: c.target }, day);
    expect(done.map(x => x.id)).toEqual([c.id]);
    expect(p.trackStats("cave", { [c.stat]: c.target + 1 }, day)).toEqual([]);
  });

  it("الحفظ والاستعادة ينقّيان القيم الغريبة", () => {
    const p = new ModeProgress();
    p.recordRun("cave", { depth: 4, rare: 1 }, day);
    const q = new ModeProgress();
    q.loadState(JSON.parse(JSON.stringify(p.getSaveData())));
    expect(q.get("cave").bestDepth).toBe(4);
    q.loadState({ modes: { extraction: { upgrades: { bagSize: 999 }, level: -5 } } });
    expect(q.get("extraction").upgrades.bagSize).toBe(EXTRACTION_UPGRADE_MAX);
    expect(q.get("extraction").level).toBe(1);
  });
});

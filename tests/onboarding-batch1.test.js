// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { relativeDifficulty, monsterArtFor, showBattleScene } from "../js/ui/battle-scene.js";
import { visibleQuickLinks, iconsUnlockedAt } from "../js/ui/desert-kingdom-ui.js";
import { StoryManager } from "../js/story-manager.js";

describe("الصعوبة النسبية وصورة الحارس", () => {
  it("تُقاس بقوة اللاعب", () => {
    expect(relativeDifficulty(5000, 10000).label).toBe("سهل");
    expect(relativeDifficulty(8000, 10000).label).toBe("متوسط");
    expect(relativeDifficulty(9500, 10000).label).toBe("صعب");
    expect(relativeDifficulty(12000, 10000).label).toBe("أقوى منك");
  });
  it("صورة الحارس من اسمه", () => {
    expect(monsterArtFor("ذئب صحراوي")).toMatch(/wolf/);
    expect(monsterArtFor("عقرب سام")).toMatch(/scorpion/);
    expect(monsterArtFor("شيء مجهول")).toMatch(/chief/);
  });
});

describe("مشهد المعركة", () => {
  it("ينتهي ببطاقة نصر ويستدعي onDone بعد «رائع»", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const el = showBattleScene({ enemyName: "ذئب", enemyPower: 50, playerPower: 100, won: true, rewards: ["⭐ +50 خبرة"], onDone });
    vi.advanceTimersByTime(6000);
    expect(el.querySelector(".bs-result-title").textContent).toContain("انتصرت");
    el.querySelector(".bs-ok").click();
    expect(onDone).toHaveBeenCalled();
    expect(document.querySelector(".battle-scene")).toBeNull();
    vi.useRealTimers();
  });
  it("لمسة تتخطى إلى النتيجة", () => {
    const el = showBattleScene({ enemyName: "ذئب", enemyPower: 50, playerPower: 100, won: false });
    el.click();
    expect(el.querySelector(".bs-lose")).toBeTruthy();
    el.remove();
  });
});

describe("فتح الأيقونات تدريجيًا", () => {
  it("اللاعب الجديد يرى أيقونات قليلة، وتزيد مع المستوى", () => {
    const low = visibleQuickLinks({ economy: { level: 1 } });
    const high = visibleQuickLinks({ economy: { level: 20 } });
    expect(low.length).toBeLessThanOrEqual(5);
    expect(high.length).toBeGreaterThan(low.length);
    expect(high.some((l) => l.id === "prestige_panel")).toBe(false);
    expect(visibleQuickLinks({ economy: { level: 95 } }).some((l) => l.id === "prestige_panel")).toBe(true);
    expect(iconsUnlockedAt(6).join()).toContain("السوق");
  });
});

describe("القصة على مراحل", () => {
  const mk = (blockCode) => {
    const sm = Object.create(StoryManager.prototype);
    sm.currentScene = 0;
    sm.getCurrentScenes = () => [{ id: "a" }, { id: "boss", isBoss: true }];
    sm.getChapterBlockReason = () => (blockCode ? { code: blockCode } : null);
    return sm;
  };
  it("مشهد الزعيم لا يحين قبل اكتمال المباني", () => {
    const sm = mk("buildings");
    expect(sm.isNextSceneDue()).toBe(true);
    sm.currentScene = 1;
    expect(sm.isNextSceneDue()).toBe(false);
    expect(mk("boss").isNextSceneDue()).toBe(true);
  });
});

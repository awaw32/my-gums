import { describe, it, expect } from "vitest";
import { normalizePerfMode, resolvePerf, isWeakDevice } from "../js/perf-mode.js";
import { screenDirection, isNotableGain } from "../js/ui/juice.js";
import { MUSIC_MOODS, moodOf } from "../js/audio/desert-music.js";
import { shouldShowWelcomeGift } from "../js/ui/welcome-gift.js";

describe("⚡ وضع الأداء", () => {
  it("قيم الإعداد القديم تتحول للأوضاع الجديدة", () => {
    expect(normalizePerfMode("60")).toBe("high");
    expect(normalizePerfMode("30")).toBe("low");
    expect(normalizePerfMode("15")).toBe("low");
    expect(normalizePerfMode(undefined)).toBe("auto");
  });
  it("التلقائي يختار الموفّر للجهاز الضعيف", () => {
    expect(resolvePerf("auto", { weak: true }).low).toBe(true);
    expect(resolvePerf("auto", { weak: false })).toMatchObject({ low: false, fps: 60 });
    expect(resolvePerf("low")).toMatchObject({ fps: 30, maxDpr: 1.5 });
    expect(isWeakDevice({ deviceMemory: 2, hardwareConcurrency: 8 })).toBe(true);
    expect(isWeakDevice({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe(false);
  });
});

describe("✨ لمسات الواجهة", () => {
  it("اتجاه الانتقال يتبع ترتيب الشريط السفلي", () => {
    expect(screenDirection("territories", "promotion")).toBe(1);
    expect(screenDirection("territories", "war")).toBe(-1);
    expect(screenDirection("market", "war")).toBe(0);
  });
  it("الدخل الصغير الدوري لا يُبرز والجواهر تُبرز دائمًا", () => {
    expect(isNotableGain("gold", 100000, 100010)).toBe(false);
    expect(isNotableGain("gold", 1000, 1500)).toBe(true);
    expect(isNotableGain("gems", 500, 501)).toBe(true);
    expect(isNotableGain("cash", 500, 400)).toBe(false);
  });
  it("لكل نمط مزاج موسيقي", () => {
    for (const m of ["village", "map", "horde", "extraction", "cave"]) expect(MUSIC_MOODS[m]).toBeTruthy();
    expect(moodOf("unknown")).toBe("map");
  });
  it("هدية الترحيب مرة واحدة ولأول المستويات فقط", () => {
    const s = new Map();
    const storage = { getItem: (k) => s.get(k) ?? null };
    expect(shouldShowWelcomeGift({ username: "a", level: 1, storage })).toBe(true);
    expect(shouldShowWelcomeGift({ username: "a", level: 9, storage })).toBe(false);
    s.set("dk_welcome_gift_a", "1");
    expect(shouldShowWelcomeGift({ username: "a", level: 1, storage })).toBe(false);
  });
});

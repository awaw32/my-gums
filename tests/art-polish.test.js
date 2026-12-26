import { describe, it, expect, vi } from "vitest";
import { existsSync } from "fs";
import { BOSS_FRAMES, bossArtSrc, bossFrame, castFor } from "../js/gate-run/cast.js";
import { emojiIconSrc } from "../js/ui/emoji-icons.js";
import { drawEmojiArt } from "../js/ui/emoji-canvas.js";
import { beginNightLabels, flushNightLabels, nightLabel } from "../js/night-labels.js";
import { MAP_PROP_KEYS } from "../js/world.js";
import { MOVE_FRAMES, rigFor } from "../js/combat/hero-rig.js";
import { DAY_MS, hourAt, timeTint } from "../js/world-clock.js";

const at = (ok) => { for (let t = 0; t < DAY_MS; t += DAY_MS / 96) if (ok(timeTint(hourAt(t)))) return t; };
const fakeCtx = () => ({
  globalAlpha: 1, save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(),
  fillText: vi.fn(), drawImage: vi.fn(), setTransform: vi.fn(), getTransform: () => ({ a: 1 }),
});

describe("حارس طريق البوابات برسمة الخريطة", () => {
  it("لكل مستوى رسمة موجودة على القرص", () => {
    for (let l = 1; l <= 25; l++) {
      const src = bossArtSrc(castFor(l).boss);
      expect(src && existsSync(src), `${l}: ${src}`).toBe(true);
    }
  });
  it("الإطار يتبع الحالة ويبقى داخل اللوحة", () => {
    expect(bossFrame({ down: true, slam: 1 })).toBe(7);
    expect(bossFrame({ slam: 1 })).toBe(6);
    expect(bossFrame({ wind: 0.5 })).toBe(5);
    expect(bossFrame()).toBe(4);
    for (let t = 0; t < 3; t += 0.1) expect(bossFrame({ moving: true, time: t })).toBeLessThan(4);
    expect(BOSS_FRAMES).toBe(8);
  });
});

describe("رسومات بدل رموز الجوال على الخريطة", () => {
  it("كل رمز يُرسم على الخريطة له صورة", () => {
    for (const e of ["🐫", "😱", "🪙", "🆘", "👹", "🚁", "🔒", "🎙", "📦", "📍", "🚪"]) {
      expect(emojiIconSrc(e) && existsSync(emojiIconSrc(e)), e).toBe(true);
    }
  });
  it("يُكتب الرمز نفسه إن لم تتوفر الصورة", () => {
    const ctx = fakeCtx();
    expect(drawEmojiArt(ctx, "🦄", 5, 5, 20)).toBe(false);
    expect(ctx.fillText).toHaveBeenCalledWith("🦄", 0, 0);
  });
});

describe("الأسماء ليلًا فوق طبقة اللون", () => {
  it("نهارًا تُرسم فورًا، وليلًا بعد الطبقة وبشفافيتها", () => {
    const ctx = fakeCtx(), draw = vi.fn(), w = {};
    beginNightLabels(w, {}, at((t) => !t));
    nightLabel(w, ctx, draw);
    expect(draw).toHaveBeenCalledTimes(1);

    beginNightLabels(w, {}, at((t) => t && t[3] > 0.4));
    ctx.globalAlpha = 0.5;
    nightLabel(w, ctx, draw);
    expect(draw).toHaveBeenCalledTimes(1);
    ctx.globalAlpha = 1;
    flushNightLabels(w, ctx);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(ctx.globalAlpha).toBe(0.5);
    flushNightLabels(w, ctx);
    expect(draw).toHaveBeenCalledTimes(2);
  });
});

describe("لوحات 26 ديسمبر", () => {
  it("للصندوق الذهبي رسمة تُحمَّل مع الخريطة", () => {
    expect(MAP_PROP_KEYS).toContain("chest-gold");
    expect(existsSync("assets/images/map/props/chest-gold.webp")).toBe(true);
  });
  it("قبضة المقنّع وذي القرنين تتبع لوحة حركتهما", () => {
    for (const h of ["hooded", "horned"]) {
      const r = rigFor(MOVE_FRAMES.midSwing, 0, h);
      expect(r.x).toBeGreaterThan(0.75);
      expect(r.y).toBeLessThan(0.4);
    }
  });
});

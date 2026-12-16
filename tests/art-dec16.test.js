// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from "vitest";
import { existsSync } from "node:fs";
import {
  AVATAR_ART, avatarArtSrc, SPEAKER_ART, STORY_ART, BANNER_IMG, MODE_LOADING_ART, ORNAMENT_IMG,
} from "../js/ui/art-icons.js";
import { AVATAR_OPTIONS, avatarMarkup } from "../js/ui/player-profile.js";
import {
  CINEMATIC_INTRO, STORY_DIALOGUES, STORY_DIALOGUES_EPILOGUE, VICTORY_MESSAGES, dialogueArtKey,
} from "../js/story-cinematic.js";
import { playGateReveal, gateModeFor, MODE_GATE_INFO } from "../js/ui/screen-transition.js";
import { renderEmojiIcons, hasEmojiIcon, emojiIconSrc } from "../js/ui/emoji-icons.js";

describe("🎨 لوحات 16 ديسمبر موجودة على القرص", () => {
  it("كل مسار في الخرائط الجديدة له ملف", () => {
    for (const map of [AVATAR_ART, SPEAKER_ART, STORY_ART, BANNER_IMG, MODE_LOADING_ART, ORNAMENT_IMG]) {
      for (const p of Object.values(map)) expect(existsSync(p), p).toBe(true);
    }
  });

  it("كل رمز في اختيار الصورة الشخصية له رسمة مختلفة", () => {
    const all = [...AVATAR_OPTIONS.male, ...AVATAR_OPTIONS.female];
    const srcs = all.map((e) => avatarArtSrc(e));
    for (let i = 0; i < all.length; i++) expect(srcs[i], all[i]).toBeTruthy();
    expect(new Set(srcs).size).toBe(16);
    // بلا محدد التنويع أيضًا (بعض الخوادم القديمة خزّنت ⚔ بدون ️)
    expect(avatarArtSrc("⚔")).toBe(avatarArtSrc("⚔️"));
  });

  it("الأيقونات الجديدة: كل ملف موجود والسهم ⬆️ يُستبدل", () => {
    for (const e of ["⬆", "⬇", "➡", "➕", "🔁", "🚫", "🔑", "📷", "📬", "📭", "📨", "📉", "😐", "👍", "👎", "🏃",
      "🌱", "🌳", "🏘", "🛏", "👟", "🧊", "❄", "☀", "🌫", "🐍", "🐾", "🌵", "🗣", "🤫", "⚓", "🚢", "✔"]) {
      expect(hasEmojiIcon(e), e).toBe(true);
      expect(existsSync(emojiIconSrc(e)), e).toBe(true);
    }
    const div = document.createElement("div");
    div.textContent = "⬆️ مستوى جديد 👍";
    expect(renderEmojiIcons(div)).toBe(2);
    expect(div.querySelectorAll("img")).toHaveLength(2);
    expect(div.textContent.trim()).toBe("مستوى جديد");
  });
});

describe("🧑 الصورة الرمزية المرسومة", () => {
  it("avatarMarkup يرسم صورة بدل الإيموجي حين لا توجد صورة مرفوعة", () => {
    const html = avatarMarkup({ username: "x", avatarEmoji: "🦅" });
    expect(html).toContain("has-photo is-art");
    expect(html).toContain(AVATAR_ART["🦅"]);
  });
  it("رمز بلا رسمة يبقى كما هو", () => {
    expect(avatarMarkup({ username: "x", avatarEmoji: "🦄" })).toContain("🦄");
  });
});

describe("📜 لوحات القصة وصور المتكلمين", () => {
  it("كل مشهد افتتاحي ونصر له لوحة", () => {
    for (const s of CINEMATIC_INTRO.scenes) expect(STORY_ART[s.art], s.text).toBeTruthy();
    for (const [k, v] of Object.entries(VICTORY_MESSAGES)) expect(STORY_ART[v.art], k).toBeTruthy();
  });
  it("كل حوار له لوحة خلفه وكل متكلم له صورة", () => {
    for (const [village, scenes] of Object.entries(STORY_DIALOGUES)) {
      for (const [type, lines] of Object.entries(scenes)) {
        expect(STORY_ART[dialogueArtKey(village, type)], `${village}/${type}`).toBeTruthy();
        for (const l of lines) expect(SPEAKER_ART[l.speaker], l.speaker).toBeTruthy();
      }
    }
    for (const lines of Object.values(STORY_DIALOGUES_EPILOGUE)) {
      for (const l of lines) expect(SPEAKER_ART[l.speaker], l.speaker).toBeTruthy();
    }
  });
});

describe("🚪 باب القصر بين الشاشات", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("يظهر مغلقًا بلوحة النمط ثم ينفتح ويختفي وحده", () => {
    vi.useFakeTimers();
    const el = playGateReveal({ mode: "cave" });
    expect(el).toBeTruthy();
    expect(document.querySelector(".dk-gate .dk-gate-art").getAttribute("src")).toBe(MODE_LOADING_ART.cave);
    expect(el.textContent).toContain(MODE_GATE_INFO.cave.title);
    expect(el.classList.contains("is-open")).toBe(false);
    vi.advanceTimersByTime(700);
    expect(el.classList.contains("is-open")).toBe(true);
    vi.advanceTimersByTime(800);
    expect(document.querySelector(".dk-gate")).toBeNull();
  });

  it("الرجوع للقرية: باب بلا لوحة، وباب واحد فقط مهما تكرر", () => {
    vi.useFakeTimers();
    playGateReveal({ hold: 280 });
    playGateReveal({ hold: 280 });
    expect(document.querySelectorAll(".dk-gate")).toHaveLength(1);
    expect(document.querySelector(".dk-gate-card")).toBeNull();
  });

  it("لا باب لمن فعّل تقليل الحركة", () => {
    const orig = window.matchMedia;
    window.matchMedia = () => ({ matches: true });
    try {
      expect(playGateReveal({ mode: "horde" })).toBeNull();
    } finally {
      window.matchMedia = orig;
    }
  });

  it("يختار لوحة النمط الحالي", () => {
    expect(gateModeFor({ _activeMode: { modeName: "extraction" } })).toBe("extraction");
    expect(gateModeFor({ mode: "battle_royale" })).toBe("royale");
    expect(gateModeFor({ mode: "campaign" })).toBe("campaign");
    for (const k of Object.keys(MODE_GATE_INFO)) expect(MODE_LOADING_ART[k], k).toBeTruthy();
  });
});

describe("📖 لوحات مشاهد الفصول", () => {
  it("كل مشهد مربوط موجود فعلًا في القصة وله ملف", async () => {
    const { STORY_SCENE_ART } = await import("../js/ui/art-icons.js");
    const { STORY_CHAPTERS } = await import("../js/story.js");
    const ids = new Set(STORY_CHAPTERS.flatMap((c) => (c.scenes || []).map((s) => s.id)));
    for (const [id, p] of Object.entries(STORY_SCENE_ART)) {
      expect(ids.has(id), id).toBe(true);
      expect(existsSync(p), p).toBe(true);
    }
  });
});

/**
 * 🎨 art-icons.js — صور مرسومة بدل الإيموجي في مركز الأحداث والقائمة والغنائم.
 *
 * كل الصور مقصوصة من لوحات صاحب المشروع (11 ديسمبر). الدوال ترجع وسم <img> جاهزًا،
 * وإن غاب المعرّف ترجع الإيموجي البديل كما هو فلا تختفي أي معلومة.
 */
import { escapeHtml } from "../dom-utils.js";

const A = "assets/images/";

/** الزعماء العالميون الأربعة (server/logic/retention/worldBoss.js) */
export const WORLD_BOSS_IMG = {
  wb_scorpion_king: A + "bosses/world/wb_scorpion_king.webp",
  wb_dune_dragon: A + "bosses/world/wb_dune_dragon.webp",
  wb_sand_serpent: A + "bosses/world/wb_sand_serpent.webp",
  wb_black_phoenix: A + "bosses/world/wb_black_phoenix.webp",
};

/** أيقونات قائمة «أراضي» حسب مفتاح الزر (key أو id أو proxy في QUICK_LINKS) */
export const MENU_ICON_IMG = Object.fromEntries([
  ["today", "today"], ["quests", "quests"], ["season_pass", "season"], ["world_boss", "boss"],
  ["album", "album"], ["tribe_war", "tribe"], ["hero-toggle-btn", "hero"], ["inventory", "inventory"],
  ["daily", "daily"], ["achievements", "achievements"], ["progression_guide", "guide"],
  ["events_panel", "events"], ["market", "market"], ["oases", "oases"], ["prestige_panel", "prestige"],
  ["settings", "settings"],
].map(([k, f]) => [k, `${A}ui/menu/${f}.webp`]));
// 📬 البريد: رسمة الرسالة من أيقونات صاحب اللعبة (لا أيقونة قائمة خاصة بعد)
MENU_ICON_IMG.mail = `${A}ui/icons/letter.webp`;
MENU_ICON_IMG.arena = `${A}ui/icons/arena.webp`;
MENU_ICON_IMG.newbie = `${A}rewards/chest_legendary.webp`;
MENU_ICON_IMG.alliance_help = `${A}ui/emoji/handshake.png`;

/** الغنائم والصناديق */
export const REWARD_IMG = {
  relic_jar: A + "rewards/relic_jar.webp",
  relic_necklace: A + "rewards/relic_necklace.webp",
  relic_dagger: A + "rewards/relic_dagger.webp",
  relic_crown: A + "rewards/relic_crown.webp",
  chest_legendary: A + "rewards/chest_legendary.webp",
  season_ticket: A + "rewards/season_ticket.webp",
  gift_box: A + "rewards/gift_box.webp",
  boss_chest: A + "rewards/boss_chest.webp",
};

export const DAILY_BG = A + "ui/daily-bg.webp";

/** وسم صورة، أو الإيموجي البديل إن لم يوجد مسار */
export function artImg(src, fallback = "", cls = "art-ic", alt = "") {
  if (!src) return fallback;
  return `<img class="${cls}" src="${src}" alt="${escapeHtml(alt)}" draggable="false" loading="lazy">`;
}

/** صورة خانة في الألبوم: وحش (صورته على الخريطة)، أو سلاح، أو زعيم عالمي */
export function albumEntryImg(kind, id) {
  if (kind === "weapons") return /^w\d+$/.test(id) ? `${A}weapons/${id}.webp` : null;
  if (kind === "bosses") return WORLD_BOSS_IMG[id] || null;
  if (kind === "monsters") {
    if (id === "desert_wolf") return `${A}map/monsters/monster-1.webp`;
    if (id === "bandit") return `${A}map/units/bandit-br.webp`;
    return /^[a-z_]+$/.test(id) ? `${A}map/monsters/${id.replace(/_/g, "-")}.webp` : null;
  }
  return null;
}

/* ───────────── لوحات صاحب المشروع (16 ديسمبر) ───────────── */

/** 🧑 الصور الشخصية: كل رمز اختيار في player-profile.js (AVATAR_OPTIONS) له رسمة */
export const AVATAR_ART = {
  "🧙": "m_mage", "🧔": "m_sheikh", "🤴": "m_prince", "🥷": "m_assassin",
  "⚔️": "m_warrior", "🛡️": "m_guard", "🐪": "m_camel", "🦅": "m_falconer",
  "🧕": "f_hijab", "👸": "f_princess", "🧙‍♀️": "f_sorceress", "🏹": "f_archer",
  "✨": "f_mystic", "👑": "f_queen", "🌙": "f_moon", "💎": "f_gems",
};
for (const k of Object.keys(AVATAR_ART)) AVATAR_ART[k] = `${A}ui/avatars/${AVATAR_ART[k]}.webp`;

/** صورة الرمز الشخصي أو null (يقبل الرمز بمحدد التنويع ️ أو بدونه) */
export function avatarArtSrc(emoji) {
  if (!emoji) return null;
  return AVATAR_ART[emoji] || AVATAR_ART[emoji + "️"] || AVATAR_ART[String(emoji).replace(/️/g, "")] || null;
}

/** 🎭 صور المتكلمين في حوارات القصة (حسب اسم المتكلم في story-cinematic.js) */
export const SPEAKER_ART = {
  "الشيخ": `${A}ui/speakers/sheikh.webp`,
  "راوي": `${A}ui/speakers/narrator.webp`,
  "قائد الغزاة": `${A}ui/speakers/invader.webp`,
  "كبير الكهنة": `${A}ui/speakers/priest.webp`,
  "الملك": `${A}ui/speakers/king.webp`,
  "أنت": `${A}ui/speakers/farmer.webp`,
  "ذئب الواحة": `${A}map/monsters/wadi-boss.webp`,
  "ساحر الرمال": `${A}map/monsters/palace-boss.webp`,
  "تنين الجبل": `${A}map/monsters/mountain-boss.webp`,
  "صقر الصحراء": `${A}map/monsters/final-boss.webp`,
};

/** 📜 لوحات القصة المرسومة (assets/images/story) */
export const STORY_ART = Object.fromEntries([
  "intro1", "intro2", "intro3", "intro4", "title", "ftue",
  "wadi", "night_wolves", "palace_ruins", "mountain", "plains", "throne",
  "win_wadi", "win_palace_ruins", "win_mountain", "win_plains", "win_throne", "win_epilogue",
].map((k) => [k, `${A}story/${k}.webp`]));

/** 🖼️ لافتات رؤوس الصفحات (assets/images/ui/banners) حسب اسم الشاشة أو اللوحة */
export const BANNER_IMG = Object.fromEntries([
  ["alliance", "tribe"], ["hero", "hero"], ["daily", "elders"], ["progression_guide", "guide"],
  ["events_panel", "events"], ["oases", "oases"], ["prestige_panel", "prestige"], ["cosmetics_shop", "wardrobe"],
  ["wardrobe", "wardrobe"], ["newbie", "newbie"],
  ["season_dunes", "season_dunes"], ["season_night", "season_night"], ["season_oasis", "season_oasis"],
  ["season_pass", "season_pass"], ["world_boss", "world_boss"], ["tribe_war", "tribe_war"], ["album", "album"],
  ["arena", "arena"], ["mail", "mail"], ["ranking", "ranking"], ["friends", "friends"],
].map(([k, f]) => [k, `${A}ui/banners/${f}.webp`]));

/** ⏳ شاشات الدخول لكل نمط (assets/images/ui/loading) */
export const MODE_LOADING_ART = Object.fromEntries(
  ["cave", "extraction", "horde", "royale", "arena", "campaign"].map((k) => [k, `${A}ui/loading/${k}.webp`]),
);

/** 🚪 باب القصر وزخارف الانتقال */
export const ORNAMENT_IMG = Object.fromEntries(
  ["door_left", "door_right", "crest", "ring", "rays", "scroll", "sand_puff", "frame_corner"].map((k) => [k, `${A}ui/ornaments/${k}.webp`]),
);

/** 📖 لوحة مشهد القصة في نافذة الفصول (js/story.js → scene.id) بدل الإيموجي الكبير */
export const STORY_SCENE_ART = {
  wadi_intro: STORY_ART.wadi,
  wadi_danger: STORY_ART.night_wolves,
  palace_discover: STORY_ART.palace_ruins,
  palace_treasure: STORY_ART.win_palace_ruins,
  mountain_climb: STORY_ART.mountain,
  mountain_victory: STORY_ART.win_mountain,
  plains_expansion: STORY_ART.plains,
  throne_arrival: STORY_ART.throne,
  throne_coronation: STORY_ART.win_epilogue,
  epilogue_coronation: STORY_ART.win_epilogue,
};

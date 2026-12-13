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

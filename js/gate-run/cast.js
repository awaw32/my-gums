/**
 * 🎭 من يقف في طريقك: لكل مبنى حارسه وحشده، بترتيب مباني القرى في js/story.js.
 * الأسماء أسماء مجسمات في models.js (FOES). horde: [الأكثرية، من يتخللهم].
 */
const CAST = [
  // الوادي
  ["wolf", ["wolf", "thief"]],
  ["scorpion", ["scorpion", "thief"]],
  ["thief", ["thief", "wolf"]],
  ["sandGolem", ["scorpion", "wolf"]],
  ["redScorpion", ["scorpion", "redScorpion"]],
  // أطلال القصر
  ["ghost", ["ghost", "shadowKnight"]],
  ["shadowKnight", ["shadowKnight", "ghost"]],
  ["sandSorcerer", ["ghost", "sandSorcerer"]],
  ["palaceGuard", ["palaceGuard", "ghost"]],
  ["palaceBoss", ["palaceGuard", "shadowKnight"]],
  // الجبل
  ["axeman", ["axeman", "wolf"]],
  ["ironKnight", ["ironKnight", "axeman"]],
  ["eagle", ["axeman", "eagle"]],
  ["dragon", ["ironKnight", "axeman"]],
  ["mountainGolem", ["axeman", "ironKnight"]],
  // السهول
  ["raider", ["raider", "thief"]],
  ["armoredKnight", ["armoredKnight", "raider"]],
  ["warMage", ["raider", "warMage"]],
  ["raider", ["raider", "armoredKnight"]],
  ["plainsBoss", ["armoredKnight", "raider"]],
  // العرش
  ["royalRebel", ["royalRebel", "raider"]],
  ["ironKnight", ["ironKnight", "royalRebel"]],
  ["darkSorcerer", ["throneGuard", "darkSorcerer"]],
  ["eagle", ["throneGuard", "eagle"]],
  ["throneBoss", ["throneGuard", "darkSorcerer"]],
];

export function castFor(level) {
  const [boss, horde] = CAST[Math.max(0, Math.min(CAST.length - 1, Math.floor(Number(level) || 1) - 1))];
  return { boss, horde };
}

/** 🎞️ رسمة الحارس: لوحة حركته نفسها على الخريطة (assets/images/map/anim، 8 إطارات) */
export const BOSS_FRAMES = 8;
const BOSS_ART = {
  wolf: "monster-1", scorpion: "desert-scorpion", thief: "desert-thief", sandGolem: "giant-sand", redScorpion: "scorpion-elite",
  ghost: "palace-ghost", shadowKnight: "shadow-knight", sandSorcerer: "sand-sorcerer", palaceGuard: "fleet-knight", palaceBoss: "palace-boss",
  axeman: "mountain-warrior", ironKnight: "iron-knight", eagle: "mountain-eagle", dragon: "sand-dragon", mountainGolem: "cave-magma-golem",
  raider: "bandit-br", armoredKnight: "armored-knight", warMage: "war-sorcerer", plainsBoss: "plains-boss",
  royalRebel: "royal-rebel", darkSorcerer: "dark-sorcerer", throneBoss: "final-boss",
};
export const bossArtSrc = (kind) => (BOSS_ART[kind] ? `assets/images/map/anim/${BOSS_ART[kind]}.webp` : null);

/** إطار اللوحة: 0-3 مشي، 4 وقوف، 5 يرفع سلاحه، 6 يضرب، 7 يتألم */
export function bossFrame({ wind = 0, slam = 0, down = false, moving = false, time = 0 } = {}) {
  if (down) return 7;
  if (slam > 0.35) return 6;
  if (wind > 0.1) return 5;
  return moving ? Math.floor(time * 6) % 4 : 4;
}

/** صفوف جيشك: يترقى صفًا كلما انكسر عائق في المسار الأيمن */
export const ARMY_NAMES = ["محاربون", "نبّالة", "حملة الدروع", "فرسان"];

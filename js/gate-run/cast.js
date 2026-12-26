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

/** صفوف جيشك: يترقى صفًا كلما انكسر عائق في المسار الأيمن */
export const ARMY_NAMES = ["محاربون", "نبّالة", "حملة الدروع", "فرسان"];

/**
 * 🎒 ui-item-icons.js — خريطة أيقونات العناصر القابلة للتداول
 *
 * السوق كان يعرض إيموجي (🗡️ 🛡️ 💎) داخل بطاقات عاجية فاخرة، فيبدو غير متسق
 * مع بقية الواجهة التي تستخدم صوراً حقيقية. هذه الخريطة تربط `itemId` بملف
 * الصورة الجاهز في `assets/images/items/`، وتُرجع إيموجي العنصر كخطة بديلة
 * فقط إن غاب الملف — فلا تتعطل البطاقة أبداً.
 */

const ITEM_ICON_FILES = {
  bandage:         'assets/images/items/bandage.png',
  heal_potion:     'assets/images/items/heal_potion.png',
  fire_sword:      'assets/images/items/fire_sword.png',
  iron_sword:      'assets/images/items/iron_sword.png',
  desert_scimitar: 'assets/images/items/desert_scimitar.jpg',
  desert_shield:   'assets/images/items/desert_shield.png',
  power_helmet:    'assets/images/items/power_helmet.png',
  xp_scroll:       'assets/images/items/xp_scroll.png',
  power_gem:       'assets/images/items/power_gem.png',
  arena_ticket:    'assets/images/items/arena_ticket.png',
  tower_blueprint: 'assets/images/items/tower_blueprint.png',
};

/**
 * صورة العنصر إن وُجدت، وإلا `null` ليستخدم العرض الإيموجي.
 * @param {string} itemId
 * @returns {string|null}
 */
export function itemIconSrc(itemId) {
  if (!itemId) return null;
  const direct = ITEM_ICON_FILES[itemId];
  if (direct) return direct;
  // توليد مسار افتراضي بنمط snake_case كما في بقية الأصول
  const snake = String(itemId).replace(/-/g, '_');
  return ITEM_ICON_FILES[snake] || null;
}

/** هل لهذا العنصر صورة جاهزة؟ */
export function hasItemIcon(itemId) {
  return !!itemIconSrc(itemId);
}

export { ITEM_ICON_FILES };

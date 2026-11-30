/* global ImageResolver, IMG */
/**
 * config/images.missing.js
 * ---------------------------------------------------------------------------
 * رقعة إضافية (drop-in) لمفاتيح الصور الناقصة أو المكسورة في config/images.js
 *
 * لماذا ملف منفصل؟ لأن المشروع يمنع تعديل الأصول/الملفات القائمة — هذا الملف
 * يُضاف فقط، ولا يغيّر سطرًا واحدًا في config/images.js.
 *
 * التركيب: أضف السطر التالي في index.html بعد <script src="config/images.js">
 *     <script src="config/images.missing.js"></script>
 * ويعمل تلقائيًا: يمدّ ImageResolver._local و IMG بالمفاتيح الجديدة.
 * ---------------------------------------------------------------------------
 */
(function () {
  // مفاتيح موجودة على القرص لكن مكسورة في config/images.js
  // (الـ resolver كان يبحث عن assets/images/artifacts.png بدل resources/artifacts_32.png)
  const FIXED = {
    artifactsIcon: 'assets/images/resources/artifacts_32_hd.png',
    desertGemIcon: 'assets/images/resources/desertgem_32_hd.png'
  };

  // وحدات جيش جديدة (تنتظر الصور من assets/prompts/generation-pack.json)
  const PLAYER_UNITS = {
    'spearman-guard': 'assets/images/army/spearman_guard_96.png',
    'horse-lancer': 'assets/images/army/horse_lancer_96.png',
    'siege-engineer': 'assets/images/army/siege_engineer_96.png',
    'royal-guard': 'assets/images/army/royal_guard_96.png',
    'bedouin-scout': 'assets/images/army/bedouin_scout_96.png',
    'caravan-merchant': 'assets/images/army/caravan_merchant_96.png',
    'falconer': 'assets/images/army/falconer_96.png',
    'shield-bearer': 'assets/images/army/shield_bearer_96.png'
  };

  // أعداء بلا صورة اليوم.
  // العُرف في المشروع: المفتاح kebab-case والملف snake_case
  // (سابقة قائمة: الملف scorpion_elite_96.png ← المفتاح "scorpion-elite").
  // المفتاح = معرّف العدو في server/data/enemies.js بعد تحويل _ إلى -
  const ENEMIES = {
    'desert-scorpion': 'assets/images/monsters/desert_scorpion_96.png',
    'desert-thief': 'assets/images/monsters/desert_thief_96.png',
    'palace-ghost': 'assets/images/monsters/palace_ghost_96.png',
    'shadow-knight': 'assets/images/monsters/shadow_knight_96.png',
    'sand-sorcerer': 'assets/images/monsters/sand_sorcerer_96.png',
    'mountain-warrior': 'assets/images/monsters/mountain_warrior_96.png',
    'iron-knight': 'assets/images/monsters/iron_knight_96.png',
    'mountain-eagle': 'assets/images/monsters/mountain_eagle_96.png',
    'armored-knight': 'assets/images/monsters/armored_knight_96.png',
    'war-sorcerer': 'assets/images/monsters/war_sorcerer_96.png',
    'royal-rebel': 'assets/images/monsters/royal_rebel_96.png',
    'fleet-knight': 'assets/images/monsters/fleet_knight_96.png',
    'dark-sorcerer': 'assets/images/monsters/dark_sorcerer_96.png'
  };

  // الزعماء الخمسة (صورهم موجودة في scratch/ لكنها غير مربوطة بالمشروع)
  const BOSSES = {
    'wadi-boss': 'assets/images/bosses/wadi_boss_96.png',
    'palace-boss': 'assets/images/bosses/palace_boss_96.png',
    'mountain-boss': 'assets/images/bosses/mountain_boss_96.png',
    'plains-boss': 'assets/images/bosses/plains_boss_96.png',
    'final-boss': 'assets/images/bosses/final_boss_96.png'
  };

  // موارد بديلة عالية الجودة (البديل الحالي SVG مسطّح)
  const RESOURCES_HD = {
    resourceWaterHD: 'assets/images/resources/water_32_hd.png',
    resourceSaltHD: 'assets/images/resources/salt_32_hd.png',
    resourceLeatherHD: 'assets/images/resources/leather_32_hd.png',
    resourceCopperHD: 'assets/images/resources/copper_32_hd.png',
    resourceHerbsHD: 'assets/images/resources/herbs_32_hd.png'
  };

  const UI = {
    uiPanel9Slice: 'assets/images/ui/panel_9slice.png',
    uiButtonGold: 'assets/images/ui/button_gold.png',
    uiBossBanner: 'assets/images/ui/boss_banner.png',
    // 🖼️ لوحات شاشات موحّدة (السوق · المهام · الإنجازات)
    screenMarket: 'assets/images/ui/screen_market.jpg',
    screenQuests: 'assets/images/ui/screen_quests.jpg',
    screenAchievements: 'assets/images/ui/screen_achievements.jpg',
    screenInventory: 'assets/images/ui/screen_inventory.jpg'
  };

  const ALL = Object.assign(
    {}, FIXED, PLAYER_UNITS, ENEMIES, BOSSES, RESOURCES_HD, UI
  );

  // حقن خفيف: نضيف فقط ما لم يكن موجودًا، حتى لا نكسر أي مفتاح قائم.
  if (typeof ImageResolver !== 'undefined' && ImageResolver._local) {
    Object.keys(ALL).forEach(function (k) {
      if (!ImageResolver._local[k]) ImageResolver._local[k] = ALL[k];
    });
  }
  if (typeof IMG !== 'undefined') {
    Object.keys(ALL).forEach(function (k) {
      if (!IMG[k]) IMG[k] = null; // null = استخدم الملف المحلي
    });
  }

  // متاح لأي كود آخر: ImageResolver.src(ImageArt.missing.final_boss)
  window.ImageArt = window.ImageArt || {};
  window.ImageArt.missing = ALL;
})();

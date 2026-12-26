"use strict";

/**
 * =============================================================================
 *  🎒 نظام الشنطة (Loadout) — ملك الصحراء v2
 * =============================================================================
 *  اللاعب يستطيع:
 *  1. صنع الشنطة من الموارد (جلود، نحاس، أعشاب، طعام، ذهب)
 *  2. ترقية الشنطة — كل مستوى يزيد عدد الأسلحة والعناصر
 *  3. تجهيز السلاح من مخزون الأسلحة — لكل نمط (استخراج/حشد/كهف) عتاده الخاص
 *  4. تجهيز العناصر من المخزون (باندج، جرعة، درع، خوذة، إلخ)
 *  5. الدخول لأي نمط بالعتاد المختار
 *
 *  مستويات الشنطة:
 *    LV0 — غير موجودة (لم يصنعها اللاعب بعد)
 *    LV1 — سلاح واحد + عنصرين
 *    LV2 — سلاح واحد + 4 عناصر
 *    LV3 — سلاحان + 6 عناصر
 *    LV4 — سلاحان + 8 عناصر
 *    LV5 — 3 أسلحة + 10 عناصر
 * =============================================================================
 */

import { ModeProgress } from "./mode-progress.js";

export class LoadoutManager {
  constructor(economy, inventory, army) {
    this.economy = economy;
    this.inventory = inventory;
    this.army = army;

    // ── مستوى الشنطة: 0 = غير موجودة، 1-5 = مستويات —──
    this.bagLevel = 0;

    // ── عتاد مستقل لكل نمط: تغيير عتاد الحشد لا يمسّ عتاد الكهف أو الاستخراج ──
    // (كانت قائمة واحدة مشتركة، فما تجهّزه لنمط يدخل معك نمطًا آخر لا يقبله)
    this.loadouts = {};
    for (const m of LoadoutManager.MODES) this.loadouts[m] = { weapons: [], items: [] };
    this.mode = LoadoutManager.MODES[0];
    this._healCooldown = 0;
    // 🏆 تقدم الأنماط وتحدياتها اليومية (يُحفظ مع الشنطة)
    this.progress = new ModeProgress();
  }

  static MODES = ["extraction", "horde", "cave"];

  /** يختار النمط الذي تعمل عليه دوال التجهيز */
  setMode(modeName) {
    if (!LoadoutManager.MODES.includes(modeName)) return;
    this.mode = modeName;
    this._pruneCurrent();
  }

  get _current() {
    if (!this.loadouts[this.mode]) this.loadouts[this.mode] = { weapons: [], items: [] };
    return this.loadouts[this.mode];
  }

  // واجهة متوافقة مع الكود القديم: تعمل على عتاد النمط الحالي
  get equippedWeapons() { return this._current.weapons; }
  set equippedWeapons(v) { this._current.weapons = Array.isArray(v) ? v : []; }
  get equippedItems() { return this._current.items; }
  set equippedItems(v) { this._current.items = Array.isArray(v) ? v : []; }

  /** يحذف من عتاد النمط ما لم يعد مسموحًا (عنصر لا يخص النمط، أو فوق سعة الشنطة) */
  _pruneCurrent() {
    const cur = this._current;
    const tags = LoadoutManager.MODE_ITEM_TAGS[this.mode] || [];
    cur.items = [...new Set(cur.items)].filter(id => tags.includes(id)).slice(0, this.maxItems);
    cur.weapons = [...new Set(cur.weapons)].slice(0, this.maxWeapons);
  }

  // ═══════════════════════════════════════════════════════════════════
  //  📊 إحصائيات الشنطة
  // ═══════════════════════════════════════════════════════════════════

  static BAG_STATS = {
    0: { maxWeapons: 0, maxItems: 0, name: "—", icon: "👜" },
    1: { maxWeapons: 1, maxItems: 2, name: "شنطة جلدية", icon: "👜", img: "assets/images/items/bag_1.webp" },
    2: { maxWeapons: 1, maxItems: 4, name: "شنطة مسافرة", icon: "👝", img: "assets/images/items/bag_2.webp" },
    3: { maxWeapons: 2, maxItems: 6, name: "حقيبة قافلة", icon: "🧳", img: "assets/images/items/bag_3.webp" },
    4: { maxWeapons: 2, maxItems: 8, name: "صندوق تاجر", icon: "📦", img: "assets/images/items/bag_4.webp" },
    5: { maxWeapons: 3, maxItems: 10, name: "خزنة السلطان", icon: "👑", img: "assets/images/items/bag_5.webp" },
  };

  /** تكاليف الصناعة لكل مستوى (من الموارد الخام) — منحنى تدريجي */
  static BAG_CRAFT_COSTS = {
    1: { gold: 50,   food: 30,  leather: 5 },
    2: { gold: 150,  food: 60,  leather: 15, copper: 5 },
    3: { gold: 400,  food: 120, leather: 30, copper: 15, herbs: 5 },
    4: { gold: 800,  food: 250, leather: 60, copper: 30, herbs: 15 },
    5: { gold: 1500, food: 500, leather: 120, copper: 60, herbs: 30, gems: 20 },
  };

  get stats() {
    return LoadoutManager.BAG_STATS[this.bagLevel] || LoadoutManager.BAG_STATS[0];
  }

  get maxWeapons() { return this.stats.maxWeapons; }
  get maxItems()   { return this.stats.maxItems; }
  get bagName()    { return this.stats.name; }
  get bagIcon()    { return this.stats.icon; }
  /** صورة الشنطة المرسومة لمستواها (لوحة 17 ديسمبر) أو null */
  get bagImg()     { return this.stats.img || null; }
  get hasBag()     { return this.bagLevel >= 1; }
  get isMaxLevel() { return this.bagLevel >= 5; }

  // ═══════════════════════════════════════════════════════════════════
  //  🔨 صناعة الشنطة
  // ═══════════════════════════════════════════════════════════════════

  canCraftBag(targetLevel = this.bagLevel + 1) {
    if (targetLevel > 5) return false;
    if (targetLevel <= this.bagLevel) return false;
    const cost = LoadoutManager.BAG_CRAFT_COSTS[targetLevel];
    if (!cost) return false;
    for (const [res, amt] of Object.entries(cost)) {
      if (!this.economy.canAfford(res, amt)) return false;
    }
    return true;
  }

  craftBag() {
    const targetLevel = this.bagLevel + 1;
    if (!this.canCraftBag(targetLevel)) return false;
    const cost = LoadoutManager.BAG_CRAFT_COSTS[targetLevel];
    for (const [res, amt] of Object.entries(cost)) {
      this.economy.spend(res, amt);
    }
    this.bagLevel = targetLevel;
    return true;
  }

  /** وصف تكاليف الصناعة/الترقية الحالية */
  getCraftCostDescription(targetLevel = this.bagLevel + 1) {
    const cost = LoadoutManager.BAG_CRAFT_COSTS[targetLevel];
    if (!cost) return "المستوى الأقصى ✅";
    return Object.entries(cost).map(([res, amt]) => {
      const icons = { gold: '🪙', food: '🌾', leather: '🟫', copper: '🟠', herbs: '🌿', gems: '💎' };
      return `${icons[res] || '•'} ${amt}`;
    }).join(' + ');
  }

  // ═══════════════════════════════════════════════════════════════════
  //  🗡️ تجهيز الأسلحة
  // ═══════════════════════════════════════════════════════════════════

  /** إرجاع الأسلحة المملوكة فقط */
  getOwnedWeapons() {
    return (this.army?.weapons || []).filter(w => w.owned);
  }

  canEquipWeapon(weaponId) {
    if (!this.hasBag) return false;
    if (this.equippedWeapons.length >= this.maxWeapons) return false;
    if (this.equippedWeapons.includes(weaponId)) return false;
    const weapon = (this.army?.weapons || []).find(w => w.id === weaponId);
    return weapon && weapon.owned;
  }

  equipWeapon(weaponId) {
    if (!this.canEquipWeapon(weaponId)) return false;
    this.equippedWeapons.push(weaponId);
    return true;
  }

  unequipWeapon(weaponId) {
    const idx = this.equippedWeapons.indexOf(weaponId);
    if (idx === -1) return false;
    this.equippedWeapons.splice(idx, 1);
    return true;
  }

  isWeaponEquipped(weaponId) {
    return this.equippedWeapons.includes(weaponId);
  }

  /** إرجاع أول سلاح مجهز (للاستخدام في القتال) */
  getPrimaryWeapon() {
    if (this.equippedWeapons.length === 0) return null;
    const wid = this.equippedWeapons[0];
    return (this.army?.weapons || []).find(w => w.id === wid) || null;
  }

  // ═══════════════════════════════════════════════════════════════════
  //  📦 تجهيز العناصر من المخزون
  // ═══════════════════════════════════════════════════════════════════

  /** العناصر التي يمكن تجهيزها في الشنطة */
  static LOADOUT_ITEMS = [
    'bandage', 'heal_potion', 'fire_sword', 'desert_shield',
    'power_helmet', 'power_gem', 'iron_sword',
  ];

  /**
   * عناصر كل نمط — لكل نمط هويته:
   *  استخراج: نجاة وجمع (علاج، درع، جوهرة القوة لمضاعفة الذهب)
   *  حشد: قتال جماعي (سيوف، خوذة القوة لجيشك، علاج)
   *  كهف: استكشاف (سيوف، درع، علاج، جوهرة القوة للكنوز)
   * لفافة الخبرة خرجت من الشنطة: كانت تمنح خبرتها عند كل دخول دون أن تُستهلك.
   */
  static MODE_ITEM_TAGS = {
    extraction: ['bandage', 'heal_potion', 'desert_shield', 'power_gem'],
    horde:      ['bandage', 'heal_potion', 'fire_sword', 'power_helmet', 'iron_sword'],
    cave:       ['bandage', 'heal_potion', 'fire_sword', 'desert_shield', 'power_gem', 'iron_sword'],
  };

  /** عناصر العلاج تُستهلك تلقائيًا داخل النمط حين ينخفض دم القائد */
  static HEAL_ITEMS = ['heal_potion', 'bandage'];
  static AUTO_HEAL_RATIO = 0.35;

  getOwnedItems() {
    const items = this.inventory?.items || {};
    return Object.entries(items)
      .filter(([id, data]) => data.count > 0 && LoadoutManager.LOADOUT_ITEMS.includes(id))
      .map(([id, data]) => ({ id, count: data.count, level: data.level }));
  }

  /** العناصر المتاحة لتجهيزها حسب النمط */
  getAvailableItemsForMode(modeName) {
    const tags = LoadoutManager.MODE_ITEM_TAGS[modeName] || LoadoutManager.LOADOUT_ITEMS;
    const owned = this.getOwnedItems();
    return owned.filter(item => tags.includes(item.id));
  }

  canEquipItem(itemId, modeName = this.mode) {
    if (!this.hasBag) return false;
    if (this.equippedItems.length >= this.maxItems) return false;
    if (this.equippedItems.includes(itemId)) return false;
    // تحقق من أن العنصر موجود في المخزون
    const item = this.inventory?.items?.[itemId];
    if (!item || item.count <= 0) return false;
    // تحقق من توافق العنصر مع النمط (إذا وُجد النمط)
    if (modeName) {
      const tags = LoadoutManager.MODE_ITEM_TAGS[modeName] || [];
      if (!tags.includes(itemId)) return false;
    }
    return true;
  }

  equipItem(itemId, modeName = this.mode) {
    if (modeName !== this.mode) this.setMode(modeName);
    if (!this.canEquipItem(itemId, modeName)) return false;
    this.equippedItems.push(itemId);
    return true;
  }

  unequipItem(itemId) {
    const idx = this.equippedItems.indexOf(itemId);
    if (idx === -1) return false;
    this.equippedItems.splice(idx, 1);
    return true;
  }

  isItemEquipped(itemId) {
    return this.equippedItems.includes(itemId);
  }

  /** تجهيز العناصر تلقائياً (بقدر المستطاع) */
  autoEquip(modeName = this.mode) {
    this.setMode(modeName);
    this.equippedItems = [];
    const available = this.getAvailableItemsForMode(modeName);
    for (const item of available) {
      if (this.equippedItems.length >= this.maxItems) break;
      if (!this.equippedItems.includes(item.id)) {
        this.equippedItems.push(item.id);
      }
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  //  🎯 تطبيق العتاد على العالم بعد بدء النمط
  // ═══════════════════════════════════════════════════════════════════
  /**
   * يُستدعى بعد mode.init() (الذي يعيد بناء الجيش ويملأ الدم)، فتبقى البونصات.
   * كل البونصات مؤقتة للنمط: world-modes.js يحفظ حالة القائد والجيش والمضاعف
   * قبل الدخول ويعيدها عند الخروج، فلا تتراكم من نمط لآخر.
   */
  applyToWorld(world, modeName = this.mode) {
    if (!world) return;
    this.setMode(modeName);

    const primary = this.getPrimaryWeapon();
    if (primary) {
      world._equippedWeapon = primary.id;
      if (world.syncWeaponVisuals) world.syncWeaponVisuals();
    }

    this._applyItemEffects(world);

    world._loadoutItems = [...this.equippedItems];
    world._loadoutBagLevel = this.bagLevel;
    this._healCooldown = 0;
  }

  /**
   * بونصات دائمة طوال النمط فقط (السيوف/الدرع/الخوذة/الجوهرة). عناصر العلاج
   * لا تُطبّق هنا: الدخول يملأ الدم أصلًا، فتُستخدم لاحقًا عبر tick().
   */
  _applyItemEffects(world) {
    if (!world || !world.leader) return;
    const b = this.getActiveBonuses();
    if (b.damage) world.leader.upgradeDmg = (world.leader.upgradeDmg || 0) + b.damage;
    world._loadoutDefense = b.defense || 0; // 🛡️ يُجمع مع بقية الدفاع في WorldMap._syncBonuses
    if (b.armyBonus && world.armyUnits) {
      for (const u of world.armyUnits) u.dmgBonus = (u.dmgBonus || 0) + b.armyBonus;
    }
    if (b.multiplier > 1 && this.economy) {
      this.economy.multiplier = Math.max(this.economy.multiplier || 1, b.multiplier);
    }
  }

  /**
   * يُستدعى كل إطار داخل النمط: إن نزل دم القائد تحت 35% يُستهلك عنصر علاج
   * مجهّز واحد من المخزون (inventory.useItem يعالج وينقص العدد).
   */
  /** 🧪 علاج يدوي من زر داخل النمط: أول عنصر علاج مجهَّز ومتوفر */
  useHealNow(world) {
    if (!world?.leader || !world._activeMode || this._healCooldown > 0) return false;
    if (world.leader.hp >= world.leader.maxHp) return false;
    for (const id of LoadoutManager.HEAL_ITEMS) {
      if (!this.equippedItems.includes(id)) continue;
      if ((this.inventory?.items?.[id]?.count || 0) <= 0) continue;
      if (this.inventory.useItem(id, world)) {
        this._healCooldown = 3;
        return true;
      }
    }
    return false;
  }

  /** 🩹 استخدام عنصر علاج بعينه (خانات الباندج/الجرعة داخل النمط) */
  useItemNow(world, id) {
    if (!LoadoutManager.HEAL_ITEMS.includes(id)) return false;
    if (!world?.leader || !world._activeMode || this._healCooldown > 0) return false;
    if (world.leader.hp >= world.leader.maxHp) return false;
    if (!this.equippedItems.includes(id) || (this.inventory?.items?.[id]?.count || 0) <= 0) return false;
    if (!this.inventory.useItem(id, world)) return false;
    this._healCooldown = 3;
    return true;
  }

  /** 🤝 قيمة علاج عنصر حسب مستواه (لإعطائه لحليف في الغارة) */
  giftHealValue(id) {
    const lvl = Math.max(1, this.inventory?.items?.[id]?.level || 1);
    const stats = this._getItemDef(id)?.levelStats || [];
    return (stats[lvl - 1] || stats[0])?.heal || 30;
  }

  /** 🤝 يُنقص عنصرًا أُعطي لحليف (بعد موافقة الخادم فقط) */
  consumeForGift(id) {
    const it = this.inventory?.items?.[id];
    if (!LoadoutManager.HEAL_ITEMS.includes(id) || !it || it.count <= 0) return false;
    it.count--;
    if (it.count <= 0) delete this.inventory.items[id];
    this.inventory._onItemUsed?.(id);
    return true;
  }

  /** عدد عنصر علاج مجهَّز بعينه */
  itemCount(id) {
    return this.equippedItems.includes(id) ? (this.inventory?.items?.[id]?.count || 0) : 0;
  }

  /** عدد عناصر العلاج المجهزة المتوفرة (لزر العلاج) */
  healCount() {
    let n = 0;
    for (const id of LoadoutManager.HEAL_ITEMS) {
      if (this.equippedItems.includes(id)) n += this.inventory?.items?.[id]?.count || 0;
    }
    return n;
  }

  tick(world, dt = 0) {
    if (!world?.leader || !world._activeMode) return false;
    this._healCooldown = Math.max(0, this._healCooldown - dt);
    if (this._healCooldown > 0) return false;
    const { hp, maxHp } = world.leader;
    if (!(maxHp > 0) || hp <= 0 || hp / maxHp >= LoadoutManager.AUTO_HEAL_RATIO) return false;
    for (const id of LoadoutManager.HEAL_ITEMS) {
      if (!this.equippedItems.includes(id)) continue;
      if ((this.inventory?.items?.[id]?.count || 0) <= 0) continue;
      if (this.inventory.useItem(id, world)) {
        this._healCooldown = 3;
        return true;
      }
    }
    return false;
  }

  /** الحصول على تعريف العنصر من inventory */
  _getItemDef(itemId) {
    try {
      // نستورد ITEM_DEFS من inventory.js
      const ITEM_DEFS_MAP = {
        bandage: { levelStats: [{ heal: 30 }, { heal: 60 }, { heal: 100 }] },
        heal_potion: { levelStats: [{ heal: 50 }, { heal: 100 }, { heal: 200 }] },
        fire_sword: { levelStats: [{ damage: 100 }, { damage: 200 }, { damage: 350 }] },
        iron_sword: { levelStats: [{ damage: 150 }, { damage: 300 }, { damage: 500 }] },
        desert_shield: { levelStats: [{ defense: 20 }, { defense: 35 }, { defense: 50 }] },
        power_helmet: { levelStats: [{ bonus: 50 }, { bonus: 100 }, { bonus: 180 }] },
        power_gem: { levelStats: [{ multiplier: 2 }, { multiplier: 3 }, { multiplier: 5 }] },
        arena_ticket: { levelStats: [{}] },
        tower_blueprint: { levelStats: [{}] },
      };
      return ITEM_DEFS_MAP[itemId] || null;
    } catch {
      return null;
    }
  }

  /**
   * ملخص البونصات النشطة من العناصر المجهزة
   */
  getActiveBonuses() {
    const bonuses = { damage: 0, defense: 0, armyBonus: 0, multiplier: 1, heal: 0 };
    for (const itemId of this.equippedItems) {
      const def = this.inventory?.items?.[itemId];
      if (!def || def.count <= 0) continue;
      const itemDef = this._getItemDef(itemId);
      if (!itemDef) continue;
      const level = (def.level || 1) - 1;
      const stats = itemDef.levelStats?.[level] || itemDef.levelStats?.[0];
      if (!stats) continue;
      if (stats.damage) bonuses.damage += stats.damage;
      if (stats.defense) bonuses.defense += stats.defense;
      if (stats.bonus) bonuses.armyBonus += stats.bonus;
      if (stats.multiplier) bonuses.multiplier = Math.max(bonuses.multiplier, stats.multiplier);
      if (stats.heal) bonuses.heal += stats.heal;
    }
    return bonuses;
  }

  // ═══════════════════════════════════════════════════════════════════
  //  💾 حفظ وتحميل
  // ═══════════════════════════════════════════════════════════════════

  getSaveData() {
    const loadouts = {};
    for (const [m, l] of Object.entries(this.loadouts)) {
      loadouts[m] = { weapons: [...l.weapons], items: [...l.items] };
    }
    return {
      bagLevel: this.bagLevel,
      mode: this.mode,
      loadouts,
      progress: this.progress.getSaveData(),
      // للتوافق مع الحفظ القديم (قائمة واحدة)
      equippedWeapons: [...this.equippedWeapons],
      equippedItems: [...this.equippedItems],
    };
  }

  loadState(data) {
    if (!data) return;
    this.bagLevel = data.bagLevel || 0;
    const arr = (v) => (Array.isArray(v) ? v.filter(x => typeof x === "string").slice(0, 20) : []);
    for (const m of LoadoutManager.MODES) {
      const l = data.loadouts?.[m];
      // حفظ قديم بلا loadouts: نوزّع القائمة المشتركة على كل نمط، وتنقّيها setMode
      this.loadouts[m] = l
        ? { weapons: arr(l.weapons), items: arr(l.items) }
        : { weapons: arr(data.equippedWeapons), items: arr(data.equippedItems) };
    }
    for (const m of LoadoutManager.MODES) { this.mode = m; this._pruneCurrent(); }
    this.mode = LoadoutManager.MODES.includes(data.mode) ? data.mode : LoadoutManager.MODES[0];
    if (data.progress) this.progress.loadState(data.progress);
  }
}

"use strict";

/**
 * نظام المخزون والشنطة - ملك الصحراء
 * شنطة محدودة الحجم، صناعة، تطوير، إسقاط، التقاط، علاج الآخرين
 */

// ═══════════════════════════════════════════════════════════════════
//  تعريف الأدوات — كل أداة لها وزن ومستوى أقصى
// ═══════════════════════════════════════════════════════════════════
export const ITEM_DEFS = {
  // ── أدوات علاج ──
  bandage: {
    id: "bandage",
    name: "باندج",
    icon: "🩹",
    category: "healing",
    weight: 1,
    maxLevel: 3,
    dropSize: 12,
    description: "يعالج 30 HP — تقدر تعالج لاعب ثاني",
    levelStats: [
      { heal: 30, name: "باندج عادي" },
      { heal: 60, name: "باندج محسن" },
      { heal: 100, name: "باندج متقدم" },
    ],
    upgradeCost: [
      null,
      { gold: 25, food: 10 },
      { gold: 80, food: 30, gems: 3 },
    ],
  },
  heal_potion: {
    id: "heal_potion",
    name: "جرعة علاج",
    icon: "🧪",
    category: "healing",
    weight: 2,
    maxLevel: 3,
    dropSize: 14,
    description: "يعيد 50 HP للقائد",
    levelStats: [
      { heal: 50, name: "جرعة عادية" },
      { heal: 100, name: "جرعة محسنة" },
      { heal: 200, name: "جرعة متقدمة" },
    ],
    upgradeCost: [
      null,
      { gold: 40, food: 15, scrolls: 3 },
      { gold: 100, food: 40, scrolls: 8, gems: 5 },
    ],
  },

  // ── أدوات قتال ──
  fire_sword: {
    id: "fire_sword",
    name: "سيف ناري",
    icon: "🗡️",
    category: "weapon",
    weight: 3,
    maxLevel: 3,
    dropSize: 16,
    description: "سلاح مؤقت بقوة 100",
    levelStats: [
      { damage: 100, duration: 30000, name: "سيف ناري" },
      { damage: 200, duration: 45000, name: "سيف ناري II" },
      { damage: 350, duration: 60000, name: "سيف ناري III" },
    ],
    upgradeCost: [
      null,
      { gold: 100, hammers: 20, scrolls: 10 },
      { gold: 250, hammers: 50, scrolls: 25, gems: 10 },
    ],
  },
  desert_shield: {
    id: "desert_shield",
    name: "درع صحراوي",
    icon: "🛡️",
    category: "defense",
    weight: 4,
    maxLevel: 3,
    dropSize: 18,
    description: "درع يقلل الضرر 20%",
    levelStats: [
      { defense: 20, duration: 60000, name: "درع عادي" },
      { defense: 35, duration: 90000, name: "درع محسن" },
      { defense: 50, duration: 120000, name: "درع متقدم" },
    ],
    upgradeCost: [
      null,
      { gold: 125, hammers: 25, gems: 8 },
      { gold: 300, hammers: 60, gems: 20 },
    ],
  },
  power_helmet: {
    id: "power_helmet",
    name: "خوذة القوة",
    icon: "⛑️",
    category: "buff",
    weight: 3,
    maxLevel: 3,
    dropSize: 15,
    description: "قوة جيش +50",
    levelStats: [
      { bonus: 50, duration: 60000, name: "خوذة عادية" },
      { bonus: 100, duration: 90000, name: "خوذة محسنة" },
      { bonus: 180, duration: 120000, name: "خوذة متقدمة" },
    ],
    upgradeCost: [
      null,
      { gold: 150, gems: 12, scrolls: 15 },
      { gold: 350, gems: 30, scrolls: 35 },
    ],
  },

  // ── أدوات موارد ──
  xp_scroll: {
    id: "xp_scroll",
    name: "لفافة خبرة",
    icon: "📜",
    category: "resource",
    weight: 1,
    maxLevel: 3,
    dropSize: 10,
    description: "يعطي 500 XP فوراً",
    levelStats: [
      { xp: 500, name: "لفافة عادية" },
      { xp: 1200, name: "لفافة محسنة" },
      { xp: 3000, name: "لفافة متقدمة" },
    ],
    upgradeCost: [
      null,
      { gold: 60, scrolls: 5, food: 20 },
      { gold: 150, scrolls: 15, food: 50 },
    ],
  },
  power_gem: {
    id: "power_gem",
    name: "جوهرة القوة",
    icon: "💎",
    category: "buff",
    weight: 2,
    maxLevel: 3,
    dropSize: 12,
    description: "كل العملات ×2 لمدة 5 دقائق",
    levelStats: [
      { multiplier: 2, duration: 300000, name: "جوهرة عادية" },
      { multiplier: 3, duration: 420000, name: "جوهرة محسنة" },
      { multiplier: 5, duration: 600000, name: "جوهرة متقدمة" },
    ],
    upgradeCost: [
      null,
      { gold: 400, gems: 40, hammers: 30 },
      { gold: 1000, gems: 100, hammers: 75 },
    ],
  },

  // ── أدوات خاصة ──
  arena_ticket: {
    id: "arena_ticket",
    name: "تذكرة ساحة",
    icon: "🎫",
    category: "special",
    weight: 1,
    maxLevel: 1,
    dropSize: 8,
    description: "الغارة التالية تبدأ بزعيم أضعف 25%",
    levelStats: [{ name: "تذكرة ساحة" }],
    upgradeCost: [null],
  },
  tower_blueprint: {
    id: "tower_blueprint",
    name: "مخطط برج",
    icon: "📐",
    category: "special",
    weight: 2,
    maxLevel: 1,
    dropSize: 14,
    description: "يفتح برج دفاع جديد",
    levelStats: [{ name: "مخطط برج" }],
    upgradeCost: [null],
  },
  iron_sword: {
    id: "iron_sword",
    name: "سيف حديدي",
    icon: "🗡️",
    category: "weapon",
    weight: 3,
    maxLevel: 3,
    dropSize: 16,
    description: "سيف حديدي ثقيل بضرر عالي",
    levelStats: [
      { damage: 150, duration: 30000, name: "سيف حديدي" },
      { damage: 300, duration: 45000, name: "سيف حديدي II" },
      { damage: 500, duration: 60000, name: "سيف حديدي III" },
    ],
    upgradeCost: [
      null,
      { gold: 150, hammers: 30, scrolls: 12 },
      { gold: 350, hammers: 75, scrolls: 30, gems: 12 },
    ],
  },
};

// ═══════════════════════════════════════════════════════════════════
//  وصفات الصناعة
// ═══════════════════════════════════════════════════════════════════
export const RECIPES = [
  // 🌿🧂 الأعشاب والملح يدخلان في الوصفات — كانتا مادتين بلا أي مصروف
  {
    id: "r1", name: "باندج", icon: "🩹", product: "bandage",
    ingredients: { gold: 5, food: 3, herbs: 1 },
    description: "يعالج 30 HP — تقدر تعالج لاعب ثاني",
  },
  {
    id: "r2", name: "جرعة علاج", icon: "🧪", product: "heal_potion",
    ingredients: { gold: 10, food: 5, herbs: 2 },
    description: "يعيد 50 HP للقائد",
  },
  // 🧂 وصفات موارد (resourceOutput): الناتج يذهب إلى المحفظة لا إلى الشنطة
  {
    id: "r11", name: "تدبير الجلود", icon: "🧂", product: null, resourceOutput: { leather: 2 },
    ingredients: { salt: 5, leather: 1 },
    description: "جلد واحد + 5 ملح = جلدان مدبّران",
  },
  {
    id: "r12", name: "تنقية النحاس", icon: "⛏️", product: null, resourceOutput: { copper: 5 },
    ingredients: { salt: 2, copper: 3 },
    description: "3 نحاس + 2 ملح = 5 نحاس مصفّى",
  },
  {
    id: "r3", name: "سيف ناري", icon: "🗡️", product: "fire_sword",
    ingredients: { gold: 50, hammers: 10, scrolls: 5 },
    description: "سلاح مؤقت بقوة 100",
  },
  {
    id: "r4", name: "درع صحراوي", icon: "🛡️", product: "desert_shield",
    ingredients: { gold: 80, hammers: 15, gems: 5 },
    description: "درع يقلل الضرر 20%",
  },
  {
    id: "r5", name: "خوذة القوة", icon: "⛑️", product: "power_helmet",
    ingredients: { gold: 100, gems: 8, scrolls: 12 },
    description: "قوة جيش +50",
  },
  {
    id: "r6", name: "لفافة خبرة", icon: "📜", product: "xp_scroll",
    ingredients: { gold: 40, scrolls: 3, food: 10 },
    description: "يعطي 500 XP فوراً",
  },
  {
    id: "r7", name: "جوهرة القوة", icon: "💎", product: "power_gem",
    ingredients: { gold: 250, gems: 25, hammers: 20, scrolls: 10 },
    description: "كل العملات ×2 لمدة 5 دقائق",
  },
  {
    id: "r8", name: "تذكرة ساحة", icon: "🎫", product: "arena_ticket",
    ingredients: { gold: 25, food: 15 },
    description: "الغارة التالية تبدأ بزعيم أضعف 25%",
  },
  {
    id: "r9", name: "مخطط برج", icon: "📐", product: "tower_blueprint",
    ingredients: { gold: 150, hammers: 25, scrolls: 15, gems: 4 },
    description: "يفتح برج دفاع جديد",
  },
  {
    id: "r10", name: "سيف حديدي", icon: "🗡️", product: "iron_sword",
    ingredients: { gold: 125, hammers: 20, scrolls: 8, gems: 3 },
    description: "سيف حديدي ثقيل بقوة 150",
  },
];

// ═══════════════════════════════════════════════════════════════════
//  مدير المخزون
// ═══════════════════════════════════════════════════════════════════
export class InventoryManager {
  constructor(economy) {
    this.economy = economy;
    // items = { "bandage": { count: 3, level: 1 }, ... }
    this.items = {};
    this.maxCapacity = 20; // الحد الأقصى للوزن
    this._onCrafted = null;
    this._onItemDropped = null;
    this._onItemUsed = null;
    this._gemTimer = null;
  }

  // ── حساب الوزن الحالي ──
  get currentWeight() {
    let total = 0;
    for (const [id, data] of Object.entries(this.items)) {
      const def = ITEM_DEFS[id];
      if (def && data.count > 0) {
        total += def.weight * data.count;
      }
    }
    return total;
  }

  get remainingCapacity() {
    return this.maxCapacity - this.currentWeight;
  }

  canCarry(itemId, count = 1) {
    const def = ITEM_DEFS[itemId];
    if (!def) return false;
    return this.currentWeight + (def.weight * count) <= this.maxCapacity;
  }

  // ── ترقية حجم الشنطة ──
  upgradeCapacity(amount) {
    this.maxCapacity += amount;
  }

  // ── الصناعة ──
  getAllRecipes() { return RECIPES; }

  canCraft(recipeId) {
    const r = RECIPES.find(x => x.id === recipeId);
    if (!r) return false;
    // وصفات الموارد (resourceOutput) لا تحتاج سعة شنطة — الناتج إلى المحفظة
    if (r.product && !this.canCarry(r.product, 1)) return false;
    for (const [res, amt] of Object.entries(r.ingredients)) {
      if (!this.economy.canAfford(res, amt)) return false;
    }
    return true;
  }

  craft(recipeId) {
    const r = RECIPES.find(x => x.id === recipeId);
    if (!r) return false;
    if (r.product && !this.canCarry(r.product, 1)) return false;
    for (const [res, amt] of Object.entries(r.ingredients)) {
      if (!this.economy.canAfford(res, amt)) return false;
    }
    for (const [res, amt] of Object.entries(r.ingredients)) {
      this.economy.spend(res, amt);
    }
    if (r.product) this._addItem(r.product, 1);
    if (r.resourceOutput) {
      for (const [res, amt] of Object.entries(r.resourceOutput)) this.economy.addRaw(res, amt);
    }
    if (this._onCrafted) this._onCrafted(r);
    return true;
  }

  // ── إضافة عنصر ──
  _addItem(itemId, count = 1) {
    if (!this.items[itemId]) {
      this.items[itemId] = { count: 0, level: 1 };
    }
    this.items[itemId].count += count;
  }

  // ── عدد عنصر ──
  getItemCount(productId) {
    return this.items[productId]?.count || 0;
  }

  getItemLevel(productId) {
    return this.items[productId]?.level || 1;
  }

  // ── تطوير عنصر ──
  canUpgrade(itemId) {
    const def = ITEM_DEFS[itemId];
    if (!def) return false;
    const current = this.items[itemId];
    if (!current || current.count <= 0) return false;
    if (current.level >= def.maxLevel) return false;
    const cost = def.upgradeCost[current.level];
    if (!cost) return false;
    for (const [res, amt] of Object.entries(cost)) {
      if (!this.economy.canAfford(res, amt)) return false;
    }
    return true;
  }

  upgrade(itemId) {
    const def = ITEM_DEFS[itemId];
    if (!def) return false;
    const current = this.items[itemId];
    if (!current || current.count <= 0 || current.level >= def.maxLevel) return false;
    const cost = def.upgradeCost[current.level];
    if (!cost) return false;
    for (const [res, amt] of Object.entries(cost)) {
      if (!this.economy.canAfford(res, amt)) return false;
    }
    for (const [res, amt] of Object.entries(cost)) {
      this.economy.spend(res, amt);
    }
    current.level++;
    return true;
  }

  // ── استخدام عنصر ──
  useItem(productId, world) {
    if (!this.items[productId] || this.items[productId].count <= 0) return false;
    const def = ITEM_DEFS[productId];
    if (!def) return false;
    const level = this.items[productId].level - 1;
    const stats = def.levelStats[level] || def.levelStats[0];

    switch (productId) {
      case 'bandage':
        // الباندج يُعالج القائد فوراً (يُستهلك في الـ switch ثم في النهاية)
        if (world && world.leader) {
          world.leader.hp = Math.min(world.leader.maxHp, world.leader.hp + stats.heal);
          if (world.store) world.store.set('notification', { text: `🩹 ${stats.name}! +${stats.heal} HP`, t: Date.now() });
        }
        break;

      case 'heal_potion':
        if (world && world.leader) {
          world.leader.hp = Math.min(world.leader.maxHp, world.leader.hp + stats.heal);
          if (world.store) world.store.set('notification', { text: `🧪 ${stats.name}! +${stats.heal} HP`, t: Date.now() });
        }
        break;

      case 'xp_scroll':
        if (this.economy) {
          this.economy.addXp(stats.xp);
          // 🦸 اللفافة تمنح البطل خبرة أيضًا (60%) — كان لا عنصر يسرّع تقدّم البطل
          if (world && world.leader && typeof world.leader.addXp === 'function') {
            world.leader.addXp(Math.round(stats.xp * 0.6));
          }
          if (world && world.store) world.store.set('notification', { text: `📜 ${stats.name}! +${stats.xp} XP`, t: Date.now() });
        }
        break;

      case 'arena_ticket':
        // 🎫 لا رسوم دخول للأنماط، فـ«دخول مجاني» بلا معنى — بدلًا منه: الغارة
        // التالية تبدأ بزعيم أضعف 25% (alliance-manager.startRaid)
        if (world) {
          world._arenaTicket = true;
          if (this.economy) this.economy.arenaTicketReady = true;
          if (world.store) world.store.set('notification', { text: `🎫 تذكرة الساحة: الغارة التالية بزعيم أضعف 25%!`, t: Date.now() });
        }
        break;

      case 'fire_sword':
        if (world && world.leader) {
          world.leader.upgradeDmg += stats.damage;
          setTimeout(() => { if (world.leader) world.leader.upgradeDmg -= stats.damage; }, stats.duration);
          if (world.store) world.store.set('notification', { text: `🗡️ ${stats.name}! +${stats.damage} ضرر`, t: Date.now() });
        }
        break;

      case 'iron_sword':
        if (world && world.leader) {
          world.leader.upgradeDmg += stats.damage;
          setTimeout(() => { if (world.leader) world.leader.upgradeDmg -= stats.damage; }, stats.duration);
          if (world.store) world.store.set('notification', { text: `🗡️ ${stats.name}! +${stats.damage} ضرر`, t: Date.now() });
        }
        break;

      case 'desert_shield':
        if (world && world.leader) {
          world.leader.upgradeDef += stats.defense;
          setTimeout(() => { if (world.leader) world.leader.upgradeDef -= stats.defense; }, stats.duration);
          if (world.store) world.store.set('notification', { text: `🛡️ ${stats.name}! دفاع +${stats.defense}`, t: Date.now() });
        }
        break;

      case 'power_helmet':
        if (world) {
          for (const u of world.armyUnits) u.dmgBonus += stats.bonus;
          setTimeout(() => { for (const u of world.armyUnits) u.dmgBonus = Math.max(0, u.dmgBonus - stats.bonus); }, stats.duration);
          if (world.store) world.store.set('notification', { text: `⛑️ ${stats.name}! +${stats.bonus} قوة`, t: Date.now() });
        }
        break;

      case 'power_gem':
        if (this.economy) {
          if (this._gemTimer) clearTimeout(this._gemTimer);
          this.economy.multiplier = stats.multiplier;
          if (world && world.store) world.store.set('notification', { text: `💎 ${stats.name}! ×${stats.multiplier} كل العملات!`, t: Date.now() });
          this._gemTimer = setTimeout(() => {
            if (this.economy) this.economy.multiplier = 1;
            this._gemTimer = null;
          }, stats.duration);
        }
        break;

      case 'tower_blueprint':
        // 📐 مخطط البرج يرفع baseDef الدائم للبطل (يُحفظ مع البطل) — كان يضيف
        // upgradeDef المؤقت الذي يُصفّر عند إعادة تحميل العالم
        if (world && world.leader) {
          world.leader.baseDef = (world.leader.baseDef || 0) + 20;
          if (world.store) world.store.set('notification', { text: '📐 مخطط برج! دفاع دائم +20', t: Date.now() });
        }
        break;

      default:
        break;
    }

    this.items[productId].count--;
    if (this.items[productId].count <= 0) delete this.items[productId];
    if (this._onItemUsed) this._onItemUsed(productId);
    return true;
  }

  // ── إسقاط عنصر على الأرض ──
  dropItem(itemId, x, y) {
    if (!this.items[itemId] || this.items[itemId].count <= 0) return null;
    const def = ITEM_DEFS[itemId];
    if (!def) return null;
    this.items[itemId].count--;
    const level = this.items[itemId].level;
    if (this.items[itemId].count <= 0) delete this.items[itemId];
    const dropped = {
      id: `${itemId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      itemId,
      level,
      x,
      y,
      size: def.dropSize,
      icon: def.icon,
      name: def.name,
      spawnTime: Date.now(),
    };
    if (this._onItemDropped) this._onItemDropped(dropped);
    return dropped;
  }

  // ── التقاط عنصر من الأرض ──
  pickupItem(droppedItem) {
    const def = ITEM_DEFS[droppedItem.itemId];
    if (!def) return false;
    if (!this.canCarry(droppedItem.itemId, 1)) return false;
    this._addItem(droppedItem.itemId, 1);
    if (this.items[droppedItem.itemId] && droppedItem.level > 1) {
      this.items[droppedItem.itemId].level = Math.max(
        this.items[droppedItem.itemId].level,
        droppedItem.level
      );
    }
    return true;
  }

  // ── حالة الحفظ ──
  getState() {
    return {
      items: { ...this.items },
      maxCapacity: this.maxCapacity,
      recipes: RECIPES.map(r => ({ ...r, canCraft: this.canCraft(r.id) })),
    };
  }

  loadState(saved) {
    if (!saved) return;
    if (saved.items) this.items = { ...saved.items };
    if (saved.maxCapacity) this.maxCapacity = saved.maxCapacity;
  }

  getSaveData() {
    return {
      items: this.items,
      maxCapacity: this.maxCapacity,
    };
  }
}

export { ITEM_DEFS as ITEMS };

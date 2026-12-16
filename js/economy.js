/** معامل مقياس القوة الموحّدة — نسخة واحدة مع power-score.js */
export const POWER_SCALE_K = 36;

export const RESOURCE_TYPES = {
  cash: { name: 'المال', icon: '💵', color: '#2ecc71', format: 'big' },
  gold: { name: 'الذهب', icon: '🪙', color: '#FFD700', format: 'big' },
  gems: { name: 'الجواهر', icon: '💎', color: '#9b59b6', format: 'fixed' },
  hammers: { name: 'المطارق', icon: '🔨', color: '#e74c3c', format: 'big' },
  scrolls: { name: 'المخطوطات', icon: '📜', color: '#f39c12', format: 'big' },
  food: { name: 'الطعام', icon: '🌾', color: '#f1c40f', format: 'big' },
  artifacts: { name: 'قطع أثرية', icon: '🏺', color: '#8e44ad', format: 'fixed' },
  desertGem: { name: 'جوهرة الصحراء', icon: '💠', color: '#00ffff', format: 'fixed' },
  // ==================== 🏜️ موارد الصحراء الجديدة ====================
  water: { name: 'ماء', icon: '💧', color: '#3498db', format: 'big' },
  salt: { name: 'ملح', icon: '🧂', color: '#ecf0f1', format: 'big' },
  leather: { name: 'جلود', icon: '🟫', color: '#8B4513', format: 'big' },
  // 🛡️ كان يشارك نفس أيقونة الذهب (🪙) — نفس الرمز لعملتين مختلفتين في بند
  // تكلفة واحد (مثال: تصنيع حقيبة يحتاج ذهباً ونحاساً معاً) يُربك اللاعب
  copper: { name: 'نحاس', icon: '🟠', color: '#b87333', format: 'big' },
  herbs: { name: 'أعشاب', icon: '🌿', color: '#27ae60', format: 'fixed' },
};

/**
 * رقم قصير لخانات العملات: أقل من 1000 كما هو، ثم 1.2K و12.3K و123K و1.2M...
 * يُقرّب للأسفل حتى لا يظهر رصيد أكبر من الحقيقي (ولا «1000K»).
 */
export function formatCompact(n) {
  n = Math.max(0, Number(n) || 0);
  if (n < 1000) return String(Math.floor(n));
  const units = [[1e15, 'Q'], [1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [u, suffix] of units) {
    if (n >= u) {
      const v = n / u;
      const shown = v >= 100 ? Math.floor(v) : Math.floor(v * 10) / 10;
      return String(shown).replace(/\.0$/, '') + suffix;
    }
  }
  return String(Math.floor(n));
}

export function formatNumber(n) {
  if (n >= 1e15) return (n / 1e15).toFixed(2) + 'Q';
  if (n >= 1e12) return (n / 1e12).toFixed(2) + 'T';
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K';
  return Math.floor(n).toLocaleString();
}// ==================== 🧠 بونص المعرفة (مدمج من knowledge-system.js) ====================

// 🛡️ مكرَّرة عمداً في server/logic/formulas.js (KNOWLEDGE_ECONOMIC_BUFFS/
// KNOWLEDGE_MILITARY_BUFFS) — server/ من نوع CommonJS، js/ من نوع ESM؛ لا يمكن
// استيراد وحدة واحدة مشتركة بينهما دون خطوة بناء. التطابق محمي فعلياً باختبار
// حقيقي في tests/knowledge-buffs-parity.test.js.
export const KNOWLEDGE_BUFFS = {
  resourceSpeed: [1.0, 1.08, 1.16, 1.25, 1.35, 1.50],
  moveSpeedPercent: [0, 3, 5, 8, 10, 12],
  defensePercent: [0, 4, 7, 10, 14, 18],
};

export function computeKnowledgeBonuses(data) {
  const knowledgeLevel = data.knowledgeLevel || 1;
  const knowledgeType = data.knowledgeType || "economic";
  const idx = Math.min(knowledgeLevel, KNOWLEDGE_BUFFS.resourceSpeed.length - 1);
  if (knowledgeType === "economic") {
    return {
      resourceSpeed: KNOWLEDGE_BUFFS.resourceSpeed[idx],
      moveSpeedPercent: 0,
      defensePercent: 0,
    };
  }
  return {
    resourceSpeed: 1,
    moveSpeedPercent: KNOWLEDGE_BUFFS.moveSpeedPercent[idx],
    defensePercent: KNOWLEDGE_BUFFS.defensePercent[idx],
  };
}

// 🛡️ حد أقصى لتراكم الطعام — بلا هذا، لاعب غير متصل لفترات طويلة متكررة (فسخ
// الفساد فقط 5% مرة واحدة كل 24 ساعة، وليس تراكمياً لكل يوم فائت فعلياً) يمكن
// أن يتراكم طعامه لأرقام هائلة تُبطل الغرض من آلية الفساد بالكامل (تشجيع
// الإنفاق). سخي بما يكفي لأي لعب طبيعي (أضعاف أكبر مكافأة طعام فردية معروفة).
export const MAX_FOOD = 50000;

// 🧂🧂 الملح يحفظ الطعام — كل 24 ساعة يُنفق هذا القدر لمنع فساد 5%
export const SALT_PRESERVE_COST = 5;
// 💧 تحلية الماء في مضخة الماء
export const DESALINATION_WATER_COST = 10;
export const DESALINATION_SALT_YIELD = 2;

// 🛡️ المنحنى الأسي 1.15 لكل المستويات كان يجعل المستوى 110 (شرط Prestige
// الوحيد) يحتاج ~2.75 مليار خبرة تراكمية — أكثر من 500 سنة حتى بأقصى سقف
// خبرة يومي ممكن من كل أوضاع اللعب مجتمعة (15,000/يوم). نُبقي المنحنى كما هو
// تماماً حتى المستوى 30 (لا تغيير على بداية اللعبة)، ثم ننتقل لنمو أهدأ
// بكثير (1.025) بعدها — يجعل المستوى 110 قابلاً للتحقيق فعلياً في ~3 أشهر
// من اللعب اليومي الملتزم، بدل مستحيل رياضياً.
const XP_CURVE_SLOWDOWN_LEVEL = 30;
const XP_BASE_AT_SLOWDOWN = Math.floor(100 * Math.pow(1.15, XP_CURVE_SLOWDOWN_LEVEL - 1));

export function getXpForLevel(level) {
  if (level <= 0) return 100;
  if (level <= XP_CURVE_SLOWDOWN_LEVEL) {
    return Math.floor(100 * Math.pow(1.15, level - 1));
  }
  return Math.floor(XP_BASE_AT_SLOWDOWN * Math.pow(1.025, level - XP_CURVE_SLOWDOWN_LEVEL));
}

export class GameEconomy {
  constructor() {
    this.resources = {
      cash: 0,
      gold: 150,
      gems: 10,
      hammers: 0,
      scrolls: 0,
      food: 50,
      artifacts: 0,
      desertGem: 0,
      water: 100,
      salt: 20,
      leather: 10,
      copper: 5,
      herbs: 3,
    };
    this.multiplier = 1; // مضاعف دخل العناصر المؤقتة (جوهرة القوة) — لا يمسّ رقم القوة
    // 🛡️ عقوبة خسارة PvP — كان لها وللمضاعف أعلاه حقل واحد (multiplier)، فكانت
    // جوهرة القوة تمحو العقوبة (ترفع المضاعف إلى 2-5) وتضخّم رقم القوة نفسه.
    // الآن لها حقل مستقل: القوة تُضرب في min(1, pvpPenalty) فقط.
    this.pvpPenalty = 1;
    this.level = 1;
    this.maxLevel = 110;
    this.xp = 0;
    this.xpToNext = getXpForLevel(1);
    this.incomeRate = { cash: 0, gold: 0, food: 0 };
    this.lastTick = Date.now();
    this.powerSources = [];
    this.kills = 0;
    this.totalEarned = { cash: 0, gold: 0, gems: 0 };
    this.b3GoldBonus = 1;
    this._onLevelUp = null;
    this._onGoldEarned = null;
    this._onCashEarned = null;
    this.knowledgeLevel = 1;
    this.knowledgeType = 'economic';
    this._prestige = null; // مرجع لـ PrestigeManager للبونصات
    this._events = null; // مرجع لـ EventManager للمضاعفات

    // 🏜️ العطش والحرارة — مقياسان شخصيان (0-100)، منفصلان عن مورد "الماء"
    // التجاري (resources.water غير مستخدم بعد كمادة بناء). يستنزفان فقط
    // خارج الواحة (شاشة الخريطة)، ويتعافيان في القرية.
    this.thirst = 100;
    this.heat = 0;
    this.maxThirst = 100;
    this.maxHeat = 100;

    // 🌾 فساد الطعام — كل 24 ساعة، إذا تجاوز 100 وليس محفوظاً في مخزن القلعة
    // (بيت الزعيم Lv.5+ يُحسب كمخزن قلعة آمن)، يفسد 5% منه تشجيعاً على إنفاقه
    this.lastFoodDecayCheck = Date.now();
  }

  /** يُستدعى دورياً (وليس كل فريم) — houseLevel من _landsState['b1'].level */
  checkFoodSpoilage(houseLevel = 1) {
    const now = Date.now();
    const oneDayMs = 24 * 60 * 60 * 1000;
    if (now - this.lastFoodDecayCheck < oneDayMs) return false;
    this.lastFoodDecayCheck = now;
    const inCastleStorage = houseLevel >= 5;
    if (inCastleStorage || this.resources.food <= 100) return false;
    // 🧂 الملح يحفظ الطعام — يُنفق مرة كل يوم لمنع فساد المخزون كله
    // (كان الملح موردًا بلا أي مصروف: لا تكلفة ولا استخدام)
    if ((this.resources.salt || 0) >= SALT_PRESERVE_COST) {
      this.resources.salt -= SALT_PRESERVE_COST;
      return false;
    }
    this.resources.food = Math.floor(this.resources.food * 0.95);
    return true;
  }

  /** 🧂 تحلية — 10 ماء ← 2 ملح (خيار مضخة الماء) */
  desalinate() {
    if (!this.spend("water", DESALINATION_WATER_COST)) return false;
    this.addRaw("salt", DESALINATION_SALT_YIELD);
    return true;
  }

  drainThirst(amount) {
    this.thirst = Math.max(0, this.thirst - amount);
  }

  restoreThirst(amount) {
    this.thirst = Math.min(this.maxThirst, this.thirst + amount);
  }

  gainHeat(amount) {
    this.heat = Math.min(this.maxHeat, this.heat + amount);
  }

  coolDown(amount) {
    this.heat = Math.max(0, this.heat - amount);
  }

  get power() {
    let p = 0;
    for (const fn of this.powerSources) p += fn();
    // 💪 معامل المقياس 36 (POWER_SCALE_K في power-score.js) يُطبَّق هنا ليبقى
    // economy.power هو الرقم الموحّد الذي يرثه الخادم والواجهة والعتبات
    let total = Math.floor(p * POWER_SCALE_K * Math.min(1, Number(this.pvpPenalty) || 1));
    if (this._events) {
      const mult = this._events.getMult("mult_power");
      if (mult > 1) total = Math.floor(total * mult);
    }
    return total;
  }

  get powerFormatted() {
    return formatNumber(this.power);
  }

  get cash() { return this.resources.cash; }
  set cash(v) { this.resources.cash = Math.max(0, v); }
  get gold() { return this.resources.gold; }
  set gold(v) { this.resources.gold = Math.max(0, v); }
  get gems() { return this.resources.gems; }
  set gems(v) { this.resources.gems = Math.max(0, v); }
  get hammers() { return this.resources.hammers; }
  set hammers(v) { this.resources.hammers = Math.max(0, v); }
  get scrolls() { return this.resources.scrolls; }
  set scrolls(v) { this.resources.scrolls = Math.max(0, v); }
  get artifacts() { return this.resources.artifacts || 0; }
  get artifact() { return this.resources.artifacts || 0; } // alias للمطابقة مع UPGRADE_COSTS
  get desertGem() { return this.resources.desertGem || 0; }
  get water() { return this.resources.water || 0; }
  set water(v) { this.resources.water = Math.max(0, v); }
  get salt() { return this.resources.salt || 0; }
  set salt(v) { this.resources.salt = Math.max(0, v); }
  get leather() { return this.resources.leather || 0; }
  set leather(v) { this.resources.leather = Math.max(0, v); }
  get copper() { return this.resources.copper || 0; }
  set copper(v) { this.resources.copper = Math.max(0, v); }
  get herbs() { return this.resources.herbs || 0; }
  set herbs(v) { this.resources.herbs = Math.max(0, v); }

  get food() { return this.resources.food; }
  set food(v) { this.resources.food = Math.min(MAX_FOOD, Math.max(0, v)); }
  get cashFormatted() { return formatNumber(this.cash); }
  get goldFormatted() { return formatNumber(this.gold); }
  get foodFormatted() { return formatNumber(this.food); }

  canAfford(type, cost) { return (this.resources[type] || 0) >= cost; }

  spend(type, amt) {
    if ((this.resources[type] || 0) >= amt) {
      this.resources[type] -= amt;
      return true;
    }
    return false;
  }

  add(type, amt) {
    if (this.resources[type] !== undefined) {
      // 🔢 تقريب لثلاث خانات: الإنتاج الكسري (0.3 جلد/دورة) كان يراكم أخطاء
      // الفاصلة العائمة فتظهر أرصدة مثل 89.69999999999999
      this.resources[type] = Math.round((this.resources[type] + amt * this.multiplier) * 1000) / 1000;
      if (type === "food") this.resources.food = Math.min(MAX_FOOD, this.resources.food);
      if (type === "cash" && amt > 0 && this._onCashEarned) {
        this._onCashEarned(amt);
      }
    }
  }

  addRaw(type, amt) {
    if (this.resources[type] !== undefined) {
      let finalAmt = amt;
      // بونص مستودع البضائع على الذهب
      if (type === "gold" && amt > 0 && this.b3GoldBonus > 1) {
        finalAmt = Math.floor(amt * this.b3GoldBonus);
      }
      // بونص البحوث على الذهب
      if (type === "gold" && amt > 0 && this.researchGoldBonus > 1) {
        finalAmt = Math.floor(finalAmt * this.researchGoldBonus);
      }
      // بونص شجرة الترقيات (المعرفة) على الذهب
      if (type === "gold" && amt > 0 && this.knowledgeGoldBonus > 1) {
        finalAmt = Math.floor(finalAmt * this.knowledgeGoldBonus);
      }
      // بونص شجرة الترقيات (التجارة) على المال
      if (type === "cash" && amt > 0 && this.tradeIncomeBonus > 1) {
        finalAmt = Math.floor(amt * this.tradeIncomeBonus);
      }
      // مضاعفات الأحداث للذهب
      if (type === "gold" && amt > 0 && this._events) {
        const mult = this._events.getMult("mult_gold");
        if (mult > 1) finalAmt = Math.floor(finalAmt * mult);
      }
      this.resources[type] += finalAmt;
      if (this.resources[type] < 0) this.resources[type] = 0;
      if (type === "food" && this.resources.food > MAX_FOOD) this.resources.food = MAX_FOOD;
      if (amt > 0 && this.totalEarned[type] !== undefined) this.totalEarned[type] += finalAmt;
      if (type === "gold" && amt > 0 && this._onGoldEarned) {
        this._onGoldEarned(amt); // نبعت المبلغ الأصلي للإنجاز (بدون مضاعف)
      }
    }
  }

  addXp(amount) {
    if (this._prestige && this._prestige.xpMult > 1) {
      amount = Math.floor(amount * this._prestige.xpMult);
    }
    if (this._events) {
      const mult = this._events.getMult("mult_xp");
      if (mult > 1) amount = Math.floor(amount * mult);
    }
    this.xp = Math.max(0, this.xp + amount);
    let leveled = false;
    while (this.xp >= this.xpToNext && this.level < this.maxLevel) {
      this.xp -= this.xpToNext;
      this.level++;
      this.xpToNext = getXpForLevel(this.level);
      leveled = true;
    }
    if (leveled && this._onLevelUp) {
      this._onLevelUp(this.level);
    }
  }

  /** خبرة منحها الخادم فعلًا: تُضاف كما هي بلا مضاعفات الجهاز (مرآة لسجل الخادم) */
  addXpRaw(amount) {
    const saved = [this._prestige, this._events];
    this._prestige = null; this._events = null;
    try { this.addXp(amount); } finally { [this._prestige, this._events] = saved; }
  }

  getVillageIncome(village) {
    if (!village) return { cash: 0, gold: 0, food: 0 };
    return village.getIncomeRate();
  }

  refreshIncome(village) {
    this.incomeRate = this.getVillageIncome(village);
  }

  tick() {
    this.lastTick = Date.now();
  }
}

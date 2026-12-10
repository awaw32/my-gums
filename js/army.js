export const SOLDIER_ROLES = {
  warrior:  { name: "مقاتل", baseDmg: 5,  range: 25,  hp: 40, speed: 135, icon: "🗡️", color: "#3d2b1f" },
  archer:   { name: "قناص",  baseDmg: 3,  range: 60,  hp: 25, speed: 120, icon: "🏹", color: "#2c1810" },
  shield:   { name: "درع",   baseDmg: 2,  range: 20,  hp: 70, speed: 100, icon: "🛡️", color: "#4a4a6a" },
  // 🐎 وحدات تُفتح بمستوى الجنود في ساحة الجيش (UNIT_UNLOCKS)
  cavalry:  { name: "فارس", baseDmg: 6,  range: 28,  hp: 55, speed: 175, icon: "🐎", color: "#6b3b16", img: "horse-lancer", cd: 0.7, desc: "ضربته الأولى على كل هدف ×2.5" },
  scout:    { name: "كشّاف", baseDmg: 3, range: 30,  hp: 22, speed: 195, icon: "🦅", color: "#8a6a3a", img: "bedouin-scout", cd: 0.5, desc: "سريع جدًا ويتفادى 35% من الضربات" },
  siege:    { name: "مهندس حصار", baseDmg: 14, range: 120, hp: 30, speed: 80, icon: "💣", color: "#4b3a2a", img: "siege-engineer", cd: 2.2, desc: "قذائف بعيدة، وضرره على الزعماء ×2" },
};

/** مستوى الجنود المطلوب لفتح كل دور في التشكيلة */
export const UNIT_UNLOCKS = { warrior: 1, archer: 1, shield: 1, cavalry: 5, scout: 10, siege: 20 };
export const DEFAULT_FORMATION = ["warrior", "archer", "shield", "warrior", "archer", "warrior", "shield", "warrior"];
export const FORMATION_SIZE = 8;

/** تشكيلة صالحة: 8 أدوار، والمقفل منها يعود للافتراضي */
export function sanitizeFormation(f, unitLevel = 1) {
  const out = [];
  for (let i = 0; i < FORMATION_SIZE; i++) {
    const r = Array.isArray(f) ? f[i] : null;
    out.push(SOLDIER_ROLES[r] && (UNIT_UNLOCKS[r] || 1) <= unitLevel ? r : DEFAULT_FORMATION[i]);
  }
  return out;
}

/** ضرر الضربة حسب الدور: شحنة الفارس الأولى، وقذيفة الحصار على الزعماء */
export function roleHitMultiplier(unit, target) {
  if (unit.role === "cavalry" && unit._chargedAt !== target) {
    unit._chargedAt = target;
    return 2.5;
  }
  if (unit.role === "siege" && target?.isBoss) return 2;
  return 1;
}

/** هل يتفادى الجندي الضربة؟ (الكشّاف فقط) */
export function roleDodges(unit, rand = Math.random) {
  return unit.role === "scout" && rand() < 0.35;
}

export const WEAPON_DATA = [
  { id: "w1", name: "سيف بدوي", desc: "سيف قصير خفيف", basePower: 5, gemCost: 10, cashPrice: 100, requireLevel: 1 },
  { id: "w2", name: "قوس طويل", desc: "قوس للرماية من مسافة", basePower: 15, gemCost: 30, cashPrice: 400, requireLevel: 2 },
  { id: "w3", name: "رمح حديدي", desc: "رمح ثقيل للهجوم", basePower: 30, gemCost: 60, cashPrice: 1200, requireLevel: 3 },
  { id: "w4", name: "سيف دمشقي", desc: "سيف فولاذي صلب", basePower: 50, gemCost: 120, cashPrice: 4000, requireLevel: 4 },
  { id: "w5", name: "قوس ناري", desc: "قوس يطلق سهماً نارياً", basePower: 80, gemCost: 200, cashPrice: 12000, requireLevel: 5 },
  { id: "w6", name: "فأس معركة", desc: "فأس ضخمة ثنائية اليد", basePower: 120, gemCost: 350, cashPrice: 25000, requireLevel: 6 },
];

// تكاليف الترقية لكل مستوى نجمي (0→1, 1→2, 2→3, 3→4, 4→5)
// منحنى تدريجي: كل قفزة ~2.5-3x (ليس 4x كما كان سابقاً)
// 🛡️ مُصدَّرة عمداً — مطابقة تماماً لـ UPGRADE_COSTS في server/logic/weaponUpgrade.js
// (الجدول الذي يخصم الموارد فعلياً)، ومحمية باختبار مقارنة حقيقي.
export const UPGRADE_COSTS = [
  { cash: 300,   gems: 8,   artifact: 0,  desertGem: 0, label: "1⭐" },
  { cash: 800,   gems: 20,  artifact: 1,  desertGem: 0, label: "2⭐" },
  { cash: 2000,  gems: 50,  artifact: 2,  desertGem: 0, label: "3⭐" },
  { cash: 5000,  gems: 120, artifact: 4,  desertGem: 1, label: "4⭐" },
  { cash: 12000, gems: 300, artifact: 8,  desertGem: 3, label: "5⭐" },
];

export class Weapon {
  constructor(data) {
    this.id = data.id;
    this.name = data.name;
    this.desc = data.desc;
    this.basePower = data.basePower;
    this.gemCost = data.gemCost;
    this.cashPrice = data.cashPrice || 0;
    this.requireLevel = data.requireLevel;
    this.owned = false;
    this.level = 0;       // 0-5 عدد النجوم
    this.maxLevel = 5;
    this.upgradeLevel = 0; // عداد داخلي (محفوظ للتوافق)
    this.maxUpgradeLevel = 40;
  }

  buy(economy) {
    if (this.owned) return false;
    if (!economy.canAfford('cash', this.cashPrice)) return false;
    economy.spend('cash', this.cashPrice);
    this.owned = true;
    this.level = 1;
    this.upgradeLevel = 1;
    return true;
  }

  get power() {
    return this.basePower * (1 + this.level * 0.5);
  }

  getUpgradeCosts() {
    // التكلفة للترقية من المستوى الحالي إلى التالي
    if (this.level >= this.maxLevel) return null;
    return UPGRADE_COSTS[this.level];
  }

  canUpgrade(economy, houseLevel, starCap = this.maxLevel) {
    if (this.level >= this.maxLevel) return false;
    if (this.level >= starCap) return false;
    if (!this.owned) return false;
    if (houseLevel < this.requireLevel) return false;
    const cost = this.getUpgradeCosts();
    if (!cost) return false;
    if (!economy.canAfford('cash', cost.cash)) return false;
    if (!economy.canAfford('gems', cost.gems)) return false;
    if (cost.artifact > 0 && !economy.canAfford('artifacts', cost.artifact)) return false;
    if (cost.desertGem > 0 && !economy.canAfford('desertGem', cost.desertGem)) return false;
    return true;
  }

  upgrade(economy, houseLevel, starCap = this.maxLevel) {
    if (!this.canUpgrade(economy, houseLevel, starCap)) return false;
    const cost = this.getUpgradeCosts();
    if (!cost) return false;
    economy.spend('cash', cost.cash);
    economy.spend('gems', cost.gems);
    if (cost.artifact > 0) economy.spend('artifacts', cost.artifact);
    if (cost.desertGem > 0) economy.spend('desertGem', cost.desertGem);
    this.level++;
    this.upgradeLevel = this.level * 8; // للتوافق مع الحفظ القديم
    return true;
  }
}

export class GameArmy {
  constructor(economy) {
    this.economy = economy;
    this.unitLevel = 1;
    this.maxUnitLevel = 100;
    this.unitPowerBase = 5;
    this.unitsCount = 10;
    this.weapons = WEAPON_DATA.map(w => new Weapon(w));
    this.trainingLevel = 1;
    this.maxTrainingLevel = 20;
    this.barracksLevel = 1;
    this.b4TrainingBonus = 1;
    /** 🪖 تشكيلة الجنود الثمانية المرافقين للقائد */
    this.formation = [...DEFAULT_FORMATION];
  }

  /** الأدوار المفتوحة الآن بمستوى الجنود */
  unlockedRoles() {
    return Object.keys(SOLDIER_ROLES).filter((r) => (UNIT_UNLOCKS[r] || 1) <= this.unitLevel);
  }

  /** يغيّر دور خانة إلى الدور المفتوح التالي. @returns {string} الدور الجديد */
  cycleFormationSlot(i) {
    const roles = this.unlockedRoles();
    const f = sanitizeFormation(this.formation, this.unitLevel);
    const cur = roles.indexOf(f[i]);
    f[i] = roles[(cur + 1) % roles.length];
    this.formation = f;
    return f[i];
  }

  getMaxUnits(barracksLevel) {
    return 5 + (barracksLevel || this.barracksLevel) * 3;
  }

  get unitPower() {
    let base = this.unitPowerBase * this.unitLevel * (1 + this.getMaxUnits(this.barracksLevel) * 0.1) * (1 + this.trainingLevel * 0.05);
    if (this.b4TrainingBonus > 1) base = Math.floor(base * this.b4TrainingBonus);
    return base;
  }

  get weaponPower() {
    return this.weapons.reduce((sum, w) => sum + w.power, 0);
  }

  getEquippedWeaponPower(equippedId) {
    if (!equippedId) return 0;
    const w = this.weapons.find(w => w.id === equippedId);
    return w ? w.power : 0;
  }

  get totalArmyPower() {
    return this.unitPower + this.weaponPower;
  }

  get _unitUpgradeCostRaw() {
    // منحنى تدريجي: يبدأ منخفض ويتصاعد ببطء
    return Math.floor(20 * Math.pow(1.08, this.unitLevel));
  }

  get unitUpgradeCost() {
    return this._unitUpgradeCostRaw;
  }

  get _trainingUpgradeCostRaw() {
    // منحنى تدريجي: أبطأ من ترقية الوحدات
    return Math.floor(40 * Math.pow(1.1, this.trainingLevel));
  }

  get trainingUpgradeCost() {
    return this._trainingUpgradeCostRaw;
  }

  upgradeUnits() {
    if (this.unitLevel >= this.maxUnitLevel) return false;
    const cost = this._unitUpgradeCostRaw;
    if (!this.economy.spend('cash', cost)) return false;
    this.unitLevel++;
    return true;
  }

  upgradeTraining() {
    if (this.trainingLevel >= this.maxTrainingLevel) return false;
    const cost = this._trainingUpgradeCostRaw;
    if (!this.economy.spend('gold', cost)) return false;
    this.trainingLevel++;
    return true;
  }
}

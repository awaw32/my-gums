"use strict";

/**
 * نظام القرى والمباني - ملك الصحراء
 * 5 قرى متسلسلة، كل قرية 4-5 مباني
 */

import { STORY_VILLAGES, getBuildingImages } from './story.js';
import { computeVillageUpgradeCost } from './village-costs.js';

export class VillageBuilding {
  constructor(template, villageId, villageRef = null) {
    this.id = template.id;
    this.villageId = villageId;
    this.slot = template.slot;
    this.name = template.name;
    this.description = template.description;
    this.icon = template.icon;
    this.x = template.x ?? 50;
    this.y = template.y ?? 50;
    this.img = getBuildingImages(villageId, template.id) || template.img || {
      empty: 'assets/images/building-ruins.png',
      building: 'assets/images/building-construction.png',
      built: 'assets/images/building-complete.png'
    };
    this.cost = template.cost;
    this.production = template.production;
    this.upgradeCost = template.upgradeCost;
    this.maxLevel = template.maxLevel;
    this.power = template.power;
    this.monsterName = template.monsterName;
    this.monsterPower = template.monsterPower;

    // 🏗️ مرجع القرية — لقراءة مضاعف سرعة البناء من بحوث «التجارة»
    this._village = villageRef || null;

    this.level = 0;
    this.state = "locked";
    this.constructTimer = 0;
    this.constructDuration = 10;
    this.fightAnimTimer = 0;
    this.fightResult = null;
    this.productionAccum = 0;
    this.productionInterval = 5;
    this._onBuilt = null;
    this._onUpgraded = null;
  }

  get productionRate() {
    const rates = {};
    for (const [resource, base] of Object.entries(this.production)) {
      // كسور عشرية بدل floor: إنتاج المواد النادرة (جلود/نحاس) بمعدلات بطيئة
      // مثل 0.15 كل 5 ثوانٍ كان يُقذف إلى صفر
      rates[resource] = Math.round(base * (1 + this.level * 0.1) * 100) / 100;
    }
    return rates;
  }

  get currentMonsterPower() {
    return Math.floor(this.monsterPower * (1 + this.level * 0.15));
  }

  /** منحنى الترقية مربوط بدخل القرية (js/village-costs.js) — نفس جدول الخادم */
  get currentUpgradeCost() {
    return computeVillageUpgradeCost(STORY_VILLAGES, this.villageId, this.id, this.level);
  }

  get powerContribution() {
    if (this.state !== "ready") return 0;
    return Math.floor(this.power * (1 + this.level * 0.1));
  }

  canAfford(economy) {
    for (const [resource, amount] of Object.entries(this.cost)) {
      if (!economy.canAfford(resource, amount)) return false;
    }
    return true;
  }

  canUpgrade(economy) {
    if (this.state !== "ready" || this.level >= this.maxLevel) return false;
    for (const [resource, amount] of Object.entries(this.currentUpgradeCost)) {
      if (!economy.canAfford(resource, amount)) return false;
    }
    return true;
  }

  fight(playerPower, economy) {
    if (this.state !== "locked") return false;
    if (economy && !this.canAfford(economy)) return false;
    this.fightAnimTimer = 0.8;
    if (playerPower >= this.currentMonsterPower) {
      this.fightResult = "win";
      this.state = "building";
      // ⏱️ سرعة البناء من بحوث «التجارة» (+2% لكل مستوى) — كانت تُحسب ولا تُطبَّق
      const speedMult = Number(this._village?.buildSpeedMult) > 1 ? Number(this._village.buildSpeedMult) : 1;
      this.constructTimer = this.constructDuration / speedMult;
      if (economy) {
        for (const [resource, amount] of Object.entries(this.cost)) {
          economy.spend(resource, amount);
        }
      }
      return true;
    } else {
      this.fightResult = "lose";
      return false;
    }
  }

  /** 🔨 تكلفة الإنهاء الفوري — مطرقة واحدة لكل 10 ثوانٍ متبقية (حد أدنى 1) */
  get instantFinishCost() {
    return Math.max(1, Math.ceil((this.constructTimer || 0) / 10));
  }

  /**
   * 🔨 إنهاء البناء فورًا مقابل مطارق — كانت نقرة على المبنى أثناء البناء
   * تنهيه مجانًا (ui/ui-gameplay.js)، فكان زمن البناء والمطارق بلا معنى.
   */
  finishInstant(economy) {
    if (this.state !== "building") return false;
    const cost = this.instantFinishCost;
    if (!economy || !economy.spend("hammers", cost)) return false;
    this.constructTimer = 0;
    this.state = "ready";
    this.level = Math.max(1, this.level);
    if (this._onBuilt) this._onBuilt(this);
    return true;
  }

  update(dt) {
    if (this.fightAnimTimer > 0) {
      this.fightAnimTimer -= dt;
      if (this.fightAnimTimer <= 0) {
        this.fightAnimTimer = 0;
        this.fightResult = null;
      }
    }
    if (this.state === "building") {
      this.constructTimer -= dt;
      if (this.constructTimer <= 0) {
        this.constructTimer = 0;
        this.state = "ready";
        this.level = 1;
        if (this._onBuilt) this._onBuilt(this);
      }
    }
    if (this.state === "ready") {
      this.productionAccum += dt;
      if (this.productionAccum >= this.productionInterval) {
        this.productionAccum -= this.productionInterval;
        return this.productionRate;
      }
    }
    return null;
  }

  upgrade(economy) {
    if (!this.canUpgrade(economy)) return false;
    for (const [resource, amount] of Object.entries(this.currentUpgradeCost)) {
      economy.spend(resource, amount);
    }
    this.level++;
    if (this.village && typeof this.village.snapshotVillageLevels === "function") {
      this.village.snapshotVillageLevels();
    }
    if (this._onUpgraded) this._onUpgraded(this);
    return true;
  }
}

export class GameVillage {
  constructor(economy) {
    this.economy = economy;
    this.currentVillageId = "wadi";
    this.villages = STORY_VILLAGES;
    this.buildings = [];
    this.completedVillages = [];
    this.currentChapter = 1;
    // 🗂️ لقطة مستويات مباني كل قرية بناها اللاعب { villageId: { b1: lvl, ... } }
    this.villageLevels = {};
    // 🏗️ مضاعف سرعة البناء (يُضبط من بحوث «التجارة» في main.js)
    this.buildSpeedMult = 1;
    this._savedOnBuilt = null;
    this._savedOnUpgraded = null;
    this._allianceManager = null;
    this.initVillage("wadi");
  }

  // 🛡️ مكافأة دخل مستوى التحالف (incomeMult) — كانت مُحسَبة على العميل
  // (js/alliance-manager.js) لكن معروضة فقط بلا أي تطبيق فعلي على أي دخل.
  setAllianceManager(allianceManager) {
    this._allianceManager = allianceManager;
  }

  /** يحفظ مستويات مباني القرية الحالية قبل مغادرتها */
  snapshotVillageLevels() {
    if (!this.buildings.length || !this.currentVillageId) return;
    const existing = this.villageLevels[this.currentVillageId] || {};
    const snap = { ...existing };
    for (const b of this.buildings) {
      const lvl = b.state === "ready" ? (b.level || 1) : 0;
      // لا نستبدل مستوى محفوظاً حقيقياً بصفر ناتج عن مبنى غير مهيأ بعد
      if (lvl > 0 || snap[b.id] === undefined) {
        snap[b.id] = lvl;
      }
    }
    this.villageLevels[this.currentVillageId] = snap;
  }

  initVillage(villageId) {
    // 🛡️ لقطة قبل الاستبدال — كانت مستويات القرية السابقة تُمحى نهائيًا عند
    // الانتقال، فتنهار قوة اللاعب إلى الصفر مع كل قرية جديدة
    this.snapshotVillageLevels();
    const restore = this.villageLevels[villageId];
    this.buildings = [];
    this.currentVillageId = villageId;
    const village = this.villages.find(v => v.id === villageId);
    if (!village) return;
    for (const b of village.buildings) {
      const vb = new VillageBuilding(b, villageId, this);
      const lvl = restore ? (restore[b.id] || 0) : 0;
      if (lvl >= 1) {
        vb.level = lvl;
        vb.state = "ready";
      }
      this.buildings.push(vb);
    }
    if (this._savedOnBuilt || this._savedOnUpgraded) {
      this.setBuildingCallbacks(this._savedOnBuilt, this._savedOnUpgraded);
    }
  }

  get currentVillage() {
    return this.villages.find(v => v.id === this.currentVillageId);
  }

  get nextVillage() {
    const idx = this.villages.findIndex(v => v.id === this.currentVillageId);
    if (idx < this.villages.length - 1) {
      return this.villages[idx + 1];
    }
    return null;
  }

  isVillageUnlocked(villageId) {
    const village = this.villages.find(v => v.id === villageId);
    if (!village) return false;
    if (villageId === "wadi") return true;
    // 🛡️ كانت تُفتح أي قرية بمجرد بلوغ levelRequired بلا إكمال القرية السابقة
    // (ثغرة تخطٍّ للفصول) — الآن تُفتح القرية بإكمال التي قبلها فقط
    const idx = this.villages.findIndex(v => v.id === villageId);
    if (idx <= 0) return false;
    return this.completedVillages.includes(this.villages[idx - 1].id);
  }

  isVillageComplete() {
    return this.buildings.every(b => b.state === "ready" && b.level >= 1);
  }

  completeVillage() {
    if (!this.isVillageComplete()) return false;
    if (!this.completedVillages.includes(this.currentVillageId)) {
      this.completedVillages.push(this.currentVillageId);
    }
    return true;
  }

  canMoveToNext() {
    const next = this.nextVillage;
    if (!next) return false;
    if (!this.isVillageComplete()) return false;
    const allMaxed = this.buildings.length > 0 && this.buildings.every(b => b.level >= (b.maxLevel || 1));
    if (!allMaxed && this.economy && this.economy.level < next.levelRequired) return false;
    const cost = next.moveCost || {};
    for (const [resource, amount] of Object.entries(cost)) {
      if (!this.economy.canAfford(resource, amount)) return false;
    }
    return true;
  }

  moveToNext() {
    if (!this.canMoveToNext()) return false;
    const next = this.nextVillage;
    const cost = next.moveCost || {};
    for (const [resource, amount] of Object.entries(cost)) {
      this.economy.spend(resource, amount);
    }
    this.completeVillage();
    this.initVillage(next.id);
    return true;
  }

  getPower() {
    // 🛡️ قوة كل القرى التي بناها اللاعب — كانت تُحسب للقرية المفتوحة حاليًا فقط،
    // فكانت القوة تنهار عند الانتقال. القرى المكتملة بلا لقطة (حفظات قديمة)
    // تُحسب بمستوى 1 لكل مبنى.
    let total = this.buildings.reduce((sum, b) => sum + b.powerContribution, 0);
    for (const v of this.villages) {
      if (v.id === this.currentVillageId || !this.completedVillages.includes(v.id)) continue;
      const snap = this.villageLevels[v.id];
      for (const t of v.buildings) {
        const lvl = snap ? (snap[t.id] || 0) : 1;
        if (lvl < 1) continue;
        total += Math.floor((t.power || 0) * (1 + lvl * 0.1));
      }
    }
    return total;
  }

  getIncomeRate() {
    const totalIncome = {};
    for (const b of this.buildings) {
      if (b.state === "ready") {
        for (const [resource, amount] of Object.entries(b.productionRate)) {
          totalIncome[resource] = (totalIncome[resource] || 0) + amount;
        }
      }
    }
    const incomeMult = this._allianceManager?.incomeMult || 1;
    if (incomeMult !== 1) {
      for (const resource of Object.keys(totalIncome)) {
        totalIncome[resource] *= incomeMult;
      }
    }
    return totalIncome;
  }

  setBuildingCallbacks(onBuilt, onUpgraded) {
    this._savedOnBuilt = onBuilt;
    this._savedOnUpgraded = onUpgraded;
    for (const b of this.buildings) {
      b._onBuilt = onBuilt;
      b._onUpgraded = onUpgraded;
    }
  }

  update(dt) {
    const produced = {};
    for (const b of this.buildings) {
      const result = b.update(dt);
      if (result) {
        for (const [resource, amount] of Object.entries(result)) {
          produced[resource] = (produced[resource] || 0) + amount;
        }
      }
    }
    for (const [resource, amount] of Object.entries(produced)) {
      this.economy.add(resource, amount);
    }
    return produced;
  }

  getMonsterDifficulty(power) {
    if (power < 100) return "ضعيف";
    if (power < 500) return "متوسط";
    if (power < 2000) return "قوي";
    if (power < 10000) return "خطير";
    return "مخيف";
  }

  getProgress() {
    const total = this.buildings.length;
    const built = this.buildings.filter(b => b.state === "ready").length;
    return { total, built, percentage: Math.floor((built / total) * 100) };
  }

  getVillageIndex() {
    return this.villages.findIndex(v => v.id === this.currentVillageId);
  }
}

import { getEnemyForLevel, getEnemiesForVillage, getBossForVillage, calculateEnemyPower } from "./enemies.js";
import { computePlayerDamage, computePlayerMaxHp } from "./combat-engine.js";

/** أقصى ضربة لوحش عادي/زعيم في الأنماط، نسبةً من صحة القائد */
export const MODE_MONSTER_MAX_HIT = 0.08;
export const MODE_BOSS_MAX_HIT = 0.2;

/** صحة القائد الأساسية في الأنماط: ضعف صحة التطوير ولا تقل عن 240 */
export function modeLeaderBaseHp(opts) {
  return Math.max(240, Math.round(computePlayerMaxHp(opts) * 2));
}

/**
 * 📖 وحوش معركة القصة خاصة بصاحبها: أرقام c_* لا تتصادم مع وحوش الخادم، ومزامنة
 * الخادم لا تمسها ولا يُرسل قتلها له (js/monster-sync.js). كانت تأخذ أرقام 0..8
 * فتكتب المزامنة مواضع وحوش العالم فوقها ويرى كل لاعب نوعًا مختلفًا في المكان نفسه.
 */
function markLocal(m) {
  m._local = true;
  return m;
}

export function injectMonstersMethods(WorldMap) {
  WorldMap.prototype.spawnMonsters = function () {
    // لا نعيد توليد الوحوش في وضع الحملة أو إذا وصلت وحوش السيرفر أو في أوضاع خاصة
    if (this._campaignMode || this._monstersSynced || this._activeMode) return;
    this.monsters = [];
    for (let i = 0; i < 12; i++) {
      let x, y;
      do {
        x = 150 + Math.random() * (this.W - 300);
        y = 150 + Math.random() * (this.H - 300);
      } while (this.isInSafeZone(x, y));
      this.monsters.push(this.createMonster(i, x, y));
    }
  };

  WorldMap.prototype.spawnCampaignMonsters = function (villageId, includeBoss = false) {
    this.monsters = [];
    const enemies = getEnemiesForVillage(villageId);
    const count = 6 + Math.floor(Math.random() * 4); // 6-9 enemies
    for (let i = 0; i < count; i++) {
      let x, y;
      do {
        x = 200 + Math.random() * (this.W - 400);
        y = 200 + Math.random() * (this.H - 400);
      } while (this.isInSafeZone(x, y));
      const enemy = enemies[Math.floor(Math.random() * enemies.length)];
      this.monsters.push(markLocal(this.createMonster(`c_${i}`, x, y, enemy)));
    }
    if (includeBoss) {
      const boss = getBossForVillage(villageId);
      if (boss) {
        let x, y;
        do {
          x = this.W / 2 + (Math.random() - 0.5) * 400;
          y = this.H / 2 + (Math.random() - 0.5) * 400;
        } while (this.isInSafeZone(x, y));
        this.monsters.push(markLocal(this.createMonster('c_boss', x, y, boss)));
      }
    }
  };

  /** ضرر ضربة القائد المعتادة (بلا حظ ولا غضب) لضبط صحة وحوش الأنماط */
  WorldMap.prototype._modeHitDamage = function () {
    try {
      return computePlayerDamage({
        equippedWeapon: this._equippedWeapon,
        weapons: this.army?.weapons || [],
        playerLevel: this.economy?.level || 1,
        unitLevel: this.army?.unitLevel || 1,
        prestigeLevel: this.economy?.prestigeLevel || 0,
        armyPower: this.economy?.power || 5000,
        upgradeTree: this._upgradeTree,
        allianceManager: this._allianceManager,
      }).totalDamage || 1;
    } catch { return 1; }
  };

  /**
   * ❤️ صحة القائد داخل الأنماط: من تطوير اللاعب (computePlayerMaxHp) ×2 كي لا يبقى
   * القائد 120 ثابتًا، و+15% لكل مستوى من «الدرع» في تطويرات الاستخراج.
   */
  WorldMap.prototype._modeLeaderMaxHp = function (modeName, progress) {
    const base = modeLeaderBaseHp({
      playerLevel: this.economy?.level || 1,
      unitLevel: this.army?.unitLevel || 1,
      trainingLevel: this.army?.trainingLevel || 1,
      prestigeLevel: this._prestige?.level ?? this.economy?.prestigeLevel ?? 0,
      armyYardLevel: this.economy?.armyYardLevel || 1,
    });
    const armor = modeName === "extraction" ? (progress?.get?.("extraction")?.upgrades?.armor || 1) : 1;
    return Math.round(base * (1 + (armor - 1) * 0.15));
  };

  WorldMap.prototype.createMonster = function (id, spawnX, spawnY, enemyOverride = null) {
    const playerLevel = this.economy?.level || 1;
    const enemy = enemyOverride || getEnemyForLevel(playerLevel);
    const scaled = calculateEnemyPower(enemy, playerLevel);
    // ⚔️ في أنماط الحرب يتحمل الوحش عدة ضربات: ضرر القائد يتبع القوة الموحدة
    // (القوة/10)، فكان كل وحش يموت بضربة واحدة ويصعد اللاعب 4 مستويات في ثوانٍ.
    if (this._activeMode || this._modeInitializing) {
      const hits = enemy.isBoss ? 22 : 3 + Math.min(3, Math.floor(playerLevel / 15));
      const minHp = Math.floor(this._modeHitDamage() * hits);
      if (scaled.hp < minHp) scaled.hp = minHp;
      // وضرباته تُحسّ لكن لا تقتل بضربة: بين 4% و8% من صحة القائد (الزعيم 12%–20%).
      // كان ضرر الوحش يكبر مع المستوى وصحة القائد ثابتة 120، فعملاق الرمال في
      // المستوى 40 يضرب 168 ويقتل القائد من الضربة الأولى.
      const maxHp = this.leader?.maxHp || 120;
      const minDmg = Math.ceil(maxHp * (enemy.isBoss ? 0.12 : 0.04));
      const maxDmg = Math.ceil(maxHp * (enemy.isBoss ? MODE_BOSS_MAX_HIT : MODE_MONSTER_MAX_HIT));
      scaled.damage = Math.max(minDmg, Math.min(maxDmg, scaled.damage));
    }
    return {
      id,
      enemyId: enemy.id,
      name: enemy.name,
      color: enemy.color,
      radius: enemy.radius,
      hp: scaled.hp,
      maxHp: scaled.hp,
      damage: scaled.damage,
      rewardMoney: scaled.reward.cash || 5,
      rewardGold: scaled.reward.gold || 1,
      // 📜💎 لوحوش الحملة (محلية بالكامل) تمنح مخطوطات/جواهر الوحش المعلنة
      rewardScrolls: scaled.reward.scrolls || 0,
      rewardGems: scaled.reward.gems || 0,
      imageKey: this._getMonsterImageKey(enemy.id),
      x: spawnX,
      y: spawnY,
      spawnX,
      spawnY,
      alive: true,
      facing: 1,
      attackCD: 0,
      respawnTimer: 0,
      ability: enemy.ability || null,
      isBoss: enemy.isBoss || false,
      _shieldTimer: 0,
      _phaseTimer: 0,
      _phases: enemy.isBoss ? [
        { threshold: 0.5, triggered: false, message: "💢 المرحلة الثانية!", enrage: { damageMult: 1.4 } },
        { threshold: 0.25, triggered: false, message: "🔥 المرحلة الثالثة — جنون!", enrage: { damageMult: 1.8 } },
      ] : null,
    };
  };

  // خريطة صريحة: كل معرّف عدو في server/data/enemies.js → مفتاح صورته.
  //
  // سبب إعادة الكتابة: الخريطة القديمة كانت تُسقط أي معرّف غير مذكور إلى
  // "monster-1" — أي صورة الذئب. فكانت خمسة أعداء (bandit، fleet_knight،
  // iron_knight، mountain_warrior، dark_sorcerer) تظهر بصور ذئاب لا تنتمي إليها.
  //
  // المفاتيح التي لا ملف لها بعد (تنتظر حزمة التوليد) غير مضغوطة في الكود:
  // _drawSprite يرسم دائرة ملوّنة عند غياب الصورة، وهذا صادق أفضل من استعارة
  // صورة مخلوق آخر. وبمجرد وصول الملف بنفس المفتاح يظهر تلقائيًا.
  const MONSTER_IMAGE_KEYS = {
    desert_wolf: "monster-1",
    bandit: "bandit-br",
    desert_scorpion: "desert-scorpion",
    scorpion_elite: "scorpion-elite",
    desert_thief: "desert-thief",
    thief_assassin: "thief-assassin",
    palace_ghost: "palace-ghost",
    shadow_knight: "shadow-knight",
    armored_knight: "armored-knight",
    iron_knight: "iron-knight",
    fleet_knight: "fleet-knight",
    mountain_eagle: "mountain-eagle",
    mountain_warrior: "mountain-warrior",
    sand_sorcerer: "sand-sorcerer",
    war_sorcerer: "war-sorcerer",
    dark_sorcerer: "dark-sorcerer",
    mystic_mage: "mystic-mage",
    royal_rebel: "royal-rebel",
    giant_sand: "giant-sand",
    sand_dragon: "sand-dragon",
    wadi_boss: "wadi-boss",
    palace_boss: "palace-boss",
    mountain_boss: "mountain-boss",
    plains_boss: "plains-boss",
    final_boss: "final-boss",
    // وحوش نمط الكهف (js/modes/cave-mode.js)
    cave_fire_wolf: "cave-fire-wolf",
    cave_lava_scorpion: "cave-lava-scorpion",
    cave_dark_spirit: "cave-dark-spirit",
    cave_magma_golem: "cave-magma-golem",
    cave_fire_drake: "cave-fire-drake",
  };

  WorldMap.prototype._getMonsterImageKey = function (enemyId) {
    if (MONSTER_IMAGE_KEYS[enemyId]) return MONSTER_IMAGE_KEYS[enemyId];
    // احتياط للمعرّفات المركّبة القديمة (مثل bandit_12 أو desert_wolf_elite)
    for (const id of Object.keys(MONSTER_IMAGE_KEYS)) {
      if (enemyId.includes(id)) return MONSTER_IMAGE_KEYS[id];
    }
    // مفتاح فريد بلا صورة → دائرة ملوّنة بدل صورة مخلوق آخر
    return "monster-unknown-" + enemyId;
  };
}

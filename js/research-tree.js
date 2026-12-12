"use strict";

/**
 * 🧪 شجرة البحوث — نسخة العميل (متزامنة مع server/db/research.js)
 */

export const RESEARCH_DEFS = {
  military: {
    id: "military",
    name: "البحوث العسكرية",
    icon: "⚔️",
    skills: {
      desertShield: {
        id: "desertShield",
        name: "درع الصحراء",
        icon: "🛡️",
        maxLevel: 20,
        baseCost: { cash: 200, gold: 5 },
        costScale: 1.22,
        effectDesc: "دفاع +3% لكل مستوى",
        effectPerLevel: { defensePercent: 3 },
      },
      pursuitTactic: {
        id: "pursuitTactic",
        name: "تكتيك الملاحقة",
        icon: "🏇",
        requires: "desertShield",
        maxLevel: 15,
        baseCost: { cash: 150, gold: 3 },
        costScale: 1.25,
        effectDesc: "سرعة حركة +2% + قوة تحمل +1% لكل مستوى",
        effectPerLevel: { moveSpeedPercent: 2, endurancePercent: 1 },
      },
    },
  },
  economic: {
    id: "economic",
    name: "البحوث الاقتصادية",
    icon: "💰",
    skills: {
      insight: {
        id: "insight",
        name: "الفراسة",
        icon: "👁️",
        maxLevel: 25,
        baseCost: { cash: 100, gold: 2, gems: 1 },
        costScale: 1.18,
        effectDesc: "إنتاج الذهب +4% لكل مستوى",
        effectPerLevel: { goldProduction: 4 },
      },
      trade: {
        id: "trade",
        name: "التجارة",
        icon: "🐪",
        requires: "insight",
        maxLevel: 20,
        baseCost: { cash: 150, gold: 4 },
        costScale: 1.20,
        // 💠 «البلورات الزرقاء» لا وجود لها كمورد — الأثر الفعلي الآن: فرصة
        // جوهرة الصحراء من الصناديق +2% وسرعة بناء مباني القرية +2% لكل مستوى
        effectDesc: "فرصة جوهرة الصحراء من الصناديق +2% وسرعة البناء +2% لكل مستوى",
        effectPerLevel: { crystalProduction: 2, buildSpeed: 2 },
      },
    },
  },
  // 🏜️ بحوث سرية — تُقفل حتى يصل اللاعب برستيج "شيخ حكيم" (المستوى 3)
  secret: {
    id: "secret",
    name: "البحوث السرية",
    icon: "🔮",
    prestigeRequired: 3,
    skills: {
      mirage: {
        id: "mirage",
        name: "سراب الصحراء",
        icon: "🌫️",
        maxLevel: 10,
        baseCost: { cash: 500, gold: 20, desertGem: 1 },
        costScale: 1.3,
        effectDesc: "فرصة تفادي +2% لكل مستوى",
        effectPerLevel: { dodgePercent: 2 },
      },
      ancientWisdom: {
        id: "ancientWisdom",
        name: "حكمة القدماء",
        icon: "📜",
        requires: "mirage",
        maxLevel: 10,
        baseCost: { cash: 500, gold: 20, desertGem: 1 },
        costScale: 1.3,
        effectDesc: "خبرة +5% لكل مستوى",
        effectPerLevel: { xpBonusPercent: 5 },
      },
      forbiddenAlchemy: {
        id: "forbiddenAlchemy",
        name: "الخيمياء المحرَّمة",
        icon: "⚗️",
        requires: "ancientWisdom",
        maxLevel: 10,
        baseCost: { cash: 500, gold: 20, desertGem: 1 },
        costScale: 1.3,
        effectDesc: "إنتاج الجواهر +3% لكل مستوى",
        effectPerLevel: { gemProduction: 3 },
      },
    },
  },
};

/** ⏳ مدة بحث المستوى التالي (ثوانٍ): 30ث للأول، وتكبر ×1.35 لكل مستوى، حتى 6 ساعات */
export function researchDuration(level) {
  return Math.min(6 * 3600, Math.max(10, Math.round(30 * Math.pow(1.35, level || 0))));
}

/** 💎 كلفة الإنهاء الفوري: جوهرة لكل دقيقة متبقية (جوهرة واحدة على الأقل) */
export function finishNowGems(remainingMs) {
  return Math.max(1, Math.ceil((remainingMs || 0) / 60000));
}

export class ResearchTree {
  constructor(economy) {
    this.economy = economy;
    this.research = {}; // { "military.desertShield": level }
    this.academyLevel = 0;
    this.palaceLevel = 1;
    this.prestigeLevel = 0; // يُضبط من main.js بعد إنشاء PrestigeManager
    this._onChanged = null;
    /** البحث الجاري: { cat, skill, endsAt, total } — بحث واحد في كل وقت */
    this.active = null;
    /**
     * 🌐 الإرسال للخادم (يُضبط من main.js). الخادم هو المرجع: يخصم الكلفة ويحدد
     * وقت الانتهاء، ويرد بـresearch_state فنعتمد مستوياته وبحثه الجاري.
     * @type {((msg: object) => void) | null}
     */
    this.send = null;
    /** طلب ينتظر رد الخادم: { kind, requestId, refund, ts } */
    this._pending = null;
  }

  _request(kind, refund) {
    if (!this.send) return;
    const requestId = `rs${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    this._pending = { kind, requestId, refund, ts: Date.now() };
    return requestId;
  }

  /** طلب الحالة الموثوقة من الخادم (عند الاتصال وبعد اكتمال محلي) */
  sync() {
    if (this.send) this.send({ type: "research_sync" });
  }

  /** يُستدعى كل ثانية: إن تأخر رد الخادم نطلب الحالة بدل التخمين */
  checkPending(now = Date.now()) {
    if (this._pending && !this._pending.synced && now - this._pending.ts > 8000) {
      this._pending.synced = true;
      this.sync();
    }
  }

  /**
   * 🌐 رد الخادم research_state: المستويات والبحث الجاري منه هو.
   * إن رُفض طلبنا (أو لم يصل) نعيد ما خصمناه مؤقتًا.
   * @returns {{ rejected: boolean, reason?: string }}
   */
  applyServerState(msg) {
    if (!msg || typeof msg.research !== "object" || msg.research === null) return { rejected: false };
    const p = this._pending;
    let rejected = false;
    if (p && (msg.requestId === p.requestId || (msg.action === "research_sync" && p.synced))) {
      const applied = msg.requestId === p.requestId
        ? msg.ok
        : p.kind === "start"
          ? (msg.active?.cat === p.cat && msg.active?.skill === p.skill) || (msg.research[p.key] || 0) > p.level
          : !msg.active || msg.active.endsAt !== p.endsAt;
      if (!applied) {
        rejected = true;
        for (const [res, val] of Object.entries(p.refund || {})) this.economy.addRaw?.(res, val);
      }
      this._pending = null;
    }
    const next = {};
    for (const [k, v] of Object.entries(msg.research)) {
      const [cat, skill] = k.split(".");
      if (this.getSkillDef(cat, skill) && Number.isInteger(v) && v >= 0) next[k] = v;
    }
    this.research = next;
    const a = msg.active;
    this.active = a && this.getSkillDef(a.cat, a.skill) && Number.isFinite(a.endsAt)
      ? { cat: a.cat, skill: a.skill, endsAt: a.endsAt, total: Number(a.total) || 0, helpReq: !!a.helpReq, helps: Array.isArray(a.helpers) ? a.helpers.length : 0 }
      : null;
    if (this._onChanged) this._onChanged();
    return { rejected, reason: msg.reason };
  }

  getSkillDef(categoryId, skillId) {
    return RESEARCH_DEFS[categoryId]?.skills?.[skillId] || null;
  }

  isCategoryUnlocked(categoryId) {
    const cat = RESEARCH_DEFS[categoryId];
    if (!cat) return false;
    if (!cat.prestigeRequired) return true;
    return this.prestigeLevel >= cat.prestigeRequired;
  }

  getLevel(categoryId, skillId) {
    return this.research[`${categoryId}.${skillId}`] || 0;
  }

  computeCost(categoryId, skillId) {
    const def = this.getSkillDef(categoryId, skillId);
    if (!def) return null;
    const level = this.getLevel(categoryId, skillId);
    const scale = Math.pow(def.costScale, level);
    const cost = {};
    for (const [res, val] of Object.entries(def.baseCost)) {
      cost[res] = Math.floor(val * scale);
    }
    return cost;
  }

  canUpgrade(categoryId, skillId) {
    const def = this.getSkillDef(categoryId, skillId);
    if (!def) return { allowed: false, reason: "مهارة غير معروفة" };
    if (!this.isCategoryUnlocked(categoryId)) {
      const required = RESEARCH_DEFS[categoryId].prestigeRequired;
      return { allowed: false, reason: `🔒 يتطلب إعادة الميلاد مستوى ${required}` };
    }
    const key = `${categoryId}.${skillId}`;
    const current = this.research[key] || 0;
    if (current >= def.maxLevel) return { allowed: false, reason: "الحد الأقصى" };
    if (def.requires && this.getLevel(categoryId, def.requires) < 1) {
      const req = this.getSkillDef(categoryId, def.requires);
      return { allowed: false, locked: true, reason: `🔒 ابحث «${req?.name || def.requires}» أولًا` };
    }
    if (this.active) {
      const a = this.getSkillDef(this.active.cat, this.active.skill);
      return { allowed: false, busy: true, reason: `⏳ «${a?.name || "بحث"}» قيد البحث الآن` };
    }
    const maxFromAcademy = this.academyLevel * 2;
    if (current >= maxFromAcademy) return { allowed: false, reason: `أكاديمية الأبحاث مستوى ${this.academyLevel} تسمح بحد أقصى ${maxFromAcademy}` };
    if (current >= this.palaceLevel) return { allowed: false, reason: `بيت الزعيم مستوى ${this.palaceLevel} يمنع الترقية أكثر` };
    const cost = this.computeCost(categoryId, skillId);
    for (const [res, val] of Object.entries(cost)) {
      if (!this.economy.canAfford(res, val)) {
        const names = { cash: "💵", gold: "🪙", gems: "💎", scrolls: "📜", hammers: "🔨", artifacts: "🏺", desertGem: "💠" };
        return { allowed: false, reason: `غير كافٍ ${names[res] || res}: تحتاج ${val}` };
      }
    }
    return { allowed: true, cost };
  }

  upgrade(categoryId, skillId, now = Date.now()) {
    const check = this.canUpgrade(categoryId, skillId);
    if (!check.allowed) return false;
    for (const [res, val] of Object.entries(check.cost)) {
      this.economy.spend(res, val);
    }
    // ⏳ البحث يأخذ وقتًا: المستوى يُحتسب عند انتهائه (tick)
    const total = researchDuration(this.getLevel(categoryId, skillId)) * 1000;
    this.active = { cat: categoryId, skill: skillId, endsAt: now + total, total };
    const requestId = this._request("start", check.cost);
    if (requestId) {
      Object.assign(this._pending, { cat: categoryId, skill: skillId, key: `${categoryId}.${skillId}`, level: this.getLevel(categoryId, skillId) });
      this.send({ type: "research_start", categoryId, skillId, requestId });
    }
    if (this._onChanged) this._onChanged(categoryId, skillId, this.getLevel(categoryId, skillId));
    return true;
  }

  /** الوقت المتبقي للبحث الجاري (ms) */
  remainingMs(now = Date.now()) {
    return this.active ? Math.max(0, this.active.endsAt - now) : 0;
  }

  /** يُستدعى دوريًا: إن انتهى البحث يرفع المستوى. @returns {object|null} ما اكتمل */
  tick(now = Date.now(), { local = false } = {}) {
    const a = this.active;
    if (!a || now < a.endsAt) return null;
    // نتأكد من الخادم (ساعته هي المرجع)؛ رده يصحح أي فرق
    if (!local && !this._pending) this.sync();
    this.active = null;
    const key = `${a.cat}.${a.skill}`;
    const def = this.getSkillDef(a.cat, a.skill);
    this.research[key] = Math.min(def?.maxLevel ?? Infinity, (this.research[key] || 0) + 1);
    if (this._onChanged) this._onChanged(a.cat, a.skill, this.research[key]);
    return { cat: a.cat, skill: a.skill, level: this.research[key], name: def?.name || a.skill };
  }

  /** 💎 إنهاء البحث الجاري فورًا بالجواهر */
  finishNow(now = Date.now()) {
    if (!this.active) return { ok: false, reason: "لا يوجد بحث جارٍ" };
    const gems = finishNowGems(this.remainingMs(now));
    if (!this.economy.canAfford("gems", gems)) return { ok: false, reason: "الجواهر غير كافية", gems };
    this.economy.spend("gems", gems);
    const endsAt = this.active.endsAt;
    const requestId = this._request("finish", { gems });
    if (requestId) {
      this._pending.endsAt = endsAt;
      this.send({ type: "research_finish_now", requestId });
    }
    this.active.endsAt = now;
    return { ok: true, gems, done: this.tick(now, { local: true }) };
  }

  getEffects() {
    const effects = {
      defensePercent: 0, moveSpeedPercent: 0, endurancePercent: 0,
      goldProduction: 0, crystalProduction: 0, buildSpeed: 0,
      dodgePercent: 0, xpBonusPercent: 0, gemProduction: 0,
    };
    for (const [catId, cat] of Object.entries(RESEARCH_DEFS)) {
      for (const [skillId, skill] of Object.entries(cat.skills)) {
        const level = this.getLevel(catId, skillId);
        for (const [effect, perLevel] of Object.entries(skill.effectPerLevel)) {
          effects[effect] = (effects[effect] || 0) + level * perLevel;
        }
      }
    }
    return effects;
  }

  getCategories() {
    return Object.values(RESEARCH_DEFS).filter(cat => this.isCategoryUnlocked(cat.id));
  }

  loadState(saved) {
    if (!saved) return;
    if (saved.research) this.research = { ...saved.research };
    if (saved.academyLevel !== undefined) this.academyLevel = saved.academyLevel;
    if (saved.palaceLevel !== undefined) this.palaceLevel = saved.palaceLevel;
    const a = saved.active;
    this.active = a && this.getSkillDef(a.cat, a.skill) && Number.isFinite(a.endsAt)
      ? { cat: a.cat, skill: a.skill, endsAt: a.endsAt, total: Number(a.total) || 0 }
      : null;
  }

  getSaveData() {
    return {
      research: this.research,
      academyLevel: this.academyLevel,
      palaceLevel: this.palaceLevel,
      active: this.active,
    };
  }
}

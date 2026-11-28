/**
 * 💰 investments.js — نظام الاستثمار الصحراوي (منطق فقط، بلا DOM)
 *
 * ═══ لماذا هذا النظام ═══
 * قبل إضافته لم يكن في اللعبة أي مولّد **نقد (cash)** سلبي:
 *   - الواحات (`oasis-manager`) تُنتج **ذهبًا** (gold).
 *   - خزانة الموارد (`kingdom-buildings` → resourceDepot) تُنتج **ذهبًا** أيضًا.
 *   - النقد يأتي فقط من الوحوش والزعماء والمهام والسوق — أي أنه الندرة الحقيقية
 *     التي تقف أمام كل ترقية (500–3000 لكل مبنى).
 * فالاستثمار هو الحلقة المفقودة: يحوّل الذهب المتراكم (بلا مصرف حقيقي) إلى
 * أصل ثابت يُدرّ نقدًا كل ساعة — بما في ذلك أثناء غياب اللاعب (بسقف 8 ساعات).
 *
 * ═══ قواعد ثابتة ═══
 * - لا يوجد عشوائية: كل رقم قابل للحساب مسبقًا (عائد/ساعة، مدة استرداد).
 * - السقف الزمني (CAP_HOURS) يمنع جمع أسبوع كامل دفعة واحدة.
 * - نردّ فرق الكسور: الجمع يقتطع الجزء الصحيح ويترك الكسر في الخزنة.
 * - الحالة كلها قابلة للحفظ/الاسترجاع عبر getSaveData/loadState.
 */

/** ساعات التجميع القصوى بلا حضور اللاعب */
export const CAP_HOURS = 8;

/** وزن القوة (UPS) لكل مستوى استثمار — أقل من مباني المملكة (600) لأنها مبانٍ حربية */
export const INVESTMENT_POWER_PER_LEVEL = 300;

/**
 * تعريفات الأصول.
 *
 * hourly: العائد لكل مستوى لكل ساعة (ساعة حقيقية، تُحسب أيضًا بلا اتصال).
 * baseCost + scale: تكلفة المستوى n = floor(baseCost * scale^n).
 * unlock: {palaceLevel, playerLevel} — شرط ظهور الأصل.
 */
export const INVESTMENT_DEFS = {
  caravan: {
    id: "caravan",
    name: "قافلة تجارية",
    icon: "🐪",
    desc: "قوافل تبيع التمر والجلود في أسواق القبائل وتعود بالنقد",
    maxLevel: 15,
    baseCost: { cash: 1200, gold: 60 },
    scale: 1.18,
    hourly: { cash: 200 },
    unlock: {},
  },
  well: {
    id: "well",
    name: "بئر ارتوازي",
    icon: "💧",
    desc: "بئر يبيع الماء للعابرين — نقد وماء كل ساعة",
    maxLevel: 12,
    baseCost: { cash: 700, gold: 30 },
    scale: 1.16,
    hourly: { cash: 120, water: 6 },
    unlock: { palaceLevel: 1 },
  },
  palmGrove: {
    id: "palmGrove",
    name: "بستان نخيل",
    icon: "🌴",
    desc: "بستان يمول المطبخ ويبيع الفائض — نقد وطعام كل ساعة",
    maxLevel: 12,
    baseCost: { cash: 900, gold: 45 },
    scale: 1.17,
    hourly: { cash: 150, food: 10 },
    unlock: { palaceLevel: 1 },
  },
  saltMine: {
    id: "saltMine",
    name: "منجم ملح",
    icon: "⛏️",
    desc: "الملح ذهب الصحراء الأبيض — نقد وملح يغذّي السوق",
    maxLevel: 12,
    baseCost: { cash: 1600, gold: 90 },
    scale: 1.19,
    hourly: { cash: 250, salt: 4 },
    unlock: { palaceLevel: 2 },
  },
  brokerage: {
    id: "brokerage",
    name: "سمسرة السوق",
    icon: "🏦",
    desc: "وسيط يشتري من القوافل ويبيع للمدن — أعلى عائد نقدي وأعلى كلفة",
    maxLevel: 10,
    baseCost: { cash: 3000, gold: 150 },
    scale: 1.2,
    hourly: { cash: 400, gold: 25 },
    unlock: { palaceLevel: 3, playerLevel: 10 },
  },
};

export const INVESTMENT_IDS = Object.keys(INVESTMENT_DEFS);

/** الموارد التي قد يعطيها الاستثمار */
export const INVESTMENT_RESOURCES = ["cash", "gold", "food", "water", "salt"];

/** تكلفة المستوى التالي من أصل معيّن */
export function computeInvestmentCost(investmentId, currentLevel) {
  const def = INVESTMENT_DEFS[investmentId];
  if (!def) return null;
  const level = Math.max(0, Number(currentLevel) || 0);
  const scale = Math.pow(def.scale, level);
  const cost = {};
  for (const [res, val] of Object.entries(def.baseCost)) {
    cost[res] = Math.max(1, Math.floor(val * scale));
  }
  return cost;
}

/** هل الأصل مفتوح؟ يرجع نصّ السبب أو null */
export function investmentLockReason(investmentId, ctx = {}) {
  const def = INVESTMENT_DEFS[investmentId];
  if (!def) return "أصل غير معروف";
  const need = def.unlock || {};
  const palace = Number(ctx.palaceLevel) || 0;
  if (need.palaceLevel && palace < need.palaceLevel) {
    return `ارفع بيت الزعيم إلى المستوى ${need.palaceLevel}`;
  }
  const playerLevel = Number(ctx.playerLevel) || 1;
  if (need.playerLevel && playerLevel < need.playerLevel) {
    return `تحتاج المستوى ${need.playerLevel}`;
  }
  return null;
}

/** مدة استرداد رأس المال بالساعات عند مستوى معيّن (تكلفة/عائد) */
export function investmentPaybackHours(investmentId, level) {
  const def = INVESTMENT_DEFS[investmentId];
  if (!def) return 0;
  const cost = computeInvestmentCost(investmentId, Math.max(0, (level || 1) - 1));
  const hourlyCash = (def.hourly.cash || 0);
  if (!cost || hourlyCash <= 0) return 0;
  return cost.cash / hourlyCash;
}

export class Investments {
  /**
   * @param {object} opts
   * @param {object} opts.economy  كائن Economy (spend/addRaw/canAfford)
   * @param {function} [opts.now]  مصدر الوقت (للاختبارات)
   * @param {function} [opts.context]  يُرجع {palaceLevel, playerLevel}
   */
  constructor({ economy, now = () => Date.now(), context = () => ({}) } = {}) {
    this.economy = economy;
    this._now = now;
    this._context = context;
    this.levels = {};
    /** الخزنة: { [investmentId]: { cash: n, ... } } */
    this.pending = {};
    this.lastTs = now();
    this.totalInvested = 0;
    this.collectedTotal = 0;
    this._onChanged = null;
  }

  // ─── الحالة ───────────────────────────────────────────────────────

  getLevel(id) {
    return Number(this.levels[id]) || 0;
  }

  costOf(id) {
    return computeInvestmentCost(id, this.getLevel(id));
  }

  lockReason(id) {
    return investmentLockReason(id, this._context());
  }

  isMaxed(id) {
    return this.getLevel(id) >= (INVESTMENT_DEFS[id]?.maxLevel || 0);
  }

  /** سبب منع الترقية، أو null إن كانت ممكنة */
  blockReason(id) {
    const def = INVESTMENT_DEFS[id];
    if (!def) return "أصل غير معروف";
    const lock = this.lockReason(id);
    if (lock) return lock;
    if (this.isMaxed(id)) return "وصل لأقصى مستوى";
    const cost = this.costOf(id);
    for (const [res, val] of Object.entries(cost)) {
      if (!this.economy || !this.economy.canAfford(res, val)) {
        return `تحتاج ${val} ${RES_LABEL[res] || res}`;
      }
    }
    return null;
  }

  // ─── الترقية ─────────────────────────────────────────────────────

  /** يرفع مستوى الأصل إن كان مسموحًا. يرجع {ok, cost} أو {ok:false, reason} */
  invest(id) {
    const reason = this.blockReason(id);
    if (reason) return { ok: false, reason };
    const cost = this.costOf(id);
    for (const [res, val] of Object.entries(cost)) {
      this.economy.spend(res, val);
    }
    this.levels[id] = this.getLevel(id) + 1;
    this.totalInvested += Number(cost.cash) || 0;
    if (this._onChanged) this._onChanged(id, this.levels[id]);
    return { ok: true, cost, level: this.levels[id] };
  }

  // ─── التجميع ─────────────────────────────────────────────────────

  /** معدل الإنتاج الكلي لكل ساعة حسب المستويات الحالية */
  getHourly() {
    const out = {};
    for (const id of INVESTMENT_IDS) {
      const def = INVESTMENT_DEFS[id];
      const lvl = this.getLevel(id);
      if (lvl <= 0) continue;
      for (const [res, per] of Object.entries(def.hourly)) {
        out[res] = (out[res] || 0) + per * lvl;
      }
    }
    return out;
  }

  /** سقف الخزنة لكل أصل ولكل مورد (عائد الساعة × ساعات السقف) */
  _capFor(id) {
    const def = INVESTMENT_DEFS[id];
    const lvl = this.getLevel(id);
    const caps = {};
    for (const [res, per] of Object.entries(def.hourly)) {
      caps[res] = per * lvl * CAP_HOURS;
    }
    return caps;
  }

  /**
   * يُضيف الإنتاج المتراكم منذ آخر احتساب.
   * @param {number} elapsedSec ثوانٍ حقيقية منقضية (سالب/صفر = لا شيء)
   */
  accrue(elapsedSec) {
    const secs = Number(elapsedSec);
    if (!Number.isFinite(secs) || secs <= 0) return;
    // سقف صريح: لا أكثر من CAP_HOURS لكل احتساب واحد
    const capped = Math.min(secs, CAP_HOURS * 3600);
    for (const id of INVESTMENT_IDS) {
      const lvl = this.getLevel(id);
      if (lvl <= 0) continue;
      const def = INVESTMENT_DEFS[id];
      const caps = this._capFor(id);
      const bucket = (this.pending[id] = this.pending[id] || {});
      for (const [res, per] of Object.entries(def.hourly)) {
        const add = per * lvl * capped / 3600;
        const next = (bucket[res] || 0) + add;
        bucket[res] = Math.min(caps[res], next);
      }
    }
    this.lastTs = this._now();
  }

  /** يُستدعى من حلقة اللعبة */
  tick(dt) {
    this.accrue(dt);
  }

  /** احتساب فترة الغياب عند التحميل (من آخر طابع زمني محفوظ) */
  accrueOffline() {
    const now = this._now();
    const elapsed = (now - this.lastTs) / 1000;
    if (!Number.isFinite(elapsed) || elapsed <= 0) {
      // ساعة رجعت للخلف أو أول تشغيل — لا نمنح شيئًا ونعيد الضبط
      this.lastTs = now;
      return 0;
    }
    this.accrue(elapsed);
    this.lastTs = now;
    return Math.min(elapsed / 3600, CAP_HOURS);
  }

  /** ما هو مستعد للجمع الآن */
  getPending(id) {
    if (id) return { ...(this.pending[id] || {}) };
    const out = {};
    for (const vid of INVESTMENT_IDS) {
      for (const [res, val] of Object.entries(this.pending[vid] || {})) {
        if (val > 0) out[res] = (out[res] || 0) + val;
      }
    }
    return out;
  }

  /** هل الخزنة ممتلئة لهذا الأصل؟ */
  isFull(id) {
    const lvl = this.getLevel(id);
    if (lvl <= 0) return false;
    const caps = this._capFor(id);
    const bucket = this.pending[id] || {};
    return Object.entries(caps).some(([res, cap]) => (bucket[res] || 0) >= cap - 1e-6);
  }

  /** يجمع أصلًا واحدًا — يرجع {ok, gained} */
  collect(id) {
    if (!INVESTMENT_DEFS[id]) return { ok: false, reason: "أصل غير معروف", gained: {} };
    const bucket = this.pending[id] || {};
    const gained = {};
    let any = false;
    for (const res of INVESTMENT_RESOURCES) {
      const val = Math.floor(bucket[res] || 0);
      if (val > 0) {
        gained[res] = val;
        bucket[res] = (bucket[res] || 0) - val; // يبقى الكسر — لا يُهدر
        if (this.economy) this.economy.addRaw(res, val);
        if (res === "cash") this.collectedTotal += val;
        any = true;
      }
    }
    return any ? { ok: true, gained } : { ok: false, reason: "لا شيء للجمع", gained: {} };
  }

  /** يجمع كل الأصول — يرجع {gained, count} */
  collectAll() {
    const total = {};
    let count = 0;
    for (const id of INVESTMENT_IDS) {
      const r = this.collect(id);
      if (r.ok) {
        count++;
        for (const [res, val] of Object.entries(r.gained)) total[res] = (total[res] || 0) + val;
      }
    }
    return { gained: total, count };
  }

  /** مساهمة القوة في UPS */
  getPower() {
    let lv = 0;
    for (const id of INVESTMENT_IDS) lv += this.getLevel(id);
    return lv * INVESTMENT_POWER_PER_LEVEL;
  }

  // ─── الحفظ ──────────────────────────────────────────────────────

  getSaveData() {
    // نسخة نظيفة: أرقام مقرّبة لتقليل حجم الحفظ
    const levels = {};
    for (const id of INVESTMENT_IDS) if (this.getLevel(id) > 0) levels[id] = this.getLevel(id);
    const pending = {};
    for (const id of INVESTMENT_IDS) {
      const bucket = this.pending[id];
      if (!bucket) continue;
      const clean = {};
      for (const res of INVESTMENT_RESOURCES) {
        const v = bucket[res];
        if (v > 0) clean[res] = Math.round(v * 1000) / 1000;
      }
      if (Object.keys(clean).length) pending[id] = clean;
    }
    return { levels, pending, lastTs: this.lastTs, totalInvested: this.totalInvested, collectedTotal: this.collectedTotal };
  }

  loadState(data) {
    if (!data || typeof data !== "object") return;
    const levels = data.levels && typeof data.levels === "object" ? data.levels : {};
    this.levels = {};
    for (const id of INVESTMENT_IDS) {
      const lvl = Math.max(0, Math.floor(Number(levels[id]) || 0));
      if (lvl > 0) this.levels[id] = Math.min(lvl, INVESTMENT_DEFS[id].maxLevel);
    }
    this.pending = {};
    const pending = data.pending && typeof data.pending === "object" ? data.pending : {};
    for (const id of INVESTMENT_IDS) {
      const bucket = pending[id];
      if (!bucket || typeof bucket !== "object") continue;
      const clean = {};
      for (const res of INVESTMENT_RESOURCES) {
        const v = Number(bucket[res]);
        if (Number.isFinite(v) && v > 0) clean[res] = Math.min(v, this._capFor(id)[res] ?? v);
      }
      if (Object.keys(clean).length) this.pending[id] = clean;
    }
    this.totalInvested = Math.max(0, Number(data.totalInvested) || 0);
    this.collectedTotal = Math.max(0, Number(data.collectedTotal) || 0);
    const ts = Number(data.lastTs);
    this.lastTs = Number.isFinite(ts) && ts > 0 ? ts : this._now();
  }
}

const RES_LABEL = { cash: "نقد", gold: "ذهب", food: "طعام", water: "ماء", salt: "ملح" };

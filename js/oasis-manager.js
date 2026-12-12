// ⚖️ سلّم الواحات يغطي منحنى القوة كله (حرس القرى: الوادي 5K-14K، الأطلال
// 20K-80K، الجبل 90K-230K، السهول 300K-640K، العرش 750K-1.25M): واحة أو اثنتان
// لكل مرحلة، ودخلها ≈ نصف ذهب قرى تلك المرحلة فلا تطغى عليها.
// 💰 income = ذهب كل دورة 15 ثانية (كان يُدفع كل ثانية خطأً فيعطي 15 ضعفًا:
// 1.2 مليون ذهب/ساعة بخمس واحات). goldCost وcaptureWater كلفة الاحتلال.
// يطابق OASIS_CAPTURE_DATA في server/validation/player.js (اختبار تطابق).
export const OASIS_DATA = [
  { id: 1, name: "واحة البداية", icon: "🌴", status: "free", capturePower: 0, captureWater: 0, goldCost: 0, income: 5 },
  { id: 2, name: "واحة النخيل", icon: "🌵", status: "hostile", capturePower: 8000, captureWater: 40, goldCost: 300, income: 15 },
  { id: 3, name: "واحة الكنز", icon: "💎", status: "hostile", capturePower: 25000, captureWater: 60, goldCost: 1000, income: 30 },
  { id: 4, name: "واحة الأساطير", icon: "🏺", status: "hostile", capturePower: 70000, captureWater: 80, goldCost: 3000, income: 60 },
  { id: 5, name: "واحة الفراعنة", icon: "👑", status: "hostile", capturePower: 160000, captureWater: 100, goldCost: 8000, income: 100 },
  { id: 6, name: "واحة القوافل", icon: "🐪", status: "hostile", capturePower: 350000, captureWater: 150, goldCost: 25000, income: 250 },
  { id: 7, name: "واحة الهلال", icon: "🌙", status: "hostile", capturePower: 750000, captureWater: 200, goldCost: 80000, income: 600 },
  { id: 8, name: "واحة العرش", icon: "🏆", status: "hostile", capturePower: 1200000, captureWater: 300, goldCost: 200000, income: 1200 },
];

/** دورة دفع دخل الواحات بالثواني (income لكل دورة) */
export const OASIS_PAYOUT_SEC = 15;

/** 🌴 «اقتربت»: من 90% من قوة الواحة المطلوبة يظهر للاعب كم بقي */
export const NEAR_RATIO = 0.9;

export class OasisManager {
  constructor(economy) {
    this.economy = economy;
    this.oases = OASIS_DATA.map(o => ({ ...o, captured: o.status === "free" }));
    this._onOasesChanged = null;
    this._events = null; // مرجع لـ EventManager
    this._allianceManager = null;
    this._accGold = 0;
    this._payoutInterval = OASIS_PAYOUT_SEC;
  }

  // 🛡️ مكافأة دخل مستوى التحالف (incomeMult) — كانت مُحسَبة على العميل
  // (js/alliance-manager.js) لكن معروضة فقط بلا أي تطبيق فعلي على أي دخل.
  setAllianceManager(allianceManager) {
    this._allianceManager = allianceManager;
  }

  get totalIncome() {
    const base = this.oases.reduce((sum, o) => o.captured ? sum + o.income : sum, 0);
    const incomeMult = this._allianceManager?.incomeMult || 1;
    return base * incomeMult;
  }

  get capturedCount() {
    return this.oases.filter(o => o.captured).length;
  }

  canCapture(oasisId) {
    const o = this.oases.find(o => o.id === oasisId);
    if (!o || o.captured) return false;
    if (o.status === "free") return true;
    // يتطلب قوة + ذهب لفتح الواحة
    if (this.economy.power < o.capturePower) return false;
    const cost = o.goldCost || 0;
    return this.economy.gold >= cost && this.economy.water >= (o.captureWater || 0);
  }

  /** تكلفة احتلال الواحة { gold, water } — للعرض في الواجهة */
  getCaptureCost(oasisId) {
    const o = this.oases.find(o => o.id === oasisId);
    if (!o) return { gold: 0, water: 0 };
    return { gold: o.status === "free" ? 0 : (o.goldCost || 0), water: o.captureWater || 0 };
  }

  /**
   * 🌴 غلاف توافقي: الواجهة كانت تنادي `captureOasis` — وهي دالة غير موجودة —
   * وتمرّر فهرس البطاقة بدل معرّف الواحة، فيفشل الاحتلال دائمًا برسالة مضلّلة.
   * نقبل الآن المعرّف أو الفهرس.
   */
  captureOasis(oasisIdOrIndex) {
    const byId = this.oases.find(o => o.id === oasisIdOrIndex);
    const target = byId || this.oases[oasisIdOrIndex];
    return target ? this.capture(target.id) : false;
  }

  /** أول واحة غير محتلة قوتك بين 90% و100% من المطلوب (أو null) */
  getNearOasis() {
    const p = Number(this.economy.power) || 0;
    const o = this.oases.find(x => !x.captured && x.status !== "free" && p < x.capturePower && p >= x.capturePower * NEAR_RATIO);
    return o ? { id: o.id, name: o.name, icon: o.icon, gap: Math.ceil(o.capturePower - p) } : null;
  }

  /** سبب تعذّر الاحتلال — للواجهة (قوة/ذهب/ماء) */
  getBlockReason(oasisId) {
    const o = this.oases.find(o => o.id === oasisId) || this.oases[oasisId];
    if (!o) return { code: "unknown", text: "واحة غير معروفة" };
    if (o.captured) return { code: "captured", text: "محتلة بالفعل" };
    if (o.status === "free") return null;
    if (this.economy.power < o.capturePower) {
      const gap = o.capturePower - this.economy.power;
      if (this.economy.power >= o.capturePower * NEAR_RATIO) {
        return { code: "power_near", text: `اقتربت! ينقصك ${Math.ceil(gap).toLocaleString()} 💪 فقط` };
      }
      return { code: "power", text: `تحتاج ${o.capturePower.toLocaleString()} 💪 (لديك ${this.economy.power.toLocaleString()})` };
    }
    const cost = o.goldCost || 0;
    if (this.economy.gold < cost) return { code: "gold", text: `تحتاج ${cost.toLocaleString()} 🪙` };
    if (this.economy.water < (o.captureWater || 0)) {
      return { code: "water", text: `تحتاج ${o.captureWater} 💧` };
    }
    return null;
  }

  capture(oasisId) {
    const o = this.oases.find(o => o.id === oasisId);
    if (!o || o.captured) return false;
    if (o.status === "free") {
      o.captured = true;
      this.economy.addXp(50);
      if (this._onOasesChanged) this._onOasesChanged(this.getState());
      return true;
    }
    if (this.economy.power < o.capturePower) return false;
    const cost = o.goldCost || 0;
    if (this.economy.gold < cost) return false;
    if (this.economy.water < (o.captureWater || 0)) return false;
    this.economy.gold -= cost;
    this.economy.spend("water", o.captureWater || 0);
    o.captured = true;
    this.economy.addXp(50);
    if (this._onOasesChanged) this._onOasesChanged(this.getState());
    return true;
  }

  tick(dt) {
    let income = this.totalIncome;
    if (income > 0) {
      if (this._events) {
        const mult = this._events.getMult("mult_oasis");
        if (mult > 1) income *= mult;
      }
      this._accGold += income * dt / this._payoutInterval;
      if (this._accGold >= 1) {
        const payout = Math.floor(this._accGold);
        this.economy.addRaw("gold", payout);
        this._accGold -= payout;
      }
    }
    // 🌿 الأعشاب تنمو في الواحات المحتلة (0.05/ث لكل واحة معادية أُحتلت ≈ 180/ساعة)
    // — كانت مادة تصنيع بلا أي مصدر (10 فقط عند البدء، ثم لا شيء أبدًا)
    const hostileCaptured = this.oases.filter(o => o.captured && o.status === "hostile").length;
    if (hostileCaptured > 0) {
      this._accHerbs = (this._accHerbs || 0) + 0.05 * hostileCaptured * dt;
      if (this._accHerbs >= 1) {
        const payout = Math.floor(this._accHerbs);
        this.economy.addRaw("herbs", payout);
        this._accHerbs -= payout;
      }
    }
  }

  getState() {
    return this.oases.map(o => ({
      id: o.id, name: o.name, icon: o.icon, captured: o.captured,
      capturePower: o.capturePower, captureWater: o.captureWater || 0,
      gold: o.status === "free" ? 0 : (o.goldCost || 0),
      income: o.income,
      incomePerMin: Math.round(o.income * 60 / OASIS_PAYOUT_SEC)
    }));
  }

  loadState(saved) {
    if (!saved || !Array.isArray(saved)) return;
    for (const s of saved) {
      const o = this.oases.find(o => o.id === s.id);
      if (o) o.captured = s.captured;
    }
  }
}

// ═══════════════════════════════════════════════════════════════════
//  🧭 خطواتك الأولى — توجيه اللاعب الجديد في دقائقه الخمس الأولى
//  سلسلة أهداف قصيرة بمكافآت فورية كبيرة: تدريب ← قتال ← تجهيز سلاح
//  تظهر كبانر هدف ثابت أسفل الشاشة وتختفي نهائياً بعد الإكمال
// ═══════════════════════════════════════════════════════════════════

const FIRST_STEPS = [
  { id: "train",  icon: "⚔️", goal: "درّب جيشك",   hint: "القائمة السريعة أسفل الشاشة", reward: { cash: 300 },  rewardLabel: "+300 💵" },
  { id: "kill",   icon: "🗡️", goal: "اقتل أول وحش",  hint: "اضغط هنا للدخول لخريطة العالم", reward: { gems: 20 },  rewardLabel: "+20 💎" },
  { id: "equip",  icon: "🛡️", goal: "جهّز سلاحاً",   hint: "الترقية ← الأسلحة", reward: { cash: 500, gems: 10 }, rewardLabel: "+500 💵 +10 💎" },
];

const STORAGE_KEY = "first_steps_v1";

export class FirstStepsManager {
  constructor(economy) {
    this.economy = economy;
    this.stepIndex = 0;
    // 🛡️ يُستدعى بمعرّف الخطوة الحالية عند الضغط على البانر — main.js يربطها
    // بالتنقل الفعلي (فتح مكتبة الأسلحة، اللوحة السريعة، خريطة العالم..)
    this._onGoto = null;
    this._load();
  }

  /** رد الخادم: أضف ما منحه فعلًا */
  applyServerGrant(msg) {
    if (!msg?.ok || !msg.granted) return;
    const res = this.economy?.resources;
    if (!res) return;
    // مرآة لما أضافه الخادم فعلًا (بلا مضاعفات addRaw المحلية)
    for (const [k, v] of Object.entries(msg.granted)) if (v > 0 && res[k] !== undefined) res[k] = (Number(res[k]) || 0) + v;
  }

  get done() { return this.stepIndex >= FIRST_STEPS.length; }
  get current() { return this.done ? null : FIRST_STEPS[this.stepIndex]; }

  _load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) this.stepIndex = JSON.parse(raw).stepIndex || 0;
    } catch { /* تجاهل */ }
  }

  _save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ stepIndex: this.stepIndex })); } catch { /* تجاهل */ }
  }

  /** يُستدعى من نقاط اللعب: notify('train') / notify('kill') / notify('equip') */
  async notify(actionId) {
    const step = this.current;
    if (!step || step.id !== actionId) return;
    // 💎 المكافأة يمنحها الخادم (server/logic/serverGems.js) مرة لكل حساب، والرد
    // first_step_claim_response يضيفها هنا عبر applyServerGrant
    this._send?.({ type: "first_step_claim", id: step.id });
    this.stepIndex++;
    this._save();
    // احتفال
    try {
      const { celebrate, confettiBurst } = await import("./celebrations.js");
      if (this.done) {
        celebrate("mode_win", `🧭 أكملت خطواتك الأولى! ${step.rewardLabel}`);
      } else {
        confettiBurst(window.__dkLowPerf ? 5 : 10);
        if (window._audio) window._audio.sfxCollect();
      }
      // 🎁 المكافأة الفورية ظاهرة للاعب (يمنحها الخادم)
      window._storeRef?.set?.("notification", { text: `🎁 ${step.goal}: ${step.rewardLabel}`, t: Date.now() });
    } catch { /* الاحتفال اختياري */ }
    this.render();
  }

  /** بانر الهدف الحالي أسفل الشاشة — معطّل */
  render() {
    document.getElementById("first-steps-banner")?.remove();
  }
}

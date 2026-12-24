// ═══════════════════════════════════════════════════════════════════
//  🧭 خطواتك الأولى — توجيه اللاعب الجديد في دقائقه الخمس الأولى
//  سلسلة أهداف قصيرة بمكافآت فورية كبيرة: تدريب ← قتال ← تجهيز سلاح
//  تظهر كبطاقة في صف «ماذا تبقّى لك» على شاشة أراضي (guideCard)، وخطوة القتال تظهر
//  أيضًا كبانر صغير داخل الخريطة (render). تختفي نهائياً بعد الإكمال
// ═══════════════════════════════════════════════════════════════════

const FIRST_STEPS = [
  { id: "train",  icon: "⚔️", goal: "درّب جيشك",   hint: "رقِّ الجنود في ساحة الجيش", reward: { cash: 300 },  rewardLabel: "+300 💵" },
  { id: "kill",   icon: "🗡️", goal: "اقتل أول وحش",  hint: "ادخل خريطة العالم", reward: { gems: 20 },  rewardLabel: "+20 💎" },
  { id: "equip",  icon: "🛡️", goal: "جهّز سلاحاً",   hint: "من مكتبة الأسلحة", reward: { cash: 500, gems: 10 }, rewardLabel: "+500 💵 +10 💎" },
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
    if (typeof document !== "undefined") this.render();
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

  /** 🧭 بطاقة الخطوة الحالية في صف «ماذا تبقّى لك» (null بعد الإكمال) */
  guideCard() {
    const step = this.current;
    if (!step) return null;
    return {
      key: "first_step", step: "★", icon: step.icon, title: step.goal, need: `${step.rewardLabel} · ${step.hint}`,
      val: `${this.stepIndex + 1}/${FIRST_STEPS.length}`,
      pct: Math.round((this.stepIndex / FIRST_STEPS.length) * 100),
      ready: true, locked: false, action: { type: "first_step" },
    };
  }

  /** الانتقال لمكان الخطوة الحالية (main.js يربط _onGoto) */
  goto() {
    if (this.current) this._onGoto?.(this.current.id);
  }

  /**
   * بانر خطوة القتال داخل الخريطة فقط (CSS يخفيه خارجها). خطوات التدريب والتجهيز بطاقات
   * في شاشة أراضي: البانر العائم كان يغطي زر «ابدأ المعركة» وبطاقات الصفحات الأخرى.
   */
  render() {
    if (typeof document === "undefined") return;
    document.getElementById("first-steps-banner")?.remove();
    const step = this.current;
    if (!step || step.id !== "kill" || !document.body) return;
    const banner = document.createElement("div");
    banner.id = "first-steps-banner";
    banner.className = "first-steps-banner";
    banner.dataset.scope = "world";
    banner.setAttribute("role", "status");

    const icon = document.createElement("span");
    icon.className = "fs-icon";
    icon.textContent = step.icon;

    const text = document.createElement("span");
    text.className = "fs-text";
    const goal = document.createElement("span");
    goal.className = "fs-goal";
    goal.textContent = step.goal;
    const reward = document.createElement("span");
    reward.className = "fs-reward";
    reward.textContent = step.rewardLabel;
    goal.appendChild(reward);
    const hint = document.createElement("span");
    hint.className = "fs-hint";
    hint.textContent = "المس وحشًا قريبًا لتهاجمه";
    text.append(goal, hint);

    const progress = document.createElement("span");
    progress.className = "fs-progress";
    progress.textContent = `${this.stepIndex + 1}/${FIRST_STEPS.length}`;

    banner.append(icon, text, progress);
    document.body.appendChild(banner);
  }
}

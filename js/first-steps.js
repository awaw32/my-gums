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
    // منح المكافأة
    if (step.reward.cash) this.economy?.addRaw("cash", step.reward.cash);
    if (step.reward.gems) this.economy?.addRaw("gems", step.reward.gems);
    this.stepIndex++;
    this._save();
    // احتفال
    try {
      const { celebrate, confettiBurst } = await import("./celebrations.js");
      if (this.done) {
        celebrate("mode_win", `🧭 أكملت خطواتك الأولى! ${step.rewardLabel}`);
      } else {
        confettiBurst(10);
        if (window._audio) window._audio.sfxCollect();
      }
    } catch { /* الاحتفال اختياري */ }
    this.render();
  }

  /** بانر الهدف الحالي أسفل الشاشة */
  render() {
    let banner = document.getElementById("first-steps-banner");
    if (this.done) { banner?.remove(); return; }
    const step = this.current;
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "first-steps-banner";
      banner.className = "first-steps-banner";
      banner.style.cursor = "pointer";
      document.body.appendChild(banner);
    }
    // نطاق المهمة: مهام القتال تظهر داخل الماب فقط، ومهام القرية/التدريب
    // على شاشات القوائم فقط — والأنماط (style-07) تتكفّل بالإظهار.
    banner.dataset.scope = step.id === "kill" ? "world" : "village";
    banner.innerHTML = `
      <span class="fs-icon">${step.icon}</span>
      <span class="fs-text">
        <span class="fs-goal">${step.goal}<b class="fs-reward">${step.rewardLabel}</b></span>
        <span class="fs-hint">${step.hint}</span>
      </span>
      <span class="fs-progress">${this.stepIndex + 1}/${FIRST_STEPS.length}</span>
    `;
    // 🛡️ الضغط على البانر ينقل اللاعب فعلياً لمكان تنفيذ المهمة — كان البانر
    // زخرفياً بالكامل بلا أي معالج ضغط رغم أن hint يصف وجهة واضحة كل مرة.
    banner.onclick = () => { if (this._onGoto) this._onGoto(step.id); };
  }
}

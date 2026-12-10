const TUTORIAL_STEPS = [
  { id: "welcome", target: "#top-bar", text: "👋 مرحباً بك في ملك الصحراء! هذا شريط الموارد — راقب أموالك 💵 وذهبك 🪙 وجواهرك 💎.", side: "bottom" },
  { id: "territories", target: "[data-screen='territories']", text: "🗺️ أراضي — قريتك الحالية. اضغط «بناء» على كل حوض، ثم طوّر المباني لزيادة دخلك وقوتك.", side: "top" },
  { id: "menu", target: "#dk-hud-toggle", text: "☰ زر القائمة أعلى الأراضي يفتح الأيقونات: المهام، المخزون، السوق، الواحات، البطل، الأحداث ومجلس الشيوخ.", side: "bottom" },
  { id: "quests", target: "#dk-icon-row", text: "📜 المهام — أكمل فصول القصة لتنتقل إلى القرية التالية وتحصل على مكافآت كبيرة.", side: "bottom" },
  { id: "promotion", target: "[data-screen='promotion']", text: "⭐ الترقية — الأسلحة، ساحة الجيش، المعرفة، مباني المملكة، الاستثمار والمتجر. هنا تصنع قوتك.", side: "top" },
  { id: "war", target: "[data-screen='war']", text: "⚔️ حرب — أربعة أنماط: الاستخراج، الحشد، الكهف، والمعركة الملكية.", side: "top" },
  { id: "alliance", target: "[data-screen='alliance']", text: "👑 التحالف — أنشئ قبيلة أو انضم لواحدة لبونصات ضرر ودفاع ودخل، وشارك في الغارات والحروب القبلية.", side: "top" },
  { id: "ranking", target: "[data-screen='ranking']", text: "🏆 المرتبة — قارن قوتك بأقوى اللاعبين وأبطال الأسبوع.", side: "top" },
  { id: "prestige", target: "#dk-icon-row", text: "🔄 إعادة الميلاد — عند المستوى 110 ابدأ من جديد واحتفظ ببونص دائم.", side: "bottom" },
];

export class TutorialManager {
  constructor() {
    this.completed = false;
    this.currentStep = 0;
    this.dismissed = false;
    this._onComplete = null;
  }

  get needsTutorial() {
    return !this.completed && !this.dismissed;
  }

  get current() {
    if (this.currentStep >= TUTORIAL_STEPS.length) return null;
    return TUTORIAL_STEPS[this.currentStep];
  }

  next() {
    this.currentStep++;
    if (this.currentStep >= TUTORIAL_STEPS.length) {
      this.completed = true;
      if (this._onComplete) this._onComplete();
    }
  }

  skip() {
    this.dismissed = true;
    this.completed = true;
    if (this._onComplete) this._onComplete();
  }

  getState() {
    return { completed: this.completed, currentStep: this.currentStep, dismissed: this.dismissed };
  }

  loadState(saved) {
    if (!saved) return;
    this.completed = saved.completed || false;
    this.currentStep = saved.currentStep || 0;
    this.dismissed = saved.dismissed || false;
  }

  getSaveData() {
    return { completed: this.completed, currentStep: this.currentStep, dismissed: this.dismissed };
  }

  saveToDisk() {
    try {
      localStorage.setItem("tutorial_progress", JSON.stringify(this.getSaveData()));
    } catch {}
  }

  loadFromDisk() {
    try {
      const raw = localStorage.getItem("tutorial_progress");
      if (raw) this.loadState(JSON.parse(raw));
    } catch {}
  }
}

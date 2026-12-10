// ثلاث خطوات فقط: ما يحتاجه اللاعب ليبدأ. الباقي تشرحه الأيقونات حين تُفتح له
// (فتح تدريجي في الشريط العلوي) بدل جولة طويلة قبل أول لعب.
const TUTORIAL_STEPS = [
  { id: "territories", target: "[data-screen='territories']", text: "🗺️ هذه قريتك. اضغط «بناء» على خيمة القائد، واهزم حارسها لتبدأ.", side: "top" },
  { id: "war", target: "[data-screen='war']", text: "⚔️ من «حرب» تدخل الماب: اصطد الوحوش لترفع قوتك وتجمع الذهب.", side: "top" },
  { id: "menu", target: "#dk-hud-toggle", text: "☰ هنا القائمة: المهام والبطل والمخزون. أيقونات جديدة تظهر كلما تقدمت.", side: "bottom" },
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

// خطوة واحدة بلا نافذة: بطاقة «ماذا تبقّى» تلمع حتى يُبنى أول مبنى، وعندها تظهر هدية
// الترحيب وفيها ما يلزمه بعد ذلك. الباقي تشرحه الأيقونات حين تُفتح له.
const TUTORIAL_STEPS = [{ id: "first_building" }];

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
    // من توقف وسط الدرس القديم (ثلاث خطوات) تجاوز خطوته الوحيدة الآن
    if (this.currentStep >= TUTORIAL_STEPS.length) this.completed = true;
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

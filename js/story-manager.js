"use strict";

/**
 * مدير القصة - ملك الصحراء
 * يتحكم في عرض القصة والتقدم عبر الفصول
 */

import { STORY_CHAPTERS, STORY_VILLAGES } from './story.js';
import { getBossForVillage } from './enemies.js';
import { CinematicEngine } from './cinematic-engine.js';

const STORY_CLAIM_KEY = "story_claims_pending_v1";

export class StoryManager {
  constructor(economy, village, army, allianceManager, hero) {
    this.economy = economy;
    this.village = village;
    this.army = army;
    this.allianceManager = allianceManager;
    this.hero = hero;
    this.currentChapter = 1;
    this.completedChapters = [];
    this.currentScene = 0;
    this.scenesWatched = {};
    this.choicesMade = {}; // { chapterId: { sceneId: choiceIndex } }
    this.unlockedVillages = ["wadi"];
    // 🐉 زعماء الفصول المهزومون { chapterId: true } — إتمام الفصل صار يتطلب
    // هزيمة زعيمه (كان الزعيم اختياريًا تمامًا: لا رابط بين قتله والفصل)
    this.bossDefeated = {};
    this._onChapterComplete = null;
    this._onSceneWatched = null;
    this._onVillageUnlocked = null;
    this._onChapterScenesShow = null;
    this._onBossFight = null; // يُستدعى عند مشهد Boss
    
    // محرك السينماتيك
    this.cinematic = null;
    this._introPlayed = false;
    this._initCinematic();
  }

  _initCinematic() {
    try {
      if (typeof document !== "undefined" && document.body) {
        this.cinematic = new CinematicEngine(document.body);
      }
    } catch {
      this.cinematic = null;
    }
  }

  get currentChapterData() {
    return STORY_CHAPTERS.find(ch => ch.id === this.currentChapter);
  }

  get currentVillageData() {
    return STORY_VILLAGES.find(v => v.id === this.village.currentVillageId);
  }

  async playCinematicIntro() {
    if (this._introPlayed || !this.cinematic) return;
    this._introPlayed = true;
    await this.cinematic.playIntro();
  }

  async playChapterDialogue(sceneType) {
    if (!this.cinematic) return;
    const villageId = this.village.currentVillageId || "wadi";
    await this.cinematic.playDialogue(villageId, sceneType);
  }

  async playBossDialogue() {
    if (!this.cinematic) return;
    const villageId = this.village.currentVillageId || "wadi";
    await this.cinematic.playDialogue(villageId, "boss");
  }

  /** 🏜️ مشهد بداية FTUE — شاشة سوداء ثم حوار الشيخ، يُستدعى مرة واحدة للاعب الجديد فقط */
  async playFTUEIntro() {
    if (!this.cinematic) return;
    await this.cinematic.playFTUEBlackScreen("سنة 1400 هـ... احترقت واحة بني هلال");
    await this.cinematic.playDialogue("wadi", "ftueSheikh");
  }

  async playVictoryScene() {
    if (!this.cinematic) return;
    const villageId = this.village.currentVillageId || "wadi";
    await this.cinematic.playVictory(villageId);
  }

  isChapterUnlocked(chapterId) {
    const chapter = STORY_CHAPTERS.find(ch => ch.id === chapterId);
    if (!chapter) return false;
    if (chapterId === 1) return true;
    return this.completedChapters.includes(chapterId - 1) &&
           this.economy.level >= chapter.levelRequired;
  }

  isChapterComplete(chapterId) {
    return this.completedChapters.includes(chapterId);
  }

  /** اسم قرية الفصل الحالي (لرسائل الواجهة) */
  get currentVillageName() {
    return this.village?.currentVillage?.name || this.village?.currentVillageId || "—";
  }

  /** زعيم الفصل الحالي من تعريف الوحوش (أو null) */
  get currentBoss() {
    const chapter = this.currentChapterData;
    if (!chapter?.bossId) return null;
    try {
      return getBossForVillage(chapter.village) || null;
    } catch {
      return null;
    }
  }

  /** صحيح إن بقي زعيم الفصل الحالي بلا هزيمة (يُستخدم لإظهاره في الحملة) */
  isBossPending() {
    const chapter = this.currentChapterData;
    return !!(chapter?.bossId && !this.bossDefeated[chapter.id]);
  }

  /**
   * سبب تعذّر إكمال الفصل الحالي — null إن كان قابلًا للإكمال.
   * الترتيب يطابق شرائح التقدّم: قرية الفصل ← مباني القرية ← المستوى ← الزعيم.
   */
  getChapterBlockReason() {
    const chapter = this.currentChapterData;
    if (!chapter) return { code: "done", text: "أكملت جميع الفصول ✅" };
    if (this.completedChapters.includes(chapter.id)) return { code: "done", text: "الفصل مكتمل ✓" };
    // بوابة «القرية الصحيحة» تُفعَّل فقط إن كانت قرية الفصل مفتوحة أصلًا؛
    // وإلا فالمشكلة في الفتح لا في الانتقال (وحفظات قديمة/اختبارات)
    const villageUnlocked = this.unlockedVillages?.includes(chapter.village);
    if (chapter.village && villageUnlocked && this.village?.currentVillageId !== chapter.village) {
      const target = this.village?.villages?.find(v => v.id === chapter.village);
      return { code: "wrong_village", text: `انتقل إلى ${target?.name || "قرية الفصل"} أولًا` };
    }
    const built = (this.village?.buildings || []).filter(b => b.state === "ready" && b.level >= 1).length;
    const total = (this.village?.buildings || []).length;
    if (!this.village?.isVillageComplete()) {
      return { code: "buildings", text: `مباني القرية ${built}/${total}` };
    }
    if (this.economy.level < chapter.levelRequired) {
      return { code: "level", text: `بلوغ المستوى ${chapter.levelRequired} (الآن ${this.economy.level})` };
    }
    if (chapter.bossId && !this.bossDefeated[chapter.id]) {
      const boss = this.currentBoss;
      return { code: "boss", text: `اهزم زعيم الفصل: ${boss?.name || "الزعيم"}` };
    }
    return null;
  }

  canCompleteChapter() {
    return this.getChapterBlockReason() === null;
  }

  /** يُستدعى عند هزيمة أي زعيم — يسجّل الفصل الذي ينتمي إليه ويعيده (أو null) */
  markBossDefeated(bossId) {
    if (!bossId) return null;
    const chapter = STORY_CHAPTERS.find(ch => ch.bossId === bossId && !this.completedChapters.includes(ch.id));
    if (!chapter) return null;
    this.bossDefeated[chapter.id] = true;
    return chapter;
  }

  completeChapter() {
    if (!this.canCompleteChapter()) return false;

    const chapter = this.currentChapterData;
    this.completedChapters.push(chapter.id);
    this.bossDefeated[chapter.id] = true;

    // 📖 مكافآت الفصل وقريته يمنحها الخادم (story_claim) ويضيفها هنا applyServerClaim.
    // اللقب فقط يبقى على الجهاز.
    if (chapter.reward?.title) this._playerTitle = chapter.reward.title;
    this._queueClaim({ type: "story_claim", chapterId: chapter.id });

    // فتح القرية التالية
    const nextVillage = this.village.nextVillage;
    if (nextVillage && !this.unlockedVillages.includes(nextVillage.id)) {
      this.unlockedVillages.push(nextVillage.id);
      if (this._onVillageUnlocked) {
        this._onVillageUnlocked(nextVillage);
      }
    }

    // الانتقال للفصل التالي — الفصل الأخير (الإبيلوغ) ينتقل إلى ما بعد آخر فصل
    // بدل البقاء معروضًا كبطاقة مكرّرة «ابنِ جميع المباني أولاً» إلى الأبد
    if (this.currentChapter < STORY_CHAPTERS.length) {
      this.currentChapter++;
      this.currentScene = 0;
    } else {
      this.currentChapter = STORY_CHAPTERS.length + 1;
      this.currentScene = 0;
    }

    // مزامنة currentChapter مع village
    if (this.village) this.village.currentChapter = this.currentChapter;

    if (this._onChapterComplete) {
      this._onChapterComplete(chapter);
    }

    return true;
  }

  // ─── 📖 مطالبات مكافآت القصة على الخادم ───
  // تُحفظ في الجهاز حتى يرد الخادم، فلا تضيع مكافأة إن انقطع الاتصال أو سبق
  // الفصلُ وصولَ حفظ المستوى إلى الخادم (level_required يُعاد لاحقًا).
  _loadClaimQueue() {
    if (this._claimQueue) return this._claimQueue;
    try { this._claimQueue = JSON.parse(localStorage.getItem(STORY_CLAIM_KEY) || "[]"); } catch { this._claimQueue = []; }
    if (!Array.isArray(this._claimQueue)) this._claimQueue = [];
    return this._claimQueue;
  }

  _saveClaimQueue() {
    try { localStorage.setItem(STORY_CLAIM_KEY, JSON.stringify(this._claimQueue || [])); } catch { /* تجاهل */ }
  }

  _queueClaim(msg) {
    const q = this._loadClaimQueue();
    const key = msg.type === "story_claim" ? `c${msg.chapterId}` : `s${msg.sceneId}`;
    if (!q.some(m => m.key === key)) q.push({ ...msg, key });
    this._saveClaimQueue();
    this.flushClaims();
  }

  /** يرسل كل المطالبات المعلقة (عند الاتصال ودوريًا) */
  flushClaims() {
    const q = this._loadClaimQueue();
    if (!q.length || typeof this._send !== "function") return;
    for (const m of q) {
      const { key: _key, ...msg } = m;
      this._send(msg);
    }
  }

  /** ردّ الخادم: يضيف ما منحه فعلًا ويزيل المطالبة إلا إن كان المستوى لم يصل بعد */
  applyServerClaim(msg) {
    const key = msg.kind === "chapter" || msg.chapterId !== undefined ? `c${msg.chapterId}` : `s${msg.sceneId}`;
    if (!msg.ok && msg.reason === "level_required") return;
    const q = this._loadClaimQueue();
    const idx = q.findIndex(m => m.key === key);
    if (idx >= 0) { q.splice(idx, 1); this._saveClaimQueue(); }
    if (!msg.ok || !msg.granted) return;
    const g = msg.granted;
    const res = this.economy?.resources;
    if (res) {
      for (const k of ["cash", "gold", "gems", "scrolls", "hammers", "food", "water"]) {
        if (g[k] > 0 && res[k] !== undefined) res[k] = (Number(res[k]) || 0) + g[k];
      }
    }
    if (g.xp > 0 && this.economy?.addXpRaw) this.economy.addXpRaw(g.xp);
    if (this.army) {
      if (g.unitLevels > 0) this.army.unitLevel = Math.min(this.army.maxUnitLevel, this.army.unitLevel + g.unitLevels);
      if (g.trainingLevel > 0) this.army.trainingLevel = Math.min(this.army.maxTrainingLevel, this.army.trainingLevel + g.trainingLevel);
    }
    if (msg.state && this.economy && msg.state.knowledgeLevel > (this.economy.knowledgeLevel || 1)) {
      this.economy.knowledgeLevel = msg.state.knowledgeLevel;
    }
    if (this._onServerGrant) this._onServerGrant(msg);
  }

  /**
   * اختيار خيار حواري وتطبيق المكافآت
   */
  makeChoice(sceneId, choiceIndex) {
    const scene = this.currentChapterData?.scenes?.find(s => s.id === sceneId);
    if (!scene || !scene.choices || !scene.choices[choiceIndex]) return null;
    
    if (!this.choicesMade[this.currentChapter]) {
      this.choicesMade[this.currentChapter] = {};
    }
    this.choicesMade[this.currentChapter][sceneId] = choiceIndex;
    
    const choice = scene.choices[choiceIndex];
    // 📖 الموارد والخبرة ومستويات الجيش من الخادم (story_choice). الدفاع واللقب
    // وقوة التحالف تبقى محلية.
    if (choice.reward && this.economy) {
      for (const [res, amt] of Object.entries(choice.reward)) {
        if (res === 'alliancePower') {
          if (this.allianceManager) this.allianceManager.addPower(amt);
        } else if (res === 'defense') {
          if (this.hero) this.hero.baseDef += amt;
        } else if (res === 'title') {
          this._playerTitle = amt;
        }
      }
      this._queueClaim({ type: "story_choice", sceneId, index: choiceIndex });
    }

    if (this._onSceneWatched) {
      this._onSceneWatched(sceneId);
    }
    
    return choice;
  }
  
  getChoiceForScene(sceneId) {
    return this.choicesMade[this.currentChapter]?.[sceneId] ?? null;
  }

  watchScene(sceneId) {
    if (!this.scenesWatched[this.currentChapter]) {
      this.scenesWatched[this.currentChapter] = [];
    }
    if (!this.scenesWatched[this.currentChapter].includes(sceneId)) {
      this.scenesWatched[this.currentChapter].push(sceneId);
    }
    if (this._onSceneWatched) {
      this._onSceneWatched(sceneId);
    }
  }

  isSceneWatched(sceneId) {
    return this.scenesWatched[this.currentChapter]?.includes(sceneId) || false;
  }

  getCurrentScenes() {
    const chapter = this.currentChapterData;
    if (!chapter) return [];
    return chapter.scenes || [];
  }

  getNextScene() {
    const scenes = this.getCurrentScenes();
    if (this.currentScene < scenes.length) {
      const scene = scenes[this.currentScene];
      this.currentScene++;
      this.watchScene(scene.id);
      return scene;
    }
    return null;
  }

  /** المشهد التالي بلا تقديم (لتقرير هل يُعرض الآن) */
  peekNextScene() {
    const scenes = this.getCurrentScenes();
    return this.currentScene < scenes.length ? scenes[this.currentScene] : null;
  }

  /**
   * هل يحين عرض المشهد التالي الآن؟ مشاهد القصة تُروى على مراحل بدل جدار
   * نصوص في البداية: مشهد عند الدخول، ومشهد بعد كل مبنى، ومشهد الزعيم فقط حين
   * لا يبقى بين اللاعب وإكمال الفصل إلا الزعيم.
   */
  isNextSceneDue() {
    const next = this.peekNextScene();
    if (!next) return false;
    if (!next.isBoss) return true;
    return this.getChapterBlockReason()?.code === "boss";
  }

  hasMoreScenes() {
    const scenes = this.getCurrentScenes();
    return this.currentScene < scenes.length;
  }

  canShowStory() {
    return this.hasMoreScenes();
  }

  showChapterScenes(callback) {
    if (!this.hasMoreScenes()) {
      if (callback) callback();
      return;
    }
    if (this._onChapterScenesShow) {
      this._onChapterScenesShow(callback);
    }
  }

  getProgress() {
    return {
      currentChapter: this.currentChapter,
      totalChapters: STORY_CHAPTERS.length,
      completedChapters: this.completedChapters.length,
      currentVillage: this.village.currentVillageId,
      unlockedVillages: this.unlockedVillages,
      percentage: Math.floor((this.completedChapters.length / STORY_CHAPTERS.length) * 100)
    };
  }

  getTitle() {
    return this._playerTitle || "المستوطن الجديد";
  }

  getSaveData() {
    return {
      currentChapter: this.currentChapter,
      completedChapters: this.completedChapters,
      currentScene: this.currentScene,
      scenesWatched: this.scenesWatched,
      choicesMade: this.choicesMade,
      unlockedVillages: this.unlockedVillages,
      title: this._playerTitle,
      bossDefeated: this.bossDefeated
    };
  }

  loadState(data) {
    if (!data) return;
    this.currentChapter = data.currentChapter || 1;
    this.completedChapters = data.completedChapters || [];
    this.currentScene = data.currentScene || 0;
    this.scenesWatched = data.scenesWatched || {};
    this.choicesMade = data.choicesMade || {};
    this.unlockedVillages = data.unlockedVillages || ["wadi"];
    this._playerTitle = data.title || "المستوطن الجديد";
    this.bossDefeated = (data.bossDefeated && typeof data.bossDefeated === "object") ? { ...data.bossDefeated } : {};
    // 🛡️ حفظات قديمة: الفصول المكتملة تُعدّ زعماؤها مهزومين تلقائيًا
    for (const id of this.completedChapters) this.bossDefeated[id] = true;
  }

  reset() {
    this.currentChapter = 1;
    this.completedChapters = [];
    this.currentScene = 0;
    this.scenesWatched = {};
    this.choicesMade = {};
    this.unlockedVillages = ["wadi"];
    this._playerTitle = "المستوطن الجديد";
    this.bossDefeated = {};
  }
}

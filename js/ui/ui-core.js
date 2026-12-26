import { formatNumber, formatCompact } from "../economy.js";
import { applyPerf, normalizePerfMode } from "../perf-mode.js";
import { getLang, setLang } from "../i18n.js";
import { injectPromotionMethods } from "./ui-promotion.js";
import { injectGameplayMethods } from "./ui-gameplay.js";
import { injectMarketMethods } from "./ui-market.js";
import { injectShopMethods } from "./ui-shop.js";
import { injectInvestMethods } from "./ui-invest.js";
import { injectDesertKingdomUI } from "./desert-kingdom-ui.js";
import { injectJuice } from "./juice.js";
import { injectProgressionGuideMethods } from "./ui-progression-guide.js";
import { injectKingdomScreens } from "./ui-kingdom-screens.js";
import { ALLIANCE_RAIDS } from "../alliance-manager.js";
import { isPushAvailable, enablePushNotifications } from "../push-subscribe.js";
import { shouldOfferInstall, promptInstall } from "../pwa-install.js";
import { networkManager } from "../network-manager.js";
import { escapeHtml } from "../dom-utils.js";
import { unesc as unescChat } from "./lobby-chat.js";
import { ENEMY_TYPES } from "../enemies.js";
import { STORY_REWARDS } from "../story.js";
import { formatEventRemaining } from "../events.js";
import { computeToday } from "./today-panel.js";
import { playGateReveal } from "./screen-transition.js";
import { STORY_SCENE_ART } from "./art-icons.js";
import { openDaily, roundInfo } from "../gate-run/index.js";
import { gateRunState, hasPendingWin, refreshGateRun, rewardText } from "../gate-run/progress.js";

export class GameUI {
  constructor(village, army, economy, world, oasisManager, upgradeTree, researchTree, allianceManager, achievements, dailyLogin, prestige, inventory, events, tutorial, store, quests, warManager, notificationManager, reputation) {
    this.notifier = notificationManager;
    this.village = village;
    this.army = army;
    this.economy = economy;
    this.world = world;
    this.store = store;
    this.quests = quests;
    this.oasisManager = oasisManager;
    this.upgradeTree = upgradeTree;
    this.investments = window._investments || null;
    this.researchTree = researchTree;
    this.allianceManager = allianceManager;
    this.warManager = warManager;
    this.achievements = achievements;
    this.dailyLogin = dailyLogin;
    this.prestige = prestige;
    this.inventory = inventory;
    this.events = events;
    this.tutorial = tutorial;
    this.reputation = reputation;
    this.currentScreen = "territories";
    this.screens = {};
    this.fightOverlayEl = null;
    this.init();
  }

  init() {
    this.cacheDOM();
    this.createScreens();
    this.bindNav();
    this.bindSubNav();
    this.bindTogglePanel();
    this.bindUiToggle();
    this.showScreen("territories");
    this.startTopBarLoop();
    this.initPlayerPanel();
    this.initChat();
    this.initTooltip();
    this.initDailyCheck();
    this.initStory();
    this.bindCombatLog();
    this.bindGlobalKeys();
  }

  bindUiToggle() {
    const toggleBtn = document.getElementById("ui-toggle-btn");
    if (!toggleBtn) return;
    this._uiVisible = true;
    toggleBtn.addEventListener("click", () => {
      this._uiVisible = !this._uiVisible;
      const topBar = document.getElementById("top-bar");
      const quickPanel = document.getElementById("quick-panel");
      const bottomBar = document.getElementById("bottom-bar");
      const chatOverlay = document.getElementById("chat-overlay");
      const els = [topBar, quickPanel, bottomBar, chatOverlay];
      if (this._uiVisible) {
        els.forEach(el => { if (el) { el.style.transform = ""; el.style.opacity = ""; el.style.pointerEvents = ""; } });
        toggleBtn.textContent = "👁️";
        toggleBtn.title = "إخفاء الواجهة";
      } else {
        els.forEach(el => {
          if (el) {
            el.style.transition = "transform 0.35s ease, opacity 0.3s ease";
            el.style.transform = "translateY(100%)";
            el.style.opacity = "0";
            el.style.pointerEvents = "none";
          }
        });
        if (topBar) {
          topBar.style.transform = "translateY(-100%)";
          topBar.style.opacity = "0";
        }
        toggleBtn.textContent = "👁️‍🗨️";
        toggleBtn.title = "إظهار الواجهة";
      }
    });
  }

  bindCombatLog() {
    const closeBtn = document.getElementById("combat-log-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", () => {
        const clog = document.getElementById("combat-log-overlay");
        if (clog) clog.classList.add("hidden");
      });
    }
  }

  bindGlobalKeys() {
    document.addEventListener("keydown", (e) => {
      if (e.key === "l" || e.key === "L") {
        const clog = document.getElementById("combat-log-overlay");
        if (clog) clog.classList.toggle("hidden");
        return;
      }
      if (e.key === "Escape") {
        const overlays = [
          { id: "confirm-overlay", close: (el) => el.classList.add("hidden") },
          { id: "modal-overlay", close: (el) => el.classList.add("hidden") },
          { id: "combat-log-overlay", close: (el) => el.classList.add("hidden") },
        ];
        const wd = document.querySelector(".wd-overlay:not(.hidden)");
        if (wd) { wd.classList.add("hidden"); return; }
        const wl = document.querySelector(".wl-overlay:not(.hidden)");
        if (wl) { wl.classList.add("hidden"); return; }
        const wu = document.querySelector(".wu-overlay:not(.hidden)");
        if (wu) { wu.classList.add("hidden"); return; }
        const upgrade = document.querySelector(".upgrade-detail-modal:not(.hidden)");
        if (upgrade) { upgrade.classList.add("hidden"); return; }
        const hero = document.querySelector(".hero-panel:not(.hidden)");
        if (hero) { hero.classList.add("hidden"); return; }
        for (const o of overlays) {
          const el = document.getElementById(o.id);
          if (el && !el.classList.contains("hidden")) {
            o.close(el);
            return;
          }
        }
      }
    });
  }

  initChat() {
    this._chatChannel = "general";
    this._chatMessageCache = [];
    const chatInput = document.getElementById("chat-input");
    const chatSend = document.getElementById("chat-send-btn");
    const whisperTarget = document.getElementById("chat-whisper-target");
    if (chatInput && chatSend) {
      chatSend.addEventListener("click", () => {
        const text = chatInput.value.trim();
        if (!text || !this.world) return;
        if (this._chatChannel === "whisper") {
          const target = whisperTarget?.value.trim();
          if (!target) { this.showNotification('❌ اكتب اسم المستلم أولاً'); return; }
          this.world._sendWS({ type: "chat", message: text, channel: "whisper", target });
        } else if (this._chatChannel === "party") {
          // 👥 نفس دردشة لوبي الفريق: تستمر داخل الجولة
          if (!this.world.sendPartyChat?.(text)) { this.showNotification('👥 انضم إلى فريق أولًا'); return; }
        } else {
          this.world._sendWS({ type: "chat", message: text, channel: this._chatChannel });
        }
        chatInput.value = "";
        if (this.achievements) this.achievements.updateProgress('chat_messages', 1);
      });
      chatInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") chatSend.click();
      });
    }
    document.querySelectorAll(".chat-tab").forEach(tab => {
      tab.addEventListener("click", () => {
        document.querySelectorAll(".chat-tab").forEach(t => t.classList.remove("active"));
        tab.classList.add("active");
        this._chatChannel = tab.dataset.channel;
        if (whisperTarget) whisperTarget.classList.toggle("hidden", this._chatChannel !== "whisper");
        this._filterChatMessages();
      });
    });
  }

  initTooltip() {
    this._tooltipEl = document.getElementById("game-tooltip");
    if (!this._tooltipEl) return;
    document.addEventListener("mouseenter", (e) => {
      const target = e.target?.closest?.("[data-tooltip]");
      if (target) this._showTooltip(target, e);
    }, true);
    document.addEventListener("mouseleave", (e) => {
      const target = e.target?.closest?.("[data-tooltip]");
      if (target) this._hideTooltip();
    }, true);
    document.addEventListener("mousemove", (e) => {
      if (this._tooltipEl && !this._tooltipEl.classList.contains("hidden")) {
        this._positionTooltip(e.clientX, e.clientY);
      }
    });
    // 🛡️ لا نستدعي preventDefault() في touchstart — كان هذا يُلغي تمرير/سحب
    // المتصفح الطبيعي لكامل الإيماءة (اللمسة "تموت" حتى الرفع)، فيصبح أي عنصر
    // فيه data-tooltip (بطاقات الأسلحة، عناصر المخزون) عائقاً أمام السحب داخل
    // اللوحات القابلة للتمرير. بدلاً من ذلك: نعرض التلميح فوراً، ونُخفيه بأول
    // touchmove حقيقي (سحب) بدل منع السحب أصلاً.
    document.addEventListener("touchstart", (e) => {
      const target = e.target?.closest?.("[data-tooltip]");
      if (target) this._showTooltip(target, e.touches[0]);
    }, { passive: true });
    document.addEventListener("touchend", () => this._hideTooltip());
    document.addEventListener("touchmove", () => this._hideTooltip());
  }

  _showTooltip(el, ev) {
    const html = el.getAttribute("data-tooltip");
    if (!html || !this._tooltipEl) return;
    this._tooltipEl.innerHTML = html;
    this._tooltipEl.classList.remove("hidden");
    this._positionTooltip(ev.clientX || ev.pageX, ev.clientY || ev.pageY);
  }

  _hideTooltip() {
    if (this._tooltipEl) this._tooltipEl.classList.add("hidden");
  }

  _positionTooltip(x, y) {
    const tt = this._tooltipEl;
    if (!tt) return;
    const pad = 12;
    let left = x + pad;
    let top = y + pad;
    if (left + 220 > window.innerWidth) left = x - 220 - pad;
    if (top + 150 > window.innerHeight) top = y - 150 - pad;
    tt.style.left = left + "px";
    tt.style.top = top + "px";
  }

  initTutorial() {
    if (!this.tutorial || !this.tutorial.needsTutorial) return;
    setTimeout(() => this.showTutorialStep(), 2000);
  }

  initStory() {
    // 🛡️ main.js يتولى بالفعل تسلسل السينمائيك + مشاهد القصة للاعب الجديد — لا تكرر العرض
    if (window._newPlayerStoryPending) return;
    const storyManager = window._storyManager;
    if (!storyManager || !storyManager.isNextSceneDue?.()) {
      // لا مشهد مستحق الآن — ابدأ التدريب مباشرة إذا كان مطلوباً
      this.initTutorial();
      return;
    }
    // مشهد واحد عند الدخول ثم اللعب فورًا؛ الباقي يأتي بعد كل مبنى (maybeShowStoryBeat)
    setTimeout(() => {
      this.showStoryScene(() => this.initTutorial(), { limit: 1 });
    }, 1000);
  }

  /**
   * 📖 مشهد القصة التالي إن حان وقته (بعد بناء مبنى أو اكتمال شروط الزعيم).
   * لا يقاطع نافذة أو مشهد معركة أو نمطًا: ينتظر حتى تُغلق (حتى دقيقة).
   * @param {number} delay
   * @param {{bossOnly?: boolean}} [opts] bossOnly: عند رفع المستوى نعرض مشهد الزعيم فقط
   */
  maybeShowStoryBeat(delay = 1500, opts = {}) {
    const sm = window._storyManager;
    const due = () => sm?.isNextSceneDue?.() && (!opts.bossOnly || sm.peekNextScene?.()?.isBoss);
    if (!due() || this._storyBeatTimer) return;
    let tries = 0;
    const attempt = () => {
      this._storyBeatTimer = null;
      if (!due() || document.getElementById("story-overlay")) return;
      const busy = this.world?._activeMode || document.querySelector(".battle-scene, .victory-banner")
        || document.getElementById("tutorial-overlay")?.style.display === "flex"
        || !document.getElementById("modal-overlay")?.classList.contains("hidden");
      if (busy) {
        if (++tries < 30) this._storyBeatTimer = setTimeout(attempt, 2000);
        return;
      }
      this.showStoryScene(null, { limit: 1 });
    };
    this._storyBeatTimer = setTimeout(attempt, delay);
  }

  /**
   * @param {Function} callback بعد انتهاء العرض
   * @param {{limit?: number}} [opts] عدد المشاهد في هذه الجلسة (القصة تُروى على مراحل)
   */
  showStoryScene(callback, opts = {}) {
    const storyManager = window._storyManager;
    if (!storyManager) return;
    const limit = opts.limit ?? Infinity;
    // 🦅 مشهد الزعيم لا يُعرض قبل أوانه (المباني والمستوى أولًا)
    if (storyManager.isNextSceneDue && !storyManager.isNextSceneDue()) {
      if (callback) callback();
      return;
    }

    const scene = storyManager.getNextScene();
    if (!scene) {
      if (callback) callback();
      return;
    }

    // 🦅 مشهد Boss — له تأثير خاص
    if (scene.isBoss) {
      this._showBossScene(scene, callback);
      return;
    }

    const hasChoices = scene.choices && scene.choices.length > 0;
    const alreadyChosen = hasChoices ? storyManager.getChoiceForScene(scene.id) : null;

    // 🛡️ منع تراكب نافذتي قصة فوق بعضهما إذا استُدعيت الدالة مرتين
    const existing = document.getElementById("story-overlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "story-overlay";
    overlay.className = "story-overlay";

    // بناء أزرار الخيارات
    let choicesHtml = '';
    if (hasChoices && alreadyChosen === null) {
      choicesHtml = '<div class="story-choices">' +
        scene.choices.map((c, i) => `
          <button class="story-choice-btn" data-choice="${i}">
            <span class="story-choice-text">${c.text}</span>
          </button>
        `).join('') +
      '</div>';
    } else if (hasChoices && alreadyChosen !== null) {
      const chosen = scene.choices[alreadyChosen];
      choicesHtml = `<div class="story-choice-result">
        <div class="story-choice-made">✅ ${chosen.text}</div>
        <p class="story-choice-next-text">${chosen.nextText || chosen.text}</p>
      </div>`;
    }

    overlay.innerHTML = `
      <div class="story-bg" style="background: ${scene.bg || 'linear-gradient(135deg, #1a0a00 0%, #3d1f00 50%, #5a2d00 100%)'}"></div>
      <div class="story-content">
        ${STORY_SCENE_ART[scene.id]
          ? `<div class="story-art"><img src="${STORY_SCENE_ART[scene.id]}" alt="" draggable="false"></div>`
          : `<div class="story-icon">${scene.icon}</div>`}
        <h2 class="story-title">${scene.title}</h2>
        <p class="story-text">${scene.text}</p>
        ${choicesHtml}
        <div class="story-progress">
          <div class="story-progress-bar" style="width: ${storyManager.getProgress().percentage}%"></div>
        </div>
        <div class="story-buttons">
          <button class="story-btn-skip">تخطي</button>
          <button class="story-btn-next">التالي</button>
        </div>
        <div class="story-counter" dir="ltr">${storyManager.currentScene} / ${storyManager.getCurrentScenes().length}</div>
      </div>
    `;
    document.body.appendChild(overlay);

    const nextBtn = overlay.querySelector('.story-btn-next');
    const skipBtn = overlay.querySelector('.story-btn-skip');
    
    // تعطيل زر التالي حتى يختار اللاعب إذا كان هناك خيارات
    if (hasChoices && alreadyChosen === null) {
      nextBtn.disabled = true;
      nextBtn.style.opacity = '0.5';
    }

    // ربط أزرار الخيارات
    if (hasChoices) {
      overlay.querySelectorAll('.story-choice-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = parseInt(btn.dataset.choice);
          const result = storyManager.makeChoice(scene.id, idx);
          if (result) {
            // إظهار نتيجة الاختيار
            nextBtn.disabled = false;
            nextBtn.style.opacity = '1';
            const choicesContainer = overlay.querySelector('.story-choices');
            if (choicesContainer) {
              choicesContainer.innerHTML = `<div class="story-choice-result">
                <div class="story-choice-made">✅ ${result.text}</div>
                <p class="story-choice-next-text">${result.nextText || ''}</p>
              </div>`;
            }
            // إظهار المكافأة
            if (result.reward) {
              const rewardStr = Object.entries(result.reward)
                .map(([k, v]) => {
                  const icons = { cash: '💵', gold: '🪙', gems: '💎', xp: '⭐', scrolls: '📜', hammers: '🔨', food: '🌾', defense: '🛡️', unitLevels: '⚔️', trainingLevel: '🏋️', alliancePower: '👑' };
                  return `${icons[k] || '•'} ${v}`;
                }).join(' ');
              if (rewardStr) this.showNotification(`🎯 حصلت على: ${rewardStr}`);
            }
            this.updateTopBar();
          }
        });
      });
    }

    nextBtn.onclick = () => {
      overlay.remove();
      if (limit > 1 && storyManager.isNextSceneDue?.()) {
        this.showStoryScene(callback, { limit: limit - 1 });
      } else {
        if (callback) callback();
      }
    };

    skipBtn.onclick = () => {
      overlay.remove();
      // 🛡️ "تخطي" كان يزيل النافذة فقط بلا تقديم currentScene — فتُعرض نفس
      // المشاهد المتبقية من جديد في الدخول التالي. الآن يتخطى كل المشاهد
      // المتبقية في هذا الفصل فعلياً (نفس أثر مشاهدتها جميعاً بلا مكافآت خيارات).
      // يتوقف قبل مشهد الزعيم: هو دعوة للمعركة لا نص يُتخطّى
      while (storyManager.hasMoreScenes() && !storyManager.peekNextScene()?.isBoss) {
        storyManager.getNextScene();
      }
      if (callback) callback();
    };
  }

  /** 🦅 مشهد Boss خاص بتأثيرات دراماتيكية */
  _showBossScene(scene, callback) {
    const storyManager = window._storyManager;
    if (!storyManager) return;

    // 🛡️ منع تراكب نافذتي قصة فوق بعضهما إذا استُدعيت الدالة مرتين
    const existing = document.getElementById("story-overlay");
    if (existing) existing.remove();

    const overlay = document.createElement("div");
    overlay.id = "story-overlay";
    overlay.className = "story-overlay story-boss-overlay";
    overlay.innerHTML = `
      <div class="story-boss-effect"></div>
      <div class="story-bg" style="background: ${scene.bg || 'linear-gradient(135deg, #1a0000 0%, #4a0000 50%, #8b0000 100%)'}"></div>
      <div class="story-content story-boss-content">
        <div class="story-boss-icon-pulse">${scene.icon}</div>
        <h2 class="story-boss-title">${scene.title}</h2>
        <p class="story-text story-boss-text">${scene.text}</p>
        <div class="story-boss-stats">
          ${(() => {
            const bossDef = ENEMY_TYPES[scene.bossId];
            if (!bossDef) return '';
            return `<span class="story-boss-stat">${bossDef.icon || '⚔️'} ${bossDef.name}</span><span class="story-boss-stat">❤️ ${bossDef.hp}</span>`;
          })()}
        </div>
        <div class="story-buttons">
          <button class="story-btn-skip story-btn-skip-boss">تخطي</button>
          <button class="story-btn-next story-btn-fight">⚔️ اذهب للمعركة!</button>
        </div>
        <div class="story-progress">
          <div class="story-progress-bar" style="width: ${storyManager.getProgress().percentage}%"></div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    overlay.querySelector('.story-btn-fight').onclick = () => {
      overlay.remove();
      // تفعيل وضع القتال ضد الزعيم
      if (storyManager._onBossFight) {
        storyManager._onBossFight(scene.bossId);
      }
      if (callback) callback();
    };

    overlay.querySelector('.story-btn-skip-boss').onclick = () => {
      overlay.remove();
      if (callback) callback();
    };
  }

  showTutorialStep() {
    let step = this.tutorial.current;
    // خطوة «ابنِ خيمة القائد» لا معنى لها إن بنى اللاعب مبنى قبل ظهورها
    if (step?.id === "territories" && this.village?.buildings?.some((b) => b.state === "ready" || b.state === "building")) {
      this.tutorial.next();
      this.tutorial.saveToDisk?.();
      step = this.tutorial.current;
    }
    if (!step) return;
    // لا يُفتح الدرس فوق مشهد قصة أو حوار سينمائي ما زال على الشاشة (كانا يظهران
    // معًا للاعب الجديد، والحوار يحجب أزرار الدرس). ننتظر حتى يُغلق.
    const modalOpen = !document.getElementById("modal-overlay")?.classList.contains("hidden");
    // ولا داخل نمط حرب (الدرس عن القرية): ينتظر بلا حد حتى العودة
    const inMode = !!this.world?._activeMode;
    // ولا فوق شاشة أخرى: «هذه قريتك» كانت تغطي الإنجازات والسوق والترتيب وكل شاشة
    const wrongScreen = step.id === "territories" && this.currentScreen && this.currentScreen !== "territories";
    const overlayEl = document.getElementById("tutorial-overlay");
    if (wrongScreen && overlayEl) overlayEl.style.display = "none";
    const blocking = modalOpen || document.querySelector(".cinematic-dialogue, .cinematic-overlay, #story-overlay, .battle-scene");
    if (inMode || wrongScreen || (blocking && (this._tutorialWaits = (this._tutorialWaits || 0) + 1) <= 120)) {
      clearTimeout(this._tutorialWaitTimer);
      this._tutorialWaitTimer = setTimeout(() => this.showTutorialStep(), 1000);
      return;
    }
    const overlay = document.getElementById("tutorial-overlay");
    const textEl = document.getElementById("tutorial-text");
    const nextBtn = document.getElementById("tutorial-next-btn");
    const skipBtn = document.getElementById("tutorial-skip-btn");
    if (!overlay || !textEl) return;
    overlay.style.display = "flex";
    textEl.textContent = step.text;
    if (nextBtn) {
      nextBtn.onclick = () => {
        this.tutorial.next();
        this.tutorial.saveToDisk();
        const nextStep = this.tutorial.current;
        if (nextStep) this.showTutorialStep();
        else overlay.style.display = "none";
      };
    }
    if (skipBtn) {
      skipBtn.onclick = () => {
        this.tutorial.skip();
        this.tutorial.saveToDisk();
        overlay.style.display = "none";
      };
    }
  }

  initDailyCheck() {
    if (!this.dailyLogin) return;
    if (this.dailyLogin.checkDaily()) {
      setTimeout(() => {
        this.showNotification(`📅 لديك مكافأة يومية! افتحها من مجلس الشيوخ في القائمة.`);
      }, 5000);
    }
  }

  initPlayerPanel() {
    this._playerPanel = document.getElementById("player-panel");
    this._playerListEl = document.getElementById("player-list");
    this._playerCountEl = document.getElementById("player-count");
    this._chatPanel = document.getElementById("chat-panel");
    this._chatMessages = document.getElementById("chat-messages");
    this._lastPlayerList = [];
    // 👥 قائمة المتصلين مطوية إلى شارة صغيرة حتى لا تغطي أعلى الخريطة؛ تُفتح بلمسة العنوان
    const ppHead = this._playerPanel?.querySelector(".player-panel-header");
    if (ppHead && !ppHead._ppBound) {
      ppHead._ppBound = true;
      ppHead.setAttribute("role", "button");
      ppHead.addEventListener("click", () => this._playerPanel.classList.toggle("pp-open"));
    }
    if (this.store) {
      this.store.on('players', (list) => {
        this._lastPlayerList = list;
        this.updatePlayerPanel(list);
      });
      // 🔔 إشعارات المتجر يعرضها مستمع واحد في js/main.js (كان هنا مستمع ثانٍ
      // فيظهر كل إشعار مرتين، ولا يعرف إشعارات الخريطة من غيرها)
    }
    // 👆 لمس لاعب في القائمة يفتح بطاقته (هجوم · صديق · فريق · مراسلة). مستمع
    // واحد على القائمة لأن صفوفها تُبنى من جديد مع كل تحديث للاعبين
    this._playerListEl?.addEventListener("click", (e) => {
      const row = e.target.closest?.(".player-item[data-name]");
      if (!row || !this.world?.openPlayerCardByName) return;
      const name = row.dataset.name;
      const info = (this._lastPlayerList || []).find(p => p && p.username === name);
      this.world.openPlayerCardByName(name, info);
    });
    if (this.world) {
      this.world._onSelfStatsChanged = () => {
        this.updatePlayerPanel(this._lastPlayerList);
      };
      this.world._onChatMessage = (username, msg, channel, recruit) => {
        this.addChatMessage(username, msg, channel, recruit);
        this.addChatToOverlay(username, msg);
        this._onChatUpdate?.();
      };
      // 💬 سجل الشات العام عند الدخول (بلا عدّ للإنجازات)
      this.world._onChatHistory = (list) => {
        if (!this._chatMessageCache) this._chatMessageCache = [];
        if (this._chatMessageCache.length) return;
        for (const m of list.slice(-20)) {
          if (m && m.username && m.message) this._chatMessageCache.push({ username: m.username, msg: m.message, channel: m.channel || "general", recruit: m.recruit || null });
        }
        this._filterChatMessages();
        this._onChatUpdate?.();
      };
    }
    const chatToggle = document.getElementById("chat-toggle-btn");
    if (chatToggle) {
      chatToggle.addEventListener("click", () => {
        if (this._chatPanel) this._chatPanel.classList.toggle("hidden");
      });
    }
  }

  /** 💬 يفتح الشات على «همس» لهذا اللاعب (من بطاقة اللاعب أو دعوة الفريق) */
  openWhisper(name) {
    if (!name) return;
    this._chatPanel?.classList.remove("hidden");
    document.querySelector('.chat-tab[data-channel="whisper"]')?.click();
    const target = document.getElementById("chat-whisper-target");
    if (target) target.value = name;
    const input = document.getElementById("chat-input");
    if (input) setTimeout(() => input.focus(), 50);
  }

  addChatMessage(username, msg, channel, recruit = null) {
    channel = channel || "general";
    // 🤫 همس وصلني والشات مغلق: إشعار ظاهر، ولمس الشات يفتحه على الرد له
    if (channel === "whisper" && username && username !== this.world?.username) {
      this._lastWhisperFrom = username;
      if (this._chatPanel?.classList.contains("hidden")) this.showNotification?.(`🤫 ${username}: ${msg}`);
      const target = document.getElementById("chat-whisper-target");
      if (target && !target.value) target.value = username;
    }
    this._chatMessageCache.push({ username, msg, channel, recruit });
    if (this._chatMessageCache.length > 200) this._chatMessageCache.shift();
    this._filterChatMessages();
    // 💬 شات لوبي الحرب يستمع لهذا (js/ui/lobby-chat.js)
    try { window.dispatchEvent(new CustomEvent("dk-chat")); } catch { /* بيئة بلا window */ }
    if (this._chatChannel !== channel) {
      const overlay = document.getElementById("chat-overlay-msg");
      if (overlay) overlay.textContent = `${username}: ${msg}`;
    }
  }

  _filterChatMessages() {
    if (!this._chatMessages) return;
    const channel = this._chatChannel || "general";
    const filtered = channel === "general"
      ? this._chatMessageCache
      : this._chatMessageCache.filter(m => m.channel === channel);
    this._chatMessages.innerHTML = "";
    for (const m of filtered) {
      const el = document.createElement("div");
      el.className = "chat-msg";
      const isMe = m.username === this.world?.username;
      if (m.channel === "alliance") el.style.borderRight = "2px solid #d97706";
      if (m.channel === "whisper") el.style.borderRight = "2px solid #9b59b6";
      if (m.channel === "party") el.style.borderRight = "2px solid #3b8ed8";
      const author = document.createElement("span");
      author.className = "chat-author";
      author.style.color = isMe ? '#4cd964' : '#FFD700';
      author.textContent = `${m.username}: `;
      // 👆 لمس اسم لاعب آخر يفتح بطاقته (ادعُ لفريقك / اطلب الانضمام / أضف صديقًا)
      if (!isMe && m.username) {
        author.classList.add("chat-author-tap");
        author.setAttribute("role", "button");
        author.addEventListener("click", () => this.world?.openPlayerCardByName?.(unescChat(m.username)));
      }
      el.appendChild(author);
      el.appendChild(document.createTextNode(m.msg));
      // 📣 نداء تجنيد من قائد فريق: زر «انضم» يدخلك لوبي فريقه مباشرة
      if (m.recruit?.code && !isMe && m.recruit.code !== this.world?.partyCode) {
        const join = document.createElement("button");
        join.type = "button";
        join.className = "chat-join-btn";
        join.textContent = "👥 انضم";
        join.addEventListener("click", () => {
          this.world?.joinParty?.(m.recruit.code);
          join.disabled = true;
          import("./social-ui.js").then((mod) => setTimeout(() => mod.openFriendsSheet(this.world), 400)).catch(() => {});
        });
        el.appendChild(join);
      }
      this._chatMessages.appendChild(el);
    }
    this._chatMessages.scrollTop = this._chatMessages.scrollHeight;
  }

  addChatToOverlay(username, msg) {
    const msgEl = document.getElementById("chat-overlay-msg");
    const playerEl = document.getElementById("chat-overlay-player");
    if (msgEl) msgEl.textContent = msg;
    if (playerEl) playerEl.textContent = `${username}:`;
  }

  updatePlayerPanel(players) {
    if (!this._playerListEl) return;
    const filtered = players.filter(p => p && p.username !== this.world?.username);
    this._playerCountEl.textContent = filtered.length + 1;
    // لا نعيد البناء إن لم يتغير شيء: إعادة البناء بين لمس الصف ورفع الإصبع
    // تُضيّع النقرة (القائمة تصل عدة مرات في الثانية)
    const w = this.world, am = w?._activeMode;
    const key = JSON.stringify([
      w?.username, this.economy?.power || 0, am?.modeName, am?._extractionKills, am?._totalDeposited,
      w?.sessionStats?.kills, w?.sessionStats?.coinsEarned,
      filtered.map(p => [p.username, p.kills || 0, p.coinsEarned || 0, p.army_power || 0]),
    ]);
    if (key === this._playerListKey && this._playerListEl.childElementCount) return;
    this._playerListKey = key;
    this._playerListEl.innerHTML = "";
    if (this.world) {
      const myItem = document.createElement("div");
      myItem.className = "player-item player-item-me";
      const myPower = this.economy?.power || 0;
      const curMode = this.world._activeMode?.modeName;
      let myKills, myExtra, extraIcon;
      if (curMode === "extraction") {
        myKills = this.world._activeMode._extractionKills || 0;
        myExtra = this.world._activeMode._totalDeposited || 0;
        extraIcon = "🪙";
      } else {
        myKills = this.world.sessionStats?.kills || 0;
        myExtra = this.world.sessionStats?.coinsEarned || 0;
        extraIcon = "💵";
      }
      const nameEl = document.createElement("div");
      nameEl.className = "player-item-name";
      nameEl.style.color = "var(--gold)";
      nameEl.textContent = `⭐ ${this.world.username} (أنت)`;
      myItem.appendChild(nameEl);
      const statsEl = document.createElement("div");
      statsEl.className = "player-item-stats";
      statsEl.innerHTML = `<span class="player-stat"><span class="player-stat-icon">👊</span><span class="player-stat-value">${formatNumber(myPower)}</span></span><span class="player-stat"><span class="player-stat-icon">💀</span><span class="player-stat-value">${myKills}</span></span><span class="player-stat"><span class="player-stat-icon">${extraIcon}</span><span class="player-stat-value">${formatNumber(myExtra)}</span></span>`;
      myItem.appendChild(statsEl);
      this._playerListEl.appendChild(myItem);
    }
    for (const p of filtered) {
      const item = document.createElement("div");
      item.className = "player-item player-item-tap";
      item.dataset.name = p.username || "";
      item.setAttribute("role", "button");
      const nameEl = document.createElement("div");
      nameEl.className = "player-item-name";
      nameEl.title = p.username || "";
      nameEl.textContent = p.username || "";
      item.appendChild(nameEl);
      const statsEl = document.createElement("div");
      statsEl.className = "player-item-stats";
      statsEl.innerHTML = `<span class="player-stat"><span class="player-stat-icon">⚔️</span><span class="player-stat-value">${p.kills || 0}</span></span><span class="player-stat"><span class="player-stat-icon">💵</span><span class="player-stat-value">${formatNumber(p.coinsEarned || 0)}</span></span><span class="player-stat"><span class="player-stat-icon">👊</span><span class="player-stat-value">${formatNumber(p.army_power || 0)}</span></span>`;
      item.appendChild(statsEl);
      this._playerListEl.appendChild(item);
    }
  }

  showNotification(msg, type, duration) {
    this.notifier.show(msg, type, duration);
  }

  showConfirmDialog(opts) {
    const overlay = document.getElementById("confirm-overlay");
    const icon = document.getElementById("confirm-icon");
    const title = document.getElementById("confirm-title");
    const desc = document.getElementById("confirm-desc");
    const cost = document.getElementById("confirm-cost");
    const okBtn = document.getElementById("confirm-ok-btn");
    const cancelBtn = document.getElementById("confirm-cancel-btn");
    if (!overlay || !okBtn || !cancelBtn) return;

    icon.textContent = opts.icon || "💎";
    title.textContent = opts.title || "تأكيد الصرف";
    desc.textContent = opts.desc || "هل أنت متأكد؟";
    cost.textContent = opts.cost || "";
    okBtn.textContent = opts.okLabel || "تأكيد";
    overlay.classList.remove("hidden");

    const cleanup = () => {
      overlay.classList.add("hidden");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      overlay.onclick = null;
    };

    okBtn.onclick = () => { cleanup(); if (opts.onConfirm) opts.onConfirm(); };
    cancelBtn.onclick = cleanup;
    overlay.onclick = (e) => { if (e.target === overlay) cleanup(); };
  }

  spendWithConfirm(type, amount, label, onSpend) {
    if (amount <= 0) { if (onSpend) onSpend(); return; }
    const eco = this.economy;
    if (!eco.canAfford(type, amount)) {
      this.showNotification(`❌ لا تملك ${label} كافياً`);
      return;
    }
    this.showConfirmDialog({
      icon: "💎",
      title: `💰 صرف ${amount} ${label}`,
      desc: `هل أنت متأكد من صرف ${amount} ${label}؟ هذا الإجراء لا يمكن التراجع عنه.`,
      cost: `${amount} 💎`,
      okLabel: `✅ ادفع ${amount} ${label}`,
      onConfirm() { if (eco.spend(type, amount) && onSpend) onSpend(); }
    });
  }

  showPlayerPanel() {
    if (this._playerPanel) {
      this._playerPanel.classList.remove("hidden");
    }
    this.updatePlayerPanel([]);
  }

  cacheDOM() {
    this.els = {
      appShell: document.getElementById("app-shell"),
      topBar: document.getElementById("top-bar"),
      content: document.getElementById("screen-content"),
      bottomNav: document.getElementById("bottom-bar"),
      multiplierDisplay: document.getElementById("multiplier-display"),
      cashDisplay: document.getElementById("cash-display"),
      goldDisplay: document.getElementById("gold-display"),
      foodDisplay: document.getElementById("food-display"),
      powerDisplay: document.getElementById("power-display"),
      gemsDisplay: document.getElementById("gems-display"),
      hammersDisplay: document.getElementById("hammers-display"),
      scrollsDisplay: document.getElementById("scrolls-display"),
      artifactsDisplay: document.getElementById("artifacts-display"),
      desertGemDisplay: document.getElementById("desertgem-display"),
      thirstDisplay: document.getElementById("thirst-display"),
      heatDisplay: document.getElementById("heat-display"),
      topThirst: document.getElementById("top-thirst"),
      topHeat: document.getElementById("top-heat"),
      levelLabel: document.getElementById("level-label"),
      levelFill: document.getElementById("level-fill"),
      levelAmount: document.getElementById("level-amount"),
      avatar: document.getElementById("top-avatar"),
    };
  }

  setDbStatus(_connected) {}

  createScreens() {
    this.screens.promotion = this.buildPromotionScreen();
    this.screens.ranking = this.buildRankingScreen();
    this.screens.territories = this.buildTerritoriesScreen();
    this.screens.war = this.buildWarScreen();
    this.screens.alliance = this.buildAllianceScreen();
    this.screens.achievements = this.buildAchievementsScreen();
    this.screens.inventory = this.buildInventoryScreen();
    this.screens.events_panel = this.buildEventsScreen();
    this.screens.prestige_panel = this.buildPrestigeScreen();
    this.screens.daily = this.buildDailyLoginScreen();
    this.screens.oases = this.buildOasesScreen();
    this.screens.quests = this.buildQuestsScreen();
    this.screens.mystats = this.buildMyStatsScreen();
    this.screens.settings = this.buildSettingsScreen();
    this.screens.market = this.buildMarketScreen();
    this.screens.cosmetics_shop = this.buildCosmeticsShopScreen();
    this.screens.progression_guide = this.buildProgressionGuideScreen();
  }

  buildAllianceScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `
      <div class="panel-header">👑 التحالف (القبيلة)</div>
      <div id="alliance-content"></div>
    `;
    return div;
  }

  buildAchievementsScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `<div class="panel-header">🏆 الإنجازات</div><div id="achievements-list" class="achievements-grid"></div>`;
    return div;
  }

  buildInventoryScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `
      <div class="panel-header">📦 التصنيع والمخزون</div>
      <div id="inventory-items" class="inventory-items"></div>
      <div class="panel-header" style="margin-top:12px">🔨 وصفات التصنيع</div>
      <div id="crafting-recipes" class="crafting-grid"></div>
    `;
    return div;
  }

  buildEventsScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `<div class="panel-header">🎊 الأحداث</div><div id="events-list" class="events-list"></div>`;
    return div;
  }

  buildPrestigeScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `<div class="panel-header">🔄 إعادة الميلاد</div><div id="prestige-content"></div>`;
    return div;
  }

  buildDailyLoginScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `<div class="panel-header">🏛️ مجلس الشيوخ</div><div id="daily-content"></div>`;
    return div;
  }

  buildQuestsScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `
      <div class="panel-header">📜 المهام</div>
      <div id="quests-content"></div>
    `;
    return div;
  }

  buildMyStatsScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `
      <div class="panel-header">📊 إحصائياتي</div>
      <div id="mystats-content"></div>
    `;
    return div;
  }

  renderMyStats() {
    const container = document.getElementById("mystats-content");
    if (!container) return;
    const eco = this.economy;
    const ach = this.achievements;
    const w = this.world;
    const completedAch = ach ? ach.achievements.filter(a => a.completed).length : 0;
    const totalAch = ach ? ach.achievements.length : 0;
    const dl = this.dailyLogin;
    const rep = this.reputation;
    const repTitle = rep ? rep.getTitle() : { icon: '😐', name: 'محايد' };
    const prestige = this.prestige;
    const cosmetics = w?._myCosmetics;
    const titleColorNames = { title_ruby: 'ياقوتي', title_emerald: 'زمرّدي', title_sapphire: 'ياقوت أزرق' };
    const stats = [
      { icon: repTitle.icon, label: `السمعة (${repTitle.name})`, value: rep ? (rep.score > 0 ? '+' : '') + rep.score : '0' },
      ...(prestige?.hasGoldenTitle ? [{ icon: prestige.currentBonus.icon, label: `لقب إعادة الميلاد (${prestige.currentBonus.title})`, value: prestige.hasCrown ? '👑 يراه الجميع' : '🌑 يراه الجميع' }] : []),
      ...(!prestige?.hasGoldenTitle && cosmetics?.titleColor ? [{ icon: '👑', label: `لقب ملوّن (${titleColorNames[cosmetics.titleColor] || ''})`, value: '🎨 يراه الجميع' }] : []),
      { icon: '🏅', label: 'المستوى', value: eco?.level || 1 },
      { icon: '✨', label: 'الخبرة', value: `${(eco?.xp || 0).toLocaleString()} / ${(eco?.xpToNext || 100).toLocaleString()}` },
      { icon: '⚔️', label: 'القتل', value: (eco?.kills || 0).toLocaleString() },
      { icon: '💵', label: 'إجمالي المال المكتسب', value: (eco?.totalEarned?.cash || 0).toLocaleString() },
      { icon: '🪙', label: 'إجمالي الذهب', value: (eco?.totalEarned?.gold || 0).toLocaleString() },
      { icon: '💎', label: 'إجمالي الجواهر', value: (eco?.totalEarned?.gems || 0).toLocaleString() },
      { icon: '🏆', label: 'الإنجازات', value: `${completedAch} / ${totalAch}` },
      { icon: '🏛️', label: 'سلسلة مجلس الشيوخ', value: dl ? `${dl.streak} يوم${dl.loyalTitleEarned ? ` (${dl.loyalTitle})` : ''}` : '0 يوم' },
      { icon: '🔨', label: 'التصنيعات', value: (ach?.achievements.find(a => a.type === 'crafts')?.progress || 0).toLocaleString() },
      { icon: '👑', label: 'انتصارات PvP', value: (ach?.achievements.find(a => a.type === 'pvp_wins')?.progress || 0).toLocaleString() },
      { icon: '🌴', label: 'الواحات المحتلة', value: (ach?.achievements.find(a => a.type === 'oases')?.progress || 0).toLocaleString() },
      { icon: '💬', label: 'رسائل الشات', value: (ach?.achievements.find(a => a.type === 'chat_messages')?.progress || 0).toLocaleString() },
      { icon: '📖', label: 'مشاهد القصة', value: (ach?.achievements.find(a => a.type === 'story_scenes')?.progress || 0).toLocaleString() },
      { icon: '🗡️', label: 'السلاح المجهز', value: w?._equippedWeapon ? (this.army?.weapons?.find(x => x.id === w._equippedWeapon)?.name || '—') : 'لا يوجد' },
    ];
    // أرقام بخط أكبر وأغمق، والكسور (الخبرة 12 / 100 …) باتجاه ثابت من اليسار لليمين
    container.innerHTML = `<div class="mystats-list">${
      stats.map(s => `<div class="mystats-row">
        <span class="mystats-ic">${s.icon}</span>
        <span class="mystats-label">${s.label}</span>
        <bdi class="mystats-val" dir="${/^[\d+\-.,\s/]+$/.test(String(s.value)) ? 'ltr' : 'auto'}">${s.value}</bdi>
      </div>`).join('')
    }</div>`;
  }

  buildSettingsScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `
      <div class="panel-header">⚙️ الإعدادات</div>
      <div id="settings-content"></div>
    `;
    return div;
  }

  renderSettings() {
    const container = document.getElementById("settings-content");
    if (!container) return;
    const settings = this.world?.settings || {};
    const needsPw = !!window._needsPassword;
    const loginName = this.world?.username || localStorage.getItem('player_username') || '';
    container.innerHTML = `
      <div class="settings-grid">
        <div class="setting-account${needsPw ? ' needs-pw' : ''}" id="account-box">
          <div class="setting-account-title">🔑 حماية الحساب</div>
          <div class="setting-account-name">اسم الدخول: <b data-no-tr>${escapeHtml(loginName)}</b></div>
          ${needsPw ? '<div class="setting-account-warn">⚠️ حسابك بلا كلمة مرور تعرفها: إن مسحت المتصفح أو غيّرت الجهاز يضيع تقدمك. ضع كلمة مرور الآن.</div>' : ''}
          ${needsPw ? '' : '<input type="password" id="acc-old-pw" class="name-input" placeholder="كلمة المرور الحالية" maxlength="128" autocomplete="current-password">'}
          <input type="password" id="acc-new-pw" class="name-input" placeholder="كلمة المرور الجديدة (4 أحرف على الأقل)" maxlength="128" autocomplete="new-password">
          <button class="action-btn" id="acc-save-pw">${needsPw ? '🔒 احفظ حسابي' : 'تغيير كلمة المرور'}</button>
          <div class="setting-account-msg" id="acc-pw-msg"></div>
        </div>
        <div class="setting-row">
          <span>🌐 اللغة / Language</span>
          <select id="lang-select" class="setting-select" data-no-tr>
            <option value="ar" ${getLang() !== 'en' ? 'selected' : ''}>العربية</option>
            <option value="en" ${getLang() === 'en' ? 'selected' : ''}>English</option>
          </select>
        </div>
        <div class="setting-row">
          <span>🔊 المؤثرات الصوتية</span>
          <label class="toggle-switch">
            <input type="checkbox" id="sfx-toggle" ${settings.sfx !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="setting-slider-row">
          <label>🔊 مستوى الصوت</label>
          <input type="range" id="sfx-volume" min="0" max="100" value="${Math.round((settings.sfxVolume ?? 0.5) * 100)}">
          <span class="slider-val" id="sfx-vol-label">${Math.round((settings.sfxVolume ?? 0.5) * 100)}</span>
        </div>
        <div class="setting-row">
          <span>🎵 الموسيقى</span>
          <label class="toggle-switch">
            <input type="checkbox" id="music-toggle" ${settings.music !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="setting-slider-row">
          <label>🎵 مستوى الموسيقى</label>
          <input type="range" id="music-volume" min="0" max="100" value="${Math.round((settings.musicVolume ?? 0.3) * 100)}">
          <span class="slider-val" id="music-vol-label">${Math.round((settings.musicVolume ?? 0.3) * 100)}</span>
        </div>
        <div class="setting-row">
          <span>⚡ جودة الرسوم</span>
          <select id="quality-select" class="setting-select">
            <option value="auto" ${normalizePerfMode(settings.quality) === 'auto' ? 'selected' : ''}>تلقائي (حسب جهازك)</option>
            <option value="high" ${normalizePerfMode(settings.quality) === 'high' ? 'selected' : ''}>عالية</option>
            <option value="low" ${normalizePerfMode(settings.quality) === 'low' ? 'selected' : ''}>موفّرة (للجوالات الضعيفة والبطارية)</option>
          </select>
        </div>
        <div class="setting-row">
          <span>🖱️ تأكيد الإجراءات</span>
          <label class="toggle-switch">
            <input type="checkbox" id="confirm-toggle" ${settings.confirmActions !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="setting-row">
          <span>📋 سجل المعارك</span>
          <label class="toggle-switch">
            <input type="checkbox" id="combat-log-toggle" ${settings.combatLog !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        <div class="setting-row">
          <span>🗺️ الخريطة المصغرة</span>
          <label class="toggle-switch">
            <input type="checkbox" id="minimap-toggle" ${settings.minimap !== false ? 'checked' : ''}>
            <span class="toggle-slider"></span>
          </label>
        </div>
        ${shouldOfferInstall() ? `
        <div class="setting-row">
          <span>📲 تثبيت اللعبة كتطبيق</span>
          <button class="action-btn" id="pwa-install-btn">تثبيت</button>
        </div>
        ` : ''}
        ${isPushAvailable() ? `
        <div class="setting-row">
          <span>🔔 الإشعارات</span>
          <button class="action-btn" id="push-enable-btn">تفعيل الإشعارات</button>
        </div>
        ` : ''}
        <div class="setting-row">
          <span>👥 حزب اللعب الجماعي${this.world?.partyCode ? ` (${this.world.partyCode})` : ''}</span>
          <button class="action-btn" id="party-create-btn">إنشاء حزب</button>
        </div>
        <div class="setting-row">
          <input type="text" id="party-join-input" class="name-input" placeholder="أدخل كود الحزب..." maxlength="6" style="flex:1;text-transform:uppercase">
          <button class="action-btn" id="party-join-btn">انضمام</button>
        </div>
        <div class="setting-row">
          <span>💾 حذف الحفظ</span>
          <button class="action-btn danger-btn" id="reset-game-btn">🗑️ حذف كل شيء</button>
        </div>
        <div class="setting-row">
          <span>🚪 تسجيل الخروج</span>
          <button class="action-btn" id="logout-btn">🚪 خروج من الحساب</button>
        </div>
      </div>
    `;
    // ربط الأحداث
    container.querySelector('#acc-save-pw')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const msgEl = container.querySelector('#acc-pw-msg');
      const newPassword = container.querySelector('#acc-new-pw')?.value || '';
      const oldPassword = container.querySelector('#acc-old-pw')?.value || '';
      if (newPassword.length < 4) { msgEl.textContent = '⚠️ كلمة المرور يجب أن تكون 4 أحرف على الأقل'; return; }
      btn.disabled = true;
      msgEl.textContent = '⏳ جاري الحفظ...';
      try {
        await networkManager.post('/api/auth/change-password', { oldPassword, newPassword }, { timeout: 10000, retries: 0 });
        window._needsPassword = false;
        this.showNotification('✅ حُفظت كلمة المرور — ادخل بها من أي جهاز');
        this.renderSettings();
      } catch (err) {
        msgEl.textContent = '❌ ' + (err?.body?.error || 'تعذّر الحفظ، حاول مجددًا');
        btn.disabled = false;
      }
    });
    container.querySelector('#lang-select')?.addEventListener('change', e => setLang(e.target.value));
    container.querySelector('#sfx-toggle')?.addEventListener('change', e => {
      if (this.world) this.world.settings.sfx = e.target.checked;
      window._audio?.setSfxEnabled?.(e.target.checked);
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#music-toggle')?.addEventListener('change', e => {
      if (this.world) this.world.settings.music = e.target.checked;
      window._audio?.setMusicEnabled?.(e.target.checked);
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#sfx-volume')?.addEventListener('input', e => {
      const v = parseInt(e.target.value) / 100;
      if (this.world) {
        this.world.settings.sfxVolume = v;
        if (window._audio) window._audio.setSfxVolume(v);
      }
      const label = document.getElementById('sfx-vol-label');
      if (label) label.textContent = e.target.value;
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#music-volume')?.addEventListener('input', e => {
      const v = parseInt(e.target.value) / 100;
      if (this.world) {
        this.world.settings.musicVolume = v;
        if (window._audio) window._audio.setMusicVolume(v);
      }
      const label = document.getElementById('music-vol-label');
      if (label) label.textContent = e.target.value;
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#quality-select')?.addEventListener('change', e => {
      if (this.world) this.world.settings.quality = e.target.value;
      applyPerf(e.target.value, { engine: this.world?.engine });
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#confirm-toggle')?.addEventListener('change', e => {
      if (this.world) this.world.settings.confirmActions = e.target.checked;
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#combat-log-toggle')?.addEventListener('change', e => {
      if (this.world) this.world.settings.combatLog = e.target.checked;
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#minimap-toggle')?.addEventListener('change', e => {
      if (this.world) {
        this.world.settings.minimap = e.target.checked;
        const el = document.getElementById('mini-map');
        if (el) el.classList.toggle('hidden', !e.target.checked);
      }
      localStorage.setItem('desert_settings', JSON.stringify(this.world?.settings || {}));
    });
    container.querySelector('#reset-game-btn')?.addEventListener('click', () => {
      this.showConfirmDialog({ icon: '🗑️', title: 'حذف الحفظ', desc: 'سيتم حذف جميع التقدم! هل أنت متأكد؟', onConfirm: () => { localStorage.clear(); location.reload(); } });
    });
    container.querySelector('#logout-btn')?.addEventListener('click', () => {
      if (typeof window.dkLogout === 'function') window.dkLogout();
      else { localStorage.removeItem('player_token'); localStorage.removeItem('player_username'); location.reload(); }
    });
    container.querySelector('#pwa-install-btn')?.addEventListener('click', async () => {
      const r = await promptInstall();
      if (r === 'accepted') this.notifier?.show?.('📲 تم تثبيت اللعبة على شاشتك الرئيسية');
    });
    container.querySelector('#push-enable-btn')?.addEventListener('click', async (e) => {
      const btn = e.target;
      btn.disabled = true;
      btn.textContent = '⏳ جاري التفعيل...';
      const result = await enablePushNotifications();
      btn.disabled = false;
      btn.textContent = result.ok ? '✅ تم التفعيل' : ('❌ ' + result.error);
      this.notifier?.show?.(result.ok ? '🔔 تم تفعيل الإشعارات' : ('❌ ' + result.error));
    });
    container.querySelector('#party-create-btn')?.addEventListener('click', () => {
      this.world?.createParty?.();
    });
    container.querySelector('#party-join-btn')?.addEventListener('click', () => {
      const input = container.querySelector('#party-join-input');
      const code = (input?.value || '').trim();
      if (code) this.world?.joinParty?.(code);
    });
  }

  renderMarket() {
    // ربط زر فتح السوق
    const openBtn = document.getElementById('market-open-btn');
    if (openBtn) {
      openBtn.onclick = () => this.openMarket();
    }
    // فتح المتجر (صفحة واحدة) تلقائيًا عند دخول شاشة السوق
    if (this._tradeMarket) {
      try { this.openMarket(); } catch { /* ignore */ }
    }
    // تحديث الإحصائيات
    if (this._tradeMarket) {
      const stats = this._tradeMarket.getMarketStats();
      const totalEl = document.getElementById('market-total-listings');
      const valueEl = document.getElementById('market-total-value');
      const avgEl = document.getElementById('market-avg-price');
      if (totalEl) totalEl.textContent = stats.totalListings;
      if (valueEl) valueEl.textContent = stats.totalValue.toLocaleString();
      if (avgEl) avgEl.textContent = stats.avgPrice.toLocaleString();
    }
  }

  logCombat(type, text) {
    if (this.world && this.world.settings.combatLog === false) return;
    if (!this.world) return;
    this.world._combatLog.push({ type, text, time: Date.now() });
    if (this.world._combatLog.length > 100) this.world._combatLog.shift();
    const clogContent = document.getElementById("combat-log-content");
    if (!clogContent) return;
    const timeStr = new Date().toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
    const entry = document.createElement("div");
    entry.className = `combat-log-entry clog-${type}`;
    const timeSpan = document.createElement("span");
    timeSpan.className = "combat-log-time";
    timeSpan.textContent = timeStr;
    entry.appendChild(timeSpan);
    entry.appendChild(document.createTextNode(" " + text));
    clogContent.appendChild(entry);
    clogContent.scrollTop = clogContent.scrollHeight;
  }

  renderQuests() {
    const container = document.getElementById("quests-content");
    if (!container || !this.quests) {
      if (container) container.innerHTML = '<div style="text-align:center;padding:20px;color:var(--beige-dark)">⚠️ المهام غير متاحة</div>';
      return;
    }
    const storyManager = window._storyManager;
    const storyChapter = storyManager ? storyManager.currentChapterData : null;
    const canCompleteStory = storyManager ? storyManager.canCompleteChapter() : false;
    const allianceMissions = this.quests.getAllianceMissions();
    const rt = window._retentionUI;
    // أول فتح للشاشة: نطلب مهام اليوم من الخادم (والرد يعيد الرسم)
    if (rt && !rt.data?.quests && !this._questsRequested) {
      this._questsRequested = true;
      rt.requestQuests?.();
      setTimeout(() => { this._questsRequested = false; }, 5000);
    }

    let html = '';
    const RES = { gold: '🪙', cash: '💵', gems: '💎', scrolls: '📜', hammers: '🔨', food: '🌾' };
    const rewardLine = (r) => Object.entries(r || {}).filter(([k]) => RES[k]).map(([k, v]) => `${RES[k]} ${v}`).join(' + ');

    // ── 1) مهام اليوم: تتقدم من لعبك العادي، والاستلام على الخادم ──
    const dq = rt?.data?.quests;
    html += '<div class="quests-section-title">📅 مهام اليوم</div>';
    if (!dq || !Array.isArray(dq.quests)) {
      html += '<div class="quest-card"><div class="quest-desc">⏳ جاري تحميل مهام اليوم...</div></div>';
    } else {
      html += '<div class="quests-list">';
      for (const q of dq.quests) {
        const pct = Math.min(100, (q.progress / q.target) * 100);
        const claiming = rt._questClaiming === q.id;
        const action = q.claimed
          ? '<div class="quest-claimed-badge">✅ تم الاستلام</div>'
          : q.done
            ? `<button class="action-btn quest-claim-btn dq-claim" data-dq="${q.id}" ${claiming ? 'disabled' : ''}>${claiming ? 'جاري الاستلام...' : 'استلم الجائزة 🎁'}</button>`
            : `<button class="action-btn quest-claim-btn dq-go" data-go="${q.go}">اذهب ➜</button>`;
        html += `
          <div class="quest-card${q.done ? ' quest-completed' : ''}">
            <div class="quest-header">
              <div class="quest-title">${q.icon} ${q.text}</div>
              <div class="quest-progress-text" dir="ltr">${q.progress}/${q.target}</div>
            </div>
            <div class="quest-progress-track"><div class="quest-progress-fill" style="width:${pct}%"></div></div>
            <div class="quest-reward">🏆 <span dir="ltr">${rewardLine(q.reward)}</span></div>
            ${action}
          </div>`;
      }
      const b = dq.bonus || {};
      const doneCount = dq.quests.filter(q => q.claimed).length;
      html += `
        <div class="quest-card dq-bonus${b.ready ? ' quest-completed' : ''}">
          <div class="quest-header">
            <div class="quest-title">🎁 صندوق إتمام مهام اليوم</div>
            <div class="quest-progress-text" dir="ltr">${doneCount}/${dq.quests.length}</div>
          </div>
          <div class="quest-reward">🏆 <span dir="ltr">${rewardLine(b.reward)}</span> · تتجدد المهام كل يوم</div>
          ${b.claimed ? '<div class="quest-claimed-badge">✅ تم الاستلام</div>' : `<button class="action-btn quest-claim-btn dq-claim" data-dq="bonus" ${b.ready ? '' : 'disabled'}>${b.ready ? 'افتح الصندوق 🎁' : 'استلم المهام الثلاث أولًا'}</button>`}
        </div>`;
      html += '</div>';
    }

    // ── 2) جاهز الآن وتحديات الحرب (كانت لوحة «اليوم» المنفصلة) ──
    const today = computeToday(this);
    const shortcuts = today.items.filter(i => i.kind !== 'challenge' && (i.ready || !i.done));
    const challenges = today.items.filter(i => i.kind === 'challenge');
    if (shortcuts.length || challenges.length) {
      html += '<div class="quests-section-title">⚡ جاهز الآن · تحديات الحرب</div><div class="today-list">';
      [...shortcuts, ...challenges].forEach((i) => {
        const n = today.items.indexOf(i);
        html += `
          <button type="button" class="today-item${i.done ? ' done' : ''}${i.ready ? ' ready' : ''}" data-today="${n}">
            <span class="today-item-icon">${i.done ? '✅' : i.icon}</span>
            <span class="today-item-text">${i.text}</span>
            ${i.progress ? `<span class="today-item-prog" dir="ltr">${i.progress}</span>` : ''}
            ${i.ready ? '<span class="today-item-go">استلم</span>' : ''}
          </button>`;
      });
      html += '</div>';
    }

    // القصة الرئيسية
    if (storyChapter) {
      // 🛡️ completeChapter() في story-manager.js يمنح chapter.reward وأيضاً
      // STORY_REWARDS.village_complete[chapter.village] معاً — كانت الواجهة
      // تعرض chapter.reward فقط، فتُظهر نصف القيمة الفعلية الممنوحة للاعب.
      const combinedReward = { ...(storyChapter.reward || {}) };
      const villageBonus = STORY_REWARDS.village_complete[storyChapter.village];
      if (villageBonus) {
        for (const [k, v] of Object.entries(villageBonus)) {
          if (k === 'title') continue;
          combinedReward[k] = (combinedReward[k] || 0) + v;
        }
      }
      const rewardText = Object.entries(combinedReward)
        .filter(([k]) => k !== 'title')
        .map(([k, v]) => {
          const icons = { gold: '🪙', cash: '💵', gems: '💎', xp: '⭐', food: '🌾', heroXp: '🦸', unitLevels: '⚔️', trainingLevel: '🏋️', knowledgeLevel: '📚' };
          return `<span class="qs-rw-chip">${icons[k] || '•'} <b dir="ltr">${formatNumber(v)}</b></span>`;
        }).join('');
      // السبب الحقيقي للتعذّر (قرية خاطئة / مباني / مستوى / زعيم) بدل رسالة المباني دائمًا
      const blockReason = storyManager.getChapterBlockReason();
      const completeBtnText = canCompleteStory ? 'أكمل الفصل ✓' : (blockReason?.text || 'ابنِ جميع المباني أولاً');
      html += '<div class="quests-section-title">📖 القصة</div>';
      html += `
        <div class="quest-story-card">
          <div class="quest-story-header">📖 الفصل ${storyChapter.id}: ${storyChapter.title}</div>
          <div class="quest-story-desc">${storyChapter.description}</div>
          <div class="quest-story-reward">المكافأة:</div>
          <div class="qs-rw-chips">${rewardText}</div>
          <button class="action-btn quest-advance-btn" id="quest-advance-btn" ${canCompleteStory ? '' : 'disabled'}>${completeBtnText}</button>
        </div>
      `;
    } else {
      html += '<div class="quest-story-complete">✅ أكملت جميع الفصول المتاحة!</div>';
    }
    
    // مهام التحالف — تظهر فقط لمن في تحالف، والتقدم من عدّاد الخادم (contributionCount)
    const am = this.allianceManager || window._allianceManager;
    if (am?.allianceId) {
      const me = am.members?.find?.(m => m.username === am._myName);
      if (me && Number.isFinite(me.contributionCount)) this.quests.updateProgress('alliance_1', me.contributionCount);
      html += '<div class="quests-section-title">🤝 مهام التحالف</div><div class="quests-list">';
      for (const quest of allianceMissions) {
        const progress = Math.min(100, (quest.progress / quest.target) * 100);
        const completed = quest.progress >= quest.target;
        const claimed = !!quest.claimed;
        html += `
          <div class="quest-card${completed ? ' quest-completed' : ''}">
            <div class="quest-header">
              <div class="quest-title">${quest.title}</div>
              <div class="quest-progress-text" dir="ltr">${quest.progress}/${quest.target}</div>
            </div>
            <div class="quest-desc">${quest.desc}</div>
            <div class="quest-progress-track">
              <div class="quest-progress-fill" style="width:${progress}%"></div>
            </div>
            <div class="quest-reward">🏆 <span dir="ltr">${rewardLine(quest.reward)}</span></div>
            ${claimed ? '<div class="quest-claimed-badge">✅ تم الاستلام</div>' : completed
              ? `<button class="action-btn quest-claim-btn" data-quest-id="${quest.id}">استلم المكافأة 🎁</button>`
              : '<button class="action-btn quest-claim-btn dq-go" data-go="alliance">ساهم في الخزينة ➜</button>'}
          </div>
        `;
      }
      html += '</div>';
    }

    container.innerHTML = html;

    // مهام اليوم: استلام من الخادم، أو الذهاب لمكان المهمة
    container.querySelectorAll('.dq-claim').forEach(btn => {
      btn.addEventListener('click', () => {
        if (rt?.claimQuest?.(btn.dataset.dq)) {
          btn.disabled = true;
          btn.textContent = 'جاري الاستلام...';
        }
      });
    });
    container.querySelectorAll('.dq-go').forEach(btn => {
      btn.addEventListener('click', () => {
        const go = btn.dataset.go;
        if (go === 'world') import('./goto.js').then(m => m.goTo(this, 'map'));
        else this.showScreen(go);
      });
    });
    container.querySelectorAll('[data-today]').forEach(btn => {
      btn.addEventListener('click', () => {
        const item = today.items[Number(btn.dataset.today)];
        if (item?.open) rt?.open?.(item.open);
        else if (item?.go) this.showScreen(item.go);
      });
    });

    // زر إكمال الفصل
    const advanceBtn = document.getElementById('quest-advance-btn');
    if (advanceBtn) {
      advanceBtn.addEventListener('click', () => {
        const sm = window._storyManager;
        if (sm && sm.canCompleteChapter() && sm.completeChapter()) {
          this.showNotification('📖 أكملت الفصل وحصلت على المكافآت!');
          this.renderQuests();
          this.updateTopBar();
        } else {
          this.showNotification(`❌ ${window._storyManager?.getChapterBlockReason()?.text || 'أكمل جميع مباني القرية أولاً'}`);
        }
      });
    }

    // أزرار استلام مكافآت مهام التحالف
    container.querySelectorAll('.quest-claim-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const questId = btn.dataset.questId;
        const allianceManager = window._allianceManager;
        // 🛡️ الاستلام الفعلي يتم على الخادم — هذا الـ callback يُستدعى فقط بعد التأكيد
        this.quests._onClaimResponse = (msg) => {
          if (msg.ok) {
            this.renderQuests();
            this.updateTopBar();
            this.showNotification('✅ تم استلام مكافأة المهمة!');
          } else if (msg.reason !== 'already_claimed') {
            this.showNotification('❌ تعذّر استلام المكافأة');
            this.renderQuests();
          }
        };
        if (this.quests.claim(questId, allianceManager)) {
          btn.disabled = true;
          btn.textContent = 'جاري الاستلام...';
        }
      });
    });
  }

  bindNav() {
    document.querySelectorAll("#bottom-bar .nav-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const screen = btn.dataset.screen;
        // الضغط على زر الشريط السفلي يعيد دائمًا إلى الصفحة الرئيسية للقسم
        // (كان الضغط على «الترقية» داخل شجرة المعرفة يُبقي اللاعب فيها)
        if (screen === "promotion") this._promoSubPage = null;
        // ⚔️ «الحرب» يفتح لوبي الحرب صفحة كاملة (renderWar ← js/ui/war-lobby.js)
        if (screen) this.showScreen(screen);
      });
    });
  }

  bindSubNav() {
    document.querySelectorAll("#sub-bar .circular-sub-btn").forEach(btn => {
      const screen = btn.dataset.sub;
      if (screen) {
        btn.addEventListener("click", () => this.showScreen(screen));
      }
    });
  }

  bindTogglePanel() {
    const toggle = document.getElementById("panel-toggle");
    const panel = document.getElementById("quick-panel");
    if (toggle && panel) {
      toggle.addEventListener("click", () => {
        panel.classList.toggle("open");
        toggle.classList.toggle("open");
        if (panel.classList.contains("open")) {
          this.updateQuickUpgrades();
          this.updateNotifBadges();
        }
      });
    }
  }

  closeQuickPanel() {
    const panel = document.getElementById("quick-panel");
    const toggle = document.getElementById("panel-toggle");
    if (panel) panel.classList.remove("open");
    if (toggle) toggle.classList.remove("open");
  }

  showScreen(name) {
    // 🛡️ مشهد FTUE التمهيدي (playFTUEIntro في main.js) يبدأ بعد تأخير مستقل
    // (setTimeout) عن ظهور شريط التنقل نفسه — لاعب جديد يضغط زراً في تلك
    // الثانية (أو قبل إغلاق حوار الشيخ) يواجه طبقة .cinematic-dialogue تعترض
    // كل نقر بصمت بلا أي تفسير مرئي. القصة/العالم لا يزالان مخفيين أصلاً حتى
    // اكتمال هذا المشهد (main.js)، فتجاهل التنقل هنا لا يفوّت شيئاً حقيقياً.
    if (window._newPlayerStoryPending) return;
    this.closeQuickPanel();
    // 💬 الشات المفتوح من شريط «أراضي» لا يبقى فوق الصفحة التالية
    document.getElementById("chat-panel")?.classList.add("hidden");
    // لوحة البطل عائمة فوق الشاشات: تُغلق عند الانتقال لشاشة أخرى بدل أن تبقى فوقها
    document.getElementById("hero-panel")?.classList.add("hidden");
    const canvas = document.getElementById("gameCanvas");
    if (canvas) canvas.classList.add("hidden");
    const worldButtons = document.getElementById("world-buttons");
    if (worldButtons) worldButtons.classList.add("hidden");
    const miniMap = document.getElementById("mini-map");
    if (miniMap) miniMap.classList.add("hidden");
    // زر إغلاق السوق يعيد اللاعب إلى الصفحة التي جاء منها (js/ui/ui-market.js)
    if (name === "market" && this.currentScreen !== "market") this._marketPrevScreen = this.currentScreen;
    this.currentScreen = name;
    // درس «هذه قريتك» يظهر في القرية فقط: يختفي عند تركها ويعود عند الرجوع
    if (this.tutorial?.current?.id === "territories" && document.getElementById("tutorial-overlay")?.style.display === "flex") {
      this.showTutorialStep();
    }
    const content = this.els.content;
    content.textContent = "";
    if (this.screens[name]) {
      content.appendChild(this.screens[name]);
    }
    document.querySelectorAll("#bottom-bar .nav-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.screen === name);
    });
    this._warListenersAttached = false;
    this.renderScreen(name);
  }

  requestRender(name) {
    this.renderScreen(name);
  }

  /**
   * 🏛️ «بيت الزعيم» الفعّال — الأعلى بين مبنى القرية (b1) والمبنى السيادي
   * (chiefPalace). كانت كل بوابات الأسلحة تقرأ مبنى القرية وحده، فترقية
   * «بيت الزعيم» في شاشة مباني المملكة لا أثر لها إطلاقاً.
   */
  _houseLevel() {
    const villageLevel = Number(this._landsState?.["b1"]?.level) || 0;
    const kingdomLevel = Number(this.economy?.buildings?.chiefPalace) || 0;
    return Math.max(1, villageLevel, kingdomLevel);
  }

  /**
   * 🗡️ سقف نجوم الأسلحة من «مكتبة القطع الأسطورية» (armoryVault).
   * أرضية 3★ مقصودة: لا نفرض قيداً جديداً على اللاعب في مستواه المبكر،
   * وتبقى النجمة الرابعة والخامسة (الأغلى) هما ما يفتحه المبنى فعلياً.
   */
  _starCap() {
    const vault = Number(this.economy?.buildings?.armoryVault) || 0;
    return Math.max(3, vault);
  }

  renderScreen(name) {
    switch (name) {
      case "promotion": this.renderPromotion(); break;
      case "ranking": this.renderRanking(); break;
      case "territories": this.renderTerritories(); break;
      case "war": this.renderWar(); break;
      case "alliance": this.renderAlliance(); break;
      case "achievements": this.renderAchievements(); break;
      case "inventory": this.renderInventory(); break;
      case "events_panel": this.renderEvents(); break;
      case "prestige_panel": this.renderPrestige(); break;
      case "daily": this.renderDailyLogin(); break;
      case "oases": this.renderOases(); break;
      case "quests": this.renderQuests(); break;
      case "mystats": this.renderMyStats(); break;
      case "settings": this.renderSettings(); break;
      case "market": this.renderMarket(); break;
      case "cosmetics_shop": this.renderCosmeticsShop(); break;
      case "progression_guide": this.renderProgressionGuide(); break;
    }
  }

  renderAlliance() {
    const container = document.getElementById("alliance-content");
    if (!container) return;
    if (!this.allianceManager) {
      container.innerHTML = `<div style="text-align:center;padding:20px;color:var(--beige-dark)">⚠️ التحالف غير متاح</div>`;
      return;
    }
    const am = this.allianceManager;
    const state = am.getState();
    
    let html = `
      <div class="alliance-card alliance-main">
        <div class="alliance-tier-icon">${state.level === 0 ? "🏜️" : state.level >= 4 ? "👑" : state.level >= 2 ? "🏰" : "⛺"}</div>
        <div class="alliance-tier-name">${state.tierName || "بدون تحالف"}</div>
        <div class="alliance-tier-level">المستوى ${state.level}/${state.maxLevel}</div>
        <div class="alliance-tier-bar-track">
          <div class="alliance-tier-bar-fill" style="width:${(state.level / state.maxLevel) * 100}%"></div>
        </div>
      </div>
      <div class="alliance-card reputation-card">
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:1.5rem">${this.reputation ? this.reputation.getTitle().icon : "😐"}</span>
          <div style="flex:1;min-width:0">
            <div style="font-weight:700;font-size:0.8rem">السمعة</div>
            <div style="font-size:0.6rem;color:var(--text-secondary)">${this.reputation ? this.reputation.getTitle().name : "محايد"}</div>
          </div>
          <div style="font-size:0.85rem;font-weight:800;color:${(this.reputation?.score||0) >= 0 ? 'var(--green)' : 'var(--accent-red)'}">${this.reputation ? (this.reputation.score > 0 ? '+' : '') + this.reputation.score : 0}</div>
        </div>
        ${this.reputation ? this._renderReputationBonuses() : ''}
      </div>
      <div class="alliance-bonuses">
        <div class="alliance-card bonus-card">⚔️ ضرر +${state.damageBonus}</div>
        <div class="alliance-card bonus-card">🛡️ دفاع +${state.defenseBonus}</div>
        <div class="alliance-card bonus-card">💵 دخل ×${state.incomeMult.toFixed(1)}</div>
      </div>
    `;

    // قسم القبيلة — يُعبّأ بواسطة _renderTribalAllianceSection (يشمل ترقية
    // القبيلة من الخزينة، الآن أن الترقية مشتركة على مستوى القبيلة الحقيقية
    // وليست محلية للاعب الواحد)
    html += `<div id="alliance-tribal-content"></div>`;

    // 🎯 قسم غارات التحالف
    html += `<div class="panel-header" style="margin-top:12px;font-size:0.9rem">🎯 غارات التحالف</div>`;
    
    if (am.isRaidActive && am._raidBoss) {
      // معركة الغارة نشطة
      const boss = am._raidBoss;
      const hpPct = Math.max(0, (boss.hp / boss.maxHp) * 100);
      html += `
        <div class="alliance-card" style="border-color:#e74c3c;background:linear-gradient(135deg,rgba(231,76,60,0.08),rgba(192,57,43,0.04))">
          <div style="text-align:center">
            <div style="font-size:2.5rem;margin-bottom:6px">🐉</div>
            <div style="font-weight:700;font-size:0.9rem;color:#e74c3c">${boss.name}</div>
            <div style="margin:10px 0">
              <div style="height:8px;background:rgba(0,0,0,0.1);border-radius:4px;overflow:hidden">
                <div style="height:100%;width:${hpPct}%;background:linear-gradient(90deg,#e74c3c,#c0392b);border-radius:4px;transition:width 0.3s"></div>
              </div>
              <div style="font-size:0.7rem;color:var(--text-secondary);margin-top:4px">${Math.floor(boss.hp).toLocaleString()} / ${boss.maxHp.toLocaleString()}</div>
            </div>
            <button class="action-btn" id="raid-attack-btn" style="background:#e74c3c">⚔️ هاجم الزعيم!</button>
            <button class="action-btn" id="raid-retreat-btn" style="margin-top:6px;background:#666;font-size:0.7rem">🏳️ انسحاب</button>
          </div>
        </div>
      `;
    } else if (am._raidCooldown > 0) {
      const mins = Math.ceil(am._raidCooldown / 60);
      html += `<div class="alliance-card" style="text-align:center;opacity:0.6">⏳ التبريد: ${mins} دقيقة</div>`;
    } else {
      // عرض الغارات المتاحة
      const raids = am.availableRaids;
      if (raids.length === 0) {
        html += `<div class="alliance-card" style="text-align:center;opacity:0.6;font-size:0.75rem">⚠️ ارقَ تحالفك أولاً أو زِد قوتك لفتح الغارات</div>`;
      } else {
        html += '<div style="display:flex;flex-direction:column;gap:8px">';
        for (let i = 0; i < ALLIANCE_RAIDS.length; i++) {
          const r = ALLIANCE_RAIDS[i];
          const unlocked = r.level <= am.level + 1;
          const enoughPower = am.economy.power >= r.powerReq;
          html += `
            <div class="alliance-card" style="${!unlocked ? 'opacity:0.4' : ''}">
              <div style="display:flex;align-items:center;gap:8px">
                <span style="font-size:1.5rem">${unlocked ? '🐉' : '🔒'}</span>
                <div style="flex:1">
                  <div style="font-weight:700;font-size:0.8rem;color:var(--text-primary)">${r.name}</div>
                  <div style="font-size:0.6rem;color:var(--text-secondary)">⚔️ ${r.powerReq.toLocaleString()} 👊</div>
                </div>
                <div style="font-size:0.55rem;text-align:left;direction:ltr">
                  ${Object.entries(r.reward).map(([k,v]) => {
                    const icons = {cash:'💵',gold:'🪙',gems:'💎',artifacts:'🏺',desertGem:'💠'};
                    return `${icons[k]||'•'}${v}`;
                  }).join(' ')}
                </div>
              </div>
              ${unlocked && enoughPower ? `<button class="action-btn raid-start-btn" data-raid="${i}" style="margin-top:8px;background:linear-gradient(135deg,#e67e22,#d35400)">🎯 ابدأ الغارة</button>` : ''}
              ${!enoughPower && unlocked ? `<div style="font-size:0.6rem;color:var(--text-secondary);margin-top:4px">تحتاج ${r.powerReq.toLocaleString()} 👊</div>` : ''}
            </div>
          `;
        }
        html += '</div>';
      }
    }
    
    container.innerHTML = html;
    
    this._renderTribalAllianceSection();

    container.querySelectorAll('.raid-start-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.raid);
        if (am.startRaid(idx)) {
          this.showNotification(`🎯 بدأت غارة ${ALLIANCE_RAIDS[idx].name}!`);
          this.renderAlliance();
        } else {
          this.showNotification('❌ لا يمكن بدء الغارة حالياً (تبريد أو متطلبات)');
        }
      });
    });
    
    const attackBtn = document.getElementById('raid-attack-btn');
    if (attackBtn) {
      attackBtn.addEventListener('click', () => {
        const dmg = am.dealRaidDamage();
        if (dmg > 0) {
          this.showNotification(`⚔️ ضربت الزعيم بـ ${dmg} ضرر!`);
          if (!am.isRaidActive) {
            this.showNotification(`🎉 انتصرت في الغارة! تحقق من المكافآت!`);
            if (this.reputation) {
              const result = this.reputation.addScore(50, "raid_win");
              if (result.changed) this.showNotification(`${this.reputation.getTitle().icon} أصبحت ${result.newTitle}!`);
            }
          }
          this.renderAlliance();
          this.updateTopBar();
        }
      });
    }
    
    const retreatBtn = document.getElementById('raid-retreat-btn');
    if (retreatBtn) {
      retreatBtn.addEventListener('click', () => {
        am.cancelRaid();
        this.showNotification('🏳️ انسحبت من الغارة (تبريد 5 دقائق)');
        this.renderAlliance();
      });
    }
  }

  renderAchievements() {
    const list = document.getElementById("achievements-list");
    if (!list || !this.achievements) return;
    list.innerHTML = "";
    // الجاهز للاستلام أولًا، ثم الجاري، ثم المستلم
    const rank = (a) => (a.completed && !a.claimed ? 0 : a.claimed ? 2 : 1);
    const all = [...this.achievements.getAll()].sort((x, y) => rank(x) - rank(y));
    for (const a of all) {
      const card = document.createElement("div");
      card.className = `achievement-card${a.completed ? (a.claimed ? ' achievement-claimed' : ' achievement-done') : ''}`;
      const pct = a.target > 0 ? Math.min(100, (a.progress / a.target) * 100) : 0;
      const rewardTxt = Object.entries(a.reward).map(([k, v]) => `${v} ${k === 'gold' ? '🪙' : k === 'gems' ? '💎' : '💵'}`).join(' + ');
      const rewardStr = `<span dir="ltr">${rewardTxt}</span>`;
      card.innerHTML = `
        <div class="achievement-icon">${a.icon}</div>
        <div class="achievement-info">
          <div class="achievement-name">${a.title}</div>
          <div class="achievement-desc">${a.desc}</div>
          <div class="achievement-progress-track">
            <div class="achievement-progress-fill" style="width:${pct}%"></div>
          </div>
          <div class="achievement-progress-text">${a.completed ? (a.claimed ? '✅ تم الاستلام' : `🏆 المكافأة: ${rewardStr}`) : `<span dir="ltr">${formatNumber(Math.floor(a.progress))}/${formatNumber(a.target)}</span> · ${rewardStr}`}</div>
        </div>
        ${a.completed && !a.claimed ? '<button class="achievement-claim-btn">📦 استلم</button>' : ''}
      `;
      if (a.completed && !a.claimed) {
        const btn = card.querySelector('.achievement-claim-btn');
        if (btn) {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            // 🛡️ الاستلام الفعلي يتم على الخادم — هذا الـ callback يُستدعى فقط
            // بعد تأكيد الخادم فعلياً (وليس فوراً عند النقر)
            this.achievements._onClaimResponse = (msg) => {
              this.renderAchievements();
              this.updateTopBar();
              this._refreshQuickLinkDots?.();
              if (msg.ok) {
                const g = msg.granted || {};
                const got = [g.gold ? `🪙 ${g.gold}` : '', g.gems ? `💎 ${g.gems}` : '', g.cash ? `💵 ${g.cash}` : ''].filter(Boolean).join(' · ');
                import('../celebrations.js').then(m => m.celebrate('mode_win', `🏆 ${a.title}: ${got || rewardTxt}`))
                  .catch(() => this.showNotification(`🏆 حصلت على ${got || rewardTxt}`));
              } else if (msg.reason === 'already_claimed') {
                this.showNotification('✅ هذه الجائزة وصلتك من قبل');
              } else if (msg.reason === 'not_completed') {
                const prog = Number.isFinite(msg.have) && Number.isFinite(msg.need) ? ` (${Number(msg.have).toLocaleString()}/${Number(msg.need).toLocaleString()})` : '';
                this.showNotification(`⏳ الخادم لم يسجّل اكتمال هذا الهدف بعد${prog} — أكمله ثم استلم`);
              } else {
                const why = { timeout: 'الخادم لم يرد — تحقق من الاتصال وحاول مجددًا', offline: 'لا يوجد اتصال بالخادم', lifetime_cap_reached: 'بلغت الحد الأقصى لجوائز الإنجازات' }[msg.reason];
                this.showNotification(`❌ تعذّر الاستلام${why ? ': ' + why : ''}`);
              }
            };
            if (this.achievements.claim(a.id)) {
              btn.disabled = true;
              btn.textContent = '⏳ جاري الاستلام...';
            }
          });
        }
      }
      list.appendChild(card);
    }
  }

  _imgSrc(resKey) {
    return typeof ImageResolver !== 'undefined' ? ImageResolver.src(resKey) : null;
  }

  _imgTag(resKey, fallback) {
    const url = this._imgSrc(resKey);
    return url ? `<img src="${url}" class="inv-item-img" alt="">` : fallback;
  }

  renderInventory() {
    const itemsEl = document.getElementById("inventory-items");
    const recipesEl = document.getElementById("crafting-recipes");
    if (!this.inventory) return;
    if (itemsEl) {
      const state = this.inventory.getState();
      const usableItems = ['heal_potion', 'xp_scroll', 'arena_ticket', 'fire_sword', 'desert_shield', 'power_helmet', 'power_gem', 'tower_blueprint', 'iron_sword'];
      const itemIcons = {
        bandage: this._imgTag('itemBandage', '🩹'), heal_potion: this._imgTag('itemHealPotion', '🧪'),
        fire_sword: this._imgTag('itemFireSword', '🗡️'), desert_shield: this._imgTag('itemDesertShield', '🛡️'),
        power_helmet: this._imgTag('itemPowerHelmet', '⛑️'), xp_scroll: this._imgTag('itemXpScroll', '📜'),
        power_gem: this._imgTag('itemPowerGem', '💎'), arena_ticket: this._imgTag('itemArenaTicket', '🎫'),
        tower_blueprint: this._imgTag('itemTowerBlueprint', '📐'), iron_sword: this._imgTag('itemIronSword', '🗡️')
      };
      const itemLabels = { bandage: 'باندج', heal_potion: 'جرعة علاج', xp_scroll: 'لفافة خبرة', arena_ticket: 'تذكرة ساحة', fire_sword: 'سيف ناري', desert_shield: 'درع صحراوي', power_helmet: 'خوذة القوة', power_gem: 'جوهرة القوة', tower_blueprint: 'مخطط برج', iron_sword: 'سيف حديدي' };
      const itemTooltips = {
        bandage: '<div class="tt-name">🩹 باندج</div><div class="tt-desc">ضمادة بسيطة لمعالجة الجروح</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">العلاج</span><span class="tt-stat-value">+30 HP</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">علاج</span></div>',
        heal_potion: '<div class="tt-name">🧪 جرعة علاج</div><div class="tt-desc">جرعة سحرية لاستعادة الصحة</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">العلاج</span><span class="tt-stat-value">+50 HP</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">علاج</span></div>',
        fire_sword: '<div class="tt-name">🗡️ سيف ناري</div><div class="tt-desc">سيف مشتعل يسبب حرقاً إضافياً</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">الضرر</span><span class="tt-stat-value">+40%</span></div><div class="tt-stat"><span class="tt-stat-label">المدة</span><span class="tt-stat-value">30 ثانية</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">سلاح</span></div>',
        desert_shield: '<div class="tt-name">🛡️ درع صحراوي</div><div class="tt-desc">درع بدوي يقاوم الرمال والرياح</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">الدفاع</span><span class="tt-stat-value">+50%</span></div><div class="tt-stat"><span class="tt-stat-label">المدة</span><span class="tt-stat-value">60 ثانية</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">دفاع</span></div>',
        power_helmet: '<div class="tt-name">⛑️ خوذة القوة</div><div class="tt-desc">خوذة تعزز قوة المعركة</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">القوة</span><span class="tt-stat-value">+30%</span></div><div class="tt-stat"><span class="tt-stat-label">المدة</span><span class="tt-stat-value">60 ثانية</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">تعزيز</span></div>',
        xp_scroll: '<div class="tt-name">📜 لفافة خبرة</div><div class="tt-desc">لفافة قديمة تحتوي على معرفة أجدادية</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">الخبرة</span><span class="tt-stat-value">+500 XP</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">مورد</span></div>',
        power_gem: '<div class="tt-name">💎 جوهرة القوة</div><div class="tt-desc">جوهرة نادرة تضاعف ضرباتك</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">الضرر</span><span class="tt-stat-value">×2</span></div><div class="tt-stat"><span class="tt-stat-label">المدة</span><span class="tt-stat-value">5 دقائق</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">تعزيز</span></div>',
        arena_ticket: '<div class="tt-name">🎫 تذكرة ساحة</div><div class="tt-desc">تذكرة دخول لساحة القتال</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">الاستخدام</span><span class="tt-stat-value">دخول الساحة</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">خاص</span></div>',
        tower_blueprint: '<div class="tt-name">📐 مخطط برج</div><div class="tt-desc">رسمة هندسية لبناء أبراج دفاعية</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">الاستخدام</span><span class="tt-stat-value">بناء البرج</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">خاص</span></div>',
        iron_sword: '<div class="tt-name">🗡️ سيف حديدي</div><div class="tt-desc">سيف صلب من الحديد المطاوع</div><div class="tt-sep"></div><div class="tt-stat"><span class="tt-stat-label">الضرر الأساسي</span><span class="tt-stat-value">150</span></div><div class="tt-stat"><span class="tt-stat-label">المدة</span><span class="tt-stat-value">30 ثانية</span></div><div class="tt-stat"><span class="tt-stat-label">التحسين</span><span class="tt-stat-value">+150 ضرر/مستوى</span></div><div class="tt-stat"><span class="tt-stat-label">الفئة</span><span class="tt-stat-value">سلاح</span></div>',
      };
      itemsEl.innerHTML = Object.keys(state.items).length === 0
        ? '<div class="empty-state"><div class="empty-state-icon">📭</div><div class="empty-state-title">المخزون فارغ</div><div class="empty-state-desc">القطع تسقط من وحوش أنماط الحرب وصناديقها، أو اصنعها بالأسفل من موارد قريتك.</div><button class="action-btn inv-empty-war" type="button">⚔️ اذهب للحرب واجمع الغنائم</button></div>'
        : Object.entries(state.items).map(([id, count]) => {
            const isUsable = usableItems.includes(id);
            const tt = itemTooltips[id] || '';
            return `<div class="inventory-item"${tt ? ` data-tooltip="${tt.replace(/"/g, '&quot;')}"` : ''}>
              <span class="inv-item-icon">${itemIcons[id] || '📦'}</span>
              <span class="inv-item-name">${itemLabels[id] || id}</span>
              <span class="inv-item-count">×${count}</span>
              ${isUsable ? `<button class="action-btn use-item-btn" data-item="${id}" style="padding:4px 10px;font-size:0.75rem">▶ استخدم</button>` : ''}
            </div>`;
          }).join('');
      itemsEl.querySelector('.inv-empty-war')?.addEventListener('click', () => this.showScreen('war'));
      itemsEl.querySelectorAll('.use-item-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.item;
          if (this.inventory.useItem(id, this.world)) {
            this.showNotification(`✅ استخدمت ${itemLabels[id] || id}`);
            this.renderInventory();
            this.updateTopBar();
          }
        });
      });
    }
    if (recipesEl) {
      const recipes = this.inventory.getAllRecipes();
      recipesEl.innerHTML = recipes.map(r => {
        const canCraft = this.inventory.canCraft(r.id);
        return `<div class="crafting-card${canCraft ? ' craftable' : ''}">
          <div class="craft-icon">${r.icon}</div>
          <div class="craft-info">
            <div class="craft-name">${r.name}</div>
            <div class="craft-desc">${r.description}</div>
            <div class="craft-cost">${Object.entries(r.ingredients).map(([res, amt]) => {
              const resImgMap = {gold:'goldIcon',cash:'moneyIcon',hammers:'hammersIcon',scrolls:'scrollsIcon',food:'foodIcon',gems:'gemsIcon'};
              const imgKey = resImgMap[res];
              const imgUrl = imgKey ? this._imgSrc(imgKey) : null;
              const fallbackIcons = {gold:'🪙',cash:'💵',hammers:'🔨',scrolls:'📜',food:'🌾',gems:'💎'};
              return imgUrl ? `<img src="${imgUrl}" class="craft-res-icon" alt=""> ${amt}` : `${fallbackIcons[res]||'•'} ${amt}`;
            }).join(' + ')}</div>
          </div>
          <button class="action-btn craft-btn" data-recipe="${r.id}" ${canCraft ? '' : 'disabled'}>🔨 اصنع</button>
        </div>`;
      }).join('');
      recipesEl.querySelectorAll('.craft-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const prevSnap = this.inventory.getSaveData ? this.inventory.getSaveData() : null;
          const rid = btn.dataset.recipe;
          if (this.inventory.craft(rid)) {
            if (window._dkServerActions?.syncCraft) {
              window._dkServerActions.syncCraft(rid, prevSnap, () => {
                this.renderInventory();
                this.updateTopBar();
              });
            }
            this.showNotification('✅ تم التصنيع!');
            this.renderInventory();
            this.updateTopBar();
          }
        });
      });
    }
  }

  renderEvents() {
    const list = document.getElementById("events-list");
    if (!list || !this.events) return;
    // النشط فقط بارزًا + حدث الأسبوع القادم بعدّاد (كانت كل الأحداث تظهر «غير نشط» فتبدو الصفحة ميتة)
    const active = this.events.getState().filter(e => e.active);
    const next = this.events.getUpcoming?.();
    const activeHtml = active.length === 0
      ? '<div class="empty-state"><div class="empty-state-icon">🎊</div><div class="empty-state-title">لا حدث نشط الآن</div><div class="empty-state-desc">ترقّب الحدث القادم بالأسفل</div></div>'
      : active.map(e => `<div class="event-card event-active">
          <div class="event-icon">${e.icon}</div>
          <div class="event-info">
            <div class="event-title">${e.title} <span class="event-live">● الآن</span></div>
            <div class="event-desc">${e.desc}</div>
            <div class="event-timer">⏱️ ينتهي بعد ${formatEventRemaining(e.remaining)}</div>
          </div>
        </div>`).join('');
    const nextHtml = next && !active.some(e => e.id === next.id)
      ? `<div class="event-card event-upcoming">
          <div class="event-icon">${next.icon}</div>
          <div class="event-info">
            <div class="event-title">القادم: ${next.title}</div>
            <div class="event-desc">${next.desc}</div>
            <div class="event-timer">⏳ يبدأ بعد ${formatEventRemaining(next.startsIn)}</div>
          </div>
        </div>`
      : '';
    // 🏆 مسابقة الأسبوع (من الخادم) أعلى الصفحة، ثم مضاعفات الحدث المحلية
    const we = window._weeklyEventUI;
    const run = gateRunState();
    refreshGateRun(() => { if (this.currentScreen === "events_panel") this.renderEvents(); });
    const guard = run.next ? roundInfo(run.village, run.next) : null;
    const runDesc = hasPendingWin() ? "فوزك محفوظ، وننتظر الشبكة لتسجيله"
      : guard ? `الجولة ${run.next} من ${run.rounds}: ${guard.guard} يحرس ${guard.building}`
        : `أكملت جولات اليوم. تعود بعد ${formatEventRemaining(run.resetAt - Date.now())}`;
    const gateRunHtml = `<button type="button" class="gr-event" data-gate-run ${guard ? "" : "disabled"}>
        <span class="gr-event-king" aria-hidden="true"></span>
        <span class="gr-event-info">
          <span class="gr-event-title">طريق البوابات${run.rank ? ` <span class="gr-event-rank">الشدة ${run.rank}</span>` : ""}</span>
          <span class="gr-event-dots" aria-label="${run.done} من ${run.rounds}">${Array.from({ length: run.rounds }, (_, i) => `<i class="${i < run.done ? "on" : i === run.done ? "now" : ""}"></i>`).join("")}</span>
          <span class="gr-event-desc">${runDesc}</span>
          ${run.reward ? `<span class="gr-event-prize">الجائزة: ${rewardText(run.reward)}</span>` : ""}
        </span>
        ${guard ? '<span class="gr-event-go">العب</span>' : ""}
      </button>`;
    list.innerHTML = (we ? `<div id="we-mini-box">${we.cardHtml()}</div>` : "") + gateRunHtml + activeHtml + nextHtml;
    list.querySelector("[data-gate-run]").addEventListener("click", () => {
      openDaily({ notify: (t) => this.showNotification(t), power: this.economy?.power });
    });
    if (we && !list._weBound) {
      list._weBound = true;
      list.addEventListener("click", (e) => { if (e.target.closest("[data-we-open]")) window._weeklyEventUI?.open(); });
    }
  }

  renderPrestige() {
    const container = document.getElementById("prestige-content");
    if (!container || !this.prestige) return;
    const state = this.prestige.getState();
    container.innerHTML = `
      <div class="prestige-card">
        <div class="prestige-level">${state.level > 0 && state.icon && state.icon !== "—" ? `${state.icon} ` : ""}إعادة الميلاد <bdi dir="ltr">${state.level} / ${state.maxLevel}</bdi></div>
        <div class="prestige-title">${state.level > 0 && state.title && state.title !== "—" ? `اللقب: ${state.title}` : "لم تولد من جديد بعد: أول ميلاد يمنحك لقبًا ذهبيًا"}</div>
        <div class="prestige-bonus">${state.level > 0 ? `⚔️ ضربتك الآن ×${state.dmgMult.toFixed(1)}` : `⚔️ الميلاد الأول: ضرر ×${(this.prestige.getBonusForLevel?.(1)?.dmgMult ?? 1.5)}`}</div>
        <div class="prestige-desc">عند المستوى 110 تستطيع إعادة الميلاد: تبدأ من جديد وتحتفظ ببونص دائم.</div>
      </div>
    `;
    if (state.canPrestige) {
      const btn = document.createElement("button");
      btn.className = "action-btn prestige-btn";
      btn.textContent = `🔄 أعد الميلاد الآن!`;
      btn.addEventListener("click", () => {
        const nextLevel = state.level + 1;
        const nextBonus = this.prestige.getBonusForLevel(nextLevel);
        this.showConfirmDialog({
          icon: "👑",
          title: `🔄 إعادة الميلاد — المستوى ${nextLevel}`,
          desc: `الملك العظيم، هل أنت متأكد من بدء الحكاية من جديد؟ ستفقد كل التقدم ولكن ستحتفظ بـ 50 💎 وقوة مضاعفة!`,
          cost: `🔄 Prestige ${nextLevel}: ${nextBonus?.icon || ''} ×${nextBonus?.dmgMult || '?'} ضرر | +${50 * nextLevel}% XP`,
          okLabel: "👑 أعد الميلاد",
          onConfirm: () => {
            if (this.prestige.prestige()) {
              this.showNotification(`🔄 Prestige #${nextLevel}! ${nextBonus?.icon} الضرر ×${nextBonus?.dmgMult}`);
              this.renderPrestige();
              this.renderPromotion();
              this.updateTopBar();
            }
          }
        });
      });
      container.appendChild(btn);
    } else {
      const need = document.createElement("div");
      need.className = "prestige-need";
      need.textContent = state.level >= state.maxLevel ? '⭐ أقصى Prestige' : `👑 تحتاج المستوى ${this.economy.maxLevel}`;
      container.appendChild(need);
    }
  }

  renderDailyLogin() {
    const container = document.getElementById("daily-content");
    if (!container || !this.dailyLogin) return;
    const state = this.dailyLogin.getState();
    const nm = state.nextMilestone;
    const milestoneHtml = nm
      ? `<div class="daily-milestone">
           <div class="daily-milestone-label">🏅 الجائزة الكبرى القادمة: <b>+${nm.gems} 💎</b> عند ${nm.streak} يوماً متتالياً</div>
           <div class="daily-milestone-track"><div class="daily-milestone-fill" style="width:${Math.min(100, (state.streak / nm.streak) * 100)}%"></div></div>
           <div class="daily-milestone-count">${state.streak} / ${nm.streak}</div>
         </div>`
      : '';
    const titleHtml = state.loyalTitleEarned
      ? `<div class="daily-loyal-title">🏅 لقبك الحالي: <b>${state.loyalTitle}</b> — يا ${state.loyalTitle}، حافظ على سلسلتك لتبقيه!</div>`
      : '';
    const todayReward = state.rewards[state.currentDay % 7];
    // الأيام المستلمة في الدورة الحالية: بعد استلام اليوم السابع تبقى السبعة مستلمة حتى الغد
    const doneCount = state.canClaim ? state.currentDay % 7 : state.currentDay;
    const todayIdx = state.canClaim ? state.currentDay % 7 : -1;
    container.innerHTML = `
      <div class="daily-council-intro">🏛️ يرحب بك مجلس الشيوخ يا بطل — احضر يومياً واكسب حكمة الصحراء ومكافآتها</div>
      <div class="daily-streak${state.streak >= 3 ? ' daily-streak-hot' : ''}">🔥 ${state.streak > 0 ? `سلسلتك: <b>${state.streak}</b> يوم متتالٍ` : 'ابدأ سلسلتك اليوم'}${state.streakBonusPercent > 0 ? ` — مكافآتك أقوى بـ <b>+${state.streakBonusPercent}%</b>` : ''}</div>
      ${state.streak > 0 ? `<div class="daily-streak-warn">⚠️ يوم غياب واحد يعيد سلسلتك ليوم واحد${state.loyalTitleEarned ? ` ويُفقدك لقب "${state.loyalTitle}"` : ''}!</div>` : ''}
      ${titleHtml}
      ${milestoneHtml}
      <div class="daily-wisdom">📜 حكمة اليوم: «${todayReward.wisdom}»</div>
      <div class="daily-grid">
        ${state.rewards.map((r, i) => `
          <div class="daily-day${i === todayIdx ? ' daily-today' : ''}${i < doneCount ? ' daily-done' : ''}${r.isLegendaryChest ? ' daily-legendary' : ''}">
            <div class="daily-day-num">اليوم ${r.day}</div>
            <div class="daily-reward-icon">${r.icon}</div>
            <div class="daily-reward-label">${r.label}</div>
          </div>
        `).join('')}
      </div>
      <button id="daily-open-season-btn" class="action-btn daily-season-link">🎟️ تذكرة الموسم «رحلة الشيخ» — كل استلام يومي يمنحك نقاطًا فيها</button>
    `;
    document.getElementById('daily-open-season-btn')?.addEventListener('click', () => window._retentionUI?.open('season'));
    if (state.canClaim) {
      const btn = document.createElement("button");
      btn.className = "action-btn daily-claim-btn";
      const bonusTag = state.streakBonusPercent > 0 ? ` (+${state.streakBonusPercent}%)` : '';
      btn.textContent = `📦 استلم مكافأة اليوم ${(state.currentDay % 7) + 1}${bonusTag}`;
      btn.addEventListener("click", async () => {
        // ربط احتفال المعالم قبل الاستلام
        const { celebrate } = await import("../celebrations.js");
        this.dailyLogin._onMilestone = (m) => celebrate("mode_win", `🏅 ${m.label} +${m.gems} 💎`);
        this.dailyLogin._onLoyalTitleLost = () => this.showNotification(`💔 يا شيخ، فقدت لقب "${this.dailyLogin.loyalTitle}" بسبب انقطاعك عن مجلس الشيوخ!`);
        // 🛡️ الاستلام الفعلي يتم على الخادم — هذا الـ callback يُستدعى فقط بعد
        // تأكيد الخادم فعلياً (وليس فوراً عند النقر). مُسلسَل فوق معالج main.js
        // (الإنجازات) بدل استبداله — وإلا يُفقد تحديث الإنجازات بصمت.
        const origOnClaim = this.dailyLogin._onClaim;
        this.dailyLogin._onClaim = (currentDay, reward, premiumReward) => {
          if (origOnClaim) origOnClaim(currentDay, reward, premiumReward);
          if (currentDay === 7) {
            celebrate("level_up", `🔥 أسبوع كامل من الولاء! نلت لقب "${this.dailyLogin.loyalTitle}"`);
            this.showNotification(`👑 مجلس الشيوخ يمنحك لقب "${this.dailyLogin.loyalTitle}"!`);
          }
          this.renderDailyLogin();
          this.updateTopBar();
          if (this.reputation) {
            const r = this.reputation.addScore(5, "daily_login");
            if (r.changed) this.showNotification(`${this.reputation.getTitle().icon} أصبحت ${r.newTitle}!`);
          }
        };
        this.dailyLogin.claim();
      });
      container.appendChild(btn);
    } else {
      const done = document.createElement("div");
      done.className = "daily-done-msg";
      done.textContent = `✅ استلمت مكافأة اليوم! عد غداً لتحافظ على سلسلة الـ${state.streak} 🔥`;
      container.appendChild(done);
    }
  }

  buildOasesScreen() {
    const div = document.createElement("div");
    div.className = "screen-panel";
    div.innerHTML = `
      <div class="panel-header">🌴 الواحات</div>
      <div id="oases-content"></div>
    `;
    return div;
  }

  /** 🌴 إشعار واحد لكل واحة حين تصل قوتك 90% من المطلوب */
  _checkNearOasis() {
    const near = this.oasisManager?.getNearOasis?.();
    if (!near) return;
    const key = "dk_oasis_near_" + near.id;
    try { if (localStorage.getItem(key)) return; localStorage.setItem(key, "1"); } catch { return; }
    this.showNotification?.(`${near.icon} اقتربت من ${near.name}! ينقصك ${near.gap.toLocaleString()} 💪 فقط`);
  }

  renderOases() {
    const container = document.getElementById("oases-content");
    if (!container || !this.oasisManager) {
      if (container) container.innerHTML = '<div style="text-align:center;padding:20px;color:var(--beige-dark)">⚠️ الواحات غير متاحة</div>';
      return;
    }
    const state = this.oasisManager.getState();
    if (!state || state.length === 0) {
      container.innerHTML = '<div class="empty-state"><div class="empty-state-icon">🌴</div><div class="empty-state-title">لا واحات بعد</div><div class="empty-state-desc">لم تسيطر على أي واحة بعد. الواحات تدر دخلاً ثابتاً — ابحث عنها في الخريطة!</div></div>';
      return;
    }
    container.innerHTML = `
      <div class="oases-grid">
        ${state.map((o, i) => `
          <div class="oasis-card${o.captured ? ' oasis-captured' : ''}">
            <div class="oasis-icon">${o.icon || '🌴'}</div>
            <div class="oasis-name">${o.name || `واحة ${i + 1}`}</div>
            <div class="oasis-income">🪙 +${(o.incomePerMin || 0).toLocaleString()}/دقيقة</div>
            ${o.captured 
              ? '<div class="oasis-status">✅ مأسور</div>' 
              : `<div class="oasis-req"><span class="oasis-req-h">يحتاج:</span> <span class="oasis-req-i">قوة <b>${(o.capturePower || 0).toLocaleString()}</b></span>${o.gold ? `<span class="oasis-req-i">ذهب <b>${o.gold.toLocaleString()}</b></span>` : ''}${o.captureWater ? `<span class="oasis-req-i">ماء <b>${o.captureWater}</b></span>` : ''}</div>
                 ${(() => { const r = this.oasisManager.getBlockReason(o.id); return r?.code === 'power_near' ? `<div class="oasis-near">🔥 ${r.text}</div>` : ''; })()}
                 <button class="action-btn oasis-capture-btn" data-oasis="${o.id}" data-idx="${i}">⚔️ احتل</button>`
            }
          </div>
        `).join('')}
      </div>
    `;
    container.querySelectorAll('.oasis-capture-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        // 🛡️ نمرّر معرّف الواحة (لا فهرس البطاقة) ونعرض السبب الحقيقي للتعذّر
        const oasisId = parseInt(btn.dataset.oasis);
        const idx = parseInt(btn.dataset.idx);
        const reason = this.oasisManager.getBlockReason(oasisId);
        if (reason) {
          this.showNotification(`❌ ${reason.text}`);
          return;
        }
        if (this.oasisManager.captureOasis(oasisId)) {
          this.showNotification(`🌴 احتلت ${state[idx]?.name || 'واحة'}!`);
          this.renderOases();
          this.updateTopBar();
        } else {
          this.showNotification('❌ تعذّر احتلال الواحة');
        }
      });
    });
  }

  updateTopBar() {
    const eco = this.economy;
    if (this.els.goldDisplay) {
      this.els.goldDisplay.textContent = formatCompact(eco.gold);
    }
    if (this.els.cashDisplay) {
      this.els.cashDisplay.textContent = formatCompact(eco.cash);
    }
    if (this.els.foodDisplay) {
      this.els.foodDisplay.textContent = formatCompact(eco.food);
    }
    if (this.els.powerDisplay) {
      this.els.powerDisplay.textContent = formatCompact(eco.power);
    }
    if (this.els.gemsDisplay) {
      this.els.gemsDisplay.textContent = formatCompact(eco.gems || 0);
    }
    // 🛡️ لم يكن للاعب أي مكان دائم لمعرفة رصيد المطارق/المخطوطات/الآثار/
    // جوهرة الصحراء — تُنفَق فعلياً في تكاليف الترقية والتصنيع ورفع نجوم
    // الأسلحة، لكنها كانت غائبة تماماً خارج شاشات محددة (السوق مثلاً).
    if (this.els.hammersDisplay) {
      this.els.hammersDisplay.textContent = formatCompact(eco.hammers || 0);
    }
    if (this.els.scrollsDisplay) {
      this.els.scrollsDisplay.textContent = formatCompact(eco.scrolls || 0);
    }
    if (this.els.artifactsDisplay) {
      this.els.artifactsDisplay.textContent = formatCompact(eco.artifacts || 0);
    }
    if (this.els.desertGemDisplay) {
      this.els.desertGemDisplay.textContent = formatCompact(eco.desertGem || 0);
    }
    this._checkNearOasis?.();
    // 🏜️ شريطا العطش/الحرارة — يظهران فقط أثناء وجود اللاعب على الخريطة (خارج الواحة)
    const onMap = !!(this.world && this.world.running);
    if (this.els.topThirst) {
      this.els.topThirst.classList.toggle("hidden", !onMap);
      this.els.topThirst.classList.toggle("low-warning", onMap && eco.thirst < 20);
    }
    if (this.els.topHeat) {
      this.els.topHeat.classList.toggle("hidden", !onMap);
    }
    if (this.els.thirstDisplay) {
      this.els.thirstDisplay.textContent = Math.round(eco.thirst);
    }
    if (this.els.heatDisplay) {
      this.els.heatDisplay.textContent = Math.round(eco.heat);
    }
    if (this.els.levelLabel) {
      this.els.levelLabel.textContent = `Lv.${eco.level}`;
    }
    if (this.els.levelFill) {
      const pct = eco.xpToNext > 0 ? Math.min(100, (eco.xp / eco.xpToNext) * 100) : 0;
      this.els.levelFill.style.width = pct + "%";
    }
    if (this.els.levelAmount) {
      this.els.levelAmount.textContent = `${eco.xp}/${eco.xpToNext}`;
    }
    this.updateNotifBadges();
  }

  updateQuickUpgrades() {
    if (!this.upgradeTree) return;
    const paths = [
      { id: 'army', icon: '⚔️', label: 'الجيش' },
      { id: 'knowledge', icon: '📜', label: 'المعرفة' },
      { id: 'defense', icon: '🛡️', label: 'الدفاع' },
      { id: 'trade', icon: '🐪', label: 'التجارة' },
    ];
    for (const p of paths) {
      const levelEl = document.getElementById(`qu-level-${p.id}`);
      const fillEl = document.getElementById(`qu-fill-${p.id}`);
      const costEl = document.getElementById(`qu-cost-${p.id}`);
      if (levelEl) {
        const lvl = this.upgradeTree.getLevel(p.id);
        levelEl.textContent = `Lv.${lvl}`;
      }
      if (fillEl) {
        const maxLevel = this.upgradeTree.getMaxLevel(p.id) || 5;
        const lvl = this.upgradeTree.getLevel(p.id);
        fillEl.style.width = `${Math.min(100, (lvl / maxLevel) * 100)}%`;
      }
      // 🛡️ الزر كان يعرض "ترقية" فقط بلا أي تكلفة — اللاعب لا يعرف كم يحتاج
      // من ذهب قبل الضغط، بعكس شاشة تفاصيل الترقية الكاملة لنفس النظام التي
      // تعرض التكلفة بوضوح. الآن يعرض التكلفة الحقيقية (getCurrentCost) أو
      // "أقصى مستوى" عند الاكتمال.
      if (costEl) {
        const cost = this.upgradeTree.getCurrentCost(p.id);
        costEl.textContent = Number.isFinite(cost) ? `🪙 ${formatNumber(cost)}` : '⭐ أقصى';
      }
    }
    if (!this._quBound) {
      this._quBound = true;
      document.querySelectorAll('.qu-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.qu;
          if (!id) return;
          const prevLvl = this.upgradeTree.getLevel(id);
          const cost = this.upgradeTree.getCurrentCost(id);
          if (this.upgradeTree.upgrade(id)) {
            if (window._dkServerActions?.syncUpgradeTree) {
              window._dkServerActions.syncUpgradeTree(id, prevLvl, cost, () => this.updateTopBar());
            }
            this.updateTopBar();
            this.showNotification(`⬆️ تمت ترقية ${paths.find(p => p.id === id)?.label || id}!`);
          } else {
            // 🛡️ كان الفشل هنا بلا أي إشعار مرئي — أكثر الأزرار استخداماً في
            // اللعب اليومي يبدو معطوباً/بلا استجابة عند نفاد الذهب.
            const lvl = this.upgradeTree.getLevel(id);
            const maxLevel = this.upgradeTree.getMaxLevel(id) || 0;
            const label = paths.find(p => p.id === id)?.label || id;
            if (lvl >= maxLevel) {
              this.showNotification(`⭐ ${label} بلغ أقصى مستوى بالفعل`);
            } else {
              this.showNotification('❌ ذهب غير كافٍ للترقية');
            }
          }
        });
      });
    }
  }

  updateNotifBadges() {
    if (this.achievements) {
      const unclaimed = this.achievements.getAll().filter(a => a.completed && !a.claimed).length;
      const badge = document.getElementById('badge-achievements');
      if (badge) badge.classList.toggle('hidden', unclaimed === 0);
    }
    if (this.dailyLogin) {
      const state = this.dailyLogin.getState();
      const canClaim = state?.canClaim ?? false;
      const badge = document.getElementById('badge-daily');
      if (badge) badge.classList.toggle('hidden', !canClaim);
    }
    if (this.events) {
      const hasActive = this.events.getActiveEvents().length > 0;
      const badge = document.getElementById('badge-events');
      if (badge) badge.classList.toggle('hidden', !hasActive);
    }
    if (this.prestige) {
      const canPrestige = this.prestige.getState().canPrestige;
      const badge = document.getElementById('badge-prestige');
      if (badge) badge.classList.toggle('hidden', !canPrestige);
    }
    if (this.inventory) {
      const items = this.inventory.getState().items;
      const usableCount = ['heal_potion','xp_scroll','arena_ticket','fire_sword','desert_shield','power_helmet','power_gem','tower_blueprint']
        .filter(id => (items[id] || 0) > 0).length;
      const badge = document.getElementById('badge-inventory');
      if (badge) badge.classList.toggle('hidden', usableCount === 0);
    }
  }

  startTopBarLoop() {
    if (this._topBarInterval) clearInterval(this._topBarInterval);
    if (this._buildingTimerInterval) clearInterval(this._buildingTimerInterval);
    if (this._questRefreshTimer) clearInterval(this._questRefreshTimer);
    this._topBarInterval = setInterval(() => this.updateTopBar(), 1000); // كل ثانية بدلاً من 500ms لتقليل الحمل
    this.startBuildingTimerLoop();
    if (this.oasisManager) {
      this.oasisManager._onOasesChanged = () => {
        if (this.currentScreen === "territories") this.renderTerritories();
        if (this.currentScreen === "promotion") this.renderPromotion();
        this.updateTopBar();
      };
    }
    if (this.upgradeTree) {
      this.upgradeTree._onChanged = () => this.updateTopBar();
    }
    if (this.allianceManager) {
      this.allianceManager._onChanged = () => {
        if (this.currentScreen === "alliance") this.renderAlliance();
        this.updateTopBar();
      };
    }
    if (this.events) {
      this.events._onEventStart = (e) => {
        this.showNotification(`🎊 ${e.title} بدأ! ${e.desc}`);
        if (this.currentScreen === "events_panel") this.renderEvents();
        this.updateTopBar();
      };
      this.events._onEventEnd = () => {
        if (this.currentScreen === "events_panel") this.renderEvents();
        this.updateTopBar();
      };
    }
    // تحديث تلقائي لشاشة المهام كل 3 ثوانٍ أثناء عرضها
    this._questRefreshTimer = setInterval(() => {
      if (this.currentScreen === "quests" && this.quests) {
        this.renderQuests();
      }
    }, 3000);
    if (!this._chatBound) {
      this._chatBound = true;
      const chatOverlay = document.getElementById("chat-overlay");
      if (chatOverlay) {
        chatOverlay.addEventListener("click", () => {
          const chatPanel = document.getElementById("chat-panel");
          if (chatPanel) {
            chatPanel.classList.toggle("hidden");
          }
        });
      }
      const minimizeBtn = document.getElementById("chat-minimize-btn");
      if (minimizeBtn) {
        minimizeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const chatPanel = document.getElementById("chat-panel");
          if (chatPanel) {
            chatPanel.classList.add("hidden");
          }
        });
      }
    }
  }

  exitWorldMap() {
    const topBar = document.getElementById("top-bar");
    const bottomBar = document.getElementById("bottom-bar");
    const subBar = document.getElementById("sub-bar");
    const content = document.getElementById("screen-content");
    const worldButtons = document.getElementById("world-buttons");
    const quickPanel = document.getElementById("quick-panel");
    if (topBar) topBar.style.display = "";
    if (subBar) subBar.style.display = "";
    if (quickPanel) quickPanel.style.display = "";
    if (bottomBar) bottomBar.style.display = "";
    if (content) content.style.display = "";
    if (worldButtons) worldButtons.classList.add("hidden");
    if (this._playerPanel) this._playerPanel.classList.add("hidden");
    if (this._chatPanel) this._chatPanel.classList.add("hidden");
    if (this.currentScreen) this.showScreen(this.currentScreen);
    // 🚪 الرجوع من الخريطة: الباب ينفتح على القرية (بلا لوحة)
    if (this.world?._exitFromMap) playGateReveal({ hold: 280 });
  }

  setShopBuyCallback(fn) {
    this._shopBuy = fn;
    window.shopBuy = fn;
  }

  _scheduleSave() {
    if (this._onSave) this._onSave();
  }

  renderMiniMap() {
    const canvas = document.getElementById("mini-map");
    if (!canvas) return;
    const w = this.world;
    if (!w || w.settings?.minimap === false || !w.running || !w.leader) {
      canvas.classList.add("hidden");
      return;
    }
    canvas.classList.remove("hidden");
    const ctx = canvas.getContext("2d");
    const W = w.W || 2400;
    const H = w.H || 2400;
    const scaleX = 180 / W;
    const scaleY = 180 / H;

    ctx.clearRect(0, 0, 180, 180);

    // 🏜️ خلفية بتدرّج صحراوي بدل لون مسطّح — وضوح ودقة بصرية أعلى
    if (!this._mmBgGradient) {
      const g = ctx.createRadialGradient(90, 90, 10, 90, 90, 130);
      g.addColorStop(0, "rgba(224,196,150,0.35)");
      g.addColorStop(1, "rgba(160,120,80,0.35)");
      this._mmBgGradient = g;
    }
    ctx.fillStyle = this._mmBgGradient;
    ctx.fillRect(0, 0, 180, 180);

    // 🎁 صناديق الكنز
    if (w.treasureChests) {
      for (const c of w.treasureChests) {
        if (c.opened) continue;
        ctx.fillStyle = "#FFD700";
        ctx.strokeStyle = "rgba(0,0,0,0.5)";
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.arc(c.x * scaleX, c.y * scaleY, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // 👹 الوحوش الأحياء
    if (w.monsters) {
      for (const m of w.monsters) {
        if (!m.alive || m.isCaravanGuard) continue;
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(m.x * scaleX - 1.5, m.y * scaleY - 1.5, 3, 3);
      }
    }

    // 🐫 القافلة — نفس منطق حساب مركز حراس القافلة الأحياء المستخدم على
    // الخريطة الرئيسية (_drawEntitiesSorted)، لكن هنا كانت غائبة تماماً عن
    // الخريطة المصغرة رغم ظهور كل كائن آخر عليها — أبرزناها بحلقة ذهبية
    // نابضة مميزة لتُكتشف بسهولة من أول نظرة.
    if (w.monsters) {
      let gx = 0, gy = 0, gCount = 0;
      for (const m of w.monsters) {
        if (!m.alive || !m.isCaravanGuard) continue;
        gx += m.x; gy += m.y; gCount++;
      }
      if (gCount > 0) {
        const cx = (gx / gCount) * scaleX;
        const cy = (gy / gCount) * scaleY;
        const pulse = 1 + Math.sin(Date.now() * 0.006) * 0.35;
        ctx.strokeStyle = "#FFD700";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(cx, cy, 5 * pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = "#F5DEB3";
        ctx.beginPath();
        ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 👥 اللاعبون الآخرون
    if (w.otherPlayers) {
      for (const [, p] of w.otherPlayers) {
        ctx.fillStyle = p.color || "#3b82f6";
        ctx.strokeStyle = "rgba(255,255,255,0.6)";
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.arc(p.x * scaleX, p.y * scaleY, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // ⭐ القائد (اللاعب نفسه)
    ctx.fillStyle = "#ffd700";
    ctx.shadowColor = "#ffd700";
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.arc(w.leader.x * scaleX, w.leader.y * scaleY, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(0,0,0,0.6)";
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // 🚪 بوابات الخروج ونقاط التسليم (الكهف / الاستخراج)
    // (كان يقرأ w._caveExit غير الموجود، فلم تظهر البوابة على الخريطة المصغّرة أبدًا)
    const caveExit = w._activeMode?.modeName === "cave" ? w._activeMode._caveExit : null;
    if (caveExit) {
      const m = w._activeMode;
      const open = m._rareItemsCollected > 0 || m._caveVictoryAchieved;
      const ex = caveExit.x * scaleX;
      const ey = caveExit.y * scaleY;
      ctx.fillStyle = open ? "#ffd75a" : "#9a8f86";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(ex - 5, ey + 4);
      ctx.lineTo(ex - 5, ey - 2);
      ctx.arc(ex, ey - 2, 5, Math.PI, 0);
      ctx.lineTo(ex + 5, ey + 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (w._activeMode && w._activeMode._depositZone) {
      const z = w._activeMode._depositZone;
      ctx.fillStyle = "#27ae60";
      ctx.strokeStyle = "#FFD700";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(z.x * scaleX, z.y * scaleY, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // 🖼️ نافذة الكاميرا الحالية
    const cam = w.engine?.camera;
    if (cam) {
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 1;
      ctx.strokeRect(cam.x * scaleX, cam.y * scaleY, cam.w * scaleX, cam.h * scaleY);
    }

    // رسم الإطار
    ctx.strokeStyle = "rgba(255,215,0,0.5)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0, 0, 180, 180);
  }

  startMiniMapLoop() {
    this._mmInterval = setInterval(() => this.renderMiniMap(), 250);
    this.renderMiniMap();
    // Click-to-navigate على الخريطة المصغرة
    const canvas = document.getElementById("mini-map");
    if (canvas) {
      canvas.addEventListener("click", (e) => {
        if (!this.world) return;
        const rect = canvas.getBoundingClientRect();
        const xRatio = (e.clientX - rect.left) / rect.width;
        const yRatio = (e.clientY - rect.top) / rect.height;
        const W = this.world.W || 2400;
        const H = this.world.H || 2400;
        this.world.movePlayerTo(Math.floor(xRatio * W), Math.floor(yRatio * H));
      });
    }
  }

  _renderReputationBonuses() {
    const rep = this.reputation;
    if (!rep) return '';
    const t = rep.tradeModifier;
    const r = rep.raidDamageBonus;
    const i = rep.incomeBonus;
    return `
      <div style="display:flex;gap:6px;margin-top:6px;flex-wrap:wrap">
        <span style="font-size:0.55rem;background:var(--bg-input);padding:2px 8px;border-radius:6px">🏪 تجارة ×${t.toFixed(2)}</span>
        ${r ? `<span style="font-size:0.55rem;background:var(--bg-input);padding:2px 8px;border-radius:6px">⚔️ غارات +${r}%</span>` : ''}
        ${i ? `<span style="font-size:0.55rem;background:var(--bg-input);padding:2px 8px;border-radius:6px">💵 دخل +${i.toFixed(1)}%</span>` : ''}
      </div>
    `;
  }

  stopMiniMapLoop() {
    if (this._mmInterval) { clearInterval(this._mmInterval); this._mmInterval = null; }
  }
}

injectPromotionMethods(GameUI);
injectGameplayMethods(GameUI);
injectMarketMethods(GameUI);
injectShopMethods(GameUI);
injectInvestMethods(GameUI);
// 🏛️ طبقة واجهات ملك الصحراء الكبرى — تُحقن أخيراً فتفوز في ترتيب prototype
injectDesertKingdomUI(GameUI);
injectJuice(GameUI);
injectProgressionGuideMethods(GameUI);
injectKingdomScreens(GameUI);

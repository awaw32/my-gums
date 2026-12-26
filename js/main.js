import { RetentionUI } from "./ui/retention-ui.js";
import { MailboxUI } from "./ui/mailbox-ui.js";
import { ArenaUI } from "./ui/arena-ui.js";
import { RallyUI } from "./ui/rally-ui.js";
import { HelpUI } from "./ui/help-ui.js";
import { NewbieUI } from "./ui/newbie-ui.js";
import { WeeklyEventUI } from "./ui/weekly-event-ui.js";
import { installI18n, getLang, setLang } from "./i18n.js";
import { iconsUnlockedAt } from "./ui/desert-kingdom-ui.js";
import { GameEconomy, getXpForLevel } from "./economy.js";
import { GameVillage } from "./village.js";
import { GameArmy, sanitizeFormation } from "./army.js";
import { GameUI } from "./ui.js";
import { WorldMap } from "./world.js";
import { spawnLevelUp, spawnGoldBurst, spawnXpGain } from "./particles.js";
import { applyPerf, watchFrameRate } from "./perf-mode.js";
import { captureInviteFromUrl, pendingInvite, clearInvite } from "./share.js";
import { celebrate } from "./celebrations.js";
import { AssetManager } from "./asset-manager.js";
import { AudioManager } from "./audio.js";
import { saveGame, loadGame, persistGameSession, isReturningPlayer } from "./save.js";
import { QuestManager } from "./quests.js";
import { OasisManager } from "./oasis-manager.js";
import { UpgradeTree } from "./upgrade-tree.js";
import { AllianceManager } from "./alliance-manager.js";
import { WarManager } from "./war-manager.js";
import { NotificationManager } from "./notification-manager.js";
import { AchievementManager } from "./achievements.js";
import { DailyLoginManager } from "./daily-login.js";
import { heroPveDamage, heroBuffMult } from "./damage.js";
import { PrestigeManager } from "./prestige.js";
import { InventoryManager, ITEM_DEFS } from "./inventory.js";
import { DroppedItemsManager } from "./dropped-items.js";
import { EventManager } from "./events.js";
import { TutorialManager } from "./tutorial.js";
import { brHeadcount } from "./world-br.js";
import { GameStore } from "./game-store.js";
import { NetworkSync } from "./network-sync.js";
import { ResearchTree } from "./research-tree.js";
import { GameHero } from "./hero.js";
import { StoryManager } from "./story-manager.js";
import { LoadoutManager } from "./loadout-manager.js";
import { TradeMarket } from "./trade-market.js";
import { ReputationManager } from "./reputation-manager.js";
import { errorLogger } from "./error-logger.js";
import { networkManager } from "./network-manager.js";
import { installEmojiIcons } from "./ui/emoji-icons.js";
import { installNeedResHandler } from "./ui/resource-sources.js";
import { initPwaInstall } from "./pwa-install.js";
if (typeof window !== "undefined") window._networkManager = networkManager;
installI18n();
initPwaInstall();
import { computePowerRaw, computePowerBreakdown } from "./power-score.js";
import { formatNumber, POWER_SCALE_K } from "./economy.js";
import { computeKillXp } from "./progression.js";
import { KingdomBuildings, KINGDOM_BUILDING_DEFS } from "./kingdom-buildings.js";
import { Investments } from "./investments.js";
import { rollHuntLoot, applyLootToEconomy } from "./loot.js";
import { VoiceChat } from "./voice-chat.js";
import { mountVoiceUI, voiceLobbyKey } from "./ui/voice-ui.js";
import { VillageSync } from "./village-sync.js";
import { reportLoginSeen } from "./onboarding-report.js";
import { syncVitals, canHeal, healHero, healAmount, healRefusal, starve, HERO_HEAL_RATIO } from "./vitals.js";

const API_BASE = ""; // سيرفر اللعبة يخدم الـ API والواجهة من نفس المنفذ

function sanitizeUsername(name) {
  return name.replace(/[^\w\s\u0600-\u06FF-]/g, '').trim().slice(0, 20) || 'بطل الصحراء';
}

function sanitizePassword(pw) {
  return typeof pw === 'string' ? pw.slice(0, 128) : '';
}

// ═══════════════════════════════════════════════════════════════════
//  🛡️ نظام تسجيل الدخول الجديد (2026-07-13)
//  - يدعم التوافق العكسي للحسابات القديمة (بدون كلمة مرور)
//  - الحسابات الجديدة تتطلب كلمة مرور (4 أحرف كحد أدنى)
//  - التوكنات محمية: Access Token في الذاكرة فقط + Refresh Token داخل HttpOnly Cookie
// ═══════════════════════════════════════════════════════════════════
async function tryLogin(username, password, isGuest = false, mode = null) {
  try {
    const payload = { username, password, isGuest };
    // 👥 رابط دعوة صديق (يُستخدم عند إنشاء الحساب فقط)
    const invite = pendingInvite();
    if (invite) payload.invite = invite;
    // mode: "login" | "register" — يمنع إنشاء حساب صامت عند خطأ إملائي في الاسم
    if (mode) payload.mode = mode;
    const data = await networkManager.post('/api/auth/login', payload, { timeout: 8000 });
    networkManager.setAccessToken(data.token);
    localStorage.removeItem("player_token");
    if (data.isNew) clearInvite();
    return { ok: true, isNew: !!data.isNew, username: data.username };
  } catch (err) {
    if (err?.name === 'AbortError') return { ok: false, error: 'تعذر الاتصال بالخادم', status: 0 };
    return { ok: false, error: err?.message || 'خطأ في الشبكة', status: err?.status || 0 };
  }
}

async function getOrPromptUsername() {
  captureInviteFromUrl();
  localStorage.removeItem("player_token");
  window.dkLogout = async () => {
    try { await networkManager.post('/api/auth/logout', {}, { timeout: 4000 }); } catch { /* ignore */ }
    networkManager.clearAccessToken();
    localStorage.removeItem("player_token");
    localStorage.removeItem("player_username");
    window.location.reload();
  };

  // ── محاولة الدخول التلقائي عبر HttpOnly Refresh Cookie (بلا أي توكن في localStorage) ──
  const savedUser = localStorage.getItem("player_username");

  if (savedUser && savedUser.trim()) {
    const name = sanitizeUsername(savedUser.trim());
    if (await networkManager._tryRefreshToken()) {
      try {
        const verifyAfter = await networkManager.get('/api/auth/verify', { timeout: 6000 });
        if (verifyAfter?.valid && verifyAfter.username === name) {
          return name;
        }
      } catch { /* fallback failed */ }
    }
    networkManager.clearAccessToken();
  }

  // ── إظهار واجهة تسجيل الدخول ──
  window.__dkAwaitingLogin = true; // يمنع مؤقت الـ20 ثانية من إعلان فشل وهمي
  const loadingPctEl = document.getElementById("loading-pct");
  if (loadingPctEl) loadingPctEl.textContent = "👤 تسجيل الدخول";

  const overlay = document.createElement("div");
  overlay.id = "name-overlay";
  overlay.innerHTML = `
    <div class="login-poster" aria-hidden="true"></div>
    <div class="name-overlay-content login-card">
      <button type="button" id="lang-btn" class="login-lang" data-no-tr>${getLang() === "en" ? "🌐 العربية" : "🌐 English"}</button>
      <h1 class="sr-only">ملك الصحراء</h1>
      <p class="name-overlay-sub login-sub" id="login-subtitle">ادخل مملكتك وابدأ الغزو</p>
      <form id="login-form" class="login-form" onsubmit="event.preventDefault();" autocomplete="on">
      <label class="login-field"><span class="login-field-ic" aria-hidden="true">👤</span>
        <input type="text" id="name-input" class="name-input" placeholder="اسم المستخدم" maxlength="20" dir="auto" autocomplete="username" autofocus /></label>
      <label class="login-field"><span class="login-field-ic" aria-hidden="true">🔒</span>
        <input type="password" id="password-input" class="name-input" placeholder="كلمة المرور (4 أحرف على الأقل)" maxlength="128" dir="auto" autocomplete="current-password" /></label>
      </form>
      <div id="login-error" class="login-error-msg"></div>
      <button id="login-btn" class="name-submit-btn login-primary">⚔️ دخول المملكة</button>
      <div class="login-row">
        <button id="register-btn" class="name-submit-btn login-secondary">✨ حساب جديد</button>
        <button id="guest-btn" class="name-submit-btn login-guest">🎭 العب كضيف</button>
      </div>
      <p class="login-note">الحسابات القديمة: أدخل كلمة مرور جديدة لترقية حسابك</p>
      <p class="login-note">
        بمتابعتك أنت توافق على
        <a href="/terms.html" target="_blank" rel="noopener">شروط الاستخدام</a>
        و
        <a href="/privacy.html" target="_blank" rel="noopener">سياسة الخصوصية</a>
      </p>
    </div>
  `;
  document.body.appendChild(overlay);
  if (!savedUser) reportLoginSeen();

  const nameInput = overlay.querySelector("#name-input");
  const passInput = overlay.querySelector("#password-input");
  const loginBtn = overlay.querySelector("#login-btn");
  const registerBtn = overlay.querySelector("#register-btn");
  const guestBtn = overlay.querySelector("#guest-btn");
  overlay.querySelector("#lang-btn")?.addEventListener("click", () => setLang(getLang() === "en" ? "ar" : "en"));
  const errorEl = overlay.querySelector("#login-error");

  // تعبئة اسم المستخدم المحفوظ إن وجد
  if (savedUser) nameInput.value = savedUser;

  const showError = (msg) => {
    errorEl.textContent = msg || '';
  };

  /** رسالة مفهومة بدل «HTTP 429» عند كثرة المحاولات أو تعطل الخادم */
  const failText = (result, dflt) => {
    if (result.status === 429) return "⏳ محاولات كثيرة، انتظر دقيقة ثم حاول مجددًا";
    if (result.status >= 500) return "🛠️ الخادم مشغول الآن، حاول بعد قليل";
    return "❌ " + (result.error && !/^HTTP \d/.test(result.error) ? result.error : dflt);
  };

  const doLogin = async (isRegister) => {
    const name = sanitizeUsername(nameInput.value);
    const pass = sanitizePassword(passInput.value);

    if (!name || name.length < 2) {
      showError('الاسم يجب أن يكون حرفين على الأقل');
      return;
    }

    if (isRegister && (!pass || pass.length < 4)) {
      showError('كلمة المرور يجب أن تكون 4 أحرف على الأقل');
      return;
    }

    if (!isRegister && !pass) {
      showError('الرجاء إدخال كلمة المرور');
      return;
    }

    showError('⏳ جاري الاتصال...');

    const result = await tryLogin(name, pass, false, isRegister ? "register" : "login");

    if (result.ok) {
      localStorage.setItem("player_username", name);
      overlay.remove();
      return name;
    }

    // معالجة الأخطاء
    if (result.status === 409) {
      showError('⚠️ هذا الاسم مستخدم بالفعل — جرّب اسماً آخر، أو اضغط «دخول المملكة»');
    } else if (result.status === 404) {
      showError('⚠️ لا يوجد حساب بهذا الاسم — اضغط «حساب جديد» لإنشائه');
    } else if (result.status === 401) {
      showError('❌ ' + (result.error || 'كلمة المرور خاطئة'));
    } else if (result.status === 400) {
      showError('⚠️ ' + (result.error || 'بيانات غير صحيحة'));
    } else if (result.status === 0) {
      showError('🌐 لا يمكن الاتصال بالخادم');
    } else {
      showError(failText(result, 'حدث خطأ'));
    }

    return null; // فشل
  };

  const doGuestLogin = async () => {
    showError('⏳ جاري إنشاء حساب ضيف...');
    const randomSuffix = () => Math.random().toString(36).slice(2, 8);
    for (let attempt = 0; attempt < 3; attempt++) {
      const name = sanitizeUsername(`ضيف_${randomSuffix()}`);
      const pass = randomSuffix() + randomSuffix();
      const result = await tryLogin(name, pass, true);
      if (result.ok) {
        localStorage.setItem("player_username", name);
        overlay.remove();
        return name;
      }
      // تصادم نادر في اسم المستخدم (401) → إعادة المحاولة باسم عشوائي جديد
      if (result.status !== 401) {
        showError(failText(result, 'تعذر إنشاء حساب الضيف'));
        return null;
      }
    }
    showError('❌ تعذر إنشاء حساب الضيف، حاول مجدداً');
    return null;
  };

  return new Promise(resolve => {
    loginBtn.onclick = async () => {
      const name = await doLogin(false);
      if (name) resolve(name);
    };
    registerBtn.onclick = async () => {
      const name = await doLogin(true);
      if (name) resolve(name);
    };
    guestBtn.onclick = async () => {
      const name = await doGuestLogin();
      if (name) resolve(name);
    };
    const handleKey = (e) => {
      if (e.key === "Enter") {
        // إذا كان حقل كلمة المرور فيه نص → تسجيل دخول
        // وإلا → إذا حقل الاسم فقط، ركز على كلمة المرور
        if (passInput.value) {
          loginBtn.click();
        } else {
          passInput.focus();
        }
      }
    };
    nameInput.onkeydown = handleKey;
    passInput.onkeydown = handleKey;
    setTimeout(() => nameInput?.focus(), 200);
  });
}

async function loadFromDatabase(economy, army, village, username) {
  let data;
  try {
    data = await networkManager.loadFromDatabase(username);
  } catch (err) {
    // 🔒 لا دخول بكلمة مرور فارغة بعد الآن (كان مدخلًا لسرقة الحسابات القديمة)
    if (err?.status === 401 || err?.status === 403) networkManager.clearAccessToken();
  }
  if (!data) return;
  window._playerSaveVersion = data.saveVersion || 0;
  window._needsPassword = !!data.needsPassword;
  window._invites = data.invites && typeof data.invites === "object" ? data.invites : { n: 0, rewarded: 0 };
  const srvNum = (v, dflt = 0) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : dflt; };
  try {
    if (data && data.cash !== undefined) {
      // 🛡️ الخادم هو المرجع: أخذ الأكبر كان يعيد محليًا ما أُنفق أو خُسر على الخادم
      economy.cash = srvNum(data.cash);
      economy.gems = srvNum(data.gems);
      economy.gold = srvNum(data.gold);
      economy.hammers = srvNum(data.hammers);
      economy.scrolls = srvNum(data.scrolls);
      economy.resources.food = srvNum(data.food, 50);
      economy.resources.artifacts = srvNum(data.artifacts, 0);
      economy.resources.desertGem = srvNum(data.desertGem, 0);
      economy.resources.water = srvNum(data.water, 0);
      economy.resources.salt = srvNum(data.salt, 0);
      economy.resources.leather = srvNum(data.leather, 0);
      economy.resources.copper = srvNum(data.copper, 0);
      economy.resources.herbs = srvNum(data.herbs, 0);
      if (data.lastFoodDecayCheck) economy.lastFoodDecayCheck = data.lastFoodDecayCheck;
      economy.level = data.level || 1;
      economy.xp = data.xp || 0;
      economy.xpToNext = getXpForLevel(economy.level);
      if (data.villageLevels && typeof data.villageLevels === 'object') {
        village.villageLevels = data.villageLevels;
      }
      if (data.completedVillages && Array.isArray(data.completedVillages)) {
        village.completedVillages = data.completedVillages;
      }
      if (data.currentVillageId && data.currentVillageId !== village.currentVillageId) {
        village.initVillage(data.currentVillageId);
      }
      if (data.landsState && typeof data.landsState === 'object') {
        window._loadedLandsState = data.landsState;
        for (const [bid, st] of Object.entries(data.landsState)) {
          const vb = village.buildings.find(b => b.id === bid);
          if (vb && st) {
            if (st.state === 'built' || (st.level && st.level >= 1)) {
              vb.state = 'ready';
              vb.level = st.level || 1;
            } else if (st.state === 'building') {
              vb.state = 'building';
            }
          }
        }
        village.snapshotVillageLevels();
      }
      army.unitLevel = data.unitLevel || 1;
      army.trainingLevel = data.trainingLevel || 1;
      army.formation = sanitizeFormation(data.armyFormation, army.unitLevel);
      economy.buildings = data.buildings || {};
      economy.research = data.research || {};
      if (data.weapons && Array.isArray(data.weapons)) {
        for (const wd of data.weapons) {
          const w = army.weapons.find(ww => ww.id === wd.id);
          if (w) {
            w.level = wd.level || 0;
            w.upgradeLevel = wd.upgradeLevel ?? (wd.level > 0 ? wd.level * 8 : 0);
            w.owned = w.upgradeLevel > 0; // ✅ استعادة حالة التملك من السيرفر
            if (wd.starLevel) w.starLevel = wd.starLevel;
            if (wd.gemLevel) w.gemLevel = wd.gemLevel;
          }
        }
      }
      window._loadedLandsState = data.landsState || null;
      // تخزين مؤقت لبيانات التحالف والترقيات والواحات لاستخدامها لاحقاً
      window._loadedAllianceLevel = data.allianceLevel ?? 0;
      window._loadedUpgrades = data.upgrades || {};
      window._loadedResearch = data.researchTree || null;
      window._loadedOases = data.oases || [];
      window._loadedAchievements = data.achievements || null;
      window._loadedQuests = data.allianceMissions || null;
      window._loadedDailyLogin = data.dailyLogin || null;
      window._loadedPrestige = data.prestigeLevel ?? 0;
      window._loadedIsNewPlayer = data.isNewPlayer !== false;
      window._loadedCosmetics = data.cosmetics || null;
      window._loadedInventory = data.inventory || null;
      window._loadedLoadout = data.loadout || null;
      window._loadedMarket = data.market || null;
      window._loadedReputation = data.reputation || null;
      window._loadedEvents = data.events || null;
      window._loadedInvestments = data.investments || null;
      window._loadedTutorial = data.tutorial || null;
      window._loadedStory = data.story || null;
      window._loadedEquippedWeapon = data.equippedWeapon || '';
      window._loadedHeroId = typeof data.heroId === 'string' ? data.heroId : '';
      window._brWins = data.brWins ?? 0;
      window._brKills = data.brKills ?? 0;
      window._loadedHero = data.hero || null;
      // multiplier المحفوظ هو عقوبة PvP (min(1, pvpPenalty)) وليس مضاعف الدخل:
      // تحميله في مضاعف الدخل كان يخفض دخل الخاسر بعد إعادة الدخول
      if (Number(data.multiplier) > 0) economy.pvpPenalty = Math.max(0.3, Math.min(1, Number(data.multiplier)));
      if (data.knowledgeLevel) economy.knowledgeLevel = data.knowledgeLevel;
      if (data.knowledgeType) economy.knowledgeType = data.knowledgeType;
      if (data.armyYardLevel) economy.armyYardLevel = data.armyYardLevel;
      if (data.completedVillages) village.completedVillages = data.completedVillages;
      if (data.currentChapter) village.currentChapter = data.currentChapter;
      if (data.x_position != null && data.y_position != null) {
        window._loadedPosition = { x: data.x_position, y: data.y_position };
      }
      if (import.meta.env?.DEV) { console.log("✅ [API] تم استعادة بياناتك من قاعدة البيانات!"); }
    }
  } catch (err) {
    errorLogger.logWarning("loadFromDatabase", "لم يتم العثور على بيانات سابقة، سنبدأ من الصفر", { error: err.message });
  }
}

function showLoadingError() {
  const loadingPct = document.getElementById("loading-pct");
  const loadingError = document.getElementById("loading-error");
  if (loadingPct) loadingPct.textContent = "";
  stopLoadingTips();
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const t = document.getElementById("loading-error-title");
    const d = document.getElementById("loading-error-desc");
    if (t) t.textContent = "📡 لا يوجد اتصال بالإنترنت";
    if (d) d.textContent = "تأكد من الشبكة ثم اضغط «حاول مجددًا». تقدّمك محفوظ على الخادم.";
  }
  if (loadingError) loadingError.classList.remove("hidden");
}

// 💡 نصائح شاشة التحميل: تتبدل كل 3.5 ثانية
const LOADING_TIPS = [
  "💡 كل مبنى في قريتك يحرسه وحش: ارفع قوتك ثم اهزمه لتبني",
  "💡 القوة تأتي من الجيش والأسلحة والمعرفة والبطل معًا",
  "💡 ادخل يوميًا: مكافأة اليوم السابع صندوق أسطوري",
  "💡 الواحات تعطيك ذهبًا كل 15 ثانية ما دامت لك",
  "💡 في نمط الاستخراج: اخرج من البوابة لتحفظ غنائمك",
  "💡 القبيلة تساعدك: طلبات المساعدة تسرّع البناء والبحث",
  "💡 ضع كلمة مرور من الإعدادات حتى لا يضيع حسابك",
];
let _tipTimer = null;
function startLoadingTips() {
  const el = document.getElementById("loading-tip");
  if (!el || _tipTimer) return;
  let i = Math.floor(Math.random() * LOADING_TIPS.length);
  el.textContent = LOADING_TIPS[i];
  _tipTimer = setInterval(() => {
    el.classList.add("fade");
    setTimeout(() => {
      i = (i + 1) % LOADING_TIPS.length;
      el.textContent = LOADING_TIPS[i];
      el.classList.remove("fade");
    }, 300);
  }, 3500);
}
function stopLoadingTips() {
  clearInterval(_tipTimer);
  _tipTimer = null;
  const el = document.getElementById("loading-tip");
  if (el) el.textContent = "";
}

async function init() {
  const loadingFill = document.getElementById("loading-progress");
  const loadingPct = document.getElementById("loading-pct");
  const loadingScreen = document.getElementById("loading-screen");
  const appShell = document.getElementById("app-shell");

  function setProgress(pct) {
    if (loadingFill) loadingFill.style.width = pct + "%";
    if (loadingPct) loadingPct.textContent = pct + "%";
  }

  setProgress(10);
  startLoadingTips();
  const PLAYER_USERNAME = await getOrPromptUsername();
  setProgress(15);

  networkManager.apiBase = API_BASE;

  setProgress(20);

  const economy = new GameEconomy();
  const village = new GameVillage(economy);
  const army = new GameArmy(economy);

  // تحميل localStorage أولاً كنسخة احتياطية سريعة
  const { lastSave } = loadGame(economy, village, army);

  // ثم تحميل من قاعدة البيانات (الرسمية) — يلغي بيانات localStorage
  await loadFromDatabase(economy, army, village, PLAYER_USERNAME);

  const hasSavedData = isReturningPlayer(economy, window._loadedIsNewPlayer);
  window._isNewPlayer = window._loadedIsNewPlayer !== false;

  const oasisManager = new OasisManager(economy);
  const upgradeTree = new UpgradeTree(economy);
  upgradeTree.setArmyRef(army);
  const researchTree = new ResearchTree(economy);
  window._researchTree = researchTree;
  const allianceManager = new AllianceManager(economy);
  allianceManager.setMyName(PLAYER_USERNAME);
  // 🛡️ يربط مكافأة دخل مستوى التحالف (incomeMult) فعلياً بدخل القرية/الواحات —
  // كانت محسوبة ومعروضة في الواجهة بلا أي تأثير فعلي على أي دخل حقيقي.
  village.setAllianceManager(allianceManager);
  oasisManager.setAllianceManager(allianceManager);
  const quests = new QuestManager(economy, army, village);
  // 🛡️ ربط تقدّم مهمة "دعم خزينة التحالف" بعدّاد مساهمات حقيقي من الخادم
  // (member.contributionCount)، واستلام مكافأتها عبر رد خادم موثَّق فقط.
  allianceManager._onContributeSuccess = (contributionCount) => {
    quests.updateProgress("alliance_1", contributionCount);
  };
  allianceManager._onClaimMissionResponse = (msg) => quests._handleClaimResponse(msg);
  const world = new WorldMap(economy, PLAYER_USERNAME, API_BASE, army);
  const store = new GameStore();
  const netSync = new NetworkSync(API_BASE, PLAYER_USERNAME);
  researchTree.send = (msg) => netSync.send(msg);
  world.netSync = netSync;
  netSync.world = world;
  window._netSync = netSync; // 🛡️ يتيح زر "إعادة المحاولة" في مؤشر الانقطاع استدعاء retryConnection()
  world.store = store;
  window._storeRef = store;
  allianceManager.netSync = netSync;
  allianceManager.attachToWorld(world);
  // 🌐 اتصال WebSocket الحي يبدأ فور تسجيل الدخول (وليس فقط عند دخول شاشة
  // الخريطة) — يلزم لعمل التحالف/الدردشة فوراً من شاشة القرية أيضاً.
  // startMultiplayerSync() في world.js (تُستدعى لاحقاً عند دخول الخريطة)
  // آمنة الاستدعاء المتكرر (start() تتحقق من this._ws أولاً).
  netSync.start();

  // 🏜️ نظام الحرب القبلي
  const warManager = new WarManager(allianceManager, economy, army, netSync);
  warManager.attachToWorld(world);
  window._warManager = warManager;

  new AssetManager();
  const audio = new AudioManager();
  window._audio = audio;
  // ⚙️ استرجاع إعدادات الصوت المحفوظة (كانت تُحفظ ولا تُقرأ)
  try {
    const saved = JSON.parse(localStorage.getItem('desert_settings') || '{}');
    if (saved && typeof saved === 'object') {
      Object.assign(world.settings, saved);
      if (typeof saved.sfxVolume === 'number') audio.setSfxVolume(saved.sfxVolume);
      if (typeof saved.musicVolume === 'number') audio.setMusicVolume(saved.musicVolume);
      audio.setSfxEnabled(saved.sfx !== false);
      audio.setMusicEnabled(saved.music !== false);
    }
  } catch { /* إعدادات تالفة: نتجاهلها */ }
  // ⚡ وضع الأداء: يُطبَّق قبل أول دخول للخريطة، والتلقائي يراقب سرعة الإطارات
  applyPerf(world.settings.quality);
  watchFrameRate(() => world.engine, {
    onDowngrade: () => world.store?.set?.('notification', { text: '⚡ فعّلنا وضع الأداء الموفّر لتكون اللعبة أنعم على جهازك', t: Date.now() }),
  });
  const hero = new GameHero();
  const achievements = new AchievementManager(economy, netSync);
  window._achievements = achievements; // 🛡️ يتيح توجيه رد الخادم achievement_claim_reward_response إليها
  const dailyLogin = new DailyLoginManager(economy, netSync);
  window._dailyLoginRef = dailyLogin;
  const storyManager = new StoryManager(economy, village, army, allianceManager, hero);
  window._storyManager = storyManager;
  window._army = army;
  window._economy = economy;
  window._world = world;
  window._allianceManager = allianceManager;
  const prestige = new PrestigeManager(economy, village, army, storyManager);
  // 🏜️ برستيج "شيخ حكيم" (مستوى 3+): يفتح فئة البحوث السرية في شجرة المعرفة
  researchTree.prestigeLevel = prestige.level;
  prestige._onPrestige = ((orig) => (level) => {
    if (orig) orig(level);
    researchTree.prestigeLevel = level;
  })(prestige._onPrestige);
  const inventory = new InventoryManager(economy);
  // 🎁 عناصر منحها الخادم (إسقاط وحش أو قتلى الأنماط): نضيفها بالأرقام نفسها
  window._applyServerItems = (items) => {
    if (!items || typeof items !== 'object') return;
    for (const [id, n] of Object.entries(items)) {
      const cnt = Math.max(0, Math.floor(Number(n) || 0));
      if (!cnt || !ITEM_DEFS[id]) continue;
      inventory._addItem(id, cnt);
      ui?.showNotification?.(`🎁 حصلت على ${ITEM_DEFS[id].name}${cnt > 1 ? ` ×${cnt}` : ''}!`);
    }
    audio?.playSound?.('collect');
    markDirty();
  };
  const droppedItems = new DroppedItemsManager();
  window._inventory = inventory;

  // 🧭 خطواتك الأولى — معطّلة بناءً على طلب المستخدم (عدم إظهار بانر «درّب جيشك»)
  const { FirstStepsManager } = await import("./first-steps.js");
  const firstSteps = new FirstStepsManager(economy);
  window._firstSteps = firstSteps;

  // تحديث الإسقاطات من الخادم (لللاعبين الجدد أو إعادة الاتصال)
  world._onWorldDrops = (list) => {
    if (list && list.length > 0) {
      for (const d of list) {
        const dropObj = { id: d.id, x: d.x, y: d.y, name: d.name, icon: d.icon, username: d.username, spawnTime: d._droppedAt || Date.now(), size: 20 };
        droppedItems.add(dropObj);
      }
    }
  };

  // 🎒 نظام الشنطة (Loadout)
  const loadoutManager = new LoadoutManager(economy, inventory, army);
  window._loadoutManager = loadoutManager;
  window._droppedItems = droppedItems;
  const events = new EventManager();
  const tutorial = new TutorialManager();

  // 🏪 سوق الصحراء (Trade Market)
  const tradeMarket = new TradeMarket(economy, inventory, netSync, PLAYER_USERNAME);
  window._tradeMarket = tradeMarket;

  const reputation = new ReputationManager();
  // 🏜️ برستيج "تاجر" (مستوى 2+): خصم إضافي على أسعار السوق فوق تأثير السمعة
  tradeMarket._priceModifier = () => reputation.tradeModifier * prestige.marketPriceModifier;
  window._reputation = reputation;

  setProgress(80);

  // استعادة بيانات التحالف والترقيات والواحات من التخزين المؤقت
  if (window._loadedAllianceLevel !== undefined) allianceManager.loadState(window._loadedAllianceLevel);
  if (window._loadedUpgrades) upgradeTree.loadState(window._loadedUpgrades);
  if (window._loadedResearch) researchTree.loadState(window._loadedResearch);
  if (window._loadedOases) oasisManager.loadState(window._loadedOases);
  if (window._loadedAchievements) achievements.loadState(window._loadedAchievements);
  if (window._loadedQuests) quests.loadState(window._loadedQuests);
  if (window._loadedDailyLogin) dailyLogin.loadState(window._loadedDailyLogin);
  if (window._loadedPrestige !== 0 && window._loadedPrestige !== undefined) prestige.loadState(window._loadedPrestige);
  researchTree.prestigeLevel = prestige.level; // بعد تحميل الحفظ — يضبط فئة البحوث السرية بشكل صحيح
  if (window._loadedInventory) inventory.loadState(window._loadedInventory);
  // 🆕 استعادة بيانات الشنطة من قاعدة البيانات (إذا كانت محفوظة)
  if (window._loadedLoadout) {
    loadoutManager.loadState(window._loadedLoadout);
    delete window._loadedLoadout;
  }
  // 🏪 استعادة بيانات السوق
  if (window._loadedMarket) {
    tradeMarket.loadState(window._loadedMarket);
    delete window._loadedMarket;
  }
  if (window._loadedReputation) {
    reputation.loadState(window._loadedReputation);
    delete window._loadedReputation;
  }
  if (window._loadedEvents) events.loadState(window._loadedEvents);
  // 🔥 حدث الأسبوع — يبدأ تلقائياً (نفس الحدث للجميع، يتغير كل أسبوع)
  let ui = null;
  const newWeeklyEvent = events.ensureWeeklyEvent();
  if (newWeeklyEvent) {
    setTimeout(async () => {
      if (ui) ui.showNotification(`🔥 حدث الأسبوع بدأ: ${newWeeklyEvent.title} — ${newWeeklyEvent.desc}!`);
      const { confettiBurst } = await import("./celebrations.js");
      confettiBurst(16);
    }, 2500);
  }
  if (window._loadedTutorial) tutorial.loadState(window._loadedTutorial);
  if (window._loadedStory) {
    storyManager.loadState(window._loadedStory);
    // storyManager.currentChapter هو المرجع الرسمي
    village.currentChapter = storyManager.currentChapter;
  } else if (village.currentChapter > 1) {
    // توافق عكسي: saves القديمة التي ليس لديها storyManager في DB
    storyManager.currentChapter = village.currentChapter;
  }
  if (window._loadedHero) hero.loadState(window._loadedHero);
  delete window._loadedAllianceLevel;
  delete window._loadedUpgrades;
  delete window._loadedResearch;
  delete window._loadedOases;
  delete window._loadedAchievements;
  delete window._loadedQuests;
  delete window._loadedDailyLogin;
  delete window._loadedPrestige;
  delete window._loadedInventory;
  delete window._loadedEvents;
  delete window._loadedTutorial;
  delete window._loadedStory;
  delete window._loadedHero;

  // 🧍 شخصية البطل المختارة (مستقلة عن السلاح)
  world._heroId = window._loadedHeroId || '';
  delete window._loadedHeroId;
  // 🆕 استعادة السلاح المجهز من قاعدة البيانات
  if (window._loadedEquippedWeapon) {
    world._equippedWeapon = window._loadedEquippedWeapon;
    world.syncWeaponVisuals();
    delete window._loadedEquippedWeapon;
  }
  if (window._loadedLandsState) {
    window._pendingLandsState = window._loadedLandsState;
    delete window._loadedLandsState;
  }

  // 🎁 بونص ترحيبي للاعب الجديد — مقياس اقتصادي متوازن (كان 1000×6: يلغي أول
  // ساعات اللعب، ويجعل المطرقة/الجوهرة/المخطوطة «مجانية» فلا قيمة لها)
  if (!hasSavedData) {
    economy.addRaw("cash", 350);
    // 💎 جواهر الترحيب (20) يمنحها الخادم عند التسجيل — الحفظ لا يرفع الجواهر
    economy.addRaw("gold", 150);
    economy.addRaw("hammers", 3);
    economy.addRaw("scrolls", 3);
    economy.addRaw("food", 150);
    if (import.meta.env?.DEV) { console.log("🎉 [بونص] تم منح الرصيد الترحيبي للاعب الجديد!"); }
    // الحفظ الفوري الشامل يتم عبر markPlayerNotNew() -> saveToDB() أدناه
  } else {
    // حفظ حالة الدخول
    networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}`, {
      last_active: Date.now()
    }, { timeout: 5000, retries: 1 }).catch(() => { });
  }

  // حساب المكافآت غير المتصلة (Offline Rewards) — عبر الخادم لمنع التلاعب والتكرار
  if (lastSave && lastSave > 0) {
    const reqId = `offline_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/claim-offline`, {
      requestId: reqId
    }, { timeout: 5000, retries: 1 }).then((srv) => {
      if (!srv || !srv.claimed) return;
      const villageCash = Number(srv.offlineCash) || 0;
      const oasisGold = Number(srv.offlineGold) || 0;
      const armyFood = Number(srv.offlineFood) || 0;
      const realOfflineSeconds = Number(srv.realOfflineSeconds) || 0;

      if (typeof srv.cash === "number") economy.cash = Math.max(economy.cash, srv.cash);
      if (typeof srv.gold === "number") economy.gold = Math.max(economy.gold, srv.gold);
      if (typeof srv.food === "number") economy.resources.food = Math.max(0, srv.food);
      const offlineMaterials = srv.offlineMaterials && typeof srv.offlineMaterials === "object" ? srv.offlineMaterials : {};
      const materialTotals = srv.materials && typeof srv.materials === "object" ? srv.materials : {};
      for (const [res, total] of Object.entries(materialTotals)) {
        if (typeof total === "number" && res in economy.resources) {
          economy.resources[res] = Math.max(economy.resources[res] || 0, total);
        }
      }
      if (typeof srv.saveVersion === "number") window._playerSaveVersion = srv.saveVersion;

      const rewardsList = document.getElementById("offline-rewards-list");
      const offlineTimeText = document.getElementById("offline-time-text");
      const offlinePopup = document.getElementById("offline-rewards-popup");

      if (offlineTimeText) {
        const hours = Math.floor(realOfflineSeconds / 3600);
        const mins = Math.floor((realOfflineSeconds % 3600) / 60);
        offlineTimeText.textContent = hours > 0
          ? `لقد غبت لمدة ${hours} ساعة و ${mins} دقيقة`
          : `لقد غبت لمدة ${mins} دقيقة`;
      }

      if (rewardsList) {
        // صفوف واضحة: أيقونة المورد الحقيقية + اسم داكن مقروء + رقم كبير (أخضر للدخل، أحمر للاستهلاك)
        const RES_IMG = "assets/images/resources/";
        const rows = [];
        const addRow = (img, label, n, cost = false) => {
          rows.push(`<div class="offline-reward-item${cost ? " is-cost" : ""}" style="--i:${rows.length}"><span class="reward-icon"><img src="${img}" alt=""></span><span class="reward-label">${label}</span><span class="reward-amount">${cost ? "−" : "+"}${n.toLocaleString()}</span></div>`);
        };
        if (villageCash > 0) addRow(RES_IMG + "money_32.png", "دخل القرية", villageCash);
        if (oasisGold > 0) addRow(RES_IMG + "gold_32.png", "ذهب الواحات", oasisGold);
        const MATERIAL_LABELS = { water: ["water_32.png", "ماء المضخة"], leather: ["leather_32.png", "جلود"], copper: ["copper_32.png", "نحاس المنجم"], herbs: ["herbs_32.png", "أعشاب الواحات"] };
        for (const [res, amount] of Object.entries(offlineMaterials)) {
          const label = MATERIAL_LABELS[res];
          const n = Number(amount) || 0;
          if (!label || n <= 0) continue;
          addRow(RES_IMG + label[0], label[1], n);
        }
        if (armyFood > 0) addRow(RES_IMG + "food_32.png", "طعام أكله الجيش", armyFood, true);
        rewardsList.innerHTML = rows.join("");
      }

      if (offlinePopup) {
        offlinePopup.classList.remove("hidden");
        const claimBtn = document.getElementById("offline-claim-btn");
        if (claimBtn) {
          claimBtn.onclick = () => {
            offlinePopup.classList.add("hidden");
            audio.playSound('offline');
          };
        }
      }

      audio.playSound('offline');
      ui.updateTopBar();
    }).catch(() => { /* في حال عدم توفر الشبكة، لا تُضاف مكافأة غير موثقة */ });
  }

  setProgress(100);

  if (loadingScreen) loadingScreen.classList.add("fade-out");
  stopLoadingTips();
  if (appShell) appShell.classList.remove("hidden");

  // 🏜️ الدخول المباشر إلى صفحة «أراضي» بدون شاشة فارغة أو قفز تلقائي لخريطة الوحوش
  window._newPlayerStoryPending = false;
  // 🛡️ لا مشهد ترحيب ثانٍ هنا — GameUI.initStory() (بعد إنشاء ui أدناه) يعرض
  // مشاهد الفصل الأول (wadi_intro) بنفسها، وهي المحفوظة فعلياً عبر currentScene
  // على الخادم. كان استدعاء storyManager.playChapterIntro() هنا يعرض نصاً
  // مطابقاً تقريباً ("سافرت لأيام عبر الصحراء...") لكن بلا أي علم "شوهد" — يتكرر
  // في كل دخول لأي لاعب لا يزال بالمستوى 1.

  try {
    const notificationManager = new NotificationManager();
    ui = new GameUI(village, army, economy, world, oasisManager, upgradeTree, researchTree, allianceManager, achievements, dailyLogin, prestige, inventory, events, tutorial, store, quests, warManager, notificationManager, reputation);
    // 🔬 رد الخادم على البحث: تحديث الموارد وشاشة المعرفة إن كانت مفتوحة
    world._onResearchState = () => {
      ui?.updateTopBar?.();
      if (ui?.currentScreen === 'promotion' && ui._promoSubPage === 'knowledge') ui._renderKnowledgePage?.();
    };
    ui._tradeMarket = tradeMarket;
    world._ui = ui;
    installNeedResHandler(ui); // 🧭 أزرار الترقية الناقصة موارد تفتح «من أين أجلبه»
    installEmojiIcons({ size: '1.2em' });
  } catch (err) {
    errorLogger.logError({ type: 'gameInit', message: 'GameUI constructor threw', stack: err?.stack, original: err?.message });
    throw err;
  }
  // 🧭 ربط الضغط على بانر "خطواتك الأولى" بالتنقل الفعلي لمكان تنفيذ كل مهمة
  firstSteps._send = (obj) => world._sendWS?.(obj);
  // 📖 مطالبات مكافآت القصة: تُرسل الآن ثم كل 45 ثانية حتى يرد الخادم
  storyManager._send = (obj) => world._sendWS?.(obj);
  // 🏗️ مباني القرية تُطلب من الخادم (js/village-sync.js)
  window._villageSync = new VillageSync({
    send: (obj) => world.netSync?.send(obj, { queueable: false }),
    isOnline: () => world.netSync?._ws?.readyState === 1,
    save: () => { markDirty(); saveToDB(); },
  });
  setTimeout(() => storyManager.flushClaims(), 5000);
  setInterval(() => storyManager.flushClaims(), 45000);
  const FIRST_STEP_DEST = { train: "army", kill: "map", equip: "weapons" };
  firstSteps._onGoto = async (stepId) => {
    const { goTo } = await import("./ui/goto.js");
    goTo(ui, FIRST_STEP_DEST[stepId]);
  };
  world.onExit = () => ui.exitWorldMap();
  world._onBeforeExit = () => { saveToDB(); persistGameSession(economy, village, army); };

  // ربط العالم بأنظمة الترقيات والتحالف
  world._allianceManager = allianceManager;
  world._upgradeTree = upgradeTree;
  world._reputation = reputation;
  world._prestige = prestige;
  world._hero = hero; // ❤️ مستواه يزيد صحة القائد، ودفاعه ودرعه يصدّان الضربات (js/vitals.js)
  // 🎨 مظاهر بصرية بحتة — تُحمَّل من حفظ السيرفر، وتُحدَّث لاحقاً عبر cosmetic_purchase/equip
  world._myCosmetics = window._loadedCosmetics || { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };

  // 💪 القوة الموحدة (UPS) — مصدر واحد: power-score.js. كانت هناك خمسة مصادر
  // متفرقة بمقاييس متضاربة لا تتجاوز ≈4,200 في نهاية اللعبة، بينما بوابات
  // الواحات/الغارات/الزعماء على مقياس أكبر بكثير.
  economy.powerSources.push(() => computePowerRaw({ economy, village, army, hero, allianceManager, upgradeTree, researchTree, prestige, equippedWeapon: world._equippedWeapon }));
  // 🏛️ مباني المملكة (خادم) — مستوياتها من الحفظ، وتُحدَّث عبر upgrade_building_ack
  const kingdomBuildings = new KingdomBuildings({ economy, networkSync: null });
  kingdomBuildings.sync(economy.buildings);
  kingdomBuildings.networkSync = { send: (msg) => netSync.send(msg) };
  window._kingdomBuildings = kingdomBuildings;
  // ↩️ إشعار اللاعب عند ردّ المبلغ تلقائيًا (تأكيد خادم مفقود) — بلا هذا
  // كان الردّ صامتًا فيظنّ اللاعب أن الترقية فشلت بلا سبب
  kingdomBuildings.onAckTimeout = (buildingId, reason) => {
    const nm = KINGDOM_BUILDING_DEFS[buildingId]?.name || buildingId;
    ui.showNotification(`↩️ ${nm}: ${reason} — أُعيد لك المبلغ كاملًا`);
  };
  economy.powerSources.push(() => kingdomBuildings.getPower());

  // 💰 الاستثمار — المصدر الوحيد للنقد السلبي في اللعبة.
  // يُنشأ قبل استعادة الحفظ فيُعاد احتساب فترة الغياب فيه (سقفها داخلي).
  const investments = new Investments({
    economy,
    context: () => ({
      palaceLevel: kingdomBuildings.getLevel("chiefPalace"),
      playerLevel: economy.level,
    }),
  });
  if (window._loadedInvestments) {
    investments.loadState(window._loadedInvestments);
    delete window._loadedInvestments;
    delete window._loadedInvestmentsLocal;
  } else if (window._loadedInvestmentsLocal) {
    investments.loadState(window._loadedInvestmentsLocal);
    delete window._loadedInvestmentsLocal;
  }
  // ⏳ دخل الغياب: يُحتسب مرة واحدة عند الإقلاع ثم يُعاد ضبط الطابع الزمني
  const _offlineHours = investments.accrueOffline();
  window._investments = investments;
  // 🔗 ربط الاستثمار بالواجهة: GameUI يُنشأ قبل الاستثمار، فحقل
  // ui.investments يبقى null ويظهر دليل التطور بلا مستويات. نربطه بعد الإنشاء.
  if (ui) ui.investments = investments;
  economy.powerSources.push(() => investments.getPower());

  // 🔗 ربط أفعال الاستثمار وشجرة الترقيات بنقاط الخادم الموثوقة (مع استرداد تلقائي عند الرفض)
  const makeReqId = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  window._dkServerActions = {
    syncInvestBuy(investmentId, prevLevel, cost, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/invest`, {
        action: 'buy',
        investmentId,
        requestId: makeReqId('ib'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          if (typeof srv.cash === 'number') economy.cash = srv.cash;
          if (typeof srv.gold === 'number') economy.gold = srv.gold;
          if (srv.investments) investments.loadState(srv.investments);
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch((err) => {
        if (err && err.status === 409) {
          investments.levels[investmentId] = prevLevel;
          if (cost) {
            for (const [res, amt] of Object.entries(cost)) {
              economy.addRaw(res, amt);
            }
          }
          ui.showNotification('↩️ رُفض شراء الاستثمار من الخادم — أُعيدت الموارد');
          ui.updateTopBar();
          if (onSync) onSync();
        }
      });
    },
    syncInvestCollect(investmentId, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/invest`, {
        action: 'collect',
        investmentId: investmentId || undefined,
        requestId: makeReqId('ic'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          if (typeof srv.cash === 'number') economy.cash = Math.max(economy.cash, srv.cash);
          if (typeof srv.gold === 'number') economy.gold = Math.max(economy.gold, srv.gold);
          if (typeof srv.food === 'number') economy.resources.food = Math.max(economy.food, srv.food);
          if (typeof srv.water === 'number') economy.resources.water = Math.max(economy.resources.water || 0, srv.water);
          if (typeof srv.salt === 'number') economy.resources.salt = Math.max(economy.resources.salt || 0, srv.salt);
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch(() => { /* سيُزامن في الحفظة الدورية أو المحاولة القادمة */ });
    },
    syncUpgradeTree(trackId, prevLevel, cost, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/upgrade-tree`, {
        trackId,
        requestId: makeReqId('ut'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          if (typeof srv.gold === 'number') economy.gold = srv.gold;
          if (typeof srv.newLevel === 'number') upgradeTree.levels[trackId] = srv.newLevel;
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch((err) => {
        if (err && err.status === 409) {
          upgradeTree.levels[trackId] = prevLevel;
          if (cost > 0) economy.addRaw('gold', cost);
          ui.showNotification('↩️ رُفضت الترقية من الخادم — أُعيد الذهب');
          ui.updateTopBar();
          if (onSync) onSync();
        }
      });
    },
    syncArmyUnits(prevLevel, cost, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/army-upgrade`, {
        action: 'units',
        requestId: makeReqId('au'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          if (typeof srv.cash === 'number') economy.cash = srv.cash;
          if (typeof srv.unitLevel === 'number') army.unitLevel = srv.unitLevel;
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch((err) => {
        if (err && err.status === 409) {
          army.unitLevel = prevLevel;
          if (cost > 0) economy.addRaw('cash', cost);
          ui.showNotification('↩️ رُفضت ترقية الجنود — أُعيد النقد');
          ui.updateTopBar();
          if (onSync) onSync();
        }
      });
    },
    syncArmyTraining(prevLevel, cost, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/army-upgrade`, {
        action: 'training',
        requestId: makeReqId('at'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          if (typeof srv.gold === 'number') economy.gold = srv.gold;
          if (typeof srv.trainingLevel === 'number') army.trainingLevel = srv.trainingLevel;
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch((err) => {
        if (err && err.status === 409) {
          army.trainingLevel = prevLevel;
          if (cost > 0) economy.addRaw('gold', cost);
          ui.showNotification('↩️ رُفضت ترقية التدريب — أُعيد الذهب');
          ui.updateTopBar();
          if (onSync) onSync();
        }
      });
    },
    syncHeroAbility(abilityKey) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/hero-ability`, {
        abilityKey,
      }, { timeout: 5000, retries: 0 }).then((srv) => {
        if (srv && typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
      }).catch(() => { /* fallback: local cooldown still prevents spam */ });
    },
    syncShopExchange(exchangeId, unit, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/shop-exchange`, {
        exchangeId,
        requestId: makeReqId('se'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          if (typeof srv.cash === 'number') economy.cash = srv.cash;
          if (typeof srv.gold === 'number') economy.gold = srv.gold;
          if (typeof srv.gems === 'number') economy.gems = srv.gems;
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch((err) => {
        if (err && err.status === 409 && unit) {
          economy.spend(unit.to, unit.get);
          economy.addRaw(unit.from, unit.pay);
          ui.showNotification('↩️ رُفض صرف المتجر من الخادم — أُعيد الرصيد');
          ui.updateTopBar();
          if (onSync) onSync();
        }
      });
    },
    syncCraft(recipeId, prevInventorySnapshot, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/craft`, {
        recipeId,
        requestId: makeReqId('cr'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          for (const k of ['cash', 'gold', 'gems']) {
            if (typeof srv[k] === 'number') economy[k] = srv[k];
          }
          for (const k of ['food', 'hammers', 'scrolls', 'salt', 'leather', 'copper', 'herbs']) {
            if (typeof srv[k] === 'number') economy.resources[k] = srv[k];
          }
          if (srv.inventory) inventory.loadState(srv.inventory);
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch((err) => {
        if (err && err.status === 409 && prevInventorySnapshot) {
          inventory.loadState(prevInventorySnapshot);
          ui.showNotification('↩️ رُفض التصنيع من الخادم');
          ui.updateTopBar();
          if (onSync) onSync();
        }
      });
    },
    syncBuyWeapon(weapon, prevEquipped, onSync) {
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}/buy-weapon`, {
        weaponId: weapon.id,
        requestId: makeReqId('bw'),
      }, { timeout: 6000, retries: 1 }).then((srv) => {
        if (srv && srv.ok) {
          if (typeof srv.cash === 'number') economy.cash = srv.cash;
          if (typeof srv.saveVersion === 'number') window._playerSaveVersion = srv.saveVersion;
          if (onSync) onSync();
        }
      }).catch((err) => {
        if (err && err.status === 409) {
          weapon.owned = false;
          weapon.level = 0;
          weapon.upgradeLevel = 0;
          economy.addRaw('cash', weapon.cashPrice || 0);
          world._equippedWeapon = prevEquipped || '';
          world.syncWeaponVisuals();
          ui.showNotification(`↩️ رُفض شراء السلاح${err.body?.reason ? `: ${err.body.reason}` : ''} — أُعيد المال`);
          ui.updateTopBar();
          if (onSync) onSync();
        }
      });
    },
  };

  // 💪 تفصيل القوة («من أين قوتك») داخل المحفظة + إشعار عند نمو القوة
  const _origUpdateTopBar = ui.updateTopBar.bind(ui);
  let _lastPowerSeen = 0;
  ui.updateTopBar = () => {
    _origUpdateTopBar();
    try {
      const bd = computePowerBreakdown({ economy, village, army, hero, allianceManager, upgradeTree, researchTree, prestige, equippedWeapon: world._equippedWeapon });
      const points = bd.components.map((c) => ({ label: c.label, icon: c.icon, points: Math.floor(c.value * POWER_SCALE_K) }));
      window._powerBreakdown = {
        components: points,
        total: economy.power,
        multiplier: Math.min(1, Number(economy.pvpPenalty) || 1),
      };
      const now = economy.power;
      // 📈 إشعار نمو القوة عند تجاوز 2% فقط — التعافي التدريجي من عقوبة PvP
      // (+1%/ثانية) كان يولّد عشرات الإشعارات المتلاحقة
      if (_lastPowerSeen > 0 && now > _lastPowerSeen * 1.02) {
        ui.showNotification(`💪 قوتك ${formatNumber(now)} (+${formatNumber(now - _lastPowerSeen)})`);
      }
      _lastPowerSeen = now;
      // 🔄 إعادة رسم لوحة «من أين قوتك» إن كانت المحفظة مفتوحة
      if (document.querySelector("#dk-wallet-sheet.is-open") && window._refreshWalletPower) {
        window._refreshWalletPower(ui);
      }
    } catch (e) {
      if (import.meta.env?.DEV) console.warn("[power] تعذّر بناء تفصيل القوة", e);
    }
  };

  // تشغيل الخريطة المصغرة
  ui.startMiniMapLoop();

  // ربط إنجازات المباني
  village.setBuildingCallbacks(
    () => {
      achievements.updateProgress('builds', 1); audio.playSound('build'); hero.addXp(10);
      // 📖 القصة تُروى على مراحل: مشهد بعد كل مبنى، ومشهد الزعيم حين يحين
      ui.maybeShowStoryBeat?.(1800);
    },
    () => { achievements.updateProgress('upgrades', 1); audio.playSound('upgrade'); hero.addXp(8); }
  );

  // ربط إنجازات الواحات
  const _oasisOrig = oasisManager._onOasesChanged;
  oasisManager._onOasesChanged = (state) => {
    if (_oasisOrig) _oasisOrig(state);
    const captured = state.filter(o => o.captured).length;
    // عدد مطلق — updateProgress كان يجمع العدد في كل تغيير فيُنجز «4 واحات» بواحتين
    achievements.setProgress('oases', captured);
  };

  // ربط army_level + مهام التدريب
  const origArmyUpgrade = army.upgradeUnits.bind(army);
  army.upgradeUnits = function () {
    const result = origArmyUpgrade();
    if (result) {
      achievements.setProgress('army_level', this.unitLevel); // مستوى مطلق لا مجموع مستويات
      window._firstSteps?.notify('train');
    }
    return result;
  };

  // زر «تطوير التدريب» في ساحة الجيش تدريب أيضًا: يُنجز خطوة «درّب جيشك»
  const origTraining = army.upgradeTraining.bind(army);
  army.upgradeTraining = function () {
    const result = origTraining();
    if (result) window._firstSteps?.notify('train');
    return result;
  };

  // ربط alliance_level — التحديث الفعلي يصل من الخادم (alliance_roster_updated/
  // alliance_get_mine) بعد نجاح الترقية فعلياً، وليس فوراً عند الإرسال
  const origAllianceOnChanged = allianceManager._onChanged;
  allianceManager._onChanged = (level) => {
    if (origAllianceOnChanged) origAllianceOnChanged(level);
    achievements.setProgress('alliance_level', level);
  };

  // ربط ترقيات الجيش/المعرفة/الدفاع/التجارة بالإنجازات
  const _upgradeOrig = upgradeTree._onChanged;
  upgradeTree._onChanged = (pathId, level) => {
    if (_upgradeOrig) _upgradeOrig(pathId, level);
    // مستويات المسارات مطلقة (سقف 5) — التراكم كان يُنجزها عند 5 ترقيات متفرقة
    if (pathId === 'army') achievements.setProgress('upgrade_damage', level);
    else if (pathId === 'defense') achievements.setProgress('upgrade_defense', level);
    else if (pathId === 'trade') achievements.setProgress('upgrade_capacity', level);
    else if (pathId === 'knowledge') achievements.setProgress('upgrade_speed', level);
    if (world.sessionStats) world.sessionStats.upgradesToday++;
  };

  // ربط cash_earned (من قتل الوحوش + دخل المباني)
  world._onCashEarned = (amount) => {
    achievements.updateProgress('cash_earned', amount);
  };
  economy._onCashEarned = (amount) => {
    achievements.updateProgress('cash_earned', amount);
  };

  // ربط الإنجازات اليومية (كل استلام = +1 بغض النظر عن streak)
  // 🛡️ مُسلسَل (chained) وليس استبدالاً — شاشات الواجهة (ui-core/ui-promotion)
  // تضيف معالجها الخاص فوق هذا لاحقاً بنفس الأسلوب، فلا يُفقد أي منهما
  dailyLogin._onClaim = ((orig) => (day, reward, premiumReward) => {
    if (orig) orig(day, reward, premiumReward);
    achievements.updateProgress('login_days', 1);
    ui.showNotification(`📅 يوم ${day}: حصلت على ${reward.label}`);
    if (premiumReward) {
      ui.showNotification(`🏛️ رحلة الشيخ: ${premiumReward.label}${premiumReward.wisdom ? ` — «${premiumReward.wisdom}»` : ''}`);
    }
  })(dailyLogin._onClaim);
  // 🏛️ رحلة الشيخ — مزامنة حالة الموسم من الخادم عند الاتصال، وتأكيد الفتح بعد الشراء
  world._onSeasonPassState = (seasonKey, premiumUnlocked) => {
    dailyLogin.syncSeasonState(seasonKey, premiumUnlocked);
  };
  // 🏛️ مجلس الشيوخ — مزامنة lastClaimDate/streak الموثوقة سيرفرياً عند الاتصال
  // (تتجاوز أي حالة محلية قديمة محمَّلة من localStorage/الحفظ القديم)
  world._onDailyLoginStateSync = (state) => {
    dailyLogin.syncServerState(state);
    if (ui.currentScreen === 'daily') ui.renderDailyLogin();
  };
  // الإشعار نفسه يعرضه مركز الأحداث (js/ui/retention-ui.js)
  world._onSeasonPassUnlockResponse = (res) => {
    if (res.ok) {
      economy.gems = res.gemsRemaining;
      dailyLogin.confirmPremiumUnlocked(res.seasonKey);
      ui.updateTopBar();
      if (ui.currentScreen === 'daily') ui.renderDailyLogin();
    }
  };
  // 🎟️🐉⚔️📖🎭 مركز الأحداث + نافذة الدخول اليومي التلقائية
  window._retentionUI = new RetentionUI(ui, world);
  // 📬 صندوق البريد (تقارير المعارك، جوائز الأحداث، رسائل القبيلة)
  window._mailUI = new MailboxUI(ui, world);
  // 🏟️ ساحة المبارزة المصنّفة (دوريات أسبوعية)
  window._arenaUI = new ArenaUI(ui, world);
  // 🚩 حشد القبيلة على الزعيم العالمي
  window._rallyUI = new RallyUI(ui, world);
  // 🤝 مساعدة القبيلة (تقصير وقت البحث)
  window._helpUI = new HelpUI(ui, world);
  // 🌱 حدث الأسبوع الأول للاعب الجديد
  window._newbieUI = new NewbieUI(ui, world);
  // 🏆 مسابقة الأسبوع (حدث متناوب بترتيب مؤقت)
  window._weeklyEventUI = new WeeklyEventUI(ui, world);

  // 🔥 تحسين: dirty flag — نحفظ فقط عندما يكون هناك تغيير حقيقي
  let _saveDirty = false;
  const markDirty = () => { _saveDirty = true; };
  let _staleRetryDone = false;

  const saveToDB = () => {
    if (!_saveDirty) return; // ما في تغيير — لا نحفظ
    _saveDirty = false;

    if (village && typeof village.snapshotVillageLevels === "function") {
      village.snapshotVillageLevels();
    }
    // نسخة احتياطية محلية دائماً
    saveGame(economy, village, army);
    networkManager.saveToDatabase(PLAYER_USERNAME, {
      cash: economy.cash,
      gems: economy.gems,
      gold: economy.gold,
      hammers: economy.hammers,
      scrolls: economy.scrolls,
      food: economy.food,
      artifacts: economy.resources.artifacts || 0,
      desertGem: economy.resources.desertGem || 0,
      water: economy.resources.water || 0,
      salt: economy.resources.salt || 0,
      leather: economy.resources.leather || 0,
      copper: economy.resources.copper || 0,
      herbs: economy.resources.herbs || 0,
      lastFoodDecayCheck: economy.lastFoodDecayCheck,
      army_power: economy.power,
      unitLevel: army.unitLevel,
      trainingLevel: army.trainingLevel,
      armyFormation: army.formation,
      // 🛡️ نرسل الأسلحة المملوكة فعلياً فقط — army.weapons يحتوي كل تعريفات
      // الأسلحة (owned:false افتراضياً)، وإرسالها كلها يجعل الخادم يظنّها
      // أسلحة جديدة ظهرت دفعة واحدة، فيرفض الحفظ بالكامل (anti-cheat).
      weapons: army.weapons.filter(w => w.owned).map(w => ({ id: w.id, level: w.level || 0, upgradeLevel: w.upgradeLevel || 0, starLevel: w.starLevel || 1, gemLevel: w.gemLevel || 1 })),
      equippedWeapon: world._equippedWeapon || "",
      armyYardLevel: economy.armyYardLevel || 1,
      knowledgeLevel: economy.knowledgeLevel || 1,
      knowledgeType: economy.knowledgeType || "economic",
      buildings: economy.buildings || {},
      investments: investments.getSaveData(),
      research: economy.research || {},
      x_position: world.leader ? Math.floor(world.leader.x) : 0,
      y_position: world.leader ? Math.floor(world.leader.y) : 0,
      multiplier: economy.multiplier,
      xp: economy.xp,
      level: economy.level,
      allianceLevel: allianceManager.level,
      upgrades: upgradeTree.levels,
      researchTree: researchTree ? researchTree.getSaveData() : {},
      oases: oasisManager.getState().map(o => ({ id: o.id, captured: o.captured })),
      prestigeLevel: prestige.level,
      achievements: achievements.getSaveData(),
      allianceMissions: quests.getSaveData(),
      dailyLogin: dailyLogin.getSaveData(),
      inventory: inventory.getSaveData(),
      events: events.getSaveData(),
      tutorial: tutorial.getSaveData(),
      story: storyManager.getSaveData(),
      brWins: window._brWinsGlobal || 0,
      brKills: window._brKillsGlobal || 0,
      // 🛡️ كان الاستدعاء village.getLandsState() — دالة لا وجود لها، فكانت كل عملية
      // حفظ تُرمي TypeError وتُلغى قبل الإرسال (يضيع تقدم المباني). المصدر
      // الحقيقي لحالة الأراضي على العميل هو ui._landsState.
      landsState: (ui._landsState && typeof ui._landsState === "object") ? ui._landsState : {},
      hero: hero.getSaveData(),
      loadout: loadoutManager.getSaveData(),
      market: tradeMarket.getSaveData(),
      reputation: reputation.getSaveData(),
      completedVillages: village.completedVillages,
      currentChapter: village.currentChapter,
      currentVillageId: village.currentVillageId,
      villageLevels: village.villageLevels,
      maxUpgradeJump: 10,
      isNewPlayer: window._isNewPlayer !== false,
      cosmetics: world._myCosmetics || undefined,
      saveVersion: window._playerSaveVersion || 0,
      last_active: Date.now()
    }).then(res => {
      if (res === false) {
        _saveDirty = true;
        return;
      }
      if (res && typeof res.saveVersion === 'number') window._playerSaveVersion = res.saveVersion;
      // 💎 الخادم قصّ زيادة جواهر فوق الرصيد اليومي: نتبنى رقمه حتى لا يبقى العميل أعلى منه
      if (res && typeof res.gems === 'number') economy.gems = res.gems;
      // 🛡️ الخادم قصّ زيادة فوق الممكن: نتبنى أرقامه
      if (res && typeof res.cash === 'number') economy.resources.cash = res.cash;
      if (res && typeof res.gold === 'number') economy.resources.gold = res.gold;
      if (res && typeof res.scrolls === 'number') economy.scrolls = res.scrolls;
      if (res && typeof res.hammers === 'number') economy.hammers = res.hammers;
      // 🎁 المخزون ملك الخادم: عند الاختلاف نتبنى سجله
      if (res && res.inventory && typeof res.inventory === 'object') inventory.loadState(res.inventory);
      if (res && typeof res.level === 'number') {
        economy.level = res.level;
        economy.xp = Number(res.xp) || 0;
        economy.xpToNext = getXpForLevel(res.level);
      }
    }).catch(e => {
      // 🛡️ 409 stale_save: نسخة الخادم تقدمت (تبويب آخر أو ردّ فعل مفقود).
      // نتبنّى serverVersion ونعيد المحاولة مرة واحدة؛ بلا هذا كان الحفظ يتوقف
      // صامتاً إلى الأبد ويضيع كل تقدّم اللاعب بعد أول تخلّف في النسخة.
      const body = e && e.body;
      if (
        e && e.status === 409 && body && body.error === 'stale_save' &&
        typeof body.serverVersion === 'number' && !_staleRetryDone
      ) {
        window._playerSaveVersion = body.serverVersion;
        _staleRetryDone = true;
        markDirty();
        setTimeout(() => {
          _staleRetryDone = false;
          saveToDB();
        }, 800);
        return;
      }
      _saveDirty = true;
      errorLogger.logWarning("saveToDB", "فشل حفظ بيانات اللاعب", { error: e.message });
    });
  };

  // 🏜️ يُستدعى مرة واحدة عند اكتمال FTUE — يحفظ isNewPlayer=false فوراً (محلياً وسيرفرياً)
  const markPlayerNotNew = () => {
    window._isNewPlayer = false;
    markDirty();
    saveToDB();
  };
  if (!hasSavedData && window._isNewPlayer) {
    markPlayerNotNew();
  }

  // أي تغيير في الاقتصاد أو الجيش أو القرية = علامة متسخ + حفظ خلفي
  const _origAddRaw = economy.addRaw.bind(economy);
  economy.addRaw = function (...args) {
    _origAddRaw(...args);
    markDirty();
    persistGameSession(economy, village, army);
  };
  const _origSpend = economy.spend.bind(economy);
  economy.spend = function (...args) {
    const ok = _origSpend(...args);
    if (ok) markDirty();
    if (ok) persistGameSession(economy, village, army);
    return ok;
  };
  const _origAddXp = economy.addXp.bind(economy);
  economy.addXp = function (...args) {
    _origAddXp(...args);
    markDirty();
    persistGameSession(economy, village, army);
  };

  // 💾 حفظ سريع عند التنقل بين الشاشات أو الاستلام والترقيات (فوري وموثوق)
  let lastNavSaveAt = 0;
  window._onScreenSave = (force = false) => {
    markDirty();
    try { persistGameSession(economy, village, army); } catch { /* تجاهل */ }
    const now = Date.now();
    if (force || now - lastNavSaveAt >= 1500) {
      lastNavSaveAt = now;
      try { saveToDB(); } catch { /* تجاهل */ }
    }
  };
  ui._onSave = saveToDB;
  ui._markDirty = markDirty;
  window._markDirty = markDirty;
  ui.setShopBuyCallback(function shopBuy(item) {
    // 🆕 شراء سلاح جديد بالكاش
    if (item.startsWith('buy_')) {
      const wid = item.replace('buy_', '');
      const weapon = army.weapons.find(w => w.id === wid);
      if (weapon && !weapon.owned) {
        // 🔒 نفس شرط الخادم: مستوى «بيت الزعيم» قبل خصم أي مال
        const house = ui._houseLevel ? ui._houseLevel() : 1;
        if (house < (weapon.requireLevel || 1)) {
          ui.showNotification(`🔒 ${weapon.name} يحتاج خيمة القائد مستوى ${weapon.requireLevel} (مستواها الآن ${house})`);
          return;
        }
        const prevEq = world._equippedWeapon || '';
        if (weapon.buy(economy)) {
          audio.playSound('buy');
          world._equippedWeapon = wid;
          world.syncWeaponVisuals();
          audio.playWeaponSound(wid, 'equip');
          ui.showNotification(`🔓 تم شراء ${weapon.name}! 🗡️ مجهز تلقائياً`);
          if (window._dkServerActions?.syncBuyWeapon) {
            window._dkServerActions.syncBuyWeapon(weapon, prevEq, () => ui.updateTopBar());
          } else {
            saveToDB();
          }
          persistGameSession(economy, village, army);
          ui.updateTopBar();
        } else {
          const short = Math.max(0, Math.ceil((weapon.cashPrice || 0) - (economy.resources?.cash || 0)));
          ui.showNotification(`❌ ينقصك ${short.toLocaleString('en')} 💵 لشراء ${weapon.name}`);
        }
      }
      return;
    }

    // 🆕 تجهيز سلاح
    if (item.startsWith('equip_')) {
      const wid = item.replace('equip_', '');
      const weapon = army.weapons.find(w => w.id === wid);
      if (weapon && weapon.owned) {
        world._equippedWeapon = wid;
        world.syncWeaponVisuals();
        world.netSync?.send({ type: "equip_weapon", weaponId: wid });
        audio.playWeaponSound(wid, 'equip');
        ui.showNotification(`🗡️ تم تجهيز ${weapon.name}`);
        window._firstSteps?.notify('equip');
        // 💾 التجهيز لا يمر عبر economy.spend فلا يُعلّم الحفظ متسخاً وحده، وبدونه
        // يتخطّى saveToDB() الحفظ فتبقى equippedWeapon القديمة في memStore —
        // وعندها يعيد مزامن رسالة update قيمة السلاح القديم على الخادم.
        markDirty();
        saveToDB(); persistGameSession(economy, village, army);
        ui.updateTopBar();
      }
      return;
    }

    // 🆕 إلغاء تجهيز السلاح
    if (item === 'unequip') {
      world._equippedWeapon = '';
      world.syncWeaponVisuals();
      world.netSync?.send({ type: "equip_weapon", weaponId: "" });
      audio.playSound('click');
      ui.showNotification('✕ تم إلغاء تجهيز السلاح');
      markDirty();
      saveToDB(); persistGameSession(economy, village, army);
      ui.updateTopBar();
      return;
    }

    switch (item) {
      case "unit":
        if (army.upgradeUnits(economy)) {
          audio.playSound('upgrade');
          saveToDB(); persistGameSession(economy, village, army);
          ui.updateTopBar();
        }
        break;

      case "heal":
        if (!canHeal(world)) { ui.showNotification(healRefusal(world)); break; }
        if (economy.spend("cash", 20)) {
          healHero(world, healAmount(world.leader.maxHp, 30));
          audio.playSound('heal');
          saveToDB(); persistGameSession(economy, village, army);
          ui.updateTopBar();
        }
        break;

      default: {
        const weapon = army.weapons.find(w => w.id === item);
        if (!weapon) break;
        const houseLevel = ui._landsState?.['b1']?.level || 1;
        // 🛡️ فحص محلي للتغذية الراجعة الفورية فقط (لا يخصم شيئاً) — الترقية
        // الفعلية سيرفر-موثوقة بالكامل عبر weapon_upgrade، لتفادي خصم مزدوج
        // (كان الخصم يحدث محلياً هنا ثم مرة أخرى على الخادم)، ولتفادي حقول
        // upgradeLevel/starLevel المتضاربة التي كانت تمنع أي حفظ لاحق للاعب.
        if (!weapon.canUpgrade(economy, houseLevel)) {
          ui.showNotification(`❌ مجوهرات غير كافية أو مستوى بيت الزعيم منخفض`);
          break;
        }
        if (!world.netSync || !world.netSync.isConnected) {
          ui.showNotification(`❌ لا يوجد اتصال بالخادم — حاول مجدداً`);
          break;
        }
        world.netSync._onWeaponUpgraded = (msg) => {
          if (msg.weaponId !== weapon.id) return;
          // ⭐ مطلقة لا تراكمية: نجمة 5 تُنجز عند الوصول إليها فعلًا
          achievements.setProgress('weapon_max', weapon.level);
          audio.playSound('upgrade');
          world.syncWeaponVisuals();
          // 💾 الرصيد يُحدَّث مباشرة من ack (balances) بلا economy.spend، فلا يُعلَّم
          // الحفظ متسخاً وحده — بدون هذا يتخطّى saveToDB() الحفظ وتبقى army_power
          // (القوة الموحّدة) قديمة على الخادم بعد الترقية.
          markDirty();
          saveToDB(); persistGameSession(economy, village, army);
          ui.updateTopBar();
          if (document.getElementById('weapon-grid') && typeof ui._renderWeaponsLibraryPage === 'function') {
            ui._renderWeaponsLibraryPage();
          }
          ui.showNotification(`⬆️ ${weapon.name} → المستوى ${weapon.level}/5 ⭐`);
        };
        world.netSync.send({ type: "weapon_upgrade", weaponId: weapon.id });
        break;
      }
    }
  });

  // ربط أحداث الإنجازات الأخرى
  // 🔑 تذكير «احمِ حسابك» للضيف أو الحساب بلا كلمة مرور (مرة في الجلسة، ثم عند 5 و10)
  const nudgeAccount = (force = false) => {
    if (!window._needsPassword || (economy.level || 1) < 3) return;
    if (!force && sessionStorage.getItem('dk_pw_nudge')) return;
    sessionStorage.setItem('dk_pw_nudge', '1');
    ui?.showNotification?.('🔑 احمِ حسابك: ضع كلمة مرور من ⚙️ الإعدادات حتى لا يضيع تقدمك');
  };
  setTimeout(() => nudgeAccount(), 90000);
  economy._onLevelUp = (lvl) => {
    if (lvl === 5 || lvl === 10) nudgeAccount(true);
    ui.maybeShowStoryBeat?.(2500, { bossOnly: true });
    ui.showNotification(`🎉 ترقيت إلى المستوى ${lvl}!`);
    celebrate('level_up', `المستوى ${lvl} 🏅`);
    spawnLevelUp(window.innerWidth / 2, window.innerHeight / 2);
    ui.updateTopBar();
    achievements.setProgress('player_level', lvl);
    hero.addXp(30);
    ui.checkBuildingUnlocks(lvl);
    for (const name of iconsUnlockedAt(lvl)) ui.showNotification(`🔓 فُتح في القائمة: ${name}`);
  };

  world._onMonsterKilled = (_monster) => {
    // صوت الضربة نفسها يُعزف عند الارتطام (weapon-hit-fx)؛ هنا رنّة القتل فقط
    audio.playSound('kill');
    achievements.updateProgress('kills', 1);
    // 📈 خبرة القتل على مقياس تقدّم (computeKillXp) بدل 15/10 الثابتة
    const isBoss = !!_monster?.isBoss || String(_monster?.enemyId || '').endsWith('_boss');
    const killXp = computeKillXp({
      playerLevel: economy.level,
      isBoss,
      researchEffects: researchTree ? researchTree.getEffects() : null
    });
    hero.addXp(Math.round(killXp * 0.6));
    economy.addXp(killXp);
    window._firstSteps?.notify('kill');
    // 🎁 غنائم الصيد (جلود/نحاس/أعشاب). الجواهر والمخطوطات وغنائم الزعماء يرميها
    // الخادم (monster_killed على الخريطة، pve_kills في الأنماط) ويرسلها في الرد
    applyLootToEconomy(economy, rollHuntLoot(_monster?.enemyId));
    if (world._activeMode) world._queueModeKill?.();
    // 🐉 زعيم حملة: تسجيل هزيمته للفصل
    if (isBoss && _monster?.enemyId) {
      ui.showNotification(`🏆 هزمت ${_monster.name}!`);
      audio.playSound('levelup');
      const chapter = storyManager.markBossDefeated(_monster.enemyId);
      if (chapter) ui.showNotification(`📖 الفصل ${chapter.id} صار قابلًا للإكمال — افتح المهام واضغط «أكمل الفصل»`);
      markDirty();
      saveToDB();
      persistGameSession(economy, village, army);
    }
    // 💠 فرصة جوهرة الصحراء من بحوث crystalProduction
    const crystalPct = researchTree ? (researchTree.getEffects().crystalProduction || 0) : 0;
    if (crystalPct > 0 && Math.random() * 100 < crystalPct) {
      economy.addRaw('desertGem', 1);
      ui.showNotification('💠 جوهرة صحراوية!');
    }

    // 🎁 إسقاطات العناصر يرميها الخادم الآن (server/logic/itemDrops.js) وتصل مع
    // monster_killed / pve_kills_ack فتُضاف عبر window._applyServerItems
  };
  // 🌐 قتل وحش على الخادم: خبرة + إنجازات + تسجيل زعيم الفصل.
  // الغنائم المادية يحسمها الخادم (network-sync)، أما الخبرة والزعيم فمحليان —
  // وكانت الوحوش الشبكية لا تمنح أي خبرة ولا تُحسب في قصة الفصل.
  world._onServerMonsterKilled = (mon) => {
    if (!mon) return;
    const isBoss = !!mon.isBoss || String(mon.enemyId || '').endsWith('_boss');
    const killXp = computeKillXp({
      playerLevel: economy.level,
      isBoss,
      researchEffects: researchTree ? researchTree.getEffects() : null
    });
    economy.addXp(killXp);
    if (hero) hero.addXp(Math.round(killXp * 0.6));
    achievements.updateProgress('kills', 1);
    if (isBoss) {
      const chapter = storyManager.markBossDefeated(mon.enemyId);
      if (chapter) {
        ui.showNotification(`🏆 هزمت ${mon.name}! الفصل ${chapter.id} صار قابلًا للإكمال`);
        audio.playSound('levelup');
        markDirty();
        saveToDB();
        persistGameSession(economy, village, army);
      }
    }
  };

  world._onDropCollected = () => {
    audio.playSound('collect');
    spawnXpGain(window.innerWidth / 2, window.innerHeight / 2);
    economy.addXp(3);
  };
  world._onTreasureOpened = (reward) => {
    audio.playSound('treasure');
    spawnGoldBurst(window.innerWidth / 2, window.innerHeight / 2);
    const gemText = reward.desertGem > 0 ? ` 💠x${reward.desertGem}` : '';
    ui.showNotification(`🎁 صندوق كنز! +${reward.artifacts} 🏺 +${reward.cash} 💵 +${reward.gold} 🪙${gemText}`);
    saveToDB(); persistGameSession(economy, village, army);
  };
  world._onPvPWin = () => {
    audio.playSound('levelup');
    spawnGoldBurst(window.innerWidth / 2, window.innerHeight / 2, 8);
    if (world._equippedWeapon) {
      audio.playWeaponSound(world._equippedWeapon, 'attack');
    }
    achievements.updateProgress('pvp_wins', 1);
    hero.addXp(50);
    economy.addXp(25);
  };
  world._onPvPLose = () => audio.playSound('hit');
  // 🏪 بِعت عنصراً من عروضك في السوق — المال أُضيف فعلياً على الخادم بالفعل قبل هذا الإشعار
  tradeMarket._onSaleEarned = (msg) => {
    ui.showNotification(`💰 باع ${msg.buyer} عنصرك "${msg.itemName}" × ${msg.quantity}! حصلت على ${msg.sellerEarnings} 💵`);
    audio.playSound('collect');
    ui.updateTopBar();
  };
  // 💰 استجابة استلام صندوق الموت — الذهب يُضاف فقط بعد تأكيد الخادم فعلياً
  world._onDeathCrateClaimResponse = (res) => {
    if (res.ok) {
      economy.addRaw('gold', res.goldGained);
      ui.showNotification(`💰 استلمت ${res.goldGained} 🪙 من الصندوق!`);
      audio.playSound('collect');
      ui.updateTopBar();
    } else if (res.reason === 'too_far') {
      // إعادة السماح بمحاولة استلام لاحقة إذا فشل بسبب البعد الفعلي
      for (const crate of world._activeCrates?.values() || []) crate._claimRequested = false;
    }
  };
  world._onPvPReturn = async () => {
    await world.exitWorldMap();
  };
  // 🎫 تذكرة المزاد: دخول تلقائي لواجهة المزاد قبل بدايته بـ5 دقائق — راحة فقط
  world._onAuctionTicketAutoOpen = () => {
    ui.showNotification('🏆 مزاد الجمعة بدأ! فُتحت لك المزايدة تلقائياً بفضل تذكرتك');
    ui.openMarket();
  };
  // 🛡️ تأمين الصندوق — 50 ذهب عادي (ليس جواهر)، يخفي الصندوق عن البقية فقط
  world._onPlayerDiedResponse = (res) => {
    if (!res.penalized || !res.crateId) return;
    ui.showConfirmDialog({
      icon: "🛡️",
      title: "تأمين صندوق الذهب؟",
      desc: `سقط صندوق فيه ${res.goldLost} 🪙 في مكان موتك. يمكنك إخفاءه عن بقية اللاعبين مقابل 50 ذهب من ذهبك العادي (لن يُطيل مدته الثلاث دقائق).`,
      cost: "🛡️ 50 🪙",
      okLabel: "🛡️ أمّن الصندوق",
      onConfirm: () => {
        world._sendWS({ type: 'crate_insure', crateId: res.crateId });
        world._onCrateInsureResponse = (insureRes) => {
          if (insureRes.ok) {
            economy.gold -= 50;
            ui.showNotification('🛡️ تم تأمين صندوقك — أصبح مخفياً عن الجميع سواك');
            ui.updateTopBar();
          } else if (insureRes.reason === 'insufficient_gold') {
            ui.showNotification('❌ ذهب غير كافٍ للتأمين');
          } else {
            ui.showNotification('❌ تعذّر تأمين الصندوق');
          }
        };
      },
    });
  };

  // توصيل الإنجازات والمهام
  economy._onGoldEarned = (amount) => {
    achievements.updateProgress('gold_earned', amount);
  };
  inventory._onCrafted = () => {
    achievements.updateProgress('crafts', 1);
  };

  // ربط نظام الإسقاط مع المخزون
  inventory._onItemDropped = (dropped) => {
    droppedItems.add(dropped);
    // بث الإسقاط للاعبين الآخرين
    if (netSync && netSync._ws && netSync._ws.readyState === 1) {
      netSync._ws.send(JSON.stringify({
        type: "item_dropped",
        item: dropped,
      }));
    }
  };

  inventory._onItemUsed = (_itemId) => {
    achievements.updateProgress('items_used', 1);
  };

  // تخزين مؤقت لتنظيف الفواصل لاحقاً
  const _gameIntervals = [];

  // ⏳ اكتمال البحث الجاري (البحوث تأخذ وقتًا: js/research-tree.js)
  _gameIntervals.push(setInterval(() => {
    researchTree.checkPending();
    const done = researchTree.tick();
    if (!done) return;
    ui.showNotification(`🔬 اكتمل بحث «${done.name}» ← المستوى ${done.level}`);
    audio.playSound?.('levelup');
    if (ui.currentScreen === 'promotion' && ui._promoSubPage === 'knowledge') ui._renderKnowledgePage?.();
    ui._onSave?.();
  }, 1000));

  // تنظيف الأدوات القديمة + السوق كل دقيقة (وفحص فساد الطعام — مُقيَّد داخلياً بـ24 ساعة)
  _gameIntervals.push(setInterval(() => {
    droppedItems.cleanup();
    tradeMarket.cleanup();
    const houseLevel = ui._landsState?.['b1']?.level || 1;
    if (economy.checkFoodSpoilage(houseLevel)) {
      ui.showNotification("🌾 فسد جزء من طعامك المتراكم — احفظه في مخزن القلعة أو أنفقه!");
    }
  }, 60000));
  achievements._onUnlock = (a) => {
    if (achievements._silentUnlock) return;
    ui.showNotification(`🏆 إنجاز جديد: ${a.title} — استلم جائزتك من «الإنجازات»`);
    audio.playSound('levelup');
    spawnGoldBurst(window.innerWidth / 2, window.innerHeight / 2);
    ui._refreshQuickLinkDots?.();
  };
  // 🏆 مزامنة الإنجازات المطلقة مع حالة اللاعب الفعلية عند الدخول: كانت لا تتحرك
  // إلا عند الحدث التالي (لاعب في المستوى 30 يرى «اصل للمستوى 10» عند 0/10)
  achievements._silentUnlock = true;
  try {
    achievements.setProgress('player_level', economy.level || 1);
    achievements.setProgress('army_level', army.unitLevel || 1);
    achievements.setProgress('prestige', prestige.level || 0);
    achievements.setProgress('oases', oasisManager.capturedCount || 0);
    achievements.setProgress('weapon_max', Math.max(0, ...army.weapons.map(w => w.level || 0)));
    achievements.setProgress('upgrade_damage', upgradeTree.getLevel('army'));
    achievements.setProgress('upgrade_defense', upgradeTree.getLevel('defense'));
    achievements.setProgress('upgrade_capacity', upgradeTree.getLevel('trade'));
    achievements.setProgress('upgrade_speed', upgradeTree.getLevel('knowledge'));
  } catch { /* مزامنة تحسينية فقط */ }
  achievements._silentUnlock = false;


  // توصيل القصة — عرض مشاهد الفصل التالي بعد إكمال الفصل الحالي
  storyManager._onChapterComplete = (chapter) => {
    // مكافآت إضافية: Hero XP, Army Levels, Knowledge, Training
    if (chapter.reward.heroXp) hero.addXp(chapter.reward.heroXp);
    // مستويات الجيش والمعرفة والموارد يمنحها الخادم (storyManager.applyServerClaim)
    saveToDB(); persistGameSession(economy, village, army);

    // تشغيل مشهد النصر
    storyManager.playVictoryScene().then(() => {
      if (storyManager.hasMoreScenes()) {
        setTimeout(() => {
          ui.showStoryScene(() => { }, { limit: 1 });
        }, 1500);
      }
    });
  };

  storyManager._onVillageUnlocked = (village) => {
    ui.showNotification(`🗺️ تم فتح قرية جديدة: ${village.name}`);
  };

  storyManager._onChapterScenesShow = (callback) => {
    ui.showStoryScene(callback);
  };

  storyManager._onSceneWatched = (_sceneId) => {
    achievements.updateProgress('story_scenes', 1);
  };

  // 🦅 ربط مشاهد الـ Boss — تحويل القصة إلى وضع قتال الزعيم
  storyManager._onBossFight = (bossId) => {
    // لا تقاطع أوضاع اللعب الخاصة (استخراج، حشد، كهف)
    if (world._activeMode) { return; }
    // تشغيل حوار الزعيم أولاً
    storyManager.playBossDialogue().then(() => {
      ui.showNotification(`⚔️ معركة الزعيم: ${bossId}!`);
      const chapter = storyManager.currentChapterData;
      if (chapter && chapter.village) {
        const includeBoss = true;
        // 📖 معركة الزعيم خاصة: لا يظهر فيها للاعبين الآخرين على العالم المفتوح
        world._campaignMode = true;
        world._pvpDisabled = true;
        world.spawnCampaignMonsters(chapter.village, includeBoss);
        const canvas = document.getElementById("gameCanvas");
        if (canvas) canvas.classList.remove("hidden");
        const worldButtons = document.getElementById("world-buttons");
        if (worldButtons) worldButtons.classList.remove("hidden");
        world.enterWorldMap();
      }
    });
  };

  hero._onLevelUp = (lvl) => {
    ui.showNotification(`🦸 البطل وصل المستوى ${lvl}!`);
    audio.playSound('hero_levelup');
  };

  hero._onAbilityUnlock = (key) => {
    ui.showNotification(`🔓 قدرة جديدة: ${key} متاحة!`);
    audio.playSound('ability');
  };



  // ربط الأحداث (EventManager) بالاقتصاد والعالم والواحات للمضاعفات
  economy._events = events;
  world._events = events;
  oasisManager._events = events;

  // ربط بونص XP من Prestige
  economy._prestige = prestige;

  // توصيل Prestige
  prestige._onPrestige = (lvl) => {
    ui.showNotification(`🔄 Prestige ${lvl}! القوة تتضاعف!`);
    achievements.updateProgress('prestige', 1);
    saveToDB(); persistGameSession(economy, village, army);
    syncVitals(world);
    if (world.leader) world.leader.hp = world.leader.maxHp;
  };

  // توصيل Tutorial
  tutorial._onComplete = () => {
    window._firstBuildingAt = Date.now(); // تؤخَّر بعدها نافذة المكافأة اليومية قليلًا
    // 🎁 هدية الترحيب مرة واحدة: تريه ما وصله ومكافآت خطواته الأولى وأول هدف
    setTimeout(() => {
      import('./ui/welcome-gift.js').then(({ showWelcomeGift }) => {
        if (ui.currentScreen === 'territories' && !world._activeMode) showWelcomeGift(ui, { username: PLAYER_USERNAME });
      }).catch(() => {});
    }, 900);
  };

  // زر كتم الصوت
  const muteBtn = document.getElementById('mute-btn');
  if (muteBtn) {
    const muteIcon = document.getElementById('mute-icon') || muteBtn;
    const muteLabel = document.getElementById('mute-label');
    muteBtn.onclick = () => {
      audio.toggleMute();
      if (muteIcon !== muteBtn) muteIcon.textContent = audio.muted ? '🔇' : '🔊';
      else muteBtn.textContent = audio.muted ? '🔇' : '🔊';
      if (muteLabel) muteLabel.textContent = audio.muted ? 'تشغيل الصوت' : 'كتم الصوت';
      audio.playSound('click');
    };
  }

  // لوحة البطل
  const heroPanel = document.getElementById('hero-panel');
  const heroCloseBtn = document.getElementById('hero-close-btn');
  const heroToggleBtn = document.getElementById('hero-toggle-btn');
  if (heroCloseBtn) {
    heroCloseBtn.onclick = () => {
      if (heroPanel) heroPanel.classList.add('hidden');
    };
  }
  if (heroToggleBtn) {
    heroToggleBtn.onclick = () => {
      if (heroPanel) heroPanel.classList.toggle('hidden');
      audio.playSound('click');
    };
  }

  // أزرار قدرات البطل (لوحة البطل الكاملة + شريط سريع عائم أثناء القتال)
  const heroAbilityBtns = {
    'hero-ability-1': 'heal',
    'hero-ability-2': 'powerStrike',
    'hero-ability-3': 'shield',
    'hero-ability-4': 'rally',
    'hero-quick-1': 'heal',
    'hero-quick-2': 'powerStrike',
    'hero-quick-3': 'shield',
    'hero-quick-4': 'rally',
  };

  for (const [btnId, abilityKey] of Object.entries(heroAbilityBtns)) {
    const btn = document.getElementById(btnId);
    if (btn) {
      btn.onclick = () => {
        // 💚 العلاج يشفي القائد على الخريطة: كان يزيد رقمًا في لوحة البطل لا يُستعمل في القتال
        const ab = hero.abilities[abilityKey];
        const ready = ab?.unlocked && !(ab.cooldown > 0);
        if (ready && abilityKey === "heal" && !canHeal(world)) { ui.showNotification(healRefusal(world)); return; }
        if (ready && abilityKey !== "heal" && world.mode === "battle_royale") { ui.showNotification("⚔️ قدرات البطل لا تعمل في المعركة الملكية: الجميع متساوون"); return; }
        if (hero.useAbility(abilityKey)) {
          const healed = abilityKey === "heal" ? healHero(world, world.leader.maxHp * HERO_HEAL_RATIO) : 0;
          window._dkServerActions?.syncHeroAbility?.(abilityKey);
          audio.playSound('ability');
          const abilityNames = {
            heal: '💚 علاج البطل',
            powerStrike: '⚡ ضربة قوية',
            shield: '🛡️ درع الحماية',
            rally: '📯 نداء الحرب'
          };
          const abilityDescs = {
            heal: `+${healed} HP`,
            powerStrike: `ضربتك على الوحوش ×1.8 لمدة 8 ث`,
            shield: `دفاع +15 لمدة 8 ث`,
            rally: `ضرر جنودك +30% لمدة 10 ث`
          };
          ui.showNotification(`${abilityNames[abilityKey] || '⚡ قدرة'} — ${abilityDescs[abilityKey] || ''}`);
          if (btn) {
            btn.classList.add('ability-flash');
            setTimeout(() => btn.classList.remove('ability-flash'), 600);
          }
        } else {
          audio.playSound('error');
        }
      };
    }
  }

  // تحديث واجهة البطل كل ثانية
  const heroInterval = setInterval(() => {
    const levelLabel = document.getElementById('hero-level-label');
    const xpFill = document.getElementById('hero-xp-fill');
    const xpText = document.getElementById('hero-xp-text');
    const hpEl = document.getElementById('hero-hp');
    const dmgEl = document.getElementById('hero-dmg');
    const defEl = document.getElementById('hero-def');

    if (levelLabel) levelLabel.textContent = `المستوى ${hero.level}`;
    if (xpFill) xpFill.style.width = `${Math.min(100, (hero.xp / hero.xpToNext) * 100)}%`;
    if (xpText) xpText.textContent = `${hero.xp}/${hero.xpToNext}`;
    if (!world.running) syncVitals(world); // خارج الخريطة: الترقية تظهر في اللوحة فورًا
    if (hpEl && world.leader) hpEl.textContent = `${Math.ceil(world.leader.hp)}/${Math.round(world.leader.maxHp)}`;
    if (dmgEl) dmgEl.textContent = Math.floor(heroPveDamage(world) * heroBuffMult(world)).toLocaleString("en-US"); // ضربته الفعلية على الوحوش
    if (defEl) defEl.textContent = hero.defense;

    let anyUnlocked = false;
    for (const [btnId, abilityKey] of Object.entries(heroAbilityBtns)) {
      const btn = document.getElementById(btnId);
      const ab = hero.abilities[abilityKey];
      if (btn && ab) {
        if (ab.unlocked) anyUnlocked = true;
        btn.disabled = !ab.unlocked || ab.cooldown > 0;
        btn.classList.toggle('active-ability', ab.active);
        const descEl = btn.querySelector('.hero-ab-desc');
        if (descEl) {
          if (!ab.unlocked) descEl.textContent = `Lv.${ab.levelReq}`;
          else if (ab.cooldown > 0) descEl.textContent = `${Math.ceil(ab.cooldown)}s`;
          else descEl.textContent = 'جاهز';
        }
        const cdEl = btn.querySelector('.hero-quick-cd');
        if (cdEl) cdEl.textContent = ab.unlocked && ab.cooldown > 0 ? Math.ceil(ab.cooldown) : '';
      }
    }
    const quickbar = document.getElementById('hero-quickbar');
    if (quickbar) {
      // 💥 زر الضربة القاضية يظهر لمن معه سلاح ولو لم تُفتح قدرات البطل بعد
      const ultShown = !document.getElementById('weapon-ult-btn')?.classList.contains('hidden');
      quickbar.classList.toggle('hidden', !anyUnlocked && !ultShown);
      quickbar.classList.toggle('only-ult', !anyUnlocked);
    }
  }, 1000);
  _gameIntervals.push(heroInterval);

  // ====== Battle Royale ======
  const brBtn = document.getElementById('br-enter-btn');

  // 👥 زر "العب مع صديق" — في القائمة وفي أزرار الخريطة
  const openParty = async () => {
    const { openPartyModal } = await import('./ui/party-ui.js');
    openPartyModal(world);
  };
  document.getElementById('play-friend-btn')?.addEventListener('click', openParty);
  document.getElementById('party-world-btn')?.addEventListener('click', openParty);

  // 🎙️ صوت الفريق (WebRTC مباشر بين الأجهزة، js/voice-chat.js + js/ui/voice-ui.js)
  //   الانضمام = استماع فقط؛ حالة الميكروفون منفصلة بين اللوبي والخريطة/النمط؛
  //   مغادرة الفريق أو تغييره أو انقطاع الاتصال يغلق الصوت كاملًا.
  let voiceUI = null;
  const voice = new VoiceChat((msg) => netSync.send(msg, { queueable: false }), {
    me: () => world.username || '',
    onChange: (st) => {
      window._audio?.setVoiceDuck?.(st.speaking.some((n) => n !== ''));
      world.store?.set('voiceUI', voiceLobbyKey(st));
      voiceUI?.render();
    },
  });
  window._voiceChat = voice;
  voiceUI = mountVoiceUI(voice, world, { notify: (t) => ui.showNotification(t) });
  world.store?.on('partyCode', () => { if (voice.active) voice.stop(); voiceUI.render(); });
  const voiceInterval = setInterval(() => voiceUI.tick(), 400);
  _gameIntervals.push(voiceInterval);

  // 🦾 أداة ضبط تركيب السلاح على البطل: ?rigtuner=1
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('rigtuner')) {
    import('./ui/hero-rig-tuner.js').then((m) => m.openHeroRigTuner()).catch(() => {});
  }

  // 🎯 أهداف PvP مقترحة
  document.getElementById('pvp-targets-btn')?.addEventListener('click', async () => {
    const { openPvPTargetsPanel } = await import('./ui/pvp-targets.js');
    openPvPTargetsPanel(world);
  });

  // 🆘 زر النجدة! — يرسل موقع اللاعب لكل أعضاء قبيلته
  document.getElementById('tribe-help-btn')?.addEventListener('click', () => {
    world._sendWS({ type: 'tribe_help', x: world.leader.x, y: world.leader.y });
    ui.showNotification('🆘 أرسلت نداء النجدة إلى قبيلتك!');
  });
  world._onTribeHelp = (x, y, playerName) => {
    if (playerName !== world.username) {
      ui.showNotification(`🆘 ${playerName} يطلب النجدة! اذهب لمساعدته على الخريطة`);
      audio.playSound('levelup');
    }
  };
  const brVictoryBtn = document.getElementById('br-victory-btn');
  const brDefeatBtn = document.getElementById('br-defeat-btn');
  const brZoneWarningEl = document.getElementById('br-zone-warning');
  const brKillFeedEl = document.getElementById('br-kill-feed');
  const brVictoryScreen = document.getElementById('br-victory-screen');
  const brDefeatScreen = document.getElementById('br-defeat-screen');
  const brAliveCount = document.getElementById('br-alive-count');
  const brTotalCount = document.getElementById('br-total-count');
  const brVictoryStats = document.getElementById('br-victory-stats');
  const brDefeatStats = document.getElementById('br-defeat-stats');
  const brEvacuateBtn = document.getElementById('br-evacuate-btn');

  if (brEvacuateBtn) {
    brEvacuateBtn.addEventListener('click', () => {
      if (world && world._doBRExtraction) world._doBRExtraction();
    });
  }

  if (brBtn) {
    brBtn.addEventListener('click', () => {
      // إخفاء واجهة القائمة وإظهار Canvas
      document.getElementById("gameCanvas")?.classList.remove("hidden");
      const topBar = document.getElementById("top-bar");
      const bottomBar = document.getElementById("bottom-bar");
      const subBar = document.getElementById("sub-bar");
      const content = document.getElementById("screen-content");
      const worldButtons = document.getElementById("world-buttons");
      const quickPanel = document.getElementById("quick-panel");
      if (topBar) topBar.style.display = "none";
      if (subBar) subBar.style.display = "none";
      if (quickPanel) quickPanel.style.display = "none";
      if (bottomBar) bottomBar.style.display = "none";
      if (content) content.style.display = "none";
      if (worldButtons) worldButtons.classList.remove("hidden");
      // ⚠️ كان المحرك لا يبدأ هنا: initBR يغيّر الحالة فقط، فلا يُهيّأ الـcanvas
      // (يبقى 300×150) ولا تعمل حلقة الرسم ولا يُربط زر الخروج — شاشة سوداء بلا مخرج.
      if (!world.running) world.start();
      world.initBR();
      world.startBRMatch(); // ينقل البطل إلى نقطة البداية، فالتوسيط بعده لا قبله
      world.recenterCamera?.();
      ui.showNotification('🚀 بدأت المعركة الملكية! كن آخر من يبقى!');
    });
  }

  let brWins = window._brWins || 0;
  let brKillsTotal = window._brKills || 0;
  window._brWinsGlobal = brWins;
  window._brKillsGlobal = brKillsTotal;
  delete window._brWins;
  delete window._brKills;

  const onBRMatchEnd = (result) => {
    if (result.winner) {
      brWins++;
      brKillsTotal += result.kills || 0;
      if (brVictoryScreen) brVictoryScreen.classList.remove('hidden');
      const isExtraction = result.reason === "extraction";
      celebrate(isExtraction ? 'extraction' : 'br_win', `${result.kills || 0} قتل ⚔️`);
      const icon = isExtraction ? "🚁" : "👑";
      const titleText = isExtraction ? "إخلاء ناجح!" : "أنت الفائز!";
      if (brVictoryStats) {
        brVictoryStats.textContent = isExtraction
          ? `🚁 هربت مع ${result.kills || 0} قتل!`
          : `🏆 قضيت على ${result.kills || 0} أعداء`;
      }
      const titleEl = brVictoryScreen?.querySelector('h2');
      if (titleEl) titleEl.textContent = titleText;
      const iconEl = brVictoryScreen?.querySelector('.victory-icon');
      if (iconEl) iconEl.textContent = icon;
      // 🛡️ مسار الإخلاء (extraction) يطلب مكافأته بالفعل في world.js._doBRExtraction() —
      // لا نكررها هنا؛ فقط "آخر لاعب صامد" يطلب المكافأة الثابتة من هذا المسار.
      // المكافأة تُطلب من الخادم (حد أقصى يومي) بدل تطبيقها محلياً مباشرة —
      // انظر server/logic/battleRoyaleRewards.js
      if (result.reason !== "extraction" && world._requestBRReward) {
        world._requestBRReward(
          100 + (result.kills || 0) * 10,
          50 + (result.kills || 0) * 5,
          result.kills || 0,
        );
      }
      if (reputation) {
        const r = reputation.addScore(10 + (result.kills || 0) * 2, "br_win");
        if (r.changed) ui.showNotification(`${reputation.getTitle().icon} أصبحت ${r.newTitle}!`);
      }
      saveToDB(); persistGameSession(economy, village, army);
      networkManager.post(`/api/players/${encodeURIComponent(PLAYER_USERNAME)}`, {
        brWins, brKills: brKillsTotal, last_active: Date.now()
      }, { timeout: 5000, retries: 1 }).catch(() => { });
      ui.updateTopBar();
    } else {
      if (brDefeatScreen) brDefeatScreen.classList.remove('hidden');
      if (brDefeatStats) brDefeatStats.textContent = (result.kills || 0) > 0 ? `⚔️ أسقطت ${result.kills} ${result.kills === 1 ? "عدوًا" : "أعداء"} قبل سقوطك` : "لم تُسقط أحدًا هذه المرة — حاول مجددًا!";
      saveToDB(); persistGameSession(economy, village, army);
    }
  };
  world._onBRMatchEnd = onBRMatchEnd;
  netSync.onBRMatchEnd = onBRMatchEnd;
  // ربط شاشة الخسارة
  world._onWipe = () => {
    audio.playSound('hit');
  };

  store.on('notification', (data) => {
    if (!data || !data.text) return;
    // 🧱 إشعارات الخريطة تبقى فيها: ما يصل منها والخريطة مغلقة لا يظهر فوق الأراضي،
    // وما ظهر على الخريطة يُزال عند الخروج منها (WorldMap.stop)
    const onMapNow = !!world.running;
    if (data.scope === 'map' && !onMapNow) return;
    ui.notifier.show(data.text, undefined, undefined, onMapNow ? { scope: 'map' } : null);
    if (data.text.includes('المنطقة تتصغر') && brZoneWarningEl) {
      brZoneWarningEl.classList.remove('hidden');
      clearTimeout(brZoneWarningEl._hideTimer);
      brZoneWarningEl._hideTimer = setTimeout(() => {
        if (brZoneWarningEl) brZoneWarningEl.classList.add('hidden');
      }, 2500);
    }
  });

  if (brVictoryBtn) {
    brVictoryBtn.addEventListener('click', async () => {
      if (brVictoryScreen) brVictoryScreen.classList.add('hidden');
      await world.exitWorldMap();
    });
  }

  if (brDefeatBtn) {
    brDefeatBtn.addEventListener('click', async () => {
      if (brDefeatScreen) brDefeatScreen.classList.add('hidden');
      await world.exitWorldMap();
    });
  }

  let brLastFeedLen = 0;
  world._onBRKillFeed = (feed) => {
    if (!brKillFeedEl) return;
    if (feed.length === brLastFeedLen) return;
    brLastFeedLen = feed.length;
    brKillFeedEl.textContent = '';
    for (const k of feed) {
      if (k.time > 0) {
        const div = document.createElement('div');
        div.className = 'kill-msg';
        div.textContent = k.text;
        brKillFeedEl.appendChild(div);
      }
    }
  };

  store.on('players', (list) => {
    ui._lastPlayerList = list;
    ui.updatePlayerPanel(list);
    if (world.mode !== 'battle_royale') return;
    if (brAliveCount && brTotalCount && !world._brCount) { // الخادم يعدّ معنا الخصوم الآليين
      const { alive, total } = brHeadcount(list, world.username, (world.leader?.hp || 0) > 0);
      brAliveCount.textContent = alive;
      brTotalCount.textContent = total;
    }
  });

  // تشغيل الأحداث الدورية
  const TICK_INTERVAL = 15000; // 15 ثانية لكل tick
  // 🏜️ معدلات تعافي العطش/الحرارة داخل الواحة (أسرع من الاستنزاف لتشجيع العودة)
  const THIRST_RECOVERY_PER_SEC = 3;
  const HEAT_COOLDOWN_PER_SEC = 2;
  let eventTimer = 0;
  let lastTickTime = performance.now();

  // Self-correcting tick loop — يعوّض الـ drift تلقائياً
  let tickTimer = null;
  let expectedTickTime = performance.now();

  function scheduleNextTick() {
    const now = performance.now();
    const drift = now - expectedTickTime;
    const nextDelay = Math.max(0, TICK_INTERVAL - drift);
    expectedTickTime += TICK_INTERVAL;
    tickTimer = setTimeout(runGameTick, nextDelay);
  }

  function runGameTick() {
    const now = performance.now();
    // 🛡️ حد أقصى 60 ثانية لـ dt — التبويب المُعلَّق في الخلفية (background tab
    // throttling) أو نوم الجهاز يمكن أن يجعل الفارق الحقيقي دقائق أو ساعات؛
    // بدون هذا الحد كانت oasisManager.tick تضرب دخل الواحات بـdt ضخماً فتمنح
    // كمية هائلة من الذهب دفعة واحدة (نفس علة دخل الغياب في نقطة الدخول).
    const dt = Math.min((now - lastTickTime) / 1000, 60);
    lastTickTime = now;

    // استرداد تدريجي لعقوبة PvP بعد الخسائر (pvpPenalty مستقلة عن مضاعف الدخل)
    if (economy.pvpPenalty < 1) {
      economy.pvpPenalty = Math.min(1, economy.pvpPenalty + 0.01);
    }

    // 🔨 سرعة البناء من بحوث «التجارة» + ⛏️ إنتاج خزانة الموارد
    if (researchTree) {
      village.buildSpeedMult = 1 + (researchTree.getEffects().buildSpeed / 100);
    }
    if (kingdomBuildings) kingdomBuildings.tick(dt);
    if (investments) investments.tick(dt);

    // تحديث الاقتصاد والقرية والواحات
    economy.tick();
    village.update(dt);
    economy.refreshIncome(village);
    oasisManager.tick(dt);
    allianceManager.tickRaidCooldown(dt);
    if (warManager) warManager.tick(dt);
    hero.tick(dt);

    // 🏜️ العطش والحرارة يتعافيان فقط داخل الواحة (خارج شاشة الخريطة)
    if (!world.running) {
      economy.restoreThirst(THIRST_RECOVERY_PER_SEC * dt);
      economy.coolDown(HEAT_COOLDOWN_PER_SEC * dt);
    }

    // الأحداث
    eventTimer += dt;
    events.update(dt);

    // تتبع إنجازات القوة — قيمة مطلقة (setProgress) لا تراكمية: العتبات
    // 10K/40K/250K/1M على مقياس UPS، والتراكم كان يبلغها بعدة ترقيات صغيرة
    const curPower = economy.power;
    achievements.setProgress('power', curPower);

    // بدء أحداث عشوائية كل 5 دقائق
    if (eventTimer > 300) {
      eventTimer = 0;
      if (events.getActiveEvents().length === 0) {
        const available = events.getRandomPool();
        if (available.length > 0) {
          const pick = available[Math.floor(Math.random() * available.length)];
          events.startEvent(pick.id);
          ui.showNotification(`🎊 حدث جديد: ${pick.title} — ${pick.desc}`);
        }
      }
    }

    // إعادة تعيين عدادات التحديات اليومية عند تغيير اليوم
    if (world.sessionStats && world._lastChallengeDate !== new Date().toDateString()) {
      world.sessionStats.upgradesToday = 0;
      world.sessionStats.pvpWins = 0;
      world.sessionStats.kills = 0;
      world.sessionStats.coinsEarned = 0;
      world._lastChallengeDate = new Date().toDateString();
    }

    // مزامنة مستوى مباني الأراضي مع أنظمة اللعبة
    if (ui._landsState) {
      const b1 = ui._landsState['b1'];
      const b2 = ui._landsState['b2'];
      const b3 = ui._landsState['b3'];
      const b4 = ui._landsState['b4'];
      if (b1 && b1.state === 'built') {
        if (researchTree) researchTree.palaceLevel = b1.level || 1;
      }
      if (b2) {
        army.barracksLevel = b2.level || 1;
        army.unitsCount = army.getMaxUnits(b2.level || 1);
      }
      if (b3 && b3.state === 'built' && b3.level > 0) {
        economy.b3GoldBonus = 1 + (b3.level - 1) * 0.10;
      }
      if (b4 && b4.state === 'built' && b4.level > 0) {
        army.b4TrainingBonus = 1 + (b4.level - 1) * 0.05;
        if (researchTree) researchTree.academyLevel = b4.level || 0;
      }
    }
    // 🏛️ بوابات البحث: كانت تُقرأ من مباني القرية فقط (b1/b4)، فمبنى
    // «خيمة الحكيم» (researchAcademy) و«بيت الزعيم» (chiefPalace) في شاشة مباني
    // المملكة كانا بلا أي أثر رغم تكلفتهما الحقيقية. نأخذ الأعلى من النظامين
    // حتى تحسب ترقية اللاعب في أي من الشاشتين ولا يُهدر أي مسار.
    if (researchTree && kingdomBuildings) {
      researchTree.academyLevel = Math.max(
        Number(researchTree.academyLevel) || 0,
        Number(kingdomBuildings.getLevel("researchAcademy")) || 0
      );
      researchTree.palaceLevel = Math.max(
        Number(researchTree.palaceLevel) || 1,
        Number(kingdomBuildings.getLevel("chiefPalace")) || 0
      );
    }
    // تطبيق تأثيرات البحوث على الاقتصاد
    if (researchTree) {
      const effects = researchTree.getEffects();
      economy.researchGoldBonus = 1 + (effects.goldProduction / 100);
      economy.researchDefenseBonus = effects.defensePercent;
      economy.researchDodge = effects.dodgePercent;
    }
    // تطبيق تأثيرات شجرة الترقيات (المعرفة)
    if (upgradeTree) {
      economy.knowledgeGoldBonus = 1 + (upgradeTree.getEffect('knowledge') / 100);
      economy.tradeIncomeBonus = 1 + (upgradeTree.getEffect('trade') / 100);
    }

    // استهلاك الطعام للجيش — «التحمّل» (endurancePercent) يقلل صيانة الجيش (حتى 50%)
    const endurancePercent = researchTree ? researchTree.getEffects().endurancePercent : 0;
    if (world.leader && world.running) {
      const aliveUnits = world.armyUnits.filter(u => u.hp > 0).length;
      // 0.25 لكل وحدة (كان 0.5): 8 وحدات = 8 طعام/دقيقة بدل 16، حتى لا ينفد رصيد
      // الطعام الترحيبي في ~12 دقيقة ويفقد الجيش صحته قبل أن يبني اللاعب مصدر طعام
      const foodCost = Math.ceil(aliveUnits * 0.25 * (1 - Math.min(0.5, endurancePercent / 100)));
      if (economy.food >= foodCost) {
        economy.addRaw("food", -foodCost);
      } else {
        economy.food = 0;
        starve(world);
      }
    }

    saveToDB(); persistGameSession(economy, village, army); // يحفظ فقط إذا كان هناك تغيير (dirty flag)

    // جدولة الـ tick التالي
    scheduleNextTick();
  }

  // بدء الـ tick loop
  scheduleNextTick();

  // تشغيل حدث Gold Rush كبداية
  setTimeout(() => {
    events.startEvent('gold_rush');
    ui.showNotification('🎊 🏆 انهيار الذهب! الذهب من الوحوش ×2!');
  }, 60000);

  // إتاحة تنظيف الفواصل من خارج الدالة
  let _keydownHandler;
  window._cleanupGameIntervals = () => {
    for (const id of _gameIntervals) { clearInterval(id); }
    _gameIntervals.length = 0;
    if (tickTimer) { clearTimeout(tickTimer); tickTimer = null; }
    if (_keydownHandler) { document.removeEventListener('keydown', _keydownHandler); _keydownHandler = null; }
    const pvpModal = document.getElementById("pvp-defeat-modal");
    if (pvpModal) {
      const returnBtn = document.getElementById("pvp-defeat-return-btn");
      if (returnBtn && returnBtn._pvpCountdown) { clearInterval(returnBtn._pvpCountdown); returnBtn._pvpCountdown = null; }
    }
  };

  // اختصارات لوحة المفاتيح
  _keydownHandler = (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    switch (e.key) {
      case 'm': case 'M': document.getElementById('mute-btn')?.click(); break;
      case 'h': case 'H': document.getElementById('hero-toggle-btn')?.click(); break;
      case 'b': case 'B': document.getElementById('br-enter-btn')?.click(); break;
      case 'Escape': ui.closeQuickPanel(); if (world && world.exitWorldMap) world.exitWorldMap(); else ui.exitWorldMap?.(); break;
      case 'i': case 'I': ui.showScreen('inventory'); break;
      case 'q': case 'Q': ui.showScreen('quests'); break;
      case 'a': case 'A': ui.showScreen('achievements'); break;
      case 'p': case 'P': ui.showScreen('prestige_panel'); break;
      case 'c': case 'C': ui.showScreen('challenges'); break;
      case '1': document.getElementById('hero-ability-1')?.click(); break;
      case '2': document.getElementById('hero-ability-2')?.click(); break;
      case '3': document.getElementById('hero-ability-3')?.click(); break;
      case '4': document.getElementById('hero-ability-4')?.click(); break;
      case '5': document.getElementById('weapon-ult-btn')?.click(); break;
      case 'u': case 'U': document.getElementById('panel-toggle')?.click(); break;
      case 'f': case 'F': document.getElementById('fullscreen-btn')?.click(); break;
      case 'e': case 'E': document.getElementById('br-evacuate-btn')?.click(); break;
    }
  };
  document.addEventListener('keydown', _keydownHandler);

  // تحقق من حالة قاعدة البيانات
  networkManager.checkHealth().then(h => {
    if (h?.storage === "sqlite") {
      if (import.meta.env?.DEV) { console.log("💾 [DB] قاعدة البيانات متصلة ✅"); }
      ui.setDbStatus(true);
    } else {
      errorLogger.logWarning("checkHealth", "قاعدة البيانات غير متصلة — الحفظ في الذاكرة مؤقتاً");
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && world?.engine) {
      world.engine.setTargetFPS(4);
    } else if (world?.engine) {
      world.engine.setTargetFPS(window.__dkTargetFps || 60);
    }
  });

  // زر «حاول مجدداً» له onclick في index.html (يمسح الذاكرة المؤقتة ثم يعيد التحميل)

  window.addEventListener("beforeunload", () => {
    try { saveGame(economy, village, army); saveToDB(); persistGameSession(economy, village, army); } catch { }
  });
}


const loadingTimer = setTimeout(() => {
  // شاشة الدخول تنتظر تدخّل المستخدم — ليست فشلاً. كان المؤقت يعلن الخطأ
  // بينما اللعبة تعمل، فيرى من لم يسجّل بعد "تعذر تحميل اللعبة".
  if (window.__dkAwaitingLogin) return;
  errorLogger.logWarning("init", "تجاوز التحميل 20 ثانية — عرض شاشة الخطأ");
  showLoadingError();
}, 20000);

init().then(() => clearTimeout(loadingTimer)).catch(err => {
  clearTimeout(loadingTimer);
  errorLogger.logError({ type: 'initFailed', message: 'فشل تهيئة اللعبة', stack: err?.stack, original: err?.message });
  showLoadingError();
});
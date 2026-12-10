// @vitest-environment jsdom
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// ═══════════════════════════════════════════════════════════════════
// 🧭 فحص استكشافية أنظمة التطوير (Discoverability)
// يقلع GameUI الحقيقي على index.html الحقيقي ثم يفتح كل مدخل تطوير
// ويرصد أي استثناء. الغرض: إثبات أن كل نظام تطوير يصل إليه اللاعب
// فعلياً، وأن فتح شاشته لا يرمي خطأ.
// ═══════════════════════════════════════════════════════════════════

const errors = [];
const origError = console.error;
const origWarn = console.warn;

let ui;
let economy;

beforeAll(async () => {
  const html = fs.readFileSync(path.resolve('index.html'), 'utf8');
  document.body.innerHTML = html
    .match(/<body[^>]*>([\s\S]*)<\/body>/i)[1]
    .replace(/<script[\s\S]*?<\/script>/gi, '');

  console.error = (...a) => { errors.push(a.join(' ')); };
  console.warn = (...a) => { errors.push(a.join(' ')); };

  const [{ GameEconomy }, { GameVillage }, { GameArmy }, { UpgradeTree }, { ResearchTree },
    { OasisManager }, { AllianceManager }, { AchievementManager }, { DailyLoginManager },
    { PrestigeManager }, { InventoryManager }, { EventManager }, { TutorialManager },
    { QuestManager }, { StoryManager }, { ReputationManager }, { GameStore },
    { NotificationManager }, { GameUI }] = await Promise.all([
    import('../js/economy.js'), import('../js/village.js'), import('../js/army.js'),
    import('../js/upgrade-tree.js'), import('../js/research-tree.js'),
    import('../js/oasis-manager.js'), import('../js/alliance-manager.js'),
    import('../js/achievements.js'), import('../js/daily-login.js'),
    import('../js/prestige.js'), import('../js/inventory.js'), import('../js/events.js'),
    import('../js/tutorial.js'), import('../js/quests.js'), import('../js/story-manager.js'),
    import('../js/reputation-manager.js'), import('../js/game-store.js'),
    import('../js/notification-manager.js'), import('../js/ui/ui-core.js'),
  ]);

  economy = new GameEconomy();
  const village = new GameVillage(economy);
  const army = new GameArmy(economy);
  const upgradeTree = new UpgradeTree(economy);
  const researchTree = new ResearchTree(economy);
  const oasisManager = new OasisManager(economy);
  const allianceManager = new AllianceManager(economy);
  const achievements = new AchievementManager(economy);
  const dailyLogin = new DailyLoginManager(economy);
  const storyManager = new StoryManager(economy, village, army, allianceManager, null);
  const prestige = new PrestigeManager(economy, village, army, storyManager);
  const inventory = new InventoryManager(economy);
  const events = new EventManager();
  const tutorial = new TutorialManager();
  const store = new GameStore();
  const quests = new QuestManager(economy, army, village);
  const reputation = new ReputationManager();
  const notifier = new NotificationManager();

  window._storyManager = storyManager;
  window._investments = null;

  const world = {
    running: false, leader: null, armyUnits: [], monsters: [], otherPlayers: new Map(),
    bandits: [], canvas: document.getElementById('gameCanvas'),
    getEquippedWeaponPower: () => 0,
  };

  ui = new GameUI(village, army, economy, world, oasisManager, upgradeTree, researchTree,
    allianceManager, achievements, dailyLogin, prestige, inventory, events, tutorial,
    store, quests, null, notifier, reputation);
  ui._tradeMarket = null;
});

afterAll(() => {
  console.error = origError;
  console.warn = origWarn;
  // أوقف أي مؤقتات بدأت مع الحلقة العلوية
  vi.useRealTimers();
});

function openScreen(name) {
  const before = errors.length;
  ui.showScreen(name);
  const fresh = errors.slice(before);
  return fresh;
}

const SCREENS = [
  'territories', 'promotion', 'ranking', 'war', 'alliance',
  'achievements', 'inventory', 'events_panel', 'prestige_panel',
  'daily', 'oases', 'quests', 'mystats', 'settings', 'market', 'cosmetics_shop',
  'progression_guide',
];

describe('🧭 كل شاشة تطوير تُفتح بلا أخطاء', () => {
  for (const name of SCREENS) {
    it(`تُفتح شاشة ${name}`, () => {
      const fresh = openScreen(name);
      expect(fresh, `أخطاء عند فتح ${name}: ${fresh.join(' | ')}`).toEqual([]);
    });
  }
});

describe('🧭 مداخل التطوير داخل مركز التطوير', () => {
  it('مركز التطوير يعرض كل مسارات التطوير القابلة للوصول', () => {
    openScreen('promotion');
    ui._promoSubPage = null;
    ui.renderPromotion();
    const grid = document.getElementById('promo-hub-grid');
    const ids = [...grid.querySelectorAll('.dk-tile')].map(el => el.textContent).join(' | ');
    // الأنظمة التي يجب أن يصلها اللاعب من مركز التطوير
    for (const label of ['الأسلحة', 'ساحة الجيش', 'المعرفة', 'مباني المملكة', 'الاستثمار', 'المتجر']) {
      expect(ids, `مدخل مفقود: ${label}`).toContain(label);
    }
  });

  it('كل بطاقة في المركز تُفتح بلا خطأ', () => {
    openScreen('promotion');
    ui._promoSubPage = null;
    ui.renderPromotion();
    const tiles = [...document.querySelectorAll('#promo-hub-grid .dk-tile')];
    expect(tiles.length).toBeGreaterThanOrEqual(6);
    for (const tile of tiles) {
      const before = errors.length;
      tile.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      const fresh = errors.slice(before);
      expect(fresh, `بطاقة «${tile.textContent.trim().slice(0, 20)}»: ${fresh.join(' | ')}`).toEqual([]);
      // أغلق أي طبقة فُتحت
      document.getElementById('iv-overlay')?.remove();
      document.getElementById('kb-overlay')?.remove();
      document.getElementById('shop-overlay')?.remove();
      document.getElementById('weapons-library-overlay')?.remove();
      document.getElementById('army-yard-overlay')?.remove();
      ui._promoSubPage = null;
      ui.renderPromotion();
    }
  });

  it('صفحة المعرفة تعرض شجرتي الترقيات والبحوث', () => {
    openScreen('promotion');
    ui._promoSubPage = 'knowledge';
    ui.renderPromotion();
    const tabs = [...document.querySelectorAll('.knowledge-tab')].map(b => b.textContent);
    expect(tabs.join(' ')).toContain('الترقيات');
    expect(tabs.join(' ')).toContain('شجرة البحوث');
    // شجرة البحوث هي التبويب الافتراضي: عقد مرئية لكل مهارة
    expect(document.querySelectorAll('#research-tree .rt-node').length).toBeGreaterThan(0);
    ui._knowledgeTab = 'upgrades';
    ui._renderKnowledgePage();
    expect(document.querySelectorAll('#upgrade-grid .upgrade-card, #upgrade-grid > *').length).toBeGreaterThan(0);
  });
});

describe('🧭 شريط الأيقونات السريعة يغطي بقية الأنظمة', () => {
  it('كل مدخل سريع يعمل ويصل لشاشته', () => {
    // الأيقونات تُفتح تدريجيًا بالمستوى؛ نختبرها كلها عند مستوى متقدم
    const lvl = economy.level;
    economy.level = 95;
    openScreen('territories');
    economy.level = lvl;
    const btns = [...document.querySelectorAll('#dk-icon-row .dk-icon-btn')];
    expect(btns.length).toBeGreaterThanOrEqual(8);
    for (const btn of btns) {
      const before = errors.length;
      btn.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      const fresh = errors.slice(before);
      const label = btn.querySelector('.dk-icon-label')?.textContent || '?';
      expect(fresh, `مدخل «${label}»: ${fresh.join(' | ')}`).toEqual([]);
      document.getElementById('hero-panel')?.classList.add('hidden');
    }
  });
});


describe('🧭 دليل التطور يغطي كل أنظمة التطوير', () => {
  it('يعرض كل المسارات ويذكر مكان كل واحد منها', () => {
    const fresh = openScreen('progression_guide');
    expect(fresh, fresh.join(' | ')).toEqual([]);
    const body = document.getElementById('pg-body');
    const text = body.textContent;
    for (const label of ['مباني القرية','الفصول والانتقال','الجيش والتدريب','الأسلحة والنجوم','الواحات','الاستثمار','شجرة الترقيات','شجرة البحوث','مباني المملكة السيادية','إعادة الميلاد','التحالف','الحرب القبلية']) {
      expect(text, 'مسار مفقود في الدليل: ' + label).toContain(label);
    }
    expect(body.querySelectorAll('.pg-open-btn').length).toBeGreaterThanOrEqual(12);
  });

  it('كل زر «افتح» في الدليل يعمل بلا خطأ', () => {
    openScreen('progression_guide');
    const btns = [...document.querySelectorAll('#pg-body .pg-open-btn')];
    for (const b of btns) {
      const before = errors.length;
      b.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
      const fresh = errors.slice(before);
      expect(fresh, 'زر «' + b.textContent.trim() + '»: ' + fresh.join(' | ')).toEqual([]);
      document.getElementById('iv-overlay')?.remove();
      document.getElementById('kb-overlay')?.remove();
      document.getElementById('shop-overlay')?.remove();
      document.getElementById('weapons-library-overlay')?.remove();
      document.getElementById('army-yard-overlay')?.remove();
      document.getElementById('hero-panel')?.classList.add('hidden');
      ui._promoSubPage = null;
    }
  });
});

/**
 * 👑 ui-kingdom-screens.js — توحيد تصميم: السوق · المهام · الإنجازات
 *
 * كانت الشاشات الثلاث تُبنى بـ<p class="panel-header"> قديم داخل .screen-panel،
 * بينما الشاشات الخمس الكبرى تستخدم .dk-screen + .dk-title-bar + بطاقات عاجية
 * بإطار ذهبي. الفرق كان ظاهراً فوراً عند التنقل بين التبويبات.
 *
 * هذه الوحدة تعيد بناء «هيكل» الشاشات الثلاث فقط (عنوان + لوحة مصوّرة + شريط
 * أدوات)، وتترك كل دوال العرض القائمة تعمل كما هي عبر نفس المعرّفات
 * (#achievements-list · #quests-content · #market-content · #market-*-ids).
 * لا منطق لعب هنا إطلاقاً — طبقة عرض صافية.
 */

import { escapeHtml } from "../dom-utils.js";
import { itemIconSrc } from "./ui-item-icons.js";
import { ITEM_DEFS } from "../inventory.js";

/** أيقونة العنصر: صورة حقيقية إن توفّرت، وإلا إيموجي العنصر كخطة بديلة */
function itemVisual(listing) {
  const src = itemIconSrc(listing.itemId || listing.itemName);
  if (src) {
    return `<img src="${src}" alt="${escapeHtml(listing.itemName || '')}" loading="lazy" draggable="false">`;
  }
  return `<span class="s10-market-emoji">${escapeHtml(listing.itemIcon || '📦')}</span>`;
}

const BANNERS = {
  market: 'screenMarket',
  quests: 'screenQuests',
  achievements: 'screenAchievements',
};

function bannerURL(key) {
  try {
    if (typeof ImageResolver === 'undefined') return '';
    return ImageResolver.src(key) || '';
  } catch {
    return '';
  }
}

function shell({ title, subtitle, bannerKey, chipId, chipLabel }) {
  const div = document.createElement('div');
  div.className = 'dk-screen s10-screen';
  const url = bannerURL(bannerKey);
  div.innerHTML = `
    <div class="dk-title-bar">
      <span class="dk-title-diamond"></span>
      <span class="dk-title-text">${title}</span>
      <span class="dk-title-diamond"></span>
    </div>
    <div class="s10-hero"${url ? ` style="background-image:url('${url}')"` : ''}>
      <div class="s10-hero-inner">
        <div class="s10-hero-copy">${subtitle}</div>
        ${chipId ? `<div class="s10-hero-chip" id="${chipId}"><span dir="ltr">${chipLabel || '0'}</span></div>` : ''}
      </div>
    </div>
    <div class="s10-toolbar" id="s10-toolbar"></div>
    <div class="s10-body" id="s10-body"></div>
  `;
  return div;
}

/** يزامن --top-h مع ارتفاع #top-bar الفعلي (صفّان: موارد رئيسية + ثانوية).
 *  الشريط position:absolute (style-09 §17) فلا يدفع المحتوى؛ بدل هذه المزامنة
 *  كان عنوان كل شاشة يُقطع خلفه. */
function syncTopbarHeight() {
  const bar = document.getElementById('top-bar');
  if (!bar) return;
  const apply = () => {
    const h = Math.ceil(bar.getBoundingClientRect().height);
    if (h > 0) document.documentElement.style.setProperty('--top-h', h + 'px');
  };
  apply();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(apply).observe(bar);
  else window.addEventListener('resize', apply);
}

export function injectKingdomScreens(GameUI) {
  if (typeof document !== 'undefined' && !window.__dkTopbarSync) {
    window.__dkTopbarSync = true;
    syncTopbarHeight();
  }

  /* ───────────────────────── الإنجازات ───────────────────────── */

  GameUI.prototype.buildAchievementsScreen = function () {
    const div = shell({
      title: '🏆 الإنجازات',
      subtitle: 'أهداف دائمة · جائزة لكل إنجاز',
      bannerKey: BANNERS.achievements,
      chipId: 's10-ach-chip',
      chipLabel: '0/0',
    });
    const body = div.querySelector('#s10-body');
    body.innerHTML = `
      <div class="achievements-grid" id="achievements-list"></div>
    `;
    return div;
  };

  const originalRenderAchievements = GameUI.prototype.renderAchievements;
  GameUI.prototype.renderAchievements = function () {
    if (originalRenderAchievements) originalRenderAchievements.call(this);
    // كبسولة العدد + حالة فراغ أنيقة
    const all = this.achievements?.getAll?.() || [];
    const done = all.filter(a => a.claimed).length;
    const chip = document.getElementById('s10-ach-chip');
    if (chip) chip.innerHTML = `<span dir="ltr">${done}/${all.length}</span>`;
    const list = document.getElementById('achievements-list');
    if (list && all.length === 0) {
      list.innerHTML = `<div class="s10-empty"><div class="s10-empty-icon">🏆</div><div>لا إنجازات بعد — ابدأ بالبناء والقتال</div></div>`;
    }
  };

  /* ───────────────────────── المهام ───────────────────────── */

  GameUI.prototype.buildQuestsScreen = function () {
    const div = shell({
      title: '📜 المهام',
      subtitle: 'مهام اليوم · جاهز للاستلام · القصة · التحالف',
      bannerKey: BANNERS.quests,
      chipId: 's10-quest-chip',
      chipLabel: '—',
    });
    const body = div.querySelector('#s10-body');
    body.innerHTML = `<div id="quests-content"></div>`;
    return div;
  };

  const originalRenderQuests = GameUI.prototype.renderQuests;
  GameUI.prototype.renderQuests = function () {
    if (originalRenderQuests) originalRenderQuests.call(this);
    const sm = window._storyManager;
    const chip = document.getElementById('s10-quest-chip');
    if (chip) {
      const ch = sm?.currentChapterData;
      chip.innerHTML = ch ? `<span dir="ltr">${ch.id}/${sm.totalChapters || 6}</span>` : '✓';
    }
    const box = document.getElementById('quests-content');
    if (box && !box.querySelector('.quest-story-card') && !box.querySelector('.quests-list')) {
      // لا قصة ولا مهام تحالف — حالة فراغ موحّدة
      if (!box.textContent.trim() || box.querySelector('.empty-state')) {
        const extra = box.innerHTML;
        box.innerHTML = `<div class="s10-empty"><div class="s10-empty-icon">📜</div><div>لا مهام متاحة الآن</div></div>${extra}`;
      }
    }
  };

  /* ───────────────────────── السوق ───────────────────────── */

  GameUI.prototype.buildMarketScreen = function () {
    const div = shell({
      title: '🏪 سوق الصحراء',
      subtitle: 'بيع وشراء بين اللاعبين · مزاد الجمعة · صرف عملات',
      bannerKey: BANNERS.market,
      chipId: 's10-market-chip',
      chipLabel: '0',
    });
    const toolbar = div.querySelector('#s10-toolbar');
    toolbar.innerHTML = `
      <span class="s10-stat">📦 <b id="market-total-listings">0</b> معروض</span>
      <span class="s10-stat">💰 <b id="market-total-value">0</b> قيمة</span>
      <span class="s10-stat">📊 متوسط <b id="market-avg-price">0</b></span>
      <span class="s10-spacer"></span>
      <button class="s10-btn" id="market-open-btn" type="button">🚪 دخول السوق</button>
    `;
    const body = div.querySelector('#s10-body');
    body.innerHTML = `
      <div class="s10-empty" style="grid-column:1/-1">
        <div class="s10-empty-icon">🏪</div>
        <div>اضغط «دخول السوق» لشراء العناصر وبيعها وصرف العملات في صفحة واحدة</div>
      </div>
    `;
    return div;
  };

  const originalRenderMarket = GameUI.prototype.renderMarket;
  GameUI.prototype.renderMarket = function () {
    if (originalRenderMarket) originalRenderMarket.call(this);
  };

  /** معاينة مدمجة: أول 6 معروضات ببطاقات عاجية + زر شراء مباشر */
  GameUI.prototype._renderMarketInlinePreview = function () {
    const grid = document.getElementById('market-content');
    if (!grid) return;
    const tm = this._tradeMarket;
    const chip = document.getElementById('s10-market-chip');
    if (!tm) {
      grid.innerHTML = `<div class="s10-empty" style="grid-column:1/-1"><div class="s10-empty-icon">🏪</div><div>السوق غير متاح حالياً</div></div>`;
      return;
    }
    let listings = [];
    try {
      listings = tm.getFilteredListings?.() || tm.getListings?.() || [];
    } catch {
      listings = [];
    }
    if (chip) chip.innerHTML = `<span dir="ltr">${listings.length}</span>`;
    if (!listings.length) {
      grid.innerHTML = `<div class="s10-empty" style="grid-column:1/-1"><div class="s10-empty-icon">🏜️</div><div>لا توجد عناصر معروضة — كن أول من يعرض!</div></div>`;
      return;
    }
    const top = listings.slice(0, 6);
    grid.innerHTML = top.map(l => `
      <div class="s10-market-card">
        <div class="s10-market-icon">${itemVisual(l)}</div>
        <div class="s10-market-name">${escapeHtml(l.itemName || '—')}</div>
        <div class="s10-market-meta">
          <span>Lv.${Number(l.level) || 1}</span>
          <span>×${Number(l.quantity) || 1}</span>
        </div>
        <div class="s10-market-price">${Number(l.pricePerUnit).toLocaleString()} 💵</div>
        <button class="s10-market-buy" data-listing-id="${escapeHtml(String(l.id))}" type="button">🛒 شراء</button>
      </div>
    `).join('');

    grid.querySelectorAll('.s10-market-buy').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.dataset.listingId;
        const listing = top.find(l => String(l.id) === id);
        if (!listing) return;
        // نفس مسار السوق الكامل: نفتح الطبقة وننتقل لتبويب الشراء
        this.openMarket?.();
      });
    });
  };

  /* ───────────────────────── المخزون والتصنيع ───────────────────────── */

  const INV_CAT_GROUP = {
    weapon: 'combat',
    defense: 'combat',
    healing: 'consumable',
    buff: 'consumable',
    resource: 'special',
    special: 'special',
  };

  const RES_IMG_BY_KEY = {
    cash: 'assets/images/resources/money_32.png',
    gold: 'assets/images/resources/gold_32.png',
    gems: 'assets/images/resources/gems_32.png',
    food: 'assets/images/resources/food_32.png',
    hammers: 'assets/images/resources/hammers_32.png',
    scrolls: 'assets/images/resources/scrolls_32.png',
    herbs: 'assets/images/resources/herbs_32.png',
    salt: 'assets/images/resources/salt_32.png',
    leather: 'assets/images/resources/leather_32.png',
    copper: 'assets/images/resources/copper_32.png',
    water: 'assets/images/resources/water_32.png',
    artifacts: 'assets/images/resources/artifacts_32.png',
    desertGem: 'assets/images/resources/desertgem_32.png',
  };

  GameUI.prototype.buildInventoryScreen = function () {
    const div = shell({
      title: '🎒 التصنيع والمخزون',
      subtitle: 'إدارة الشنطة · الأدوات القتالية · ورشة التصنيع',
      bannerKey: 'screenInventory',
      chipId: 's10-inv-chip',
      chipLabel: '0/20',
    });
    const toolbar = div.querySelector('#s10-toolbar');
    toolbar.innerHTML = `
      <span class="s10-stat">⚖️ السعة <b id="inv-weight-label">0/20</b></span>
      <span class="s10-stat">📦 العناصر <b id="inv-count-label">0</b></span>
      <span class="s10-spacer"></span>
      <div class="s10-inv-tabs" id="s10-inv-tabs">
        <button type="button" class="s10-inv-tab active" data-filter="all">الكل</button>
        <button type="button" class="s10-inv-tab" data-filter="combat">⚔️ قتال</button>
        <button type="button" class="s10-inv-tab" data-filter="consumable">🧪 علاج وتعزيز</button>
        <button type="button" class="s10-inv-tab" data-filter="special">📜 موارد وخاص</button>
      </div>
    `;
    const body = div.querySelector('#s10-body');
    body.innerHTML = `
      <div class="s10-section">محتويات الشنطة</div>
      <div id="inventory-items" class="inventory-items s10-inv-grid"></div>
      <div class="s10-section" style="margin-top:14px">🔨 ورشة التصنيع</div>
      <div id="crafting-recipes" class="crafting-grid s10-craft-grid"></div>
    `;

    this._invCategoryFilter = 'all';
    toolbar.querySelectorAll('.s10-inv-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        this._invCategoryFilter = btn.dataset.filter || 'all';
        toolbar.querySelectorAll('.s10-inv-tab').forEach(b => b.classList.toggle('active', b === btn));
        this._applyInventoryFilter?.();
      });
    });

    return div;
  };

  GameUI.prototype._applyInventoryFilter = function () {
    const itemsEl = document.getElementById('inventory-items');
    if (!itemsEl) return;
    const filter = this._invCategoryFilter || 'all';
    itemsEl.querySelectorAll('.inventory-item').forEach(card => {
      const group = card.dataset.catGroup || 'special';
      card.style.display = (filter === 'all' || group === filter) ? '' : 'none';
    });
  };

  const originalRenderInventory = GameUI.prototype.renderInventory;
  GameUI.prototype.renderInventory = function () {
    if (originalRenderInventory) originalRenderInventory.call(this);
    if (!this.inventory) return;

    const state = this.inventory.getState();
    const curW = this.inventory.currentWeight ?? 0;
    const maxW = this.inventory.maxCapacity ?? 20;
    const itemCount = Object.keys(state.items || {}).length;

    const chip = document.getElementById('s10-inv-chip');
    if (chip) chip.innerHTML = `<span dir="ltr">${curW}/${maxW}</span>`;
    const wLabel = document.getElementById('inv-weight-label');
    if (wLabel) wLabel.textContent = `${curW}/${maxW}`;
    const cLabel = document.getElementById('inv-count-label');
    if (cLabel) cLabel.textContent = String(itemCount);

    // توحيد أيقونات العناصر الحقيقية + وسم الفئة للفلترة
    const itemsEl = document.getElementById('inventory-items');
    if (itemsEl) {
      itemsEl.querySelectorAll('.inventory-item').forEach(card => {
        const btn = card.querySelector('.use-item-btn');
        const id = btn?.dataset?.item || card.dataset.itemId;
        if (id) {
          const def = ITEM_DEFS[id];
          card.dataset.catGroup = INV_CAT_GROUP[def?.category] || 'special';
          const ico = card.querySelector('.inv-item-icon');
          const src = itemIconSrc(id);
          if (ico && src && !ico.querySelector('img')) {
            ico.innerHTML = `<img src="${src}" class="inv-item-img" alt="">`;
          }
        }
      });
      this._applyInventoryFilter?.();
    }

    // توحيد أيقونات الموارد الحقيقية داخل وصفات التصنيع (بما فيها الأعشاب والملح والجلود والنحاس)
    const recipesEl = document.getElementById('crafting-recipes');
    if (recipesEl) {
      const recipes = this.inventory.getAllRecipes?.() || [];
      recipesEl.querySelectorAll('.crafting-card').forEach((card, idx) => {
        const r = recipes[idx];
        if (!r) return;
        const iconBox = card.querySelector('.craft-icon');
        const prodSrc = r.product ? itemIconSrc(r.product) : null;
        if (iconBox && prodSrc) {
          iconBox.innerHTML = `<img src="${prodSrc}" class="s10-craft-prod-img" alt="${escapeHtml(r.name)}">`;
        }
        const costBox = card.querySelector('.craft-cost');
        if (costBox && r.ingredients) {
          costBox.innerHTML = Object.entries(r.ingredients).map(([res, amt]) => {
            const img = RES_IMG_BY_KEY[res];
            return img
              ? `<span class="s10-craft-ing"><img src="${img}" class="craft-res-icon" alt=""> ${amt}</span>`
              : `<span class="s10-craft-ing">${res} ${amt}</span>`;
          }).join(' ');
        }
      });
    }
  };
}

export { BANNERS as KINGDOM_SCREEN_BANNERS };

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

export function injectKingdomScreens(GameUI) {

  /* ───────────────────────── الإنجازات ───────────────────────── */

  GameUI.prototype.buildAchievementsScreen = function () {
    const div = shell({
      title: '🏆 الإنجازات',
      subtitle: 'كل إنجاز يمنح مكافأة نقدية أو ذهباً — استلمها فوراً',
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
    const done = all.filter(a => a.completed).length;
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
      subtitle: 'القصة الرئيسية · مهام التحالف · مكافآت الفصل',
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
      <div class="s10-section">أحدث المعروضات</div>
      <div class="s10-market-grid" id="market-content"></div>
    `;
    return div;
  };

  const originalRenderMarket = GameUI.prototype.renderMarket;
  GameUI.prototype.renderMarket = function () {
    if (originalRenderMarket) originalRenderMarket.call(this);
    this._renderMarketInlinePreview();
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
}

export { BANNERS as KINGDOM_SCREEN_BANNERS };

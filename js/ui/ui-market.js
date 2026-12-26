"use strict";

/**
 * واجهة سوق الصحراء — تتصل بنظام TradeMarket
 */

import { escapeHtml } from "../dom-utils.js";
import { GOLD_PACKS, GOLD_PACK_DAILY_MAX, goldPackPrice } from "../gold-exchange.js";
import { formatNumber } from "../economy.js";

export function injectMarketMethods(GameUI) {

GameUI.prototype.buildMarketScreen = function() {
  const div = document.createElement("div");
  div.className = "screen-panel";
  div.innerHTML = `
    <div class="panel-header" style="display:flex;align-items:center;gap:8px">
      <span style="font-size:1.3rem">🏪</span>
      <span>سوق الصحراء</span>
      <button id="market-open-btn" style="margin-left:auto;padding:6px 14px;border-radius:8px;border:none;background:linear-gradient(135deg,#d4a017,#b8860b);color:#fff;font-weight:700;font-size:0.82rem;cursor:pointer;font-family:Cairo,sans-serif">🚪 دخول السوق</button>
    </div>
    <div id="market-stats-bar" style="display:flex;gap:12px;padding:8px 0;font-size:0.75rem;color:var(--text-secondary)">
      <span>📦 <span id="market-total-listings">0</span> معروض</span>
      <span>💰 <span id="market-total-value">0</span> 💵 قيمة</span>
      <span>📊 متوسط: <span id="market-avg-price">0</span> 💵</span>
    </div>
    <div id="market-content"></div>
  `;
  return div;
};

GameUI.prototype.openMarket = function(opts = {}) {
  const TradeMarket = this._tradeMarket;
  if (!TradeMarket) {
    this.showNotification("⚠️ السوق غير متاح حالياً");
    return;
  }
  document.getElementById("market-overlay")?.remove();
  const category = typeof opts.category === "string" ? opts.category : "all";
  TradeMarket.setFilter?.({ category, search: "" });

  const overlay = document.createElement("div");
  overlay.id = "market-overlay";
  overlay.className = "market-overlay";

  overlay.innerHTML = `
    <div class="market-bg"></div>
    <div class="market-panel">
      <div class="market-header">
        <span class="market-title-icon">🏪</span>
        <span class="market-title">سوق الصحراء</span>
        <button class="market-close-btn">✕</button>
      </div>

      <div class="market-tabs">
        <button class="market-tab active" data-tab="buy">🛒 شراء</button>
        <button class="market-tab" data-tab="sell">📦 بيع</button>
        <button class="market-tab" data-tab="convert">🔄 تبادل</button>
        <button class="market-tab" data-tab="auction">🏆 مزاد الجمعة</button>
      </div>

      <div id="market-tab-buy" class="market-tab-content">
        <div class="market-filters">
          <button class="market-filter-btn active" data-cat="all">الكل</button>
          <button class="market-filter-btn" data-cat="healing">🩹 علاج</button>
          <button class="market-filter-btn" data-cat="weapon">🗡️ أسلحة</button>
          <button class="market-filter-btn" data-cat="defense">🛡️ دفاع</button>
          <button class="market-filter-btn" data-cat="buff">💎 بونصات</button>
          <button class="market-filter-btn" data-cat="resource">📜 موارد</button>
          <button class="market-filter-btn" data-cat="special">🎫 خاص</button>
          <input class="market-search" id="market-search" placeholder="🔍 بحث..." />
        </div>
        <div class="market-listings" id="market-listings"></div>
      </div>

      <div id="market-tab-sell" class="market-tab-content" style="display:none">
        <div class="market-sell-section" id="market-sell-list"></div>
      </div>

      <div id="market-tab-convert" class="market-tab-content" style="display:none">
        <div class="market-convert-section mx">
          <div class="mx-title">🔄 تبادل الموارد</div>
          <div class="mx-side">
            <div class="mx-label">تدفع</div>
            <div class="mx-pick" id="convert-from" role="radiogroup" aria-label="المورد الذي تدفعه"></div>
          </div>
          <button type="button" class="mx-swap" id="convert-swap" aria-label="اقلب الاتجاه">⇅</button>
          <div class="mx-side">
            <div class="mx-label">تأخذ</div>
            <div class="mx-pick" id="convert-to" role="radiogroup" aria-label="المورد الذي تأخذه"></div>
          </div>
          <div class="mx-amount">
            <input class="market-convert-input mx-input" id="convert-amount" type="number" inputmode="numeric" placeholder="الكمية" min="1" />
            <button type="button" class="mx-q" data-q="0.25">¼</button>
            <button type="button" class="mx-q" data-q="0.5">½</button>
            <button type="button" class="mx-q" data-q="1">الكل</button>
          </div>
          <div class="mx-preview" id="convert-preview"></div>
          <button class="market-convert-btn mx-go" id="convert-execute-btn">تبادل الآن</button>
          <div class="market-convert-result" id="convert-result"></div>
        </div>
        <div class="market-goldpack-section" id="market-goldpack">
          <div style="font-weight:700;color:#8a5a10;margin:14px 0 4px;text-align:center">🪙 مقايضة الذهب بالموارد النادرة</div>
          <div style="font-size:0.72rem;color:#7a5a30;text-align:center;margin-bottom:8px">السعر يرتفع مع كل حزمة اليوم ويعود غدًا</div>
          <div id="goldpack-rows"></div>
        </div>
        <div class="mx-rates" id="convert-rates"></div>
      </div>

      <div id="market-tab-auction" class="market-tab-content" style="display:none">
        <div id="market-auction-content"></div>
      </div>

      <div class="market-footer">
        <span>رسوم السوق: 5%</span>
        <span id="market-my-listings">قوائمي: 0</span>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  overlay.querySelectorAll('.market-filter-btn').forEach(b => b.classList.toggle('active', b.dataset.cat === category));
  const closeMarket = () => {
    overlay.remove();
    if (typeof opts.onClose === "function") opts.onClose();
    else if (this.currentScreen === "market") this.showScreen(this._marketPrevScreen || "territories");
  };
  overlay.querySelector('.market-bg')?.addEventListener('click', closeMarket);
  overlay.querySelector('.market-close-btn')?.addEventListener('click', closeMarket);

  // ربط الأحداث
  this._bindMarketTabs(overlay);
  this._bindMarketFilters(overlay);
  this._bindMarketSearch(overlay);
  this._renderMarketBuyListings(overlay);
  // أحدث العروض من الخادم (منها بضاعة قافلة التاجر التي تتجدد كل ساعة)
  TradeMarket._onSync = () => { if (document.getElementById('market-overlay')) this._renderMarketBuyListings(overlay); };
  TradeMarket.requestSync?.();
  this._renderMarketSellList(overlay);
  this._bindConvert(overlay);
  this._renderAuctionTab(overlay);
  this._auctionRefreshTimer = setInterval(() => {
    if (document.getElementById('market-overlay')) this._renderAuctionTab(overlay);
    else clearInterval(this._auctionRefreshTimer);
  }, 1000);
};

// 🏆 مزاد الجمعة الأسطوري
GameUI.prototype._renderAuctionTab = function(overlay) {
  const container = overlay.querySelector('#market-auction-content');
  if (!container) return;
  const auction = this.world?._activeAuction;
  if (!auction) {
    const hasTicket = !!this.world?._hasAuctionTicket;
    container.innerHTML = `
      <div style="text-align:center;padding:30px 12px;color:#6b4a22">
        <div style="font-size:2.2rem;margin-bottom:8px">🏆</div>
        <div style="font-weight:700;margin-bottom:4px">لا يوجد مزاد نشط حالياً</div>
        <div style="font-size:0.75rem;margin-bottom:14px">مزاد الجمعة الأسطوري يبدأ كل جمعة الساعة 8 مساءً بتوقيت السعودية!</div>
        ${hasTicket
          ? `<div style="font-size:0.75rem;color:#1f7a34">🎫 معك تذكرة — ستصلك إشعار وتُفتح لك المزايدة تلقائياً قبل بدء المزاد بـ5 دقائق!</div>`
          : `<button id="auction-ticket-btn" style="padding:10px 18px;border:none;border-radius:8px;background:linear-gradient(180deg,#ffe9a8,#e9b949 60%,#c88f22);color:#3a2312;font-weight:800;cursor:pointer;font-family:inherit">🎫 اشترِ تذكرة مزاد (10 💎) — تذكير + دخول تلقائي، بلا أي أفضلية مزايدة</button>`
        }
      </div>`;
    const ticketBtn = container.querySelector('#auction-ticket-btn');
    if (ticketBtn) {
      ticketBtn.addEventListener('click', () => {
        this.world?._sendWS({ type: 'auction_ticket_buy' });
        this.world._onAuctionTicketBuyResponse = (res) => {
          if (res.ok) {
            this.world._hasAuctionTicket = true;
            this.showNotification('🎫 اشتريت تذكرة المزاد! ستُنبَّه قبل البدء بـ5 دقائق');
            this._renderAuctionTab(overlay);
          } else if (res.reason === 'insufficient_gems') {
            this.showNotification('❌ جواهر غير كافية');
          } else if (res.reason === 'already_have_ticket') {
            this.showNotification('❌ معك تذكرة بالفعل لهذا المزاد');
          } else {
            this.showNotification('❌ تعذّر شراء التذكرة');
          }
        };
      });
    }
    return;
  }
  const remainingMs = Math.max(0, auction.endsAt - Date.now());
  const mins = Math.floor(remainingMs / 60000);
  const secs = Math.floor((remainingMs % 60000) / 1000);
  const isMe = auction.currentBidder === this.world?.username;
  container.innerHTML = `
    <div style="text-align:center;padding:16px 12px">
      <div style="font-size:3rem;margin-bottom:6px">${auction.icon}</div>
      <div style="font-weight:800;font-size:1.05rem;color:#8a5a10;margin-bottom:4px">${auction.name}</div>
      <div style="font-size:0.8rem;color:#7a5a30;margin-bottom:10px">⏳ الوقت المتبقي: ${mins}:${String(secs).padStart(2, '0')}</div>
      <div style="background:rgba(212,160,23,0.1);border:1px solid #d4a01755;border-radius:12px;padding:10px;margin-bottom:12px">
        <div style="font-size:0.7rem;color:#7a5a30">أعلى مزايدة حالياً</div>
        <div style="font-size:1.3rem;font-weight:900;color:#8a5a10">${auction.currentBid} 🪙</div>
        <div style="font-size:0.75rem;color:${isMe ? '#1f7a34' : '#3a2312'}">${auction.currentBidder ? `بواسطة: ${auction.currentBidder}${isMe ? ' (أنت!)' : ''}` : 'لا يوجد مزايدون بعد'}</div>
      </div>
      <div style="display:flex;gap:8px;justify-content:center;align-items:center">
        <input type="number" id="auction-bid-input" placeholder="مبلغ المزايدة" min="${auction.currentBid + 50}" style="flex:1;max-width:160px;padding:10px;border-radius:8px;border:1px solid #d4a01755;background:#fffaf0;color:#3a2312;text-align:center;font-family:inherit" />
        <button id="auction-bid-btn" style="padding:10px 18px;border:none;border-radius:8px;background:linear-gradient(135deg,#d4a017,#b8860b);color:#fff;font-weight:800;cursor:pointer;font-family:inherit">زايد!</button>
      </div>
    </div>
  `;
  const bidBtn = container.querySelector('#auction-bid-btn');
  const bidInput = container.querySelector('#auction-bid-input');
  if (bidBtn && bidInput) {
    bidBtn.addEventListener('click', () => {
      const amount = parseInt(bidInput.value, 10) || 0;
      if (amount < auction.currentBid + 50) {
        this.showNotification(`❌ المزايدة يجب أن تكون ${auction.currentBid + 50} 🪙 على الأقل`);
        return;
      }
      this.world?._sendWS({ type: 'auction_bid', amount });
      this.world._onAuctionBidResponse = (res) => {
        if (res.ok) this.showNotification('✅ تمت مزايدتك بنجاح!');
        else if (res.reason === 'insufficient_gold') this.showNotification('❌ ذهب غير كافٍ');
        else if (res.reason === 'bid_too_low') this.showNotification(`❌ المزايدة منخفضة جداً — الحد الأدنى ${res.minBid} 🪙`);
        else this.showNotification('❌ تعذّرت المزايدة');
      };
    });
  }
};

GameUI.prototype._bindMarketTabs = function(overlay) {
  const tabs = overlay.querySelectorAll('.market-tab');
  const contents = overlay.querySelectorAll('.market-tab-content');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      contents.forEach(c => c.style.display = 'none');
      tab.classList.add('active');
      const target = overlay.querySelector(`#market-tab-${tab.dataset.tab}`);
      if (target) target.style.display = '';
    });
  });
};

GameUI.prototype._bindMarketFilters = function(overlay) {
  const btns = overlay.querySelectorAll('.market-filter-btn');
  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      btns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const cat = btn.dataset.cat;
      if (this._tradeMarket) {
        this._tradeMarket.setFilter({ category: cat });
        this._renderMarketBuyListings(overlay);
      }
    });
  });
};

GameUI.prototype._bindMarketSearch = function(overlay) {
  const input = overlay.querySelector('#market-search');
  if (input) {
    let debounce = null;
    input.addEventListener('input', () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        if (this._tradeMarket) {
          this._tradeMarket.setFilter({ search: input.value });
          this._renderMarketBuyListings(overlay);
        }
      }, 300);
    });
  }
};

GameUI.prototype._renderMarketBuyListings = function(overlay) {
  const container = overlay.querySelector('#market-listings');
  if (!container || !this._tradeMarket) return;

  const listings = this._tradeMarket.getFilteredListings();

  if (listings.length === 0) {
    container.innerHTML = '<div class="market-empty">🏪 لا توجد عناصر معروضة حالياً<br><span style="font-size:0.75rem">كن أول من يعرض عناصره!</span></div>';
    return;
  }

  const RARITY_COLORS = {
    common: { color: "#6b5a44", label: "عادي" },
    uncommon: { color: "#1f7a34", label: "غير شائع" },
    rare: { color: "#1c6ea4", label: "نادر" },
    epic: { color: "#8433b5", label: "ملحمي" },
    legendary: { color: "#b35c00", label: "أسطوري" },
  };

  container.innerHTML = listings.map(l => {
    const rarity = RARITY_COLORS[l.itemRarity] || RARITY_COLORS.common;
    return `
      <div class="market-item-card" data-listing-id="${l.id}">
        <div class="market-item-icon">${escapeHtml(l.itemIcon)}</div>
        <div class="market-item-name">${escapeHtml(l.itemName)}</div>
        <div class="market-item-rarity" style="color:${rarity.color};background:${rarity.color}15">${rarity.label}</div>
        <div class="market-item-level">Lv.${l.level}</div>
        <div class="market-item-qty">الكمية: ${l.quantity}</div>
        <div class="market-item-price">${l.pricePerUnit} 💵${l.quantity > 1 ? ` <small>للواحدة</small>` : ""}</div>
        <div class="market-item-seller">البائع: ${escapeHtml(l.seller)}</div>
        <button class="market-buy-btn" data-listing-id="${l.id}">🛒 ${l.quantity > 1 ? `شراء الكل · ${formatNumber(l.totalPrice ?? l.pricePerUnit * l.quantity)}` : "شراء"}</button>
      </div>
    `;
  }).join('');

  // ربط أزرار الشراء — التأكيد الفعلي يصل من الخادم عبر market_buy_response
  container.querySelectorAll('.market-buy-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const listingId = btn.dataset.listingId;
      const listing = listings.find(l => l.id === listingId);
      if (!listing) return;
      if (confirm(`شراء ${listing.itemName} × ${listing.quantity} بـ ${listing.totalPrice} 💵؟`)) {
        this._tradeMarket._onListingSold = (tx) => {
          this.showNotification(`✅ تم شراء ${tx.itemName}!`);
          this.updateTopBar();
          if (document.getElementById('market-overlay')) this._renderMarketBuyListings(overlay);
        };
        this._tradeMarket._onError = (err) => this.showNotification(`❌ ${err}`);
        this._tradeMarket.buyListing(listingId, listing.quantity);
      }
    });
  });

  // تحديث الإحصائيات
  const stats = this._tradeMarket.getMarketStats();
  const totalEl = overlay.querySelector('#market-total-listings');
  const valueEl = overlay.querySelector('#market-total-value');
  const avgEl = overlay.querySelector('#market-avg-price');
  if (totalEl) totalEl.textContent = stats.totalListings;
  if (valueEl) valueEl.textContent = stats.totalValue.toLocaleString();
  if (avgEl) avgEl.textContent = stats.avgPrice.toLocaleString();
};

GameUI.prototype._renderMarketSellList = function(overlay) {
  const container = overlay.querySelector('#market-sell-list');
  if (!container || !this._tradeMarket) return;

  const sellable = this._tradeMarket.getSellableItems();

  if (sellable.length === 0) {
    container.innerHTML = '<div style="text-align:center;padding:20px;color:#6b4a22">📦 لا توجد عناصر قابلة للبيع في مخزونك</div>';
    return;
  }

  const RARITY_COLORS = {
    common: "#6b5a44", uncommon: "#1f7a34", rare: "#1c6ea4",
    epic: "#8433b5", legendary: "#b35c00",
  };

  container.innerHTML = sellable.map(item => `
    <div class="market-sell-item" data-item-id="${item.id}">
      <span class="market-sell-icon">${item.icon}</span>
      <div class="market-sell-info">
        <div class="market-sell-name" style="color:${RARITY_COLORS[item.rarity] || '#3a2312'}">${item.name}</div>
        <div class="market-sell-count">الكمية: ${item.count} | Lv.${item.level}</div>
      </div>
      <input class="market-sell-price-input" type="number" value="${item.suggestedPrice}" min="1" data-item-id="${item.id}" placeholder="السعر" />
      <button class="market-sell-list-btn" data-item-id="${item.id}" data-count="${item.count}">📦 عرض</button>
      <button class="market-sell-npc-btn" data-item-id="${item.id}" data-count="${item.count}" title="بيع فوري لقافلة التاجر">🐪 للتاجر ${this._tradeMarket.getMerchantPrice(item.id, item.level)} 💵</button>
    </div>
  `).join('');

  // 🐪 بيع فوري لقافلة التاجر (قطعة واحدة في كل ضغطة)
  container.querySelectorAll('.market-sell-npc-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      this._tradeMarket._onMerchantSold = (msg) => {
        if (msg.ok) this.showNotification(`🐪 بعت ${msg.itemName} × ${msg.quantity} بـ ${msg.cash} 💵`);
        else if (msg.reason === 'merchant_daily_limit') this.showNotification(`🐪 التاجر اشترى ما يكفيه اليوم (حد ${msg.limit} 💵)`);
        else this.showNotification('❌ تعذّر البيع للتاجر');
        if (document.getElementById('market-overlay')) this._renderMarketSellList(overlay);
        this.updateTopBar?.();
      };
      this._tradeMarket.sellToMerchant(btn.dataset.itemId, 1);
    });
  });

  // ربط أزرار البيع — التأكيد الفعلي يصل من الخادم عبر market_list_response
  container.querySelectorAll('.market-sell-list-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const itemId = btn.dataset.itemId;
      const priceInput = overlay.querySelector(`.market-sell-price-input[data-item-id="${itemId}"]`);
      const price = parseInt(priceInput?.value) || 0;
      const item = sellable.find(s => s.id === itemId);
      if (!item) return;
      if (confirm(`عرض ${item.name} × ${item.count} بـ ${price} 💵 لكل وحدة؟`)) {
        this._tradeMarket._onListingAdded = (listing) => {
          this.showNotification(`📦 تم عرض ${listing.itemName} في السوق!`);
          if (document.getElementById('market-overlay')) {
            this._renderMarketBuyListings(overlay);
            this._renderMarketSellList(overlay);
          }
        };
        this._tradeMarket._onError = (err) => this.showNotification(`❌ ${err}`);
        this._tradeMarket.listItem(itemId, item.count, price);
      }
    });
  });

  // تحديث عدد القوائم
  const myListings = this._tradeMarket.listings.filter(l => l.seller === this._tradeMarket.username && !l.sold);
  const myListingsEl = overlay.querySelector('#market-my-listings');
  if (myListingsEl) myListingsEl.textContent = `قوائمي: ${myListings.length}/10`;

  this._renderMarketMyListings(overlay, myListings);
};

// 📋 عروضي النشطة حالياً في السوق — مع إمكانية إلغاء أي عرض لم يُبَع بعد
GameUI.prototype._renderMarketMyListings = function(overlay, myListings) {
  let container = overlay.querySelector('#market-my-listings-list');
  if (!container) {
    const sellTab = overlay.querySelector('#market-tab-sell');
    if (!sellTab) return;
    container = document.createElement('div');
    container.id = 'market-my-listings-list';
    sellTab.appendChild(container);
  }
  if (!myListings || myListings.length === 0) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = `
    <div style="font-weight:700;color:#3a2312;margin:14px 0 8px;font-size:0.8rem">📋 عروضي النشطة</div>
    ${myListings.map(l => `
      <div class="market-sell-item" data-listing-id="${l.id}">
        <span class="market-sell-icon">${escapeHtml(l.itemIcon)}</span>
        <div class="market-sell-info">
          <div class="market-sell-name">${escapeHtml(l.itemName)}</div>
          <div class="market-sell-count">الكمية: ${l.quantity} — ${l.pricePerUnit} 💵/وحدة</div>
        </div>
        <button class="market-cancel-btn" data-listing-id="${l.id}" style="padding:8px 14px;border:1px solid var(--accent-red,#c0392b);border-radius:8px;background:transparent;color:var(--accent-red,#c0392b);font-weight:700;font-size:0.7rem;cursor:pointer;font-family:inherit">✕ إلغاء</button>
      </div>
    `).join('')}
  `;
  container.querySelectorAll('.market-cancel-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const listingId = btn.dataset.listingId;
      if (!confirm('إلغاء هذا العرض وإعادة العنصر لمخزونك؟')) return;
      this._tradeMarket._onListingRemoved = () => {
        this.showNotification('✅ أُلغي العرض وأُعيد العنصر لمخزونك');
        if (document.getElementById('market-overlay')) {
          this._renderMarketBuyListings(overlay);
          this._renderMarketSellList(overlay);
        }
      };
      this._tradeMarket._onError = (err) => this.showNotification(`❌ ${err}`);
      this._tradeMarket.removeListing(listingId);
    });
  });
};

// 🪙 مقايضة الذهب: حزم مخطوطات/مطارق بسعر متصاعد (الخادم يحدد السعر ويخصم)
GameUI.prototype._renderGoldPacks = function(overlay) {
  const box = overlay.querySelector('#goldpack-rows');
  const tm = this._tradeMarket;
  if (!box || !tm) return;
  const st = tm.goldPacks;
  const lvl = this.economy?.level || 1;
  const gold = Math.floor(this.economy?.resources?.gold || 0);
  box.innerHTML = Object.entries(GOLD_PACKS).map(([id, def]) => {
    const info = st?.items?.[id];
    const bought = info?.bought ?? 0;
    const max = st?.dailyMax ?? GOLD_PACK_DAILY_MAX;
    const price = info?.price ?? goldPackPrice(id, lvl, bought);
    const capped = bought >= max;
    const poor = gold < price;
    return `<div class="market-convert-row goldpack-row" style="justify-content:space-between;gap:8px">
      <span style="font-weight:700">${def.icon} ${def.amount} ${def.name}</span>
      <small style="color:#7a5a30">${bought}/${max} اليوم</small>
      <button type="button" class="market-convert-btn" data-goldpack="${id}" style="width:auto;padding:6px 12px;margin:0" ${capped || poor || !st ? 'disabled' : ''}>
        ${capped ? 'اكتمل اليوم' : `${formatNumber(price)} 🪙`}
      </button>
    </div>`;
  }).join('');
};

const MX_RES = {
  cash: { name: "المال", img: "assets/images/resources/money_32.png" },
  gold: { name: "الذهب", img: "assets/images/resources/gold_32.png" },
  gems: { name: "الجواهر", img: "assets/images/resources/gems_32.png" },
};
const mxImg = (k) => `<img class="mx-ic" src="${MX_RES[k].img}" alt="" draggable="false">`;

GameUI.prototype._bindConvert = function(overlay) {
  const fromBox = overlay.querySelector('#convert-from');
  const toBox = overlay.querySelector('#convert-to');
  const amountInput = overlay.querySelector('#convert-amount');
  const previewEl = overlay.querySelector('#convert-preview');
  const resultEl = overlay.querySelector('#convert-result');
  const executeBtn = overlay.querySelector('#convert-execute-btn');

  // نفس جدول الخادم (server/logic/market-manager.js) — للمعاينة فقط
  const rates = this._tradeMarket?.constructor?.CONVERSION_RATES || {
    cash_to_gold: 0.2, gold_to_cash: 4,
    cash_to_gems: 0.01, gems_to_cash: 80,
    gold_to_gems: 0.05, gems_to_gold: 15,
  };
  // 🔄 الاختيار بأزرار كبيرة بدل قائمة منسدلة (كانت متداخلة على الآيفون ولا تتبدل)
  const sel = { from: 'cash', to: 'gold' };
  const balance = (k) => Math.floor(Number(this.economy?.resources?.[k]) || 0);

  const renderPicks = () => {
    for (const [box, side] of [[fromBox, 'from'], [toBox, 'to']]) {
      if (!box) continue;
      box.innerHTML = Object.keys(MX_RES).map((k) => {
        const on = sel[side] === k;
        return `<button type="button" class="mx-chip${on ? ' on' : ''}" role="radio" aria-checked="${on}" data-side="${side}" data-res="${k}">
          ${mxImg(k)}<span class="mx-chip-name">${MX_RES[k].name}</span>${side === 'from' ? `<small class="mx-chip-bal">${formatNumber(balance(k))}</small>` : ''}
        </button>`;
      }).join('');
    }
  };

  const updatePreview = () => {
    const amount = parseInt(amountInput?.value) || 0;
    const rate = rates[`${sel.from}_to_${sel.to}`];
    if (!previewEl) return;
    if (rate && amount > 0) {
      const result = Math.floor(amount * rate);
      const poor = amount > balance(sel.from);
      previewEl.innerHTML = `<span>ستحصل على</span> ${mxImg(sel.to)} <b>${formatNumber(result)}</b> ${MX_RES[sel.to].name}${poor ? `<em class="mx-poor">رصيدك ${formatNumber(balance(sel.from))} فقط</em>` : ''}`;
      if (executeBtn) executeBtn.disabled = poor || result < 1;
    } else {
      previewEl.innerHTML = `<span class="mx-hint">1 ${MX_RES[sel.from].name} = ${rate} ${MX_RES[sel.to].name}</span>`;
      if (executeBtn) executeBtn.disabled = true;
    }
  };

  const renderRates = () => {
    const box = overlay.querySelector('#convert-rates');
    if (!box) return;
    const rows = [['cash', 'gold', 100], ['gold', 'cash', 1], ['cash', 'gems', 100], ['gems', 'cash', 1], ['gems', 'gold', 1], ['gold', 'gems', 20]];
    box.innerHTML = `<div class="mx-rates-title">أسعار الصرف</div>` + rows.map(([a, b, n]) =>
      `<div class="mx-rate">${mxImg(a)}<b>${formatNumber(n)}</b><span class="mx-rate-eq">=</span>${mxImg(b)}<b>${formatNumber(Math.floor(n * (rates[`${a}_to_${b}`] || 0)))}</b></div>`).join('');
  };

  const pick = (side, res) => {
    const other = side === 'from' ? 'to' : 'from';
    if (sel[other] === res) sel[other] = sel[side]; // اختيار نفس المورد في الجهتين يقلبهما
    sel[side] = res;
    renderPicks();
    updatePreview();
  };

  renderPicks();
  renderRates();
  updatePreview();

  overlay.querySelector('#market-tab-convert')?.addEventListener('click', (e) => {
    const chip = e.target.closest('.mx-chip');
    if (chip) { pick(chip.dataset.side, chip.dataset.res); return; }
    if (e.target.closest('#convert-swap')) {
      [sel.from, sel.to] = [sel.to, sel.from];
      renderPicks();
      updatePreview();
      return;
    }
    const q = e.target.closest('.mx-q');
    if (q && amountInput) {
      amountInput.value = String(Math.floor(balance(sel.from) * Number(q.dataset.q)) || '');
      updatePreview();
    }
  });

  // 🪙 حزم مقايضة الذهب
  if (this._tradeMarket) {
    this._tradeMarket._onGoldPacks = () => { if (document.getElementById('market-overlay')) this._renderGoldPacks(overlay); };
    this._tradeMarket._onGoldPackDone = (res) => {
      const icons = { scrolls: '📜', hammers: '🔨' };
      if (res.ok) {
        this.showNotification(`✅ حصلت على ${res.received} ${icons[res.item] || ''} مقابل ${formatNumber(res.spentGold)} 🪙`);
        this.updateTopBar();
      } else {
        const why = { insufficient_gold: 'ذهب غير كافٍ', daily_cap_reached: 'وصلت حد اليوم لهذه الحزمة' };
        this.showNotification(`❌ ${why[res.reason] || 'تعذّرت المقايضة'}`);
      }
      if (document.getElementById('market-overlay')) this._renderGoldPacks(overlay);
    };
    this._renderGoldPacks(overlay);
    this._tradeMarket.requestGoldPacks();
    overlay.querySelector('#goldpack-rows')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-goldpack]');
      if (b && !b.disabled) { b.disabled = true; this._tradeMarket.buyGoldPack(b.dataset.goldpack); }
    });
  }

  if (amountInput) amountInput.addEventListener('input', updatePreview);

  if (executeBtn) {
    executeBtn.addEventListener('click', () => {
      const { from, to } = sel;
      const amount = parseInt(amountInput?.value) || 0;
      if (from === to) {
        this.showNotification("❌ لا يمكنك صرف مورد في نفسه");
        return;
      }
      if (this._tradeMarket) {
        // 🛡️ الصرف الفعلي يتم على الخادم — هذا الـ callback يُستدعى فقط بعد التأكيد
        const icons = { cash: '💵', gold: '🪙', gems: '💎' };
        this._tradeMarket._onConvertDone = (conversion) => {
          this.showNotification(`✅ تم الصرف! حصلت على ${conversion.toAmount} ${icons[conversion.to]}`);
          if (resultEl) resultEl.textContent = `✅ حصلت على ${conversion.toAmount} ${icons[conversion.to]}`;
          renderPicks();
          updatePreview();
          this.updateTopBar();
        };
        this._tradeMarket._onError = (err) => this.showNotification(`❌ ${err}`);
        this._tradeMarket.convertResource(from, to, amount);
      }
    });
  }
};

} // end injectMarketMethods

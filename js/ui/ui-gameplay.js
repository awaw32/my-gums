import { showBattleScene, relativeDifficulty } from "./battle-scene.js";
import { formatNumber } from "../economy.js";
import { ITEM_DEFS } from "../inventory.js";
import { escapeHtml } from "../dom-utils.js";
import { MODE_GUIDES, EXTRACTION_UPGRADES } from "../mode-progress.js";
import { showResourceSources, showPowerSources } from "./resource-sources.js";
import { VILLAGE_FAIL_TEXT } from "../village-sync.js";
import { STORY_VILLAGES } from "../story.js";
import { openGateRun, startRidersFor } from "../gate-run/index.js";
import { levelForBuilding } from "../gate-run/sim.js";

export function injectGameplayMethods(GameUI) {

GameUI.prototype.buildRankingScreen = function() {
  const div = document.createElement("div");
  div.className = "screen-panel";
  div.innerHTML = `<div class="panel-header">🏆 قمة المجد</div><div id="ranking-list"></div>`;
  return div;
};

GameUI.prototype.buildTerritoriesScreen = function() {
  const div = document.createElement("div");
  div.className = "lands-page lands-page-full";
  div.innerHTML = `
    <div class="lands-bg" id="lands-bg"></div>
    <div class="lands-vignette"></div>
    <div id="lands-buildings" class="lands-buildings"></div>
    <div id="lands-toast" class="lands-toast hidden"></div>
    <div id="lands-village-info" class="lands-village-info"></div>
    <button id="lands-next-village-btn" class="lands-next-village-btn hidden">الانتقال للقرية التالية ➡️</button>
    <div id="lands-modal" class="lands-modal-overlay hidden">
      <div class="lands-modal-card" id="lands-modal-card">
        <img id="lands-modal-img" src="" width="72" height="72" style="border-radius:14px">
        <h3 id="lands-modal-name" class="lands-modal-name"></h3>
        <p id="lands-modal-level" class="lands-modal-level">المستوى 1</p>
        <div id="lands-modal-cost" class="lands-modal-cost">تكلفة الترقية: 🪙 50</div>
        <button id="lands-modal-upgrade" class="lands-btn-upgrade">ترقية الآن</button>
        <button id="lands-modal-close" class="lands-btn-close">إغلاق</button>
      </div>
    </div>
  `;
  return div;
};

GameUI.prototype.buildWarScreen = function() {
  const div = document.createElement("div");
  div.className = "screen-panel";
  div.innerHTML = `
    <div class="panel-header">⚔️ ساحات الحرب</div>
    <div id="war-season-card" class="war-season-card"></div>
    <div id="war-party-bar" class="war-party-bar"></div>
    <div class="war-modes-row">
      <button class="war-mode-btn" id="extraction-enter-btn" data-mode="extraction">
        <div class="war-mode-icon">🪙</div>
        <div class="war-mode-name">استخراج</div>
        <div class="war-mode-desc">PvE — جمع الذهب والتسليم</div>
      </button>
      <button class="war-mode-btn" id="horde-enter-btn" data-mode="horde">
        <div class="war-mode-icon">🌊</div>
        <div class="war-mode-name">حشد</div>
        <div class="war-mode-desc">PvE — موجات متصاعدة</div>
      </button>
      <button class="war-mode-btn" id="cave-enter-btn" data-mode="cave">
        <div class="war-mode-icon">🕯️</div>
        <div class="war-mode-name">كهف</div>
        <div class="war-mode-desc">PvE — استكشاف وظلام</div>
      </button>
    </div>
    <div class="war-mode-details" id="war-mode-details">
      <div class="war-detail-card" id="war-detail-extraction">
        <div class="war-detail-header">
          <span class="war-detail-icon">🪙</span>
          <span class="war-detail-title">استخراج الذهب</span>
        </div>
        <div class="war-detail-body">
          <p>وحوش في الصحراء — اذبحها واجمع الذهب المتساقط. كلما حملت أكثر، تباطأت أكثر! سلم الذهب في نقطة التسليم قبل فوات الوقت.</p>
          <div class="war-detail-stats">
            <div class="war-stat"><span class="war-stat-icon">⚔️</span><span class="war-stat-label">نوع القتال</span><span class="war-stat-value">PvE</span></div>
            <div class="war-stat"><span class="war-stat-icon">🎒</span><span class="war-stat-label">الحقيبة</span><span class="war-stat-value">تتثقل بالذهب</span></div>
            <div class="war-stat"><span class="war-stat-icon">📍</span><span class="war-stat-label">التسليم</span><span class="war-stat-value">نقطة في الخريطة</span></div>
          </div>
          <button class="war-start-btn" id="war-start-extraction">🪙 ابدأ الاستخراج</button>
        </div>
      </div>
      <div class="war-detail-card hidden" id="war-detail-horde">
        <div class="war-detail-header">
          <span class="war-detail-icon">🌊</span>
          <span class="war-detail-title">حشد الأعداء</span>
        </div>
        <div class="war-detail-body">
          <p>موجات متصاعدة من الوحوش — كل موجة أعداد وقوة أكبر من سابقتها. اصمد حتى الموجة 20 لتحقيق النصر!</p>
          <div class="war-detail-stats">
            <div class="war-stat"><span class="war-stat-icon">⚔️</span><span class="war-stat-label">نوع القتال</span><span class="war-stat-value">PvE (حشد)</span></div>
            <div class="war-stat"><span class="war-stat-icon">📈</span><span class="war-stat-label">التصعيد</span><span class="war-stat-value">قوة وعدد متزايدان</span></div>
            <div class="war-stat"><span class="war-stat-icon">🏆</span><span class="war-stat-label">الفوز</span><span class="war-stat-value">الصمود حتى الموجة 20</span></div>
          </div>
          <button class="war-start-btn" id="war-start-horde">🌊 ابدأ الحشد</button>
        </div>
      </div>
      <div class="war-detail-card hidden" id="war-detail-cave">
        <div class="war-detail-header">
          <span class="war-detail-icon">🕯️</span>
          <span class="war-detail-title">استكشاف الكهف</span>
        </div>
        <div class="war-detail-body">
          <p>ادخل الكهف المظلم — أرضية سوداء وبراكين ووحوش نارية. استكشف الأنفاق واجمع الكنوز النادرة!</p>
          <div class="war-detail-stats">
            <div class="war-stat"><span class="war-stat-icon">⚔️</span><span class="war-stat-label">نوع القتال</span><span class="war-stat-value">PvE (كهف)</span></div>
            <div class="war-stat"><span class="war-stat-icon">🌋</span><span class="war-stat-label">البيئة</span><span class="war-stat-value">ظلام + حمم</span></div>
            <div class="war-stat"><span class="war-stat-icon">💎</span><span class="war-stat-label">الكنوز</span><span class="war-stat-value">أشياء نادرة</span></div>
          </div>
          <button class="war-start-btn" id="war-start-cave">🕯️ ادخل الكهف</button>
        </div>
      </div>
      <div id="war-tribal-section" class="war-tribal-section">
        <div class="panel-header" style="margin-top:16px;font-size:0.9rem">⚜️ ساحات الحرب القبلية</div>
        <div id="war-tribal-content"></div>
      </div>
    </div>
  `;
  return div;
};

GameUI.prototype.renderRanking = function() {
  const list = document.getElementById("ranking-list");
  if (!list) return;
  const apiBase = this.world?.apiBase || "";
  const mode = this._rankingMode || "all";

  // تبويبا الترتيب: الكل (القوة) / هذا الأسبوع (قتلات تُصفَّر أسبوعياً — فرصة قمة لكل لاعب!)
  let tabs = document.getElementById("ranking-tabs");
  if (!tabs) {
    tabs = document.createElement("div");
    tabs.id = "ranking-tabs";
    tabs.className = "ranking-tabs";
    list.parentElement?.insertBefore(tabs, list);
  }
  tabs.innerHTML = `
    <button class="ranking-tab${mode === 'all' ? ' active' : ''}" data-mode="all">🏆 الأقوى</button>
    <button class="ranking-tab${mode === 'weekly' ? ' active' : ''}" data-mode="weekly">🔥 أبطال الأسبوع</button>
    <button class="ranking-tab${mode === 'modes' ? ' active' : ''}" data-mode="modes">⚔️ أبطال الأنماط</button>
    <button class="ranking-tab${mode === 'honor' ? ' active' : ''}" data-mode="honor">🏅 لوحة الشرف</button>
  `;
  tabs.querySelectorAll(".ranking-tab").forEach(btn => {
    btn.addEventListener("click", () => {
      this._rankingMode = btn.dataset.mode;
      this.renderRanking();
    });
  });

  if (mode === "honor") {
    this._renderHonorBoard(list);
    return;
  }
  if (mode === "modes") {
    this._renderModeBoards(list, apiBase);
    return;
  }

  list.innerHTML = `<div style="text-align:center;padding:20px;color:var(--beige-dark)">⏳ جاري التحميل...</div>`;
  const url = mode === "weekly" ? "/api/leaderboard?sort=weekly" : "/api/leaderboard";
  fetch(apiBase + url)
    .then(r => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
    .then(players => {
      list.innerHTML = "";
      if (mode === "weekly") {
        const note = document.createElement("div");
        note.className = "ranking-weekly-note";
        note.textContent = "⏳ يُصفَّر الترتيب كل أسبوع — الجميع يبدأ من الصفر. كن بطل هذا الأسبوع!";
        list.appendChild(note);
      }
      if (!players || players.length === 0 || (mode === "weekly" && players.every(p => !p.weeklyKills))) {
        const empty = document.createElement("div");
        empty.style.cssText = "text-align:center;padding:20px;color:var(--beige-dark)";
        empty.textContent = mode === "weekly" ? "لا قتلات هذا الأسبوع بعد — كن الأول! ⚔️" : "لا يوجد لاعبون بعد";
        list.appendChild(empty);
        return;
      }
      const myName = this.world?.username || "";
      players.forEach((p, i) => {
        if (mode === "weekly" && !p.weeklyKills) return;
        const isMe = p.username === myName;
        const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : (i + 1);
        const card = document.createElement("div");
        card.className = `rank-card${isMe ? " rank-card-me" : ""}`;
        card.innerHTML = `
          <div class="rank-num">${medal}</div>
          <div class="rank-avatar">${isMe ? "🐪" : "🧙"}</div>
          <div class="rank-info">
            <div class="rank-name">${isMe ? "⭐ " : ""}${escapeHtml(p.username)}${isMe ? " (أنت)" : ""}</div>
            <div class="rank-power">${mode === "weekly"
              ? `⚔️ ${formatNumber(p.weeklyKills || 0)} قتلة هذا الأسبوع`
              : `👊 ${formatNumber(p.army_power ?? p.power ?? 0)} | 💵 ${formatNumber(p.cash ?? 0)}`}</div>
          </div>
        `;
        list.appendChild(card);
      });
    })
    .catch(() => {
      list.innerHTML = `<div style="text-align:center;padding:20px;color:var(--red)">❌ فشل التحميل</div>`;
    });
};

// ⚔️ أبطال أنماط الحرب: أفضل 10 في كل نمط (الأرقام يسجلها الخادم عند استلام المكافأة)
GameUI.prototype._renderModeBoards = function(list, apiBase) {
  const boards = [
    { id: "season", icon: "🏆", title: "موسم الحرب: أكثر نقاط", unit: "نقطة" },
    { id: "horde", icon: "🌊", title: "الحشد: أعلى موجة", unit: "موجة" },
    { id: "cave", icon: "🕯️", title: "الكهف: أعمق طابق", unit: "طابق" },
    { id: "extraction", icon: "🪙", title: "الاستخراج: أكثر ذهب في جولة", unit: "🪙" },
  ];
  list.innerHTML = `<div style="text-align:center;padding:20px;color:var(--beige-dark)">⏳ جاري التحميل...</div>`;
  const myName = this.world?.username || "";
  Promise.all(boards.map(b => fetch(`${apiBase}/api/leaderboard?sort=${b.id}`)
    .then(r => (r.ok ? r.json() : []))
    .catch(() => [])))
    .then(results => {
      list.innerHTML = boards.map((b, bi) => {
        const rows = (results[bi] || []).slice(0, 10);
        const body = rows.length
          ? rows.map((p, i) => {
            const isMe = p.username === myName;
            const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : (i + 1);
            return `<div class="rank-card${isMe ? " rank-card-me" : ""}">
              <div class="rank-num">${medal}</div>
              <div class="rank-info">
                <div class="rank-name">${isMe ? "⭐ " : ""}${escapeHtml(p.username)}${isMe ? " (أنت)" : ""}</div>
                <div class="rank-power">${formatNumber(p.value)} ${b.unit}</div>
              </div>
            </div>`;
          }).join("")
          : `<div class="ranking-weekly-note">لا أحد بعد. ادخل ${b.icon} وكن الأول!</div>`;
        return `<div class="panel-header" style="margin-top:12px">${b.icon} ${b.title}</div>${body}`;
      }).join("");
    });
};

// 🏅 لوحة الشرف الحية — أغنى تاجر، سفّاح قطّاع الطرق، أكبر تحالف (تُحدَّث كل 60 ثانية من السيرفر)
GameUI.prototype._renderHonorBoard = function(list) {
  const board = this.world?._liveLeaderboard;
  if (!board || !board.updatedAt) {
    list.innerHTML = `<div style="text-align:center;padding:20px;color:var(--beige-dark)">⏳ لوحة الشرف تتحدّث كل دقيقة — انتظر قليلاً...</div>`;
    return;
  }
  const entries = [
    { icon: "🪙", title: "أغنى تاجر", data: board.richestTrader, valueLabel: (v) => `${formatNumber(v)} 💵` },
    { icon: "⚔️", title: "سفّاح قطّاع الطرق", data: board.banditSlayer, valueLabel: (v) => `${formatNumber(v)} قوة قتالية` },
    { icon: "🏕️", title: "أكبر قبيلة", data: board.topAlliance, valueLabel: (v) => `${formatNumber(v)} قوة قبلية` },
  ];
  list.innerHTML = entries.map(e => {
    const name = e.data?.username || e.data?.name;
    if (!name) {
      return `<div class="rank-card"><div class="rank-num">${e.icon}</div><div class="rank-info"><div class="rank-name">${e.title}</div><div class="rank-power">لا بيانات بعد</div></div></div>`;
    }
    return `
      <div class="rank-card">
        <div class="rank-num">${e.icon}</div>
        <div class="rank-info">
          <div class="rank-name">${e.title}: ${escapeHtml(name)}</div>
          <div class="rank-power">${e.valueLabel(e.data.value || 0)}</div>
        </div>
      </div>`;
  }).join('');
};

GameUI.prototype.renderTerritories = function() {
  const container = document.getElementById("lands-buildings");
  if (!container) return;
  if (!this._landsInitialized) {
    this._initLandsPage();
  }
};

GameUI.prototype._initLandsPage = function() {
  if (this._landsInitialized) return;
  this._landsInitialized = true;
  if (!this.village) return;
  const villageData = this.village.currentVillage;
  if (!villageData) return;

  const bg = villageData.bg || (typeof ImageResolver !== 'undefined' ? ImageResolver.src('landsBg') : 'assets/images/bg-village.jpg');
  const bgEl = document.getElementById('lands-bg');
  if (bgEl) bgEl.style.backgroundImage = `url('${bg}')`;

  this._landsState = {};
  for (const b of this.village.buildings) {
    const landsState = this._toLandsState(b.state);
    this._landsState[b.id] = { state: landsState, level: b.level || 1, unlocked: b.state !== 'locked' };
  }

  if (window._pendingLandsState) {
    for (const [id, saved] of Object.entries(window._pendingLandsState)) {
      const vb = this.village.buildings.find(b => b.id === id);
      if (vb) {
        if (saved.state === 'built') { vb.state = 'ready'; vb.level = saved.level || 1; }
        else if (saved.state === 'building') { vb.state = 'building'; }
        else { vb.state = 'locked'; }
        this._landsState[id] = { state: saved.state || 'empty', level: saved.level || 1, unlocked: saved.unlocked ?? (vb.state !== 'locked') };
      }
    }
    delete window._pendingLandsState;
  }

  this._landsProgress = this.village.buildings.filter(b => b.state === 'ready').length;
  this._landsMax = this.village.buildings.length;
  this._renderLandsBuildings();
};

GameUI.prototype._toLandsState = function(villageState) {
  if (villageState === 'ready') return 'built';
  if (villageState === 'building') return 'building';
  if (villageState === 'locked') return 'locked';
  return 'empty';
};

GameUI.prototype._toVillageState = function(landsState) {
  if (landsState === 'built') return 'ready';
  if (landsState === 'building') return 'building';
  return 'locked';
};

GameUI.prototype._renderLandsBuildings = function() {
  const container = document.getElementById('lands-buildings');
  if (!container || !this.village) return;
  container.innerHTML = '';
  const villageData = this.village.currentVillage;
  const infoEl = document.getElementById('lands-village-info');
  if (infoEl && villageData) {
    const progress = this.village.getProgress();
    infoEl.innerHTML = `<div class="lands-village-name">${villageData.name}</div><div class="lands-village-progress">${progress.built}/${progress.total} مبنى</div>`;
  }
  const nextBtn = document.getElementById('lands-next-village-btn');
  if (nextBtn) {
    const canMove = this.village.canMoveToNext();
    nextBtn.classList.toggle('hidden', !canMove);
    nextBtn.onclick = () => {
      // 🏗️ الخادم يخصم تكلفة الانتقال أولًا (villageServer.moveNext)
      this._villageAction("move", { villageId: this.village.currentVillageId }, () => {
        const storyManager = window._storyManager;
        if (storyManager && storyManager.canCompleteChapter()) {
          storyManager.completeChapter();
        }
        if (this.village.moveToNext()) {
          this._landsInitialized = false;
          this._initLandsPage();
          this.showNotification(`🎉 تم الانتقال إلى ${this.village.currentVillage.name}!`);
        }
      });
    };
  }
  for (const b of this.village.buildings) {
    const st = this._landsState[b.id];
    const imgSet = b.img || { empty: '', building: '', built: '' };
    const isLocked = st.state === 'locked';
    const imgSrc = st.state === 'built' ? imgSet.built
      : st.state === 'building' ? imgSet.building
      : isLocked ? '' : imgSet.empty;
    const badgeText = st.state === 'built' ? 'تم'
      : st.state === 'building' ? 'يبني'
      : isLocked ? 'مقفل'
      : 'فارغ';
    const badgeClass = st.state === 'built' ? 'lands-badge-done'
      : st.state === 'building' ? 'lands-badge-progress'
      : isLocked ? 'lands-badge-locked'
      : 'lands-badge-empty';
    const btn = document.createElement('button');
    btn.className = 'lands-building lands-state-' + st.state + (isLocked ? ' lands-building-locked' : '');
    btn.style.right = (b.x ?? 50) + '%';
    btn.style.top = (b.y ?? 50) + '%';
    btn.dataset.id = b.id;
    // 🎨 طبقة العرض الجديدة: صورة 2.5D شفافة فوق أرض الحديقة، مع بديل خفيف إن غابت الصورة
    const hasArt = !!imgSrc;
    const artHtml = isLocked
      ? `<div class="lb-locked-plot"><span class="lb-lock">🔒</span></div>`
      : (hasArt
          ? `<img class="lb-art" src="${imgSrc}" alt="${b.name}" loading="lazy" onerror="this.style.display='none'">`
          : `<div class="lb-empty-plot"><span>${b.icon || '🏗️'}</span></div>`);
    btn.innerHTML = `
      <div class="lands-building-pad">
        ${artHtml}
        <span class="lands-state-badge ${badgeClass}">${badgeText}</span>
      </div>
      <div class="lands-building-name">${b.name}</div>
    `;
    btn.addEventListener('click', () => this._onLandsBuildingClick(b.id));
    container.appendChild(btn);
  }
};

GameUI.prototype._onLandsBuildingClick = function(id) {
  if (!this.village) return;
  const b = this.village.buildings.find(x => x.id === id);
  if (!b) return;
  const st = this._landsState[id];
  if (st.state === 'locked') {
    // شرط مستوى القرية يُفحص عند الانتقال إليها (village.canMoveToNext)؛ لا نكرره هنا
    // حتى لا يُحبس لاعب انتقل سابقًا بشرط أقدم داخل قريته.
    // فتح المبنى: يتطلب محاربة الوحش وتكلفة البناء
    this.showBuildingModal(b, this._landsBuildingCard(id));
    return;
  }
  if (st.state === 'empty') {
    this.showBuildingModal(b, this._landsBuildingCard(id));
  } else if (st.state === 'building') {
    // 🔨 الإنهاء الفوري صار يكلف مطارق (finishInstant في village.js) — كانت
    // نقرة واحدة تنهي أي بناء مجانًا، فيصبح زمن البناء والمطارق بلا معنى
    if (b.finishInstant(this.economy)) {
      st.state = 'built';
      this._landsToast(`🔨 إنهاء فوري: ${b.name}`);
    } else {
      this._landsToast(`⏳ يحتاج ${b.instantFinishCost} 🔨 للإنهاء الفوري`);
    }
    this._renderLandsBuildings();
    this._updateLandsProgress();
    this._openLandsUpgradeModal(id);
  } else if (st.state === 'built') {
    this._openLandsUpgradeModal(id);
  }
};

GameUI.prototype._landsBuildingCard = function(id) {
  const container = document.getElementById('lands-buildings');
  if (!container) return null;
  return Array.from(container.children).find(el => el.dataset.id === id) || null;
};

GameUI.prototype._updateLandsProgress = function() {};

GameUI.prototype.checkBuildingUnlocks = function() {
  if (!this.village) return;
  // في النظام الجديد، المباني تُبنى تدريجياً ضمن القرية الحالية
  // نتحقق فقط من إمكانية الانتقال للقرية التالية
  if (this.village.isVillageComplete() && this.village.canMoveToNext()) {
    this.showNotification(`🎉 اكتملت قرية ${this.village.currentVillage.name}! يمكنك الانتقال للقرية التالية.`);
  }
};

GameUI.prototype._openLandsUpgradeModal = function(id) {
  if (!this.village) return;
  const b = this.village.buildings.find(x => x.id === id);
  if (!b) return;
  const st = this._landsState[id];
  if (st.state !== 'built') return;
  const overlay = document.getElementById('lands-modal');
  const imgEl = document.getElementById('lands-modal-img');
  const nameEl = document.getElementById('lands-modal-name');
  const levelEl = document.getElementById('lands-modal-level');
  const costEl = document.getElementById('lands-modal-cost');
  if (!overlay) return;
  const imgSet = b.img || { built: '' };
  if (imgEl) imgEl.src = imgSet.built;
  if (nameEl) nameEl.textContent = b.name;
  if (levelEl) levelEl.textContent = 'المستوى ' + st.level;
  const cost = b.currentUpgradeCost;
  const costText = Object.entries(cost).map(([res, amt]) => {
    const icons = { gold: '🪙', cash: '💵', gems: '💎', hammers: '🔨', scrolls: '📜', food: '🌾' };
    return `${icons[res] || '•'} ${amt}`;
  }).join(' + ');
  if (costEl) costEl.textContent = 'تكلفة الترقية: ' + costText;
  overlay.classList.remove('hidden');
  const upgradeBtn = document.getElementById('lands-modal-upgrade');
  const closeBtn = document.getElementById('lands-modal-close');
  if (upgradeBtn) {
    upgradeBtn.onclick = null;
    upgradeBtn.onclick = () => {
      if (b.canUpgrade(this.economy)) {
        if (upgradeBtn.disabled) return;
        upgradeBtn.disabled = true;
        // 🏗️ الخادم يخصم التكلفة ويرفع المستوى، ثم نطبق نفس الترقية هنا
        this._villageAction("upgrade", { villageId: b.villageId, buildingId: b.id, toLevel: b.level + 1 }, (msg) => {
          upgradeBtn.disabled = false;
          if (!msg.already) b.upgrade(this.economy);
          if (Number(msg.level) > 0 && b.level !== msg.level) b.level = msg.level;
          st.level = b.level;
        this._landsToast('تمت الترقية إلى المستوى ' + b.level);
        if (levelEl) levelEl.textContent = 'المستوى ' + b.level;
        const newCost = b.currentUpgradeCost;
        const newCostText = Object.entries(newCost).map(([res, amt]) => {
          const icons = { gold: '🪙', cash: '💵', gems: '💎', hammers: '🔨', scrolls: '📜', food: '🌾' };
          return `${icons[res] || '•'} ${amt}`;
        }).join(' + ');
          if (costEl) costEl.textContent = 'تكلفة الترقية: ' + newCostText;
          this.updateTopBar();
        }, () => { upgradeBtn.disabled = false; });
      } else {
        showResourceSources(this, b.currentUpgradeCost, { title: `ترقية ${b.name}` });
      }
    };
  }
  if (closeBtn) {
    closeBtn.onclick = null;
    closeBtn.onclick = () => overlay.classList.add('hidden');
  }
  overlay.onclick = (e) => { if (e.target === overlay) overlay.classList.add('hidden'); };
};

GameUI.prototype._landsToast = function(msg) {
  const el = document.getElementById('lands-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 1600);
};

/** 👥 شريط الحزب في صفحة الحرب: حالة الحزب + بحث سريع + فتح نافذة الحزب */
GameUI.prototype.renderWarPartyBar = function() {
  const el = document.getElementById("war-party-bar");
  if (!el) return;
  const w = this.world;
  const members = w?.partyMembers || [];
  const others = members.filter(n => n !== w?.username);
  const q = w?._quickMatch;
  let text;
  if (q) text = `⏳ نبحث لك عن فريق...<small>ستدخلون معًا تلقائيًا</small>`;
  else if (w?.partyCode) text = `👥 فريقك: ${others.length ? escapeHtml(others.join("، ")) : "بانتظار أصدقائك"}<small>الحشد تعاوني والغارة حلفاء · ابدأوا معًا من «الفريق»</small>`;
  else text = `👥 العب مع فريق<small>الحشد أسهل معًا، والغنائم لكل واحد منكم</small>`;
  el.innerHTML = `<div class="wpb-text">${text}</div>
    ${q ? '<button class="wpb-alt" data-act="cancel">إلغاء</button>'
      : `${w?.partyCode ? "" : '<button data-act="quick">⚡ فريق سريع للحشد</button>'}<button class="wpb-alt" data-act="party">${w?.partyCode ? "الفريق" : "ادعُ صديقًا"}</button>`}`;
  el.querySelector('[data-act="quick"]')?.addEventListener("click", () => { w?.quickMatch?.("horde"); this.renderWarPartyBar(); });
  el.querySelector('[data-act="cancel"]')?.addEventListener("click", () => { w?.cancelQuickMatch?.(); this.renderWarPartyBar(); });
  el.querySelector('[data-act="party"]')?.addEventListener("click", async () => {
    const { openPartyModal } = await import("./party-ui.js");
    openPartyModal(w);
  });
  if (!this._warPartyBarSub && w?.store) {
    const re = () => { if (document.getElementById("war-party-bar")) this.renderWarPartyBar(); };
    this._warPartyBarSub = ["partyCode", "partyMembers", "quickMatch"].map(k => w.store.on(k, re));
  }
};

/**
 * ⚔️ «الحرب» = لوبي الحرب وحده (js/ui/war-lobby.js): البطل على المنصة، النمط، الأسلحة، الدعوات.
 * صفحة الأنماط القديمة أُلغيت؛ «الغزو القبلي» انتقل إلى صفحة التحالف، وتذكرة الموسم في قائمة الأراضي.
 */
GameUI.prototype.renderWar = function() {
  const content = this.els?.content;
  if (content && content.style.display === "none") return; // الماب أو نمط مفتوح: يُفتح اللوبي عند الرجوع
  import("./war-lobby.js").then((m) => { if (this.currentScreen === "war") m.openWarLobby(this); }).catch(() => {});
};

/** 🎟️ بطاقة مختصرة لتذكرة الموسم: جولات الأنماط تمنح نقاطها هناك.
 *  (كان «موسم الحرب» نظامًا ثانيًا موازيًا بنقاط ومراحل خاصة — دُمج في التذكرة) */
GameUI.prototype.renderWarSeason = function() {
  this._renderWarBests();
  const el = document.getElementById("war-season-card");
  if (!el) return;
  const s = (typeof window !== "undefined" && window._retentionUI?.summary) || {};
  const tier = Number(s.seasonTier) || 0;
  el.innerHTML = `
    <div class="wsn-head">
      <div class="wsn-title">🎟️ تذكرة الموسم</div>
      <div class="wsn-sub">المستوى ${tier}/30${s.seasonClaimable ? " · 🎁 جوائز جاهزة" : ""}</div>
    </div>
    <div class="wsn-track"><div class="wsn-fill" style="width:${Math.min(100, (tier / 30) * 100)}%"></div></div>
    <div class="wsn-hint">كل جولة مكتملة في الحشد أو الكهف أو الاستخراج تمنحك نقاط موسم ⭐ <button type="button" class="wsn-tier-btn wsn-open-pass">افتح التذكرة</button></div>
  `;
  el.querySelector(".wsn-open-pass")?.addEventListener("click", () => window._retentionUI?.open("season"));
};

/** سطر صغير على بطاقة كل نمط: أفضل رقم وحالة تحدي اليوم */
GameUI.prototype._renderWarBests = function() {
  const prog = window._loadoutManager?.progress;
  if (!prog) return;
  const challenges = prog.getDailyChallenges();
  for (const m of ["extraction", "horde", "cave"]) {
    const el = document.getElementById(`war-best-${m}`);
    if (!el) continue;
    const st = prog.get(m) || {};
    const best = m === "horde" ? `🏆 موجة ${st.bestWave || 0}` : m === "cave" ? `🏆 طابق ${st.bestDepth || 0}` : `🏆 ${formatNumber(st.bestDeposited || 0)} 🪙`;
    const c = challenges.find(x => x.mode === m);
    const ch = c ? (c.claimed ? "🎯 ✅" : `🎯 ${c.progress}/${c.target}`) : "";
    el.textContent = `${best}  ·  ${ch}`;
  }
};

GameUI.prototype._renderTribalWarSection = function() {
  const container = document.getElementById("war-tribal-content");
  if (!container) return;
  const wm = this.warManager;
  if (!wm) {
    container.innerHTML = `<div style="text-align:center;padding:12px;color:var(--text-muted);font-size:0.8rem">⚠️ نظام الحرب القبلي غير متاح</div>`;
    return;
  }

  // حالة التحالف
  const am = this.allianceManager;
  if (!am || am.level === 0) {
    container.innerHTML = `
      <div class="tribal-war-card tribal-locked">
        <div class="tribal-war-icon">🏜️</div>
        <div class="tribal-war-text">
          <div class="tribal-war-title">تحالفك غير نشط</div>
          <div class="tribal-war-desc">ارقَ تحالفك أولاً للانضمام إلى الحروب القبلية</div>
        </div>
      </div>
    `;
    return;
  }

  const myPower = this.army ? this.army.totalArmyPower : 0;
  let html = `
    <div class="tribal-war-status">
      <div class="tribal-war-stat">
        <span class="tribal-stat-label">عشيرتك</span>
        <span class="tribal-stat-value">${am.tierName}</span>
      </div>
      <div class="tribal-war-stat">
        <span class="tribal-stat-label">قوة جيشك</span>
        <span class="tribal-stat-value">${this._fmt(myPower)}</span>
      </div>
      <div class="tribal-war-stat">
        <span class="tribal-stat-label">مستوى التحالف</span>
        <span class="tribal-stat-value">${am.level}/${am.maxLevel}</span>
      </div>
    </div>
  `;

  // الحروب الجارية
  const wars = wm.activeWars || [];
  if (wars.length === 0) {
    html += `<div class="tribal-war-empty">⚔️ لا توجد حروب قبلية نشطة حالياً</div>`;
  } else {
    html += `<div class="tribal-war-list">`;
    for (const war of wars) {
      const mySide = wm.getMySide(war);
      const timeLeft = Math.max(0, Math.floor((war.endsAt - Date.now()) / 1000));
      const mins = Math.floor(timeLeft / 60);
      const secs = timeLeft % 60;
      html += `
        <div class="tribal-war-card ${mySide === 'attacker' ? 'war-attacker' : mySide === 'defender' ? 'war-defender' : 'war-observer'}">
          <div class="tribal-war-header">
            <span class="war-tribe-name">${escapeHtml(war.attacker)}</span>
            <span class="war-vs">⚔️</span>
            <span class="war-tribe-name">${escapeHtml(war.defender)}</span>
          </div>
          <div class="tribal-war-scores">
            <span class="war-score">${war.attackerScore} نقطة</span>
            <span class="war-timer">⏱️ ${mins}:${secs.toString().padStart(2, '0')}</span>
            <span class="war-score">${war.defenderScore} نقطة</span>
          </div>
          <div class="tribal-war-loot">
            🪙 غنائم ${escapeHtml(war.attacker)}: ${war.attackerLoot || 0} | 🪙 غنائم ${escapeHtml(war.defender)}: ${war.defenderLoot || 0}
          </div>
          ${mySide ? `<button class="tribal-war-action-btn" data-war-id="${escapeHtml(war.id)}" data-side="${mySide}">🗡️ أرسل جيشك للحرب</button>` : ''}
        </div>
      `;
    }
    html += `</div>`;
  }

  // زر إعلان الحرب
  html += `
    <div class="tribal-war-declare-section" style="margin-top:12px">
      <button class="action-btn tribal-war-declare-btn" id="tribal-war-declare-btn">🗡️ أعلن الغزوة على قبيلة</button>
    </div>
  `;

  // الترتيب القبلي
  const rankings = wm.rankings || [];
  if (rankings.length > 0) {
    html += `<div class="panel-header" style="margin-top:12px;font-size:0.85rem">🏆 ترتيب القبائل</div>`;
    html += `<div class="tribal-rankings">`;
    rankings.slice(0, 10).forEach((r, i) => {
      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
      html += `
        <div class="tribal-ranking-row">
          <span class="tribal-rank-medal">${medal}</span>
          <span class="tribal-rank-name">${escapeHtml(r.name)}</span>
          <span class="tribal-rank-stats">🔥 ${r.wins} | 💔 ${r.losses} | 🪙 ${r.totalLoot}</span>
        </div>
      `;
    });
    html += `</div>`;
  }

  container.innerHTML = html;

  // ربط زر إعلان الحرب
  const declareBtn = container.querySelector('.tribal-war-declare-btn');
  if (declareBtn) {
    declareBtn.addEventListener('click', () => this._showWarDeclareModal());
  }

  // أزرار إرسال الجيش للحروب الجارية
  container.querySelectorAll('.tribal-war-action-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const warId = btn.dataset.warId;
      const side  = btn.dataset.side;
      const armyPower = this.army ? this.army.totalArmyPower : 0;
      if (wm.deployArmy(warId, 1, armyPower, side)) {
        if (this.world && this.world.store) {
          this.world.store.set('notification', { text: `🗡️ أرسلت جيشك بقوة ${this._fmt(armyPower)} للحرب القبلية!`, t: Date.now() });
        }
        wm.requestActiveWars();
      }
    });
  });
};

GameUI.prototype._renderTribalAllianceSection = function() {
  const container = document.getElementById("alliance-tribal-content");
  if (!container) return;
  const am = this.allianceManager;
  if (!am) {
    container.style.display = "none";
    return;
  }
  container.style.display = "";

  if (!am.tribeName) {
    this._renderAllianceOnboarding(container, am);
    return;
  }

  this._renderAllianceRoster(container, am);
};

// 🏜️ شاشة "بلا تحالف بعد" — إنشاء قبيلة جديدة أو البحث عن قبيلة موجودة للانضمام
GameUI.prototype._renderAllianceOnboarding = function(container, am) {
  const activeTab = this._allianceOnboardingTab || "create";

  if (am.hasPendingJoinRequest) {
    container.innerHTML = `
      <div class="tribal-onboarding-card">
        <div class="tribal-onboarding-icon">⏳</div>
        <div class="tribal-onboarding-title">طلب انضمامك قيد المراجعة</div>
        <div class="tribal-onboarding-desc">أرسلت طلب انضمام لقبيلة — انتظر موافقة شيخها. سيصلك إشعار فور الرد.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="tribal-tabs">
      <button class="tribal-tab-btn ${activeTab === "create" ? "active" : ""}" data-tab="create">🏜️ إنشاء قبيلة</button>
      <button class="tribal-tab-btn ${activeTab === "search" ? "active" : ""}" data-tab="search">🔍 بحث/انضمام</button>
    </div>
    <div id="tribal-onboarding-panel"></div>
  `;

  container.querySelectorAll(".tribal-tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      this._allianceOnboardingTab = btn.dataset.tab;
      this._renderAllianceOnboarding(container, am);
    });
  });

  const panel = document.getElementById("tribal-onboarding-panel");
  if (activeTab === "create") {
    panel.innerHTML = `
      <div class="tribal-onboarding-card">
        <div class="tribal-onboarding-icon">🏕️</div>
        <div class="tribal-onboarding-title">أنشئ قبيلتك الخاصة</div>
        <div class="tribal-onboarding-desc">اختر اسماً فريداً لقبيلتك — ستصبح شيخها، ويمكنك دعوة محاربين وإدارة الأعضاء والخزينة والحروب القبلية.</div>
        <input type="text" id="tribal-name-input" class="tribal-input-full" placeholder="اسم القبيلة..." maxlength="30" />
        <button id="tribal-name-confirm-btn" class="action-btn upgrade-btn" style="width:100%">🏜️ إنشاء القبيلة</button>
        <div id="tribal-create-error" style="color:var(--accent-red);font-size:0.7rem;margin-top:6px"></div>
      </div>
    `;
    const input = document.getElementById("tribal-name-input");
    const btn = document.getElementById("tribal-name-confirm-btn");
    const errorEl = document.getElementById("tribal-create-error");
    am.onActionError = (reason) => {
      if (errorEl) errorEl.textContent = reason === "name_taken" ? "⚠️ هذا الاسم مُستخدَم بالفعل — اختر اسماً آخر" : `⚠️ ${reason}`;
    };
    am.onAllianceUpdated = () => this.requestRender("alliance");
    btn.addEventListener("click", () => {
      const name = input.value.trim();
      if (!name) { errorEl.textContent = "⚠️ اكتب اسماً للقبيلة"; return; }
      am.create(name, "🏜️");
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") btn.click(); });
  } else {
    panel.innerHTML = `
      <div class="tribal-onboarding-card" style="text-align:right">
        <input type="text" id="tribal-search-input" class="tribal-input-full" placeholder="ابحث باسم القبيلة..." maxlength="30" />
        <div id="tribal-search-results" class="tribal-search-results"></div>
      </div>
    `;
    const searchInput = document.getElementById("tribal-search-input");
    const resultsEl = document.getElementById("tribal-search-results");

    am.onSearchResults = (results) => {
      if (!resultsEl) return;
      if (results.length === 0) {
        resultsEl.innerHTML = `<div style="text-align:center;font-size:0.72rem;color:var(--text-secondary);padding:10px">لا توجد نتائج</div>`;
        return;
      }
      resultsEl.innerHTML = results.map(r => `
        <div class="tribal-search-row">
          <span class="tribal-search-banner">${escapeHtml(r.banner || "🏕️")}</span>
          <div class="tribal-search-info">
            <div class="tribal-search-name">${escapeHtml(r.name)}</div>
            <div class="tribal-search-meta">👥 ${r.memberCount} • 🔥 ${this._fmt(r.tribePower)}</div>
          </div>
          <button class="tribal-search-join-btn" data-id="${r.id}">طلب انضمام</button>
        </div>
      `).join("");
      resultsEl.querySelectorAll(".tribal-search-join-btn").forEach(btn => {
        btn.addEventListener("click", () => {
          btn.disabled = true;
          btn.textContent = "تم الإرسال ✓";
          am.requestJoin(btn.dataset.id);
          setTimeout(() => this.requestRender("alliance"), 600);
        });
      });
    };

    let searchDebounce = null;
    searchInput.addEventListener("input", () => {
      clearTimeout(searchDebounce);
      const q = searchInput.value.trim();
      if (!q) { resultsEl.innerHTML = ""; return; }
      searchDebounce = setTimeout(() => am.search(q), 250);
    });
  }
};

// 🏜️ لوحة القبيلة الكاملة (عضو/شيخ) — معلومات + خزينة + طلبات معلَّقة + أعضاء
GameUI.prototype._renderAllianceRoster = function(container, am) {
  const state = am.getState();
  const myRank = state.myRank;
  const isShaykh = myRank && myRank.id === "shaykh";
  const myName = this.playerName || "???";

  am.onAllianceUpdated = () => this.requestRender("alliance");
  am.onJoinRequestReceived = () => this.requestRender("alliance");

  let html = `
    <div class="tribal-alliance-header">
      <span class="tribal-alliance-banner">${escapeHtml(state.tribeBanner || "🏕️")}</span>
      <span class="tribal-alliance-name">${escapeHtml(state.tribeName)}</span>
    </div>
  `;

  html += `
    <div class="tribal-alliance-info">
      <div class="tribal-info-item">👥 الأعضاء <strong>${state.memberCount}</strong></div>
      <div class="tribal-info-item">🔥 قوة القبيلة <strong>${this._fmt(state.tribePower)}</strong></div>
      <div class="tribal-info-item">🪙 الخزينة <strong>${this._fmt(state.treasury)}</strong></div>
    </div>
  `;

  html += `
    <div class="tribal-treasury-box">
      <div class="tribal-treasury-bar-track">
        <div class="tribal-treasury-bar-fill" style="width:${Math.min(100, (state.treasury / 5000) * 100)}%"></div>
      </div>
      <div class="tribal-treasury-row">
        <input type="number" id="tribal-contribute-input" value="100" min="1" class="tribal-input" />
        <button id="tribal-contribute-btn" class="action-btn" style="padding:4px 12px">💰 ساهم</button>
        ${isShaykh && state.canUpgrade ? `<button id="tribal-upgrade-from-treasury-btn" class="action-btn upgrade-btn" style="padding:4px 12px;margin-right:4px">▲ ترقية (${this._fmt(state.upgradeCost)} 🪙)</button>` : ""}
      </div>
    </div>
  `;

  // طلبات انضمام معلَّقة — للشيخ فقط
  if (isShaykh && state.pendingRequests.length > 0) {
    html += `<div class="panel-header" style="font-size:0.85rem">📨 طلبات الانضمام (${state.pendingRequests.length})</div>`;
    html += `<div class="tribal-requests-list">`;
    for (const r of state.pendingRequests) {
      html += `
        <div class="tribal-request-row">
          <span class="tribal-request-name">${escapeHtml(r.username)}</span>
          <button class="tribal-request-approve-btn" data-name="${escapeHtml(r.username)}">✓ قبول</button>
          <button class="tribal-request-reject-btn" data-name="${escapeHtml(r.username)}">✕ رفض</button>
        </div>
      `;
    }
    html += `</div>`;
  }

  html += `<div class="panel-header" style="margin-top:10px;font-size:0.85rem">👥 أعضاء القبيلة</div>`;
  html += `<div class="tribal-members-list">`;
  for (const m of state.members) {
    const rankInfo = am.getRank(m.rank);
    const rankIcon = rankInfo ? rankInfo.icon : "🏜️";
    const rankName = rankInfo ? rankInfo.name : m.rank;
    const isMe = m.username === myName;
    const canManage = isShaykh && !isMe;
    html += `
      <div class="tribal-member-row">
        <span class="tribal-member-online-dot ${m.online ? "online" : ""}" title="${m.online ? "متصل" : "غير متصل"}"></span>
        <span class="tribal-member-rank-icon">${rankIcon}</span>
        <span class="tribal-member-name">${escapeHtml(m.username)}${isMe ? " (أنت)" : ""}</span>
        <span class="tribal-member-rank-name">${rankName}</span>
        <span class="tribal-member-contribution">🪙 ${this._fmt(m.contribution || 0)}</span>
        <span class="tribal-member-power">🔥 ${this._fmt(m.power || 0)}</span>
        ${canManage ? `
          <button class="tribal-promote-btn" data-name="${escapeHtml(m.username)}" title="ترقية">⬆</button>
          <button class="tribal-demote-btn" data-name="${escapeHtml(m.username)}" title="تنزيل">⬇</button>
          <button class="tribal-kick-btn" data-name="${escapeHtml(m.username)}" title="طرد">✕</button>
        ` : ""}
      </div>
    `;
  }
  html += `</div>`;

  html += `<button id="tribal-leave-btn" class="tribal-leave-btn">🚪 مغادرة القبيلة</button>`;

  container.innerHTML = html;

  const contributeBtn = document.getElementById("tribal-contribute-btn");
  const contributeInput = document.getElementById("tribal-contribute-input");
  if (contributeBtn && contributeInput) {
    contributeBtn.addEventListener("click", () => {
      const val = parseInt(contributeInput.value, 10);
      if (val > 0) am.contribute(val);
    });
  }

  const upgradeTreasuryBtn = document.getElementById("tribal-upgrade-from-treasury-btn");
  if (upgradeTreasuryBtn) {
    upgradeTreasuryBtn.addEventListener("click", () => am.upgradeFromTreasury(true));
  }

  container.querySelectorAll(".tribal-promote-btn").forEach(btn => {
    btn.addEventListener("click", () => am.promoteMember(btn.dataset.name));
  });
  container.querySelectorAll(".tribal-demote-btn").forEach(btn => {
    btn.addEventListener("click", () => am.demoteMember(btn.dataset.name));
  });
  container.querySelectorAll(".tribal-kick-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      if (confirm(`هل تريد طرد ${btn.dataset.name} من القبيلة؟`)) am.kickMember(btn.dataset.name);
    });
  });

  const approveBtns = container.querySelectorAll(".tribal-request-approve-btn");
  approveBtns.forEach(btn => {
    btn.addEventListener("click", () => am.approveRequest(btn.dataset.name));
  });
  container.querySelectorAll(".tribal-request-reject-btn").forEach(btn => {
    btn.addEventListener("click", () => am.rejectRequest(btn.dataset.name));
  });

  const leaveBtn = document.getElementById("tribal-leave-btn");
  if (leaveBtn) {
    leaveBtn.addEventListener("click", () => {
      const warning = isShaykh && state.memberCount > 1
        ? "أنت الشيخ — سيُرقَّى عضو آخر تلقائياً ليصبح شيخاً. هل تريد المغادرة؟"
        : "هل تريد مغادرة القبيلة؟";
      if (confirm(warning)) am.leaveAlliance();
    });
  }
};

GameUI.prototype._showWarDeclareModal = function() {
  const overlay = document.getElementById("modal-overlay");
  const card    = document.getElementById("modal-card");
  if (!overlay || !card) return;

  card.innerHTML = `
    <div class="flex items-center justify-between mb-3">
      <h3 class="font-bold text-base" style="color:var(--accent-red);font-family:'Cairo',sans-serif">🗡️ إعلان الغزوة القبلية</h3>
      <button id="war-modal-close-btn" class="text-xl leading-none" style="color:var(--text-secondary);background:none;border:none;cursor:pointer;font-family:inherit">&times;</button>
    </div>
    <div style="margin-bottom:12px">
      <label style="color:var(--text-secondary);font-size:0.8rem;display:block;margin-bottom:4px">اسم القبيلة المستهدفة</label>
      <input type="text" id="war-declare-input" placeholder="اكتب اسم القبيلة المستهدفة..." style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-surface);color:var(--text-primary);font-family:'Cairo',sans-serif;box-sizing:border-box" maxlength="30">
    </div>
    <div style="margin-bottom:12px">
      <label style="color:var(--text-secondary);font-size:0.8rem;display:block;margin-bottom:4px">قوة الجيش المعادي (تقدير)</label>
      <input type="number" id="war-declare-power" placeholder="0" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--border-light);background:var(--bg-surface);color:var(--text-primary);font-family:'Cairo',sans-serif;box-sizing:border-box" min="0">
    </div>
    <button id="war-declare-confirm" class="w-full py-3 rounded-xl font-bold text-base" style="background:var(--accent-red);color:#fff;border:none;cursor:pointer;font-family:inherit">⚔️ أعلن الغزوة!</button>
    <div id="war-declare-error" style="text-align:center;color:var(--accent-red);font-size:0.8rem;margin-top:8px"></div>
  `;
  overlay.classList.remove("hidden");
  document.body.classList.add("modal-open");

  document.getElementById("war-modal-close-btn").onclick = () => {
    overlay.classList.add("hidden");
    document.body.classList.remove("modal-open");
  };
  document.getElementById("war-declare-confirm").onclick = () => {
    const name  = document.getElementById("war-declare-input").value.trim();
    const power = parseInt(document.getElementById("war-declare-power").value) || 0;
    if (!name) {
      document.getElementById("war-declare-error").textContent = "⚠️ اكتب اسم القبيلة المستهدفة";
      return;
    }
    const wm = this.warManager;
    if (!wm) return;
    const ok = wm.declareWar(name, power);
    if (!ok) {
      document.getElementById("war-declare-error").textContent = "⚠️ لا يمكن الإرسال — تأكد من اتصالك بالخادم";
      return;
    }
    overlay.classList.add("hidden");
    document.body.classList.remove("modal-open");
    if (this.world && this.world.store) {
      this.world.store.set('notification', { text: `⚔️ أرسلت غزوتك القبلية على ${name}!`, t: Date.now() });
    }
  };
};

GameUI.prototype._fmt = function(n) { return formatNumber(n); };

GameUI.prototype.enterArena = function() {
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
  this.showPlayerPanel();
  if (this.world) this.world._pvpDisabled = false;
  this.world.enterWorldMap();
  this.showNotification("🌴 واحة الغنائم — قاتل اللاعبين واجمع الغنائم!");
};

GameUI.prototype.enterAdventure = function() {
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
  this.showPlayerPanel();
  if (this.world) {
    // ⚔️ العالم المفتوح مشترك: المس لاعبًا لتهاجمه أو تضيفه لفريقك أو تراسله.
    // الهجوم ممنوع داخل الواحة وعلى المحميّين (_pvpBlockReason والخادم يتحققان)
    this.world._pvpDisabled = false;
    // 📖 الخروج من معركة القصة: وحوشها الخاصة لا تبقى في العالم المشترك (يراها صاحبها
    // وحده)، ووحوش العالم تُطلب من الخادم فورًا
    if (this.world._campaignMode) {
      this.world.monsters = (this.world.monsters || []).filter((m) => !m._local);
      this.world.netSync?._requestMonsterRoster?.();
    }
    this.world._campaignMode = false;
    this.world.enterWorldMap();
  }
  this.showNotification("🐍 مغامرة الصحراء — قاتل الوحوش، والمس أي لاعب لتهاجمه أو تدعوه لفريقك");
};

GameUI.prototype.enterCampaign = function() {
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
  this.showPlayerPanel();
  if (this.world) {
    this.world._pvpDisabled = true;
    this.world._campaignMode = true;
    const storyManager = window._storyManager;
    const villageId = this.village?.currentVillageId || "wadi";
    const chapter = storyManager?.currentChapterData;
    // 🐉 الزعيم يظهر دائمًا في وضع الحملة ما دام غير مهزوم (كان يظهر فقط بعد
    // استيفاء كل شروط الفصل — أي أن قتله لا يقرر شيئًا، والفصل يُكمل بلا قتال)
    const includeBoss = storyManager?.isBossPending() || false;
    this.world.spawnCampaignMonsters(villageId, includeBoss);
    this.world.enterWorldMap();
    const objective = chapter ? chapter.title : "حملة الأبطال";
    this.showNotification(`🗺️ ${objective} — اقضِ على وحوش ${this.village?.currentVillage?.name || "القرية"}!`);
  }
};

// ═══════════════════════════════════════════════════════════════════
//  🎒 واجهة اختيار العتاد (Loadout) قبل الدخول لأي نمط
// ═══════════════════════════════════════════════════════════════════

/** إظهار شاشة اختيار العتاد قبل الدخول للنمط */
GameUI.prototype.showLoadoutScreen = function(modeName) {
  const loadoutMgr = window._loadoutManager;
  if (!loadoutMgr) {
    // إذا لم يكن هناك نظام شنطة، ندخل النمط مباشرة
    this._enterModeDirect(modeName);
    return;
  }

  // كل نمط له عتاده الخاص
  loadoutMgr.setMode?.(modeName);

  // تجهيز واجهة الشنطة
  const modeNames = { extraction: 'استخراج الذهب', horde: 'الحشد', cave: 'الكهف' };
  const modeIcons = { extraction: '🪙', horde: '🌊', cave: '🕯️' };
  
  const existing = document.getElementById("loadout-overlay");
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "loadout-overlay";
  overlay.className = "loadout-overlay";
  
  const hasBag = loadoutMgr.hasBag;
  const ownedWeapons = loadoutMgr.getOwnedWeapons();
  const availableItems = loadoutMgr.getAvailableItemsForMode(modeName);
  
  // الأيقونات العربية للأسلحة
  const _imgKey = (k, fb) => {
    const url = typeof ImageResolver !== 'undefined' ? ImageResolver.src(k) : null;
    return url ? `<img src="${url}" class="lod-icon-img" alt="">` : fb;
  };
  const weaponIcons = {
    'w1': _imgKey('itemDesertScimitar', '🗡️'), 'w2': '🏹', 'w3': '🔱',
    'w4': '🗡️', 'w5': '🏹🔥', 'w6': '🪓'
  };
  const itemIcons = {
    bandage: _imgKey('itemBandage', '🩹'), heal_potion: _imgKey('itemHealPotion', '🧪'),
    fire_sword: _imgKey('itemFireSword', '🗡️'), desert_shield: _imgKey('itemDesertShield', '🛡️'),
    power_helmet: _imgKey('itemPowerHelmet', '⛑️'), xp_scroll: _imgKey('itemXpScroll', '📜'),
    power_gem: _imgKey('itemPowerGem', '💎'), iron_sword: _imgKey('itemIronSword', '🗡️')
  };
  
  // ── بطاقات الأسلحة: صغيرة، ثلاث في الصف، والمجهز مميز بإطار أخضر ──
  let weaponsHtml = '<div class="loadout-weapons-grid">';
  for (const w of ownedWeapons) {
    const equipped = loadoutMgr.isWeaponEquipped(w.id);
    const canEquip = loadoutMgr.canEquipWeapon(w.id) && !equipped;
    const canUpg = w.level < w.maxLevel;
    weaponsHtml += `
      <div class="loadout-weapon-card${equipped ? ' loadout-equipped' : ''}" data-wid="${w.id}">
        <div class="lod-w-icon">${weaponIcons[w.id] || '🗡️'}</div>
        <div class="lod-w-name">${w.name}</div>
        <div class="lod-w-meta"><span class="lod-w-power">👊 ${w.power.toFixed(0)}</span><span class="lod-w-stars">${'★'.repeat(w.level)}${'☆'.repeat(Math.max(0, w.maxLevel - w.level))}</span></div>
        ${equipped ? '<div class="lod-equipped-badge">✓ مجهز</div>' : (canEquip ? '<button class="lod-equip-btn" data-wid="'+w.id+'">تجهيز</button>' : '<div class="lod-locked-badge">🔒 ممتلئ</div>')}
        ${canUpg ? `<button class="lod-w-upg-btn" data-wid="${w.id}" aria-label="ترقية ${w.name}" title="ترقية">⬆️</button>` : '<span class="lod-w-max" title="المستوى الأقصى">👑</span>'}
      </div>
    `;
  }
  if (!ownedWeapons.length) weaponsHtml += '<div class="loadout-no-items">لا تملك أسلحة بعد</div>';
  weaponsHtml += '</div>';

  // ── العناصر المتاحة لهذا النمط ──
  let itemsHtml = '<div class="loadout-items-grid">';
  if (availableItems.length === 0) {
    itemsHtml += `<div class="loadout-no-items lod-empty-items">
        <span>لا توجد عناصر متاحة لهذا النمط في مخزونك</span>
        <button class="lod-buy-market-btn" type="button">🛒 اشترِ من السوق</button>
      </div>`;
  } else {
    for (const item of availableItems) {
      const equipped = loadoutMgr.isItemEquipped(item.id);
      const canEquip = loadoutMgr.canEquipItem(item.id, modeName) && !equipped;
      itemsHtml += `
        <div class="loadout-item-card${equipped ? ' loadout-equipped' : ''}" data-iid="${item.id}">
          <div class="lod-i-icon">${itemIcons[item.id] || '📦'}</div>
          <div class="lod-i-info">
            <div class="lod-i-name">${(ITEM_DEFS[item.id]?.name) || item.id}</div>
            <div class="lod-i-count">×${item.count} · Lv.${item.level || 1}</div>
          </div>
          ${equipped ? '<div class="lod-equipped-badge">✓</div>' : (canEquip ? '<button class="lod-equip-item-btn" data-iid="'+item.id+'">➕</button>' : '<div class="lod-locked-badge">🔒</div>')}
        </div>
      `;
    }
  }
  itemsHtml += '</div>';

  // ── الشنطة: سطر واحد مختصر، وترقيتها في تبويب «التطويرات» ──
  const craftCostDesc = !loadoutMgr.isMaxLevel ? loadoutMgr.getCraftCostDescription() : '';
  const canCraftOrUpgrade = loadoutMgr.canCraftBag();
  const bagHtml = hasBag
    ? `<div class="loadout-bag-info">
        <span class="lod-bag-icon">${loadoutMgr.bagImg ? `<img class="lod-bag-img" src="${loadoutMgr.bagImg}" alt="${loadoutMgr.bagIcon}">` : loadoutMgr.bagIcon}</span>
        <span class="lod-bag-name">${loadoutMgr.bagName} <small>Lv.${loadoutMgr.bagLevel}</small></span>
        <span class="lod-bag-stats"><span class="lod-chip">🗡️ ${loadoutMgr.equippedWeapons.length}/${loadoutMgr.maxWeapons}</span><span class="lod-chip">📦 ${loadoutMgr.equippedItems.length}/${loadoutMgr.maxItems}</span></span>
      </div>`
    : `<div class="loadout-no-bag">
        <span>👜 ليس لديك شنطة بعد! اصنع واحدة لتحمل أسلحة وعناصر</span>
      </div>`;
  // بلا شنطة لم يكن هناك أي زر لصنعها، فيبقى نظام العتاد مقفلًا للأبد
  const bagUpgradeHtml = hasBag && loadoutMgr.isMaxLevel
    ? `<div class="loadout-upgrade-row loadout-maxed">👑 الشنطة في المستوى الأقصى!</div>`
    : `<div class="loadout-upgrade-row">
        <span class="lod-upg-label">
          <b>${hasBag ? `${loadoutMgr.bagIcon} ترقية الشنطة` : '🔨 اصنع الشنطة'}</b>
          <span class="lod-upgrade-cost">${craftCostDesc}</span>
        </span>
        <button class="lod-craft-btn" id="loadout-craft-btn" ${canCraftOrUpgrade ? '' : 'disabled'}>${hasBag ? 'ترقية' : 'اصنع'}</button>
      </div>`;

  const info = this._modeInfoParts(modeName);
  const first = loadoutMgr.progress?.isFirstTime?.(modeName);
  const upgCount = (canCraftOrUpgrade ? 1 : 0) + info.affordable;
  const tabs = [
    { id: 'gear', label: 'العتاد' },
    { id: 'upg', label: `التطويرات${upgCount ? ` <i class="lod-tab-dot">${upgCount}</i>` : ''}` },
    { id: 'guide', label: 'الشرح' },
  ];
  // التبويب يبقى كما هو بعد كل تجهيز/ترقية (الشاشة تُعاد رسمها)، والمرة الأولى تفتح الشرح
  const st = this._loadoutView && this._loadoutView.mode === modeName ? this._loadoutView : null;
  const tab = st?.tab || (first ? 'guide' : (hasBag ? 'gear' : 'upg'));
  const modeLabel = modeNames[modeName] || modeName;

  overlay.innerHTML = `
    <div class="loadout-bg"></div>
    <div class="loadout-panel lod-mode-${modeName}">
      <div class="loadout-header">
        <span class="loadout-mode-icon">${modeIcons[modeName] || '⚔️'}</span>
        <span class="loadout-heading">
          <span class="loadout-kicker">جهّز سلاحك ثم ابدأ</span>
          <span class="loadout-title">${modeLabel}</span>
        </span>
        <button class="loadout-close-btn" aria-label="إغلاق">✕</button>
      </div>

      ${info.best || info.challenge ? `<div class="lod-mode-strip">${info.best}${info.challenge}</div>` : ''}

      <div class="lod-tabs" role="tablist">
        ${tabs.map(t => `<button class="lod-tab${t.id === tab ? ' active' : ''}" data-tab="${t.id}" role="tab">${t.label}</button>`).join('')}
      </div>

      <div class="loadout-body">
        <div class="lod-pane${tab === 'gear' ? ' active' : ''}" data-pane="gear">
          ${bagHtml}
          ${hasBag ? '' : bagUpgradeHtml}
          <div class="loadout-section">
            <div class="loadout-section-title">الأسلحة <span class="lod-count">${loadoutMgr.equippedWeapons.length}/${loadoutMgr.maxWeapons}</span></div>
            ${weaponsHtml}
          </div>
          <div class="loadout-section">
            <div class="loadout-section-title">العناصر <span class="lod-count">${loadoutMgr.equippedItems.length}/${loadoutMgr.maxItems}</span>${availableItems.length ? '<button class="lod-market-link" type="button">🛒 السوق</button>' : ''}</div>
            ${itemsHtml}
          </div>
        </div>
        <div class="lod-pane${tab === 'upg' ? ' active' : ''}" data-pane="upg">
          ${bagUpgradeHtml}
          ${info.upgrades}
        </div>
        <div class="lod-pane${tab === 'guide' ? ' active' : ''}" data-pane="guide">
          <ul class="lod-guide-list">${info.guide}</ul>
        </div>
      </div>

      <div class="loadout-footer">
        <button class="loadout-auto-btn" id="loadout-auto-btn" title="تجهيز تلقائي">🎲 تلقائي</button>
        <button class="loadout-enter-btn" id="loadout-enter-btn">${modeIcons[modeName] || '⚔️'} ابدأ ${modeLabel}</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  const body = overlay.querySelector('.loadout-body');
  if (st?.scroll && body) body.scrollTop = st.scroll;
  this._loadoutView = { mode: modeName, tab, scroll: 0 };
  body?.addEventListener('scroll', () => { this._loadoutView.scroll = body.scrollTop; }, { passive: true });
  overlay.querySelectorAll('.lod-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tab;
      this._loadoutView = { mode: modeName, tab: t, scroll: 0 };
      overlay.querySelectorAll('.lod-tab').forEach(b => b.classList.toggle('active', b === btn));
      overlay.querySelectorAll('.lod-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === t));
      if (body) body.scrollTop = 0;
    });
  });
  const closeLoadout = () => { this._loadoutView = null; overlay.remove(); };
  overlay.querySelector('.loadout-bg')?.addEventListener('click', closeLoadout);
  overlay.querySelector('.loadout-close-btn')?.addEventListener('click', closeLoadout);
  
  // ── ربط الأحداث ──
  
  // تجهيز/إلغاء تجهيز الأسلحة
  overlay.querySelectorAll('.lod-equip-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const wid = btn.dataset.wid;
      if (loadoutMgr.equipWeapon(wid)) {
        this._markDirty?.();
        this._onSave?.();
        this.showNotification(`🗡️ تم تجهيز ${ownedWeapons.find(w => w.id === wid)?.name}`);
        overlay.remove();
        this.showLoadoutScreen(modeName);
      }
    });
  });
  // ⬆️ ترقية السلاح من شاشة التجهيز نفسها (الخادم يخصم ويؤكد، ثم نعيد رسم الشاشة)
  overlay.querySelectorAll('.lod-w-upg-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._upgradeWeapon?.(btn.dataset.wid, {
        onDone: () => {
          if (!document.getElementById('loadout-overlay')) return;
          overlay.remove();
          this.showLoadoutScreen(modeName);
        },
      });
    });
  });

  // 🛒 السوق فوق شاشة التجهيز على فلتر العلاج، وعند إغلاقه تُحدَّث العناصر
  overlay.querySelectorAll('.lod-buy-market-btn, .lod-market-link').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof this.openMarket !== 'function') return;
      this.openMarket({
        category: 'healing',
        onClose: () => {
          if (!document.getElementById('loadout-overlay')) return;
          overlay.remove();
          this.showLoadoutScreen(modeName);
        },
      });
    });
  });

  overlay.querySelectorAll('.loadout-weapon-card.loadout-equipped').forEach(card => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('.lod-w-upg-btn')) return;
      const wid = card.dataset.wid;
      if (wid && loadoutMgr.unequipWeapon(wid)) {
        this._markDirty?.();
        this._onSave?.();
        this.showNotification(`✕ إلغاء تجهيز السلاح`);
        overlay.remove();
        this.showLoadoutScreen(modeName);
      }
    });
  });
  
  // تجهيز/إلغاء تجهيز العناصر
  overlay.querySelectorAll('.lod-equip-item-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const iid = btn.dataset.iid;
      if (loadoutMgr.equipItem(iid, modeName)) {
        this._markDirty?.();
        this._onSave?.();
        this.showNotification(`📦 تم تجهيز العنصر`);
        overlay.remove();
        this.showLoadoutScreen(modeName);
      }
    });
  });
  overlay.querySelectorAll('.loadout-item-card.loadout-equipped').forEach(card => {
    card.addEventListener('click', () => {
      const iid = card.dataset.iid;
      if (iid && loadoutMgr.unequipItem(iid)) {
        this._markDirty?.();
        this._onSave?.();
        this.showNotification(`✕ إلغاء تجهيز العنصر`);
        overlay.remove();
        this.showLoadoutScreen(modeName);
      }
    });
  });
  
  // زر التجهيز التلقائي
  document.getElementById('loadout-auto-btn')?.addEventListener('click', () => {
    loadoutMgr.autoEquip(modeName);
    this._markDirty?.();
    this._onSave?.();
    this.showNotification('🎲 تم التجهيز التلقائي!');
    overlay.remove();
    this.showLoadoutScreen(modeName);
  });
  
  // زر الترقية/الصناعة
  document.getElementById('loadout-craft-btn')?.addEventListener('click', () => {
    if (loadoutMgr.craftBag()) {
      this._markDirty?.();
      this._onSave?.();
      this.showNotification(`⬆️ ${loadoutMgr.bagName} (Lv.${loadoutMgr.bagLevel})!`);
      this.updateTopBar();
      overlay.remove();
      this.showLoadoutScreen(modeName);
    } else {
      this.showNotification('❌ الموارد غير كافية لترقية الشنطة');
    }
  });
  
  // 🏆 تطويرات الاستخراج الدائمة
  overlay.querySelectorAll('.lod-mode-upg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const prog = loadoutMgr.progress;
      if (prog?.buyUpgrade(btn.dataset.upg, this.economy || window._economy)) {
        this._markDirty?.();
        this._onSave?.();
        this.updateTopBar?.();
        this.showNotification('⬆️ تم التطوير!');
        overlay.remove();
        this.showLoadoutScreen(modeName);
      } else {
        this.showNotification('❌ الذهب غير كافٍ');
      }
    });
  });

  // زر الدخول للنمط
  document.getElementById('loadout-enter-btn')?.addEventListener('click', () => {
    this._loadoutView = null;
    overlay.remove();
    this._enterModeDirect(modeName);
  });
};

/**
 * 🏆 أجزاء النمط في شاشة التجهيز: أفضل رقم وتحدي اليوم (شريط أعلى الشاشة)،
 * والشرح (تبويب «الشرح»)، وتطويرات الاستخراج (تبويب «التطويرات»).
 * affordable = عدد التطويرات التي يكفيها ذهبك الآن (شارة على التبويب).
 */
GameUI.prototype._modeInfoParts = function(modeName) {
  const prog = window._loadoutManager?.progress;
  const guide = (MODE_GUIDES[modeName] || []).map(t => `<li>${t}</li>`).join('');
  if (!prog) return { best: '', challenge: '', guide, upgrades: '', affordable: 0 };
  const st = prog.get(modeName) || {};
  const stat = (icon, label, val) => `<span class="lod-stat">${icon} ${label} <b>${val}</b></span>`;
  const best = '<div class="lod-mode-best">' + (modeName === 'extraction'
    ? stat('🏆', 'أكثر ذهب سلّمته', st.bestDeposited || 0) + stat('⭐', 'مستوى الاستخراج', st.level || 1)
    : modeName === 'horde'
      ? stat('🏆', 'أعلى موجة', st.bestWave || 0) + stat('💀', 'أكثر قتلى', st.bestKills || 0)
      : stat('🏆', 'أعمق طابق', st.bestDepth || 0) + stat('💎', 'جواهر نادرة', st.rareFound || 0)) + '</div>';
  const ch = prog.getDailyChallenges().find(c => c.mode === modeName);
  const pct = ch ? Math.min(100, Math.round((ch.progress / Math.max(1, ch.target)) * 100)) : 0;
  const challenge = ch
    ? `<div class="lod-mode-challenge${ch.claimed ? ' done' : ''}">
        <span class="lod-ch-text">🎯 تحدي اليوم: ${ch.text}</span>
        <span class="lod-mode-challenge-prog">${ch.claimed ? '✅ استلمت المكافأة' : `${ch.progress}/${ch.target}`}</span>
        ${ch.claimed ? '' : `<span class="lod-ch-bar"><i style="width:${pct}%"></i></span>`}
      </div>`
    : '';
  let upgrades = '';
  let affordable = 0;
  if (modeName === 'extraction') {
    const eco = this.economy || window._economy;
    const gold = eco ? (eco.resources?.gold ?? eco.gold ?? 0) : 0;
    upgrades = '<div class="loadout-section-title">🪙 تطويرات الاستخراج الدائمة</div><div class="lod-mode-upgs">' + Object.entries(EXTRACTION_UPGRADES).map(([k, d]) => {
      const lvl = st.upgrades?.[k] || 1;
      const cost = prog.getUpgradeCost(k);
      const can = cost && gold >= cost;
      if (can) affordable++;
      return `<div class="lod-mode-upg">
        <span class="lod-upg-label"><b>${d.icon} ${d.name} <small>Lv.${lvl}</small></b><span>${d.desc}</span></span>
        ${cost ? `<button class="lod-mode-upg-btn${can ? '' : ' poor'}" data-upg="${k}">⬆️ ${cost} 🪙</button>` : '<span class="lod-mode-upg-max">👑 الأقصى</span>'}
      </div>`;
    }).join('') + '</div>';
  }
  return { best, challenge, guide, upgrades, affordable };
};

/** الدخول المباشر للنمط (بعد تطبيق العتاد) */
GameUI.prototype._enterModeDirect = function(modeName) {
  // درس القرية لا يبقى فوق النمط: يُخفى ويعود بعد الخروج منه
  const tut = document.getElementById("tutorial-overlay");
  if (tut && tut.style.display === "flex") {
    tut.style.display = "none";
    setTimeout(() => this.showTutorialStep?.(), 4000);
  }
  
  // إخفاء واجهة شاشة الحرب إذا كانت مفتوحة
  const warOverlay = document.querySelector('.screen-panel');
  if (warOverlay) {
    // لا نحذف، فقط نخفي screens أخرى
  }
  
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
  this.showPlayerPanel();
  
  const modeNotifications = {
    extraction: { text: '🪙 وضع الاستخراج — اذبح الوحوش المسالمة واجمع الذهب! سلمه قبل فوات الوقت!' },
    horde: { text: '🌊 وضع الحشد — اصمد 20 موجة! كل موجة تجلب وحوشاً أقوى!' },
    cave: { text: '🕯️ كهف الاستكشاف — ظلام وبراكين ووحوش نارية! ابحث عن الكنوز النادرة!' },
  };
  
  if (this.world) {
    this.world.switchToMode(modeName);
    // العتاد يُطبَّق بعد بدء النمط: init() يعيد بناء الجيش ويملأ الدم، فكان يمحو
    // بونص الخوذة والعلاج لو طُبّقا قبله
    const loadoutMgr = window._loadoutManager;
    if (loadoutMgr && this.world._activeMode) loadoutMgr.applyToWorld(this.world, modeName);
  }
  
  const notif = modeNotifications[modeName];
  if (notif) this.showNotification(notif.text);
  this._showModeHealButton();
};

/** 🩹 خانات العلاج داخل النمط: زر لكل عنصر علاج مجهَّز (باندج، جرعة) بعدده،
 *  ومؤقت تهدئة ظاهر. تظهر فقط إن كان في الشنطة منها شيء. */
GameUI.prototype._showModeHealButton = function() {
  document.getElementById('mode-heal-btn')?.remove();
  clearInterval(this._modeHealTimer);
  const mgr = window._loadoutManager;
  if (!mgr || !this.world?._activeMode) return;
  const ITEMS = [
    { id: 'bandage', icon: '🩹', name: 'باندج' },
    { id: 'heal_potion', icon: '🧪', name: 'جرعة' },
  ];
  const box = document.createElement('div');
  box.id = 'mode-heal-btn';
  box.className = 'mode-heal-box';
  box.innerHTML = ITEMS.map(it => `
    <button type="button" class="mode-heal-btn" data-item="${it.id}" aria-label="${it.name}">
      <span class="mhb-icon">${it.icon}</span><span class="mhb-n">0</span>
    </button>`).join('');
  document.body.appendChild(box);
  const refresh = () => {
    if (!this.world?._activeMode) {
      box.remove();
      clearInterval(this._modeHealTimer);
      return;
    }
    const full = this.world.leader && this.world.leader.hp >= this.world.leader.maxHp;
    let any = false;
    box.querySelectorAll('.mode-heal-btn').forEach((btn) => {
      const n = mgr.itemCount(btn.dataset.item);
      btn.style.display = n > 0 ? '' : 'none';
      if (n > 0) any = true;
      btn.querySelector('.mhb-n').textContent = n;
      btn.disabled = mgr._healCooldown > 0 || full;
    });
    box.style.display = any ? '' : 'none';
  };
  box.addEventListener('click', (e) => {
    const btn = e.target.closest('.mode-heal-btn');
    if (!btn) return;
    if (mgr.useItemNow(this.world, btn.dataset.item)) {
      this._markDirty?.();
      window._audio?.playSound?.('heal');
    }
    refresh();
  });
  refresh();
  this._modeHealTimer = setInterval(refresh, 300);
};

// ═══════════════════════════════════════════════════════════════════
//  🎯 تحديث دوال الدخول لإظهار شاشة العتاد أولاً
// ═══════════════════════════════════════════════════════════════════

GameUI.prototype.enterExtraction = function() {
  this.showLoadoutScreen("extraction");
};

GameUI.prototype.enterHorde = function() {
  this.showLoadoutScreen("horde");
};

GameUI.prototype.enterCave = function() {
  this.showLoadoutScreen("cave");
};

GameUI.prototype.getBuildingIcon = function(b) {
  if (b.state === "locked") return "👹";
  if (b.state === "building") return "🔨";
  if (b.state === "ready") {
    const icons = {
      "البحوث": "🔬",
      "مستودع السلاح": "🗡️",
      "ساحة التدريب": "🏋️",
      "صندوق المكافآت": "🎁",
      "سوق التجارة": "🏪",
      "مسبك الحديد": "⚒️",
      "قاعة الأبطال": "🏛️",
      "حصون الدفاع": "🛡️",
      "مزرعة الإبل": "🐪",
    };
    return icons[b.name] || "🏠";
  }
  return "❓";
};

GameUI.prototype.showBuildingModal = function(b, cardEl) {
  const overlay = document.getElementById("modal-overlay");
  const card = document.getElementById("modal-card");
  if (!overlay || !card) return;
  const playerPower = this.economy.power || 0;
  const diff = relativeDifficulty(b.currentMonsterPower, playerPower);
  const canFight = playerPower >= b.currentMonsterPower;
  const canAffordCost = b.canAfford(this.economy);
  const costText = Object.entries(b.cost).map(([res, amt]) => {
    const icons = { gold: '🪙', cash: '💵', gems: '💎', hammers: '🔨', scrolls: '📜', food: '🌾' };
    return `${icons[res] || '•'} ${amt}`;
  }).join(' + ');
  const productionText = Object.entries(b.productionRate).map(([res, amt]) => {
    const icons = { gold: '🪙', cash: '💵', gems: '💎', hammers: '🔨', scrolls: '📜', food: '🌾' };
    return `${icons[res] || '•'} ${amt}/ث`;
  }).join(' + ');
  const artSrc = (b.img && (b.img.built || b.img.building)) || "";
  card.innerHTML = `
    <div class="bm-head">
      <h3 class="bm-title">${b.name}</h3>
      <button id="modal-close-btn" class="bm-x">&times;</button>
    </div>
    <div class="bm-art-wrap">
      ${artSrc
        ? `<img class="bm-art" src="${artSrc}" alt="${b.name}" onerror="this.parentNode.classList.add('bm-art-missing');this.remove()">`
        : `<span class="bm-art-emoji">${b.icon || "👹"}</span>`}
    </div>
    <p class="bm-desc">${b.description}</p>
    <div class="bm-stats">
      <div class="bm-row">
        <span>👹 ${b.monsterName}</span>
        <b class="bm-danger">⚔️ ${b.currentMonsterPower.toFixed(0)}</b>
      </div>
      <div class="bm-row">
        <span>📊 الصعوبة</span>
        <b class="${diff.cls}">${diff.label}</b>
      </div>
      <div class="bm-row">
        <span>⏱️ وقت البناء</span>
        <b>${b.constructDuration} ث</b>
      </div>
      <div class="bm-row">
        <span>🪙 الإنتاج</span>
        <b class="bm-ok">${productionText}</b>
      </div>
      <div class="bm-row">
        <span>💰 تكلفة البناء</span>
        <b class="${canAffordCost ? "bm-ok" : "bm-danger"}">${costText}</b>
      </div>
      <div class="bm-row">
        <span>👊 قوتك</span>
        <b class="${canFight ? "bm-ok" : "bm-danger"}">${playerPower.toFixed(0)}</b>
      </div>
    </div>
    <button id="modal-action-btn" class="bm-action ${canFight && canAffordCost ? "bm-action-on" : "bm-action-off"}">
      ${!canAffordCost ? `💰 تحتاج ${costText} · من أين؟` : canFight ? `⚔️ مقاتلة ${b.monsterName}` : `💥 تحتاج قوة ${b.currentMonsterPower.toFixed(0)} · كيف أرفعها؟`}
    </button>
  `;
  overlay.classList.remove("hidden");
  document.body.classList.add("modal-open");
  document.getElementById("modal-close-btn").onclick = () => {
    overlay.classList.add("hidden");
    document.body.classList.remove("modal-open");
  };
  const actionBtn = document.getElementById("modal-action-btn");
  if (actionBtn && canFight && canAffordCost) {
    actionBtn.onclick = () => {
      overlay.classList.add("hidden");
      document.body.classList.remove("modal-open");
      this.doFight(b, cardEl);
    };
  } else if (actionBtn) {
    // ينقصه شيء: الزر يفتح «من أين أجلب الناقص» بدل أن يغلق النافذة فقط
    actionBtn.onclick = () => {
      overlay.classList.add("hidden");
      document.body.classList.remove("modal-open");
      if (!canAffordCost) showResourceSources(this, b.cost, { title: `بناء ${b.name}` });
      else showPowerSources(this, b.currentMonsterPower, playerPower, { title: `قوتك لا تكفي لحارس ${b.name}` });
    };
  }
  overlay.onclick = (e) => {
    if (e.target === overlay) {
      overlay.classList.add("hidden");
      document.body.classList.remove("modal-open");
    }
  };
};

GameUI.prototype._renderWeaponUpgradeModal = function() {
  const overlay = document.getElementById("modal-overlay");
  const card = document.getElementById("modal-card");
  if (!overlay || !card) return;
  const houseLevel = this._houseLevel ? this._houseLevel() : (this._landsState?.['b1']?.level || 1);
  const starCap = this._starCap ? this._starCap() : 5;
  const weapons = this.army?.weapons || [];
  card.innerHTML = `
    <div class="flex items-center justify-between mb-3">
      <h3 class="font-bold text-base" style="color:var(--accent-red);font-family:'Cairo',sans-serif">🗡️ مستودع السلاح</h3>
      <button id="modal-close-btn" style="color:var(--text-secondary);background:none;border:none;cursor:pointer;font-family:inherit;font-size:1.2rem">&times;</button>
    </div>
    <div class="flex flex-col gap-2" style="max-height:60vh;overflow-y:auto">
      <div style="color:var(--text-secondary);font-size:0.65rem;text-align:center;margin-bottom:6px">🏠 بيت الزعيم المستوى ${houseLevel} — سقف النجوم ${starCap}★ (مكتبة القطع)</div>
      ${weapons.map(w => {
        const canUpg = w.canUpgrade(this.economy, houseLevel, starCap);
        const starStr = '⭐'.repeat(w.level) + '☆'.repeat(w.maxLevel - w.level);
        const isLocked = houseLevel < w.requireLevel;
        return `<div style="background:var(--bg-card);border:1px solid var(--border-light);border-radius:10px;padding:8px 10px;display:flex;align-items:center;gap:6px">
          <div style="flex:1">
            <div style="font-size:0.75rem;font-weight:700;color:${isLocked ? 'var(--text-muted)' : 'var(--text-primary)'}">${isLocked ? '🔒 ' : ''}${w.name}</div>
            <div style="font-size:0.55rem;color:var(--text-secondary)">${w.desc}</div>
            <div style="font-size:0.6rem;color:var(--accent-red)">${starStr}</div>
          </div>
          <div style="text-align:center;min-width:50px">
            <div style="font-size:0.6rem;color:var(--accent-red)">👊 ${w.power.toFixed(0)}</div>
          </div>
          ${isLocked ? `<div style="font-size:0.5rem;color:var(--text-muted)">تحتاج\nمستوى ${w.requireLevel}</div>` :
          w.level >= w.maxLevel ? `<div style="font-size:0.55rem;color:var(--accent-red)">⭐⭐⭐</div>` :
          `<button class="weapon-upg-btn" data-wid="${w.id}" style="padding:6px 12px;font-size:0.6rem;font-weight:700;background:${canUpg ? 'var(--accent-red)' : '#999'};color:#fff;border:none;border-radius:8px;cursor:${canUpg ? 'pointer' : 'default'};font-family:inherit" ${canUpg ? '' : 'disabled'}>
            ${w.upgradeCost} 💎
          </button>`}
        </div>`;
      }).join('')}
    </div>
  `;
  overlay.classList.remove("hidden");
  document.body.classList.add("modal-open");
  document.getElementById("modal-close-btn").onclick = () => {
    overlay.classList.add("hidden");
    document.body.classList.remove("modal-open");
  };
  overlay.onclick = (e) => {
    if (e.target === overlay) {
      overlay.classList.add("hidden");
      document.body.classList.remove("modal-open");
    }
  };
  card.querySelectorAll('.weapon-upg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const wid = btn.dataset.wid;
      const weapon = weapons.find(w => w.id === wid);
      if (!weapon) return;
      // 🛡️ سيرفر-موثوق بالكامل عبر weapon_upgrade — لا خصم محلي هنا (كان يخصم
      // مرتين: محلياً ثم على الخادم، ويترك upgradeLevel غير متزامن يمنع الحفظ)
      if (!weapon.canUpgrade(this.economy, houseLevel, starCap)) return;
      const netSync = this.world?.netSync;
      if (!netSync || !netSync.isConnected) {
        this.showNotification('❌ لا يوجد اتصال بالخادم — حاول مجدداً');
        return;
      }
      netSync._onWeaponUpgraded = (msg) => {
        if (msg.weaponId !== weapon.id) return;
        this._renderWeaponUpgradeModal();
        this.updateTopBar();
        this.showNotification(`⬆️ ${weapon.name} → ⭐${weapon.level}`);
        this._onSave?.();
      };
      netSync.send({ type: "weapon_upgrade", weaponId: weapon.id });
    });
  });
};

GameUI.prototype._renderTrainingGroundModal = function() {
  const overlay = document.getElementById("modal-overlay");
  const card = document.getElementById("modal-card");
  if (!overlay || !card) return;
  const army = this.army;
  const barLevel = this._landsState?.['b2']?.level || 1;
  const maxUnits = 5 + barLevel * 3;
  if (!army) {
    card.innerHTML = `<div style="text-align:center;padding:20px;color:var(--beige-dark)">⚠️ الجيش غير متاح</div>`;
    overlay.classList.remove("hidden");
    return;
  }
  card.innerHTML = `
    <div class="flex items-center justify-between mb-3">
      <h3 class="font-bold text-base" style="color:var(--accent-red);font-family:'Cairo',sans-serif">🏋️ ساحة التدريب</h3>
      <button id="modal-close-btn" style="color:var(--text-secondary);background:none;border:none;cursor:pointer;font-family:inherit;font-size:1.2rem">&times;</button>
    </div>
    <div class="flex flex-col gap-2">
      <div style="background:var(--bg-card);border:1px solid var(--border-light);border-radius:10px;padding:10px">
        <div style="display:flex;justify-content:space-between;font-size:0.7rem;padding:3px 0;border-bottom:1px solid var(--border-light)">
          <span style="color:var(--text-secondary)">🎖️ مستوى الجندي</span>
          <span style="color:var(--accent-red);font-weight:700">${army.unitLevel}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.7rem;padding:3px 0;border-bottom:1px solid var(--border-light)">
          <span style="color:var(--text-secondary)">👊 قوة الجندي</span>
          <span style="color:var(--accent-red);font-weight:700">${army.unitPower.toFixed(0)}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.7rem;padding:3px 0;border-bottom:1px solid var(--border-light)">
          <span style="color:var(--text-secondary)">📊 مستوى التدريب</span>
          <span style="color:var(--accent-red);font-weight:700">${army.trainingLevel}/${army.maxTrainingLevel}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.7rem;padding:3px 0;border-bottom:1px solid var(--border-light)">
          <span style="color:var(--text-secondary)">🛏️ سكن الجنود</span>
          <span style="color:var(--accent-red);font-weight:700">المستوى ${barLevel}</span>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.7rem;padding:3px 0">
          <span style="color:var(--text-secondary)">👥 أقصى عدد جنود</span>
          <span style="color:#2ecc71;font-weight:700">${maxUnits}</span>
        </div>
      </div>
      <button id="train-units-btn" style="padding:10px;font-size:0.75rem;font-weight:700;background:var(--accent-red);color:#fff;border:none;border-radius:10px;cursor:pointer;font-family:inherit">
        🎓 ترقية التدريب (${army.trainingUpgradeCost} 🪙)
      </button>
    </div>
  `;
  overlay.classList.remove("hidden");
  document.body.classList.add("modal-open");
  document.getElementById("modal-close-btn").onclick = () => {
    overlay.classList.add("hidden");
    document.body.classList.remove("modal-open");
  };
  overlay.onclick = (e) => {
    if (e.target === overlay) {
      overlay.classList.add("hidden");
      document.body.classList.remove("modal-open");
    }
  };
  document.getElementById("train-units-btn").onclick = () => {
    const prevLvl = army.trainingLevel;
    const cost = army.trainingUpgradeCost;
    if (army.upgradeTraining()) {
      window._dkServerActions?.syncArmyTraining?.(prevLvl, cost, () => {
        this._renderTrainingGroundModal();
        this.updateTopBar();
      });
      this._renderTrainingGroundModal();
      this.updateTopBar();
      this.showNotification(`🎓 تدريب المستوى ${army.trainingLevel}`);
    } else {
      this.showNotification('❌ ذهب غير كافي');
    }
  };
};

GameUI.prototype.startBuildingTimerLoop = function() {
  this._buildingTimerInterval = setInterval(() => {
    const dkConstructing = document.querySelectorAll('.dk-building.dk-building-constructing');
    let needsRefresh = false;
    for (const btn of dkConstructing) {
      const id = btn.dataset.id;
      const b = this.village?.buildings?.find(x => x.id === id);
      if (!b) continue;
      if (b.state === "building") {
        const timerEl = btn.querySelector('.dk-b-timer');
        if (timerEl) timerEl.textContent = `⏱️ ${Math.max(1, Math.ceil(b.constructTimer))}ث`;
      } else if (b.state === "ready") {
        if (this._landsState?.[b.id]) this._landsState[b.id].state = 'built';
        needsRefresh = true;
      }
    }
    if (needsRefresh) {
      this._renderLandsBuildings();
      this.updateTopBar();
    }

    const cards = document.querySelectorAll('.map-building.state-building');
    for (const card of cards) {
      const id = card.dataset.buildingId;
      const b = this.village.buildings.find(b => b.id === id);
      if (b && b.state === "building") {
        const desc = card.querySelector('.map-building-desc');
        if (desc) desc.textContent = `🔨 البناء... ${Math.ceil(b.constructTimer)}ث`;
        const fill = card.querySelector('.building-timer-fill');
        if (fill) {
          const duration = b.constructDuration || 1;
          const elapsed = duration - b.constructTimer;
          const pct = (elapsed / duration) * 100;
          fill.style.width = `${Math.min(100, pct)}%`;
        }
      }
    }
  }, 200);
};

GameUI.prototype.doFight = function(b, card) {
  const playerPower = this.economy.power;
  if (!b.canAfford(this.economy)) {
    this.showFloatingText(card, "💰 موارد غير كافية!", "#ff9500");
    return;
  }
  const enemyPower = b.currentMonsterPower;
  // 🚪 طريق البوابات (js/gate-run): تُلعب قبل خصم التكلفة. الخروج منها ليس خسارة،
  // والفوز يبقى محفوظًا للمبنى حتى يوافق الخادم فلا تُعاد الجولة إن انقطع الاتصال.
  if (playerPower >= enemyPower && b.state === "locked" && !b._raidWon) {
    const slot = (this.village?.buildings || []).indexOf(b);
    const theme = Math.max(0, STORY_VILLAGES.findIndex((v) => v.id === b.villageId));
    openGateRun({
      level: levelForBuilding(theme, slot),
      theme,
      title: `${b.monsterName} يحرس ${b.name}`,
      image: b.img?.built || "",
      startRiders: startRidersFor(playerPower, enemyPower),
      winLabel: "ابدأ البناء",
      winText: `هزمت ${b.monsterName}. الأرض جاهزة لبناء ${b.name}`,
      onWin: () => { b._raidWon = "played"; this.doFight(b, card); },
      onUnavailable: () => { b._raidWon = "skipped"; this.doFight(b, card); },
    });
    return;
  }
  // 🏗️ فوز على الحارس: الخادم يخصم تكلفة البناء، ثم يبدأ البناء هنا
  if (playerPower >= enemyPower && b.state === "locked" && !b._serverBuildOk) {
    if (b._buildPending) return;
    b._buildPending = true;
    this._villageAction("build", { villageId: b.villageId, buildingId: b.id }, (msg) => {
      b._buildPending = false;
      if (msg.already) {
        b.state = "ready";
        b.level = Math.max(1, Number(msg.level) || 1);
        if (this._landsState?.[b.id]) Object.assign(this._landsState[b.id], { state: "built", level: b.level, unlocked: true });
        this._renderLandsBuildings?.();
        return;
      }
      b._serverBuildOk = true;
      this.doFight(b, card);
    }, () => { b._buildPending = false; });
    return;
  }
  b._serverBuildOk = false;
  const playedRun = b._raidWon === "played";
  const won = b.fight(playerPower, this.economy);
  if (won) b._raidWon = false;
  const refresh = () => {
    this.renderPromotion();
    this.updateTopBar();
    this._renderLandsBuildings();
  };
  if (!won) {
    showBattleScene({ enemyName: b.monsterName, enemyPower, playerPower, won: false,
      title: "قوّ جيشك ثم عد", onDone: refresh });
    return;
  }
  // تحديث حالة الأراضي الداخلية لتطابق حالة المبنى
  if (this._landsState && this._landsState[b.id]) {
    this._landsState[b.id].state = 'building';
  }
  window._audio?.playSound?.('pvp_win');
  refresh();
  if (playedRun) {
    // لعب المعركة بنفسه قبل لحظة: لا نعرض مشهد القتال القديم فوقها
    this.showNotification(`🏗️ بدأ بناء ${b.name} (${b.constructDuration} ث) · ⭐ +50 خبرة`);
    this.economy.addXp(50);
    refresh();
    return;
  }
  showBattleScene({
    enemyName: b.monsterName, enemyPower, playerPower, won: true,
    title: `هزمت ${b.monsterName}`,
    rewards: ["⭐ +50 خبرة", `🏗️ بدأ بناء ${b.name} (${b.constructDuration} ث)`],
    // الخبرة بعد إغلاق المشهد حتى لا يغطيه احتفال «مستوى جديد»
    onDone: () => { this.economy.addXp(50); refresh(); },
  });
};

GameUI.prototype.showFloatingText = function(parent, text, color) {
  const el = document.createElement("div");
  el.className = "floating-fight-text";
  el.textContent = text;
  el.style.color = color;
  parent.appendChild(el);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 1500);
};


/** 🏗️ طلب مبنى إلى الخادم مع رسالة واضحة عند الرفض (js/village-sync.js) */
GameUI.prototype._villageAction = function(action, payload, onOk, onFail) {
  const sync = window._villageSync;
  if (!sync) { onOk({ ok: true, offlineDev: true }); return; }
  sync.request(action, payload, onOk, (reason) => {
    const text = VILLAGE_FAIL_TEXT[reason] || `تعذّر: ${reason}`;
    this.showNotification(text);
    onFail?.(reason);
  });
};

}

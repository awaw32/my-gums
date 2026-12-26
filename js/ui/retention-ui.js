// ═══════════════════════════════════════════════════════════════════
//  🎟️🐉⚔️📖🎭 مركز الأحداث: تذكرة الموسم، الزعيم العالمي، حرب القبائل،
//  ألبوم المجموعات، خزانة الأشكال — ونافذة مكافأة الدخول اليومي.
//  العرض فقط: كل مكافأة وكل ضربة يحسمها الخادم (server/logic/retention/*)،
//  والعميل يضيف ما منحه الخادم بالأرقام نفسها ليتطابق الحفظ التالي.
// ═══════════════════════════════════════════════════════════════════

import { escapeHtml } from "../dom-utils.js";
import { cosmeticImgSrc } from "../cosmetics-catalog.js";
import { artImg, WORLD_BOSS_IMG, MENU_ICON_IMG, REWARD_IMG, BANNER_IMG, albumEntryImg } from "./art-icons.js";

const RES_ICONS = { gold: "🪙", cash: "💵", gems: "💎", food: "🌾", scrolls: "📜", hammers: "🔨", artifacts: "🏺", desertGem: "💠", water: "💧", salt: "🧂" };
const ITEM_LABELS = { bandage: "🩹 باندج", heal_potion: "🧪 جرعة علاج" };
const TABS = [
  { id: "season", icon: "🎟️", img: MENU_ICON_IMG.season_pass, label: "الموسم" },
  { id: "boss", icon: "🐉", img: MENU_ICON_IMG.world_boss, label: "الزعيم" },
  { id: "tribe", icon: "⚔️", img: MENU_ICON_IMG.tribe_war, label: "القبائل" },
  { id: "album", icon: "📖", img: MENU_ICON_IMG.album, label: "الألبوم" },
  { id: "wardrobe", icon: "🎭", img: "assets/images/cosmetics/title_s_dunes_p.webp", label: "الأشكال" },
];
// الزعيم بلا لافتة: بطاقته تعرض صورة الزعيم الحالي نفسه (اللافتة العامة كانت عقربًا لكل الزعماء)
const TAB_BANNER = { tribe: BANNER_IMG.tribe_war, album: BANNER_IMG.album };
const REQUEST = { season: "season_pass_get", boss: "world_boss_get", tribe: "tribe_war_get", album: "album_get", wardrobe: "wardrobe_get" };
const REASONS = {
  tier_locked: "لم تبلغ هذا المستوى بعد",
  premium_locked: "افتح المسار المميز أولًا",
  already_claimed: "استلمتها من قبل",
  nothing_to_claim: "لا شيء للاستلام الآن",
  insufficient_gems: "جواهر غير كافية",
  already_unlocked: "المسار المميز مفتوح بالفعل",
  no_attacks_left: "انتهت ضرباتك المجانية اليوم",
  no_extra_left: "انتهت الضربات الإضافية اليوم",
  cooldown: "تمهّل قليلًا بين الضربات",
  defeated: "الزعيم هُزم هذا الأسبوع",
  incomplete: "لم تكتمل بعد",
  not_owned: "لا تملك هذا الشكل",
};

/** نص مختصر لحزمة مكافأة: «🪙 500 · 💎 10 · 🩹 باندج ×2 · 🎭 شكل جديد» */
export function bundleText(b) {
  if (!b) return "";
  const parts = [];
  for (const [k, icon] of Object.entries(RES_ICONS)) if (b[k] > 0) parts.push(`${icon} ${Number(b[k]).toLocaleString("en-US")}`);
  for (const [id, n] of Object.entries(b.items || {})) parts.push(`${ITEM_LABELS[id] || id} ×${n}`);
  if (b.cosmetics?.length) parts.push(`🎭 ${b.cosmetics.length > 1 ? `${b.cosmetics.length} أشكال` : "شكل جديد"}`);
  return parts.join(" · ");
}

/** الوقت المتبقي بصيغة قصيرة */
export function timeLeft(ms) {
  if (!(ms > 0)) return "انتهى";
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `${d}ي ${h}س`;
  if (h > 0) return `${h}س ${m % 60}د`;
  return `${Math.max(1, m)}د`;
}

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

const DAILY_AFTER_FIRST_BUILDING_MS = 60 * 1000;

export class RetentionUI {
  constructor(ui, world) {
    this.ui = ui;
    this.world = world;
    this.tab = "season";
    this.summary = {};
    this.data = {};
    this._busy = false;
    this._dailyPopupTried = false;
    // الملخص يصل عند الدخول، وقد يسبق إنشاء هذه الواجهة — نطلبه مجددًا ثم كل 5 دقائق
    if (typeof setTimeout !== "undefined") {
      setTimeout(() => this.send({ type: "retention_summary" }), 1500);
      this._summaryTimer = setInterval(() => this.send({ type: "retention_summary" }), 5 * 60 * 1000);
    }
  }

  send(obj) { this.world?._sendWS?.(obj); }

  /** 📜 مهام اليوم: طلب الحالة واستلام مهمة (أو صندوق الإتمام "bonus") */
  requestQuests() { this.send({ type: "daily_quests_get" }); }
  claimQuest(id) {
    if (this._questClaiming === id) return false;
    this._questClaiming = id;
    setTimeout(() => { if (this._questClaiming === id) this._questClaiming = null; }, 4000);
    this.send({ type: "daily_quests_claim", id });
    return true;
  }
  notify(text) { this.ui?.showNotification?.(text); }

  // ── المنح على العميل بنفس أرقام الخادم ──
  applyGrant(granted) {
    if (!granted) return;
    const eco = this.ui?.economy || (typeof window !== "undefined" ? window._economy : null);
    if (eco?.resources) {
      for (const k of Object.keys(RES_ICONS)) {
        const v = Number(granted[k]) || 0;
        if (v > 0 && eco.resources[k] !== undefined) eco.resources[k] = (Number(eco.resources[k]) || 0) + v;
      }
    }
    const inv = typeof window !== "undefined" ? window._inventory : null;
    for (const [id, n] of Object.entries(granted.items || {})) inv?._addItem?.(id, n);
    if (granted.cosmetics?.length && this.world) {
      const cos = this.world._myCosmetics || { swordSkin: "", camelSkin: "", titleColor: "", owned: [] };
      if (!Array.isArray(cos.owned)) cos.owned = [];
      for (const id of granted.cosmetics) if (!cos.owned.includes(id)) cos.owned.push(id);
      this.world._myCosmetics = cos;
    }
    this.ui?.updateTopBar?.();
    if (typeof window !== "undefined") {
      window._markDirty?.();
      try { window._onScreenSave?.(true); } catch { /* الحفظ يُعاد لاحقًا */ }
    }
  }

  // ── النافذة ذات التبويبات ──
  open(tab = this.tab) {
    this.tab = TABS.some(t => t.id === tab) ? tab : "season";
    document.getElementById("rt-overlay")?.remove();
    const el = document.createElement("div");
    el.id = "rt-overlay";
    el.className = "rt-overlay";
    el.innerHTML = `
      <div class="rt-card" role="dialog" aria-label="الأحداث">
        <div class="rt-head">
          <span class="rt-title">🏆 الأحداث والمكافآت</span>
          <button class="rt-close" type="button" aria-label="إغلاق">✕</button>
        </div>
        <div class="rt-tabs" role="tablist">${TABS.map(t => `
          <button type="button" class="rt-tab" data-tab="${t.id}" role="tab"><span class="rt-tab-ic">${artImg(t.img, t.icon)}</span><span>${t.label}</span><i class="rt-dot" data-dot="${t.id}"></i></button>`).join("")}
        </div>
        <div class="rt-body" id="rt-body"><div class="rt-loading">⏳ جارٍ التحميل…</div></div>
      </div>`;
    document.body.appendChild(el);
    const close = () => this.close();
    el.querySelector(".rt-close").addEventListener("click", close);
    el.addEventListener("click", (e) => { if (e.target === el) close(); });
    el.querySelectorAll(".rt-tab").forEach(b => b.addEventListener("click", () => this.switchTab(b.dataset.tab)));
    this.switchTab(this.tab);
    this.send({ type: "retention_summary" });
    clearInterval(this._tick);
    // عدّادات الوقت والزعيم تتحدث وحدها
    this._tick = setInterval(() => {
      if (!document.getElementById("rt-overlay")) { clearInterval(this._tick); return; }
      this.el("[data-left]").forEach(n => { n.textContent = timeLeft(Number(n.dataset.left) - Date.now()); });
    }, 30000);
  }

  close() {
    clearInterval(this._tick);
    document.getElementById("rt-overlay")?.remove();
  }

  el(sel) { return [...(document.getElementById("rt-overlay")?.querySelectorAll(sel) || [])]; }

  switchTab(tab) {
    this.tab = tab;
    this.el(".rt-tab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
    if (this.data[tab]) this.render();
    else { const body = document.getElementById("rt-body"); if (body) body.innerHTML = '<div class="rt-loading">⏳ جارٍ التحميل…</div>'; }
    this.send({ type: REQUEST[tab] });
    // بلا اتصال بالخادم لا يصل أي رد: رسالة واضحة بدل «جارٍ التحميل» إلى الأبد
    clearTimeout(this._loadTimer);
    this._loadTimer = setTimeout(() => {
      if (this.tab !== tab || this.data[tab]) return;
      const body = document.getElementById("rt-body");
      if (body?.querySelector(".rt-loading")) body.innerHTML = '<div class="rt-loading">⚠️ لا يوجد اتصال بالخادم الآن، أعد فتح النافذة بعد عودة الاتصال.</div>';
    }, 8000);
  }

  render() {
    const body = document.getElementById("rt-body");
    if (!body) return;
    const scroll = body.scrollTop;
    const r = { season: this.renderSeason, boss: this.renderBoss, tribe: this.renderTribe, album: this.renderAlbum, wardrobe: this.renderWardrobe }[this.tab];
    // 🖼️ لافتة مرسومة أعلى تبويبات الزعيم والقبائل والألبوم (الموسم له لافتته داخل بطاقته)
    const banner = TAB_BANNER[this.tab];
    body.innerHTML = (banner ? `<div class="dk-page-banner rt-banner" style="background-image:url('${banner}')" aria-hidden="true"></div>` : "")
      + r.call(this, this.data[this.tab]);
    body.scrollTop = scroll;
    this.bind(body);
    this.renderDots();
  }

  renderDots() {
    const s = this.summary || {};
    const dots = { season: s.seasonClaimable, boss: s.bossAttacks || s.bossPending, tribe: s.tribePending, album: s.albumClaimable };
    this.el(".rt-dot").forEach(d => d.classList.toggle("on", !!dots[d.dataset.dot]));
  }

  // ── 🎟️ تذكرة الموسم ──
  renderSeason(s) {
    const pct = s.tier >= s.maxTier ? 100 : Math.round(((s.xp % s.xpPerTier) / s.xpPerTier) * 100);
    const claimable = s.tiers.some(t => t.tier <= s.tier && (!s.claimedFree.includes(t.tier) || (s.premiumUnlocked && !s.claimedPremium.includes(t.tier))));
    const srcNames = { daily_login: "الدخول اليومي", mode_run: "جولة نمط", br_reward: "المعركة الملكية", pvp_win: "فوز PvP", monster_kill: "وحش على الخريطة", achievement: "إنجاز", weapon_upgrade: "ترقية سلاح", world_boss_attack: "ضربة الزعيم", alliance_raid: "غارة التحالف", album_entry: "اكتشاف في الألبوم", daily_quest: "مهمة يومية" };
    const cell = (t, track) => {
      const rw = t[track];
      const claimed = (track === "free" ? s.claimedFree : s.claimedPremium).includes(t.tier);
      const reached = t.tier <= s.tier;
      const locked = track === "premium" && !s.premiumUnlocked;
      const can = reached && !claimed && !locked;
      const special = rw.cosmetics?.length;
      return `<button type="button" class="rt-sp-cell ${track}${claimed ? " claimed" : ""}${can ? " ready" : ""}${special ? " special" : ""}${locked ? " locked" : ""}" ${can ? `data-claim="${t.tier}" data-track="${track}"` : "disabled"}>
        <span class="rt-sp-reward">${bundleText(rw) || "—"}</span>
        <span class="rt-sp-state">${claimed ? "✅" : can ? "استلم" : locked ? "🔒" : ""}</span>
      </button>`;
    };
    return `
      <div class="rt-hero rt-hero-season has-art" style="background-image:url('${BANNER_IMG["season_" + s.theme?.id] || BANNER_IMG.season_pass}')">
        <div class="rt-hero-ic">${artImg(REWARD_IMG.season_ticket, s.theme.icon)}</div>
        <div class="rt-hero-main">
          <div class="rt-hero-title">${escapeHtml(s.theme.name)}</div>
          <div class="rt-hero-sub">ينتهي بعد <b data-left="${s.endsAt}">${timeLeft(s.endsAt - Date.now())}</b> · أشكال وألقاب هذا الموسم لا تعود</div>
        </div>
        <div class="rt-tier-badge"><small>المستوى</small><b>${s.tier}</b><small>من ${s.maxTier}</small></div>
      </div>
      <div class="rt-xp"><div class="rt-xp-fill" style="width:${pct}%"></div><span>${s.tier >= s.maxTier ? "اكتملت التذكرة 👑" : `<bdi dir="ltr">${fmt(s.xp % s.xpPerTier)} / ${s.xpPerTier}</bdi> للمستوى التالي`}</span></div>
      <div class="rt-note rt-src-head">نقاط اليوم: <b dir="ltr">${s.xpToday}/${s.dailyCap}</b> — تأتي من:</div>
      <div class="rt-src-chips">${Object.entries(s.sources).filter(([k]) => srcNames[k]).map(([k, v]) => `<span class="rt-src-chip">${srcNames[k]} <b>+${v}</b></span>`).join("")}</div>
      <div class="rt-actions">
        ${s.premiumUnlocked
          ? '<span class="rt-premium-on">✨ المسار المميز مفتوح</span>'
          : `<button type="button" class="rt-btn rt-btn-premium" data-act="unlock">🔓 افتح المميز (${s.premiumCost} 💎)</button>`}
        <button type="button" class="rt-btn" data-act="claim-all" ${claimable ? "" : "disabled"}>📦 استلم الكل</button>
      </div>
      <div class="rt-sp-head"><span>المستوى</span><span>🆓 مجاني</span><span>✨ مميز</span></div>
      <div class="rt-sp-grid">${s.tiers.map(t => `
        <div class="rt-sp-row${t.tier <= s.tier ? " reached" : ""}${t.tier === s.tier + 1 ? " next" : ""}">
          <span class="rt-sp-tier">${t.tier}</span>${cell(t, "free")}${cell(t, "premium")}
        </div>`).join("")}
      </div>`;
  }

  // ── 🐉 الزعيم العالمي ──
  renderBoss(d) {
    const b = d.boss;
    const my = d.my || {};
    const pct = b.maxHp ? Math.max(0, (b.hp / b.maxHp) * 100) : 0;
    const pending = my.pending;
    return `
      ${pending ? `<div class="rt-pending">
        <div>${artImg(REWARD_IMG.boss_chest, "🎁", "art-ic art-inline")} جائزتك: المركز <b>${pending.rank}</b> من ${pending.total}${pending.defeated ? " (هُزم الزعيم ×1)" : " (نجا الزعيم ×½)"}</div>
        <div class="rt-pending-rw">${bundleText(pending.reward)}</div>
        <button type="button" class="rt-btn rt-btn-go" data-act="boss-claim">استلم الجائزة</button>
      </div>` : ""}
      <div class="rt-boss${b.defeated ? " dead" : ""}">
        <div class="rt-boss-ic">${artImg(WORLD_BOSS_IMG[b.bossId], b.icon, "rt-boss-img", b.name)}</div>
        <div class="rt-boss-name">${escapeHtml(b.name)}</div>
        <div class="rt-boss-desc">${escapeHtml(b.desc || "")}</div>
        <div class="rt-hp"><div class="rt-hp-fill" style="width:${pct}%"></div><span>${b.defeated ? `هُزم! الضربة القاضية: ${escapeHtml(b.killer)}` : `<bdi dir="ltr">${fmt(b.hp)} / ${fmt(b.maxHp)}</bdi>`}</span></div>
        <div class="rt-note">يهرب بعد <b data-left="${b.endsAt}">${timeLeft(b.endsAt - Date.now())}</b> · ${b.participants} مقاتل</div>
      </div>
      <div class="rt-boss-me">
        <div><small>ضررك</small><b>${fmt(my.damage)}</b></div>
        <div><small>ترتيبك</small><b>${my.rank || "—"}</b></div>
        <div><small>ضربة متوقعة</small><b>~${fmt(my.power)}</b></div>
      </div>
      ${b.defeated ? "" : `<div class="rt-actions">
        <button type="button" class="rt-btn rt-btn-attack" data-act="attack" ${my.freeLeft > 0 ? "" : "disabled"}>⚔️ اضرب (${my.freeLeft} مجانية)</button>
        <button type="button" class="rt-btn rt-btn-premium" data-act="attack-paid" ${my.freeLeft <= 0 && my.extraLeft > 0 ? "" : "disabled"}>💎 ضربة إضافية (${my.extraCost}) · ${my.extraLeft}</button>
      </div>`}
      ${typeof window !== "undefined" ? (window._rallyUI?.panelHtml?.(b) || "") : ""}
      <div class="rt-sec">🏅 أفضل المقاتلين</div>
      <ol class="rt-rank">${(d.top || []).map(r => `<li class="${r.username === this.world?.username ? "me" : ""}"><span>${r.rank}</span><span>${escapeHtml(r.username)}</span><b>${fmt(r.damage)}</b></li>`).join("") || '<li class="empty">كن أول من يضربه!</li>'}</ol>
      <details class="rt-howto">
        <summary>❔ كيف يعمل الزعيم وما الجوائز؟</summary>
        <ul>
          <li>ضربتك = قوة جيشك الموحدة (±10%، و10% فرصة ضربة حاسمة).</li>
          <li>الجوائز حسب الترتيب عند هزيمته أو نهاية الأسبوع، ونصفها إن نجا.</li>
          <li>الأول 150 💎 · الثاني والثالث 100 💎 · حتى العاشر 60 💎 ولقب «قاهر الزعماء».</li>
          <li>أفضل ربع 30 💎 · كل مشارك 10 💎، مع ذهب حسب الضرر.</li>
        </ul>
      </details>`;
  }

  // ── ⚔️ حرب القبائل ──
  renderTribe(d) {
    const my = d.my || {};
    const pending = my.pending;
    return `
      ${pending ? `<div class="rt-pending">
        <div>🎁 قبيلتك ${pending.villages.length ? `حكمت ${pending.villages.length} قرية` : ""}${pending.podium ? ` · المركز ${pending.podium} في الترتيب` : ""}</div>
        <div class="rt-pending-rw">${bundleText(pending.reward)}</div>
        <button type="button" class="rt-btn rt-btn-go" data-act="tribe-claim">استلم الجائزة</button>
      </div>` : ""}
      <div class="rt-hero">
        <div class="rt-hero-ic">${artImg(MENU_ICON_IMG.tribe_war, "⚔️")}</div>
        <div class="rt-hero-main">
          <div class="rt-hero-title">حرب القبائل الأسبوعية</div>
          <div class="rt-hero-sub">تنتهي بعد <b data-left="${d.endsAt}">${timeLeft(d.endsAt - Date.now())}</b> (الجمعة 9 مساءً)</div>
        </div>
      </div>
      ${my.allianceId
        ? `<div class="rt-boss-me"><div><small>قبيلتك</small><b>${escapeHtml(my.allianceName)}</b></div><div><small>ترتيبها</small><b>${my.allianceRank || "—"}</b></div><div><small>نقاطك</small><b>${fmt(my.points)}</b></div></div>`
        : '<div class="rt-warn">🏕️ انضم إلى قبيلة (تحالف) لتحسب نشاطاتك لها وتنافس على القرى.</div>'}
      <div class="rt-note">كل قرية تُكسب بنوع نشاط. القبيلة صاحبة أعلى نقاط (${d.minToHold} على الأقل) تحكمها نهاية الأسبوع، ولكل عضو ساهم ${bundleText(d.holdReward)} عن كل قرية.</div>
      <div class="rt-villages">${d.villages.map(v => `
        <div class="rt-village${v.holder && v.holder.allianceId === my.allianceId ? " mine" : ""}">
          <div class="rt-v-head"><span class="rt-v-ic">${v.icon}</span><b>${escapeHtml(v.name)}</b><span class="rt-v-how">${escapeHtml(v.how)}</span></div>
          <div class="rt-v-holder">${v.holder ? `🚩 ${escapeHtml(v.holder.name)} · ${fmt(v.holder.points)}` : `<span class="rt-v-free">بلا حاكم</span><small class="rt-v-need">${d.minToHold} نقطة للحكم</small>`}</div>
          ${my.allianceId ? `<div class="rt-v-mine">نقاط قبيلتك: <b>${fmt(v.mine)}</b></div>` : ""}
        </div>`).join("")}
      </div>
      <div class="rt-sec">🏆 ترتيب القبائل هذا الأسبوع</div>
      <ol class="rt-rank">${(d.board || []).map(r => `<li class="${r.allianceId === my.allianceId ? "me" : ""}"><span>${r.rank}</span><span>${escapeHtml(r.name)}</span><b>${fmt(r.points)}</b></li>`).join("") || '<li class="empty">لم تبدأ أي قبيلة بعد</li>'}</ol>
      <div class="rt-note">المنصة: الأولى +${d.podiumReward[0].gems} 💎 · الثانية +${d.podiumReward[1].gems} 💎 · الثالثة +${d.podiumReward[2].gems} 💎 لكل مساهم.</div>
      ${my.teammates?.length ? `<div class="rt-sec">🤝 أكثر أفراد قبيلتك مساهمة</div>
      <ol class="rt-rank">${my.teammates.map((t, i) => `<li class="${t.username === this.world?.username ? "me" : ""}"><span>${i + 1}</span><span>${escapeHtml(t.username)}</span><b>${fmt(t.points)}</b></li>`).join("")}</ol>` : ""}
      ${d.last?.holders ? `<div class="rt-sec">📜 حكّام الأسبوع الماضي</div>
      <div class="rt-note">${d.villages.map(v => `${v.icon} ${escapeHtml(v.name)}: ${d.last.holders[v.id] ? escapeHtml(d.last.holders[v.id].name) : "—"}`).join(" · ")}</div>` : ""}`;
  }

  // ── 📖 الألبوم ──
  renderAlbum(d) {
    const pct = d.total ? Math.round((d.found / d.total) * 100) : 0;
    return `
      <div class="rt-hero">
        <div class="rt-hero-ic">${artImg(MENU_ICON_IMG.album, "📖")}</div>
        <div class="rt-hero-main">
          <div class="rt-hero-title">ألبوم الصحراء</div>
          <div class="rt-hero-sub">اكتشفت ${d.found} من ${d.total} (${pct}%) — اقتل وحوش الخريطة، واجمع الأسلحة، وقاتل الزعيم العالمي</div>
        </div>
      </div>
      <div class="rt-xp"><div class="rt-xp-fill" style="width:${pct}%"></div><span>${pct}%</span></div>
      ${d.sets.map(s => {
        const done = s.have >= s.total;
        return `<div class="rt-set${done ? " done" : ""}">
          <div class="rt-set-head"><span>${s.icon} <b>${escapeHtml(s.name)}</b></span><span class="rt-set-count" dir="ltr">${s.have}/${s.total}</span></div>
          <div class="rt-set-grid">${s.entries.map(e => `<div class="rt-entry${e.found ? " found" : ""}" title="${escapeHtml(e.found ? e.name : "؟؟؟")}"><span>${e.found ? artImg(albumEntryImg(s.kind, e.id), e.icon) : "❔"}</span><small>${escapeHtml(e.found ? e.name : "؟؟؟")}</small></div>`).join("")}</div>
          <div class="rt-set-foot">
            <span>${artImg(REWARD_IMG.gift_box, "🎁", "art-ic art-inline")} ${bundleText(s.reward)}</span>
            ${s.claimed ? '<span class="rt-claimed">✅ استُلمت</span>' : `<button type="button" class="rt-btn rt-btn-go small" data-album="${s.id}" ${done ? "" : "disabled"}>${done ? "استلم" : "أكمل المجموعة"}</button>`}
          </div>
        </div>`;
      }).join("")}`;
  }

  // ── 🎭 خزانة الأشكال ──
  renderWardrobe(d) {
    const owned = new Set(d.owned || []);
    const section = (cat, title, hint) => {
      const items = d.items.filter(i => i.category === cat && (owned.has(i.id) || i.source === "achievement"));
      const eq = d.equipped?.[cat] || "";
      return `<div class="rt-sec">${title}</div><div class="rt-note">${hint}</div>
        <div class="rt-wardrobe">${items.map(i => {
          const has = owned.has(i.id);
          const on = eq === i.id;
          return `<div class="rt-cos${has ? "" : " locked"}${on ? " on" : ""}" style="--c:${i.color}">
            <span class="rt-cos-ic">${artImg(cosmeticImgSrc(i.id), i.icon)}${has ? "" : "<i class=\"rt-cos-lock\">🔒</i>"}</span>
            <span class="rt-cos-name">${escapeHtml(i.name)}</span>
            <small>${has ? (i.source === "season" ? "🎟️ من الموسم" : i.source === "achievement" ? "🏅 إنجاز" : "🛒 من المتجر") : escapeHtml(i.unlockDesc || "")}</small>
            ${has ? (on ? `<button type="button" class="rt-btn small" data-unequip="${cat}">خلع</button>` : `<button type="button" class="rt-btn rt-btn-go small" data-equip="${i.id}">ارتدِ</button>`) : ""}
          </div>`;
        }).join("")}</div>`;
    };
    return `
      <div class="rt-hero"><div class="rt-hero-ic">${artImg("assets/images/cosmetics/title_s_dunes_p.webp", "🎭")}</div><div class="rt-hero-main">
        <div class="rt-hero-title">خزانة الأشكال</div>
        <div class="rt-hero-sub">ألقاب بجانب اسمك وهالات تحت قائدك يراها كل اللاعبين على الخريطة. بصرية فقط بلا قوة.</div>
      </div></div>
      ${section("title", "👑 الألقاب", "تظهر أيقونتها ولونها بجانب اسمك.")}
      ${section("aura", "✨ الهالات", "حلقة متوهجة تحت قائدك.")}`;
  }

  bind(body) {
    const once = (fn) => (e) => { if (this._busy) return; e.currentTarget.disabled = true; fn(e); };
    body.querySelectorAll("[data-claim]").forEach(b => b.addEventListener("click", once(() => {
      this.send({ type: "season_pass_claim", tier: Number(b.dataset.claim), track: b.dataset.track });
    })));
    body.querySelector('[data-act="claim-all"]')?.addEventListener("click", once(() => this.send({ type: "season_pass_claim_all" })));
    body.querySelector('[data-act="unlock"]')?.addEventListener("click", () => {
      const s = this.data.season;
      this.ui?.showConfirmDialog?.({
        icon: "🎟️", title: "افتح المسار المميز", cost: `${s.premiumCost} 💎`, okLabel: `🔓 ادفع ${s.premiumCost} 💎`,
        desc: "جوائز إضافية في كل مستوى، منها 150 جوهرة وهالة ولقب حصريان لهذا الموسم.",
        onConfirm: () => this.send({ type: "season_pass_unlock" }),
      });
    });
    body.querySelector('[data-act="attack"]')?.addEventListener("click", once(() => this.send({ type: "world_boss_attack" })));
    body.querySelector('[data-act="attack-paid"]')?.addEventListener("click", () => {
      const my = this.data.boss?.my;
      this.ui?.showConfirmDialog?.({
        icon: "💎", title: "ضربة إضافية", cost: `${my?.extraCost || 10} 💎`, okLabel: `⚔️ اضرب (${my?.extraCost || 10} 💎)`,
        desc: "ضربة إضافية على الزعيم العالمي بعد انتهاء ضرباتك المجانية لهذا اليوم.",
        onConfirm: () => this.send({ type: "world_boss_attack", paid: true }),
      });
    });
    if (typeof window !== "undefined") window._rallyUI?.bind?.(body);
    body.querySelector('[data-act="boss-claim"]')?.addEventListener("click", once(() => this.send({ type: "world_boss_claim" })));
    body.querySelector('[data-act="tribe-claim"]')?.addEventListener("click", once(() => this.send({ type: "tribe_war_claim" })));
    body.querySelectorAll("[data-album]").forEach(b => b.addEventListener("click", once(() => this.send({ type: "album_claim", setId: b.dataset.album }))));
    body.querySelectorAll("[data-equip]").forEach(b => b.addEventListener("click", once(() => this.send({ type: "wardrobe_equip", itemId: b.dataset.equip }))));
    body.querySelectorAll("[data-unequip]").forEach(b => b.addEventListener("click", once(() => this.send({ type: "wardrobe_unequip", category: b.dataset.unequip }))));
  }

  refreshIfOpen(tab) {
    if (document.getElementById("rt-overlay") && this.tab === tab && this.data[tab]) this.render();
  }

  failText(msg) { return REASONS[msg.reason] || "تعذّر الطلب، حاول مجددًا"; }

  // ── رسائل الخادم ──
  onMessage(msg) {
    switch (msg.type) {
      case "retention_summary": {
        const { type: _t, ...rest } = msg;
        this.summary = rest;
        this.renderDots();
        this.ui?._refreshQuickLinkDots?.();
        this.maybeShowDailyPopup();
        if (this.ui?.currentScreen === "war") this.ui.renderWarSeason?.();
        if (this.ui?.currentScreen === "quests") this.ui.renderQuests?.();
        break;
      }
      // ── 📜 مهام اليوم (تُعرض في شاشة «المهام»، والاستلام على الخادم) ──
      case "daily_quests_state": {
        const { type: _t, ...rest } = msg;
        this.data.quests = rest;
        if (this.ui?.currentScreen === "quests") this.ui.renderQuests?.();
        break;
      }
      case "daily_quests_done":
        if (msg.state) this.data.quests = msg.state;
        for (const q of msg.quests || []) this.notify(`📜 مهمة اليوم مكتملة: ${q.text} — استلم جائزتك من «المهام»`);
        this.summary.questsClaimable = true;
        this.ui?._refreshQuickLinkDots?.();
        if (this.ui?.currentScreen === "quests") this.ui.renderQuests?.();
        break;
      case "daily_quests_claim_response":
        this._questClaiming = null;
        if (msg.state) this.data.quests = msg.state;
        if (msg.ok) {
          this.applyGrant(msg.granted);
          this.celebrate(`${msg.id === "bonus" ? "🎁 صندوق إتمام مهام اليوم" : "📜 جائزة المهمة"}: ${bundleText(msg.granted)}`);
        } else if (msg.reason !== "already_claimed") {
          this.notify(`❌ ${this.failText(msg)}`);
        }
        this.send({ type: "retention_summary" });
        if (this.ui?.currentScreen === "quests") this.ui.renderQuests?.();
        break;
      case "legacy_reward_granted": {
        this.applyGrant(msg.granted);
        this.celebrate(`🏆 ${msg.text || "جوائز سابقة"}: ${bundleText(msg.granted)}`);
        break;
      }
      case "season_pass_full":
        this.data.season = msg.state;
        this.refreshIfOpen("season");
        break;
      case "season_pass_unlock_response":
        if (msg.ok) this.notify("✨ فُتح المسار المميز لهذا الموسم!");
        else this.notify(`❌ ${this.failText(msg)}`);
        break;
      case "season_pass_claim_response":
        if (msg.state) this.data.season = msg.state;
        if (msg.ok) {
          this.applyGrant(msg.granted);
          this.celebrate(`🎟️ ${bundleText(msg.granted)}`);
        } else this.notify(`❌ ${this.failText(msg)}`);
        this.refreshIfOpen("season");
        this.send({ type: "retention_summary" });
        break;
      case "season_pass_tier_up":
        this.notify(`🎟️ بلغت المستوى ${msg.tier} في تذكرة الموسم! جائزتك جاهزة`);
        this.summary.seasonClaimable = true;
        this.ui?._refreshQuickLinkDots?.();
        break;
      case "world_boss_state": {
        const { type: _t, ...rest } = msg;
        this.data.boss = rest;
        this.refreshIfOpen("boss");
        break;
      }
      case "world_boss_attack_response":
        if (msg.ok) {
          const d = this.data.boss || {};
          d.boss = msg.boss;
          d.my = { ...(d.my || {}), ...msg.my };
          this.data.boss = d;
          if (msg.paid && msg.gemsSpent) {
            const eco = this.ui?.economy;
            if (eco?.resources) eco.resources.gems = Math.max(0, (eco.resources.gems || 0) - msg.gemsSpent);
            this.ui?.updateTopBar?.();
          }
          this.notify(`${msg.crit ? "💥 ضربة حاسمة! " : "⚔️ "}${fmt(msg.damage)} ضرر على ${msg.boss.name}`);
          this.flashBoss(msg.damage, msg.crit);
          if (msg.killed) this.celebrate(`🏆 قضيت على ${msg.boss.name}! جائزتك جاهزة`);
          this.send({ type: "world_boss_get" });
        } else {
          this.notify(`❌ ${this.failText(msg)}`);
          this.refreshIfOpen("boss");
        }
        break;
      case "world_boss_update":
        if (this.data.boss) { this.data.boss.boss = msg.boss; this.refreshIfOpen("boss"); }
        break;
      case "world_boss_defeated":
        if (msg.killer !== this.world?.username) this.notify(`🐉 ${msg.boss?.name || "الزعيم"} هُزم! الضربة القاضية من ${msg.killer}. جوائز المشاركين جاهزة`);
        this.send({ type: "retention_summary" });
        break;
      case "world_boss_claim_response":
      case "tribe_war_claim_response":
      case "album_claim_response":
        if (msg.ok) {
          this.applyGrant(msg.granted);
          this.celebrate(`🎁 ${bundleText(msg.granted)}`);
          this.send({ type: "retention_summary" });
        } else {
          this.notify(`❌ ${this.failText(msg)}`);
          this.render();
        }
        break;
      case "tribe_war_state": {
        const { type: _t, ...rest } = msg;
        this.data.tribe = rest;
        this.refreshIfOpen("tribe");
        break;
      }
      case "album_state": {
        const { type: _t, ...rest } = msg;
        this.data.album = rest;
        this.refreshIfOpen("album");
        break;
      }
      case "album_discovered":
        this.notify(`📖 اكتشاف جديد في الألبوم: ${msg.entry?.icon || ""} ${msg.entry?.name || ""}${msg.set ? ` (${msg.set.have}/${msg.set.total} ${msg.set.name})` : ""}`);
        if (msg.set && msg.set.have >= msg.set.total) { this.summary.albumClaimable = true; this.ui?._refreshQuickLinkDots?.(); }
        if (this.data.album) this.send({ type: "album_get" });
        break;
      case "wardrobe_state": {
        const { type: _t, ok, reason, ...rest } = msg;
        this.data.wardrobe = rest;
        if (this.world) {
          const cos = this.world._myCosmetics || { swordSkin: "", camelSkin: "", owned: [] };
          cos.owned = rest.owned;
          cos.titleColor = rest.equipped.title;
          cos.aura = rest.equipped.aura;
          this.world._myCosmetics = cos;
        }
        if (ok === false) this.notify(`❌ ${this.failText({ reason })}`);
        else if (ok) this.notify("🎭 تم! يراك الجميع بشكلك الجديد");
        this.refreshIfOpen("wardrobe");
        break;
      }
      case "cosmetic_unlocked":
        if (msg.cosmetics && this.world) this.world._myCosmetics = msg.cosmetics;
        for (const it of msg.items || []) this.celebrate(`🎭 فتحت شكلًا جديدًا: ${it.icon} ${it.name}`);
        if (this.data.wardrobe) this.send({ type: "wardrobe_get" });
        break;
    }
  }

  flashBoss(dmg, crit) {
    const box = document.querySelector("#rt-overlay .rt-boss");
    if (!box) return;
    const f = document.createElement("div");
    f.className = `rt-dmg${crit ? " crit" : ""}`;
    f.textContent = `-${fmt(dmg)}`;
    box.appendChild(f);
    box.classList.remove("hit");
    void box.offsetWidth;
    box.classList.add("hit");
    setTimeout(() => f.remove(), 1200);
  }

  async celebrate(text) {
    try {
      const { celebrate } = await import("../celebrations.js");
      celebrate("mode_win", text);
    } catch {
      this.notify(text);
    }
  }

  // ── 📅 نافذة مكافأة الدخول اليومي (مرة يوميًا تلقائيًا) ──
  maybeShowDailyPopup() {
    if (this._dailyPopupTried) return;
    const dl = this.ui?.dailyLogin;
    if (!dl || !dl.getState().canClaim) return;
    const today = new Date().toDateString();
    try { if (localStorage.getItem("dk_daily_popup") === today) return; } catch { /* بلا تخزين */ }
    this._dailyPopupTried = true;
    let tries = 0;
    const attempt = () => {
      if (!dl.getState().canClaim) return;
      // 🏕️ لاعب جديد: أول مبنى أولًا، ثم دقيقة لعب قبل نافذة المكافأة
      if (this.ui?.tutorial?.needsTutorial || Date.now() - (window._firstBuildingAt || 0) < DAILY_AFTER_FIRST_BUILDING_MS) {
        setTimeout(attempt, 3000);
        return;
      }
      tries++;
      if (this.isBusyScreen()) { if (tries < 40) setTimeout(attempt, 3000); return; }
      try { localStorage.setItem("dk_daily_popup", today); } catch { /* بلا تخزين */ }
      this.showDailyPopup();
    };
    setTimeout(attempt, 2500);
  }

  /** لا نقاطع القصة أو الدرس أو نمطًا جاريًا أو نافذة مفتوحة */
  isBusyScreen() {
    if (typeof window === "undefined") return true;
    if (window._newPlayerStoryPending || window._isNewPlayer) return true;
    if (this.world?._activeMode) return true;
    const blocking = ["loadout-overlay", "market-overlay", "rt-overlay", "daily-popup"];
    if (blocking.some(id => document.getElementById(id))) return true;
    const visible = (sel) => [...document.querySelectorAll(sel)].some(n => n.offsetParent !== null);
    // تظهر على الشاشة الرئيسية «أراضي» فقط، لا وسط الخريطة أو صفحة أخرى
    if (!visible("#dk-hud-toggle")) return true;
    return visible("#confirm-overlay:not(.hidden), .story-overlay, .cinematic-overlay, .ftue-overlay");
  }

  showDailyPopup() {
    const dl = this.ui?.dailyLogin;
    if (!dl) return;
    const st = dl.getState();
    const idx = st.currentDay % 7;
    document.getElementById("daily-popup")?.remove();
    const el = document.createElement("div");
    el.id = "daily-popup";
    el.className = "rt-overlay daily-popup";
    el.innerHTML = `
      <div class="rt-card dp-card">
        <button class="rt-close" type="button" aria-label="إغلاق">✕</button>
        <div class="dp-title">${artImg(MENU_ICON_IMG.daily, "🏛️", "art-ic art-inline")} مكافأة اليوم ${idx + 1}</div>
        <div class="dp-sub">🔥 ${st.streak > 0 ? `سلسلتك ${st.streak} يوم` : "ابدأ سلسلتك اليوم"}${st.streakBonusPercent ? ` · مكافآتك +${st.streakBonusPercent}%` : ""} — الجائزة الكبرى في اليوم السابع</div>
        <div class="dp-days">${st.rewards.map((r, i) => `
          <div class="dp-day${i < idx ? " done" : ""}${i === idx ? " today" : ""}${r.isLegendaryChest ? " big" : ""}">
            <small>اليوم ${r.day}</small><span>${i < idx ? "✅" : r.isLegendaryChest ? artImg(REWARD_IMG.chest_legendary, r.icon, "dp-chest") : r.icon}</span><em>${escapeHtml(r.label.replace(/\s*\(.*\)/, ""))}</em>
          </div>`).join("")}
        </div>
        <button type="button" class="rt-btn rt-btn-go dp-claim">📦 استلم مكافأة اليوم</button>
        <div class="dp-foot">🎟️ +120 نقطة في تذكرة الموسم مع كل استلام · غياب يوم يعيد السلسلة</div>
      </div>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    el.querySelector(".rt-close").addEventListener("click", close);
    el.addEventListener("click", (e) => { if (e.target === el) close(); });
    const btn = el.querySelector(".dp-claim");
    btn.addEventListener("click", () => {
      btn.disabled = true;
      btn.textContent = "⏳ …";
      const prev = dl._onClaim;
      dl._onClaim = (day, reward, premium) => {
        dl._onClaim = prev;
        if (prev) prev(day, reward, premium);
        el.querySelector(`.dp-day:nth-child(${day})`)?.classList.add("done", "pop");
        btn.textContent = "✅ استلمت! نراك غدًا";
        this.ui?.updateTopBar?.();
        if (this.ui?.currentScreen === "daily") this.ui.renderDailyLogin?.();
        this.ui?._refreshQuickLinkDots?.();
        setTimeout(close, 1800);
      };
      if (!dl.claim()) {
        dl._onClaim = prev;
        btn.disabled = false;
        btn.textContent = "📦 استلم مكافأة اليوم";
        this.notify("❌ لا يوجد اتصال بالخادم — حاول بعد قليل");
      }
      setTimeout(() => { if (dl._onClaim !== prev && document.getElementById("daily-popup")) { dl._onClaim = prev; btn.disabled = false; btn.textContent = "📦 استلم مكافأة اليوم"; } }, 6000);
    });
  }
}

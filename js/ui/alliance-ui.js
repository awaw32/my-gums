/**
 * 🛡️ alliance-ui.js — صفحة «التحالف» بطابع ملك الصحراء
 *
 * ثلاث لوحات بأزرار علوية مثل صفحة المرتبة:
 *   القبيلة   → شعار القبيلة ومستواها، الأرقام، الخزينة، الطلبات، الأعضاء
 *   الأصدقاء  → رقمك، البحث، الفريق، طلبات الصداقة والأصدقاء (social-ui.js)
 *   الغارات   → السمعة ومكافآت القبيلة وغارات التحالف
 * البيانات والقرارات كلها من الخادم (allianceManager) كما كانت؛ هذا الملف يرسم فقط.
 */
import { formatNumber, formatCompact } from "../economy.js";
import { ALLIANCE_RAIDS } from "../alliance-manager.js";
import { esc, openPlayerProfile } from "./player-profile.js";
import { mountFriendsPanel, hexAvatar } from "./social-ui.js";

const TABS = [
  { id: "tribe", label: "القبيلة" },
  { id: "friends", label: "الأصدقاء" },
  { id: "raids", label: "الغارات" },
];

const compact = (n) => formatCompact(Math.floor(Number(n) || 0));
const RES_ICONS = { cash: "💵", gold: "🪙", gems: "💎", artifacts: "🏺", desertGem: "💠" };

export function installAllianceUI(GameUI) {
  GameUI.prototype.renderAlliance = function () {
    const root = document.getElementById("alliance-content");
    if (!root) return;
    const ui = this;
    const tab = this._allianceTab || "tribe";
    const badge = Number(this.world?.store?.get?.("friendBadge")) || 0;
    root.classList.add("al-page");
    root.innerHTML = `
      <div class="rk-tabs al-tabs" role="tablist">
        ${TABS.map((t) => `<button type="button" role="tab" class="rk-tab${t.id === tab ? " on" : ""}" data-tab="${t.id}">${t.label}${t.id === "friends" && badge ? `<span class="al-badge">${badge}</span>` : ""}</button>`).join("")}
      </div>
      <div class="al-body"></div>`;
    if (!root._alBound) {
      root._alBound = true;
      root.addEventListener("click", (e) => {
        const t = e.target.closest(".al-tabs .rk-tab");
        if (t) { ui._allianceTab = t.dataset.tab; ui.renderAlliance(); }
      });
      // شارة طلبات الصداقة على زر «الأصدقاء» تتحدث وحدها
      this.world?.store?.on?.("friendBadge", (n) => {
        const btn = root.querySelector('.al-tabs [data-tab="friends"]');
        if (!btn) return;
        btn.querySelector(".al-badge")?.remove();
        if (Number(n) > 0) btn.insertAdjacentHTML("beforeend", `<span class="al-badge">${Number(n)}</span>`);
      });
    }
    const body = root.querySelector(".al-body");
    if (tab === "friends") {
      if (!this.world) { body.innerHTML = `<div class="rk-empty">⚠️ الأصدقاء غير متاحين الآن</div>`; return; }
      mountFriendsPanel(body, this.world);
      return;
    }
    if (!this.allianceManager) {
      body.innerHTML = `<div class="rk-empty">⚠️ التحالف غير متاح</div>`;
      return;
    }
    if (tab === "raids") { renderRaids(ui, body); return; }
    body.innerHTML = `<div id="alliance-tribal-content"></div>`;
    this._renderTribalAllianceSection();
  };

  GameUI.prototype._renderTribalAllianceSection = function () {
    const container = document.getElementById("alliance-tribal-content");
    if (!container) return;
    const am = this.allianceManager;
    if (!am) { container.innerHTML = ""; return; }
    if (!am.tribeName) { renderOnboarding(this, container, am); return; }
    renderRoster(this, container, am);
    // ⚜️ الغزو القبلي (كان في صفحة «الحرب» القديمة): مكانه مع قبيلتك
    container.insertAdjacentHTML("beforeend", `<section class="rk-board al-card al-tribal-war"><div class="dk-campaign-title">⚜️ الغزو القبلي</div><div id="war-tribal-content"></div></section>`);
    this._renderTribalWarSection?.();
  };
  GameUI.prototype._renderAllianceOnboarding = function (container, am) { renderOnboarding(this, container, am); };
  GameUI.prototype._renderAllianceRoster = function (container, am) { renderRoster(this, container, am); };
}

/* ───────────────────────── بلا قبيلة ───────────────────────── */

function renderOnboarding(ui, container, am) {
  const tab = ui._allianceOnboardingTab || "search";
  if (am.hasPendingJoinRequest) {
    container.innerHTML = `
      <section class="rk-board al-hero">
        <div class="al-crest is-empty"><span>⏳</span></div>
        <div class="al-hero-name">طلبك قيد المراجعة</div>
        <div class="rk-sub">أرسلت طلب انضمام لقبيلة. سيصلك إشعار فور رد شيخها.</div>
      </section>`;
    return;
  }
  container.innerHTML = `
    <section class="rk-board al-hero">
      <div class="al-crest is-empty"><span>🏕️</span></div>
      <div class="al-hero-name">لا قبيلة بعد</div>
      <div class="rk-sub">القبيلة تعطيك ضررًا ودفاعًا ودخلًا أعلى، وحروبًا قبلية وزعيمًا عالميًا مع رفاقك.</div>
      <div class="al-seg">
        <button type="button" class="${tab === "search" ? "on" : ""}" data-otab="search">🔍 انضم لقبيلة</button>
        <button type="button" class="${tab === "create" ? "on" : ""}" data-otab="create">⚜️ أنشئ قبيلتك</button>
      </div>
    </section>
    <section class="rk-board al-card" id="al-onboard-panel"></section>`;
  container.querySelectorAll("[data-otab]").forEach((b) => b.addEventListener("click", () => {
    ui._allianceOnboardingTab = b.dataset.otab;
    renderOnboarding(ui, container, am);
  }));
  const panel = container.querySelector("#al-onboard-panel");
  am.onAllianceUpdated = () => ui.requestRender("alliance");

  if (tab === "create") {
    panel.innerHTML = `
      <div class="al-card-title">أنشئ قبيلتك</div>
      <div class="rk-sub">ستصبح شيخها: تقبل المحاربين وتدير الرتب والخزينة وتعلن الغزوات.</div>
      <input type="text" id="tribal-name-input" class="al-input" placeholder="اسم القبيلة" maxlength="30" autocomplete="off">
      <button type="button" id="tribal-name-confirm-btn" class="so-btn so-btn-gold so-wide">⚜️ إنشاء القبيلة</button>
      <div id="tribal-create-error" class="al-error"></div>`;
    const input = panel.querySelector("#tribal-name-input");
    const errorEl = panel.querySelector("#tribal-create-error");
    am.onActionError = (reason) => {
      errorEl.textContent = reason === "name_taken" ? "⚠️ هذا الاسم مستخدم، اختر اسمًا آخر" : `⚠️ ${reason}`;
    };
    const go = () => {
      const name = input.value.trim();
      if (!name) { errorEl.textContent = "⚠️ اكتب اسمًا للقبيلة"; return; }
      am.create(name, "🏜️");
    };
    panel.querySelector("#tribal-name-confirm-btn").addEventListener("click", go);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    return;
  }

  panel.innerHTML = `
    <div class="al-card-title">ابحث عن قبيلة</div>
    <input type="search" id="tribal-search-input" class="al-input" placeholder="اكتب اسم القبيلة" maxlength="30" autocomplete="off">
    <div id="tribal-search-results" class="rk-list"><div class="rk-empty al-hint">اكتب حرفين أو أكثر لترى القبائل</div></div>`;
  const input = panel.querySelector("#tribal-search-input");
  const results = panel.querySelector("#tribal-search-results");
  am.onSearchResults = (list) => {
    if (!results.isConnected) return;
    if (!list.length) { results.innerHTML = `<div class="rk-empty">لا توجد قبيلة بهذا الاسم</div>`; return; }
    results.innerHTML = list.map((r) => `
      <div class="so-row al-tribe-row">
        <span class="al-crest al-crest-sm"><span>${esc(r.banner || "🏕️")}</span></span>
        <span class="so-who">
          <span class="so-name" data-no-tr>${esc(r.name)}</span>
          <span class="so-meta">👥 ${formatNumber(r.memberCount || 0)} عضو · <span class="so-pow">⚔ ${compact(r.tribePower)}</span></span>
        </span>
        <span class="so-acts"><button type="button" class="so-btn so-btn-gold" data-join="${esc(r.id)}">طلب انضمام</button></span>
      </div>`).join("");
    results.querySelectorAll("[data-join]").forEach((b) => b.addEventListener("click", () => {
      b.disabled = true;
      b.textContent = "✓ أُرسل";
      am.requestJoin(b.dataset.join);
      setTimeout(() => ui.requestRender("alliance"), 600);
    }));
  };
  let t = null;
  input.addEventListener("input", () => {
    clearTimeout(t);
    const q = input.value.trim();
    if (!q) { results.innerHTML = ""; return; }
    t = setTimeout(() => am.search(q), 250);
  });
}

/* ───────────────────────── عضو في قبيلة ───────────────────────── */

function renderRoster(ui, container, am) {
  const s = am.getState();
  const me = ui.world?.username || ui.playerName || "";
  const isShaykh = s.myRank?.id === "shaykh";
  const canManage = (s.myRank?.authority || 0) >= 3;
  am.onAllianceUpdated = () => ui.requestRender("alliance");
  am.onJoinRequestReceived = () => ui.requestRender("alliance");
  const lvlPct = s.maxLevel ? Math.round((s.level / s.maxLevel) * 100) : 0;
  const goal = s.upgradeCost || 0;
  const treasuryPct = goal ? Math.min(100, Math.round((s.treasury / goal) * 100)) : 100;

  const members = [...s.members].sort((a, b) =>
    (am.getRank(b.rank).authority - am.getRank(a.rank).authority) || ((b.online ? 1 : 0) - (a.online ? 1 : 0)) || ((b.power || 0) - (a.power || 0)));
  const online = members.filter((m) => m.online).length;

  container.innerHTML = `
    <section class="rk-board al-hero">
      <div class="al-crest"><span>${esc(s.tribeBanner || "🏕️")}</span></div>
      <div class="al-hero-name" data-no-tr>${esc(s.tribeName)}</div>
      <div class="al-hero-tier">${esc(s.tierName)} · المستوى ${s.level}/${s.maxLevel}</div>
      <div class="al-bar"><i style="width:${lvlPct}%"></i></div>
      ${s.myRank ? `<div class="al-myrank">${s.myRank.icon} رتبتك: <b>${esc(s.myRank.name)}</b></div>` : ""}
      <div class="al-stats">
        <div><b>${formatNumber(s.memberCount)}</b><span>الأعضاء</span></div>
        <div><b>${compact(s.tribePower)}</b><span>قوة القبيلة</span></div>
        <div><b>${compact(s.treasury)}</b><span>الخزينة 🪙</span></div>
      </div>
      <div class="al-perks">
        <span>⚔️ ضرر +${s.damageBonus}</span><span>🛡️ دفاع +${s.defenseBonus}</span><span>💵 دخل ×${Number(s.incomeMult).toFixed(1)}</span>
      </div>
    </section>

    <section class="rk-board al-card">
      <div class="al-card-head"><span class="al-card-title">🪙 خزينة القبيلة</span>${goal ? `<span class="so-count">${compact(s.treasury)} / ${compact(goal)}</span>` : `<span class="so-count">أعلى مستوى</span>`}</div>
      ${goal ? `<div class="al-bar al-bar-gold"><i style="width:${treasuryPct}%"></i></div><div class="rk-sub">كل مساهمة تقرّب ترقية القبيلة للمستوى التالي.</div>` : ""}
      <div class="al-give">
        ${[100, 500, 1000].map((v) => `<button type="button" class="so-btn" data-give="${v}">+${formatNumber(v)}</button>`).join("")}
        <input type="number" id="tribal-contribute-input" class="al-input al-input-sm" value="100" min="1" inputmode="numeric">
        <button type="button" id="tribal-contribute-btn" class="so-btn so-btn-gold">ساهم</button>
      </div>
      ${isShaykh && s.canUpgrade ? `<button type="button" id="tribal-upgrade-from-treasury-btn" class="so-btn so-btn-gold so-wide">▲ رقِّ القبيلة (${compact(s.upgradeCost)} 🪙)</button>` : ""}
    </section>

    ${canManage && s.pendingRequests.length ? `
    <section class="rk-board al-card so-box-hot">
      <div class="al-card-head"><span class="al-card-title">📨 طلبات الانضمام</span><span class="so-count">${s.pendingRequests.length}</span></div>
      <div class="rk-list">${s.pendingRequests.map((r) => `
        <div class="so-row">
          <button type="button" class="so-row-main" data-profile="${esc(r.username)}">${hexAvatar({ username: r.username })}
            <span class="so-who"><span class="so-name" data-no-tr>${esc(r.username)}</span><span class="so-meta">يريد الانضمام</span></span></button>
          <span class="so-acts">
            <button type="button" class="so-btn so-btn-gold tribal-request-approve-btn" data-name="${esc(r.username)}">✓ قبول</button>
            <button type="button" class="so-btn so-btn-ghost tribal-request-reject-btn" data-name="${esc(r.username)}">✕</button>
          </span>
        </div>`).join("")}</div>
    </section>` : ""}

    <section class="rk-board al-card">
      <div class="al-card-head"><span class="al-card-title">👥 أعضاء القبيلة</span><span class="so-count"><span class="so-on">●</span> ${online} متصل</span></div>
      <div class="rk-list">${members.map((m) => memberRow(am, m, me, canManage)).join("")}</div>
    </section>

    <button type="button" id="tribal-leave-btn" class="so-btn so-btn-ghost so-wide al-leave">🚪 مغادرة القبيلة</button>`;

  const input = container.querySelector("#tribal-contribute-input");
  container.querySelectorAll("[data-give]").forEach((b) => b.addEventListener("click", () => { input.value = b.dataset.give; }));
  container.querySelector("#tribal-contribute-btn")?.addEventListener("click", () => {
    const v = parseInt(input.value, 10);
    if (v > 0) am.contribute(v);
  });
  container.querySelector("#tribal-upgrade-from-treasury-btn")?.addEventListener("click", () => am.upgradeFromTreasury(true));
  container.querySelectorAll("[data-profile]").forEach((b) => b.addEventListener("click", () => openPlayerProfile(ui, b.dataset.profile)));
  container.querySelectorAll(".tribal-request-approve-btn").forEach((b) => b.addEventListener("click", () => am.approveRequest(b.dataset.name)));
  container.querySelectorAll(".tribal-request-reject-btn").forEach((b) => b.addEventListener("click", () => am.rejectRequest(b.dataset.name)));
  container.querySelectorAll(".tribal-promote-btn").forEach((b) => b.addEventListener("click", () => am.promoteMember(b.dataset.name)));
  container.querySelectorAll(".tribal-demote-btn").forEach((b) => b.addEventListener("click", () => am.demoteMember(b.dataset.name)));
  container.querySelectorAll(".tribal-kick-btn").forEach((b) => b.addEventListener("click", () => {
    if (confirm(`طرد ${b.dataset.name} من القبيلة؟`)) am.kickMember(b.dataset.name);
  }));
  container.querySelector("#tribal-leave-btn")?.addEventListener("click", () => {
    const warning = isShaykh && s.memberCount > 1
      ? "أنت الشيخ: سيُرقّى عضو آخر ليصبح شيخًا. هل تريد المغادرة؟"
      : "هل تريد مغادرة القبيلة؟";
    if (confirm(warning)) am.leaveAlliance();
  });
}

function memberRow(am, m, me, canManage) {
  const rank = am.getRank(m.rank);
  const isMe = m.username === me;
  const manage = canManage && !isMe && rank.id !== "shaykh";
  return `
    <div class="so-row${m.online ? " is-on" : ""}${isMe ? " rk-me" : ""}">
      <button type="button" class="so-row-main" data-profile="${esc(m.username)}">
        ${hexAvatar({ username: m.username }, { gold: rank.id === "shaykh" })}
        <span class="so-who">
          <span class="so-name"><span data-no-tr>${esc(m.username)}</span>${isMe ? " <em>أنت</em>" : ""}</span>
          <span class="so-meta"><span class="al-rank al-rank-${esc(rank.id)}">${rank.icon} ${esc(rank.name)}</span> ${m.online ? '<span class="so-on">● متصل</span>' : ""}</span>
          <span class="so-meta"><span class="so-pow">⚔ ${compact(m.power)}</span> · 🪙 ساهم ${compact(m.contribution)}</span>
        </span>
      </button>
      ${manage ? `<span class="so-acts al-manage">
        <button type="button" class="so-btn so-btn-icon tribal-promote-btn" data-name="${esc(m.username)}" title="ترقية">⬆</button>
        <button type="button" class="so-btn so-btn-icon tribal-demote-btn" data-name="${esc(m.username)}" title="تنزيل">⬇</button>
        <button type="button" class="so-btn so-btn-icon so-btn-ghost tribal-kick-btn" data-name="${esc(m.username)}" title="طرد">✕</button>
      </span>` : ""}
    </div>`;
}

/* ───────────────────────── الغارات ───────────────────────── */

function renderRaids(ui, body) {
  const am = ui.allianceManager;
  const rep = ui.reputation;
  const s = am.getState();
  const title = rep ? rep.getTitle() : { icon: "😐", name: "محايد" };
  const score = rep?.score || 0;
  const repPerks = rep ? [
    `🏪 تجارة ×${rep.tradeModifier.toFixed(2)}`,
    rep.raidDamageBonus ? `⚔️ غارات +${rep.raidDamageBonus}%` : "",
    rep.incomeBonus ? `💵 دخل +${rep.incomeBonus.toFixed(1)}%` : "",
  ].filter(Boolean) : [];

  let raids;
  if (am.isRaidActive && am._raidBoss) {
    const boss = am._raidBoss;
    const pct = Math.max(0, (boss.hp / boss.maxHp) * 100);
    raids = `
      <div class="al-boss">
        <div class="al-boss-ico">🐉</div>
        <div class="al-card-title">${esc(boss.name)}</div>
        <div class="al-bar al-bar-red"><i style="width:${pct}%"></i></div>
        <div class="rk-sub" dir="ltr">${formatNumber(Math.floor(boss.hp))} / ${formatNumber(boss.maxHp)}</div>
        <button type="button" class="so-btn so-btn-red so-wide" id="raid-attack-btn">⚔️ هاجم الزعيم!</button>
        <button type="button" class="so-btn so-btn-ghost so-wide" id="raid-retreat-btn">🏳️ انسحاب</button>
      </div>`;
  } else if (am._raidCooldown > 0) {
    raids = `<div class="rk-empty">⏳ الغارة التالية بعد ${Math.ceil(am._raidCooldown / 60)} دقيقة</div>`;
  } else {
    const myPower = Number(am.economy?.power) || 0;
    raids = `<div class="rk-list">${ALLIANCE_RAIDS.map((r, i) => {
      const unlocked = r.level <= am.level + 1;
      const enough = myPower >= r.powerReq;
      const reward = Object.entries(r.reward).map(([k, v]) => `<span>${RES_ICONS[k] || "•"} ${compact(v)}</span>`).join("");
      return `
        <div class="so-row al-raid${unlocked ? "" : " is-locked"}">
          <span class="al-crest al-crest-sm"><span>${unlocked ? "🐉" : "🔒"}</span></span>
          <span class="so-who">
            <span class="so-name">${esc(r.name)}</span>
            <span class="so-meta">تحتاج <span class="so-pow">⚔ ${compact(r.powerReq)}</span>${unlocked ? "" : ` · مستوى قبيلة ${r.level - 1}`}</span>
            <span class="al-reward" dir="ltr">${reward}</span>
          </span>
          <span class="so-acts">${unlocked && enough
            ? `<button type="button" class="so-btn so-btn-gold raid-start-btn" data-raid="${i}">🎯 ابدأ</button>`
            : `<span class="so-tag">${unlocked ? "قوتك أقل" : "مقفلة"}</span>`}</span>
        </div>`;
    }).join("")}</div>`;
  }

  body.innerHTML = `
    <section class="rk-board al-card">
      <div class="al-card-head"><span class="al-card-title">${title.icon} سمعتك: ${esc(title.name)}</span><span class="so-count ${score >= 0 ? "al-pos" : "al-neg"}" dir="ltr">${score > 0 ? "+" : ""}${score}</span></div>
      <div class="al-perks">${repPerks.map((p) => `<span>${p}</span>`).join("")}</div>
    </section>
    <section class="rk-board al-card">
      <div class="al-card-head"><span class="al-card-title">🛡️ مكافآت القبيلة</span><span class="so-count">${esc(s.tierName)}</span></div>
      <div class="al-perks"><span>⚔️ ضرر +${s.damageBonus}</span><span>🛡️ دفاع +${s.defenseBonus}</span><span>💵 دخل ×${Number(s.incomeMult).toFixed(1)}</span></div>
    </section>
    <section class="rk-board al-card">
      <div class="al-card-head"><span class="al-card-title">🎯 غارات التحالف</span></div>
      <div class="rk-sub">زعماء أقوياء تهزمهم بقوتك؛ كل مستوى قبيلة يفتح غارة أصعب وجائزة أكبر.</div>
      ${raids}
    </section>`;

  body.querySelectorAll(".raid-start-btn").forEach((b) => b.addEventListener("click", () => {
    const idx = parseInt(b.dataset.raid, 10);
    if (am.startRaid(idx)) ui.showNotification(`🎯 بدأت ${ALLIANCE_RAIDS[idx].name}!`);
    else ui.showNotification("❌ لا يمكن بدء الغارة الآن");
    ui.renderAlliance();
  }));
  body.querySelector("#raid-attack-btn")?.addEventListener("click", () => {
    const dmg = am.dealRaidDamage();
    if (dmg <= 0) return;
    ui.showNotification(`⚔️ ضربت الزعيم بـ ${formatNumber(dmg)} ضرر!`);
    if (!am.isRaidActive) {
      ui.showNotification("🎉 انتصرت في الغارة!");
      if (rep) {
        const r = rep.addScore(50, "raid_win");
        if (r.changed) ui.showNotification(`${rep.getTitle().icon} أصبحت ${r.newTitle}!`);
      }
    }
    ui.renderAlliance();
    ui.updateTopBar?.();
  });
  body.querySelector("#raid-retreat-btn")?.addEventListener("click", () => {
    am.cancelRaid();
    ui.showNotification("🏳️ انسحبت من الغارة (انتظار 5 دقائق)");
    ui.renderAlliance();
  });
}

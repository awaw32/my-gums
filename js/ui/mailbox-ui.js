// ═══════════════════════════════════════════════════════════════════
//  📬 صندوق البريد: تقارير المعارك، جوائز الأحداث، رسائل صاحب اللعبة والقبيلة.
//  العرض فقط: الخادم (server/logic/mailbox.js) يكتب البريد ويسلّم الجوائز،
//  والعميل يضيف ما منحه الخادم بالأرقام نفسها (applyGrant) ليتطابق الحفظ.
// ═══════════════════════════════════════════════════════════════════

import { battleStatsHtml } from "./pvp-result.js";
import { escapeHtml } from "../dom-utils.js";
import { bundleText } from "./retention-ui.js";
import { openPlayerCard } from "./social-ui.js";
import { openPlayerProfile } from "./player-profile.js";
import { BANNER_IMG } from "./art-icons.js";

const FILTERS = [
  { id: "all", label: "الكل" },
  { id: "report", label: "المعارك" },
  { id: "reward", label: "الجوائز" },
  { id: "tribe", label: "القبيلة" },
];
const REASONS = {
  slow_down: "تمهّل قليلًا",
  already_claimed: "استلمتها من قبل",
  claim_first: "استلم الجائزة قبل الحذف",
  nothing: "لا جوائز للاستلام",
  not_found: "الرسالة غير موجودة",
  no_tribe: "لست في قبيلة",
  not_allowed: "الرسائل الجماعية للشيخ والمحاربين فقط",
  cooldown: "انتظر قبل رسالة جماعية أخرى",
  empty: "اكتب نص الرسالة",
};

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

/** «منذ 5د» */
export function agoText(at, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - at) / 60000));
  if (m < 1) return "الآن";
  if (m < 60) return `منذ ${m}د`;
  const h = Math.floor(m / 60);
  if (h < 24) return `منذ ${h}س`;
  return `منذ ${Math.floor(h / 24)}ي`;
}

/** أيقونة الرسالة حسب نوعها ونتيجتها */
export function mailIcon(m) {
  if (m.kind === "report") return m.report?.won ? "🏆" : (m.report?.side === "defense" ? "🔥" : "💀");
  if (m.kind === "reward" || m.reward) return "🎁";
  if (m.kind === "tribe") return "🛡️";
  return "📜";
}

/** يطابق الرسالة مع تبويب التصفية */
export function matchesFilter(m, filter) {
  if (filter === "all") return true;
  if (filter === "reward") return !!m.reward || m.kind === "reward";
  return m.kind === filter;
}

/** هل تستحق الرسالة نقطة «جديد»؟ (غير مقروءة أو جائزة لم تُستلم) */
export function isPending(m) {
  return !m.read || (!!m.reward && !m.claimed);
}

/** عنوان التقرير يُبنى هنا (لا من نص الخادم) ليُترجم والاسم محمي من الترجمة */
function reportTitleHtml(r) {
  const n = `<span data-no-tr>${escapeHtml(r.opponent)}</span>`;
  if (r.side === "attack") return r.won ? `انتصرت على ${n}` : `هُزمت أمام ${n}`;
  return r.won ? `صددت هجوم ${n}` : `${n} هاجمك وانتصر`;
}

function reportHtml(r) {
  const me = Math.max(0, Math.min(100, r.myHpLeftPct || 0));
  const en = Math.max(0, Math.min(100, r.enemyHpLeftPct || 0));
  const cash = Number(r.cashDelta) || 0;
  const revenge = r.side === "defense" && !r.won;
  return `
    <div class="mb-report ${r.won ? "win" : "loss"}">
      <div class="mb-rep-banner">${r.won ? "🏆 نصر" : "💀 هزيمة"} · ${r.side === "attack" ? "أنت المهاجم" : "أنت المدافع"}</div>
      <div class="mb-rep-sides">
        <div class="mb-side"><b>أنت</b><span>⚔️ ${fmt(r.myPower)}</span>
          <div class="mb-bar"><i style="width:${me}%"></i></div><small>بقي ${me}% من جيشك</small></div>
        <div class="mb-vs">VS</div>
        <div class="mb-side"><b data-no-tr>${escapeHtml(r.opponent)}</b><span>⚔️ ${fmt(r.enemyPower)}</span>
          <div class="mb-bar enemy"><i style="width:${en}%"></i></div><small>بقي ${en}% من جيشه</small></div>
      </div>
      <div class="mb-rep-line">⏱️ ${fmt(r.rounds)} جولة · ${r.arena
        ? `🏟️ <span dir="ltr">${(r.pointsDelta || 0) >= 0 ? "+" : ""}${fmt(r.pointsDelta)}</span> نقطة في الساحة`
        : `💵 <span dir="ltr">${cash >= 0 ? `+${fmt(cash)}` : `−${fmt(-cash)}`}</span>`}</div>
      ${!r.arena && r.troops ? battleStatsHtml(r) : ""}
      <div class="mb-acts">
        ${r.arena
          ? `<button type="button" class="mb-btn ${revenge ? "red" : ""}" data-act="arena">🏟️ إلى الساحة</button>`
          : `<button type="button" class="mb-btn ${revenge ? "red" : ""}" data-act="revenge" data-name="${escapeHtml(r.opponent)}">${revenge ? "🔥 انتقم" : "⚔️ هاجمه"}</button>`}
        <button type="button" class="mb-btn" data-act="profile" data-name="${escapeHtml(r.opponent)}">👤 الملف</button>
      </div>
    </div>`;
}

export class MailboxUI {
  constructor(ui, world) {
    this.ui = ui;
    this.world = world;
    this.mail = [];
    this.unread = 0;
    this.filter = "all";
    this.openId = null;
    this._loaded = false;
  }

  send(obj) { this.world?._sendWS?.(obj); }
  notify(text) { this.ui?.showNotification?.(text); }

  setUnread(n) {
    this.unread = Math.max(0, Number(n) || 0);
    this.ui?._refreshQuickLinkDots?.();
  }

  open(filter = "all") {
    this.filter = FILTERS.some((f) => f.id === filter) ? filter : "all";
    document.getElementById("mb-overlay")?.remove();
    const el = document.createElement("div");
    el.id = "mb-overlay";
    el.className = "rt-overlay";
    el.innerHTML = `
      <div class="rt-card mb-card" role="dialog" aria-label="البريد">
        <div class="rt-head">
          <span class="rt-title">📬 البريد</span>
          <button class="rt-close" type="button" data-act="close" aria-label="إغلاق">✕</button>
        </div>
        <div class="dk-page-banner rt-banner" style="background-image:url('${BANNER_IMG.mail}')" aria-hidden="true"></div>
        <div class="mb-filters" role="tablist">${FILTERS.map((f) => `<button type="button" class="mb-filter" data-filter="${f.id}">${f.label}</button>`).join("")}</div>
        <div class="rt-body" id="mb-body">${this._loaded ? "" : `<div class="rt-loading">⏳ جارٍ التحميل…</div>`}</div>
        <div class="mb-foot">
          <button type="button" class="mb-btn gold" data-act="claim-all">🎁 استلم الكل</button>
          <button type="button" class="mb-btn" data-act="read-all">✔️ قراءة الكل</button>
          <button type="button" class="mb-btn" data-act="delete-read">🗑️ حذف المقروء</button>
          <button type="button" class="mb-btn" data-act="compose">✉️ للقبيلة</button>
        </div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => this._onClick(e, el));
    this.send({ type: "mail_list" });
    this.render();
  }

  close() { document.getElementById("mb-overlay")?.remove(); }

  render() {
    const el = document.getElementById("mb-overlay");
    if (!el) return;
    el.querySelectorAll(".mb-filter").forEach((b) => b.classList.toggle("active", b.dataset.filter === this.filter));
    const body = el.querySelector("#mb-body");
    if (!this._loaded) return;
    const list = this.mail.filter((m) => matchesFilter(m, this.filter));
    const claimable = this.mail.some((m) => m.reward && !m.claimed);
    const claimAll = el.querySelector('[data-act="claim-all"]');
    if (claimAll) claimAll.disabled = !claimable;
    if (!list.length) {
      body.innerHTML = `<div class="mb-empty">📭 لا رسائل هنا بعد.<br><small>تقارير معاركك وجوائز الأحداث تصل إلى هنا.</small></div>`;
      return;
    }
    body.innerHTML = list.map((m) => {
      const open = m.id === this.openId;
      return `
      <div class="mb-item ${isPending(m) ? "new" : ""} ${open ? "open" : ""}" data-id="${escapeHtml(m.id)}">
        <button type="button" class="mb-row" data-act="toggle" data-id="${escapeHtml(m.id)}">
          <span class="mb-ic">${mailIcon(m)}</span>
          <span class="mb-main">${m.report ? `<b>${reportTitleHtml(m.report)}</b>` : `<b data-no-tr>${escapeHtml(m.title)}</b>`}<small>${m.from ? `<span data-no-tr>${escapeHtml(m.from)}</span> · ` : ""}${agoText(m.at)}</small></span>
          ${m.reward && !m.claimed ? `<span class="mb-gift">🎁</span>` : ""}
          ${isPending(m) ? `<i class="mb-dot"></i>` : ""}
        </button>
        ${open ? `<div class="mb-detail">
          ${m.body ? `<p class="mb-text" data-no-tr>${escapeHtml(m.body)}</p>` : ""}
          ${m.report ? reportHtml(m.report) : ""}
          ${m.reward ? `<div class="mb-reward">${bundleText(m.reward)}</div>` : ""}
          <div class="mb-acts">
            ${m.reward && !m.claimed ? `<button type="button" class="mb-btn gold" data-act="claim" data-id="${escapeHtml(m.id)}">🎁 استلم</button>` : ""}
            ${m.reward && m.claimed ? `<span class="mb-claimed">✅ استُلمت</span>` : ""}
            ${!m.reward || m.claimed ? `<button type="button" class="mb-btn" data-act="delete" data-id="${escapeHtml(m.id)}">🗑️ حذف</button>` : ""}
          </div>
        </div>` : ""}
      </div>`;
    }).join("");
  }

  _onClick(e, el) {
    if (e.target === el) { this.close(); return; }
    const f = e.target.closest("[data-filter]");
    if (f) { this.filter = f.dataset.filter; this.render(); return; }
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const id = b.dataset.id;
    switch (b.dataset.act) {
      case "close": this.close(); break;
      case "toggle": {
        this.openId = this.openId === id ? null : id;
        const m = this.mail.find((x) => x.id === id);
        if (m && !m.read) { m.read = true; this.send({ type: "mail_read", id }); }
        this.render();
        break;
      }
      case "claim": b.disabled = true; this.send({ type: "mail_claim", id }); break;
      case "claim-all": b.disabled = true; this.send({ type: "mail_claim", id: "*" }); break;
      case "read-all": this.send({ type: "mail_read", id: "*" }); break;
      case "delete": this.send({ type: "mail_delete", id }); break;
      case "delete-read": this.send({ type: "mail_delete", id: "*" }); break;
      case "compose": this._compose(); break;
      case "revenge": this._revenge(b.dataset.name); break;
      case "arena": this.close(); window._arenaUI?.open(); break;
      case "profile": this.close(); openPlayerProfile(this.ui, b.dataset.name); break;
    }
  }

  /** 🔥 انتقم: إن كان الخصم ظاهرًا على الخريطة تُفتح بطاقته وفيها زر الهجوم */
  _revenge(name) {
    const w = this.world;
    const target = name && w?.otherPlayers?.get?.(name);
    this.close();
    if (target && w.running) {
      openPlayerCard(w, target);
      return;
    }
    this.notify(`🔍 ${name} ليس قريبًا منك على الخريطة الآن`);
    openPlayerProfile(this.ui, name);
  }

  _compose() {
    const el = document.getElementById("mb-overlay");
    const body = el?.querySelector("#mb-body");
    if (!body) return;
    body.innerHTML = `
      <div class="mb-compose">
        <b>✉️ رسالة لكل أعضاء قبيلتك</b>
        <small>للشيخ والمحاربين، مرة كل 10 دقائق.</small>
        <input id="mb-c-title" maxlength="80" placeholder="العنوان (اختياري)">
        <textarea id="mb-c-body" maxlength="1000" placeholder="اكتب رسالتك…"></textarea>
        <div class="mb-acts">
          <button type="button" class="mb-btn gold" id="mb-c-send">إرسال</button>
          <button type="button" class="mb-btn" id="mb-c-cancel">رجوع</button>
        </div>
      </div>`;
    body.querySelector("#mb-c-cancel").onclick = () => this.render();
    body.querySelector("#mb-c-send").onclick = (ev) => {
      const text = body.querySelector("#mb-c-body").value.trim();
      if (!text) { this.notify(REASONS.empty); return; }
      ev.currentTarget.disabled = true;
      this.send({ type: "mail_tribe", title: body.querySelector("#mb-c-title").value.trim(), body: text });
    };
  }

  /** رسائل الخادم: mail_state · mail_result · mail_new · mail_unread */
  onMessage(msg) {
    switch (msg.type) {
      case "mail_state":
        this.mail = Array.isArray(msg.mail) ? msg.mail : [];
        this._loaded = true;
        this.setUnread(msg.unread);
        this.render();
        break;
      case "mail_unread":
        this.setUnread(msg.unread);
        break;
      case "mail_new": {
        if (msg.mail) {
          this.mail = [msg.mail, ...this.mail.filter((m) => m.id !== msg.mail.id)];
          if (msg.mail.kind !== "report") this.notify(`📬 رسالة جديدة: ${msg.mail.title}`);
        }
        this.setUnread(msg.unread);
        this.render();
        break;
      }
      case "mail_result":
        if (!msg.ok) {
          const extra = msg.reason === "cooldown" && msg.waitSec ? ` (${Math.ceil(msg.waitSec / 60)}د)` : "";
          this.notify(`⚠️ ${REASONS[msg.reason] || "تعذّر"}${extra}`);
          this.render();
          break;
        }
        if (msg.action === "mail_claim" && msg.granted) {
          window._retentionUI?.applyGrant?.(msg.granted);
          this.notify(`🎁 استلمت: ${bundleText(msg.granted)}`);
        } else if (msg.action === "mail_tribe") {
          this.notify(`✉️ أُرسلت إلى ${fmt(msg.sent)} عضو`);
          this.render();
        }
        break;
    }
  }
}

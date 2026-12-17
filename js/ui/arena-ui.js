// ═══════════════════════════════════════════════════════════════════
//  🏟️ ساحة المبارزة المصنّفة: دوري، نقاط، 5 هجمات يوميًا، خصوم بقوة قريبة.
//  العرض فقط: الخادم (server/logic/arena.js) يختار الخصوم ويحسم كل معركة.
// ═══════════════════════════════════════════════════════════════════

import { escapeHtml } from "../dom-utils.js";
import { bundleText, timeLeft } from "./retention-ui.js";
import { openPlayerProfile } from "./player-profile.js";
import { MODE_LOADING_ART, BANNER_IMG } from "./art-icons.js";

export const LEAGUE_LOOK = {
  bronze: { icon: "🥉", name: "برونزي", color: "#b87333" },
  silver: { icon: "🥈", name: "فضي", color: "#9aa5b1" },
  gold: { icon: "🥇", name: "ذهبي", color: "#e0a526" },
  king: { icon: "👑", name: "ملك الصحراء", color: "#c0392b" },
};
const TABS = [
  { id: "fight", label: "⚔️ الخصوم" },
  { id: "top", label: "🏆 الترتيب" },
  { id: "rewards", label: "🎁 الجوائز" },
];
const REASONS = {
  slow_down: "تمهّل قليلًا",
  no_attacks: "انتهت هجماتك اليوم، تتجدد غدًا",
  not_candidate: "اختر خصمًا من القائمة",
  not_found: "الخصم غير موجود",
};

const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

/** تقدّمك نحو الدوري التالي (0..1) */
export function leagueProgress(state) {
  if (!state?.next) return 1;
  const cur = state.leagues?.find((l) => l.id === state.league)?.min ?? 0;
  const span = Math.max(1, state.next.min - cur);
  return Math.max(0, Math.min(1, (state.points - cur) / span));
}

/** لون مقارنة قوة الخصم بقوتك */
export function powerCompare(mine, theirs) {
  const r = mine > 0 ? theirs / mine : 1;
  if (r > 1.15) return { cls: "hi", txt: "أقوى منك" };
  if (r < 0.87) return { cls: "lo", txt: "أضعف منك" };
  return { cls: "eq", txt: "متقارب" };
}

export class ArenaUI {
  constructor(ui, world) {
    this.ui = ui;
    this.world = world;
    this.tab = "fight";
    this.state = null;
    this.opponents = [];
    this.top = null;
    this._busy = false;
    // الحالة (للنقطة الحمراء) تُطلب بعد الدخول بقليل
    if (typeof setTimeout !== "undefined") setTimeout(() => this.send({ type: "arena_get" }), 3000);
  }

  send(obj) { this.world?._sendWS?.(obj); }
  notify(text) { this.ui?.showNotification?.(text); }

  /** للنقطة الحمراء في القائمة: بقيت هجمات اليوم */
  get hasAttacks() { return (this.state?.attacksLeft || 0) > 0; }

  open(tab = "fight") {
    this.tab = TABS.some((t) => t.id === tab) ? tab : "fight";
    document.getElementById("ar-overlay")?.remove();
    const el = document.createElement("div");
    el.id = "ar-overlay";
    el.className = "rt-overlay";
    el.innerHTML = `
      <div class="rt-card ar-card" role="dialog" aria-label="الساحة">
        <div class="rt-head">
          <span class="rt-title">🏟️ ساحة المبارزة</span>
          <button class="rt-close" type="button" data-act="close" aria-label="إغلاق">✕</button>
        </div>
        <div class="dk-page-banner rt-banner" style="background-image:url('${BANNER_IMG.arena}')" aria-hidden="true"></div>
        <div id="ar-hero"></div>
        <div class="mb-filters ar-tabs">${TABS.map((t) => `<button type="button" class="mb-filter" data-tab="${t.id}">${t.label}</button>`).join("")}</div>
        <div class="rt-body" id="ar-body"><div class="rt-loading">⏳ جارٍ التحميل…</div></div>
      </div>`;
    document.body.appendChild(el);
    el.addEventListener("click", (e) => this._onClick(e, el));
    this.send({ type: "arena_get" });
    if (this.tab === "top") this.send({ type: "arena_top" });
    this.render();
  }

  close() { document.getElementById("ar-overlay")?.remove(); }

  render() {
    const el = document.getElementById("ar-overlay");
    if (!el) return;
    el.querySelectorAll("[data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === this.tab));
    const s = this.state;
    const hero = el.querySelector("#ar-hero");
    if (s && hero) {
      const lg = LEAGUE_LOOK[s.league] || LEAGUE_LOOK.bronze;
      const nx = s.next ? LEAGUE_LOOK[s.next.id] : null;
      hero.innerHTML = `
        <div class="ar-hero" style="--lg:${lg.color}">
          <div class="ar-badge">${lg.icon}</div>
          <div class="ar-hero-main">
            <b>دوري ${lg.name}</b>
            <span class="ar-points">${fmt(s.points)} نقطة</span>
            <div class="rt-xp"><div class="rt-xp-fill" style="width:${Math.round(leagueProgress(s) * 100)}%"></div><span>${nx ? `${fmt(s.next.min - s.points)} نقطة إلى ${nx.icon} ${nx.name}` : "أعلى دوري!"}</span></div>
            <small>✅ ${fmt(s.wins)} فوز · ❌ ${fmt(s.losses)} خسارة · ⏳ ينتهي الموسم بعد ${timeLeft(s.seasonEndsAt - Date.now())}</small>
          </div>
          <div class="ar-left"><b>${s.attacksLeft}/${s.dailyAttacks}</b><small>هجمات اليوم</small></div>
        </div>`;
    }
    const body = el.querySelector("#ar-body");
    if (!s) return;
    if (this.tab === "fight") body.innerHTML = this._fightHtml();
    else if (this.tab === "top") body.innerHTML = this._topHtml();
    else body.innerHTML = this._rewardsHtml();
  }

  _fightHtml() {
    const s = this.state;
    const myPow = s.power || 0;
    const cards = this.opponents.length ? this.opponents.map((o) => {
      const c = powerCompare(myPow, o.power);
      const lg = LEAGUE_LOOK[o.league] || LEAGUE_LOOK.bronze;
      return `
        <div class="ar-opp">
          <div class="ar-opp-lg" title="${lg.name}">${lg.icon}</div>
          <div class="ar-opp-main">
            <b data-no-tr>${escapeHtml(o.username)}</b>
            <small>Lv ${fmt(o.level)} · ${fmt(o.points)} نقطة</small>
            <span class="ar-pow ${c.cls}">⚔️ ${fmt(o.power)} · ${c.txt}</span>
          </div>
          <div class="ar-opp-acts">
            <button type="button" class="mb-btn red" data-act="attack" data-name="${escapeHtml(o.username)}" ${s.attacksLeft > 0 && !this._busy ? "" : "disabled"}>⚔️ هاجم</button>
            <button type="button" class="mb-btn" data-act="profile" data-name="${escapeHtml(o.username)}">👤</button>
          </div>
        </div>`;
    }).join("") : `<div class="mb-empty">🏜️ لا خصوم بقوتك الآن. جرّب لاحقًا.</div>`;
    return `
      <div class="rt-note">اختر خصمًا: الفوز على الأقوى يمنح نقاطًا أكثر. لا تخسر أي موارد في الساحة.</div>
      ${cards}
      <div class="mb-acts"><button type="button" class="mb-btn" data-act="refresh">🔄 خصوم آخرون</button></div>`;
  }

  _topHtml() {
    if (!this.top) return `<div class="rt-loading">⏳ جارٍ التحميل…</div>`;
    if (!this.top.top.length) return `<div class="mb-empty">🏟️ لم يلعب أحد هذا الموسم بعد. كن الأول!</div>`;
    const me = this.world?.username || "";
    return `
      ${this.top.myRank ? `<div class="rt-warn">ترتيبك: #${this.top.myRank}</div>` : ""}
      <div class="ar-top">${this.top.top.map((r) => {
        const lg = LEAGUE_LOOK[r.league] || LEAGUE_LOOK.bronze;
        return `<div class="ar-row ${r.username === me ? "me" : ""}"><span class="ar-rank">${r.rank <= 3 ? ["🥇", "🥈", "🥉"][r.rank - 1] : `#${r.rank}`}</span>
          <span class="ar-row-name" data-no-tr>${escapeHtml(r.username)}</span>
          <span class="ar-row-lg">${lg.icon}</span><b>${fmt(r.points)}</b></div>`;
      }).join("")}</div>`;
  }

  _rewardsHtml() {
    const s = this.state;
    return `
      <div class="rt-note">نهاية كل أسبوع تصلك جائزة دوريك في البريد، ثم يبدأ موسم جديد وتقترب نقاطك من 1000.</div>
      ${[...(s.leagues || [])].reverse().map((l) => {
        const lk = LEAGUE_LOOK[l.id] || LEAGUE_LOOK.bronze;
        return `<div class="ar-rw ${l.id === s.league ? "cur" : ""}" style="--lg:${lk.color}">
          <span class="ar-rw-ic">${lk.icon}</span>
          <span class="ar-rw-main"><b>${lk.name}</b><small>من ${fmt(l.min)} نقطة</small></span>
          <span class="ar-rw-prize">${bundleText(l.reward)}</span></div>`;
      }).join("")}`;
  }

  _onClick(e, el) {
    if (e.target === el) { this.close(); return; }
    const t = e.target.closest("[data-tab]");
    if (t) {
      this.tab = t.dataset.tab;
      if (this.tab === "top") this.send({ type: "arena_top" });
      this.render();
      return;
    }
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    switch (b.dataset.act) {
      case "close": this.close(); break;
      case "refresh": this.send({ type: "arena_refresh" }); break;
      case "profile": openPlayerProfile(this.ui, b.dataset.name); break;
      case "attack": {
        if (this._busy) return;
        this._busy = true;
        this._pending = this.opponents.find((o) => o.username === b.dataset.name) || null;
        this.render();
        this._showClash(b.dataset.name);
        this.send({ type: "arena_attack", target: b.dataset.name });
        setTimeout(() => { if (this._busy) { this._busy = false; this.render(); } }, 6000);
        break;
      }
    }
  }

  /** لحظة الالتحام قبل النتيجة (النتيجة تصل من الخادم) */
  _showClash(name) {
    document.getElementById("ar-fight")?.remove();
    const f = document.createElement("div");
    f.id = "ar-fight";
    f.className = "ar-fight";
    f.innerHTML = `<div class="ar-fight-card"><img class="ar-fight-art" src="${MODE_LOADING_ART.arena}" alt="" draggable="false"><div class="ar-vs"><span>أنت</span><i>⚔️</i><span data-no-tr>${escapeHtml(name)}</span></div><div class="ar-fight-msg">المعركة جارية…</div></div>`;
    document.body.appendChild(f);
    f.addEventListener("click", () => { if (f.dataset.done) f.remove(); });
    try { window._audio?.playCombat?.("army-charge", { vol: 0.8 }); } catch { /* بلا صوت */ }
    this._clashAt = Date.now();
  }

  _showResult(r) {
    const f = document.getElementById("ar-fight");
    const paint = () => {
      if (!f || !f.isConnected) return;
      f.dataset.done = "1";
      const d = Number(r.pointsDelta) || 0;
      f.querySelector(".ar-fight-card").classList.add(r.won ? "win" : "loss");
      f.querySelector(".ar-fight-msg").innerHTML = `
        <div class="ar-res-title">${r.won ? "🏆 نصر!" : "💀 هزيمة"}</div>
        <div class="ar-res-pts" dir="ltr">${d >= 0 ? "+" : ""}${d}</div>
        <div class="ar-res-bars">
          <div><small>جيشك ${r.myHpLeftPct}%</small><div class="mb-bar"><i style="width:${r.myHpLeftPct}%"></i></div></div>
          <div><small>جيشه ${r.enemyHpLeftPct}%</small><div class="mb-bar enemy"><i style="width:${r.enemyHpLeftPct}%"></i></div></div>
        </div>
        ${r.promoted ? `<div class="rt-warn">🎉 صعدت إلى دوري ${(LEAGUE_LOOK[r.league] || {}).name || ""}!</div>` : ""}
        <small class="ar-tap">المس للمتابعة</small>`;
      try {
        window._audio?.playCombat?.("clash", { vol: 0.9 });
        setTimeout(() => window._audio?.playSound?.(r.won ? "victory" : "error"), 350);
      } catch { /* بلا صوت */ }
    };
    // نُبقي لحظة الالتحام ثانية ونصفًا على الأقل
    const wait = Math.max(0, 1500 - (Date.now() - (this._clashAt || 0)));
    setTimeout(paint, wait);
  }

  /** رسائل الخادم: arena_state · arena_result · arena_top */
  onMessage(msg) {
    switch (msg.type) {
      case "arena_state":
        this.state = msg.state || this.state;
        if (Array.isArray(msg.opponents)) this.opponents = msg.opponents;
        this.ui?._refreshQuickLinkDots?.();
        this.render();
        break;
      case "arena_top":
        this.top = { top: msg.top || [], myRank: msg.myRank || 0 };
        this.render();
        break;
      case "arena_result":
        this._busy = false;
        if (!msg.ok) {
          document.getElementById("ar-fight")?.remove();
          this.notify(`⚠️ ${REASONS[msg.reason] || "تعذّر"}`);
          this.render();
          break;
        }
        this._showResult(msg);
        break;
    }
  }
}

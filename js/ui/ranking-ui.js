/**
 * 🏆 ranking-ui.js — صفحة «المرتبة» بطابع ملك الصحراء
 *
 * لوحة داكنة بإطارات سداسية: الرقم، صورة اللاعب الحقيقية (أو صورته الرمزية)،
 * الاسم والمستوى، والقوة في آخر السطر. الأوائل الثلاثة بإطار ذهبي/فضي/برونزي.
 * كل البيانات من الخادم (/api/leaderboard) وكل سطر يفتح ملف اللاعب.
 */
import { formatNumber, formatCompact } from "../economy.js";
import { networkManager } from "../network-manager.js";
import { avatarMarkup, esc, openPlayerProfile } from "./player-profile.js";

const TABS = [
  { id: "all", label: "الأقوى" },
  { id: "weekly", label: "الأسبوع" },
  { id: "modes", label: "الأنماط" },
  { id: "honor", label: "الشرف" },
];

const MODE_BOARDS = [
  { id: "season", icon: "🏆", title: "موسم الحرب", sub: "أكثر نقاط هذا الموسم", unit: "نقطة" },
  { id: "horde", icon: "🌊", title: "الحشد", sub: "أعلى موجة", unit: "موجة" },
  { id: "cave", icon: "🕯️", title: "الكهف", sub: "أعمق طابق", unit: "طابق" },
  { id: "extraction", icon: "🪙", title: "الاستخراج", sub: "أكثر ذهب في جولة", unit: "ذهب" },
];

const compact = (n) => (typeof formatCompact === "function" ? formatCompact(n) : formatNumber(n));

const FRAMES = ["frame_gold", "frame_silver", "frame_bronze"];
const frameSrc = (rank) => `assets/images/ui/profile/${FRAMES[rank - 1] || "frame_iron"}.webp`;

function rowHtml(p, rank, { value, unit, myName }) {
  const isMe = p.username === myName;
  const tier = rank <= 3 ? ` rk-top rk-${rank}` : "";
  return `
    <button type="button" class="rk-row${tier}${isMe ? " rk-me" : ""}" data-user="${esc(p.username)}">
      <span class="rk-num">${rank}</span>
      <span class="rk-hex${rank <= 3 ? "" : " is-iron"}">${avatarMarkup(p, { cls: "rk-av" })}<img class="rk-frame" src="${frameSrc(rank)}" alt=""></span>
      <span class="rk-who">
        <span class="rk-name"><span data-no-tr>${esc(p.username)}</span>${isMe ? ` <em>أنت</em>` : ""}</span>
        <span class="rk-lvl">المستوى ${formatNumber(p.level || 1)}</span>
      </span>
      <span class="rk-val">
        <small>${unit}</small>
        <b>${compact(value)}</b>
      </span>
    </button>`;
}

function boardHtml({ title, sub, rows, empty, pinned = "", icon = "" }) {
  return `
    <section class="rk-board">
      <div class="rk-head">
        <div class="rk-title">${icon === "👑" ? `<img class="rk-title-img" src="assets/images/ui/profile/crown.webp" alt="">` : icon ? `<span class="rk-title-ic">${icon}</span>` : ""}${title}</div>
        ${sub ? `<div class="rk-sub">${sub}</div>` : ""}
      </div>
      <div class="rk-list">${rows || `<div class="rk-empty">${empty}</div>`}</div>
      ${pinned}
    </section>`;
}

const loadingHtml = `<div class="rk-empty">⏳ جاري التحميل...</div>`;

function fetchBoard(sort) {
  const q = sort ? `?sort=${encodeURIComponent(sort)}` : "";
  return networkManager.get(`/api/leaderboard${q}`, { timeout: 8000, retries: 1 });
}

export function installRankingUI(GameUI, profileOpts = {}) {
  GameUI.prototype.renderRanking = function () {
    const list = document.getElementById("ranking-list");
    if (!list) return;
    const ui = this;
    const mode = this._rankingMode || "all";
    const myName = this.world?.username || "";
    const token = (this._rankingToken = (this._rankingToken || 0) + 1);
    const stale = () => token !== ui._rankingToken;

    list.classList.add("rk-page");
    list.innerHTML = `
      <div class="rk-tabs" role="tablist">
        ${TABS.map((t) => `<button type="button" role="tab" class="rk-tab${t.id === mode ? " on" : ""}" data-mode="${t.id}">${t.label}</button>`).join("")}
      </div>
      <div class="rk-body">${loadingHtml}</div>`;
    const body = list.querySelector(".rk-body");

    if (!list._rkBound) {
      list._rkBound = true;
      list.addEventListener("click", (e) => {
        const tab = e.target.closest(".rk-tab");
        if (tab) { ui._rankingMode = tab.dataset.mode; ui.renderRanking(); return; }
        const row = e.target.closest("[data-user]");
        if (row?.dataset.user) openPlayerProfile(ui, row.dataset.user, profileOpts);
      });
    }

    if (mode === "honor") { renderHonor(ui, body); return; }

    if (mode === "modes") {
      Promise.all(MODE_BOARDS.map((b) => fetchBoard(b.id).catch(() => [])))
        .then((results) => {
          if (stale()) return;
          body.innerHTML = MODE_BOARDS.map((b, i) => {
            const rows = (results[i] || []).slice(0, 10)
              .map((p, r) => rowHtml(p, r + 1, { value: p.value, unit: b.unit, myName })).join("");
            return boardHtml({ title: b.title, icon: b.icon, sub: b.sub, rows, empty: "لا أحد بعد. ادخل هذا النمط وكن الأول!" });
          }).join("");
        });
      return;
    }

    const weekly = mode === "weekly";
    Promise.all([
      fetchBoard(weekly ? "weekly" : ""),
      !weekly && myName ? networkManager.get(`/api/profile/${encodeURIComponent(myName)}`, { timeout: 6000, retries: 0 }).catch(() => null) : null,
    ])
      .then(([players, me]) => {
        if (stale()) return;
        let list2 = Array.isArray(players) ? players : [];
        if (weekly) list2 = list2.filter((p) => p.weeklyKills > 0);
        const unit = weekly ? "قتلة" : "قوة";
        const valueOf = (p) => (weekly ? p.weeklyKills : (p.army_power ?? p.power ?? 0));
        const rows = list2.map((p, i) => rowHtml(p, i + 1, { value: valueOf(p), unit, myName })).join("");
        let pinned = "";
        if (!weekly && me && me.rank && !list2.some((p) => p.username === myName)) {
          pinned = `<div class="rk-pin-label">مرتبتك</div>${rowHtml(me, me.rank, { value: me.power, unit, myName })}`;
        }
        body.innerHTML = boardHtml({
          title: weekly ? "أبطال الأسبوع" : "ترتيب الأقوى",
          icon: weekly ? "🔥" : "👑",
          sub: weekly ? "أكثر القتلات هذا الأسبوع، ويُصفَّر كل أسبوع" : "أقوى قادة الصحراء حسب القوة",
          rows,
          empty: weekly ? "لا قتلات هذا الأسبوع بعد، كن الأول!" : "الترتيب يبدأ مع أول المقاتلين. ارفع قوتك لتكون في القمة!",
          pinned,
        });
      })
      .catch(() => {
        if (!stale()) body.innerHTML = `<div class="rk-empty rk-err">❌ فشل التحميل</div>`;
      });
  };

  // يبقى للتوافق مع من يناديها مباشرة
  GameUI.prototype._renderHonorBoard = function (list) { renderHonor(this, list); };
}

function renderHonor(ui, body) {
  const board = ui.world?._liveLeaderboard;
  if (!board || !board.updatedAt) {
    body.innerHTML = boardHtml({ title: "لوحة الشرف", icon: "🏅", sub: "تتحدّث كل دقيقة", rows: "", empty: "⏳ انتظر قليلًا حتى تصل أول تحديثة..." });
    return;
  }
  const entries = [
    { icon: "🪙", title: "أغنى تاجر", data: board.richestTrader, unit: "نقد" },
    { icon: "⚔️", title: "سفّاح قطّاع الطرق", data: board.banditSlayer, unit: "قوة" },
    { icon: "🏕️", title: "أكبر قبيلة", data: board.topAlliance, unit: "قوة قبلية" },
  ];
  const rows = entries.map((e) => {
    const name = e.data?.username || e.data?.name;
    const user = e.data?.username ? ` data-user="${esc(e.data.username)}"` : "";
    return `
      <div class="rk-row rk-honor"${user} role="${user ? "button" : "presentation"}">
        <span class="rk-num"><span class="rk-chip">${e.icon}</span></span>
        <span class="rk-who">
          <span class="rk-lvl">${e.title}</span>
          <span class="rk-name">${name ? `<span data-no-tr>${esc(name)}</span>` : "لا بيانات بعد"}</span>
        </span>
        <span class="rk-val"><small>${e.unit}</small><b>${compact(e.data?.value || 0)}</b></span>
      </div>`;
  }).join("");
  body.innerHTML = boardHtml({ title: "لوحة الشرف الحية", icon: "🏅", sub: "بين المتصلين الآن، تتحدّث كل دقيقة", rows, empty: "" });
}

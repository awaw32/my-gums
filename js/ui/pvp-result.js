// ═══════════════════════════════════════════════════════════════════
//  ⚔️ بطاقة نتيجة المعركة بين لاعبين (للمهاجم والمدافع)
//  الأرقام كلها من الخادم (server/logic/pvpOutcome.js): الجولات، ما بقي من كل
//  جيش، الجنود الساقطون، الضرر، النقد والذهب، وعقوبة القوة المؤقتة للخاسر.
//  battleStatsHtml يُستعمل أيضًا في تقرير البريد (js/ui/mailbox-ui.js).
// ═══════════════════════════════════════════════════════════════════

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n) => Math.floor(Math.abs(Number(n) || 0)).toLocaleString("en-US");
const signed = (n) => {
  const v = Math.floor(Number(n) || 0);
  return `<span dir="ltr">${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt(v)}</span>`;
};

/** صفوف الأرقام: الجنود، الضرر، الغنائم/الخسائر */
export function battleStatsHtml(r) {
  const rows = [];
  if (r.troops) {
    rows.push(["🪖 جنودك الذين سقطوا", `${fmt(r.myFallen)} من ${fmt(r.troops)}`, r.myFallen > 0 ? "bad" : ""]);
    rows.push(["💀 جنود الخصم الذين أسقطتهم", `${fmt(r.enemyFallen)} من ${fmt(r.troops)}`, r.enemyFallen > 0 ? "good" : ""]);
  }
  if (r.damageDealt || r.damageTaken) {
    rows.push(["🗡️ الضرر الذي أحدثته", fmt(r.damageDealt), ""]);
    rows.push(["🩸 الضرر الذي تلقيته", fmt(r.damageTaken), ""]);
  }
  rows.push([Number(r.cashDelta) >= 0 ? "💵 نقد غنمته" : "💵 نقد خسرته", signed(r.cashDelta), Number(r.cashDelta) > 0 ? "good" : Number(r.cashDelta) < 0 ? "bad" : ""]);
  if (r.goldDelta) rows.push([r.goldDelta > 0 ? "🪙 ذهب غنمته" : "🪙 ذهب خسرته", signed(r.goldDelta), r.goldDelta > 0 ? "good" : "bad"]);
  if (r.powerPenaltyPct) rows.push(["📉 قوة الجيش (تتعافى تدريجيًا)", `<span dir="ltr">−${fmt(r.powerPenaltyPct)}%</span>`, "bad"]);
  return `<div class="pvr-stats">${rows.map(([k, v, cls]) => `<div class="pvr-row ${cls}"><span>${k}</span><b>${v}</b></div>`).join("")}</div>`;
}

function titleHtml(r) {
  const n = `<span data-no-tr>${esc(r.opponent)}</span>`;
  if (r.side === "defense") return r.won ? `صددت هجوم ${n}` : `${n} هاجمك وانتصر`;
  return r.won ? `انتصرت على ${n}` : `هُزمت أمام ${n}`;
}

/**
 * يعرض البطاقة. الخاسر يعود لقريته (onReturn) بعد 10 ثوانٍ أو بالزر.
 * @param {{onReturn?: Function, onProfile?: Function}} opts
 */
export function showPvPResult(r, opts = {}) {
  if (typeof document === "undefined" || !r) return null;
  document.getElementById("pvr-overlay")?.remove();
  const me = Math.max(0, Math.min(100, r.myHpLeftPct || 0));
  const en = Math.max(0, Math.min(100, r.enemyHpLeftPct || 0));
  const el = document.createElement("div");
  el.id = "pvr-overlay";
  el.className = `pvr-overlay ${r.won ? "won" : "lost"}`;
  el.innerHTML = `
    <div class="pvr-card" role="dialog" aria-label="نتيجة المعركة">
      <div class="pvr-banner">${r.won ? "🏆 نصر" : "💀 هزيمة"}</div>
      <div class="pvr-title">${titleHtml(r)}</div>
      <div class="pvr-sub">${r.side === "defense" ? "أنت المدافع" : "أنت المهاجم"} · ⏱️ ${fmt(r.rounds)} جولة${r.ambush ? " · 🌿 كمين" : ""}</div>
      <div class="pvr-sides">
        <div class="pvr-side"><b>أنت</b><span>⚔️ ${fmt(r.myPower)}</span>
          <div class="pvr-bar"><i style="width:${me}%"></i></div><small>بقي ${me}% من جيشك</small></div>
        <div class="pvr-vs">VS</div>
        <div class="pvr-side"><b data-no-tr>${esc(r.opponent)}</b><span>⚔️ ${fmt(r.enemyPower)}</span>
          <div class="pvr-bar enemy"><i style="width:${en}%"></i></div><small>بقي ${en}% من جيشه</small></div>
      </div>
      ${battleStatsHtml(r)}
      ${r.won ? "" : `<div class="pvr-note">🛡️ أنت محمي من الهجوم 30 ثانية. التقرير محفوظ في بريدك.</div>`}
      <div class="pvr-acts">
        ${r.won
          ? `<button type="button" class="pvr-btn gold" data-act="close">⚔️ متابعة</button>`
          : `<button type="button" class="pvr-btn red" data-act="return">🏠 العودة للقرية (<span class="pvr-cd">10</span>)</button>`}
        ${opts.onProfile ? `<button type="button" class="pvr-btn" data-act="profile">👤 ملف الخصم</button>` : ""}
      </div>
    </div>`;
  document.body.appendChild(el);
  let timer = null;
  const close = (ret) => {
    if (timer) clearInterval(timer);
    el.remove();
    if (ret) opts.onReturn?.();
  };
  if (!r.won) {
    let left = 10;
    timer = setInterval(() => {
      left--;
      const cd = el.querySelector(".pvr-cd");
      if (cd) cd.textContent = String(left);
      if (left <= 0) close(true);
    }, 1000);
  }
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "close") close(false);
    else if (b.dataset.act === "return") close(true);
    else if (b.dataset.act === "profile") { close(!r.won); opts.onProfile?.(r.opponent); }
  });
  return el;
}

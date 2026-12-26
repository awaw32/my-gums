/**
 * 🎴 شاشة «اختر قوتك» (الحشد والكهف): ثلاث بطاقات، وشارات القوى المختارة تحت بطاقة النمط.
 * النمط يستدعي openPowerPick عند نهاية الموجة/الطابق، وtickPowerPick كل إطار وهي مفتوحة.
 * القوى نفسها وأثرها في js/modes/run-powers.js.
 */
import { rollOffer, takePower, defaultPick, cardOf, RUN_POWERS } from "../modes/run-powers.js";
import { applyInstant } from "../modes/run-power-effects.js";
import { currentUlt } from "../combat/weapon-ult.js";
import { syncVitals } from "../vitals.js";
import { haptic } from "./juice.js";
import { escapeHtml } from "../dom-utils.js";

/** الشاشة تنتظر لحظة بعد آخر قتلة، فلا تغطي لافتة سلسلة القتل */
export const PICK_DELAY_S = 0.9;
/** من لم يختر في الحشد الفردي والكهف خلال هذه المدة تُختار له بطاقة */
export const PICK_SECONDS = 25;
/** لمسات القتال الأخيرة لا تختار بطاقة ظهرت للتو تحت الإصبع */
const TAP_GUARD_MS = 450;

const hasDom = () => typeof document !== "undefined" && !!document.body;
const stars = (n, max) => `${"★".repeat(n)}<i>${"★".repeat(max - n)}</i>`;

/**
 * @param {object} mode النمط (له world وpowers)
 * @param {{title:string, seconds?:number, onDone?:(card)=>void}} o
 * @returns {boolean} هل فُتحت البطاقات
 */
export function openPowerPick(mode, { title, seconds = PICK_SECONDS, onDone } = {}) {
  const run = mode?.powers;
  if (!run) return false;
  const w = mode.world;
  run.offer = rollOffer(w, run, { ult: !!currentUlt(w) });
  if (!run.offer.length) { run.offer = null; return false; }
  run.title = title || "";
  run.left = run.total = Math.max(1, seconds);
  run.onDone = onDone || null;
  if (hasDom()) document.querySelector("#mode-hud .mh-banner")?.classList.add("hidden");
  render(mode);
  return true;
}

/** true ما دامت البطاقات مفتوحة. ينتهي الوقت فتُختار بطاقة */
export function tickPowerPick(mode, dt) {
  const run = mode?.powers;
  if (!run?.offer) return false;
  run.left -= dt;
  if (run.left <= 0) { choosePower(mode, defaultPick(run)); return false; }
  if (hasDom()) {
    const bar = document.querySelector("#power-pick .rpw-time i");
    if (bar) bar.style.transform = `scaleX(${Math.max(0, run.left / run.total).toFixed(3)})`;
  }
  return true;
}

export function choosePower(mode, index) {
  const run = mode?.powers;
  const w = mode?.world;
  if (!run?.offer?.[index]) return null;
  const card = cardOf(w, run, run.offer[index]);
  const id = takePower(run, index);
  if (RUN_POWERS[id].instant) applyInstant(w, id);
  if (w.leader?.maxHp) syncVitals(w); // قلب الجمل وراية القبيلة: الدم يزيد الآن
  const done = run.onDone;
  run.onDone = null;
  hideCards(index);
  renderBadges(mode);
  if (w.leader) w.worldFx?.push({ x: w.leader.x, y: w.leader.y - 44, text: `${card.name} ${"★".repeat(card.instant || card.epic ? 0 : card.rank)}`, color: "#ffd75a", life: 1.6, maxLife: 1.6, size: 18 });
  done?.(card);
  return card;
}

export function rerollPowers(mode) {
  const run = mode?.powers;
  if (!run?.offer || !(run.rerolls > 0)) return false;
  run.rerolls--;
  run.offer = rollOffer(mode.world, run, { ult: !!currentUlt(mode.world) });
  render(mode);
  return true;
}

/** نهاية الجولة أو الخروج: لا تبقى البطاقات فوق شاشة أخرى */
export function closePowerPick(mode) {
  if (mode?.powers) { mode.powers.offer = null; mode.powers.onDone = null; }
  if (hasDom()) document.getElementById("power-pick")?.remove();
}

/** قوى الجولة لشاشة النتيجة */
export function powerSummary(mode) {
  const run = mode?.powers;
  if (!run) return [];
  return Object.keys(run.ranks).map((id) => {
    const p = RUN_POWERS[id];
    const val = (x) => (typeof x === "function" ? x(mode.world) : x);
    return { id, name: val(p.name), icon: val(p.icon), rank: run.ranks[id], max: p.vals.length, epic: !!p.epic };
  });
}

// ───────────────────────────── الرسم ─────────────────────────────

function render(mode) {
  if (!hasDom()) return;
  const { world: w, powers: run } = mode;
  document.getElementById("power-pick")?.remove();
  const el = document.createElement("div");
  el.id = "power-pick";
  el.className = `power-pick rpw-${mode.modeName}`;
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "اختر قوتك");
  const cards = run.offer.map((id, i) => {
    const c = cardOf(w, run, id);
    const tag = c.epic ? "نادرة" : c.instant ? "فورية" : c.upgrade ? "ترقية" : "جديدة";
    return `<button type="button" class="rpw-card k-${c.kind} r${c.rank}${c.epic ? " epic" : ""}${c.upgrade ? " up" : ""}" data-i="${i}" style="--d:${i * 70}ms">
      <span class="rpw-tag">${tag}</span>
      <span class="rpw-art"><img src="${escapeHtml(c.icon)}" alt="" draggable="false"></span>
      <b class="rpw-name">${escapeHtml(c.name)}</b>
      <span class="rpw-stars">${c.epic || c.instant ? "" : stars(c.rank, c.max)}</span>
      <span class="rpw-text">${escapeHtml(c.text)}</span>
    </button>`;
  }).join("");
  el.innerHTML = `
    <div class="rpw-box">
      <div class="rpw-ribbon"><span>اختر قوتك</span></div>
      <div class="rpw-sub">${escapeHtml(run.title)}</div>
      <div class="rpw-hint">تبقى معك حتى نهاية الجولة</div>
      <div class="rpw-cards">${cards}</div>
      <div class="rpw-foot">
        <span class="rpw-time"><i></i></span>
        <button type="button" class="rpw-reroll" ${run.rerolls > 0 ? "" : "disabled"}><img src="assets/images/ui/icons/dice.webp" alt="">بدّل البطاقات <b>${run.rerolls}</b></button>
      </div>
    </div>`;
  const openedAt = Date.now();
  el.addEventListener("click", (e) => {
    if (Date.now() - openedAt < TAP_GUARD_MS) return;
    const card = e.target.closest(".rpw-card");
    if (card) {
      globalThis.window?._audio?.playSound?.("levelup");
      haptic(25);
      choosePower(mode, Number(card.dataset.i));
    } else if (e.target.closest(".rpw-reroll")) rerollPowers(mode);
  });
  document.body.appendChild(el);
}

/** البطاقة المختارة تكبر والباقيتان تخفتان ثم تختفي الشاشة */
function hideCards(index) {
  if (!hasDom()) return;
  const el = document.getElementById("power-pick");
  if (!el) return;
  el.removeAttribute("id"); // قد تُفتح شاشة جديدة قبل نهاية الحركة
  el.classList.add("closing");
  el.querySelector(`.rpw-card[data-i="${index}"]`)?.classList.add("taken");
  setTimeout(() => el.remove(), 320);
}

/** شارات القوى المختارة تحت بطاقة النمط: صورة ونجومها */
function renderBadges(mode) {
  if (!hasDom()) return;
  const hud = document.getElementById("mode-hud");
  if (!hud) return;
  let box = hud.querySelector(".mh-powers");
  if (!box) {
    box = document.createElement("div");
    box.className = "mh-powers";
    hud.appendChild(box);
  }
  box.innerHTML = powerSummary(mode).map((p) => `<span class="mh-power${p.epic ? " epic" : ""}${p.id === "genie" && mode.powers.genieUsed ? " used" : ""}" title="${escapeHtml(p.name)}"><img src="${escapeHtml(p.icon)}" alt="${escapeHtml(p.name)}">${p.epic ? "" : `<b>${"★".repeat(p.rank)}</b>`}</span>`).join("");
}

export { renderBadges as refreshPowerBadges };

/**
 * 📲 تثبيت اللعبة كتطبيق (PWA) على الشاشة الرئيسية.
 *
 * - أندرويد/كروم: نلتقط حدث `beforeinstallprompt` (يُلتقط مبكرًا في index.html
 *   داخل window.__dkInstallPrompt لأن الحدث قد يسبق تحميل هذه الوحدة) ونعرض
 *   نافذة التثبيت الأصلية عند ضغط اللاعب على زر «تثبيت».
 * - آيفون/سفاري: لا يوجد حدث تثبيت، فنعرض خطوات «مشاركة ← إضافة إلى الشاشة الرئيسية».
 * - بعد التثبيت أو داخل التطبيق المثبّت (standalone) لا يظهر أي شيء.
 */

const DISMISS_KEY = "dk_install_dismissed_at";
const DISMISS_DAYS = 7;
const BANNER_DELAY_MS = 45_000;

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    window.navigator.standalone === true
  );
}

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iphone|ipad|ipod/i.test(ua) || (ua.includes("Macintosh") && navigator.maxTouchPoints > 1);
}

/** هل يمكن عرض نافذة التثبيت الأصلية الآن؟ */
export function canPromptInstall() {
  return typeof window !== "undefined" && !!window.__dkInstallPrompt;
}

/** هل نعرض للاعب خيار التثبيت (زر أو خطوات)؟ */
export function shouldOfferInstall() {
  return !isStandalone();
}

function recentlyDismissed() {
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return t > 0 && Date.now() - t < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

function markDismissed() {
  try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* تخزين ممتلئ */ }
}

function closeSheet() {
  document.getElementById("dk-install-sheet")?.remove();
}

function showSheet(html) {
  closeSheet();
  const el = document.createElement("div");
  el.id = "dk-install-sheet";
  el.className = "dk-install-sheet";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "تثبيت اللعبة");
  el.innerHTML = `<div class="dk-install-card">
      <img class="dk-install-icon" src="assets/images/icons/icon-192.png" alt="" width="56" height="56">
      ${html}
    </div>`;
  el.addEventListener("click", (e) => {
    if (e.target === el || e.target.closest("[data-install-close]")) {
      markDismissed();
      closeSheet();
    }
  });
  document.body.appendChild(el);
  return el;
}

/** يعرض خطوات التثبيت اليدوية (آيفون، أو متصفح لا يدعم نافذة التثبيت). */
export function showInstallHelp() {
  const steps = isIOS()
    ? `<li>اضغط زر <b>المشاركة</b> <span aria-hidden="true">⬆️</span> أسفل سفاري.</li>
       <li>اختر <b>«إضافة إلى الشاشة الرئيسية»</b>.</li>
       <li>اضغط <b>«إضافة»</b> — ستظهر أيقونة التاج مع تطبيقاتك.</li>`
    : `<li>افتح قائمة المتصفح <b>⋮</b> أعلى الشاشة.</li>
       <li>اختر <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b>.</li>
       <li>أكّد — ستظهر أيقونة التاج مع تطبيقاتك وتفتح اللعبة بملء الشاشة.</li>`;
  showSheet(`
    <div class="dk-install-title">ثبّت «ملك الصحراء» كتطبيق</div>
    <ol class="dk-install-steps">${steps}</ol>
    <div class="dk-install-actions">
      <button type="button" class="dk-install-btn" data-install-close>حسنًا</button>
    </div>`);
}

/**
 * يبدأ التثبيت: النافذة الأصلية إن توفرت، وإلا الخطوات اليدوية.
 * @returns {Promise<"accepted"|"dismissed"|"help"|"installed">}
 */
export async function promptInstall() {
  if (isStandalone()) return "installed";
  const evt = typeof window !== "undefined" ? window.__dkInstallPrompt : null;
  if (!evt) {
    showInstallHelp();
    return "help";
  }
  closeSheet();
  window.__dkInstallPrompt = null; // الحدث يُستخدم مرة واحدة فقط
  try {
    await evt.prompt();
    const choice = await evt.userChoice;
    if (choice?.outcome !== "accepted") markDismissed();
    return choice?.outcome === "accepted" ? "accepted" : "dismissed";
  } catch {
    showInstallHelp();
    return "help";
  }
}

/** شريط دعوة لطيف يظهر مرة بعد دقيقة لعب تقريبًا، ويُخفى أسبوعًا عند الرفض. */
function showInviteBanner() {
  // لا نُعترض على مشهد قصة أو تدريب أو مكافأة يومية (تجنب تداخل نوافذ)
  if (document.getElementById("story-overlay") || document.getElementById("tutorial-overlay") || document.querySelector(".daily-reward-overlay, .daily-reward-dialog")) {
    setTimeout(showInviteBanner, 15000);
    return;
  }
  if (!shouldOfferInstall() || recentlyDismissed() || document.getElementById("dk-install-sheet")) return;
  // على أندرويد لا ندعو إلا إذا كان المتصفح جاهزًا للتثبيت فعلًا
  if (!isIOS() && !canPromptInstall()) return;
  const el = showSheet(`
    <div class="dk-install-title">العب «ملك الصحراء» كتطبيق</div>
    <div class="dk-install-text">أيقونة على شاشتك الرئيسية، ملء الشاشة بلا شريط المتصفح، وفتح أسرع.</div>
    <div class="dk-install-actions">
      <button type="button" class="dk-install-btn" id="dk-install-go">📲 تثبيت</button>
      <button type="button" class="dk-install-btn secondary" data-install-close>لاحقًا</button>
    </div>`);
  el.querySelector("#dk-install-go")?.addEventListener("click", () => { promptInstall(); });
}

let _inited = false;
export function initPwaInstall() {
  if (_inited || typeof window === "undefined") return;
  _inited = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    window.__dkInstallPrompt = e;
  });
  window.addEventListener("appinstalled", () => {
    window.__dkInstallPrompt = null;
    closeSheet();
  });
  if (shouldOfferInstall()) setTimeout(showInviteBanner, BANNER_DELAY_MS);
}

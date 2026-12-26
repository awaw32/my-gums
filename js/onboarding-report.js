// 🚪 بلاغ خطوات البداية التي لا يراها الخادم (القصة، معركة أول مبنى) ليعرف صاحب
// اللعبة أين يتوقف الجدد. بلا مكافأة ولا أي بيانات غير اسم الخطوة، ومرة واحدة لكل
// حساب على الجهاز. الخادم: server/logic/onboarding.js

const SEEN_KEY = "dk_login_seen";

function once(key) {
  try {
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, "1");
    return true;
  } catch { return false; }
}

/** @param {"story"|"raid_open"|"raid_won"} step */
export function reportOnboarding(step) {
  const world = typeof window !== "undefined" ? window._world : null;
  if (!world?._sendWS || !once(`dk_ob_${step}_${world.username || ""}`)) return;
  world._sendWS({ type: "onboard_step", step });
}

/** جهاز جديد رأى شاشة الدخول: عدّاد مجهول، مرة لكل جهاز */
export function reportLoginSeen() {
  if (!once(SEEN_KEY)) return;
  try { fetch("/api/onboard/open", { method: "POST", keepalive: true }).catch(() => {}); } catch { /* اختياري */ }
}

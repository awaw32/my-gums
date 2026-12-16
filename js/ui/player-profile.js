/**
 * 👤 player-profile.js — ملف القائد (لي ولغيري) + صورة البروفايل
 *
 * - رأس كبير بصورة اللاعب (أو صورته الرمزية فوق مشهد صحراوي)، الاسم، شارة
 *   المستوى، اللقب، القبيلة، والنبذة.
 * - شريط أرقام بدل «المتابعين»: القوة · المرتبة · القتلات.
 * - «المجد»: الإنجازات المفتوحة، ثم «سجل القائد»: كل معلوماته.
 * - صاحب الملف يعدّل صورته (رفع/إزالة)، صورته الرمزية، جنسه، ونبذته.
 *
 * البيانات العامة من الخادم (GET /api/profile/:name) فيراها الجميع بنفس الشكل.
 * الصورة تُقص وتُصغّر هنا إلى 256×256 ويعيد الخادم فحصها (playerProfile.js).
 */
import { formatNumber, formatCompact } from "../economy.js";
import { networkManager } from "../network-manager.js";
import { avatarArtSrc } from "./art-icons.js";

// مطابقة لـ AVATAR_EMOJIS في server/logic/playerProfile.js (اختبار تطابق)
export const AVATAR_OPTIONS = {
  male: ["🧙", "🧔", "🤴", "🥷", "⚔️", "🛡️", "🐪", "🦅"],
  female: ["🧕", "👸", "🧙‍♀️", "🏹", "✨", "👑", "🌙", "💎"],
};
export const BIO_MAX = 60;
const AVATAR_SIZE = 512; // الرأس يعرض الصورة بعرض الشاشة، فـ256 كانت تظهر مبكسلة
const PROFILE_STORAGE_KEY = "dk_player_profile_v1";

/* ───────────── أدوات ───────────── */

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c] || c));
}

/** رقم الهوية للعرض: 8 أرقام فقط مقسومة للقراءة (4821 7730) — يعطيه الخادم */
export function playerDisplayId(pid) {
  const d = String(Number(pid) || "");
  return /^\d{8}$/.test(d) ? `${d.slice(0, 4)} ${d.slice(4)}` : "";
}

const ART = "assets/images/ui/profile/";
export const PROFILE_ART = {
  avatarMale: ART + "avatar_male.webp",
  avatarFemale: ART + "avatar_female.webp",
  medal: ART + "medal.webp",
  laurel: ART + "laurel.webp",
  crescent: ART + "crescent.webp",
  hero: ART + "profile_hero.webp",
};

/** أيقونة صغيرة لزر الجنس من رسومات الصور الرمزية */
function genderIcon(g) {
  const src = avatarArtSrc(g === "female" ? "🧕" : "🧔");
  return src ? `<img class="pp-g-ico" src="${src}" alt="" draggable="false">` : (g === "female" ? "🧕" : "🧔");
}

/** صورة افتراضية لمن لم يرفع صورة ولم يختر رمزًا: محارب بدوي أو امرأة بحجاب */
export function defaultAvatarSrc(gender) {
  return gender === "female" ? PROFILE_ART.avatarFemale : PROFILE_ART.avatarMale;
}

function apiBase() {
  return networkManager?.apiBase || "";
}

export function avatarUrl(username, avatarV) {
  if (!avatarV || !username) return "";
  return `${apiBase()}/api/avatar/${encodeURIComponent(username)}?v=${encodeURIComponent(avatarV)}`;
}

/**
 * دائرة/إطار أفاتار موحّد: صورة اللاعب إن رفعها، وإلا صورته الرمزية.
 * @param {{username?:string, avatarV?:number, avatarEmoji?:string}} p
 */
export function avatarMarkup(p, { cls = "pp-av", fallback = "" } = {}) {
  const url = avatarUrl(p?.username, p?.avatarV);
  // بلا صورة ولا رمز مختار: صورة بدوي/بدوية افتراضية مرسومة بطابع اللعبة
  if (!url && !p?.avatarEmoji && !fallback) {
    return `<span class="${cls} has-photo is-default"><img src="${defaultAvatarSrc(p?.gender)}" alt="" loading="lazy"></span>`;
  }
  const emoji = esc(p?.avatarEmoji || fallback);
  // 🎨 الرمز المختار له رسمة بطابع اللعبة (لوحة 16 ديسمبر) بدل الإيموجي
  const art = avatarArtSrc(p?.avatarEmoji || fallback);
  if (!url && art) {
    return `<span class="${cls} has-photo is-art"><img src="${art}" alt="${emoji}" loading="lazy" decoding="async"></span>`;
  }
  if (url) {
    return `<span class="${cls} has-photo"><img src="${esc(url)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.remove('has-photo');this.replaceWith(document.createTextNode('${emoji}'))"></span>`;
  }
  return `<span class="${cls}">${emoji}</span>`;
}

/* ───────────── حالة ملفي (مخبأة محليًا + من الخادم) ───────────── */

let myCache = null; // آخر ملف عام لي من الخادم

export function getLocalPrefs() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw);
      const gender = p.gender === "female" ? "female" : "male";
      const all = [...AVATAR_OPTIONS.male, ...AVATAR_OPTIONS.female];
      return {
        gender,
        avatar: all.includes(p.avatar) ? p.avatar : AVATAR_OPTIONS[gender][0],
        avatarV: Number(p.avatarV) || 0,
        bio: typeof p.bio === "string" ? p.bio.slice(0, 200) : "",
      };
    }
  } catch { /* تجاهل */ }
  return { gender: "male", avatar: "🧙", avatarV: 0, bio: "" };
}

function saveLocalPrefs(prefs) {
  try { localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(prefs)); } catch { /* تجاهل */ }
  paintTopAvatar();
}

function myName(ui) {
  return ui?.world?.username || localStorage.getItem("player_username") || "";
}

/** يرسم دائرة الأفاتار في الشريط العلوي (صورة أو رمز) */
export function paintTopAvatar() {
  const el = document.getElementById("top-avatar");
  if (!el) return;
  const prefs = getLocalPrefs();
  const name = el.dataset.username || "";
  const url = avatarUrl(name, prefs.avatarV);
  const key = url || prefs.avatar;
  if (el.dataset.painted === key) return;
  el.dataset.painted = key;
  if (url) {
    el.classList.add("has-photo");
    el.innerHTML = `<img src="${esc(url)}" alt="">`;
  } else if (avatarArtSrc(prefs.avatar)) {
    el.classList.add("has-photo");
    el.innerHTML = `<img src="${avatarArtSrc(prefs.avatar)}" alt="">`;
  } else {
    el.classList.remove("has-photo");
    el.textContent = prefs.avatar;
  }
}

/** يجلب ملفي من الخادم مرة عند الإقلاع ليتطابق الجهاز مع ما يراه الآخرون */
async function syncMyProfile(ui) {
  const name = myName(ui);
  if (!name) return;
  try {
    const prof = await networkManager.get(`/api/profile/${encodeURIComponent(name)}`, { timeout: 6000, retries: 1 });
    myCache = prof;
    const local = getLocalPrefs();
    const next = {
      gender: prof.gender || local.gender,
      avatar: prof.avatarEmoji || local.avatar,
      avatarV: Number(prof.avatarV) || 0,
      bio: prof.bio ?? local.bio,
    };
    saveLocalPrefs(next);
    // اختيارات قديمة محفوظة على الجهاز فقط → ارفعها للخادم مرة
    if (!prof.avatarEmoji && local.avatar) {
      networkManager.post(`/api/players/${encodeURIComponent(name)}/profile`, { avatarEmoji: local.avatar, gender: local.gender }, { retries: 0 }).catch(() => {});
    }
  } catch { /* بلا شبكة: نبقى على المخبأ المحلي */ }
}

export function mountAvatarProfile(ui, opts = {}) {
  const el = document.getElementById("top-avatar");
  if (!el) return;
  const name = myName(ui);
  if (name && el.dataset.username !== name) {
    el.dataset.username = name;
    el.dataset.painted = "";
    syncMyProfile(ui);
  }
  paintTopAvatar();
  if (el.dataset.profileBound === "1") return;
  el.dataset.profileBound = "1";
  el.title = "ملف القائد";
  el.setAttribute("role", "button");
  el.setAttribute("tabindex", "0");
  const open = () => openPlayerProfile(ui, myName(ui), opts);
  el.addEventListener("click", open);
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); }
  });
}

/* ───────────── نافذة الملف ───────────── */

export function closeProfileModal() {
  document.getElementById("pp-overlay")?.remove();
  document.getElementById("pp-edit")?.remove();
}

function achievementDefs(ui) {
  const all = ui?.achievements?.getAll ? ui.achievements.getAll() : [];
  return all;
}

/** ملفي: نكمل ما يعرفه الجهاز (أحدث من الخادم) فوق ما يرجعه الخادم */
function mergeSelf(ui, server) {
  const eco = ui?.economy;
  const prefs = getLocalPrefs();
  const defs = achievementDefs(ui);
  const done = defs.filter((a) => a.completed).map((a) => a.id);
  return {
    ...(server || {}),
    username: myName(ui),
    level: eco?.level ?? server?.level ?? 1,
    power: Math.floor(eco?.totalPower || server?.power || 0),
    kills: Math.max(Number(eco?.kills) || 0, Number(server?.kills) || 0),
    brWins: Math.max(Number(ui?.world?.brWins) || 0, Number(server?.brWins) || 0),
    prestige: ui?.prestige?.level ?? server?.prestige ?? 0,
    alliance: ui?.allianceManager?.myAlliance?.name || server?.alliance || "",
    achievements: done.length ? done : (server?.achievements || []),
    avatarV: prefs.avatarV,
    avatarEmoji: prefs.avatar,
    gender: prefs.gender,
    bio: prefs.bio,
    online: true,
    pid: server?.pid || ui?.world?.myPid || 0,
    village: ui?.village?.currentVillage?.name || "",
    xp: Math.floor(eco?.xp || 0),
    nextXp: Math.max(1, Math.floor(eco?.nextLevelXp || 100)),
  };
}

function lastSeenText(ts) {
  if (!ts) return "";
  const mins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (mins < 60) return `آخر ظهور قبل ${mins} دقيقة`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `آخر ظهور قبل ${hours} ساعة`;
  return `آخر ظهور قبل ${Math.floor(hours / 24)} يوم`;
}

function friendBtn(p) {
  if (p.relation === "friend") return `<span class="pp-edit-btn pp-friend is-on">✓ صديقك</span>`;
  if (p.relation === "outgoing") return `<span class="pp-edit-btn pp-friend">⏳ أُرسل الطلب</span>`;
  if (p.relation === "incoming") return `<button type="button" class="pp-edit-btn pp-friend" data-act="friend-accept">✓ اقبل صداقته</button>`;
  if (p.relation === "none") return `<button type="button" class="pp-edit-btn pp-friend" data-act="friend-add">➕ أضف صديقًا</button>`;
  return "";
}

/** 🚩 زر الإبلاغ عن صورة مسيئة (في ملف غيري فقط، حين يرفع صورة) — يحتاج ضغطتين للتأكيد */
function reportBtn(p) {
  if (p.reported) return `<div class="pp-report-row"><span class="pp-report is-done">✅ وصل بلاغك، سيراجع فريق اللعبة الصورة</span></div>`;
  const label = p.reportArmed ? "اضغط مرة أخرى لتأكيد البلاغ" : "إبلاغ عن صورة مسيئة";
  return `<div class="pp-report-row"><button type="button" class="pp-report${p.reportArmed ? " is-armed" : ""}" data-act="report">⚠️ ${label}</button></div>`;
}

const REPORT_ERRORS = {
  rate_limited: "أرسلت بلاغات كثيرة، حاول بعد قليل",
  auth_required: "سجّل الدخول أولًا لترسل بلاغًا",
  no_photo: "هذه الصورة لم تعد موجودة",
};

function renderProfile(ui, p, { isSelf, loading, powerHtml }) {
  const defs = achievementDefs(ui);
  const doneSet = new Set(p.achievements || []);
  const unlocked = defs.filter((a) => doneSet.has(a.id));
  const total = defs.length || unlocked.length;
  const pct = total ? Math.round((unlocked.length / total) * 100) : 0;
  const photo = avatarUrl(p.username, p.avatarV);
  const heroArt = avatarArtSrc(p.avatarEmoji);
  const emoji = heroArt
    ? `<img class="pp-hero-default" src="${heroArt}" alt="">`
    : p.avatarEmoji ? esc(p.avatarEmoji) : `<img class="pp-hero-default" src="${defaultAvatarSrc(p.gender)}" alt="">`;

  const badges = unlocked.length
    ? unlocked.slice(-12).reverse().map((a) => `
        <div class="pp-badge" title="${esc(a.desc || a.title)}">
          <span class="pp-badge-ico" style="background-image:url('${PROFILE_ART.medal}')">${a.icon || "🏆"}</span>
          <span class="pp-badge-txt">${esc(a.title)}</span>
        </div>`).join("")
    : `<div class="pp-empty">${isSelf ? "لا إنجازات بعد، أول نصر في الصحراء ينتظرك!" : "لم يفتح إنجازات بعد"}</div>`;

  const info = [
    ["🏕️", "القرية", p.village || (p.villages ? `${formatNumber(p.villages)} قرى مكتملة` : "")],
    ["📖", "فصل القصة", p.chapter ? formatNumber(p.chapter) : ""],
    ["🛡️", "القبيلة", p.alliance || "بدون قبيلة"],
    ["✨", "إعادة الميلاد", formatNumber(p.prestige || 0)],
    ["👑", "انتصارات المعركة الملكية", formatNumber(p.brWins || 0)],
    ["🌴", "الواحات", formatNumber(p.oases || 0)],
    ["🏆", "نقاط موسم الحرب", formatNumber(p.seasonPoints || 0)],
    ["🌊", "الحشد: أعلى موجة", formatNumber(p.modeBests?.horde || 0)],
    ["🕯️", "الكهف: أعمق طابق", formatNumber(p.modeBests?.cave || 0)],
    ["🪙", "الاستخراج: أفضل جولة", formatCompact(p.modeBests?.extraction || 0)],
  ].filter(([, , v]) => v !== "")
    .map(([ico, label, val]) => `
      <div class="pp-info-row"><span class="pp-info-ico">${ico}</span><span class="pp-info-lbl">${label}</span><b class="pp-info-val">${esc(val)}</b></div>`)
    .join("");

  const title = p.title
    ? `<span class="pp-title" style="--t:${esc(p.title.color || "#f1c40f")}">${esc(p.title.icon || "👑")} ${esc(p.title.name)}</span>`
    : "";
  const status = p.online
    ? `<span class="pp-online">● متصل الآن</span>`
    : (p.lastActive ? `<span class="pp-offline">${esc(lastSeenText(p.lastActive))}</span>` : "");
  const xpBar = isSelf && p.nextXp
    ? `<div class="pp-xp"><div class="pp-xp-bar"><i style="width:${Math.min(100, Math.round((p.xp / p.nextXp) * 100))}%"></i></div><span dir="ltr">${formatNumber(p.xp)} / ${formatNumber(p.nextXp)} XP</span></div>`
    : "";

  return `
    <div class="pp-sheet" role="dialog" aria-modal="true" aria-label="ملف القائد">
      <header class="pp-hero${photo ? " has-photo" : ""}">
        ${photo
          ? `<img class="pp-hero-img" src="${esc(photo)}" alt="">`
          : `<div class="pp-hero-art" style="background-image:url('${PROFILE_ART.hero}')"><span class="pp-hero-laurel" style="background-image:url('${PROFILE_ART.laurel}')"><span class="pp-hero-emoji">${emoji}</span></span></div>`}
        <div class="pp-hero-shade"></div>
        <div class="pp-topbar">
          <button type="button" class="pp-icon-btn" data-act="close" aria-label="إغلاق">✕</button>
          <span class="pp-brand">ملك الصحراء</span>
          <button type="button" class="pp-icon-btn" data-act="copy" aria-label="نسخ رقم الهوية">📋</button>
        </div>
        <div class="pp-hero-info">
          <div class="pp-name-row">
            <h2 class="pp-name" data-no-tr>${esc(p.username)}</h2>
            <span class="pp-lvl" title="المستوى"><small>Lv</small>${formatNumber(p.level || 1)}</span>
          </div>
          <div class="pp-sub">
            ${title}
            ${p.pid ? `<button type="button" class="pp-id" data-act="copy" dir="ltr" title="نسخ رقم الهوية">ID ${playerDisplayId(p.pid)}</button>` : ""}
            ${status}
          </div>
          ${p.bio ? `<p class="pp-bio" data-no-tr>${esc(p.bio)}</p>` : ""}
          ${xpBar}
        </div>
      </header>

      <section class="pp-statbar">
        <div class="pp-stat"><b>${formatCompact(p.power || 0)}</b><span>القوة</span></div>
        <div class="pp-stat"><b>${p.rank ? `#${formatNumber(p.rank)}` : "—"}</b><span>المرتبة</span></div>
        <div class="pp-stat"><b>${formatCompact(p.kills || 0)}</b><span>القتلات</span></div>
        ${isSelf ? `<button type="button" class="pp-edit-btn" data-act="edit">✎ تعديل ملفي</button>` : friendBtn(p)}
      </section>
      ${loading ? `<div class="pp-loading">⏳ جاري التحميل...</div>` : ""}
      ${!isSelf && photo ? reportBtn(p) : ""}

      <section class="pp-card pp-glory">
        <div class="pp-card-head">
          <span class="pp-card-title"><img class="pp-title-ic" src="${PROFILE_ART.crescent}" alt="">المجد</span>
          <span class="pp-card-count">${unlocked.length} / ${total} إنجاز</span>
        </div>
        <div class="pp-progress"><i style="width:${pct}%"></i></div>
        <div class="pp-badges">${badges}</div>
        ${isSelf ? `<button type="button" class="pp-link" data-act="all-ach">عرض كل الإنجازات ←</button>` : ""}
      </section>

      <section class="pp-card">
        <div class="pp-card-head"><span class="pp-card-title">سجل القائد</span></div>
        <div class="pp-info">${info}</div>
      </section>

      ${isSelf && powerHtml ? `<section class="pp-card pp-power">${powerHtml}</section>` : ""}
    </div>`;
}

/**
 * يفتح ملف أي لاعب. ملفي يُرسم فورًا من بيانات الجهاز ثم يكتمل من الخادم.
 * @param {object} ui
 * @param {string} username
 * @param {{powerHtml?:(ui)=>string, onBeforeOpen?:()=>void}} opts
 */
export function openPlayerProfile(ui, username, opts = {}) {
  if (!username) return;
  opts.onBeforeOpen?.();
  closeProfileModal();
  const isSelf = username === myName(ui);
  const overlay = document.createElement("div");
  overlay.id = "pp-overlay";
  overlay.className = "pp-overlay";
  let data = isSelf ? mergeSelf(ui, myCache) : { username, achievements: [] };
  let loading = true;

  const paint = () => {
    if (!overlay.isConnected) return;
    overlay.innerHTML = renderProfile(ui, data, { isSelf, loading, powerHtml: isSelf ? opts.powerHtml?.(ui) : "" });
  };

  overlay.addEventListener("click", async (e) => {
    if (e.target === overlay) { closeProfileModal(); return; }
    const act = e.target.closest?.("[data-act]")?.dataset.act;
    if (act === "close") closeProfileModal();
    else if (act === "copy") {
      const pid = data.pid || (isSelf ? ui?.world?.myPid : 0);
      try { await navigator.clipboard?.writeText(String(pid || username)); } catch { /* تجاهل */ }
      ui?.showNotification?.(pid ? `📋 نُسخ رقم ${username}: ${playerDisplayId(pid)}` : `📋 نُسخ الاسم: ${username}`);
    } else if (act === "friend-add" || act === "friend-accept") {
      ui?.world?.friendAction?.(act === "friend-add" ? "friend_request" : "friend_accept", username);
      e.target.closest("button").disabled = true;
    } else if (act === "edit") openEditSheet(ui, () => { data = mergeSelf(ui, myCache); paint(); });
    else if (act === "all-ach") { closeProfileModal(); ui?.showScreen?.("achievements"); }
    else if (act === "report" && !isSelf && !data.reporting) {
      if (!data.reportArmed) {
        data = { ...data, reportArmed: true };
        paint();
        return;
      }
      data = { ...data, reporting: true };
      try {
        await networkManager.post(`/api/avatar/${encodeURIComponent(username)}/report`, {}, { timeout: 10000, retries: 0 });
        data = { ...data, reported: true, reporting: false, reportArmed: false };
        ui?.showNotification?.("✅ شكرًا، وصل بلاغك عن الصورة");
      } catch (err) {
        const code = err?.body?.error || err?.message;
        data = { ...data, reporting: false, reportArmed: false };
        ui?.showNotification?.(`⚠️ ${REPORT_ERRORS[code] || "تعذّر إرسال البلاغ، حاول مجددًا"}`);
      }
      paint();
    }
  });
  document.addEventListener("keydown", function onKey(e) {
    if (!overlay.isConnected) { document.removeEventListener("keydown", onKey); return; }
    if (e.key === "Escape") closeProfileModal();
  });

  document.body.appendChild(overlay);
  paint();

  // 🤝 زر الصداقة في ملف غيري: العلاقة من الخادم (player_card)
  const store = ui?.world?.store;
  if (!isSelf && store?.on) {
    const unsub = store.on("playerCard", (card) => {
      if (!overlay.isConnected) { unsub?.(); return; }
      if (card?.username !== username) return;
      data = { ...data, relation: card.relation, pid: data.pid || card.pid };
      paint();
    });
    ui.world.requestPlayerCard?.(username);
  }

  networkManager.get(`/api/profile/${encodeURIComponent(username)}`, { timeout: 6000, retries: 1 })
    .then((prof) => {
      if (isSelf) { myCache = prof; data = mergeSelf(ui, prof); } else data = { ...prof, relation: data.relation, pid: prof.pid || data.pid, reported: data.reported };
    })
    .catch(() => {
      if (!isSelf) data = { ...data, missing: true };
    })
    .finally(() => {
      loading = false;
      paint();
      if (!isSelf && data.missing && overlay.isConnected) {
        overlay.querySelector(".pp-statbar")?.insertAdjacentHTML("afterend", `<div class="pp-loading">تعذّر جلب ملف هذا اللاعب</div>`);
      }
    });
}

/* ───────────── تعديل ملفي ───────────── */

/** يقص الصورة مربعًا من المنتصف ويصغّرها ويعيد ترميزها (يحذف EXIF) */
export async function prepareAvatarImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error("not_image");
  if (file.size > 15 * 1024 * 1024) throw new Error("too_big_source");
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error("decode_failed"));
      im.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error("decode_failed");
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#2a1a0c"; // خلفية للصور الشفافة
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    for (const [type, q] of [["image/webp", 0.8], ["image/webp", 0.65], ["image/jpeg", 0.82], ["image/jpeg", 0.65], ["image/jpeg", 0.5]]) {
      const dataUrl = canvas.toDataURL(type, q);
      if (!dataUrl.startsWith(`data:${type}`)) continue; // المتصفح لا يدعم هذا الترميز
      if (dataUrl.length * 0.75 <= 140 * 1024) return dataUrl; // الخادم يقبل حتى 150KB
    }
    throw new Error("too_large");
  } finally {
    URL.revokeObjectURL(url);
  }
}

const UPLOAD_ERRORS = {
  not_image: "اختر ملف صورة",
  decode_failed: "تعذّر قراءة الصورة",
  too_big_source: "الصورة كبيرة جدًا (الحد 15MB)",
  too_large: "الصورة كبيرة جدًا بعد الضغط",
  rate_limited: "غيّرت صورتك كثيرًا، حاول بعد دقائق",
  avatar_banned: "حُذفت صورتك السابقة لمخالفتها، يمكنك رفع صورة جديدة بعد 3 أيام",
};

function openEditSheet(ui, onSaved) {
  document.getElementById("pp-edit")?.remove();
  const name = myName(ui);
  const prefs = getLocalPrefs();
  let draft = { ...prefs };
  let busy = false;

  const wrap = document.createElement("div");
  wrap.id = "pp-edit";
  wrap.className = "pp-edit-overlay";

  const paint = () => {
    const opts = AVATAR_OPTIONS[draft.gender] || AVATAR_OPTIONS.male;
    wrap.innerHTML = `
      <div class="pp-edit-sheet" role="dialog" aria-label="تعديل ملفي">
        <div class="pp-edit-head">
          <span>✎ تعديل ملفي</span>
          <button type="button" class="pp-icon-btn" data-act="x" aria-label="إغلاق">✕</button>
        </div>
        <div class="pp-edit-photo">
          ${avatarMarkup({ username: name, avatarV: draft.avatarV, avatarEmoji: draft.avatar }, { cls: "pp-edit-av" })}
          <div class="pp-edit-photo-btns">
            <label class="pp-btn pp-btn-gold${busy ? " is-busy" : ""}">
              📷 ${draft.avatarV ? "تغيير الصورة" : "رفع صورة"}
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-act="file" ${busy ? "disabled" : ""}>
            </label>
            ${draft.avatarV ? `<button type="button" class="pp-btn" data-act="rm" ${busy ? "disabled" : ""}>🗑️ إزالة الصورة</button>` : ""}
            <small class="pp-hint">تُقص مربعًا وتظهر لكل اللاعبين. بلا صور مسيئة.</small>
          </div>
        </div>
        <div class="pp-edit-sec">الجنس</div>
        <div class="pp-seg">
          <button type="button" data-g="male" class="${draft.gender === "male" ? "on" : ""}">${genderIcon("male")} ذكر</button>
          <button type="button" data-g="female" class="${draft.gender === "female" ? "on" : ""}">${genderIcon("female")} أنثى</button>
        </div>
        <div class="pp-edit-sec">الصورة الرمزية <small>(تظهر إن لم ترفع صورة)</small></div>
        <div class="pp-emojis">
          ${opts.map((a) => `<button type="button" data-av="${a}" class="${a === draft.avatar ? "on" : ""}">${avatarArtSrc(a) ? `<img class="pp-av-pick" src="${avatarArtSrc(a)}" alt="${a}" draggable="false">` : a}</button>`).join("")}
        </div>
        <div class="pp-edit-sec">النبذة</div>
        <input class="pp-bio-input" type="text" maxlength="${BIO_MAX}" placeholder="جملة قصيرة تعرّف بك" value="${esc(draft.bio)}">
        <button type="button" class="pp-btn pp-btn-gold pp-save" data-act="save" ${busy ? "disabled" : ""}>حفظ</button>
      </div>`;
  };

  const post = (path, body) => networkManager.post(`/api/players/${encodeURIComponent(name)}/${path}`, body, { timeout: 15000, retries: 0 });
  const fail = (err) => {
    const code = err?.body?.error || err?.message;
    ui?.showNotification?.(`⚠️ ${UPLOAD_ERRORS[code] || "تعذّر الحفظ، حاول مجددًا"}`);
  };

  wrap.addEventListener("click", async (e) => {
    if (e.target === wrap) { wrap.remove(); return; }
    const t = e.target.closest?.("button");
    if (!t) return;
    if (t.dataset.act === "x") { wrap.remove(); return; }
    if (t.dataset.g) {
      draft.bio = wrap.querySelector(".pp-bio-input")?.value ?? draft.bio;
      draft.gender = t.dataset.g;
      if (!AVATAR_OPTIONS[draft.gender].includes(draft.avatar)) draft.avatar = AVATAR_OPTIONS[draft.gender][0];
      paint();
      return;
    }
    if (t.dataset.av) {
      draft.bio = wrap.querySelector(".pp-bio-input")?.value ?? draft.bio;
      draft.avatar = t.dataset.av;
      paint();
      return;
    }
    if (t.dataset.act === "rm" && !busy) {
      busy = true; paint();
      try {
        await post("avatar", { remove: true });
        draft.avatarV = 0;
        saveLocalPrefs({ ...getLocalPrefs(), avatarV: 0 });
        onSaved?.();
      } catch (err) { fail(err); }
      busy = false; paint();
      return;
    }
    if (t.dataset.act === "save" && !busy) {
      draft.bio = (wrap.querySelector(".pp-bio-input")?.value || "").slice(0, BIO_MAX);
      busy = true; paint();
      try {
        const r = await post("profile", { avatarEmoji: draft.avatar, gender: draft.gender, bio: draft.bio });
        saveLocalPrefs({ ...getLocalPrefs(), gender: draft.gender, avatar: draft.avatar, bio: r?.profile?.bio ?? draft.bio });
        if (myCache) myCache = { ...myCache, avatarEmoji: draft.avatar, gender: draft.gender, bio: r?.profile?.bio ?? draft.bio };
        ui?.showNotification?.("✅ تم حفظ ملفك");
        onSaved?.();
        wrap.remove();
      } catch (err) { fail(err); busy = false; paint(); }
    }
  });

  wrap.addEventListener("change", async (e) => {
    const input = e.target;
    if (input?.dataset?.act !== "file" || !input.files?.[0] || busy) return;
    draft.bio = wrap.querySelector(".pp-bio-input")?.value ?? draft.bio;
    busy = true; paint();
    try {
      const dataUrl = await prepareAvatarImage(input.files[0]);
      const r = await post("avatar", { image: dataUrl });
      draft.avatarV = Number(r?.avatarV) || Date.now();
      saveLocalPrefs({ ...getLocalPrefs(), avatarV: draft.avatarV });
      if (myCache) myCache = { ...myCache, avatarV: draft.avatarV };
      ui?.showNotification?.("📷 تم تحديث صورتك");
      onSaved?.();
    } catch (err) { fail(err); }
    busy = false; paint();
  });

  document.body.appendChild(wrap);
  paint();
}

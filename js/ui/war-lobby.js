// ═══════════════════════════════════════════════════════════════════
//  ⚔️ لوبي الحرب: صفحة كاملة تفتح من زر «الحرب» في الشريط السفلي
//
//  - في الوسط محاربو الفريق واقفون (بطلك وحدك، ثم يُضاف كل من ينضم بجانبه)،
//    بحد أقصى 4 على الشاشة؛ إن زادوا يظهر زر «تبديل» بين الصفحات.
//  - الأسفل: يمين = النمط، وسط = «ابدأ المعركة» للقائد أو «جاهز» لمن انضم،
//    يسار = الأسلحة (التغيير والترقية من مكتبة الأسلحة).
//  - أزرار الصوت (السماعة والمايك) على يسار المنصة فوق الشريط السفلي.
//  - القائد = صانع الغرفة؛ النمط والبدء بيده، ثم عدّ تنازلي يراه الجميع
//    (server/logic/partyLobby.js). وحدك: تختار أي نمط وتدخل مباشرة.
//  - z-index 300: فوق الشريطين العلوي (≤70) والسفلي (100)، وتحت مكتبة الأسلحة (500)
//    ولوحة الأصدقاء (2400) وشاشة العتاد والإشعارات.
// ═══════════════════════════════════════════════════════════════════
import { esc } from "./player-profile.js";
import { PARTY_MODES } from "../world-social.js";
import { weaponLook } from "../combat/hero-weapon-look.js";
import { weaponArtSVG } from "../combat/weapon-art.js";
import { lobbyState, seatHtml, weaponOf, starsOf, shortName, animateLobbyHeroes, LOBBY_SEATS } from "./team-lobby.js";

/** أنماط الحرب: كلها متاحة وحدك، والفريق يلعب ما في PARTY_MODES فقط */
export const WAR_LOBBY_MODES = [
  { mode: "horde", icon: "🌊", label: "الحشد", sub: "موجات متصاعدة، اصمد حتى الموجة 20" },
  { mode: "extraction", icon: "🪙", label: "غارة الذهب", sub: "اجمع الذهب وسلّمه قبل نفاد الوقت" },
  { mode: "cave", icon: "🕯️", label: "الكهف", sub: "أنفاق مظلمة وكنوز نادرة" },
  { mode: "royale", icon: "👑", label: "المعركة الملكية", sub: "المنطقة تضيق، كن آخر من يبقى" },
];
const MODE_KEY = "dk_war_lobby_mode";
const PAGE = LOBBY_SEATS; // أقصى عدد على الشاشة

const isTeam = (world) => !!world?.partyCode && (world?.partyMembers || []).length > 1;
const partyModeOk = (m) => PARTY_MODES.some((x) => x.mode === m);

function soloMode() {
  try { const m = localStorage.getItem(MODE_KEY); if (WAR_LOBBY_MODES.some((x) => x.mode === m)) return m; } catch { /* خاص */ }
  return "horde";
}

/** النمط الظاهر: من الخادم في الفريق، ومن اختيارك وحدك */
export function warLobbyMode(world) {
  return isTeam(world) ? lobbyState(world).mode : soloMode();
}

/** الأعضاء الظاهرون في الصفحة الحالية (4 على الأكثر)، وبطلي أولًا إن كنت وحدي */
export function visibleMembers(world, page = 0) {
  const all = world?.partyCode && (world?.partyMembers || []).length ? world.partyMembers : [world?.username || "أنت"];
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const p = ((page % pages) + pages) % pages;
  return { list: all.slice(p * PAGE, p * PAGE + PAGE), page: p, pages, total: all.length };
}

/** حالة الزر الأوسط: للقائد «ابدأ»، ولمن انضم «جاهز» */
export function mainAction(world, connected) {
  const me = world?.username;
  if (!isTeam(world)) return { act: "wl-start", label: "⚔️ ابدأ المعركة", enabled: true, hint: "" };
  const st = lobbyState(world);
  const members = world.partyMembers;
  const counting = st.cdEnd > Date.now();
  if (counting) return { act: "", label: "⏳ استعدّوا…", enabled: false, hint: "المعركة تبدأ" };
  if (st.leader !== me) {
    const on = st.ready.has(me);
    const hint = !st.mode ? "بانتظار القائد ليختار النمط" : on ? "بانتظار القائد ليبدأ" : "اضغط «جاهز» حين تستعد";
    return { act: "wl-ready", label: on ? "✓ أنا جاهز" : "✋ جاهز", enabled: connected, on, hint };
  }
  const waiting = members.filter((n) => n !== me && !st.ready.has(n));
  const hint = !st.mode ? "اختر النمط من اليمين"
    : waiting.length ? `بانتظار: ${waiting.map((n) => shortName(n)).join("، ")}` : "الكل جاهز!";
  return { act: "wl-start", label: "⚔️ ابدأ المعركة", enabled: connected && !!st.mode && !waiting.length, hint };
}

function voiceState() {
  const v = typeof window !== "undefined" ? window._voiceChat : null;
  const st = v?.state?.() || {};
  return { active: !!st.active, open: st.modes?.lobby === "open" && !st.hushed, supported: v?.supported !== false };
}

function voiceHtml(world) {
  if (!world?.partyCode) return "";
  const v = voiceState();
  return `<div class="wl-voice" role="group" aria-label="صوت الفريق">
    <button type="button" class="wl-vbtn${v.active ? " on" : ""}" data-act="wl-listen" aria-pressed="${v.active}" title="${v.active ? "اخرج من صوت الفريق" : "استمع لفريقك"}"><span aria-hidden="true">${v.active ? "🎧" : "🔇"}</span><small>${v.active ? "تسمع" : "الصوت"}</small></button>
    <button type="button" class="wl-vbtn wl-mic${v.open ? " live" : ""}" data-act="wl-mic" aria-pressed="${v.open}" title="${v.open ? "أغلق المايك" : "افتح المايك"}"><span aria-hidden="true">${v.open ? "🎙️" : "🎤"}</span><small>${v.open ? "مفتوح" : "مغلق"}</small></button>
  </div>`;
}

function stageHtml(world, page) {
  const team = isTeam(world);
  const st = team ? lobbyState(world) : { leader: world?.username, mode: "", ready: new Set(), open: false, cdEnd: 0 };
  const vis = visibleMembers(world, page);
  const n = vis.list.length;
  const size = n <= 1 ? { w: 260, h: 330 } : n === 2 ? { w: 220, h: 280 } : { w: 168, h: 214 };
  const seats = vis.list.map((name) => seatHtml(world, name, st, size)).join("");
  const room = vis.total < LOBBY_SEATS && (!world?.partyCode || st.leader === world?.username || st.open);
  const ghost = room ? `<button type="button" class="lb-seat lb-empty wl-add" data-act="wl-invite" aria-label="ادعُ صديقًا"><span class="lb-ghost" aria-hidden="true"></span><span class="lb-plat" aria-hidden="true"></span><span class="lb-name">＋ ادعُ</span></button>` : "";
  const counting = st.cdEnd > Date.now();
  const left = Math.max(1, Math.ceil((st.cdEnd - Date.now()) / 1000));
  return `<div class="wl-stage n${n}${team ? "" : " solo"}${counting ? " counting" : ""}">
      <div class="wl-seats">${seats}${ghost}</div>
      ${vis.pages > 1 ? `<button type="button" class="wl-page" data-act="wl-page">⇄ تبديل ${vis.page + 1}/${vis.pages}</button>` : ""}
      ${counting ? `<div class="lb-cd" data-end="${st.cdEnd}" role="status" aria-live="assertive"><b>${left}</b><small>استعدّوا للمعركة!</small></div>` : ""}
    </div>`;
}

function barHtml(world, connected) {
  const mode = WAR_LOBBY_MODES.find((m) => m.mode === warLobbyMode(world));
  const team = isTeam(world);
  const st = lobbyState(world);
  const canPick = !team || st.leader === world?.username;
  const w = weaponOf(world, world?.username);
  const look = weaponLook(w);
  const a = mainAction(world, connected);
  return `<div class="wl-hint" data-no-tr>${esc(a.hint || (mode ? mode.sub : ""))}</div>
    <div class="wl-bar">
      <button type="button" class="wl-side wl-mode" data-act="wl-modes" ${canPick ? "" : "disabled"} title="${canPick ? "اختر النمط" : "القائد يختار النمط"}">
        <span class="wl-ico" aria-hidden="true">${mode ? mode.icon : "🏜️"}</span><b>${mode ? mode.label : "النمط"}</b><small>${canPick ? "النمط" : "👑 القائد يختار"}</small></button>
      <button type="button" class="wl-main${a.on ? " on" : ""}${a.act === "wl-ready" ? " is-ready" : ""}" data-act="${a.act}" ${a.enabled ? "" : "disabled"}>${a.label}</button>
      <button type="button" class="wl-side wl-weap" data-act="wl-weapons" style="--wc:${look.color}" title="تغيير أو ترقية السلاح">
        <span class="wl-ico" aria-hidden="true">${w ? weaponArtSVG(w, starsOf(world, world?.username), { size: 30 }) : "⚔️"}</span><b>الأسلحة</b><small>${w ? look.cls : "جهّز سلاحًا"}</small></button>
    </div>`;
}

/** محتوى الصفحة كاملة (بلا الغلاف) */
export function warLobbyHtml(world, connected, page = 0) {
  const team = isTeam(world);
  const st = lobbyState(world);
  const title = team ? (st.leader === world?.username ? "👑 أنت القائد" : `👑 ${esc(shortName(st.leader, 12))}`) : "⚔️ ساحة الحرب";
  return `<div class="wl-top">
      <button type="button" class="wl-tbtn" data-act="wl-back" aria-label="رجوع إلى الأراضي">➜</button>
      <div class="wl-title" data-no-tr>${title}</div>
      <div class="wl-tright">
        <button type="button" class="wl-tbtn" data-act="wl-friends" aria-label="الأصدقاء والفريق">👥</button>
        <button type="button" class="wl-tbtn" data-act="wl-details" aria-label="تفاصيل الأنماط">📋</button>
      </div>
    </div>
    ${stageHtml(world, page)}
    ${voiceHtml(world)}
    ${barHtml(world, connected)}`;
}

function modesSheetHtml(world) {
  const team = isTeam(world) || !!world?.partyCode;
  const cur = warLobbyMode(world);
  return `<div class="wl-sheet" role="dialog" aria-label="اختر النمط">
    <div class="wl-sheet-in">
      <div class="wl-sheet-head"><b>اختر النمط</b><button type="button" class="wl-tbtn" data-act="wl-sheet-close" aria-label="إغلاق">✕</button></div>
      <div class="wl-modes">${WAR_LOBBY_MODES.map((m) => {
        const off = team && !partyModeOk(m.mode);
        return `<button type="button" class="wl-mcard${m.mode === cur ? " on" : ""}" data-act="wl-pick" data-mode="${m.mode}" ${off ? "disabled" : ""}>
          <img src="assets/images/ui/war/${m.mode}.webp" alt="" loading="lazy" decoding="async"><span class="wl-ml">${m.icon} ${m.label}<small>${off ? "وحدك فقط" : m.sub}</small></span>${m.mode === cur ? `<span class="lb-mok">✓</span>` : ""}</button>`;
      }).join("")}</div>
    </div></div>`;
}

const STORE_KEYS = ["partyCode", "partyMembers", "partyLooks", "partyLobby", "equippedWeapon", "voiceUI", "voiceRoster", "friends"];

/** يفتح لوبي الحرب صفحة كاملة */
export function openWarLobby(ui) {
  const world = ui?.world;
  closeWarLobby();
  const root = document.createElement("div");
  root.id = "war-lobby";
  root.className = "wl";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "لوبي الحرب");
  document.body.appendChild(root);
  let page = 0;
  let sheet = false;
  const connected = () => !!world?.netSync?.isConnected;
  const paint = () => {
    if (!root.isConnected) return;
    root.innerHTML = warLobbyHtml(world, connected(), page) + (sheet ? modesSheetHtml(world) : "");
    animateLobbyHeroes();
  };
  root._wlPaint = paint;
  const unsubs = world?.store ? STORE_KEYS.map((k) => world.store.on(k, paint)) : [];
  // حالة المايك تتغير خارج المتجر أحيانًا: فحص خفيف كل نصف ثانية
  let vKey = "";
  const vTimer = setInterval(() => {
    if (!root.isConnected) return;
    const k = JSON.stringify(voiceState());
    if (k !== vKey) { vKey = k; paint(); }
  }, 500);
  root._wlCleanup = () => { unsubs.forEach((u) => u?.()); clearInterval(vTimer); };
  world?.requestPartyState?.();
  world?.requestFriends?.();

  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled) return;
    const st = lobbyState(world);
    switch (b.dataset.act) {
      case "wl-back": closeWarLobby(); ui?.showScreen?.("territories"); break;
      case "wl-details": closeWarLobby(); break; // تبقى صفحة الحرب القديمة بتفاصيلها تحته
      case "wl-friends": case "wl-invite": openFriends(world); break;
      case "wl-page": page++; paint(); break;
      case "wl-modes": sheet = true; paint(); break;
      case "wl-sheet-close": sheet = false; paint(); break;
      case "wl-pick": {
        const m = b.dataset.mode;
        try { localStorage.setItem(MODE_KEY, m); } catch { /* خاص */ }
        if (world?.partyCode && st.leader === world.username && partyModeOk(m)) world.setPartyMode?.(m);
        sheet = false; paint();
        break;
      }
      case "wl-weapons": openWeapons(ui, root); break;
      case "wl-ready": world?.setPartyReady?.(!b.classList.contains("on")); break;
      case "wl-start": start(ui, world); b.disabled = true; break;
      case "wl-listen": {
        const v = voiceState();
        if (v.active) world?._voiceUI?.leave?.(); else world?._voiceUI?.join?.();
        break;
      }
      case "wl-mic": toggleMic(world); break;
    }
  });
  paint();
  return root;
}

export function closeWarLobby() {
  const el = document.getElementById("war-lobby");
  el?._wlCleanup?.();
  el?.remove();
}

/** المايك: يفتح (وينضم للصوت إن لزم، وهذا اختيار اللاعب أن يتكلم) أو يُغلق */
async function toggleMic(world) {
  const api = world?._voiceUI;
  if (!api) return;
  const v = voiceState();
  if (v.open) { api.setMode("muted", "lobby"); return; }
  if (!v.active) await api.join?.();
  api.setMode("open", "lobby");
}

function start(ui, world) {
  if (isTeam(world)) {
    const st = lobbyState(world);
    if (!st.ready.has(world.username)) world.setPartyReady?.(true);
    world.startPartyMode?.(st.mode);
    return;
  }
  const m = soloMode();
  closeWarLobby();
  if (m === "royale") { document.getElementById("br-enter-btn")?.click(); return; }
  if (m === "extraction") ui?.enterExtraction?.();
  else if (m === "cave") ui?.enterCave?.();
  else ui?.enterHorde?.();
}

async function openFriends(world) {
  const { openFriendsSheet } = await import("./social-ui.js");
  openFriendsSheet(world);
}

/** مكتبة الأسلحة فوق اللوبي؛ نخفي اللوبي حتى تُغلق ثم نعيده مُحدَّثًا */
function openWeapons(ui, root) {
  if (!ui?._openWeaponsLibrary) return;
  root.classList.add("wl-away");
  ui._openWeaponsLibrary();
  const t = setInterval(() => {
    if (document.getElementById("weapons-library-overlay")) return;
    clearInterval(t);
    root.classList.remove("wl-away");
    root._wlPaint?.();
  }, 300);
}

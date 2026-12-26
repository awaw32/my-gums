// ═══════════════════════════════════════════════════════════════════
//  ⚔️ لوبي الحرب: صفحة كاملة تفتح من زر «الحرب» في الشريط السفلي
//
//  - في الوسط محاربو الفريق واقفون (بطلك وحدك، ثم يُضاف كل من ينضم بجانبه)،
//    بحد أقصى 4 على الشاشة؛ إن زادوا يظهر زر «تبديل» بين الصفحات.
//  - الأسفل: يمين = النمط، وسط = «ابدأ المعركة» للقائد أو «جاهز» لمن انضم،
//    يسار = الأسلحة (التغيير والترقية من مكتبة الأسلحة).
//  - أزرار الصوت (السماعة والمايك) ثم «الأصدقاء» ثم «البطل» عمودًا على يسار الساحة.
//  - «البطل» (أو لمس بطلك) يفتح نافذة اختيار الشخصية: مستقلة عن السلاح، تُحفظ على الخادم
//    (world.setHero ← set_hero) وتظهر للجميع في اللوبي والماب. القائمة في hero-rig.js HERO_CHOICES.
//  - هذه الصفحة هي صفحة «الحرب» الوحيدة: صفحة الأنماط القديمة أُلغيت (ui.renderWar يفتحها).
//  - القائد = صانع الغرفة؛ النمط والبدء بيده، ثم عدّ تنازلي يراه الجميع
//    (server/logic/partyLobby.js). وحدك: تختار أي نمط وتدخل مباشرة.
//  - z-index 300: فوق الشريطين العلوي (≤70) والسفلي (100)، وتحت مكتبة الأسلحة (500)
//    ولوحة الأصدقاء (2400) وشاشة العتاد والإشعارات.
// ═══════════════════════════════════════════════════════════════════
import { esc } from "./player-profile.js";
import { PARTY_MODES } from "../world-social.js";
import { weaponLook } from "../combat/hero-weapon-look.js";
import { lobbyState, seatHtml, friendPresence, weaponOf, starsOf, shortName, animateLobbyHeroes, LOBBY_SEATS } from "./team-lobby.js";
import { HERO_CHOICES, GAME_WEAPON_CELL, validHero } from "../combat/hero-rig.js";
import { lastSeen, relationButton } from "./social-ui.js";
import { togglePeerMute } from "./voice-ui.js";
import { openDm } from "./dm-chat.js";
import { lobbyChatStripHtml, openLobbyChat, closeLobbyChat } from "./lobby-chat.js";

/** أنماط الحرب: كلها متاحة وحدك، والفريق يلعب ما في PARTY_MODES فقط */
export const WAR_LOBBY_MODES = [
  { mode: "horde", icon: "🌊", label: "الحشد", sub: "موجات متصاعدة، اصمد حتى الموجة 20", tag: "تعاوني" },
  { mode: "extraction", icon: "🪙", label: "غارة الذهب", sub: "اجمع الذهب وسلّمه قبل نفاد الوقت", tag: "تعاوني" },
  { mode: "cave", icon: "🕯️", label: "الكهف", sub: "أنفاق مظلمة وكنوز نادرة", tag: "استكشاف" },
  { mode: "royale", icon: "👑", label: "المعركة الملكية", sub: "المنطقة تضيق، كن آخر من يبقى", tag: "ضد اللاعبين" },
];
const WEAPON_NAMES = { w1: "سيف بدوي", w2: "قوس طويل", w3: "رمح حديدي", w4: "سيف دمشقي", w5: "قوس ناري", w6: "فأس معركة" };

/** 🏆 أفضل رقم وتحدي اليوم لكل نمط (من شريط الأنماط في الصفحة القديمة) */
export function modeRecord(mode) {
  const win = typeof window !== "undefined" ? window : {};
  if (mode === "royale") {
    const w = Number(win._brWins) || 0;
    return { best: w ? `🏆 ${w} فوز` : "", ch: "" };
  }
  const prog = win._loadoutManager?.progress;
  if (!prog) return { best: "", ch: "" };
  const st = prog.get?.(mode) || {};
  const best = mode === "horde" ? (st.bestWave ? `🏆 موجة ${st.bestWave}` : "")
    : mode === "cave" ? (st.bestDepth ? `🏆 طابق ${st.bestDepth}` : "")
    : st.bestDeposited ? `🏆 ${Number(st.bestDeposited).toLocaleString("en")} 🪙` : "";
  const c = (prog.getDailyChallenges?.() || []).find((x) => x.mode === mode);
  const ch = c ? (c.claimed ? "🎯 تحدي اليوم ✓" : `🎯 ${c.progress}/${c.target}`) : "";
  return { best, ch };
}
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
  if (!isTeam(world)) return { act: "wl-start", label: "ابدأ المعركة", enabled: true, hint: "" };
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
  return { act: "wl-start", label: "ابدأ المعركة", enabled: connected && !!st.mode && !waiting.length, hint, names: !!st.mode && waiting.length > 0 };
}

function voiceState() {
  const v = typeof window !== "undefined" ? window._voiceChat : null;
  const st = v?.state?.() || {};
  return { active: !!st.active, open: st.modes?.lobby === "open" && !st.hushed, supported: v?.supported !== false };
}

function voiceHtml(world) {
  if (!world?.partyCode) return "";
  const v = voiceState();
  return `<button type="button" class="wl-vbtn${v.active ? " on" : ""}" data-act="wl-listen" aria-pressed="${v.active}" title="${v.active ? "اخرج من صوت الفريق" : "استمع لفريقك"}"><span aria-hidden="true">${v.active ? "🎧" : "🔇"}</span><small>${v.active ? "تسمع" : "الصوت"}</small></button>
    <button type="button" class="wl-vbtn wl-mic${v.open ? " live" : ""}" data-act="wl-mic" aria-pressed="${v.open}" title="${v.open ? "أغلق المايك" : "افتح المايك"}"><span aria-hidden="true">${v.open ? "🎙️" : "🎤"}</span><small>${v.open ? "مفتوح" : "مغلق"}</small></button>`;
}

/** عمود الأدوات يسار الساحة: الصوت (في الفريق فقط) ثم زر الأصدقاء المنسدل */
function toolsHtml(world, drop) {
  const friends = world?._friends?.friends || [];
  const online = friends.filter((p) => p.online).length;
  return `<div class="wl-voice" role="group" aria-label="الصوت والأصدقاء">
    ${voiceHtml(world)}
    <button type="button" class="wl-fbtn${drop ? " on" : ""}" data-act="wl-fdrop" aria-expanded="${drop}" aria-label="الأصدقاء">
      <span class="wl-fico" aria-hidden="true">👥</span>${online ? `<b class="wl-fbadge">${online}</b>` : ""}<small>الأصدقاء</small></button>
    <button type="button" class="wl-fbtn wl-hbtn" data-act="wl-heroes" aria-label="اختر بطلك">
      <span class="wl-hface" style="background-image:url(assets/images/map/heroes/hero-${validHero(world?._heroId)}.webp)" aria-hidden="true"></span><small>البطل</small></button>
  </div>`;
}

/**
 * 👥 قائمة الأصدقاء المنسدلة (مثل لوبيات ألعاب التصويب): بحث/إضافة في الأعلى،
 * المتصلون مع زر «ادعُ»، ثم غير المتصلين. بلا صفحة جانبية.
 */
export function friendsDropHtml(world, q = "") {
  const connected = !!world?.netSync?.isConnected;
  const friends = [...(world?._friends?.friends || [])];
  const party = new Set(world?.partyMembers || []);
  const st = world?.partyCode ? lobbyState(world) : null;
  const room = !st || (world.partyMembers || []).length < LOBBY_SEATS;
  const on = friends.filter((p) => p.online).sort((a, b) => (b.level || 0) - (a.level || 0));
  const off = friends.filter((p) => !p.online).sort((a, b) => (b.lastActive || 0) - (a.lastActive || 0));
  const row = (p) => {
    const n = esc(p.username);
    const act = party.has(p.username) ? `<span class="wl-ftag">معك</span>`
      : p.online ? `<button type="button" class="wl-finv" data-act="wl-finvite" data-name="${n}" ${connected && room ? "" : "disabled"}>ادعُ</button>` : "";
    return `<div class="wl-frow${p.online ? " is-on" : ""}">
      <span class="wl-fdot" aria-hidden="true"></span>
      <span class="wl-fwho"><b data-no-tr>${n}</b><small>${p.online ? friendPresence(p).label.replace("● ", "") : esc(lastSeen(p.lastActive))} · Lv ${Number(p.level) || 1}</small></span>
      <button type="button" class="wl-fmsg" data-act="wl-fmsg" data-name="${n}" aria-label="راسله">💬</button>${act}</div>`;
  };
  const res = world?.store?.get?.("playerSearch");
  const query = q.trim();
  const found = query && res && res.q === query
    ? (res.list.length ? res.list.map((p) => `<div class="wl-frow"><span class="wl-fwho"><b data-no-tr>${esc(p.username)}</b><small>Lv ${Number(p.level) || 1}</small></span>${relationButton(p).replace(/data-act="(add|accept|cancel)"/, 'data-act="wl-f$1"')}</div>`).join("")
      : `<div class="wl-fempty">لا يوجد لاعب بهذا الرقم أو الاسم</div>`)
    : "";
  return `<div class="wl-fdrop" role="dialog" aria-label="الأصدقاء">
    <form class="wl-fsearch" data-act="wl-fsearch">
      <input class="wl-fsearch-input" type="search" inputmode="search" maxlength="30" autocomplete="off" placeholder="أضف صديقًا: رقمه أو اسمه" value="${esc(q)}">
      <button type="submit" class="wl-finv" ${connected ? "" : "disabled"}>بحث</button>
    </form>
    ${found ? `<div class="wl-flist">${found}</div>` : ""}
    <div class="wl-fhead">متصلون <b>${on.length}</b></div>
    <div class="wl-flist">${on.length ? on.map(row).join("") : `<div class="wl-fempty">لا أحد من أصدقائك متصل الآن</div>`}</div>
    ${off.length ? `<div class="wl-fhead">غير متصلين <b>${off.length}</b></div><div class="wl-flist off">${off.map(row).join("")}</div>` : ""}
    ${friends.length ? "" : `<div class="wl-fempty">لا أصدقاء بعد: ابحث برقم صديقك وأضفه</div>`}
    <button type="button" class="wl-fall" data-act="wl-friends">كل الأصدقاء والدعوات</button>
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
  return `${lobbyChatStripHtml(world?._ui)}
    <div class="wl-hint"${a.names ? " data-no-tr" : ""}>${esc(a.hint || (mode ? mode.sub : ""))}</div>
    <div class="wl-bar">
      <button type="button" class="wl-side wl-mode wl-pic" data-act="wl-modes" ${canPick ? "" : "disabled"} title="${canPick ? "اختر النمط" : "القائد يختار النمط"}">
        <span class="wl-pic-art" aria-hidden="true">${mode ? `<img src="assets/images/ui/war/${mode.mode}.webp" alt="" decoding="async">` : `<span class="wl-pic-emoji">🏜️</span>`}</span>
        <b>${mode ? mode.label : "اختر النمط"}</b><small>${canPick ? "النمط ▾" : "👑 القائد يختار"}</small></button>
      <button type="button" class="wl-main${a.on ? " on" : ""}${a.act === "wl-ready" ? " is-ready" : ""}" data-act="${a.act}" ${a.enabled ? "" : "disabled"}>${a.label}</button>
      <button type="button" class="wl-side wl-weap wl-pic" data-act="wl-weapons" style="--wc:${look.color}" title="تغيير أو ترقية السلاح">
        <span class="wl-pic-art wl-pic-weap" aria-hidden="true">${w ? `<img src="assets/images/weapons/${w}.webp" alt="" decoding="async">` : `<span class="wl-pic-emoji">⚔️</span>`}</span>
        <b>${w ? WEAPON_NAMES[w] || "الأسلحة" : "الأسلحة"}</b><small>${w ? `${look.cls} <span class="wl-st">${"★".repeat(starsOf(world, world?.username))}</span>` : "جهّز سلاحًا"}</small></button>
    </div>`;
}

/** محتوى الصفحة كاملة (بلا الغلاف) */
export function warLobbyHtml(world, connected, page = 0, drop = false, q = "") {
  const team = isTeam(world);
  const st = lobbyState(world);
  const title = team ? (st.leader === world?.username ? "👑 أنت القائد" : `👑 <span data-no-tr>${esc(shortName(st.leader, 12))}</span>`) : "⚔️ ساحة الحرب";
  return `<div class="wl-top">
      <button type="button" class="wl-tbtn" data-act="wl-back" aria-label="رجوع إلى الأراضي">➜</button>
      <div class="wl-title">${title}</div>
      <div class="wl-tright">
        <button type="button" class="wl-tbtn" data-act="wl-friends" aria-label="الأصدقاء والفريق">👥</button>
      </div>
    </div>
    ${stageHtml(world, page)}
    ${toolsHtml(world, drop)}
    ${drop ? friendsDropHtml(world, q) : ""}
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
        const rec = modeRecord(m.mode);
        const stats = [rec.best, rec.ch].filter(Boolean).join(" · ");
        return `<button type="button" class="wl-mcard${m.mode === cur ? " on" : ""}" data-act="wl-pick" data-mode="${m.mode}" ${off ? "disabled" : ""}>
          <img src="assets/images/ui/war/${m.mode}.webp" alt="" loading="lazy" decoding="async">
          <span class="wl-mtag">${off ? "🔒 وحدك فقط" : m.tag}</span>
          <span class="wl-ml"><b>${m.icon} ${m.label}</b><small>${m.sub}</small>${stats ? `<em>${stats}</em>` : ""}</span>${m.mode === cur ? `<span class="wl-mok">✓ المختار</span>` : ""}</button>`;
      }).join("")}</div>
    </div></div>`;
}

/** 🧍 نافذة اختيار البطل: كل الشخصيات واقفة بسلاحك الحالي، والمختار عليه علامة */
export function heroSheetHtml(world) {
  const cur = validHero(world?._heroId);
  const w = weaponOf(world, world?.username);
  const cell = w ? GAME_WEAPON_CELL[w] : -1;
  return `<div class="wl-sheet" role="dialog" aria-label="اختر بطلك">
    <div class="wl-sheet-in">
      <div class="wl-sheet-head"><b>اختر بطلك</b><button type="button" class="wl-tbtn" data-act="wl-sheet-close" aria-label="إغلاق">✕</button></div>
      <div class="so-sub wl-hnote">الشخصية مظهر فقط: سلاحك وقوتك كما هما، ويراها فريقك واللاعبون في الماب.</div>
      <div class="wl-heroes">${HERO_CHOICES.map((h) => `<button type="button" class="wl-hcard${h.id === cur ? " on" : ""}" data-act="wl-hero" data-hero="${h.id}" aria-pressed="${h.id === cur}">
        <canvas class="lb-hero" width="150" height="180" data-hero="${h.id}" data-weapon="${cell}" data-fx="-1" data-stars="0" aria-hidden="true"></canvas>
        <b>${h.name}</b><small>${h.sub}</small>${h.id === cur ? `<span class="wl-mok">✓ بطلك</span>` : ""}</button>`).join("")}</div>
    </div></div>`;
}

const STORE_KEYS = ["partyCode", "partyMembers", "partyLooks", "partyLobby", "equippedWeapon", "heroId", "voiceUI", "voiceRoster", "friends", "playerSearch", "teamInvite"];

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
  let drop = false;
  let q = "";
  let searchT = null;
  const connected = () => !!world?.netSync?.isConnected;
  const paint = () => {
    if (!root.isConnected) return;
    // إعادة الرسم لا تُضيّع ما يُكتب في بحث الأصدقاء
    const typing = document.activeElement?.classList?.contains("wl-fsearch-input") && root.contains(document.activeElement);
    const caret = typing ? document.activeElement.selectionStart : null;
    const scroll = root.querySelector(".wl-fdrop")?.scrollTop || 0;
    root.innerHTML = warLobbyHtml(world, connected(), page, drop, q) + (sheet === "hero" ? heroSheetHtml(world) : sheet ? modesSheetHtml(world) : "");
    const fd = root.querySelector(".wl-fdrop");
    if (fd) fd.scrollTop = scroll;
    if (typing) {
      const inp = root.querySelector(".wl-fsearch-input");
      inp?.focus();
      if (inp && caret !== null) inp.setSelectionRange(caret, caret);
    }
    animateLobbyHeroes();
  };
  root._wlPaint = paint;
  const unsubs = world?.store ? STORE_KEYS.map((k) => world.store.on(k, paint)) : [];
  // 💬 آخر رسالة في شريط الشات: نحدّث الشريط وحده (لا إعادة رسم كاملة مع كل رسالة)
  const onChat = () => { const s = root.querySelector(".wl-chat"); if (s) s.outerHTML = lobbyChatStripHtml(world?._ui); };
  window.addEventListener("dk-chat", onChat);
  unsubs.push(() => window.removeEventListener("dk-chat", onChat));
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
  world?.watchFriends?.(root);

  const runSearch = () => world?.searchPlayers?.(q);
  root.addEventListener("input", (e) => {
    if (!e.target.classList?.contains("wl-fsearch-input")) return;
    q = e.target.value;
    clearTimeout(searchT);
    if (!q.trim()) { world?.searchPlayers?.(""); return; }
    searchT = setTimeout(runSearch, 350);
  });
  root.addEventListener("submit", (e) => {
    if (e.target.dataset?.act !== "wl-fsearch") return;
    e.preventDefault();
    clearTimeout(searchT);
    runSearch();
  });
  root.addEventListener("click", (e) => {
    // لمسة خارج القائمة المنسدلة تغلقها
    if (drop && !e.target.closest(".wl-fdrop, [data-act=\"wl-fdrop\"]")) { drop = false; paint(); if (!e.target.closest("[data-act]")) return; }
    // لمس بطلك على المنصة يفتح اختيار البطل
    const mySeat = e.target.closest(".wl-seats .lb-seat.me");
    if (mySeat && !e.target.closest("[data-act]")) { sheet = "hero"; paint(); return; }
    const mate = e.target.closest(".wl-seats .lb-seat[data-voice-name]");
    if (mate && !e.target.closest("[data-act]")) { world?.openPlayerCardByName?.(mate.dataset.voiceName); return; }
    const b = e.target.closest("[data-act]");
    if (!b || b.disabled || b.tagName === "FORM") return;
    const st = lobbyState(world);
    switch (b.dataset.act) {
      case "wl-back": closeWarLobby(); ui?.showScreen?.("territories"); break;
      case "wl-friends": drop = false; openFriends(world); break;
      case "wl-chat": openLobbyChat(ui); break;
      case "wl-invite": case "wl-fdrop": drop = !drop || b.dataset.act === "wl-invite"; if (drop) world?.requestFriends?.(); paint(); break;
      case "wl-finvite": world?.inviteToParty?.(b.dataset.name); b.disabled = true; b.textContent = "✓ أُرسلت"; break;
      case "wl-fadd": world?.friendAction?.("friend_request", b.dataset.name); b.disabled = true; break;
      case "wl-faccept": world?.friendAction?.("friend_accept", b.dataset.name); b.disabled = true; break;
      case "wl-fcancel": world?.friendAction?.("friend_cancel", b.dataset.name); b.disabled = true; break;
      case "wl-fmsg": openDm(world, b.dataset.name); break;
      case "voice-pmute": togglePeerMute(world, b.dataset.name); break;
      case "wl-page": page++; paint(); break;
      case "wl-modes": sheet = true; paint(); break;
      case "wl-sheet-close": sheet = false; paint(); break;
      case "wl-heroes": sheet = "hero"; paint(); break;
      case "wl-hero": world?.setHero?.(b.dataset.hero); sheet = false; paint(); break;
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
  if (typeof document === "undefined") return;
  closeLobbyChat();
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

// ═══════════════════════════════════════════════════════════════════
//  🏕️ لوبي الفريق: منصة مشرقة يقف عليها محاربو الفريق، ثم خطوات حتى البدء
//
//  - كل لاعب واقف على منصّته بلا مربعات: بطله المركّب (js/combat/hero-rig.js) الذي
//    اختاره بنفسه وفي يده سلاحه، وتحته اسمه (يُختصر إن طال)، وهالة خاصة بسلاحه تكبر مع نجوم الترقية.
//  - القائد = صانع الغرفة (أول من دعا): هو وحده يختار النمط ويبدأ، ثم عدّ تنازلي 3..1
//    يراه الجميع (server/logic/partyLobby.js). أي «إلغاء جاهز» أو مغادرة يلغي العدّ.
//  - السلاح لا يُغيَّر هنا: زر «تغيير/ترقية السلاح» يفتح مكتبة الأسلحة، والتجهيز من هناك.
//  - كل شيء داخل .so-sheet-body القابل للتمرير: لا يتراكب مع الأشرطة أو أزرار الصوت.
// ═══════════════════════════════════════════════════════════════════
import { esc } from "./player-profile.js";
import { PARTY_MODES } from "../world-social.js";
import { weaponLook, WEAPON_LOOKS } from "../combat/hero-weapon-look.js";
import { drawRiggedHero, heroLookFor, heroSheet, weaponSheet, fxSheet, rigFor } from "../combat/hero-rig.js";
import { frameTween, blendRig } from "../combat/rig-anim.js";
import { weaponArtSVG } from "../combat/weapon-art.js";
import { MODE_LOADING_ART } from "./art-icons.js";
import { peerMuteBtn } from "./voice-ui.js";

export const LOBBY_SEATS = 4;
/** أقصى طول للاسم تحت البطل قبل الاختصار بـ«…» */
export const NAME_MAX = 10;
const BATTLE_MODES = new Set(["horde", "extraction", "cave", "battle_royale", "arena"]);
const MODE_ART = { horde: "horde", extraction: "extraction" };

/** حالة لوبي فريقي كما أرسلها الخادم (+ نهاية العدّ التنازلي بساعة هذا الجهاز) */
export function lobbyState(world) {
  const l = world?.partyLobby || {};
  return { leader: l.leader || "", mode: l.mode || "", ready: new Set(l.ready || []), open: !!l.open, cdEnd: Number(l.cdEnd) || 0 };
}

/** اسم مختصر لا يكسر عرض المنصة: «عبدالرحمن_الك…» */
export function shortName(name, max = NAME_MAX) {
  const ch = Array.from(String(name || ""));
  return ch.length > max ? ch.slice(0, max - 1).join("") + "…" : ch.join("");
}

/** سلاح العضو: لي من حالتي المحلية، وللآخرين من party_state.looks */
export function weaponOf(world, name) {
  if (name === world?.username) return WEAPON_LOOKS[world?._equippedWeapon] ? world._equippedWeapon : "";
  const w = world?.partyLooks?.[name]?.w;
  return WEAPON_LOOKS[w] ? w : "";
}

/** 🧍 بطل العضو (شخصيته المختارة، مستقلة عن سلاحه): لي من حالتي، وللآخرين من party_state.looks */
export function heroOf(world, name) {
  return name === world?.username ? world?._heroId || "" : world?.partyLooks?.[name]?.h || "";
}

/** نجوم ترقية سلاح العضو (1..5): تكبّر هالته */
export function starsOf(world, name) {
  let s;
  if (name === world?.username) {
    const w = (world?.army?.weapons || []).find((x) => x.id === world?._equippedWeapon);
    s = w?.starLevel || world?._weaponStarLevel || 1;
  } else s = world?.partyLooks?.[name]?.s || 1;
  return Math.max(1, Math.min(5, Number(s) || 1));
}

/** حالة صديق في القائمة: في معركة / في لوبي / متصل / غير متصل */
export function friendPresence(p) {
  if (!p?.online) return { key: "off", label: "غير متصل" };
  if (BATTLE_MODES.has(p.mode)) return { key: "battle", label: "⚔️ في معركة" };
  if (p.inParty) return { key: "lobby", label: "🏕️ في لوبي" };
  return { key: "on", label: "● متصل" };
}

/** أي خطوة يقف عندها الفريق الآن (1..4) */
export function currentStep(world) {
  const st = lobbyState(world);
  const members = world?.partyMembers || [];
  if (!weaponOf(world, world?.username)) return 1;
  if (members.length < 2) return 2;
  if (!st.mode) return 3;
  return 4;
}

const modeOf = (m) => PARTY_MODES.find((x) => x.mode === m);

export function seatHtml(world, name, st, { w: cw = 132, h: ch = 168 } = {}) {
  const me = world?.username;
  const w = weaponOf(world, name);
  const look = weaponLook(w);
  const hero = heroLookFor(w, heroOf(world, name));
  const stars = w ? starsOf(world, name) : 0;
  const ready = st.ready.has(name);
  const leader = st.leader === name;
  const roster = new Set(world?._voiceRoster || []);
  // 🔇 كتم صوت زميل من مقعده (حين نكون معًا في صوت الفريق)
  const voice = typeof window !== "undefined" ? window._voiceChat : null;
  const mute = name !== me && voice?.active && roster.has(name) ? peerMuteBtn(voice, name, { cls: "lb-mute" }) : "";
  const shown = name === me ? "أنت" : name;
  return `<div class="lb-seat${name === me ? " me" : ""}${ready ? " ready" : ""}${leader ? " leader" : ""}" data-voice-name="${esc(name)}" data-in-roster="${roster.has(name) ? 1 : 0}" style="--wc:${look.color}">
    <span class="lb-badges">${leader ? `<span class="lb-crown" title="القائد (صانع الغرفة)">👑</span>` : ""}<span class="lb-vc" aria-hidden="true">🎧</span></span>
    <canvas class="lb-hero" width="${cw}" height="${ch}" data-hero="${hero.hero}" data-weapon="${hero.weapon}" data-fx="${hero.fx}" data-stars="${stars}" aria-hidden="true"></canvas>
    ${mute}<span class="lb-plat" aria-hidden="true"></span>
    <span class="lb-name" data-no-tr title="${esc(name)}">${esc(shortName(shown))}</span>
    <span class="lb-cls">${look.cls}${stars ? ` <b class="lb-st">${"★".repeat(stars)}</b>` : ""}</span>
    <span class="lb-ready">${ready ? "✓ جاهز" : "يجهّز…"}</span>
  </div>`;
}

function emptySeatHtml() {
  return `<button type="button" class="lb-seat lb-empty" data-act="lb-goto" data-step="2" aria-label="ادعُ صديقًا">
    <span class="lb-ghost" aria-hidden="true"></span><span class="lb-plat" aria-hidden="true"></span><span class="lb-name">＋ ادعُ</span></button>`;
}

function stepHead(n, title, cur, done) {
  return `<div class="lb-sh${cur === n ? " now" : ""}${done ? " done" : ""}"><span class="lb-n">${done ? "✓" : n}</span><span>${title}</span></div>`;
}

/** ١ سلاحك: عرض فقط، والتغيير/الترقية من مكتبة الأسلحة */
function weaponStepHtml(world) {
  const w = weaponOf(world, world?.username);
  if (!w) {
    return `<div class="lb-wcard none"><div class="lb-wtxt"><b>لم تجهّز سلاحًا بعد</b><small>جهّز سلاحًا ليظهر محاربك مسلّحًا بهالته</small></div>
      <button type="button" class="so-btn so-btn-gold" data-act="lb-weapons">⚔️ جهّز سلاحًا</button></div>`;
  }
  const l = weaponLook(w);
  const s = starsOf(world, world?.username);
  const item = (world?.army?.weapons || []).find((x) => x.id === w);
  return `<div class="lb-wcard" style="--wc:${l.color}">
    <span class="lb-wi" aria-hidden="true">${weaponArtSVG(w, s, { size: 46 })}</span>
    <div class="lb-wtxt"><b data-no-tr>${esc(item?.name || l.cls)}</b><small>${l.cls} · <span class="lb-st">${"★".repeat(s)}</span><span class="lb-st off">${"★".repeat(5 - s)}</span></small><small>كل نجمة تكبّر هالة سلاحك في اللوبي والمعركة</small></div>
    <button type="button" class="so-btn" data-act="lb-weapons">⚔️ تغيير / ترقية</button>
  </div>`;
}

function friendsStepHtml(world, connected, st) {
  const members = world?.partyMembers || [];
  const isLeader = st.leader === world?.username;
  const full = members.length >= LOBBY_SEATS;
  const friends = (world?._friends?.friends || []).filter((f) => !members.includes(f.username))
    .sort((a, b) => (b.online - a.online) || ((a.inParty ? 1 : 0) - (b.inParty ? 1 : 0)));
  const rows = friends.slice(0, 8).map((f) => {
    const pr = friendPresence(f);
    return `<div class="lb-fr is-${pr.key}">
      <span class="lb-fn" data-no-tr title="${esc(f.username)}">${esc(shortName(f.username, 14))}</span><span class="lb-fs">${pr.label}</span>
      <button type="button" class="so-btn so-btn-gold lb-inv" data-act="invite" data-name="${esc(f.username)}" ${connected && f.online && !full ? "" : "disabled"}>✉️ ادعُ</button>
    </div>`;
  }).join("") || `<div class="so-empty">أضف أصدقاء من البحث بالأسفل، أو جنّد لاعبين من الشات.</div>`;
  const leaderTools = isLeader && !full ? `<div class="lb-tools">
      <button type="button" class="so-btn" data-act="lb-recruit" ${connected ? "" : "disabled"}>📣 جنّد من الشات</button>
      <button type="button" class="so-btn${st.open ? " so-btn-gold" : ""}" data-act="lb-open" aria-pressed="${st.open}">${st.open ? "🔓 المقاعد مفتوحة" : "🔒 افتح المقاعد"}</button>
    </div>` : "";
  return `<div class="lb-frs">${rows}</div>${leaderTools}`;
}

/** ٣ النمط: بطاقات بصور الأنماط؛ القائد (صانع الغرفة) وحده يختار */
function modeStepHtml(world, connected, st) {
  const isLeader = st.leader === world?.username;
  const cards = PARTY_MODES.map((m) => {
    const on = st.mode === m.mode;
    const art = MODE_LOADING_ART[MODE_ART[m.mode]] || "";
    return `<button type="button" class="lb-mcard${on ? " on" : ""}" data-act="lb-mode" data-mode="${m.mode}" aria-pressed="${on}" ${connected && isLeader ? "" : "disabled"}>
      ${art ? `<img src="${art}" alt="" loading="lazy" decoding="async">` : ""}<span class="lb-ml">${m.icon} ${m.label}</span>${on ? `<span class="lb-mok">✓ المختار</span>` : ""}</button>`;
  }).join("");
  const note = isLeader ? "👑 أنت القائد: اختر النمط ثم ابدأ"
    : `👑 القائد <span data-no-tr>${esc(shortName(st.leader, 14))}</span> (صانع الغرفة) يختار النمط${st.mode ? "" : "… بانتظاره"}`;
  return `<div class="lb-modes">${cards}</div><div class="so-sub lb-mnote">${note}</div>`;
}

/** شريط الجاهزية والبدء تحت المنصة مباشرة */
function goBarHtml(world, connected, st) {
  const me = world?.username;
  const members = world?.partyMembers || [];
  const isLeader = st.leader === me;
  const mineReady = st.ready.has(me);
  const waiting = members.filter((n) => !st.ready.has(n));
  const counting = st.cdEnd > Date.now();
  const canStart = connected && isLeader && !counting && members.length > 1 && st.mode && !waiting.length;
  const hint = counting ? "⏳ المعركة تبدأ…"
    : members.length < 2 ? "ادعُ صديقًا واحدًا على الأقل"
    : !st.mode ? (isLeader ? "اختر النمط بالأسفل" : "بانتظار القائد ليختار النمط")
    : waiting.length ? `بانتظار: ${waiting.map((n) => (n === me ? "أنت" : `<span data-no-tr>${esc(shortName(n))}</span>`)).join("، ")}`
    : isLeader ? "الكل جاهز! اضغط ابدأ" : "الكل جاهز: بانتظار القائد ليبدأ";
  const start = isLeader
    ? `<button type="button" class="so-btn so-btn-gold lb-start" data-act="start" data-mode="${st.mode}" ${canStart ? "" : "disabled"}>⚔️ ابدأ المعركة</button>`
    : `<button type="button" class="so-btn lb-start" data-act="start" disabled>👑 القائد يبدأ</button>`;
  return `<div class="lb-go">
      <button type="button" class="lb-ready-btn${mineReady ? " on" : ""}" data-act="lb-ready" aria-pressed="${mineReady}" ${connected && !counting ? "" : "disabled"}>${mineReady ? "✓ أنا جاهز" : "✋ جاهز"}</button>
      ${start}
    </div>
    <div class="so-sub lb-hint">${hint}</div>`;
}

/**
 * محتوى قسم «فريقك» حين يكون لك فريق.
 * @param {{voiceHtml:string, chatHtml:string}} parts أجزاء من social-ui (الصوت والدردشة)
 */
export function teamLobbyHtml(world, connected, parts) {
  const st = lobbyState(world);
  const members = world?.partyMembers || [];
  const cur = currentStep(world);
  const seats = members.slice(0, LOBBY_SEATS).map((n) => seatHtml(world, n, st)).join("")
    + emptySeatHtml().repeat(Math.max(0, LOBBY_SEATS - members.length));
  const myW = !!weaponOf(world, world?.username);
  const m = modeOf(st.mode);
  const counting = st.cdEnd > Date.now();
  const left = Math.max(1, Math.ceil((st.cdEnd - Date.now()) / 1000));
  return `<div class="lb">
    <div class="lb-stage${counting ? " counting" : ""}" data-mode="${st.mode}">
      <div class="lb-stage-top"><span class="lb-mtag">${m ? `${m.icon} ${m.label}` : "🏜️ اختر النمط"}</span>${st.leader ? `<span class="lb-cnt" data-no-tr>👑 ${esc(st.leader === world?.username ? "أنت القائد" : shortName(st.leader))}</span>` : ""}</div>
      <div class="lb-seats">${seats}</div>
      ${counting ? `<div class="lb-cd" data-end="${st.cdEnd}" role="status" aria-live="assertive"><b>${left}</b><small>استعدّوا للمعركة!</small></div>` : ""}
    </div>
    ${goBarHtml(world, connected, st)}
    <section class="lb-step" data-step="1">${stepHead(1, "سلاحك", cur, myW)}${weaponStepHtml(world)}</section>
    <section class="lb-step" data-step="2">${stepHead(2, `ادعُ أصدقاءك (${members.length}/${LOBBY_SEATS})`, cur, members.length > 1)}${friendsStepHtml(world, connected, st)}</section>
    <section class="lb-step" data-step="3">${stepHead(3, "النمط", cur, !!st.mode)}${modeStepHtml(world, connected, st)}</section>
    ${parts.voiceHtml || ""}
    ${parts.chatHtml || ""}
    <div class="so-team-foot"><button type="button" class="so-btn so-btn-ghost" data-act="leave">🚪 مغادرة الفريق</button></div>
  </div>`;
}

/** فرق مفتوحة تبحث عن لاعبين (لمن ليس في فريق) */
export function openPartiesHtml(world, connected) {
  const list = world?._partyOpenList || [];
  if (!list.length) return "";
  const modeName = (m) => modeOf(m)?.label || "أي نمط";
  return `<div class="lb-open-list"><div class="so-sub">🔓 فرق تبحث عن لاعبين الآن:</div>${list.map((p) => `
    <div class="lb-fr"><span class="lb-fn" data-no-tr>👑 ${esc(shortName(p.leader, 14))}</span><span class="lb-fs">${modeName(p.mode)} · ${p.count}/${LOBBY_SEATS}</span>
      <button type="button" class="so-btn so-btn-gold lb-inv" data-act="lb-join" data-code="${esc(p.code)}" ${connected ? "" : "disabled"}>انضم</button></div>`).join("")}</div>`;
}

/**
 * ✨ هالة السلاح خلف البطل: من لوحة آثار الأسلحة، تكبر وتزداد طبقاتها مع النجوم.
 * ★1 وهج خفيف · ★2 أكبر · ★3 طبقة ثانية معاكسة · ★4 حلقات أرضية · ★5 شرر صاعد
 */
export function drawWeaponAura(ctx, { fx, stars, color, t, height }) {
  if (!(stars > 0)) return;
  const s = Math.max(1, Math.min(5, stars));
  // حلقات أرضية بلون السلاح (عددها حسب النجوم)
  ctx.save();
  ctx.strokeStyle = color || "#d9a441";
  for (let i = 0; i < Math.min(3, Math.ceil(s / 2)); i++) {
    const k = ((t / 1400 + i / 3) % 1);
    ctx.globalAlpha = (1 - k) * (0.35 + s * 0.08);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -2, height * (0.22 + k * 0.18), height * (0.05 + k * 0.04), 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  const img = fx >= 0 ? fxSheet() : null;
  if (!img) return;
  const c = img.naturalHeight;
  const size = height * (0.62 + s * 0.11);
  const layer = (rot, alpha, scale) => {
    ctx.save();
    ctx.translate(0, -height * 0.48);
    ctx.rotate(rot);
    ctx.globalAlpha = alpha;
    const z = size * scale;
    ctx.drawImage(img, fx * c, 0, c, c, -z / 2, -z / 2, z, z);
    ctx.restore();
  };
  const pulse = 0.9 + Math.sin(t / 420) * 0.1;
  layer(t / 2600, 0.45 + s * 0.1, pulse);
  if (s >= 3) layer(-t / 1900 + 1.3, 0.22 + s * 0.05, 0.78 * pulse);
  if (s >= 5) {
    ctx.save();
    ctx.fillStyle = color || "#ffd76a";
    for (let i = 0; i < 6; i++) {
      const k = ((t / 1600 + i / 6) % 1);
      ctx.globalAlpha = (1 - k) * 0.8;
      const x = Math.sin(i * 2.1 + t / 900) * height * 0.22;
      ctx.beginPath();
      ctx.arc(x, -k * height * 0.9, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// ── رسم أبطال المقاعد والعدّ التنازلي (حلقة واحدة لكل اللوبي، تتوقف حين يُغلق) ──
let _raf = 0;
export function animateLobbyHeroes(doc = document) {
  if (_raf || typeof requestAnimationFrame === "undefined") return;
  heroSheet("prince"); weaponSheet(); fxSheet();
  const tick = (t) => {
    const cvs = doc.querySelectorAll("canvas.lb-hero");
    if (!cvs.length) { _raf = 0; return; }
    for (const cv of cvs) {
      const ctx = cv.getContext?.("2d");
      if (!ctx) continue;
      const seat = cv.closest(".lb-seat");
      const speaking = seat?.classList.contains("is-speaking");
      const counting = !!seat?.closest(".counting");
      // العدّ = وضعية الحراسة · يتكلم = «إلقاء» · الجاهز يرفع سلاحه أحيانًا · وإلا وقوف يتنفّس
      const frame = counting ? 11
        : speaking ? (Math.floor(t / 250) % 2 ? 14 : 0)
        : seat?.classList.contains("ready") && Math.floor(t / 1800) % 3 === 0 ? 15
        : Math.floor(t / 750) % 2;
      const h = cv.height * 0.74;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.save();
      ctx.translate(cv.width / 2, cv.height - 8);
      const color = seat ? getComputedStyle(seat).getPropertyValue("--wc").trim() : "";
      drawWeaponAura(ctx, { fx: Number(cv.dataset.fx), stars: Number(cv.dataset.stars), color, t, height: h });
      // 🎞️ تنفّس وتبديل وضعيات ناعم بدل القفز بين الإطارات
      const tw = frameTween(cv, frame, t, frame <= 1 ? 600 : 220);
      const weapon = Number(cv.dataset.weapon);
      const hero = cv.dataset.hero || "prince";
      const rig = weapon >= 0 && tw.prevFrame >= 0 ? blendRig(rigFor(tw.prevFrame, weapon, hero), rigFor(tw.frame, weapon, hero), tw.blend) : null;
      drawRiggedHero(ctx, { hero, weapon, frame: tw.frame, prevFrame: tw.prevFrame, blend: tw.blend, rig, height: h });
      ctx.restore();
    }
    // ⏳ الرقم الكبير للعدّ التنازلي
    for (const cd of doc.querySelectorAll(".lb-cd[data-end]")) {
      const left = Math.ceil((Number(cd.dataset.end) - Date.now()) / 1000);
      const b = cd.querySelector("b");
      const txt = left > 0 ? String(left) : "⚔️";
      if (b && b.textContent !== txt) { b.textContent = txt; b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop"); }
    }
    _raf = requestAnimationFrame(tick);
  };
  _raf = requestAnimationFrame(tick);
}

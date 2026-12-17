// ═══════════════════════════════════════════════════════════════════
//  🏕️ لوبي الفريق: مقاعد اللاعبين بأبطالهم، وخطوات واضحة حتى البدء
//
//  الخطوات: ١ بطلك وسلاحك ← ٢ ادعُ أصدقاءك ← ٣ النمط ← ٤ جاهز ثم ابدأ
//  - كل مقعد يرسم بطل اللاعب المركّب (js/combat/hero-rig.js) بحسب سلاحه، مع
//    شارة الفئة، وحالة الجاهزية، وتاج القائد، وحلقة خضراء حين يتكلم في الصوت.
//  - حالة اللوبي (القائد، النمط، الجاهزون، المقاعد المفتوحة) من الخادم
//    (server/logic/partyLobby.js) داخل party_state، فتظهر للجميع لحظيًا.
//  - كل شيء داخل .so-sheet-body القابل للتمرير: لا يتراكب مع الأشرطة أو أزرار الصوت.
// ═══════════════════════════════════════════════════════════════════
import { esc } from "./player-profile.js";
import { PARTY_MODES } from "../world-social.js";
import { weaponLook, WEAPON_LOOKS } from "../combat/hero-weapon-look.js";
import { WEAPON_ICONS } from "../combat/weapon-visuals.js";
import { drawRiggedHero, heroLookFor, heroSheet, weaponSheet } from "../combat/hero-rig.js";
import { weaponArtSVG } from "../combat/weapon-art.js";

export const LOBBY_SEATS = 4;
const BATTLE_MODES = new Set(["horde", "extraction", "cave", "battle_royale", "arena"]);

/** حالة لوبي فريقي كما أرسلها الخادم */
export function lobbyState(world) {
  const l = world?.partyLobby || {};
  return { leader: l.leader || "", mode: l.mode || "", ready: new Set(l.ready || []), open: !!l.open };
}

/** سلاح العضو: لي من حالتي المحلية، وللآخرين من party_state.looks */
function weaponOf(world, name) {
  if (name === world?.username) return WEAPON_LOOKS[world?._equippedWeapon] ? world._equippedWeapon : "";
  const w = world?.partyLooks?.[name]?.w;
  return WEAPON_LOOKS[w] ? w : "";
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

function seatHtml(world, name, st) {
  const me = world?.username;
  const w = weaponOf(world, name);
  const look = weaponLook(w);
  const hero = heroLookFor(w);
  const ready = st.ready.has(name);
  const leader = st.leader === name;
  const roster = new Set(world?._voiceRoster || []);
  return `<div class="lb-seat${name === me ? " me" : ""}${ready ? " ready" : ""}" data-voice-name="${esc(name)}" data-in-roster="${roster.has(name) ? 1 : 0}" style="--wc:${look.color}">
    ${leader ? `<span class="lb-crown" title="قائد الفريق">👑</span>` : ""}
    <span class="lb-vc" aria-hidden="true">🎧</span>
    <canvas class="lb-hero" width="96" height="112" data-hero="${hero.hero}" data-weapon="${hero.weapon}" aria-hidden="true"></canvas>
    <span class="lb-name" data-no-tr>${esc(name === me ? "أنت" : name)}</span>
    <span class="lb-cls">${WEAPON_ICONS[w] || "✊"} ${look.cls}</span>
    <span class="lb-ready">${ready ? "✅ جاهز" : "⏳ يجهّز"}</span>
  </div>`;
}

function emptySeatHtml() {
  return `<button type="button" class="lb-seat lb-empty" data-act="lb-goto" data-step="2"><span class="lb-plus">＋</span><span>ادعُ صديقًا</span></button>`;
}

function stepHead(n, title, cur, done) {
  return `<div class="lb-sh${cur === n ? " now" : ""}${done ? " done" : ""}"><span class="lb-n">${done ? "✓" : n}</span><span>${title}</span></div>`;
}

function weaponStepHtml(world) {
  const owned = (world?.army?.weapons || []).filter((x) => x.owned && WEAPON_LOOKS[x.id]);
  const mine = weaponOf(world, world?.username);
  if (!owned.length) return `<div class="so-sub">لا تملك سلاحًا بعد: اشترِ واحدًا من المتجر ليظهر بطلك مسلّحًا.</div>`;
  return `<div class="lb-weps">${owned.map((x) => {
    const l = weaponLook(x.id);
    return `<button type="button" class="lb-wep${x.id === mine ? " on" : ""}" data-act="lb-equip" data-w="${x.id}" style="--wc:${l.color}" aria-pressed="${x.id === mine}">
      <span class="lb-wi" aria-hidden="true">${weaponArtSVG(x.id, x.level || 1, { size: 34 })}</span><span class="lb-wn">${esc(x.name || l.cls)}</span><small>${l.cls}</small></button>`;
  }).join("")}</div>`;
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
      <span class="lb-fn" data-no-tr>${esc(f.username)}</span><span class="lb-fs">${pr.label}</span>
      <button type="button" class="so-btn so-btn-gold lb-inv" data-act="invite" data-name="${esc(f.username)}" ${connected && f.online && !full ? "" : "disabled"}>✉️ ادعُ</button>
    </div>`;
  }).join("") || `<div class="so-empty">أضف أصدقاء من البحث بالأسفل، أو جنّد لاعبين من الشات.</div>`;
  const leaderTools = isLeader && !full ? `<div class="lb-tools">
      <button type="button" class="so-btn" data-act="lb-recruit" ${connected ? "" : "disabled"}>📣 جنّد من الشات</button>
      <button type="button" class="so-btn${st.open ? " so-btn-gold" : ""}" data-act="lb-open" aria-pressed="${st.open}">${st.open ? "🔓 المقاعد مفتوحة" : "🔒 افتح المقاعد"}</button>
    </div>` : "";
  return `<div class="lb-frs">${rows}</div>${leaderTools}`;
}

function modeStepHtml(world, connected, st) {
  const isLeader = st.leader === world?.username;
  return `<div class="so-modes">${PARTY_MODES.map((m) => `<button type="button" class="so-btn so-mode${st.mode === m.mode ? " so-btn-gold" : ""}" data-act="lb-mode" data-mode="${m.mode}" aria-pressed="${st.mode === m.mode}" ${connected && isLeader ? "" : "disabled"}><span class="so-mode-l">${m.icon} ${m.label}</span>${st.mode === m.mode ? "<small>✓ المختار</small>" : ""}</button>`).join("")}</div>
    ${isLeader ? "" : `<div class="so-sub">👑 القائد يختار النمط${st.mode ? "" : "… بانتظاره"}</div>`}`;
}

function readyStepHtml(world, connected, st) {
  const me = world?.username;
  const members = world?.partyMembers || [];
  const mineReady = st.ready.has(me);
  const waiting = members.filter((n) => !st.ready.has(n));
  const canStart = connected && members.length > 1 && st.mode && !waiting.length;
  const hint = members.length < 2 ? "ادعُ صديقًا واحدًا على الأقل"
    : !st.mode ? "اختاروا النمط أولًا"
    : waiting.length ? `بانتظار: ${waiting.map((n) => (n === me ? "أنت" : n)).map(esc).join("، ")}`
    : "الكل جاهز! ابدأوا";
  return `<div class="lb-go">
      <button type="button" class="lb-ready-btn${mineReady ? " on" : ""}" data-act="lb-ready" aria-pressed="${mineReady}" ${connected ? "" : "disabled"}>${mineReady ? "✅ أنا جاهز" : "✋ اضغط: جاهز"}</button>
      <button type="button" class="so-btn so-btn-gold lb-start" data-act="start" data-mode="${st.mode}" ${canStart ? "" : "disabled"}>🚀 ابدأ المعركة</button>
    </div>
    <div class="so-sub lb-hint" data-no-tr>${hint}</div>`;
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
  return `<div class="lb">
    <div class="lb-seats">${seats}</div>
    <section class="lb-step" data-step="1">${stepHead(1, "بطلك وسلاحك", cur, myW)}${weaponStepHtml(world)}</section>
    <section class="lb-step" data-step="2">${stepHead(2, `ادعُ أصدقاءك (${members.length}/${LOBBY_SEATS})`, cur, members.length > 1)}${friendsStepHtml(world, connected, st)}</section>
    <section class="lb-step" data-step="3">${stepHead(3, "النمط", cur, !!st.mode)}${modeStepHtml(world, connected, st)}</section>
    <section class="lb-step" data-step="4">${stepHead(4, "جاهز ثم ابدأ", cur, false)}${readyStepHtml(world, connected, st)}</section>
    ${parts.voiceHtml || ""}
    ${parts.chatHtml || ""}
    <div class="so-team-foot"><button type="button" class="so-btn so-btn-ghost" data-act="leave">🚪 مغادرة الفريق</button></div>
  </div>`;
}

/** فرق مفتوحة تبحث عن لاعبين (لمن ليس في فريق) */
export function openPartiesHtml(world, connected) {
  const list = world?._partyOpenList || [];
  if (!list.length) return "";
  const modeName = (m) => PARTY_MODES.find((x) => x.mode === m)?.label || "أي نمط";
  return `<div class="lb-open-list"><div class="so-sub">🔓 فرق تبحث عن لاعبين الآن:</div>${list.map((p) => `
    <div class="lb-fr"><span class="lb-fn" data-no-tr>👑 ${esc(p.leader)}</span><span class="lb-fs">${modeName(p.mode)} · ${p.count}/${LOBBY_SEATS}</span>
      <button type="button" class="so-btn so-btn-gold lb-inv" data-act="lb-join" data-code="${esc(p.code)}" ${connected ? "" : "disabled"}>انضم</button></div>`).join("")}</div>`;
}

// ── رسم أبطال المقاعد (حلقة واحدة لكل اللوبي، تتوقف حين يُغلق) ──
let _raf = 0;
export function animateLobbyHeroes(doc = document) {
  if (_raf || typeof requestAnimationFrame === "undefined") return;
  heroSheet("prince"); weaponSheet();
  const tick = (t) => {
    const cvs = doc.querySelectorAll("canvas.lb-hero");
    if (!cvs.length) { _raf = 0; return; }
    for (const cv of cvs) {
      const ctx = cv.getContext?.("2d");
      if (!ctx) continue;
      const seat = cv.closest(".lb-seat");
      const speaking = seat?.classList.contains("is-speaking");
      // يتكلم = إطار «إلقاء»، وإلا وقوف يتنفّس؛ الجاهز يرفع سلاحه (إطار النصر) لحظات
      const frame = speaking ? (Math.floor(t / 250) % 2 ? 14 : 0)
        : seat?.classList.contains("ready") && Math.floor(t / 1800) % 3 === 0 ? 15
        : Math.floor(t / 700) % 2;
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.save();
      ctx.translate(cv.width / 2, cv.height - 6);
      drawRiggedHero(ctx, { hero: cv.dataset.hero || "prince", weapon: Number(cv.dataset.weapon), frame, height: cv.height * 0.78 });
      ctx.restore();
    }
    _raf = requestAnimationFrame(tick);
  };
  _raf = requestAnimationFrame(tick);
}

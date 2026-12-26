// ═══════════════════════════════════════════════════════════════════
//  🎙️ واجهة صوت الفريق (js/voice-chat.js)
//
//  أين يظهر كل عنصر:
//  - اللوبي (قسم «فريقك» في لوحة الأصدقاء، من زر 👥 أو صفحة التحالف):
//    لوحة كاملة: انضم/غادر الصوت، ثلاث حالات للميكروفون (مكتوم · اضغط وتحدث · مفتوح)،
//    ومؤشر «يتكلم» على صورة كل عضو. سياق الصوت = lobby.
//  - الخريطة وداخل النمط (#world-buttons ظاهر): شريط صغير #voice-dock في عمود
//    الأزرار الأيسر: زر الميكروفون + من في الصوت + تبديل الطريقة + خروج. سياق = game.
//  - أي شاشة أخرى (القرية والقوائم): لا زر صوت ظاهر، فالسياق hidden والميكروفون
//    مكتوم إجباريًا؛ الاستماع يستمر.
//  - بلا فريق: لا شيء يظهر، ومغادرة الفريق تغلق الصوت تمامًا.
// ═══════════════════════════════════════════════════════════════════
import { esc } from "./player-profile.js";

export const MODE_LABELS = {
  muted: { icon: "🔇", label: "مكتوم" },
  ptt: { icon: "✋", label: "اضغط وتحدث" },
  open: { icon: "🎤", label: "مفتوح" },
};

const initial = (n) => [...String(n || "?").trim()].slice(0, 2).join("") || "?";

/** يحدد السياق من الصفحة: لوحة فريق ظاهرة ← lobby، أزرار الخريطة ← game، غير ذلك hidden */
export function detectVoiceContext(doc = document) {
  const visible = (el) => !!el && el.isConnected && el.getClientRects().length > 0;
  for (const el of doc.querySelectorAll(".so-voice, .wl-voice")) if (visible(el)) return "lobby";
  const wb = doc.getElementById("world-buttons");
  if (wb && !wb.classList.contains("hidden") && visible(doc.getElementById("voice-dock"))) return "game";
  return "hidden";
}

/** يضيء صورة كل من يتكلم الآن في أي مكان بالصفحة ([data-voice-name]) */
export function paintSpeaking(st, me, doc = document) {
  const speaking = new Set((st?.speaking || []).map((k) => (k === "" ? me : k)));
  const inVoice = new Set(st?.active ? [me, ...(st.peers || [])] : []);
  for (const el of doc.querySelectorAll("[data-voice-name]")) {
    const n = el.dataset.voiceName;
    el.classList.toggle("is-speaking", speaking.has(n));
    el.classList.toggle("in-voice", inVoice.has(n) || el.dataset.inRoster === "1");
  }
}

/** يحدّث كل ما يتغير بسرعة (يتحدث الآن، مكتوم) بلا إعادة رسم */
export function paintVoiceLive(st, me, doc = document) {
  paintSpeaking(st, me, doc);
  const dock = doc.getElementById("voice-dock");
  dock?.classList.toggle("is-live", !!st.transmitting);
  const mic = dock?.querySelector('[data-vd="mic"]');
  if (mic) {
    const ptt = st.modes?.game === "ptt";
    mic.classList.toggle("live", !!st.transmitting);
    mic.setAttribute("aria-pressed", String(!!st.transmitting));
    const ic = mic.querySelector(".vd-ic");
    const lbl = mic.querySelector(".vd-lbl");
    if (ic) ic.textContent = st.transmitting ? "🎤" : ptt ? "✋" : "🔇";
    if (lbl) lbl.textContent = ptt ? (st.transmitting ? "تتحدث" : "اضغط") : (st.transmitting ? "مفتوح" : "مكتوم");
  }
  for (const b of doc.querySelectorAll(".so-voice [data-ptt]")) {
    b.classList.toggle("on", !!st.transmitting);
    const ic = b.querySelector(".so-ptt-ic");
    const lbl = b.querySelector(".so-ptt-lbl");
    if (ic) ic.textContent = st.transmitting ? "🎤" : "✋";
    if (lbl) lbl.textContent = st.transmitting ? "تتحدث" : "اضغط";
  }
  for (const b of doc.querySelectorAll('.so-voice [data-act="voice-hush"]')) {
    b.classList.toggle("muted", !!st.hushed);
    b.classList.toggle("on", !!st.transmitting);
    b.setAttribute("aria-pressed", String(!!st.hushed));
    const ic = b.querySelector(".so-ptt-ic");
    const lbl = b.querySelector(".so-ptt-lbl");
    if (ic) ic.textContent = st.hushed ? "🔇" : "🎤";
    if (lbl) lbl.textContent = st.hushed ? "مكتوم" : "اكتم";
  }
  for (const el of doc.querySelectorAll(".so-voice .so-vstat")) {
    el.classList.toggle("live", !!st.transmitting);
    el.textContent = st.transmitting ? "● يسمعونك الآن" : "🔇 لا يُرسل صوتك";
  }
}

/** حالة الاتصال الصوتي بعضو (فارغة حين يعمل) */
export function linkLabel(st, name) {
  const l = st?.links?.[name];
  return l === "failed" ? "⚠️ تعذّر الاتصال بصوته" : l === "connecting" ? "⏳ يتصل…" : "";
}

/** 🔇 زر كتم صوت عضو على جهازي (data-act="voice-pmute"، المعالج في اللوحة التي تعرضه) */
export function peerMuteBtn(voice, name, { cls = "so-btn so-btn-icon", label = false } = {}) {
  const off = !!voice?.isPeerMuted?.(name);
  const t = off ? "أعد صوته" : "اكتم صوته";
  return `<button type="button" class="${cls}${off ? " is-muted" : ""}" data-act="voice-pmute" data-name="${esc(name)}" aria-pressed="${off}" title="${t}" aria-label="${t}">${off ? "🔇" : "🔊"}${label ? ` ${t}` : ""}</button>`;
}

/** كتم/إعادة صوت لاعب مع رسالة توضح أثره */
export function togglePeerMute(world, name) {
  const v = typeof window !== "undefined" ? window._voiceChat : null;
  if (!v || !name) return;
  const off = v.setPeerMuted(name);
  world?.store?.set("notification", { text: off ? `🔇 كتمت صوت ${name} عندك` : `🔊 عاد صوت ${name}`, t: Date.now() });
}

/** مفتاح شكل لوبي الصوت: يتغير فقط حين يلزم إعادة رسم القسم */
export function voiceLobbyKey(st) {
  return st ? `${st.active}|${st.modes?.lobby}|${(st.peers || []).join(",")}|${JSON.stringify(st.links || {})}|${(st.mutedPeers || []).join(",")}` : "";
}

/** قسم الصوت داخل لوبي الفريق */
export function voiceLobbyHtml(world, voice, roster = []) {
  const st = voice?.state?.() || { active: false };
  const others = roster.filter((n) => n !== world?.username);
  if (!voice?.supported && !st.active) {
    return `<div class="so-voice" data-state="off"><div class="so-sub">🎙️ جهازك لا يدعم صوت الفريق المباشر. استعمل دردشة الفريق بالأسفل.</div></div>`;
  }
  if (!st.active) {
    const hint = others.length ? `🎧 في الصوت الآن: <b data-no-tr>${others.map(esc).join("، ")}</b>` : "تحدّثوا قبل البدء لتنسيق الدخول. الانضمام للاستماع فقط، والميكروفون لا يفتح إلا بعد اختيارك.";
    return `<div class="so-voice" data-state="off">
      <div class="so-sub">${hint}</div>
      <button type="button" class="so-btn so-btn-gold so-wide" data-act="voice-join">🎧 انضم لصوت الفريق</button>
    </div>`;
  }
  const mode = st.modes?.lobby || "muted";
  const seg = ["muted", "ptt", "open"].map((m) => `<button type="button" class="so-vseg${mode === m ? " on" : ""}" data-act="voice-mode" data-mode="${m}" aria-pressed="${mode === m}">${MODE_LABELS[m].icon} ${MODE_LABELS[m].label}</button>`).join("");
  // زر كبير دائري للإبهام: «اضغط وتحدث» يُمسك، و«مفتوح» يُكتم ويُعاد بلمسة
  let talk = "";
  if (mode === "ptt") {
    talk = `<div class="so-vtalk"><button type="button" class="so-ptt-big${st.transmitting ? " on" : ""}" data-ptt aria-label="اضغط مطولًا وتحدث"><span class="so-ptt-ic">${st.transmitting ? "🎤" : "✋"}</span><span class="so-ptt-lbl">${st.transmitting ? "تتحدث" : "اضغط"}</span></button>
      <span class="so-vtalk-hint">أبقِ إصبعك على الزر وتحدث، وارفعه ليُكتم. تظهر حلقة خضراء حول بطلك وصورتك أثناء الكلام.</span></div>`;
  } else if (mode === "open") {
    talk = `<div class="so-vtalk"><button type="button" class="so-ptt-big so-mute-big${st.hushed ? " muted" : st.transmitting ? " on" : ""}" data-act="voice-hush" aria-pressed="${!!st.hushed}"><span class="so-ptt-ic">${st.hushed ? "🔇" : "🎤"}</span><span class="so-ptt-lbl">${st.hushed ? "مكتوم" : "اكتم"}</span></button>
      <span class="so-vtalk-hint">الميكروفون مفتوح. لمسة واحدة على الزر تكتمه، ولمسة أخرى تعيده.</span></div>`;
  } else {
    talk = `<div class="so-sub">🔒 ميكروفونك مغلق. اختر «اضغط وتحدث» أو «مفتوح» حين تريد الكلام.</div>`;
  }
  const status = st.transmitting ? `<span class="so-vstat live">● يسمعونك الآن</span>` : `<span class="so-vstat">🔇 لا يُرسل صوتك</span>`;
  const mates = others.map((n) => `<div class="so-vpeer" data-voice-name="${esc(n)}"><b data-no-tr>${esc(n)}</b><small>${linkLabel(st, n)}</small>${peerMuteBtn(voice, n)}</div>`).join("");
  return `<div class="so-voice" data-state="on">
    <div class="so-vhead"><span>🎧 أنت في صوت الفريق · ${st.peers.length + 1} متصل</span>${status}</div>
    <div class="so-vsegs" role="group" aria-label="الميكروفون في اللوبي">${seg}</div>
    ${talk}
    ${mates ? `<div class="so-vpeers">${mates}</div>` : ""}
    <button type="button" class="so-btn so-btn-ghost so-wide" data-act="voice-leave">🔕 مغادرة الصوت</button>
  </div>`;
}

/** شريط الصوت في الخريطة وداخل النمط */
function dockHtml(world, voice) {
  const st = voice.state();
  if (!st.active) {
    return `<button type="button" class="vd-btn vd-join" data-vd="join" title="انضم لصوت الفريق (استماع)"><span class="vd-ic">🎧</span><span class="vd-lbl">صوت</span></button>`;
  }
  const mode = st.modes.game;
  // لمس وجه زميل يكتم صوته عندك، ولمسة أخرى تعيده
  // (وجهي غير معروض: زر المايك يبيّن حالتي، والمكان ضيق داخل الأنماط)
  const faces = st.peers.map((n) => {
    const off = voice.isPeerMuted(n);
    const bad = st.links?.[n] === "failed";
    return `<button type="button" class="vd-face${off ? " is-muted" : ""}${bad ? " is-bad" : ""}" data-vd="peer" data-name="${esc(n)}" data-voice-name="${esc(n)}" aria-pressed="${off}" title="${esc(`${off ? "أعد صوت" : "اكتم صوت"} ${n}`)}" data-no-tr>${esc(initial(n))}</button>`;
  }).join("");
  const micIcon = st.transmitting ? "🎤" : mode === "ptt" ? "✋" : "🔇";
  const micLbl = mode === "ptt" ? (st.transmitting ? "تتحدث" : "اضغط") : (st.transmitting ? "مفتوح" : "مكتوم");
  const micTitle = mode === "ptt" ? "اضغط مطولًا لتتحدث (أو مفتاح V)" : (st.transmitting ? "اكتم الميكروفون" : "افتح الميكروفون");
  const swap = mode === "ptt" ? { m: "muted", t: "بدّل إلى زر كتم/فتح", i: "🔁" } : { m: "ptt", t: "بدّل إلى اضغط وتحدث", i: "✋" };
  return `
    <button type="button" class="vd-btn vd-mic${st.transmitting ? " live" : ""}${mode === "ptt" ? " is-ptt" : ""}" data-vd="mic" title="${micTitle}" aria-pressed="${st.transmitting}">
      <span class="vd-ic">${micIcon}</span><span class="vd-lbl">${micLbl}</span></button>
    <span class="vd-faces">${faces}</span>
    <button type="button" class="vd-mini" data-vd="swap" data-mode="${swap.m}" title="${swap.t}">${swap.i}</button>
    <button type="button" class="vd-mini vd-leave" data-vd="leave" title="مغادرة الصوت">✕</button>`;
}

/**
 * يركّب شريط الصوت ويربط كل شيء بالمحرك. يعيد دالة تحديث تُستدعى دوريًا.
 * @param {import("../voice-chat.js").VoiceChat} voice
 * @param {object} world
 * @param {{notify?:(t:string)=>void}} [opts]
 */
export function mountVoiceUI(voice, world, { notify = () => {} } = {}) {
  const host = document.getElementById("world-buttons") || document.body;
  let dock = document.getElementById("voice-dock");
  if (!dock) {
    dock = document.createElement("div");
    dock.id = "voice-dock";
    dock.className = "voice-dock hidden";
    dock.setAttribute("role", "toolbar");
    dock.setAttribute("aria-label", "صوت الفريق");
    host.appendChild(dock);
  }

  const micError = (e) => {
    if (e?.message === "voice_left") return;
    notify("🎙️ اسمح للعبة باستخدام الميكروفون ثم حاول مجددًا");
  };
  const join = async () => {
    if (!world.partyCode) { notify("👥 انضم إلى فريق أولًا لتتحدث مع أصدقائك"); return; }
    if (!voice.supported) { notify("🎙️ جهازك لا يدعم الصوت المباشر"); return; }
    try { await voice.start(); notify("🎧 دخلت صوت الفريق — الميكروفون مكتوم حتى تختار"); } catch { notify("🎙️ تعذّر تشغيل الصوت"); }
  };
  const api = {
    join,
    leave: () => voice.stop(),
    setMode: (m, ctx) => {
      if (ctx) voice.setContext(ctx);
      return voice.setMode(m, ctx || voice.context).catch(micError);
    },
    pttDown: () => voice.pttDown().catch(micError),
    pttUp: () => voice.pttUp(),
    hush: (ctx) => { if (ctx) voice.setContext(ctx); return voice.toggleHush(); },
  };
  world._voiceUI = api;

  let lastKey = "";
  const render = () => {
    const st = voice.state();
    const show = !!(world.partyCode || st.active);
    dock.classList.toggle("hidden", !show);
    // لا نعيد رسم الشريط إلا إذا تغيّر شكله (المؤشر يُضاء بـ paintSpeaking)
    // (الحالة الحية — يتحدث/مكتوم — تُحدَّث بلا إعادة رسم كي لا يضيع الضغط المطوّل)
    const key = show ? JSON.stringify([st.active, st.modes.game, st.peers, st.links, st.mutedPeers, world.username]) : "";
    if (key !== lastKey) { lastKey = key; dock.innerHTML = show ? dockHtml(world, voice) : ""; }
    paintVoiceLive(st, world.username);
  };

  dock.addEventListener("click", (e) => {
    const b = e.target.closest("[data-vd]");
    if (!b) return;
    const st = voice.state();
    switch (b.dataset.vd) {
      case "join": join(); break;
      case "leave": voice.stop(); break;
      case "peer": togglePeerMute(world, b.dataset.name); break;
      case "swap": api.setMode(b.dataset.mode, "game"); break;
      case "mic":
        if (st.modes.game !== "ptt") api.setMode(st.transmitting ? "muted" : "open", "game");
        break;
    }
  });
  // «اضغط وتحدث» باللمس أو الفأرة: الضغط يبدأ، الرفع/الخروج/الإلغاء يوقف
  const pttTarget = (e) => e.target.closest?.('[data-vd="mic"].is-ptt, [data-ptt]');
  const down = (e) => {
    const t = pttTarget(e);
    if (!t) return;
    e.preventDefault();
    try { t.setPointerCapture?.(e.pointerId); } catch { /* */ }
    voice.setContext(t.hasAttribute("data-ptt") ? "lobby" : "game");
    api.pttDown();
  };
  const up = () => { if (voice.pttHeld) api.pttUp(); };
  document.addEventListener("pointerdown", down);
  for (const ev of ["pointerup", "pointercancel"]) document.addEventListener(ev, up);
  document.addEventListener("contextmenu", (e) => { if (pttTarget(e)) e.preventDefault(); });
  // مفتاح V على الحاسوب (خارج حقول الكتابة)
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "") || e.target?.isContentEditable;
  document.addEventListener("keydown", (e) => {
    if (e.code !== "KeyV" || e.repeat || typing(e) || !voice.active || voice.mode !== "ptt") return;
    api.pttDown();
  });
  document.addEventListener("keyup", (e) => { if (e.code === "KeyV") up(); });
  // الخروج من الصفحة أو إخفاؤها: لا صوت يبقى مفتوحًا في الخلفية
  window.addEventListener("pagehide", () => voice.stop());
  document.addEventListener("visibilitychange", () => { if (document.hidden) up(); });
  window.addEventListener("blur", up);

  const tick = () => {
    voice.setContext(detectVoiceContext());
    render();
  };
  return { render, tick, dock };
}

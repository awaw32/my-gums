// ═══════════════════════════════════════════════════════════════════
//  🦾 أداة ضبط تركيب السلاح على البطل — تُفتح بإضافة ?rigtuner=1 لرابط اللعبة
//
//  اختر البطل والسلاح والإطار، وحرّك المنزلقات (موضع اليد، الزاوية، الحجم، أمام/خلف).
//  التعديل يُحفظ في هذا المتصفح فورًا ويظهر في اللعبة، و«نسخ القيم» يعطي JSON
//  يُرسل للمبرمج لإضافته في js/combat/hero-rig.js.
//  «لهذا الإطار» يغيّر الإطار لكل الأسلحة، و«لهذا النوع» لسيوف/قسي/رماح… فقط، و«لهذا السلاح» له وحده.
// ═══════════════════════════════════════════════════════════════════
import {
  HERO_SHEETS, ALL_FRAMES, WEAPON_RIG, rigFor, drawRiggedHero, setOverride, clearOverrides, exportOverrides,
  heroSheet, weaponSheet, fxSheet, HERO_BODY, HERO_FOOT,
} from "../combat/hero-rig.js";

// البطل في منتصف اللوحة بمساحة تتسع للسلاح الطويل حوله
const H_BODY = 250;
const H_FOOT = 400;
const HERO_NAMES = { prince: "الأمير", hooded: "المقنّع", horned: "ذو القرون", lion: "حارس الأسد", ember: "البدوية الحمراء", warden: "حارسة الواحة", sorcerer: "الساحر", duelist: "المبارز الأسود" };
const FIELDS = [
  { k: "x", label: "اليد ←→", min: 0, max: 1, step: 0.005 },
  { k: "y", label: "اليد ↑↓", min: 0, max: 1, step: 0.005 },
  { k: "angle", label: "الزاوية", min: -180, max: 180, step: 1 },
  { k: "scale", label: "الحجم", min: 0.1, max: 1.2, step: 0.01 },
];

export function openHeroRigTuner(doc = document) {
  if (doc.getElementById("rig-tuner")) return;
  heroSheet("prince"); weaponSheet(); fxSheet();
  const st = { hero: "prince", weapon: 0, frame: 0, scope: "kind", play: false };
  const el = doc.createElement("div");
  el.id = "rig-tuner";
  el.setAttribute("dir", "rtl");
  el.innerHTML = `
    <style>
      #rig-tuner{position:fixed;inset:0;z-index:100000;background:#1b120a;color:#f3e2c0;font:14px Cairo,sans-serif;
        display:grid;grid-template-rows:auto 1fr auto;overflow:hidden}
      #rig-tuner .rt-top,#rig-tuner .rt-bot{display:flex;flex-wrap:wrap;gap:6px;padding:8px;background:#2a1a0c}
      #rig-tuner select,#rig-tuner button{font:inherit;padding:6px 8px;border-radius:8px;border:1px solid #8a5a22;background:#3a2410;color:#ffe08a}
      #rig-tuner .rt-main{display:grid;grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) auto;min-height:0}
      #rig-tuner canvas{width:100%;height:100%;min-height:0;object-fit:contain;background:repeating-conic-gradient(#3b2a18 0 25%,#2e2010 0 50%) 0 0/24px 24px}
      #rig-tuner .rt-f{display:grid;grid-template-columns:5.5em 1fr 3.5em;align-items:center;gap:6px;padding:2px 8px}
      #rig-tuner input[type=range]{width:100%}
      #rig-tuner .rt-frames{display:grid;grid-template-columns:repeat(8,1fr);gap:3px;padding:6px 8px}
      #rig-tuner .rt-frames button{padding:6px 0}
      #rig-tuner .rt-frames button.on{background:#e8b84a;color:#2a1606}
      @media (min-width:900px){#rig-tuner .rt-main{grid-template-columns:1fr 360px;grid-template-rows:1fr}}
    </style>
    <div class="rt-top">
      <select data-k="hero">${HERO_SHEETS.map((h) => `<option value="${h}">${HERO_NAMES[h] || h}</option>`).join("")}</select>
      <select data-k="weapon"><option value="-1">بلا سلاح</option>${WEAPON_RIG.map((w, i) => `<option value="${i}"${i === 0 ? " selected" : ""}>${i} · ${w.name}</option>`).join("")}</select>
      <select data-k="scope">
        <option value="frame">التعديل: لهذا الإطار (كل الأسلحة)</option>
        <option value="kind" selected>التعديل: لهذا النوع</option>
        <option value="weapon">التعديل: لهذا السلاح فقط</option>
      </select>
      <button data-a="play">▶ تشغيل</button>
      <button data-a="close">✕ إغلاق</button>
    </div>
    <div class="rt-main">
      <canvas width="512" height="512"></canvas>
      <div>
        <div class="rt-frames">${Array.from({ length: ALL_FRAMES }, (_, i) => `<button data-f="${i}">${i}</button>`).join("")}</div>
        ${FIELDS.map((f) => `<label class="rt-f"><span>${f.label}</span><input type="range" dir="ltr" data-k="${f.k}" min="${f.min}" max="${f.max}" step="${f.step}"><output data-o="${f.k}"></output></label>`).join("")}
        <label class="rt-f"><span>أمام البطل</span><input type="checkbox" data-k="inFront"><span></span></label>
      </div>
    </div>
    <div class="rt-bot">
      <button data-a="copy">📋 نسخ القيم</button>
      <button data-a="reset">↺ مسح تعديلاتي</button>
      <span data-o="msg"></span>
    </div>`;
  doc.body.appendChild(el);
  const cv = el.querySelector("canvas");
  const ctx = cv.getContext("2d");
  const $ = (s) => el.querySelector(s);

  const syncInputs = () => {
    const r = st.weapon >= 0 ? rigFor(st.frame, st.weapon, st.hero) : null;
    for (const f of FIELDS) {
      const inp = $(`input[data-k="${f.k}"]`);
      inp.disabled = !r;
      if (r) { inp.value = r[f.k]; $(`[data-o="${f.k}"]`).textContent = (+r[f.k]).toFixed(f.step < 1 ? 3 : 0); }
    }
    const cb = $('input[data-k="inFront"]');
    cb.disabled = !r;
    if (r) cb.checked = !!r.inFront;
    for (const b of el.querySelectorAll("[data-f]")) b.classList.toggle("on", +b.dataset.f === st.frame);
  };

  const draw = () => {
    ctx.clearRect(0, 0, 512, 512);
    ctx.save();
    ctx.translate(256, H_FOOT);
    const ok = drawRiggedHero(ctx, { hero: st.hero, weapon: st.weapon, fx: st.weapon >= 0 ? 0 : -1, frame: st.frame, height: H_BODY });
    ctx.restore();
    if (!ok) { ctx.fillStyle = "#ffe08a"; ctx.fillText("…جارٍ التحميل", 220, 256); }
    // علامة اليد
    if (st.weapon >= 0 && ok) {
      const r = rigFor(st.frame, st.weapon, st.hero);
      const size = H_BODY / HERO_BODY;
      const x = 256 - size / 2 + r.x * size, y = H_FOOT - size * HERO_FOOT + r.y * size;
      ctx.strokeStyle = "#4cd964"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.stroke();
    }
  };

  const patch = (p) => {
    if (st.weapon < 0) return;
    const key = st.scope === "kind" ? WEAPON_RIG[st.weapon].kind : st.weapon;
    setOverride(st.scope, key, st.frame, p);
    syncInputs();
  };

  el.addEventListener("input", (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    if (k === "hero") { st.hero = e.target.value; heroSheet(st.hero); }
    else if (k === "weapon") st.weapon = +e.target.value;
    else if (k === "scope") st.scope = e.target.value;
    else if (k === "inFront") patch({ inFront: e.target.checked });
    else patch({ [k]: +e.target.value });
    syncInputs();
  });
  el.addEventListener("click", async (e) => {
    const f = e.target.closest("[data-f]");
    if (f) { st.frame = +f.dataset.f; st.play = false; syncInputs(); return; }
    const a = e.target.closest("[data-a]")?.dataset.a;
    if (a === "close") { el.remove(); st.dead = true; }
    else if (a === "play") st.play = !st.play;
    else if (a === "reset") { clearOverrides(); syncInputs(); }
    else if (a === "copy") {
      const txt = exportOverrides();
      try { await navigator.clipboard.writeText(txt); $('[data-o="msg"]').textContent = "✓ نُسخت. أرسلها للمبرمج"; }
      catch { $('[data-o="msg"]').textContent = txt; }
    }
  });
  let last = 0;
  const loop = (t) => {
    if (st.dead) return;
    if (st.play && t - last > 160) { last = t; st.frame = (st.frame + 1) % ALL_FRAMES; syncInputs(); }
    draw();
    requestAnimationFrame(loop);
  };
  syncInputs();
  requestAnimationFrame(loop);
  return el;
}

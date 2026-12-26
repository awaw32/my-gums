"use strict";

/**
 * =============================================================================
 *  🎮 واجهة أنماط الحرب داخل الخريطة (DOM بدل مربعات سوداء على الـ canvas)
 * =============================================================================
 *  شريط علوي من سطر واحد لكل الأنماط (لا يحجب الخريطة): الوقت أو الموجة أو العمق،
 *  والهدف الحالي، وخط تقدم رفيع. وزر 🎒 أسفل الشاشة يفتح الحقيبة وتفاصيل الجولة.
 *  ولافتة وسط الشاشة للأحداث المهمة (موجة جديدة، زعيم، اندفاع أخير، طابق أعمق).
 *  الأنماط تستدعي update() من drawUI كل إطار؛ النص يُكتب فقط عند تغيّره.
 * =============================================================================
 */

import { relicImgSrc } from "../modes/relic-loot.js";
import { drawEmojiArt } from "./emoji-canvas.js";

const THEMES = {
  extraction: { icon: "🪙", name: "الاستخراج", cls: "mh-extraction" },
  horde: { icon: "🌊", name: "الحشد", cls: "mh-horde" },
  cave: { icon: "🕯️", name: "الكهف", cls: "mh-cave" },
};

let root = null;
let last = {};
/** أوامر الحقيبة من النمط الحالي: { onDrop, onSwap } */
let loot = {};
let bannerTimer = null;

function hasDom() {
  return typeof document !== "undefined" && !!document.body;
}

function set(el, key, value, prop = "textContent") {
  if (!el || last[key] === value) return;
  last[key] = value;
  if (prop === "width") el.style.width = value;
  else el[prop] = value;
}

export function mountModeHud(modeName) {
  if (!hasDom()) return;
  unmountModeHud();
  const t = THEMES[modeName] || { icon: "⚔️", name: "", cls: "" };
  root = document.createElement("div");
  root.id = "mode-hud";
  root.className = `mode-hud ${t.cls}`;
  root.innerHTML = `
    <div class="mh-card">
      <div class="mh-head">
        <span class="mh-icon">${t.icon}</span>
        <span class="mh-big-wrap"><span class="mh-big-label"></span><span class="mh-big"></span></span>
        <span class="mh-objective"></span>
      </div>
      <div class="mh-bar"><div class="mh-bar-fill"></div></div>
    </div>
    <div class="mh-hot"></div>
    <div class="mh-swap hidden"></div>
    <button type="button" class="mh-toggle" aria-label="افتح الحقيبة" title="الحقيبة"><span class="mh-bag-ic">🎒</span><b class="mh-bag-n"></b></button>
    <div class="mh-sheet">
      <div class="mh-loot-title">🎒 الحقيبة <small>المس أثرًا لترميه</small><button type="button" class="mh-sheet-x" aria-label="أغلق الحقيبة">✕</button></div>
      <div class="mh-loot"><div class="mh-loot-slots"></div><div class="mh-loot-sum"></div></div>
      <div class="mh-chips"></div>
    </div>
    <div class="mh-banner hidden"><div class="mh-banner-title"></div><div class="mh-banner-sub"></div></div>
    <div class="mh-edge"></div>
  `;
  document.body.appendChild(root);
  last = {};
  loot = {};
  // 🎒 الحقيبة زر: مغلقة في بداية كل جولة، تُفتح بلمسة وتُغلق بـ✕ أو بلمس الخريطة
  setBagOpen(false);
  root.addEventListener("click", (e) => {
    if (e.target.closest(".mh-toggle")) setBagOpen(isModeHudCollapsed());
    else if (e.target.closest(".mh-sheet-x")) setBagOpen(false);
    else if (e.target.closest(".mh-swap-yes")) loot.onSwap?.();
    else {
      const slot = e.target.closest(".mh-slot[data-idx]");
      if (slot) loot.onDrop?.(Number(slot.dataset.idx));
    }
  });
  document.addEventListener("pointerdown", closeOnOutside, true);
}

function closeOnOutside(e) {
  if (!root || isModeHudCollapsed()) return;
  if (!e.target.closest?.(".mh-sheet, .mh-toggle, .mh-swap")) setBagOpen(false);
}

function setBagOpen(open) {
  if (!root) return;
  root.classList.toggle("mh-collapsed", !open);
  const t = root.querySelector(".mh-toggle");
  t?.setAttribute("aria-expanded", String(!!open));
  t?.setAttribute("aria-label", open ? "أغلق الحقيبة" : "افتح الحقيبة");
}

/** هل الحقيبة مغلقة الآن */
export function isModeHudCollapsed() {
  return !!root?.classList.contains("mh-collapsed");
}

export function unmountModeHud() {
  clearTimeout(bannerTimer);
  if (hasDom()) document.removeEventListener("pointerdown", closeOnOutside, true);
  if (root) root.remove();
  root = null;
  loot = {};
  last = {};
  if (hasDom()) document.getElementById("mode-hud")?.remove();
}

/**
 * @param {object} s
 * @param {string} s.big        الرقم الكبير (مثل 4:59 أو 7/20)
 * @param {string} [s.bigLabel] وصف صغير قبل الرقم
 * @param {string} s.objective  الهدف الحالي بجملة قصيرة
 * @param {number} s.progress   0..1 لشريط التقدم
 * @param {Array<{icon:string,text:string,hot?:boolean}>} s.chips
 * @param {"none"|"warn"|"danger"} [s.alert] توهج حواف الشاشة
 */
export function updateModeHud(s) {
  if (!root) return;
  set(root.querySelector(".mh-big"), "big", String(s.big ?? ""));
  set(root.querySelector(".mh-big-label"), "bigLabel", s.bigLabel || "");
  set(root.querySelector(".mh-objective"), "objective", s.objective || "");
  const pct = `${Math.round(Math.max(0, Math.min(1, s.progress || 0)) * 100)}%`;
  set(root.querySelector(".mh-bar-fill"), "progress", pct, "width");
  const html = (list) => list.map((c) => `<span class="mh-chip${c.hot ? " hot" : ""}">${c.icon} ${c.text}</span>`).join("");
  const chips = s.chips || [];
  // مع الحقيبة: التفاصيل داخلها، والمهم الآن فقط (hot) يظهر فوق الخريطة. بلا حقيبة: كلها شارات صغيرة
  const hasBag = root.classList.contains("mh-has-bag");
  set(root.querySelector(".mh-chips"), "chips", html(chips), "innerHTML");
  set(root.querySelector(".mh-hot"), "hot", html(hasBag ? chips.filter((c) => c.hot) : chips), "innerHTML");
  const alertCls = `mh-edge alert-${s.alert || "none"}`;
  set(root.querySelector(".mh-edge"), "alert", alertCls, "className");
}

/** لافتة كبيرة وسط الشاشة لثانيتين تقريبًا */
export function showModeBanner(title, sub = "", tone = "gold", ms = 2200) {
  if (!root) return;
  const b = root.querySelector(".mh-banner");
  if (!b) return;
  b.querySelector(".mh-banner-title").textContent = title;
  b.querySelector(".mh-banner-sub").textContent = sub;
  b.className = `mh-banner tone-${tone}`;
  // 🔊 صوت لكل نوع حدث (أصوات audio.js المولّدة، بلا ملفات)
  const SOUND = { red: "ability", green: "collect", gold: "levelup", purple: "treasure" };
  try { window._audio?.playSound?.(SOUND[tone] || "click"); } catch { /* الصوت اختياري */ }
  // إعادة تشغيل الحركة
  void b.offsetWidth;
  b.classList.add("show");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.add("hidden"), ms);
}

export function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * سهم حول القائد يشير إلى هدف بعيد (نقطة التسليم، بوابة الكهف، صندوق).
 * يُرسم بتحويل الـ canvas الأساسي (بعد ctx.restore في world-update)، فإحداثيات
 * الشاشة = إحداثيات العالم − الكاميرا.
 */
export function drawPointer(ctx, cam, from, to, { icon = "📍", color = "#4cd964", radius = 74, minDist = 170 } = {}) {
  if (!ctx || !cam || !from || !to) return;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < minDist) return;
  const a = Math.atan2(dy, dx);
  const sx = from.x - cam.x + Math.cos(a) * radius;
  const sy = from.y - cam.y + Math.sin(a) * radius;
  const pulse = 0.65 + Math.sin(Date.now() * 0.006) * 0.25;
  ctx.save();
  ctx.globalAlpha = pulse;
  ctx.translate(sx, sy);
  ctx.save();
  ctx.rotate(a);
  ctx.fillStyle = color;
  ctx.strokeStyle = "rgba(0,0,0,0.6)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.lineTo(10, -8);
  ctx.lineTo(10, 8);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
  drawEmojiArt(ctx, icon.replace("\uFE0F", ""), 0, 0, 22);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 10px Cairo, sans-serif";
  ctx.direction = "ltr";
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "rgba(0,0,0,0.75)";
  ctx.lineWidth = 3;
  const label = `${Math.round(dist / 10)}م`;
  ctx.strokeText(label, 0, 16);
  ctx.fillText(label, 0, 16);
  ctx.restore();
}

/**
 * 🎒 محتوى الحقيبة: خانات الآثار المحمولة، وعددها على الزر، وفقاعة «استبدل؟» فوق الخريطة.
 * onDrop(idx) عند النقر على خانة ممتلئة، onSwap() عند قبول الاستبدال.
 */
export function renderLootBar(bag, { onDrop, onSwap, label = "تُحسب عند الإخراج" } = {}) {
  if (!root || !bag) return;
  loot = { onDrop, onSwap };
  const bar = root.querySelector(".mh-loot");
  const sig = JSON.stringify([bag.capacity, bag.items.map(i => i.type + i.value), bag.swapOffer?.until || 0]);
  if (bar._sig === sig) return;
  const prevCount = bar._count ?? bag.items.length;
  bar._sig = sig;
  bar._count = bag.items.length;
  // 🎒 زر الحقيبة يعرض العدد دائمًا (حتى وهي مغلقة) وينبض عند التقاط أثر
  root.classList.add("mh-has-bag");
  const n = root.querySelector(".mh-bag-n");
  if (n) n.textContent = `${bag.items.length}/${bag.capacity}`;
  const tg = root.querySelector(".mh-toggle");
  if (tg) {
    tg.classList.toggle("full", bag.items.length >= bag.capacity);
    if (bag.items.length > prevCount) {
      tg.classList.remove("bump");
      void tg.offsetWidth;
      tg.classList.add("bump");
    }
  }
  const slots = [];
  for (let i = 0; i < bag.capacity; i++) {
    const it = bag.items[i];
    slots.push(it
      ? `<button type="button" class="mh-slot full" data-idx="${i}" title="ارمِ ${it.name}"><span>${relicImgSrc(it.type) ? `<img class="mh-relic-img" src="${relicImgSrc(it.type)}" alt="" draggable="false">` : it.icon}</span><b>${it.value}</b></button>`
      : `<span class="mh-slot"></span>`);
  }
  bar.querySelector(".mh-loot-slots").innerHTML = slots.join("");
  bar.querySelector(".mh-loot-sum").textContent = bag.items.length
    ? `🎒 ${bag.value} 🪙 · ${label}`
    : "🎒 الوحوش تُسقط آثارًا · المسها لالتقاطها";
  const swap = root.querySelector(".mh-swap");
  const o = bag.swapOffer;
  if (o && bag.items[o.worstIdx]) {
    const give = bag.items[o.worstIdx];
    swap.innerHTML = `<span>ممتلئة: خذ <b>${o.ground.relic.icon}${o.ground.relic.value}</b> بدل <b>${give.icon}${give.value}</b>؟</span><button type="button" class="mh-swap-yes">استبدل</button>`;
    swap.classList.remove("hidden");
  } else {
    swap.classList.add("hidden");
  }
}

/**
 * 🏴 لوحة إجراء صغيرة عند لمس لاعب في الغارة (هجوم / إعطاء باندج).
 * actions: [{ label, tone: "red"|"green"|"gray", onClick }]
 */
export function showRaidSheet({ title, sub = "", actions = [], ms = 6000 }) {
  if (!hasDom()) return;
  document.getElementById("raid-sheet")?.remove();
  const el = document.createElement("div");
  el.id = "raid-sheet";
  el.className = "raid-sheet";
  el.innerHTML = `
    <div class="rs-title"></div>
    <div class="rs-sub"></div>
    <div class="rs-actions">${actions.map((a, i) => `<button type="button" class="rs-btn tone-${a.tone || "gray"}" data-i="${i}" ${a.disabled ? "disabled" : ""}></button>`).join("")}
      <button type="button" class="rs-btn tone-gray" data-close="1">إلغاء</button></div>`;
  el.querySelector(".rs-title").textContent = title;
  el.querySelector(".rs-sub").textContent = sub;
  el.querySelectorAll(".rs-btn[data-i]").forEach((b) => { b.textContent = actions[Number(b.dataset.i)].label; });
  document.body.appendChild(el);
  const close = () => { clearTimeout(el._t); el.remove(); };
  el.addEventListener("click", (e) => {
    const b = e.target.closest(".rs-btn");
    if (!b) return;
    if (b.dataset.i !== undefined) actions[Number(b.dataset.i)]?.onClick?.();
    close();
  });
  el._t = setTimeout(close, ms);
}

export function hideRaidSheet() {
  if (hasDom()) document.getElementById("raid-sheet")?.remove();
}

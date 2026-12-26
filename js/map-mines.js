/**
 * ⛏️ مناجم الخريطة على الشاشة: الرسم والتأثيرات فقط. من يجمع وكم يجمع يقرره الخادم
 * (server/logic/mapMines.js) برسائل: map_mines (حال المناجم)، mine_note (حالي أنا)،
 * mine_got (حصة وصلت رصيدي).
 */
import { drawEmojiArt } from "./ui/emoji-canvas.js";
import { flyToLeader } from "./combat/loot-fx.js";
import { addToPouch } from "./ui/loot-pouch.js";
import { nightLabel } from "./night-labels.js";

const LOOK = {
  gold: { name: "منجم الذهب", icon: "🪙", color: "#ffd24a" },
  salt: { name: "منجم الملح", icon: "🧂", color: "#eef6ff" },
  copper: { name: "منجم النحاس", icon: "⛏️", color: "#e08a4a" },
};
const NOTES = {
  gather: { text: "⛏️ بدأ الجمع · ابقَ داخل الدائرة", color: "#b8f28a" },
  contest: { text: "⚔️ خصم في المنجم! اهزمه لتكمل الجمع", color: "#ff8a7a" },
  empty: { text: "⏳ نضب المنجم · يعود بعد دقائق", color: "#e6d3b0" },
  capped: { text: "✅ أخذت كل حصتك من هذا المنجم اليوم", color: "#ffe08a" },
};
const RING = { idle: "255,214,120", gather: "120,220,110", contest: "255,90,70", empty: "150,140,130" };

export function applyMines(w, msg) {
  const at = performance.now();
  w._mines = { r: msg.r, max: msg.max, gatherMs: msg.gatherMs, list: (msg.list || []).filter((m) => LOOK[m.res]).map((m) => ({ ...m, at })) };
}

export function onMineNote(w, msg) {
  const now = performance.now();
  w._myMine = msg.s === "out" ? null : { id: msg.id, s: msg.s, since: now };
  const n = NOTES[msg.s];
  if (n && w.leader) w.worldFx?.push({ x: w.leader.x, y: w.leader.y - 56, text: n.text, color: n.color, life: 2.4, maxLife: 2.4 });
}

export function onMineGot(w, msg) {
  const got = msg.got || {};
  const mine = w._mines?.list.find((m) => m.id === msg.id);
  const items = [];
  const shown = {};
  for (const [res, raw] of Object.entries(got)) {
    const v = Number(raw) || 0;
    if (!(v > 0) || !LOOK[res]) continue;
    // المعروض هو ما دخل الرصيد فعلًا: قد تضاعفه الأحداث والبحوث في addRaw
    const before = Number(w.economy?.resources?.[res]);
    w.economy?.addRaw(res, v);
    const added = Number.isFinite(before) ? Math.round(w.economy.resources[res] - before) : v;
    shown[res] = added;
    for (let i = 0; i < 3; i++) items.push({ kind: res });
    if (w.leader) w.worldFx?.push({ x: w.leader.x, y: w.leader.y - 40, text: `+${added} ${LOOK[res].icon}`, color: LOOK[res].color, life: 1.2, maxLife: 1.2 });
  }
  addToPouch(w, shown);
  if (mine) {
    flyToLeader(w, mine.x, mine.y - 20, items, { spread: 40 });
    mine.hitAt = performance.now();
  }
  if (w._myMine) w._myMine.since = performance.now();
}

/** حال المنجم بالنسبة لي: يحدد لون الدائرة */
export function mineStatus(w, m) {
  if (m.back > 0) return "empty";
  if (w._myMine?.id === m.id && w._myMine.s === "gather") return "gather";
  return m.contested ? "contest" : "idle";
}

function shownMines(w) {
  return w._mines && !w._activeMode && w.mode !== "battle_royale" ? w._mines.list : [];
}

/** الدائرة على الأرض تحت الكائنات، وقوس يمتلئ حتى الحصة التالية */
export function drawMinesGround(w, ctx, now = performance.now()) {
  for (const m of shownMines(w)) {
    if (!w._isEntityVisible(m.x, m.y, 130)) continue;
    const s = mineStatus(w, m);
    const rgb = RING[s];
    const r = w._mines.r;
    const pulse = s === "contest" ? 0.5 + Math.sin(now * 0.01) * 0.5 : 0.5;
    ctx.save();
    ctx.beginPath();
    ctx.arc(m.x, m.y, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${rgb},${s === "empty" ? 0.05 : 0.1 + pulse * 0.08})`;
    ctx.fill();
    ctx.lineWidth = s === "idle" || s === "empty" ? 2.5 : 4;
    ctx.strokeStyle = `rgba(${rgb},${s === "empty" ? 0.4 : 0.65 + pulse * 0.3})`;
    ctx.setLineDash([14, 9]);
    ctx.stroke();
    if (s === "gather") {
      const k = Math.min(1, (now - w._myMine.since) / w._mines.gatherMs);
      ctx.setLineDash([]);
      ctx.lineWidth = 6;
      ctx.strokeStyle = "#d8ff9a";
      ctx.beginPath();
      ctx.arc(m.x, m.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** المنجم نفسه بعمقه بين الكائنات */
export function addMinesToSorter(w, ds) {
  for (const m of shownMines(w)) {
    if (w._isEntityVisible(m.x, m.y, 130)) ds.add(m.x, m.y, (c) => drawMine(w, c, m));
  }
}

function art(w, key) {
  const store = w._mineArt || (w._mineArt = {});
  if (!store[key] && typeof Image !== "undefined") {
    store[key] = new Image();
    store[key].src = `assets/images/map/scenery/${key}.webp`;
  }
  const im = store[key];
  return im?.complete && im.naturalWidth ? im : null;
}

function drawMine(w, ctx, m, now = performance.now()) {
  const look = LOOK[m.res];
  const s = mineStatus(w, m);
  const shake = m.hitAt && now - m.hitAt < 200 ? Math.sin(now * 0.09) * 2 : 0;
  ctx.save();
  ctx.translate(m.x + shake, m.y);
  if (s === "empty") ctx.globalAlpha = 0.55;
  const beams = art(w, "mine-beams");
  if (beams) ctx.drawImage(beams, -58, -98, 116, 116 * (beams.naturalHeight / beams.naturalWidth));
  const cart = art(w, "mine-cart");
  if (cart) ctx.drawImage(cart, 14, -34, 58, 58 * (cart.naturalHeight / cart.naturalWidth));
  // كومة المورد أمام المدخل: تصغر مع المخزون
  const piles = Math.ceil((m.stock / w._mines.max) * 5);
  const spots = [[-30, 8], [-8, 14], [-46, 18], [-22, 24], [2, 28]];
  for (let i = 0; i < piles; i++) drawEmojiArt(ctx, look.icon, spots[i][0], spots[i][1], 24);
  if (s === "gather") {
    const swing = Math.sin(now * 0.012) * 0.6;
    ctx.save();
    ctx.translate(-52, -18);
    ctx.rotate(swing);
    drawEmojiArt(ctx, "🔨", 0, 0, 30);
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  nightLabel(w, ctx, (c) => label(c, w, m, look, s, now)); // مقروءة ليلًا أيضًا
  ctx.restore();
}

function label(ctx, w, m, look, s, now) {
  const left = Math.max(0, m.back - (now - m.at));
  const secs = Math.ceil(left / 1000);
  const text = s === "empty" ? `${look.name} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : s === "contest" ? `⚔️ ${look.name} · تنافس` : look.name;
  ctx.font = "800 12px Cairo, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const tw = Math.ceil(ctx.measureText(text).width) + 18;
  const y = -118;
  ctx.fillStyle = s === "contest" ? "rgba(120,20,12,0.88)" : "rgba(40,22,8,0.82)";
  ctx.strokeStyle = look.color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(-tw / 2, y - 11, tw, 22, 11);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff3d6";
  ctx.fillText(text, 0, y + 1);
  if (s !== "empty") {
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    ctx.fillRect(-30, y + 14, 60, 5);
    ctx.fillStyle = look.color;
    ctx.fillRect(-30, y + 14, 60 * (m.stock / w._mines.max), 5);
  }
}

/** معيّن بلون المورد على الخريطة المصغّرة، وأحمر نابض عند التنافس */
export function drawMinesOnMiniMap(w, ctx, sx, sy, now = performance.now()) {
  for (const m of shownMines(w)) {
    const s = mineStatus(w, m);
    const r = s === "contest" ? 5.5 + Math.sin(now * 0.01) * 1.5 : 5;
    ctx.save();
    ctx.translate(m.x * sx, m.y * sy);
    ctx.rotate(Math.PI / 4);
    ctx.globalAlpha = s === "empty" ? 0.4 : 1;
    ctx.fillStyle = s === "contest" ? "#ff4a3a" : LOOK[m.res].color;
    ctx.strokeStyle = "rgba(40,20,5,0.9)";
    ctx.lineWidth = 1.2;
    ctx.fillRect(-r / 1.4, -r / 1.4, r * 1.4, r * 1.4);
    ctx.strokeRect(-r / 1.4, -r / 1.4, r * 1.4, r * 1.4);
    ctx.restore();
  }
}

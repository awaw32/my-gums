"use strict";

/**
 * 🚪 بوابة الخروج من الكهف — تُرسم فوق الظلام كي يراها اللاعب من بعيد.
 *
 *  - قوس صخري (props/rock-arch) وتحته درجات صاعدة نحو ضوء النهار.
 *  - مغلقة: قضبان حديدية وقفل أحمر ولافتة «تُفتح بجوهرة نادرة».
 *  - مفتوحة: ضوء ذهبي يخرج من القوس وحلقة على الأرض تبيّن مكان الوقوف.
 *  إن لم تُحمَّل صورة القوس يُرسم قوس حجري بسيط بالـ canvas.
 */

const ARCH_SRC = "assets/images/map/props/rock-arch.webp";
let archImg = null;

function getArch() {
  if (archImg || typeof Image === "undefined") return archImg;
  archImg = new Image();
  archImg.src = ARCH_SRC;
  return archImg;
}

/** نصف قطر منطقة الخروج (يطابق فحص المسافة في cave-mode.update) */
export const EXIT_RADIUS = 50;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * @param {CanvasRenderingContext2D} ctx بإحداثيات العالم
 * @param {{x:number,y:number}} exit
 * @param {{open:boolean, near?:boolean, t?:number}} st
 */
export function drawCaveExitGate(ctx, exit, { open = false, near = false, t = Date.now() / 1000 } = {}) {
  if (!ctx || !exit) return;
  const { x, y } = exit;
  const pulse = 0.5 + Math.sin(t * 3) * 0.5;
  ctx.save();

  // 🔆 هالة واسعة تخترق الظلام (ذهبية إن فُتحت، باهتة حمراء إن أُغلقت)
  const haloR = open ? 210 : 150;
  const halo = ctx.createRadialGradient(x, y - 40, 10, x, y - 40, haloR);
  halo.addColorStop(0, open ? `rgba(255, 214, 120, ${0.55 + pulse * 0.15})` : "rgba(200, 90, 60, 0.28)");
  halo.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y - 40, haloR, 0, Math.PI * 2);
  ctx.fill();

  // ⭕ حلقة على الأرض: قف هنا للخروج
  ctx.save();
  ctx.translate(x, y + 6);
  ctx.scale(1, 0.45);
  ctx.lineWidth = 5;
  ctx.setLineDash(open ? [] : [10, 8]);
  ctx.strokeStyle = open ? `rgba(255, 215, 90, ${0.55 + pulse * 0.4})` : "rgba(220, 120, 90, 0.55)";
  ctx.beginPath();
  ctx.arc(0, 0, EXIT_RADIUS + 14 + (open ? pulse * 6 : 0), 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = open ? "rgba(255, 215, 90, 0.16)" : "rgba(0, 0, 0, 0.25)";
  ctx.fill();
  ctx.restore();

  // 🪨 القوس الصخري
  const W = 190;
  const H = 148;
  const ax = x - W / 2;
  const ay = y - H + 18;
  // فتحة القوس: ضوء النهار أو ظلمة خلف القضبان
  const gx = x - 34;
  const gy = y - 92;
  const gw = 68;
  const gh = 88;
  const inner = ctx.createLinearGradient(0, gy, 0, gy + gh);
  if (open) {
    inner.addColorStop(0, "#fff6d8");
    inner.addColorStop(0.55, "#ffd77a");
    inner.addColorStop(1, "#c98a2e");
  } else {
    inner.addColorStop(0, "#0c0a10");
    inner.addColorStop(1, "#231a22");
  }
  ctx.fillStyle = inner;
  ctx.beginPath();
  ctx.moveTo(gx, gy + gh);
  ctx.lineTo(gx, gy + 30);
  ctx.quadraticCurveTo(x, gy - 22, gx + gw, gy + 30);
  ctx.lineTo(gx + gw, gy + gh);
  ctx.closePath();
  ctx.fill();

  // درجات صاعدة نحو الضوء
  ctx.fillStyle = open ? "rgba(120, 80, 30, 0.55)" : "rgba(0, 0, 0, 0.45)";
  for (let i = 0; i < 4; i++) {
    const sw = gw - 6 - i * 8;
    ctx.fillRect(x - sw / 2, gy + gh - 8 - i * 11, sw, 4);
  }

  const img = getArch();
  if (img && img.complete && img.naturalWidth) {
    ctx.drawImage(img, ax, ay, W, H);
  } else {
    ctx.fillStyle = "#8a7356";
    ctx.strokeStyle = "#4a3a28";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 66, y);
    ctx.lineTo(x - 66, gy + 20);
    ctx.quadraticCurveTo(x, gy - 60, x + 66, gy + 20);
    ctx.lineTo(x + 66, y);
    ctx.lineTo(x + 36, y);
    ctx.lineTo(x + 36, gy + 30);
    ctx.quadraticCurveTo(x, gy - 22, x - 36, gy + 30);
    ctx.lineTo(x - 36, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (!open) {
    // قضبان حديدية + قفل
    ctx.strokeStyle = "#3b3b44";
    ctx.lineWidth = 4;
    for (let i = 0; i < 5; i++) {
      const bx = gx + 8 + i * ((gw - 16) / 4);
      ctx.beginPath();
      ctx.moveTo(bx, gy + 6);
      ctx.lineTo(bx, gy + gh);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(gx + 2, gy + 34);
    ctx.lineTo(gx + gw - 2, gy + 34);
    ctx.stroke();
    ctx.font = "22px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("🔒", x, gy + 58);
  }

  // 🏷️ لافتة فوق القوس
  const label = open ? "المخرج" : "المخرج مغلق";
  const sub = open ? (near ? "اقترب أكثر…" : "قف داخل الدائرة للخروج") : "يُفتح بجوهرة نادرة 💎 أو بهزيمة الحارس";
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "900 17px Cairo, sans-serif";
  const lw = Math.max(ctx.measureText(label).width + 44, 96);
  const ly = ay - 14;
  roundRect(ctx, x - lw / 2, ly - 15, lw, 30, 15);
  ctx.fillStyle = open ? "rgba(46, 26, 6, 0.92)" : "rgba(30, 18, 18, 0.9)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = open ? "#ffd75a" : "#c0634a";
  ctx.stroke();
  ctx.fillStyle = open ? "#ffd75a" : "#f0b8a8";
  ctx.fillText(`🚪 ${label}`, x, ly + 1);
  ctx.font = "800 11px Cairo, sans-serif";
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(0, 0, 0, 0.8)";
  ctx.strokeText(sub, x, ly + 26);
  ctx.fillStyle = "#ffe9c2";
  ctx.fillText(sub, x, ly + 26);

  ctx.restore();
}

"use strict";

/**
 * ⚪ وميض الضربة: نسخة بيضاء من صورة الكائن (صورته نفسها بلا خلفية) تُرسم فوقه.
 * لوحة مشتركة واحدة صغيرة تكفي لأن الوميض يدوم أجزاء من الثانية لعدد قليل من الكائنات.
 */
let _canvas = null;
let _ctx = null;

function scratch(w, h) {
  if (!_canvas) {
    if (typeof document === "undefined") return null;
    _canvas = document.createElement("canvas");
    _ctx = _canvas.getContext?.("2d") || null;
  }
  if (!_ctx) return null;
  if (_canvas.width < w) _canvas.width = w;
  if (_canvas.height < h) _canvas.height = h;
  return _ctx;
}

export function drawFlashed(ctx, img, x, y, w, h, alpha, color = "#ffffff") {
  if (!(alpha > 0.02) || !img) return;
  const cw = Math.max(1, Math.ceil(w));
  const ch = Math.max(1, Math.ceil(h));
  const sc = scratch(cw, ch);
  if (!sc) return;
  sc.save();
  sc.globalCompositeOperation = "source-over";
  sc.clearRect(0, 0, cw, ch);
  sc.drawImage(img, 0, 0, cw, ch);
  sc.globalCompositeOperation = "source-in";
  sc.fillStyle = color;
  sc.fillRect(0, 0, cw, ch);
  sc.restore();
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * Math.min(1, alpha);
  ctx.drawImage(_canvas, 0, 0, cw, ch, x, y, w, h);
  ctx.globalAlpha = prev;
}

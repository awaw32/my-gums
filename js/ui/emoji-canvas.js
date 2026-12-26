/**
 * 🎨 emoji-canvas.js — نفس رسومات طقم الأيقونات (emoji-icons.js) على لوحة الخريطة.
 * الاستبدال التلقائي يعمل على الـDOM فقط، فكانت القافلة والنجدة وعلامة الزعيم تُرسم
 * على الخريطة برموز نظام الجوال. حتى تصل الصورة (أو إن غابت) يُرسم الرمز نفسه.
 */
import { emojiIconSrc } from "./emoji-icons.js";

const _img = new Map();

function load(emoji) {
  if (_img.has(emoji)) return _img.get(emoji);
  if (typeof Image === "undefined") return null;
  const src = emojiIconSrc(emoji);
  let im = null;
  if (src) {
    im = new Image();
    im.src = src;
  }
  _img.set(emoji, im);
  return im;
}

/** يرسم أيقونة الرمز وسطها عند (x, y) وضلعها size. flip تعكسها أفقيًا. true = رُسمت الصورة */
export function drawEmojiArt(ctx, emoji, x, y, size, { flip = false } = {}) {
  const im = load(emoji);
  ctx.save();
  ctx.translate(x, y);
  if (im && im.complete && im.naturalWidth) {
    const k = size / Math.max(im.naturalWidth, im.naturalHeight);
    const w = im.naturalWidth * k, h = im.naturalHeight * k;
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(im, -w / 2, -h / 2, w, h);
    ctx.restore();
    return true;
  }
  ctx.font = `${Math.round(size * 0.8)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, 0, 0);
  ctx.restore();
  return false;
}

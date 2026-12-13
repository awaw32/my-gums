"use strict";

/**
 * 🛡️ واحة الأمان: معين (شكل الحصن المرسوم بمنظور 2.5D) أو مستطيل قديم.
 * z = { x, y, w, h, shape? } — x,y,w,h صندوق الإحاطة. مطابق لـ pointInSafeZone في js/world-ground.js.
 */
function pointInSafeZone(z, x, y) {
  if (!z || !(z.w > 0) || !(z.h > 0)) return false;
  if (z.shape === "diamond") {
    const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
    return Math.abs(x - cx) / (z.w / 2) + Math.abs(y - cy) / (z.h / 2) <= 1;
  }
  return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h;
}

/** المعين في مركز الخريطة بنصف عرض 240 ونصف ارتفاع 132 (فناء الحصن وأسواره) */
function makeSafeZone(worldW, worldH, hw = 240, hh = 132) {
  return { x: worldW / 2 - hw, y: worldH / 2 - hh, w: hw * 2, h: hh * 2, shape: "diamond" };
}

module.exports = { pointInSafeZone, makeSafeZone };

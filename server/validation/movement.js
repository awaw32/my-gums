"use strict";

const MAX_SPEED_PX_PER_SEC = 450; // يغطي سرعة البطل (140) + البونص + تذبذب حزم الشبكة
const MAX_SPEED_PER_UPDATE_5S = 1200;
const MIN_BURST_WINDOW_SEC = 0.25; // يمنع الرفض الوهمي عند وصول حزمتين متلاصقتين (5-20ms)
// 🗺️ عالم اللاعب الحقيقي 2400×2400 بفاصل 0…2400 ( js/world.js W=H=2400 ) وليس
// منظوماً حول الصفر. القيمة القديمة WORLD_W/2=1600 كانت تسمح بـ ±1584 فقط، أي
// تُرفض إحداثيات x/y > 1584 على الخريطة الرئيسية و map برال 0…2000.
// ملاحظة: server/config.js يحمل الآن WORLD_W/H = 2400 مطابقة لهذه القيم (كان 3200).
// لا نستورد config هنا عمداً: تحميله يُنشئ ملف سر JWT كأثر جانبي عند التشغيل والاختبار.
const MAP_W = 2400;
const MAP_H = 2400;
const MIN_COORD = 16;
const MAX_X = MAP_W - 16; // 2384
const MAX_Y = MAP_H - 16; // 2384

function clampPosition(x, y) {
  return {
    x: Math.max(MIN_COORD, Math.min(MAX_X, x)),
    y: Math.max(MIN_COORD, Math.min(MAX_Y, y)),
  };
}

function validatePosition(newX, newY, lastX, lastY, timeDeltaMs) {
  if (typeof newX !== "number" || typeof newY !== "number" || !isFinite(newX) || !isFinite(newY)) {
    return { valid: false, reason: "invalid coordinates" };
  }
  const dx = newX - lastX;
  const dy = newY - lastY;
  const dist = Math.sqrt(dx * dx + dy * dy);
  const effectiveSec = Math.max(MIN_BURST_WINDOW_SEC, (Number(timeDeltaMs) || 0) / 1000);
  const maxDist = Math.min(MAX_SPEED_PER_UPDATE_5S, effectiveSec * MAX_SPEED_PX_PER_SEC);
  if (dist > maxDist) {
    return { valid: false, reason: `movement too fast: ${Math.round(dist)} > ${Math.round(maxDist)}` };
  }
  return { valid: true, clamped: clampPosition(newX, newY) };
}

module.exports = { validatePosition, clampPosition, MAX_SPEED_PER_UPDATE_5S, MAX_SPEED_PX_PER_SEC };

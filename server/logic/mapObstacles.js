"use strict";

/**
 * server/logic/mapObstacles.js
 * 🪨 صخور ومعالم الخريطة المفتوحة (مطابقة لـ MAP_OBSTACLES في js/world.js).
 * الخادم يحتاجها ليضع صناديق الكنز بعيدًا عنها: صندوق داخل صخرة أو ملاصق لها
 * كان لا يبلغه القائد فيعلق عنده هو وجيشه. الاختبار يتأكد من تطابق القائمتين.
 */

const MAP_OBSTACLES = Object.freeze([
  { x: 420, y: 380, r: 95 },
  { x: 780, y: 520, r: 70 },
  { x: 1150, y: 290, r: 110 },
  { x: 1420, y: 680, r: 85 },
  { x: 1680, y: 410, r: 65 },
  { x: 1950, y: 850, r: 120 },
  { x: 620, y: 920, r: 75 },
  { x: 1720, y: 1080, r: 100 },
  { x: 2100, y: 1450, r: 80 },
  { x: 450, y: 1550, r: 70 },
  { x: 890, y: 1680, r: 95 },
  { x: 1280, y: 1820, r: 65 },
  { x: 1600, y: 1590, r: 85 },
  { x: 350, y: 350, r: 40 },
  { x: 1100, y: 250, r: 50 },
  { x: 1850, y: 380, r: 45 },
  { x: 250, y: 800, r: 35 },
  { x: 2050, y: 900, r: 55 },
  { x: 400, y: 1480, r: 40 },
  { x: 1500, y: 1900, r: 48 },
  { x: 2100, y: 1500, r: 42 },
  { x: 750, y: 750, r: 30 },
  { x: 1600, y: 600, r: 35 },
  { x: 1900, y: 1960, r: 75 },
  { x: 330, y: 1960, r: 70 },
  { x: 2130, y: 260, r: 45 },
  { x: 820, y: 2160, r: 70 },
]);

/** هل النقطة داخل صخرة أو أقرب إليها من clearance؟ */
function nearObstacle(x, y, clearance = 0, list = MAP_OBSTACLES) {
  for (const o of list) if (Math.hypot(x - o.x, y - o.y) < o.r + clearance) return true;
  return false;
}

module.exports = { MAP_OBSTACLES, nearObstacle };

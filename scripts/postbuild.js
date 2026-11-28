"use strict";
/**
 * نسخ الأصول الثابتة إلى dist بعد `vite build`.
 *
 * سابقًا كان هذا أمرًا مضمّنًا في package.json يفشل بالكامل إذا غاب ملف واحد
 * (`ENOENT: lstat robots.txt`) — وهذا ما أوقف بناء الإنتاج مرة كاملة.
 * الآن كل ملف يُنسخ باستقلال: المفقود يُتخطّى مع تحذير، ولا يُسقط البناء.
 */
const fs = require("fs");
const path = require("path");

const COPIES = [
  ["config", "dist/config", { recursive: true }],
  ["sw.js", "dist/sw.js"],
  ["assets/images", "dist/assets/images", { recursive: true }],
  ["img", "dist/img", { recursive: true }],
  ["privacy.html", "dist/privacy.html"],
  ["terms.html", "dist/terms.html"],
  ["manifest.json", "dist/manifest.json"],
  ["robots.txt", "dist/robots.txt"],
  ["sitemap.xml", "dist/sitemap.xml"],
];

// ملفات اختيارية: غيابها لا يُعدّ خطأ (robots/sitemap تُضاف لاحقًا مثلًا)
const OPTIONAL = new Set(["robots.txt", "sitemap.xml"]);

let failed = false;
for (const [src, dest, opts] of COPIES) {
  try {
    if (!fs.existsSync(src)) {
      if (OPTIONAL.has(src)) {
        console.warn(`[postbuild] تخطّي (غير موجود): ${src}`);
        continue;
      }
      console.warn(`[postbuild] تحذير — المصدر غير موجود: ${src}`);
      failed = true;
      continue;
    }
    fs.cpSync(src, dest, { force: true, ...(opts || {}) });
    console.log(`[postbuild] ${src} → ${dest}`);
  } catch (err) {
    console.error(`[postbuild] فشل نسخ ${src}: ${err.message}`);
    failed = true;
  }
}

if (failed) {
  console.error("[postbuild] انتهى بتحذيرات — تحقّق من الملفات أعلاه.");
  process.exit(1);
}
console.log("[postbuild] تمّ.");

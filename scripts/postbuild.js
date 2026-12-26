"use strict";
/**
 * نسخ الأصول الثابتة بعد `vite build`.
 *
 * لماذا سكربت منفصل: سابقًا كان أمرًا مضمّنًا في package.json يسقط بالكامل
 * إذا غاب ملف واحد (`ENOENT: lstat robots.txt`) — أوقف بناء الإنتاج مرة.
 *
 * DIST_DIR: مجلد الإخراج (افتراضي "dist"). يستخدمه scripts/auto-deploy.sh
 * لبناء نسخة جديدة في "dist-next" قبل تبديلها، كي لا يرى اللاعبون بناءً نصف مكتمل.
 */
const fs = require("fs");
const path = require("path");

const DIST = process.env.DIST_DIR || "dist";

const COPIES = [
  ["config", `${DIST}/config`, { recursive: true }],
  ["sw.js", `${DIST}/sw.js`],
  ["assets/images", `${DIST}/assets/images`, { recursive: true }],
  ["assets/audio", `${DIST}/assets/audio`, { recursive: true }],
  ["img", `${DIST}/img`, { recursive: true }],
  ["privacy.html", `${DIST}/privacy.html`],
  ["terms.html", `${DIST}/terms.html`],
  ["manifest.json", `${DIST}/manifest.json`],
  ["robots.txt", `${DIST}/robots.txt`],
  ["sitemap.xml", `${DIST}/sitemap.xml`],
];

// ملفات اختيارية: غيابها ليس خطأ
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
    fs.mkdirSync(path.dirname(dest), { recursive: true });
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

// بصمة البناء — تُقرأ من /health. بلا امتداد، فلا تُخدم عبر HTTP.
try {
  const { execSync } = require("child_process");
  let commit = "unknown";
  try { commit = execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim(); } catch {}
  const info = { commit, builtAt: new Date().toISOString() };
  fs.writeFileSync(path.join(DIST, ".build-info"), JSON.stringify(info), "utf8");
  console.log(`[postbuild] .build-info ${commit}`);
  // 🔖 ختم رقم البناء في عامل الخدمة: مخزن صور جديد لكل نشر
  const swPath = path.join(DIST, "sw.js");
  const stamp = commit === "unknown" ? String(Date.now()) : commit;
  fs.writeFileSync(swPath, fs.readFileSync(swPath, "utf8").replace("'__BUILD__'", `'${stamp}'`), "utf8");
} catch (err) {
  console.warn(`[postbuild] تعذّر كتابة .build-info: ${err.message}`);
}

console.log("[postbuild] تمّ.");

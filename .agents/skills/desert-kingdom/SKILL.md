---
name: desert-kingdom
description: Strict architectural rules, red lines, story progression, economy (UPS), art direction, and future roadmap for «ملك الصحراء» (Desert Kingdom). Always read before modifying game code, UI, or story.
---

# 🏜️ القواعد الصارمة ودستور التطوير — «ملك الصحراء» (Desert Kingdom)

> هذا الملف هو المرجع الإلزامي لأي مطوّر أو وكيل يعمل على المشروع. هدفه حماية ما تم بناؤه، الحفاظ على الهوية والنسق، وضمان أن كل تطوير جديد يصبّ في الخطة الصحيحة.

---

## 1. 🚫 الخطوط الحمراء (ممنوع المساس بها أو تخريبها)

1. **محرّك الحركة والتحكم في العالم:**
   - لا تلمس `js/pathfinding.js`، `js/world-interaction.js`، `js/engine.js` إلا بإذن صريح عند إصلاح عطب مباشر فيها.
2. **فصل المنطق عن الواجهة:**
   - منطق الاقتصاد، القتال، القوة، القصة، والقرية يعيش في `js/*.js` فقط.
   - `js/ui/*` (بما فيها `js/ui/desert-kingdom-ui.js`) **طبقة عرض فقط** — تستدعي الدوال القائمة ولا تحسب معادلات اقتصاد أو قتال من الصفر.
3. **معادلة القوة الموحّدة (`UPS`):**
   - المصدر الوحيد للقوة هو `js/power-score.js`.
   - كل بوابات اللعبة (وحوش القرى، الواحات، غارات التحالف، الفصول، الإنجازات) مضبوطة على مقياس `UPS` (من ≈5,700 للاعب الجديد إلى ≈1.4M).
   - `economy.pvpPenalty` مستقل عن `economy.multiplier` (جوهرة القوة ترفع الدخل ولا تضخّم القوة).
4. **ثبات الشريط العلوي والأزرار القديمة:**
   - الشريط العلوي `#top-bar` يبقى **صفّين فقط** وبلا تمرير أفقي (`scrollWidth == clientWidth`). الموارد الثانوية وتفصيل القوة مكانهما داخل **المحفظة**.
   - لا تحذف `#quick-panel` و`.legacy-actions` من `index.html` لأن `main.js` يربطهما بالمعرّف.
5. **تطابق العميل والخادم (Parity):**
   - أي تعديل على غنائم الزعماء (`epic-bosses.js` ↔ `server/logic/combatResolver.js`)، مباني المملكة (`kingdom-buildings.js` ↔ `server/db/buildings.js`)، أو أسعار الصرف يجب أن يمرّ باختبارات التطابق.
6. **نظام الأسلحة ونجومها:**
   - صور الأسلحة الست (`assets/images/weapons/w1.webp`–`w6.webp`) وطبقات الترقية (`0`–`5` نجوم) و`UPGRADE_COSTS` و`WEAPON_COMBAT_STATS` ثابتة ومتطابقة مع الخادم.
7. **قاعدة الموارد:**
   - لا مورد بلا مصدر ومصرف فعلي، وكل مورد جديد يدخل `WALLET_GROUPS` و`RES_NOTES` في `desert-kingdom-ui.js`.

---

## 2. 📜 القصة والتسلسل الإجباري (`js/story.js` و`js/story-manager.js`)

إكمال أي فصل يخضع لترتيب صارم في `StoryManager.getChapterBlockReason()`:
1. **قرية الفصل (`wrong_village`)** ← 2. **اكتمال مباني القرية (`buildings`)** ← 3. **المستوى المطلوب (`level`)** ← 4. **هزيمة زعيم الفصل (`boss`)**.

| الفصل | القرية | المستوى | الزعيم | ملاحظة |
|---|---|---|---|---|
| 1 | `wadi` (الواحة) | 1 | `wadi_boss` (ذئب الواحة 🐺) | أصول 2.5D مكتملة ومفعّلة |
| 2 | `palace_ruins` (أطلال القصر) | 15 | `palace_boss` (حارس القصر) | أصول `.webp` جاهزة وتحتاج تفعيل `PLOT_GEOM` خاص بها |
| 3 | `mountain` (قلعة الجبل) | 30 | `mountain_boss` | ما زالت SVG — تحتاج أصول `.webp` |
| 4 | `plains` (السهول الواسعة) | 50 | `plains_boss` | ما زالت SVG — تحتاج أصول `.webp` |
| 5 | `throne` (قصر الملك) | 75 | `final_boss` (صقر الصحراء) | ما زالت SVG — تحتاج أصول `.webp` |
| 6 | `throne` (الخاتمة `isEpilogue`) | 100 | بلا زعيم | لا يكرّر مكافأة إكمال قرية العرش |

---

## 3. 🎨 الهوية البصرية وتوافق الشاشات

* **النمط البصري:** Sandstone & Gold (لوح رملي/عاجي `#fbf4e2`، حواف ذهبية، خطوط عربية واضحة، أيقونات موارد حقيقية `.png`/`.webp`).
* **ثبات الأبعاد:**
  * `.app-shell` محصور بعرض أقصى `480px` ومتمركز أفقياً بارتفاع `100dvh`.
  * لوحة القرية `#dk-lands-canvas` تُحسب عبر `layoutLandsCanvas()` بنسبة ثابتة `1080×1920`، وأحواض المباني تُضبط كنِسَب مئوية داخل `PLOT_GEOM` الخاص بكل قرية (وليس جدولاً عاماً مشتركاً).
  * أي نافذة منبثقة مثبتة (`position: fixed`) مثل `.dk-sheet` و`.dk-wallet-panel` تُحصر بـ `max-width: 480px` وتُراعى فيها هوامش النوتش `env(safe-area-inset-*)` والوضع الأفقي القصير (`max-height: 540px`).
* **الطبقات (`z-index`) وSW:**
  * النوافذ المنبثقة فوق الشريط السفلي تُغرس في `document.body` (`z-index: 1200`) خارج `#screen-content`.
  * عند إضافة صور `.webp` أو تحديث أصول ثابتة، تأكد من `sw.js` (`CACHE_VERSION`) و`server/config.js` (`STATIC_EXTS`).

---

## 4. 🗺️ المخطط المستقبلي (Roadmap)

1. **تفعيل القرية 2 (`palace_ruins`)** بضبط `PLOT_GEOM` خاص بها وربط `palace_ruins-bg.webp` و`b1.webp`–`b4.webp`.
2. **توليد وربط أصول 2.5D للقرى 3 و4 و5** (`mountain`, `plains`, `throne`).
3. **إعادة تصميم الشاشات المتبقية** (السوق/المتجر، المهام، الإنجازات) بنفس مستوى بطاقات القرية وساحة الجيش.
4. **اختبار التقدّم الطويل** (المستوى 1 ← 100) وتحديث `README.md` ليطابق الواقع.

> القائمة الكاملة المرتبة بالأولوية في `docs/ROADMAP.md`.

---

## 5. ✅ بوابة الجودة قبل أي اعتماد أو رفع

```powershell
npx vitest run    # التأكد من نجاح الاختبارات (خاصة power-score, progression, story-system, parity)
npm run build     # التأكد من نجاح حزمة Vite بدون أخطاء
```

---

## 6. 🚀 بيئة الإنتاج والاستضافة (مرجع `docs/DEPLOYMENT.md`)

- **الدومين:** `https://d-king.online` و `https://www.d-king.online` (توافق `https://` و `wss://` خلف Caddy Reverse Proxy).
- **السيرفر:** Hostinger VPS `KVM 1` (`1 vCPU`, `4 GB RAM`, Ubuntu 24.04, Node.js v22, PM2 باسم `my-gums` على `localhost:3000`).
- **قاعدة البيانات:** SQLite محلية مع نسخ احتياطي في `data/backups/` (بدون MongoDB).
- **الشات الصوتي المستقبلي:** ممنوع تمرير بث الصوت عبر Node.js — استخدم WebRTC (P2P) أو خدمة خارجية (LiveKit / Agora).
- **أمر التحديث على السيرفر:** `cd /var/www/my-gums && git pull && npm install && npm run build && pm2 restart my-gums`.

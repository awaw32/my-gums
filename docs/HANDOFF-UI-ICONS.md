# تسليم عمل: توحيد الواجهات + طقم الأيقونات

> آخر تحديث: 2026-11-28 · الفرع `main` · آخر كوميت مدفوع `d3ea785` (منشور على الإنتاج فعلياً).

## ما تم إنجازه (مُدفوع ومُنشور)

### 1. توحيد تصميم السوق / المهام / الإنجازات — مكتمل ✅
- `js/ui/ui-kingdom-screens.js` — يعيد بناء «هيكل» الشاشات الثلاث على نمط `.dk-screen` + `.dk-title-bar` الموحّد، ويترك كل منطق العرض القديم يعمل عبر نفس المعرّفات (`#achievements-list` · `#quests-content` · `#market-content` · `#market-total-listings` …).
- `css/style-10-screens.css` — بطاقات عاجية بإطار ذهبي، كبسولة عدّاد، حالات فراغ.
- `index.html` — يربط `css/style-10-screens.css` بعد `style-09-kingdom.css`.
- `config/images.missing.js` — مفاتيح `screenMarket` · `screenQuests` · `screenAchievements` (الملفات في `assets/images/ui/screen_*.jpg`).
- `js/ui/ui-core.js` — يستدعي `injectKingdomScreens(GameUI)` قبل تعريف الشاشات.

### 2. أيقونات العناصر الحقيقية في السوق — مكتمل ✅
- `js/ui/ui-item-icons.js` — خريطة `itemId → assets/images/items/*.png`.
- `assets/images/items/iron_sword.png` — أُعيد رسمها إلى 96×96 على خلفية بيضاء.
- في CSS: `mix-blend-mode: multiply` يذيب خلفية الأيقونة البيضاء في العاج بلا حواف.

### 3. طقم أيقونات موحّد بدل الإيموجي — **الأصول جاهزة، الربط لم يتم** ⚠️
- `assets/images/ui/emoji/` — **23 أيقونة** مولّدة 96×96 بخلفية بيضاء موحّدة:
  `shield, swords, cash, check, cross, crown, star, palace, target, trophy, refresh, palm, warning, fist, crate, medal, fire, dunes, hourglass, handshake, gift, skull, chart`
- `js/ui/emoji-icons.js` — **مكتوبة وجاهزة لكن غير مستوردة من أي ملف**:
  - `EMOJI_ICON` خريطة إيموجي → مسار (يستخدم أيضاً أصولاً موجودة: `resources/gold_32.png` · `items/bandage.png` …).
  - `renderEmojiIcons(root, {size})` يستبدل الإيموجي في أي DOM بـ`<img>`.
  - `installEmojiIcons()` + `uninstallEmojiIcons()` مع MutationObserver للمحتوى المرسوم لاحقاً.
  - أي إيموجي غير موجود في الخريطة **يبقى إيموجي** (لا فقدان معلومات).

## المتبقي — بالترتيب

### أ) توصيل طقم الأيقونات (أولوية 1)
1. في `js/main.js` بعد أول رسم للواجهة (حيث تُنشأ `GameUI` وتُرسم الشاشة)، استورد واستدعِ:
   ```js
   import { installEmojiIcons } from './ui/emoji-icons.js';
   installEmojiIcons({ size: 16 });
   ```
2. أضف قاعدة CSS صغيرة (`css/style-10-screens.css` أو ملف جديد):
   ```css
   .ui-emoji-icon { width: 1em; height: 1em; object-fit: contain;
     mix-blend-mode: multiply; pointer-events: none; }
   ```
   ملاحظة: `mix-blend-mode` يصلح على الخلفيات العاجية، **لا** تستخدمه على خلفيات داكنة — استخدم `filter: none` أو أخفِ الخلفية هناك.
3. اكتب اختباراً في `tests/` يتحقق من: (أ) `renderEmojiIcons` يستبدل ✅ داخل نص عادي، (ب) لا يلمس `<script>`/`<input>`، (ج) الإيموجي غير المعروف يبقى كما هو، (د) `uninstall` يوقف المراقبة.
4. **لا تشغّل `installEmojiIcons` قبل كتابة الاختبار** — MutationObserver على `document.body` يمسّ كل شيء، وخطؤه يكسر كل الواجهة.

### ب) تكملة تغطية الإيموجي (~180 رمزاً متبقياً)
- حصر التكرار الحالي: سكربت مشابه لـ
  `/[\p{Extended_Pictographic}]/gu` عبر `js/**/*.js`.
- الأكثر استخداماً بعد المدعوم الآن: `🏰 🏺 🌊 🕯 👹 🍖 🌵 🐪 🐺 🦂 ⏱ 🎒 🛒 🔒 🔓 📖 📚 🔬 🧠 🚪 🗺 👥 🐉 🦅 ❤`
- أعِد نفس نمط التوليد: «Flat vector game UI icon: …, pure white background, fills 78% of square frame, no text, no border, no drop shadow» ثم عالجها إلى 96×96 (قصّ bbox + خلفية بيضاء) — السكربت المستخدم كان يحذف تلقائياً، أعد كتابته.
- أضف المفاتيح إلى `EMOJI_ICON` فقط — لا حاجة لتعديل أي شاشة.

### ج) إعادة تصميم صفحة المخزون (لم تبدأ)
- الملفات: `js/inventory.js` (38 إيموجي، منطق + عرض) و`js/ui/*`.
- المصدر الحالي للعرض: `buildInventory`/`renderInventory` داخل `js/inventory.js` — اقرأه أولاً.
- استخدم نفس هيكل `js/ui/ui-kingdom-screens.js` (شريط عنوان + لوحة + شريط أدوات + جسم)، وأيقونات العناصر الحقيقية من `js/ui/ui-item-icons.js`، وأيقونات الموارد من `assets/images/resources/*_32.png`.
- فئات المخزون اليوم: أسلحة · دروع · مستهلكات · موارد · خاص — راجع `INVENTORY_CATEGORIES` في `js/inventory.js`.

## قواعد لا تُخالَف
- بوابة الجودة قبل كل رفع: `npx vitest run` ثم `npm run build`.
- أي مفتاح حفظ جديد من العميل → أضفه إلى `server/validation/player.js` وإلا رُفض الحفظ بصمت (مخطط `.strict()`).
- النشر تلقائي: `git push` فقط، وكرون `auto-deploy.sh` يسحب ويبني ويبدّل ويُعيد التشغيل. تحقّق من:
  `https://d-king.online/health` — الحقل `build` يجب أن يساوي آخر كوميت.
- لا تعدّل `js/pathfinding.js` · `js/world-interaction.js` · `js/engine.js` إلا لعطب مباشر.
- الوكيل **لا يستطيع** تنفيذ SSH (يُرجع 255 بلا مخرجات). لا تُهدر وقتاً عليه.

## حالة التحقق عند التسليم
- `npx vitest run` → **779 اختباراً / 71 ملفاً، كلها ناجحة**.
- `npm run build` → ناجح.
- `https://d-king.online/health` → `{"status":"ok", "build":"d3ea785"}` — أي أن ما دُفع منشور فعلياً.

# نص تسليم وكيل آخر — ربط الصور بالشخصيات والأشياء

> **الاستخدام:** انسخ القسم «① التعليمات» وما بعده وأرسله للوكيل. الملف مكتوب ليكون
> مرجعًا كاملًا بلا حاجة لسؤالك.

---

## ① التعليمات (انسخ من هنا)

**المهمة:** لدينا صور أصول جاهزة/مولّدة، ومطلوب وضع كل صورة في مسارها الصحيح داخل
المشروع ثم ربطها بالشخصية أو العنصر الذي تخصّه، حتى تظهر فعليًا في اللعبة.

**المشروع:** `my-gums` — لعبة استراتيجية صحراوية عربية «ملك الصحراء / Desert Kingdom».
الواجهة عربية RTL، الكود JavaScript بلا bundler (سكربتات عادية + ES modules متجاورة).

**قواعد لا تُخالف:**
1. **لا تعدّل أي صورة موجودة ولا تحذفها.** كل العمل «إضافة» فقط.
2. لا تُغيّر أسماء ملفات قائمة، ولا مسارات مُشار إليها في `config/images.js`.
3. لا تُغيّر أبعاد الصور القائمة (96×96 للبورتريهات، 32×32 للأيقونات).
4. الأسماء **حساسة لحالة الأحرف** (المشروع قد يُنشر على Linux).
5. لا تُنشئ نظام صور ثانيًا: استخدم `ImageResolver` القائم.

**العُرف المتبع في المشروع (اتّبعه حرفيًا):**

| النوع | اسم الملف | المفتاح في الكود | المقاس | الصيغة |
|---|---|---|---|---|
| بورتريه شخصية | `snake_case_96.png` | `kebab-case` | 96×96 | PNG |
| زعيم | `snake_case_96.png` | `kebab-case` | 96×96 | PNG |
| أيقونة مورد | `snake_case_32.png` | `camelCaseIcon` | 32×32 | PNG |
| عنصر واجهة | `snake_case.png` | `camelCase` | 1024×1024 | PNG |

سابقة قائمة يجب محاكاتها: الملف `assets/images/monsters/scorpion_elite_96.png`
مربوط بالمفتاح `"scorpion-elite"`.

---

## ② أين تقع الصور في المشروع

```
assets/images/
├── army/          بورتريهات جيش اللاعب والعدو   96×96
├── monsters/      بورتريهات الوحوش والأعداء      96×96
├── bosses/        (جديد) بورتريهات الزعماء       96×96   ← المجلد غير موجود، أنشئه
├── resources/     أيقونات الموارد                32×32
├── items/         أيقونات أدوات المخزون          48×48   (مكتملة — لا تلمس)
├── upgrades/      أيقونات الترقيات              120×120  (مكتملة — لا تلمس)
├── ui/            (جديد) عناصر الواجهة          1024×1024
├── buildings/     مباني القرى (SVG/webp)         — لا تلمس
└── bg/            خلفيات القرى (SVG)             — لا تلمس
```

**الأصول المرجعية (موجودة ومربوطة — لا تلمسها):**

| الملف | المفتاح | يظهر في |
|---|---|---|
| `army/leader-player.png` | `leader-player` | قائد اللاعب على الخريطة (`js/world-render.js:51`) |
| `army/soldier-player.png` | `soldier-player` | جنود اللاعب على الخريطة (`js/world-render.js:105`) |
| `army/leader-enemy.png` | `leader-enemy` | قائد العدو |
| `army/soldier-enemy.png` | `soldier-enemy` | جنود العدو |
| `army/bandit-br.png` | `bandit-br` | قطاع طرق وضع Battle Royale |
| `army/avatar-player.png` | `avatar-player` | أفاتار اللاعب (36×36 في الشريط) |
| `monsters/monster-1-wolf.png` | `monster-1` | الذئب — **البديل الافتراضي** لأي عدو غير مربوط |
| `monsters/monster-2-shadow.png` | `monster-2` | محارب الظل |
| `monsters/monster-3-chief.png` | `monster-3` | زعيم الرمال |
| `monsters/scorpion_elite_96.png` | `scorpion-elite` | عقرب النخبة |
| `monsters/sand_dragon_96.png` | `sand-dragon` | تنين الرمال |
| `monsters/giant_sand_96.png` | `giant-sand` | عملاق الرمال |
| `monsters/mystic_mage_96.png` | `mystic-mage` | ساحر غامض |
| `monsters/thief_assassin_96.png` | `thief-assassin` | لص قاتل |
| `army/warrior_scimitar_96.png` | `warrior-scimitar` | مقاتل السيف |
| `army/archer_desert_96.png` | `archer-desert` | رامي الصحراء |
| `army/healer_oasis_96.png` | `healer-oasis` | معالج الواحة |
| `army/camel_rider_96.png` | `camel-rider` | راكب الجمل |

---

## ③ جدول الصور المطلوب ربطها (36 صورة)

### أ) وحدات جيش جديدة — 96×96

| # | الملف (في `assets/images/army/`) | المفتاح | يظهر في |
|---|---|---|---|
| 1 | `spearman_guard_96.png` | `spearman-guard` | بطاقة الوحدة + الخريطة |
| 2 | `horse_lancer_96.png` | `horse-lancer` | بطاقة الوحدة + الخريطة |
| 3 | `siege_engineer_96.png` | `siege-engineer` | بطاقة الوحدة |
| 4 | `royal_guard_96.png` | `royal-guard` | بطاقة الوحدة + حرس القائد |
| 5 | `bedouin_scout_96.png` | `bedouin-scout` | بطاقة الوحدة + كشف الخريطة |
| 6 | `caravan_merchant_96.png` | `caravan-merchant` | بطاقة الوحدة + سوق التجارة |
| 7 | `falconer_96.png` | `falconer` | بطاقة الوحدة |
| 8 | `shield_bearer_96.png` | `shield-bearer` | بطاقة الوحدة (دور `shield` في `js/army.js`) |

### ب) أعداء — 96×96

العمود «معرّف العدو» = `id` في `server/data/enemies.js`. المفتاح = المعرّف مع `_` → `-`.

| # | الملف (في `assets/images/monsters/`) | معرّف العدو | المفتاح | المستوى |
|---|---|---|---|---|
| 9 | `desert_scorpion_96.png` | `desert_scorpion` | `desert-scorpion` | 3 |
| 10 | `desert_thief_96.png` | `desert_thief` | `desert-thief` | 5 |
| 11 | `palace_ghost_96.png` | `palace_ghost` | `palace-ghost` | 15 |
| 12 | `shadow_knight_96.png` | `shadow_knight` | `shadow-knight` | 18 |
| 13 | `sand_sorcerer_96.png` | `sand_sorcerer` | `sand-sorcerer` | 22 |
| 14 | `mountain_warrior_96.png` | `mountain_warrior` | `mountain-warrior` | 30 |
| 15 | `iron_knight_96.png` | `iron_knight` | `iron-knight` | 35 |
| 16 | `mountain_eagle_96.png` | `mountain_eagle` | `mountain-eagle` | 40 |
| 17 | `armored_knight_96.png` | `armored_knight` | `armored-knight` | 55 |
| 18 | `war_sorcerer_96.png` | `war_sorcerer` | `war-sorcerer` | 60 |
| 19 | `royal_rebel_96.png` | `royal_rebel` | `royal-rebel` | 75 |
| 20 | `fleet_knight_96.png` | `fleet_knight` | `fleet-knight` | 85 |
| 21 | `dark_sorcerer_96.png` | `dark_sorcerer` | `dark-sorcerer` | 95 |

> ⚠️ الأعداء الحاليون **يرثون** صورة الذئب/الظل/زعيم الرمال تلقائيًا من دالة
> `_getMonsterImageKey` — لذلك لا ترى «صورة مكسورة» بل صورة **خاطئة**. الربط الصريح
> في §④‑٣ شرط أساسي لظهور الصورة الجديدة.

### ج) زعماء — 96×96 (في `assets/images/bosses/`، مجلد جديد)

| # | الملف | معرّف | المفتاح | ملاحظة |
|---|---|---|---|---|
| 22 | `wadi_boss_96.png` | `wadi_boss` | `wadi-boss` | مصدره `scratch/boss-wadi_boss.jpg` |
| 23 | `palace_boss_96.png` | `palace_boss` | `palace-boss` | `scratch/boss-palace_boss.jpg` |
| 24 | `mountain_boss_96.png` | `mountain_boss` | `mountain-boss` | `scratch/boss-mountain_boss.jpg` |
| 25 | `plains_boss_96.png` | `plains_boss` | `plains-boss` | `scratch/boss-plains_boss.jpg` |
| 26 | `final_boss_96.png` | `final_boss` | `final-boss` | `scratch/boss-final_boss.jpg` — زعيم اللعبة (100) |

> صور `scratch/boss-*.jpg` بأسلوب cel-shaded مختلف عن بقية الأصول. الأفضل إعادة
> توليدها بنفس نمط `monsters/*_96.png` (البرومبتات في `assets/prompts/generation-pack.json`).

### د) أيقونات موارد — 32×32

| # | الملف (في `assets/images/resources/`) | المفتاح | يظهر في |
|---|---|---|---|
| 27 | `water_32_hd.png` | `resourceWaterHD` | الشريط العلوي + المخزون |
| 28 | `salt_32_hd.png` | `resourceSaltHD` | الشريط العلوي + المخزون |
| 29 | `leather_32_hd.png` | `resourceLeatherHD` | الشريط العلوي + المخزون |
| 30 | `copper_32_hd.png` | `resourceCopperHD` | الشريط العلوي + المخزون |
| 31 | `herbs_32_hd.png` | `resourceHerbsHD` | المخزون |
| 32 | `artifacts_32_hd.png` | `artifactsIcon` | المخزون + ترقية الأسلحة |
| 33 | `desertgem_32_hd.png` | `desertGemIcon` | المخزون + ترقية الأسلحة |

> الملفان `artifacts_32.png` و`desertgem_32.png` **موجودان بالفعل** لكن المفتاح مكسور:
> لا يوجد `artifacts` في `ImageResolver._local`، فيبحث المحلّل عن
> `assets/images/artifacts.png` (غير موجود) → أيقونة مكسورة. الإصلاح في §④‑٢.

### هـ) عناصر واجهة — 1024×1024 (في `assets/images/ui/`، مجلد جديد)

| # | الملف | المفتاح | يظهر في |
|---|---|---|---|
| 34 | `panel_9slice.png` | `uiPanel9Slice` | إطار اللوحات والنوافذ |
| 35 | `button_gold.png` | `uiButtonGold` | أزرار ذهبية (مع حالة ضغط) |
| 36 | `boss_banner.png` | `uiBossBanner` | لافتة ظهور الزعيم |

---

## ④ كيف تضعها وتربطها — ٥ خطوات

### ١) ضع الملفات في مكانها بالمقاس الصحيح

**الطريقة الآلية (مفضّلة):** ضع كل الصور الخام في مجلد واحد بأسماء المفاتيح
(`horse-lancer.jpg`، `palace-ghost.png` …) ثم:

```powershell
python scripts/install-generated-assets.py <مجلد_الصور>
```

السكربت يقصّ من المنتصف إلى مربّع، ويصغّر بـ LANCZOS إلى 96/32/1024، ويحفظ PNG في
المسار الصحيح باسم `snake_case`، ويكتب تقريرًا في `assets/prompts/INSTALL-REPORT.md`.
ولا يلمس أي ملف موجود (إلا مع `--force`). للتحقق: `python scripts/install-generated-assets.py --check`.

**الطريقة اليدوية:** قصّ مركزي إلى مربّع → تصغير إلى المقاس → حفظ PNG في المسار من §③.

### ٢) أضف المفاتيح إلى `config/images.js`

**لا تعدّل `config/images.js`.** أضف سطرًا واحدًا في `index.html` بعد السطر 459:

```html
<script src="config/images.js?v=20260703"></script>
<script src="config/images.missing.js"></script>   <!-- أضف هذا -->
```

الملف `config/images.missing.js` موجود جاهزًا ويحقن 36 مفتاحًا في
`ImageResolver._local` دون أن يمسّ مفتاحًا قائمًا، ويوفّرها أيضًا في
`window.ImageArt.missing`.

> إن أردت الربط داخل `config/images.js` نفسه: أضف مدخلات إلى الكائن `_local`
> (يبدأ عند السطر 92) بنفس صيغة `'kebab-key': 'assets/images/...'`.

### ٣) اربط الأعداء والزعماء في `js/world-monsters.js`

الدالة `_getMonsterImageKey` (السطر 82) تُقرّر صورة كل عدو. الأسطر العامة في آخرها
(`includes("scorpion")` → ذئب…) **تبتلع** أي معرّف جديد. أضف الربط الصريح **قبلها**:

```js
WorldMap.prototype._getMonsterImageKey = function (enemyId) {
  // —— ربط صريح لكل عدو (يجب أن يسبق القواعد العامة أدناه) ——
  if (enemyId.includes("scorpion_elite"))    return "scorpion-elite";
  if (enemyId.includes("desert_scorpion"))   return "desert-scorpion";
  if (enemyId.includes("desert_thief"))      return "desert-thief";
  if (enemyId.includes("thief_assassin"))    return "thief-assassin";
  if (enemyId.includes("palace_ghost"))      return "palace-ghost";
  if (enemyId.includes("shadow_knight"))     return "shadow-knight";
  if (enemyId.includes("sand_sorcerer"))     return "sand-sorcerer";
  if (enemyId.includes("war_sorcerer"))      return "war-sorcerer";
  if (enemyId.includes("dark_sorcerer"))     return "dark-sorcerer";
  if (enemyId.includes("mountain_warrior"))  return "mountain-warrior";
  if (enemyId.includes("iron_knight"))       return "iron-knight";
  if (enemyId.includes("armored_knight"))    return "armored-knight";
  if (enemyId.includes("fleet_knight"))      return "fleet-knight";
  if (enemyId.includes("royal_rebel"))       return "royal-rebel";
  if (enemyId.includes("mountain_eagle"))    return "mountain-eagle";
  if (enemyId.includes("sand_dragon"))       return "sand-dragon";
  if (enemyId.includes("giant_sand"))        return "giant-sand";
  if (enemyId.includes("mystic_mage"))       return "mystic-mage";
  // —— الزعماء الخمسة ——
  // استخدم includes لا === : قد تُستدعى الدالة بالاسم المترجم لا بالمعرّف
  // (انظر js/network-sync.js:192 → enemyId || name)
  if (enemyId.includes("wadi_boss"))     return "wadi-boss";
  if (enemyId.includes("palace_boss"))   return "palace-boss";
  if (enemyId.includes("mountain_boss")) return "mountain-boss";
  if (enemyId.includes("plains_boss"))   return "plains-boss";
  if (enemyId.includes("final_boss"))    return "final-boss";
  // —— القواعد العامة (اتركها كما هي، للاحتياط فقط) ——
  if (enemyId.includes("wolf") || enemyId.includes("bandit")) return "monster-1";
  // ... باقي الدالة كما هي
};
```

> ترتيب مهم: `scorpion_elite` قبل `desert_scorpion` — لأن `"desert_scorpion"` لا يحتوي
> `"scorpion_elite"`، لكن الترتيب يحمي من التباس مستقبلي. والأهم: كل ما سبق القواعد العامة.
> هذه الدالة تُستخدم أيضًا في `js/network-sync.js:192`، فالربط ينتقل تلقائيًا للاعبين الآخرين.

### ٤) أضف المفاتيح إلى قائمة التحميل المسبق في `js/world.js`

`_preloadImages` (السطر 198) تحوي مصفوفة `keys` **مكتوبة يدويًا** (السطور 201–207).
أي مفتاح غير مذكور فيها لن يُحمَّل، و`this.images` سيبقى ناقصًا:

```js
const keys = [
  "leader-player", "avatar-player", "soldier-player",
  "leader-enemy", "soldier-enemy", "bandit-br",
  "monster-1", "monster-2", "monster-3",
  "warrior-scimitar", "healer-oasis", "archer-desert", "camel-rider",
  "scorpion-elite", "sand-dragon", "giant-sand", "mystic-mage", "thief-assassin",
  // —— الجديد ——
  "desert-scorpion", "desert-thief", "palace-ghost", "shadow-knight",
  "sand-sorcerer", "mountain-warrior", "iron-knight", "mountain-eagle",
  "armored-knight", "war-sorcerer", "royal-rebel", "fleet-knight", "dark-sorcerer",
  "wadi-boss", "palace-boss", "mountain-boss", "plains-boss", "final-boss",
  "spearman-guard", "horse-lancer", "siege-engineer", "royal-guard",
  "bedouin-scout", "caravan-merchant", "falconer", "shield-bearer",
];
```

> تحقّق أن المسار يُبنى عبر `ImageResolver.src(key)` كما في السطر 212 — لا تكتب
> المسار مباشرة.

### ٥) تحقّق

```powershell
# 1) كل الملفات موجودة وبالمقاس الصحيح؟
python scripts/install-generated-assets.py --check

# 2) لا مفتاح ناقص في خريطة المحلّل؟
Select-String -Path config/images.missing.js -Pattern "assets/images/"

# 3) شغّل اللعبة وافتح الخريطة؛ يجب أن يظهر العدو بصورته لا بصورة الذئب
npm start
```

**إن لم تتغيّر الصور:** المتصفح يخزّن الصور مع `?v=<buildId>`. اعمل تحديثًا قسريًا
(`Ctrl+F5`)، أو ارفع رقم النسخة في `index.html` السطر 459
(`config/images.js?v=20260703`).

---

## ⑤ خرائط الربط — مرجع سريع

| ما تريد ربطه | الملف | ما تفعله |
|---|---|---|
| صورة عدو/زعيم على الخريطة | `js/world-monsters.js:82` | أضف `return "kebab-key"` قبل القواعد العامة |
| تحميل الصورة مسبقًا | `js/world.js:201` | أضف المفتاح إلى مصفوفة `keys` |
| مسار الصورة | `config/images.js:92` أو `config/images.missing.js` | مفتاح → مسار |
| رسم البورتريه على canvas | `js/world.js:217` (`_drawSprite`) | يُرسم تلقائيًا بالمفتاح |
| بورتريه الوحدات على الخريطة | `js/world-render.js:51`, `:105` | إضافة مفتاح جديد يتطلب استدعاء `_drawSprite` بـ key الوحدة |
| أدوار الجنود في اللعب | `js/army.js:1` (`SOLDIER_ROLES`) | أضف أدوارًا جديدة بنفس شكل `warrior`/`archer`/`shield` |
| أيقونات المخزون/الأدوات | `js/ui/ui-gameplay.js:1026` | خريطة `_imgKey('key','emoji')` |
| مبانٍ القرى | `js/story.js:23` | `assets/images/buildings/{village}/{id}.webp` — نظام منفصل، لا تخلطه |

---

## ⑥ حمولة العمل: ما هو ناقص أصلًا (لتقرير «لماذا هذه الصور»)

| الفئة | الحالة اليوم |
|---|---|
| 25 عدوًا | 7 فقط تظهر بصورتها المطابقة؛ **18 ترث صورة ذئب/ظل/زعيم رمال** |
| الزعماء الخمسة | صورهم في `scratch/` — غير موجودة في `assets/` ولا في الخريطة |
| وحدات اللاعب | لا خيّالة ولا مهندس حصار ولا حامل درع (`SOLDIER_ROLES` = 3 أدوار) |
| موارد | 5 موارد أيقوناتها SVG مسطّح لا يشبه `gold/food/gems`؛ ومفتاحان مكسوران |
| `avatar-default.png` | **70 بايت** — ملف تالف، يظهر مكسورًا لكل لاعب بلا صورة |
| شاشة الأراضي | `b1Built`…`b6Built` كلها تشير إلى `building-complete.png` نفسه |

المراجع الكاملة: `docs/GAP-REPORT.md` · `docs/STYLE-GUIDE.md` ·
`docs/style-board.html` · `assets/prompts/generation-pack.json`.

---

## ⑦ إن كانت خدمة توليد الصور لا تُرجع الملفات

هذه المشكلة واجهتني: التوليد ينجح ويُعيد رابطًا، لكن التخزين يرد
`403 InvalidAccessKeyId`، فلا تُنزَّل البايتات. الحل العملي:

```powershell
# يحاول التنزيل، ويحفظ الروابط الفاشلة في _generated/raw/urls.json بدل إعادة التوليد
python scripts/run-generation-pack.py --only enemy
```

إن ظلّ التنزيل فاشلًا: خُذ الروابط من `_generated/raw/urls.json` ونزّلها من متصفح
عادي، ثم مرّر المجلد إلى `install-generated-assets.py`.

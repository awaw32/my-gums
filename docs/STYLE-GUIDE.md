# دليل النمط البصري — Desert Kingdom / «ملك الصحراء»

> مستخرَج من الأصول الموجودة فعليًا في المشروع (لا اختراع).
> المرجع الأساسي: `assets/images/army/*_96.png` و`assets/images/monsters/*_96.png` و`img/*.jpg`.

---

## 1. التعريف بالكلمة

> **رسم توضيحي رقمي نصف-واقعي بضربات فرشاة ظاهرة، خيال صحراوي عربي (شبه الجزيرة العربية)، إضاءة «الساعة الذهبية»، بخلفية كثبان مصفّرة ضبابية، وبطل مؤطّر من منتصف الصدر.**

ليس:
- ❌ cartoon بخطوط سوداء بارزة (نمط Clash of Clans)
- ❌ pixel art (مثل `mockups/characters/index.html` — نموذج قديم مهجور)
- ❌ أيقونات مسطّحة flat/solid

---

## 2. اللوحة اللونية (مستخرجة بالقياس من الأصول الحقيقية)

| الدور | HEX | الاستخدام |
|---|---|---|
| ظل عميق | `#4b2c13` – `#271910` | خطوط الظل، القيعان، الفراغات بين الشخصية والخلفية |
| بنّي وسطي | `#6a3e22` – `#9f683b` | الجلود، الأقمشة، شعر اللحية |
| رمل وسطي | `#b28048` – `#ca9a55` | الكثبان، الحجر الرملي، الدروع |
| ذهب/نحاس فاتح | `#c17e40` – `#d6994b` | النقوش، الحلي، حواف الدروع |
| ضوء عالٍ | `#dfb469` – `#f0bd57` | الحافة المضاءة، المعدن اللامع، ذروة الرمل |
| كتان/كريمي | `#eaba83` – `#f5d7aa` | العمائم، الأثواب، الأوشحة |
| أحمر عُنّابي | `#8f3b2c` | لمسة تركيز واحدة (عباءة، وشاح، سلاح) |
| أزرق سماء | `#1383d0` | **فقط** إذا ظهرت سماء حقيقية في الخلفية |
| أخضر واحة | `#8b905d` – `#a1dda4` | النخيل والماء في خلفيات الواحة |

**القاعدة:** 70% رمل/بني، 20% كريمي، 10% لمسة واحدة مشبعة (أحمر أو فيروزي). لا ألوان نيون.

---

## 3. الإضاءة

- مصدر ضوء واحد من **الخلف/الجانب** (غروب أو شروق) → خط ضوء دافئ رقيق على حافة الكتف/العمامة.
- الوجه مضاء بضوء مرتد دافئ، ليس أبيض.
- الظلال بنّية دافئة، **لا رمادية باردة**، إلا في مشاهد الليل/السحر (بنفسجي `#4b2c5a`).
- تباين سينمائي: أعمق نقطة قريبة من `#271910`، أفتح نقطة قريبة من `#f5d7aa`.

---

## 4. التأطير والتكوين (96×96)

| العنصر | القاعدة |
|---|---|
| التأطير | من منتصف الصدر/الخصر لأعلى، أو شكل كامل ¾ للوحوش |
| الموضع | الشخصية في الوسط، مائلة 5–10° لتعطي حركة |
| الهامش | 4–6px أعلى قمة الرأس، والكتف يملأ الأسفل |
| الخلفية | كثبان مصفّرة ضبابية + سماء دافئة، **بلا تفاصيل حادة** |
| التباين عند التصغير | يجب أن تُقرأ الشخصية كظلّ (silhouette) واضح في 32×32 |

---

## 5. قواعد المواد (Material language)

- **معادن:** نحاس/برونز ذهبي مع حافة لامعة رقيقة — لا فولاذ أزرق إلا في النصال.
- **أقمشة:** كتان كريمي مطوي، صوف بنّي، حرير أحمر للقادة فقط.
- **جلود:** بنّي محروق مع خياطة ظاهرة.
- **حجر/رمل:** حبيبات ناعمة، ليس ناعمًا كالبلاستيك.

---

## 6. عائلات الأصول الثلاث في المشروع (لا تُخلط)

| العائلة | الملفات | المقاس | الاستخدام |
|---|---|---|---|
| **أ — بورتريهات مرسومة** ✅ الأساس | `army/*_96.png`, `monsters/*_96.png` | 96×96 | الجيش والوحوش والزعماء |
| ب — أيقونات 3D لامعة | `items/*.png`, `resources/{gold,food,gems}*` | 32–48 | المخزون والموارد |
| ج — إطارات UI كرتونية فاخرة | `img/ui-luxury-frame.jpg` | متفاوت | الواجهة (جداول ذهبية + أزرار كحلية) |

**كل ما وُلّد في هذه الدفعة يتبع العائلة (أ) وللأيقونات العائلة (ب).**

---

## 7. قالب البرومبت الموحّد (انسخه كما هو)

```
Square 1:1 mobile strategy game portrait of {SUBJECT}.
Semi-realistic painterly digital illustration, visible soft brushwork, NO black outline,
NO cel-shading, NO flat vector look. Arabic desert fantasy, Arabian Peninsula feel.
Palette strictly: deep brown #4b2c13, warm sand #ca9a55, cream linen #f5d7aa,
brass gold #d6994b, one madder-red accent #8f3b2c.
Golden-hour backlight, thin warm rim light on shoulders and head edge, faces lit by
warm bounce light, never white. Framed chest-up, slightly off-center, 5-10 degree tilt.
Background: softly blurred sunlit sand dunes and hazy warm sky, no sharp detail.
Cinematic contrast, strong readable silhouette at 96x96 px.
No text, no letters, no logo, no watermark, no border, no frame, no UI.
```

استبدل `{SUBJECT}` بوصف الشخصية (انظر أمثلة في `docs/STYLE-GUIDE.md` قسم 8).

---

## 8. أمثلة جاهزة

| الأصل | {SUBJECT} |
|---|---|
| حرس الرماح | `a veteran desert spearman-guard, conical brass helmet with nose guard, lamellar armor over cream linen, round leather shield with brass boss, holding a long spear upright, weathered beard, calm stern face` |
| فرسان الخيل | `an Arab light cavalry lancer on a bay horse, white turban with a red tail, cream cloak, brass-trimmed stirrup, couched lance, dust of the desert at the horse's chest` |
| شبح القصر | `a translucent palace ghost of a forgotten king, faded royal robes and broken crown, pale blue-violet inner glow, hollow glowing eyes, drifting dust motes` |
| صقر الصحراء (الزعيم الأخير) | `the Desert Falcon King, a colossal crowned falcon-headed warlord in gold-and-crimson robes, spread talons, burning amber eyes, sand storm swirling behind` |

# 🏜️ AGENTS.md — المرجع الدائم لمشروع «ملك الصحراء» (`my-gums`)

> مرجع موجز وملزم لأي مهندس أو وكيل ذكي يعمل على المشروع محلياً أو على بيئة الإنتاج.
> لا تُكتب أي مفاتيح أو كلمات مرور في هذا الملف ولا في الكود ولا في Git.

---

## 1. بيئة الإنتاج والاستضافة

- **الدومين الرسمي:** `https://d-king.online` و `https://www.d-king.online` (`wss://d-king.online` للـ WebSocket). `www` يحوّل **301** إلى النطاق الأساسي.
- **الخادم (VPS):** Hostinger `KVM 1` (`1 vCPU`, `4 GB RAM`, Ubuntu 24.04.5 LTS, IP `187.7.25.233`, مضيف `srv2210628.hstgr.cloud`).
- **التشغيل:** مباشر بدون Docker؛ التخزين SQLite فقط؛ `Caddy` كوكيل عكسي مع HTTPS تلقائي يوجّه إلى `localhost:3000` (`Node.js v22`, `PM2` باسم عملية `my-gums`).
- **مسار الإنتاج:** `/var/www/my-gums` (ملف `.env` السري موجود على الخادم فقط — **ممنوع** رفعه لـ Git أو حذفه، ويجب أن يحتوي `NODE_ENV=production` و`JWT_SECRET` و`TRUST_PROXY=true`، و`ADMIN_KEY` لفتح صفحات الإدارة `/admin/photos` و`/admin/mail` و`/admin/stats` (إحصاءات اللاعبين، النسخ الاحتياطية وزر نسخة فورية، أخطاء الأجهزة)؛ بلاه تبقى مغلقة. `ALERT_WEBHOOK_URL` اختياري للتنبيهات).
- **قاعدة البيانات:** SQLite محلية (`data/desert-kingdom.db`) بوضع `WAL` + `synchronous=NORMAL` + `busy_timeout=5000` + `foreign_keys=ON` ونسخ احتياطي تلقائي في `data/backups/`.
- **الضغط:** `gzip`/`brotli` يُنفَّذ داخل Node (`server/network/staticServer.js`) بتخزين مؤقت. **لا تُضف `encode` في Caddy** فوقه — ضغط مزدوج.

---

## 2. البنية والخرائط الأساسية

- **السيرفر (`server/`):** `server.js` (HTTP + WS `20Hz / 50ms`) · `server/logic/combatLoop.js` (الوحوش والزعماء والعاصفة) · `server/network/worldHandler.js` (مزامنة الخريطة والقتال والقبائل) · `server/db/databaseHelper.js` (SQLite + `memStore`).
- **العميل (`js/`):** المنطق والاقتصاد في `js/*.js` (`economy.js`, `power-score.js`, `village.js`, `story-manager.js`, `world.js`, `network-sync.js`)، والواجهة للعرض فقط في `js/ui/*` (`desert-kingdom-ui.js`).
- **الصور:** `config/images.js` (الخريطة الأساسية) + `config/images.missing.js` (رَقعة إضافية) و`ImageResolver`. المفتاح `kebab-case` والملف `snake_case`.

---

## 3. القواعد والخطوط الحمراء

1. **عدم كسر الحركة:** لا تعدّل `js/pathfinding.js` أو `js/world-interaction.js` أو `js/engine.js` إلا لإصلاح عطب مباشر.
2. **القوة الموحّدة (UPS):** المصدر الوحيد هو `js/power-score.js`، والخادم يعتمد `memStore.army_power` فقط (لا يثق بقوة مرسلة من رسالة `join`/`update`).
3. **الشات الصوتي المستقبلي:** يُمنع تمرير بث الصوت عبر Node.js (نواة واحدة) — يُستخدم WebRTC P2P أو خدمة خارجية (LiveKit / Agora).
4. **بوابة الجودة قبل أي رفع:**
   ```powershell
   npx vitest run
   npm run build
   ```
   (تفاصيل أوسع في `docs/DEPLOYMENT.md` و`docs/GAME_BIBLE.md` و`.agents/skills/desert-kingdom/SKILL.md`).
5. **التعديل إضافي أولاً:** أضف ملفات جديدة (`config/images.missing.js`, `scripts/*`) بدل تعديل الأصول القائمة حيث أمكن.
6. **لا تحذف ولا تعطّل:** `.env` · `data/*.db` · `/etc/caddy/Caddyfile` · مجلد `auth_info/` الخاص ببوت الواتساب.
7. **مخطط حفظ اللاعب `.strict()`:** أي مفتاح جديد يُرسل من العميل (مثل `investments`) **يجب** إضافته إلى `server/validation/player.js`، وإلا رُفض *كل* حفظ بصمت وضاع تقدم اللاعب.

---

## 2.1 أنظمة التقدم (مصادر ودوائر الموارد)

| النظام | الملف | المورد الذي يُنتجه | قيد الترقية |
|---|---|---|---|
| الواحات | `js/oasis-manager.js` | **ذهب** فقط | قوة UPS + ماء |
| مباني المملكة | `js/kingdom-buildings.js` | ذهب (`resourceDepot`) · صحة جيش | بيت الزعيم |
| شجرة الترقيات | `js/upgrade-tree.js` | مضاعفات (نقد/تجارة/قتال) | مستوى الجنود/المعرفة |
| شجرة البحوث | `js/research-tree.js` | مضاعفات دقيقة | خيمة الحكيم |
| **الاستثمار** | `js/investments.js` + `js/ui/ui-invest.js` | **نقد + غذاء/ماء/ملح/ذهب** | بيت الزعيم + المستوى |

> **قاعدة اقتصادية:** النقد (cash) هو الندرة الحقيقية — كل مصادر الدخل السلبي
> القديمة كانت تُنتج ذهبًا. `investments.js` هو **المصدر الوحيد للنقد السلبي**،
> بسقف تراكم 8 ساعات (`CAP_HOURS`) ووزن قوة 300/مستوى في `UPS`.

---

## 4. الوصول المباشر للسيرفر (SSH)

- **أمر الاتصال:** `ssh root@187.7.25.233 "<command>"`
- مفتاح `ed25519` مفعّل بدون كلمة مرور من جهاز التطوير (`%USERPROFILE%\.ssh\id_ed25519`)، وGitHub مُخزَّن على السيرفر عبر `credential.helper` فيستطيع `git pull` لمستودعات `awaw32` بلا مصادقة.
- **قيود معروفة (مُختبرة):**
  - المنفذ `22` مفتوح ومتاح (`Test-NetConnection` → `True`).
  - لكن تنفيذ `ssh.exe` من **بيئة sandbox الخاصة بالوكيل** يفشل دائمًا: رمز خروج `255` بلا أي مخرجات، حتى مع `ssh -V`. أي أن **الوكيل لا يستطيع النشر بنفسه**؛ يُجهّز الأوامر ويطلب تنفيذها.
  - بديل عند الحاجة: تنفيذ نفس الأمر من طرفية المستخدم مباشرة.

---

## 5. الخدمات النشطة على السيرفر

| الخدمة | المسار | الرابط | التشغيل |
|---|---|---|---|
| **لعبة ملك الصحراء** (`my-gums`) | `/var/www/my-gums` | `https://d-king.online` | PM2 · `localhost:3000` · SQLite في `data/` |
| **بوت الواتساب** (`wa-bot`) | `/var/www/wa-bot` | `https://wa.d-king.online` | PM2 · `localhost:3001` · Baileys |
| **شقق العلا** (`alula-stays`) | `/var/www/alula-stays` | — | مسحوب ومجهّز |

> ⚠️ **`wa-bot` خدمة مشتركة لشقق العلا وتوصيل العلا.** لا توقف عمليتها، ولا تحذف `auth_info/` أو `.env` الخاص بها. أي `pm2 restart` يجب أن يكون باسم العملية (`my-gums`) لا بالرقم.

---

## 6. سير العمل المعياري (نشر + فحص)

```bash
# 1) على جهاز التطوير
npx vitest run && npm run build
git add -A && git commit -m "..." && git push

# 2) على السيرفر
cd /var/www/my-gums && git pull && npm install && npm run build && pm2 restart my-gums --update-env

# 3) الفحص
pm2 logs my-gums --lines 25 --nostream
pm2 list
curl -s https://d-king.online/health
```

**قاعدة:** إن رفض `git pull` بسبب تعديل محلي على `package-lock.json` (يحدث من `npm install` بنسخة npm مختلفة):

```bash
git checkout -- package-lock.json && git pull && npm install && git checkout -- package-lock.json
```

**تحقق ما بعد النشر (روابط يجب أن تكون 404):** `/server.js` · `/package.json` · `/tests/*` · `/docs/*` · `/.env` · `/api/players`
**ويجب أن تكون 200:** `/` · `/manifest.json` · `/sw.js` · `/privacy.html` · `/terms.html` · `/config/images.js` · `/health`
**الفحص الجاهز:** `bash scripts/health-check.sh` — ينتظر خروج الخادم من نافذة إعادة التشغيل، ثم يفحص 20 بندًا ويُرجع رمز خروج.

---

## 6.1 النشر التلقائي (بدون SSH خارجي)

`scripts/auto-deploy.sh` يسحب `origin/main` ويبني ويبدّل ذرّيًا، فتحتاج فقط إلى `git push`.

**التثبيت مرة واحدة على السيرفر:**

```bash
chmod +x /var/www/my-gums/scripts/auto-deploy.sh
(crontab -l 2>/dev/null; echo "*/5 * * * * /var/www/my-gums/scripts/auto-deploy.sh >> /var/log/my-gums-deploy.log 2>&1") | crontab -
crontab -l | tail -1
```

**ما يفعله في كل دورة:**
1. يقارن `HEAD` بـ`origin/main` — لا تغيير ← يخرج بلا فعل.
2. `flock` يمنع تشغيلين متزامنين.
3. `git merge --ff-only` — أي تشعّب يوقف النشر ولا يلمس الموقع.
4. `npm install` ثم ينظّف `package-lock.json`.
5. (اختياري) `AUTO_DEPLOY_TESTS=1` يشغّل `vitest` كبوابة.
6. **بناء إلى `dist-next` لا إلى `dist`** — بناء فاشل يترك الموقع على نسخته الحالية.
7. تبديل `dist` ↔ `dist-next` ذرّيًا، مع الاحتفاظ بـ`dist-old` للإرجاع.
8. `pm2 restart` ثم `curl /health` — إن فشل، يُرجع النسخة السابقة ويعيد التشغيل.

**المراقبة:** `tail -f /var/log/my-gums-deploy.log`
**الإيقاف المؤقت:** `crontab -e` ثم تعليق السطر.

> إن كان الوكيل لا يستطيع تنفيذ SSH (حجب على مستوى صندوق التنفيذ — `ssh` و`ssh-keygen` يُرجعان 255 بلا مخرجات)، فهذا المسار هو البديل: الدفع من جهاز التطوير، والسحب من السيرفر.

---

## 7. المراقبة والنسخ الاحتياطي

- **فحص الصحة:** `curl -fsS https://d-king.online/health | grep -q '"status":"ok"'`
- **السجلات بلا توقيت افتراضيًا** — عند إعادة تعريف العملية أضف `--time` (مثال: `pm2 delete my-gums && pm2 start server.js --name my-gums --cwd /var/www/my-gums --update-env --time && pm2 save`).
- **سبب أعطال إقلاع سابقة:** `JWT_SECRET is REQUIRED in production` عند غياب `.env` — أُصلح بجعل `dotenv` يقرأ من `__dirname`.
- **النسخ الاحتياطي:** تلقائي عند تشغيل الخادم إلى `data/backups/`.
- **سكربتات مساعدة:** `scripts/health-check.sh` (فحص من الخارج) و`scripts/deploy.sh` (النشر بأمر واحد).

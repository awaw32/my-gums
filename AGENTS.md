# 🏜️ AGENTS.md — المرجع الدائم لمشروع «ملك الصحراء» (`my-gums`)

> مرجع موجز وملزم لأي مهندس أو وكيل ذكي يعمل على المشروع محلياً أو على بيئة الإنتاج.

---

## 1. بيئة الإنتاج والاستضافة
- **الدومين الرسمي:** `https://d-king.online` و `https://www.d-king.online` (`wss://d-king.online` للـ WebSocket).
- **الخادم (VPS):** Hostinger `KVM 1` (`1 vCPU`, `4 GB RAM`, Ubuntu 24.04.5 LTS, IP `187.7.25.233`, مضيف `srv2210628.hstgr.cloud`).
- **التشغيل:** مباشر بدون Docker أو MongoDB؛ `Caddy` كوكيل عكسي مع HTTPS تلقائي يوجّه إلى `localhost:3000` (`Node.js v22`, `PM2` باسم عملية `my-gums`).
- **مسار الإنتاج:** `/var/www/my-gums` (ملف `.env` السري موجود على الخادم فقط — **ممنوع** رفعه لـ Git أو حذفه، ويجب أن يحتوي `NODE_ENV=production` و`JWT_SECRET` و`TRUST_PROXY=true`).
- **قاعدة البيانات:** SQLite محلية (`data/desert-kingdom.db`) بوضع `WAL` + `synchronous=NORMAL` + `busy_timeout=5000` + `foreign_keys=ON` ونسخ احتياطي تلقائي في `data/backups/`.
- **أمر تحديث الإنتاج بعد أي `git push`:**
  ```bash
  cd /var/www/my-gums && git pull && npm install && npm run build && pm2 restart my-gums
  ```

---

## 2. البنية والخرائط الأساسية
- **السيرفر (`server/`):** `server.js` (HTTP + WS `20Hz / 50ms`) · `server/logic/combatLoop.js` (الوحوش والزعماء والعاصفة) · `server/network/worldHandler.js` (مزامنة الخريطة والقتال والقبائل) · `server/db/databaseHelper.js` (SQLite + `memStore`).
- **العميل (`js/`):** المنطق والاقتصاد في `js/*.js` (`economy.js`, `power-score.js`, `village.js`, `story-manager.js`, `world.js`, `network-sync.js`)، والواجهة للعرض فقط في `js/ui/*` (`desert-kingdom-ui.js`).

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

# 🚀 بيئة الإنتاج والاستضافة — لعبة «ملك الصحراء» (`my-gums`)

> مرجع دائم لبيئة الإنتاج والنشر والاستضافة. **تنبيه أمني:** يُمنع كتابة أي كلمات مرور أو مفاتيح سرية (مثل `JWT_SECRET` أو بيانات `.env`) داخل هذا الملف أو في Git.

---

## 1. الدومين والروابط (Production URL & Domain)
- **الدومين الرسمي:** `https://d-king.online` و `https://www.d-king.online`
- **المزوّد:** Hostinger (نشط حتى `2027-06-26`، سجلات DNS `@` و `www` من نوع `A` تشير إلى `187.7.25.233`).
- **البروتوكولات:** HTTPS مفعّل تلقائياً عبر Caddy، ويدعم WebSockets الآمن (`wss://`) والمايكروفون في المتصفحات.

---

## 2. مواصفات خادم الاستضافة (VPS)
- **المزوّد والباقة:** Hostinger VPS — خطة `KVM 1` (`1 vCPU` · `4 GB RAM` · `50 GB` تخزين · `4 TB` ترافيك).
- **الموقع الجغرافي:** المملكة المتحدة — مانشستر (`United Kingdom - Manchester`).
- **عنوان IPv4:** `187.7.25.233` · **اسم المضيف:** `srv2210628.hstgr.cloud`
- **نظام التشغيل:** `Ubuntu 24.04.5 LTS (x86_64)` — تشغيل مباشر بدون Docker أو Coolify لتوفير كامل الذاكرة والمعالج للعبة.

---

## 3. بيئة التشغيل والملفات على السيرفر
- **مسار المشروع على السيرفر:** `/var/www/my-gums`
- **مسار التطوير المحلي (Windows):** `C:\Users\majed\Downloads\برمجة المواقع\my-gums`
- **مستودع GitHub:** `https://github.com/awaw32/my-gums.git`
- **بيئة Node.js:** Node.js v22 (`22.23.5`).
- **نقطة تشغيل السيرفر:** `server.js` (يعمل بوضع `NODE_ENV=production` على `localhost:3000`، نوع `HTTP + WS` بمعدل `20Hz / 50ms`).
- **قاعدة البيانات:** SQLite محلية مع نسخ احتياطي تلقائي في `data/backups/`.
- **ملف البيئة `.env`:** موجود على السيرفر فقط في `/var/www/my-gums/.env` ويحتوي على متغيرات الإنتاج السرية (ممنوع رفعه لـ Git أو حذفه أثناء التحديث).

---

## 4. إدارة العمليات والـ Reverse Proxy وأمر النشر
- **مدير العمليات:** `PM2` باسم عملية `my-gums` (ومفعّل التشغيل التلقائي عند إعادة الإقلاع عبر `pm2-root.service`).
- **الوكيل العكسي وSSL:** `Caddy` (`/etc/caddy/Caddyfile`) يوجّه `d-king.online` و `www.d-king.online` إلى `localhost:3000`.
- **أمر تحديث السيرفر بعد أي `git push`:**
```bash
cd /var/www/my-gums && git pull && npm install && npm run build && pm2 restart my-gums
```

---

## 5. قواعد معمارية ملزمة في أي تطوير قادم
1. **توافق الإنتاج:** أي روابط API أو WebSocket أو CORS أو PWA/Service Worker يجب أن تدعم `https://d-king.online` و `wss://d-king.online` وتعمل خلف Reverse Proxy (Caddy).
2. **الشات الصوتي المستقبلي:** لأن السيرفر بنواة واحدة (`1 vCPU / 4 GB RAM`)، **يُمنع تمرير بث الصوت عبر سيرفر Node.js**؛ يجب استخدام WebRTC (P2P) للمجموعات الصغيرة أو خدمة صوت خارجية (مثل LiveKit أو Agora) لإبقاء السيرفر مفرّغاً للحركة اللحظية والقتال.
3. **حماية الأداء:** أي ميزات جديدة يجب أن تحترم استهلاك المعالج الواحد والذاكرة (`4 GB`) وتحافظ على ثبات SQLite وعدم كسر `npm run build` و `npx vitest run`.

## 6. خادم TURN لصوت الفريق (اختياري)

يمرر الصوت حين يتعذر الاتصال المباشر بين جوالين. على الخادم، مرة واحدة:

```bash
apt install -y coturn
SECRET=$(openssl rand -hex 32)
cat > /etc/turnserver.conf <<CONF
listening-port=3478
external-ip=187.7.25.233
realm=d-king.online
use-auth-secret
static-auth-secret=$SECRET
min-port=49160
max-port=49259
total-quota=60
no-multicast-peers
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
CONF
systemctl enable --now coturn && systemctl restart coturn
printf 'TURN_URLS=turn:d-king.online:3478?transport=udp,turn:d-king.online:3478?transport=tcp\nTURN_SECRET=%s\n' "$SECRET" >> /var/www/my-gums/.env
pm2 restart my-gums --update-env
```

ثم افتح في جدار الحماية (وفي لوحة Hostinger إن كان مفعّلًا): `3478/udp` و`3478/tcp` و`49160-49259/udp`.

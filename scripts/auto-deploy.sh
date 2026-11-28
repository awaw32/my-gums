#!/usr/bin/env bash
# ────────────────────────────────────────────────────────────────────────
# نشر تلقائي على السيرفر — لا يحتاج SSH من أي جهاز خارجي.
# يسحب origin/main، يبني في مجلد منفصل، يبدّل ذرّيًا، يتحقق، ويُرجع عند الفشل.
#
# التثبيت (مرة واحدة، على السيرفر):
#   chmod +x /var/www/my-gums/scripts/auto-deploy.sh
#   (crontab -l 2>/dev/null; echo "*/5 * * * * /var/www/my-gums/scripts/auto-deploy.sh >> /var/log/my-gums-deploy.log 2>&1") | crontab -
#
# متغيّرات اختيارية:
#   APP_DIR=/var/www/my-gums   BRANCH=main
#   AUTO_DEPLOY_TESTS=1        يشغّل npx vitest run قبل النشر (يضيف ~30 ثانية)
# ────────────────────────────────────────────────────────────────────────
set -uo pipefail

APP_DIR="${APP_DIR:-/var/www/my-gums}"
BRANCH="${BRANCH:-main}"
PM2_APP="${PM2_APP:-my-gums}"
PORT="${PORT:-3000}"
TAG="[auto-deploy]"

cd "$APP_DIR" || { echo "$TAG لا يمكن دخول $APP_DIR"; exit 1; }

# قفل: يمنع تشغيلين متزامنين
exec 9>/var/lock/my-gums-deploy.lock 2>/dev/null || true
if command -v flock >/dev/null 2>&1; then
  flock -n 9 || { echo "$TAG نسخة أخرى تعمل — خروج"; exit 0; }
fi

git fetch --quiet origin "$BRANCH" 2>/dev/null || { echo "$TAG فشل git fetch"; exit 1; }
LOCAL="$(git rev-parse HEAD)"
REMOTE="$(git rev-parse "origin/$BRANCH")"
[ "$LOCAL" = "$REMOTE" ] && exit 0

echo "$TAG ── تحديث ${LOCAL:0:7} → ${REMOTE:0:7} ($(date -u '+%F %T UTC'))"

# package-lock يتلوّث من npm install بنسخة npm مختلفة
git checkout -- package-lock.json 2>/dev/null || true

if ! git merge --ff-only "origin/$BRANCH" >/dev/null 2>&1; then
  echo "$TAG ⚠️ تعارض أو تاريخ متشعّب — يحتاج تدخّلًا يدويًا. لم يُنشر شيء."
  exit 1
fi

if ! npm install --no-audit --no-fund >/dev/null 2>&1; then
  echo "$TAG ⚠️ npm install فشل — لم يُنشر شيء."
  exit 1
fi
git checkout -- package-lock.json 2>/dev/null || true

if [ "${AUTO_DEPLOY_TESTS:-0}" = "1" ]; then
  if ! npx vitest run >/tmp/my-gums-tests.log 2>&1; then
    echo "$TAG ⚠️ الاختبارات فشلت — أُلغي النشر (السجل: /tmp/my-gums-tests.log)"
    exit 1
  fi
  echo "$TAG ✅ الاختبارات ناجحة"
fi

# بناء في مجلد منفصل — الموقع يبقى على نسخته الحالية إن فشل البناء
rm -rf dist-next
if ! npx vite build --outDir dist-next --emptyOutDir >/tmp/my-gums-build.log 2>&1; then
  echo "$TAG ⚠️ البناء فشل — الموقع على نسخته السابقة. آخر السجل:"
  tail -5 /tmp/my-gums-build.log
  rm -rf dist-next
  exit 1
fi
if ! DIST_DIR=dist-next node scripts/postbuild.js >>/tmp/my-gums-build.log 2>&1; then
  echo "$TAG ⚠️ postbuild فشل — الموقع على نسخته السابقة."
  tail -5 /tmp/my-gums-build.log
  rm -rf dist-next
  exit 1
fi

# تبديل ذرّي مع الاحتفاظ بنسخة للإرجاع
rm -rf dist-old
mv dist dist-old 2>/dev/null || true
mv dist-next dist || { echo "$TAG ⚠️ فشل التبديل"; mv dist-old dist 2>/dev/null; exit 1; }

pm2 restart "$PM2_APP" --update-env >/dev/null 2>&1 || { echo "$TAG ⚠️ فشل pm2 restart"; }
sleep 4

if curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/health" 2>/dev/null | grep -q '"status":"ok"'; then
  echo "$TAG ✅ نُشر ${REMOTE:0:7} بنجاح — الخدمة سليمة"
  rm -rf dist-old
  exit 0
fi

echo "$TAG ⚠️ فحص الصحة فشل — إرجاع النسخة السابقة"
rm -rf dist-next
mv dist dist-next 2>/dev/null || true
mv dist-old dist 2>/dev/null || true
rm -rf dist-next
pm2 restart "$PM2_APP" --update-env >/dev/null 2>&1 || true
exit 1

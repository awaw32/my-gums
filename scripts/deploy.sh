#!/usr/bin/env bash
# نشر بأمر واحد: git push ثم تحديث السيرفر ثم فحص.
# الاستخدام:  bash scripts/deploy.sh ["رسالة الالتزام"]
# يتطلّب: مفتاح SSH مفعّل إلى root@187.7.25.233، وGitHub credential محفوظ على السيرفر.

set -euo pipefail

HOST="${DEPLOY_HOST:-root@187.7.25.233}"
APP_DIR="${APP_DIR:-/var/www/my-gums}"
MSG="${1:-chore: deploy}"

echo "═══ 1/4  فحص محلي ═══"
npx vitest run
npm run build

echo "═══ 2/4  رفع إلى main ═══"
git add -A
if git diff --cached --quiet; then
  echo "لا تغييرات جديدة — تخطّي الالتزام."
else
  git commit -m "$MSG"
fi
git push

echo "═══ 3/4  تحديث السيرفر ═══"
# package-lock.json يتلوّث من npm install على السيرفر بنسخة npm مختلفة → نُنظّفه قبل السحب وبعده
ssh "$HOST" "cd $APP_DIR \
  && git checkout -- package-lock.json 2>/dev/null || true; \
  git pull \
  && npm install \
  && git checkout -- package-lock.json 2>/dev/null || true; \
  npm run build \
  && pm2 restart my-gums --update-env \
  && pm2 list"

echo "═══ 4/4  فحص ما بعد النشر ═══"
sleep 3
bash "$(dirname "$0")/health-check.sh"

echo "✅ تمّ النشر والفحص."

#!/usr/bin/env bash
# فحص صحة الإنتاج من الخارج — لا يحتاج SSH.
# الاستخدام:  bash scripts/health-check.sh [base-url]
# رمز الخروج: 0 = كل الفحوص ناجحة، 1 = فشل واحد أو أكثر.

set -u

BASE="${1:-https://d-king.online}"
FAIL=0

ok()   { printf '  ✅ %-46s %s\n' "$1" "$2"; }
bad()  { printf '  ❌ %-46s %s\n' "$1" "$2"; FAIL=1; }

code() { curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$1" 2>/dev/null; }
hdr()  { curl -s -D - -o /dev/null --max-time 15 "$@" 2>/dev/null | tr -d '\r'; }

echo "═══ فحص الإنتاج: $BASE ═══"

# انتظر خروج الخادم من نافذة إعادة التشغيل — بدونه تُسجَّل 502 كاذبة
# (حدث فعليًا: فحص بعد pm2 restart مباشرةً أعطى 8 أسطر 502 والخدمة سليمة)
WAITED=0
for i in $(seq 1 30); do
  if curl -s --max-time 3 "$BASE/health" 2>/dev/null | grep -q '"status":"ok"'; then
    break
  fi
  WAITED=$((WAITED + 1))
  sleep 1
done
if [ "$WAITED" -gt 0 ]; then
  printf '  ⏳ انتظرت %s ثانية حتى استقرّ الخادم\n' "$WAITED"
fi

# 1) الصحة
health="$(curl -s --max-time 15 "$BASE/health" 2>/dev/null)"
case "$health" in
  *'"status":"ok"'*) ok "/health" "ok" ;;
  *)                 bad "/health" "${health:-لا رد}" ;;
esac

# 2) يجب أن تكون 200
for p in / /manifest.json /sw.js /privacy.html /terms.html /config/images.js /robots.txt /sitemap.xml; do
  c="$(code "$BASE$p")"
  [ "$c" = "200" ] && ok "$p" "200" || bad "$p" "$c"
done

# 3) يجب أن تكون 404 — لا تسريب كود ولا بيانات
for p in /server.js /server/config.js /package.json /package-lock.json /.env /api/players /docs/asset-guide.html /tests/combat.test.js; do
  c="$(code "$BASE$p")"
  [ "$c" = "404" ] && ok "$p" "404" || bad "$p" "$c (يجب 404)"
done

# 4) www → النطاق الأساسي
www="$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' --max-time 15 'https://www.d-king.online/' 2>/dev/null)"
case "$www" in
  301*"https://d-king.online"*) ok "www → apex" "$www" ;;
  *)                            bad "www → apex" "$www" ;;
esac

# 5) HSTS
if hdr "$BASE/" | grep -qi 'strict-transport-security'; then
  ok "HSTS" "$(hdr "$BASE/" | grep -i 'strict-transport-security' | head -1)"
else
  bad "HSTS" "غائب"
fi

# 6) الضغط
enc_line="$(hdr -H 'Accept-Encoding: br' "$BASE/")"
if echo "$enc_line" | grep -qi 'content-encoding: br'; then
  ok "brotli على /" "$(echo "$enc_line" | grep -i 'content-length' | head -1)"
else
  bad "brotli على /" "غائب"
fi

# 7) عقد لوحة الترتيب — يجب أن يحمل army_power
lb="$(curl -s --max-time 15 "$BASE/api/leaderboard" 2>/dev/null)"
case "$lb" in
  *'"army_power"'*) ok "عقد /api/leaderboard" "يحمل army_power" ;;
  *)                bad "عقد /api/leaderboard" "${lb:0:80}" ;;
esac

echo
if [ "$FAIL" -eq 0 ]; then
  echo "═══ النتيجة: كل الفحوص ناجحة ═══"
else
  echo "═══ النتيجة: يوجد فشل — راجع الأسطر أعلاه ═══"
fi
exit "$FAIL"

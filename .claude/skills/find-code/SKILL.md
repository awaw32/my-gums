---
name: find-code
description: Jump straight to the code for a feature of «ملك الصحراء» (lobby, chat, friends, team invites, modes, weapons, market, village…) without reading the whole repo. Use before any change to an existing feature.
---

# الوصول السريع لمكان التعديل

1. افتح `docs/CODEMAP.md` وابحث عن الميزة (جداول: الشاشات · الأصدقاء والفريق والشات · الخريطة والأنماط · الاقتصاد · التشغيل). كل صف يعطي الملفات و**مرساة** نصية.
2. اذهب للمرساة مباشرة: `grep -n "<المرساة>" <الملف>` ثم اقرأ ما حولها فقط (`sed -n 'A,Bp'`)، لا الملف كله.
3. إن كانت الميزة رسالة WebSocket (أغلب ما يخص الفريق والأصدقاء والأنماط):
   `node scripts/codemap.mjs <جزء من الاسم>` يطبع من يرسلها (C→S)، أين يعالجها الخادم (S)، ردود الخادم (S→C)، وأين يستقبلها العميل (C) بأرقام الأسطر الحالية.
4. لا تجد الميزة؟ `node scripts/codemap.mjs --files <كلمة عربية أو إنجليزية>` يبحث في رؤوس الملفات (كل ملف يبدأ بتعليق يشرح ما فيه).
5. اختبر بنفس النمط الموجود: `tests/<ميزة>.test.js`؛ لرسائل الخادم الحقيقية انسخ `connect()` من `tests/team-invite.test.js`. شغّل الملف وحده: `npx vitest run tests/<ملف>`.
6. إن نقلت ميزة أو أضفت ملفًا لميزة جديدة: حدّث صفها في `docs/CODEMAP.md` في نفس الـPR.

قواعد لا تُنسى (التفصيل في `AGENTS.md` و`CLAUDE.md`): الخادم هو المرجع في الاقتصاد والقتال والفرق؛ لا تلمس `js/pathfinding.js` و`js/world-interaction.js` و`js/engine.js`؛ مفتاح حفظ جديد يُضاف في `server/validation/player.js`؛ في `GameUI` آخر ملف `inject*` في نهاية `js/ui/ui-core.js` هو الذي يفوز.

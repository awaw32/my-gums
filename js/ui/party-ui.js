// ═══════════════════════════════════════════════════════════════════
//  👥 نافذة «الأصدقاء والفريق» من زر الخريطة
//  كانت نافذة حزب بأكواد فقط؛ الآن هي نفس لوحة الأصدقاء في صفحة التحالف:
//  ادعُ صديقًا متصلًا ← يُنشأ فريقك تلقائيًا ← «ابدأ معًا». الكود صار خيارًا ثانويًا.
// ═══════════════════════════════════════════════════════════════════
import { openFriendsSheet, closeFriendsSheet } from "./social-ui.js";

export function openPartyModal(world) {
  openFriendsSheet(world);
}

export function closePartyModal() {
  closeFriendsSheet();
}

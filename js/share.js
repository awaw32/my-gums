"use strict";

/**
 * 📤 دعوة الأصدقاء ومشاركة النتائج.
 *  - رابط الدعوة: <الموقع>/?invite=<رقم اللاعب>. يُحفظ عند فتح الرابط ويُرسل مع
 *    إنشاء الحساب، والخادم يربط الصداقة والهدايا (server/logic/invites.js).
 *  - المشاركة: قائمة المشاركة في الجوال إن وُجدت، وإلا واتساب، وإلا النسخ.
 */

const INVITE_KEY = "dk_invite";
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function origin() {
  try { return location.origin || "https://d-king.online"; } catch { return "https://d-king.online"; }
}

export function inviteLink(pid) {
  const id = String(pid || "").replace(/\D/g, "");
  return id ? `${origin()}/?invite=${id}` : origin();
}

/** يلتقط ?invite= من الرابط ويحفظه أسبوعًا، ثم ينظّف شريط العنوان */
export function captureInviteFromUrl(win = typeof window !== "undefined" ? window : null) {
  if (!win) return null;
  try {
    const url = new URL(win.location.href);
    const code = (url.searchParams.get("invite") || "").replace(/\D/g, "").slice(0, 12);
    if (!code) return null;
    win.localStorage?.setItem(INVITE_KEY, JSON.stringify({ code, at: Date.now() }));
    url.searchParams.delete("invite");
    win.history?.replaceState?.(null, "", url.pathname + (url.search || "") + url.hash);
    return code;
  } catch { return null; }
}

/** رمز الدعوة المحفوظ إن لم تنتهِ مدته */
export function pendingInvite(storage = typeof localStorage !== "undefined" ? localStorage : null, now = Date.now()) {
  try {
    const raw = storage?.getItem(INVITE_KEY);
    if (!raw) return null;
    const { code, at } = JSON.parse(raw);
    if (!code || now - (Number(at) || 0) > INVITE_TTL_MS) { storage.removeItem(INVITE_KEY); return null; }
    return String(code);
  } catch { return null; }
}

export function clearInvite(storage = typeof localStorage !== "undefined" ? localStorage : null) {
  try { storage?.removeItem(INVITE_KEY); } catch { /* بلا تخزين */ }
}

/** نص دعوة جاهز */
export function inviteMessage(pid) {
  return `🏜️ العب معي «ملك الصحراء»! ادخل من رابطي وتصلك هدية بداية ونصير أصدقاء:\n${inviteLink(pid)}`;
}

/** نص مشاركة نتيجة (مع رابط الدعوة إن عُرف الرقم) */
export function resultMessage(line, pid) {
  return `${line}\n🎮 تقدر تهزمني؟ ${inviteLink(pid)}`;
}

/**
 * يشارك نصًا: قائمة المشاركة ← واتساب ← نسخ.
 * @returns {Promise<"shared"|"whatsapp"|"copied"|"failed">}
 */
export async function shareText(text, { title = "ملك الصحراء" } = {}) {
  const nav = typeof navigator !== "undefined" ? navigator : null;
  if (nav?.share) {
    try { await nav.share({ title, text }); return "shared"; } catch (e) {
      if (e?.name === "AbortError") return "failed"; // ألغاها اللاعب
    }
  }
  const isMobile = /Android|iPhone|iPad/i.test(nav?.userAgent || "");
  if (isMobile && typeof window !== "undefined") {
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
    return "whatsapp";
  }
  try { await nav?.clipboard?.writeText(text); return "copied"; } catch { return "failed"; }
}

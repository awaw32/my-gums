"use strict";

/**
 * 🔗 معاينة رابط الدعوة في واتساب وغيره.
 * قارئات المعاينة لا تشغّل JavaScript، فتُستبدل وسوم index.html على الخادم حين
 * يحمل الرابط ?invite=<رقم اللاعب>. الصورة نفسها في الحالتين (وسم og:image).
 */

const INVITE_TITLE = "صديقك يدعوك إلى ملك الصحراء 🏜️";
const INVITE_DESC = "ادخل من رابط الدعوة وتصلك هدية بداية وتصيران صديقين في اللعبة. ابنِ قريتك وقُد جيشك.";

/** رقم الداعي من العنوان الخام، أو null. الأرقام فقط، فلا يدخل HTML أي نص من الزائر. */
function inviteCode(rawUrl) {
  const query = String(rawUrl || "").split("#")[0].split("?")[1];
  if (!query) return null;
  const code = new URLSearchParams(query).get("invite") || "";
  return /^\d{1,12}$/.test(code) ? code : null;
}

function setMeta(html, name, value) {
  const re = new RegExp(`(<meta (?:property|name)="${name}" content=")[^"]*(")`);
  return html.replace(re, (_, open, close) => open + value + close);
}

function invitePreview(html, code) {
  let out = setMeta(html, "og:title", INVITE_TITLE);
  out = setMeta(out, "og:description", INVITE_DESC);
  out = setMeta(out, "twitter:title", INVITE_TITLE);
  out = setMeta(out, "twitter:description", INVITE_DESC);
  // og:url هو العنوان الذي تعتمده بعض القارئات: لو بقي الرئيسي لضاعت بيانات الدعوة
  return setMeta(out, "og:url", `https://d-king.online/?invite=${code}`);
}

module.exports = { inviteCode, invitePreview };

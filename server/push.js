"use strict";

const fs = require("fs");
const path = require("path");
const webpush = require("web-push");
const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, DATA_DIR } = require("./config");
const logger = require("./logger");

/**
 * 🔔 مفاتيح VAPID: من متغيرات البيئة إن وُجدت، وإلا تُولَّد مرة واحدة وتُحفظ في
 * DATA_DIR/.vapid.json على الخادم (خارج Git مثل .jwt_secret وقاعدة البيانات)،
 * فتعمل الإشعارات دون إعداد يدوي. المفتاح العام يُرسل للعميل عبر /api/push/key.
 */
function loadKeys() {
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) return { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY };
  if (process.env.NODE_ENV === "test" || process.env.VITEST) return null;
  const file = path.resolve(DATA_DIR, ".vapid.json");
  try {
    const k = JSON.parse(fs.readFileSync(file, "utf8"));
    if (k.publicKey && k.privateKey) return k;
  } catch { /* لا ملف بعد */ }
  try {
    const k = webpush.generateVAPIDKeys();
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(k), { encoding: "utf8", mode: 0o600 });
    logger.info("[Push] generated VAPID keys in DATA_DIR");
    return k;
  } catch (e) {
    logger.warn({ err: e.message }, "[Push] could not create VAPID keys; push disabled");
    return null;
  }
}

const keys = loadKeys();
const enabled = !!keys;
const publicKey = keys ? keys.publicKey : "";

if (enabled) {
  webpush.setVapidDetails(VAPID_SUBJECT || "mailto:admin@d-king.online", keys.publicKey, keys.privateKey);
}

async function sendPush(subscription, payload) {
  if (!enabled || !subscription) return;
  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload));
  } catch (e) {
    logger.warn({ err: e.message }, "[Push] send failed");
  }
}

module.exports = { enabled, publicKey, sendPush };

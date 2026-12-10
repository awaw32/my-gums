import { networkManager } from "./network-manager.js";

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

/** الجهاز يدعم الإشعارات (المفتاح يُجلب من الخادم عند التفعيل) */
export function isPushAvailable() {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof window !== "undefined" && "PushManager" in window;
}

async function getPublicKey() {
  if (import.meta.env?.VITE_VAPID_PUBLIC_KEY) return import.meta.env.VITE_VAPID_PUBLIC_KEY;
  try {
    const r = await fetch("/api/push/key");
    const j = await r.json();
    return j.enabled && j.key ? j.key : null;
  } catch {
    return null;
  }
}

export async function enablePushNotifications() {
  if (!isPushAvailable()) return { ok: false, error: "غير متاح على هذا الجهاز" };

  const key = await getPublicKey();
  if (!key) return { ok: false, error: "الإشعارات غير مفعلة على الخادم بعد" };
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, error: "تم رفض إذن الإشعارات" };

  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(key),
    });
    await networkManager.post("/api/push/subscribe", { subscription: subscription.toJSON() }, { timeout: 8000 });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || "تعذر تفعيل الإشعارات" };
  }
}

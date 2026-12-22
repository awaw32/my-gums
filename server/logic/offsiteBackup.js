"use strict";

/**
 * ☁️ نسخة احتياطية خارج الخادم — S3-compatible (بدون مكتبات إضافية)
 * تعمل مع أي تخزين يدعم بروتوكول S3 (Backblaze B2 / Cloudflare R2 / Wasabi / MinIO...).
 * تُضبط عبر متغيرات البيئة التالية فقط:
 *   BACKUP_S3_ENDPOINT   مثل https://s3.us-west-004.backblazeb2.com
 *   BACKUP_S3_BUCKET
 *   BACKUP_S3_ACCESS_KEY
 *   BACKUP_S3_SECRET_KEY
 *   BACKUP_S3_REGION     افتراضي auto
 *   BACKUP_S3_PREFIX     افتراضي my-gums-backups/
 * بلا الإعدادات الأربعة الأولى لا يعمل شيء ولا يتغيّر سلوك النسخ المحلي.
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmac(key, data) {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

function getS3Config(env = process.env) {
  const endpoint = String(env.BACKUP_S3_ENDPOINT || "").trim().replace(/\/+$/, "");
  const bucket = String(env.BACKUP_S3_BUCKET || "").trim();
  const accessKey = String(env.BACKUP_S3_ACCESS_KEY || "").trim();
  const secretKey = String(env.BACKUP_S3_SECRET_KEY || "").trim();
  if (!endpoint || !bucket || !accessKey || !secretKey) return null;
  let parsed;
  try { parsed = new URL(endpoint); } catch { return null; }
  if (!/^https?:$/.test(parsed.protocol)) return null;
  const region = String(env.BACKUP_S3_REGION || "auto").trim() || "auto";
  const prefix = String(env.BACKUP_S3_PREFIX || "my-gums-backups/").replace(/^\/+/, "");
  return {
    endpoint, origin: parsed.origin, basePath: parsed.pathname.replace(/\/+$/, ""),
    bucket, accessKey, secretKey, region, prefix,
  };
}

function isConfigured(env = process.env) {
  return !!getS3Config(env);
}

function buildObjectUrl(cfg, key) {
  const segments = [
    ...cfg.basePath.split("/").filter(Boolean).map(encodeRfc3986),
    encodeRfc3986(cfg.bucket),
    ...key.split("/").map(encodeRfc3986),
  ];
  const canonicalUri = "/" + segments.join("/");
  return { canonicalUri, url: cfg.origin + canonicalUri };
}

/**
 * رفع ملف إلى S3 عبر PUT موقّع بـ AWS Signature V4.
 * يعيد { bucket, key, size, url } أو يرمي خطأ برسالة قصيرة.
 */
async function uploadFile(localPath, {
  env = process.env, fetchImpl = globalThis.fetch,
  now = () => new Date(), key: keyOverride = null,
} = {}) {
  const cfg = getS3Config(env);
  if (!cfg) throw new Error("offsite_not_configured");
  if (typeof fetchImpl !== "function") throw new Error("fetch_unavailable");
  const body = fs.readFileSync(localPath);
  const key = keyOverride || `${cfg.prefix}${path.basename(localPath)}`;
  const { canonicalUri, url } = buildObjectUrl(cfg, key);
  const host = new URL(url).host;

  const d = now();
  const amzDate = d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const contentType = "application/octet-stream";

  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = `PUT\n${canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${sha256Hex(canonicalRequest)}`;

  const kDate = hmac("AWS4" + cfg.secretKey, dateStamp);
  const kRegion = hmac(kDate, cfg.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  const authorization = `AWS4-HMAC-SHA256 Credential=${cfg.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const res = await fetchImpl(url, {
    method: "PUT",
    headers: {
      Authorization: authorization,
      "Content-Type": contentType,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    },
    body,
  });
  if (!res || !res.ok) {
    let detail = "";
    try { detail = String(await res.text()).slice(0, 160); } catch { /* بلا تفاصيل */ }
    throw new Error(`s3_upload_failed_${res ? res.status : "no_response"}${detail ? ": " + detail : ""}`);
  }
  return { bucket: cfg.bucket, key, size: body.length, url };
}

async function uploadBackup(localPath, opts = {}) {
  return uploadFile(localPath, opts);
}

module.exports = { isConfigured, getS3Config, uploadFile, uploadBackup, buildObjectUrl };

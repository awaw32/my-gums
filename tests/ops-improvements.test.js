import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const offsite = require('../server/logic/offsiteBackup.js');
const { findPowerAnomalies } = require('../server/routes/adminStats.js');
const { cachePolicy } = require('../server/network/staticServer.js');

describe('☁️ نسخة خارج الخادم S3', () => {
  it('تبقى معطلة بلا إعدادات كاملة', () => {
    expect(offsite.isConfigured({})).toBe(false);
    expect(offsite.isConfigured({ BACKUP_S3_ENDPOINT: 'https://x.test', BACKUP_S3_BUCKET: 'b' })).toBe(false);
  });

  it('ترفع الملف بطلب PUT موقّع وتعيد النتيجة', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offsite-test-'));
    const file = path.join(tmp, 'desert-kingdom-test.db');
    fs.writeFileSync(file, 'sqlite-bytes');
    const calls = [];
    const fetchImpl = async (url, opts) => {
      calls.push({ url, opts });
      return { ok: true, status: 200, text: async () => '' };
    };
    const env = {
      BACKUP_S3_ENDPOINT: 'https://s3.example.test',
      BACKUP_S3_BUCKET: 'my-bucket',
      BACKUP_S3_ACCESS_KEY: 'AKTEST',
      BACKUP_S3_SECRET_KEY: 'SECRETTEST',
      BACKUP_S3_REGION: 'eu-test-1',
    };
    try {
      const res = await offsite.uploadBackup(file, { env, fetchImpl });
      expect(res.bucket).toBe('my-bucket');
      expect(res.key).toBe('my-gums-backups/desert-kingdom-test.db');
      expect(res.size).toBe(Buffer.byteLength('sqlite-bytes'));
      expect(calls).toHaveLength(1);
      expect(calls[0].opts.method).toBe('PUT');
      expect(calls[0].url).toBe('https://s3.example.test/my-bucket/my-gums-backups/desert-kingdom-test.db');
      expect(calls[0].opts.headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKTEST\/\d{8}\/eu-test-1\/s3\/aws4_request/);
      expect(calls[0].opts.headers['x-amz-content-sha256']).toHaveLength(64);
      expect(String(calls[0].opts.body)).toBe('sqlite-bytes');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('يرمي خطأ واضحًا عند رفض التخزين', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'offsite-test-'));
    const file = path.join(tmp, 'b.db');
    fs.writeFileSync(file, 'x');
    const env = {
      BACKUP_S3_ENDPOINT: 'https://s3.example.test', BACKUP_S3_BUCKET: 'b',
      BACKUP_S3_ACCESS_KEY: 'A', BACKUP_S3_SECRET_KEY: 'S',
    };
    const fetchImpl = async () => ({ ok: false, status: 403, text: async () => 'AccessDenied' });
    try {
      await expect(offsite.uploadBackup(file, { env, fetchImpl })).rejects.toThrow(/s3_upload_failed_403/);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('⚠️ رصد اللاعبين فوق سقف القوة', () => {
  it('يرصد المتجاوزين فقط ويرتبهم تنازليًا', () => {
    const list = [
      { username: 'normal', level: 1, army_power: 10000 },
      { username: 'high', level: 1, army_power: 121755 },
      { username: 'edge', level: 6, army_power: 57777 },
      { username: 'old', level: 6, army_power: 70000 },
    ];
    const found = findPowerAnomalies(list);
    expect(found.map((x) => x.name)).toEqual(['high', 'old']);
    expect(found[0].ceiling).toBe(30000);
    expect(found[1].ceiling).toBe(57777);
  });
});

describe('⚡ كاش ملفات البناء المجزّأة', () => {
  it('ملفات /assets ذات البصمة تُخزَّن سنة بلا إعادة تحقق', () => {
    expect(cachePolicy('.js', '/assets/index-BEEmBqW4.js')).toBe('public, max-age=31536000, immutable');
    expect(cachePolicy('.css', '/assets/index-Do6ZOhgz.css')).toBe('public, max-age=31536000, immutable');
  });

  it('غير المجزّأ يبقى على سياسة إعادة التحقق', () => {
    expect(cachePolicy('.js', '/config/images.js')).toBe('public, max-age=0, must-revalidate');
    expect(cachePolicy('.html', '/index.html')).toBe('no-cache, must-revalidate');
  });
});

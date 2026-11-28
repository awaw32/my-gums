#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
run-generation-pack.py — ينفّذ حزمة البرومبتات كاملة وينزّل الصور ويثبّتها.

    python scripts/run-generation-pack.py --dry-run          # معاينة، بلا توليد
    python scripts/run-generation-pack.py --only enemy       # فئة واحدة فقط
    python scripts/run-generation-pack.py --limit 3          # أول 3 عناصر
    python scripts/run-generation-pack.py                    # الكل (يستهلك رصيد الصور)

المسار:
  حزمة JSON → API التوليد → رابط الصورة → تنزيل إلى _generated/raw/<key>.jpg
  → scripts/install-generated-assets.py يثبّتها في مساراتها الصحيحة.

إن فشل التنزيل (403 من خدمة التخزين) يحفظ الروابط في
_generated/raw/urls.json حتى يمكن تنزيلها لاحقًا يدويًا بدل إعادة التوليد.
"""
import argparse
import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.join(ROOT, "assets", "prompts", "generation-pack.json")
RAW = os.path.join(ROOT, "_generated", "raw")
URLS = os.path.join(RAW, "urls.json")

APP_ID = "100003"
APP_KEY = "38d2391985e2369a5fb8227d8e6cd5e5"
API = "https://autoglm-api.autoglm.ai/agentdr/v1/assistant/skills/generate-image-seedream"
TOKEN_URL = "http://127.0.0.1:18432/get_token"


def get_token():
    with urllib.request.urlopen(TOKEN_URL, timeout=20) as r:
        t = r.read().decode().strip()
    if not t:
        raise RuntimeError("التوكن فارغ من الخدمة المحلية")
    return t if t.lower().startswith("bearer ") else "Bearer " + t


def headers(token):
    ts = str(int(time.time()))
    sign = hashlib.md5(("%s&%s&%s" % (APP_ID, ts, APP_KEY)).encode()).hexdigest()
    return {
        "Authorization": token,
        "Content-Type": "application/json",
        "X-Auth-Appid": APP_ID,
        "X-Auth-TimeStamp": ts,
        "X-Auth-Sign": sign,
    }


def generate(prompt, token):
    body = json.dumps({"query": prompt}).encode()
    req = urllib.request.Request(API, data=body, headers=headers(token), method="POST")
    with urllib.request.urlopen(req, timeout=300) as r:
        data = json.loads(r.read().decode())
    if data.get("code") != 0:
        raise RuntimeError("API: %s" % data.get("msg"))
    return data["data"]["image_url"]


def download(url, dst):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=180) as r, open(dst, "wb") as f:
        f.write(r.read())
    return os.path.getsize(dst)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default=None, help="player-unit | enemy | boss | resource-icon | ui")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--force", action="store_true", help="أعد توليد ما نُزّل سابقًا")
    args = ap.parse_args()

    with open(PACK, encoding="utf-8") as f:
        pack = json.load(f)

    todo = [i for i in pack["items"] if not args.only or i["kind"] == args.only]
    if args.limit:
        todo = todo[: args.limit]

    if args.dry_run:
        print("معاينة: %d عنصرًا" % len(todo))
        for it in todo:
            print(" -", it["kind"].ljust(13), it["key"].ljust(18), it["path"])
        return

    os.makedirs(RAW, exist_ok=True)
    urls = {}
    if os.path.exists(URLS):
        with open(URLS, encoding="utf-8") as f:
            urls = json.load(f)

    token = get_token()
    ok = failed = 0
    for n, it in enumerate(todo, 1):
        dst = os.path.join(RAW, it["key"] + ".jpg")
        if os.path.exists(dst) and not args.force:
            print("[%d/%d] تخطّي (موجود) %s" % (n, len(todo), it["key"]))
            continue
        try:
            url = generate(it["prompt"], token)
            urls[it["key"]] = url
            with open(URLS, "w", encoding="utf-8") as f:
                json.dump(urls, f, ensure_ascii=False, indent=2)
            size = download(url, dst)
            ok += 1
            print("[%d/%d] ✓ %s  (%d KB)" % (n, len(todo), it["key"], size // 1024))
        except Exception as exc:
            failed += 1
            print("[%d/%d] ✗ %s  — %s" % (n, len(todo), it["key"], exc))

    print("\nنُزّل: %d · فشل: %d" % (ok, failed))
    if ok:
        print("التثبيت الآن: python scripts/install-generated-assets.py _generated/raw")
    if failed:
        print("الروابط الفاشلة محفوظة في _generated/raw/urls.json")
        sys.exit(1)


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
install-generated-assets.py — يثبّت الصور المولّدة في مساراتها الصحيحة داخل المشروع.

الاستخدام:
    python scripts/install-generated-assets.py <مجلد_الصور_الخام>
    python scripts/install-generated-assets.py <مجلد_الصور_الخام> --check

السلوك:
  • يقرأ assets/prompts/generation-pack.json
  • يبحث في المجلد عن ملف لكل «مفتاح» (مثل horse-lancer → horse-lancer.jpg أو
    horse_lancer.png أو أي صيغة)
  • يقصّ من المنتصف إلى مربّع، ثم يصغّر بـ LANCZOS إلى المقاس المطلوب (96/32/1024)
  • يحفظ PNG في المسار الهدف الذي تتوقّعه اللعبة
  • يكتب تقريرًا في assets/prompts/INSTALL-REPORT.md

لا يلمس أي ملف موجود مسبقًا: إن وُجد المسار الهدف يُتخطّى إلا مع --force.
"""
import json
import os
import sys

try:
    from PIL import Image
except ImportError:
    print("ERROR: Pillow غير مثبّت. شغّل: pip install pillow")
    sys.exit(1)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.join(ROOT, "assets", "prompts", "generation-pack.json")
REPORT = os.path.join(ROOT, "assets", "prompts", "INSTALL-REPORT.md")
EXTS = (".png", ".jpg", ".jpeg", ".webp", ".bmp")


def norm(s):
    return s.lower().replace("-", "").replace("_", "").replace(" ", "")


def find_source(folder, key):
    target = norm(key)
    best = None
    for name in sorted(os.listdir(folder)):
        base, ext = os.path.splitext(name)
        if ext.lower() not in EXTS:
            continue
        if norm(base) == target:
            return os.path.join(folder, name)
        if best is None and norm(base).startswith(target):
            best = os.path.join(folder, name)
    return best


def square_resize(src, dst, size):
    im = Image.open(src)
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGBA")
    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    im = im.crop((left, top, left + side, top + side))
    if size:
        im = im.resize((size, size), Image.LANCZOS)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst, "PNG", optimize=True)
    return im.size


def parse_size(s):
    if not s or "x" not in s:
        return None
    return int(s.split("x")[0])


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    check = "--check" in sys.argv

    if not os.path.exists(PACK):
        print("ERROR: لا توجد الحزمة. شغّل أولًا: python scripts/build-generation-pack.py")
        sys.exit(1)

    with open(PACK, encoding="utf-8") as f:
        pack = json.load(f)

    if check or not args:
        rows = []
        missing = 0
        for it in pack["items"]:
            p = os.path.join(ROOT, it["path"].replace("/", os.sep))
            if os.path.exists(p):
                with Image.open(p) as im:
                    rows.append(("موجود", it["key"], it["path"], "%dx%d" % im.size))
            else:
                missing += 1
                rows.append(("ناقص", it["key"], it["path"], "-"))
        write_report(rows, "فحص حالة الحزمة", missing, 0)
        print("فحص: %d ناقص من %d" % (missing, len(pack["items"])))
        return

    folder = args[0]
    if not os.path.isdir(folder):
        print("ERROR: مجلد غير موجود:", folder)
        sys.exit(1)

    rows = []
    installed = skipped = miss = 0
    for it in pack["items"]:
        dst = os.path.join(ROOT, it["path"].replace("/", os.sep))
        src = find_source(folder, it["key"])
        if not src:
            miss += 1
            rows.append(("لا مصدر", it["key"], it["path"], "-"))
            continue
        if os.path.exists(dst) and not force:
            skipped += 1
            rows.append(("موجود مسبقًا (تخطّي)", it["key"], it["path"], "-"))
            continue
        w, h = square_resize(src, dst, parse_size(it["size"]))
        installed += 1
        rows.append(("ثُبّت", it["key"], it["path"], "%dx%d" % (w, h)))

    write_report(rows, "تثبيت الأصول المولّدة", miss, installed)
    print("ثُبّت: %d · تخطّي: %d · بلا مصدر: %d" % (installed, skipped, miss))


def write_report(rows, title, missing, installed):
    lines = [
        "# " + title,
        "",
        "| الحالة | المفتاح | المسار | الأبعاد |",
        "| --- | --- | --- | --- |",
    ]
    for st, key, path, dim in rows:
        lines.append("| %s | `%s` | `%s` | %s |" % (st, key, path, dim))
    lines += ["", "**ناقص: %d · مثبّت: %d**" % (missing, installed), ""]
    with open(REPORT, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


if __name__ == "__main__":
    main()

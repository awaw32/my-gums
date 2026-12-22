#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
generate-hero-sprites.py — مولّد لوحات أبطال (sprite sheets) للعبة ملك الصحراء.

يولّد 32 إطارًا (16 أساسية + 16 حركة) لكل بطل، بمقاس 256×256، خلفية شفافة،
بأسلوب "خط نظيف + ألوان مسطّحة" مطابق للأبطال الموجودين (hero-prince.webp ...).
ثم يركّبها في شريط 4096×256 webp (lossless) في assets/images/map/heroes/.

الاستخدام:
    python scripts/generate-hero-sprites.py --build-pack
        # يبني حزمة البرومبتات (JSON) فقط، بلا استدعاء API

    python scripts/generate-hero-sprites.py --generate --hero warden
        # يولّد إطارات بطل واحد عبر API

    python scripts/generate-hero-sprites.py --generate --hero all
        # يولّد جميع الأبطال (3 × 32 = 96 إطار)

    python scripts/generate-hero-sprites.py --assemble --hero warden
        # يركّب الإطارات المولّدة في شريط webp

    python scripts/generate-hero-sprites.py --all --hero all
        # خط أنابيب كامل: برومبتات + توليد + إزالة خلفية + تركيب

    python scripts/generate-hero-sprites.py --all --hero all --dry-run
        # معاينة (بلا استدعاء API)

    python scripts/generate-hero-sprites.py --prompts-only --out prompts.json
        # تصدير البرومبتات لاستخدامها مع أي مولّد صور خارجي

الخيارات:
    --hero {warden,sorcerer,duelist,all}   (افتراضي: all)
    --backend {autoglm,openai,manual}      (افتراضي: autoglm)
    --api-key KEY                          مفتاح API (أو env OPENAI_API_KEY / AUTOGLM_TOKEN)
    --frames-dir DIR                       مجلد الإطارات (افتراضي: _generated/hero-frames)
    --force                                إعادة توليد الإطارات الموجودة
    --skip-bg-remove                       لا تُزل الخلفية (احتفظ بالخلفية)
    --bg-color COLOR                       لون الخلفية للتوليد (افتراضي: white)
    --limit N                              حد أقصى لعدد الإطارات (للاختبار)
    --dry-run                              معاينة فقط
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
FRAMES_DEFAULT = os.path.join(ROOT, "_generated", "hero-frames")
PACK_PATH = os.path.join(ROOT, "assets", "prompts", "hero-frames-pack.json")
HEROES_DIR = os.path.join(ROOT, "assets", "images", "map", "heroes")

# ──────────────────────────────────────────────────────────────────────
# 1. تعاريف الأبطال (3 أبطال جدد)
# ──────────────────────────────────────────────────────────────────────

HEROES = {
    "warden": {
        "name_ar": "حارسة الواحة",
        "sub": "حارسة ancient oasis",
        "description": (
            "A female desert guardian warrior, tall and athletic build, wearing light "
            "sand-colored scale armor over a cream linen tunic, a flowing white veil "
            "covering hair and lower face, gold-trimmed bracers and greaves, carrying "
            "a curved scimitar at her hip, determined amber eyes, intricate henna "
            "patterns on hands"
        ),
        "colors": "sand armor #ca9a55, cream veil #f5d7aa, gold trim #d6994b, "
                  "teal accent #2a9d8f, deep brown #4b2c13",
        "accent_color": "teal",
    },
    "sorcerer": {
        "name_ar": "الساحر",
        "sub": "ساحر الرمال",
        "description": (
            "A desert sorcerer mage, lean build, wearing deep indigo-blue robes with "
            "gold arabesque embroidery, a wide-brimmed woven hat with a dangling veil, "
            "holding a carved bone staff crowned with a swirling sand vortex and a "
            "glowing amber crystal, glowing golden eyes under the brim, ornate brass "
            "rings on fingers, a sash of madder-red"
        ),
        "colors": "deep indigo #1e3a5f, gold trim #d6994b, sand #ca9a55, "
                  "amber glow #f0bd57, madder-red sash #8f3b2c",
        "accent_color": "amber",
    },
    "duelist": {
        "name_ar": "المبارز الأسود",
        "sub": "مبارز الظلال",
        "description": (
            "A black-clad duelist swordsman, athletic and agile build, wearing dark "
            "leather armor with silver studs, a hooded cloak of charcoal grey, dual "
            "curved scimitars (one in each hand), a half-mask covering the lower face, "
            "sharp silver eyes, a crimson sash tied at the waist, light footwraps"
        ),
        "colors": "charcoal grey #2c2c2c, silver studs #c0c0c0, crimson sash #8f3b2c, "
                  "dark leather #4b2c13, cream accents #f5d7aa",
        "accent_color": "crimson",
    },
}

# ──────────────────────────────────────────────────────────────────────
# 2. تعاريف الإطارات (32 إطارًا)
# ──────────────────────────────────────────────────────────────────────

# الإطارات 0-15: اللوحة الأساسية (hero-<id>.webp)
BASE_FRAMES = [
    (0, "idle-1", "standing idle, relaxed upright pose, weapon at side, slight weight shift to left leg, calm breathing"),
    (1, "idle-2", "standing idle, slight breathing motion, chest expanded, weapon at side, subtle body sway"),
    (2, "walk-1", "walking pose, left foot forward stepping, right arm swinging forward, weapon following motion"),
    (3, "walk-2", "walking pose, right foot forward stepping, left arm swinging forward, weapon following motion"),
    (4, "run-1", "running pose, dynamic forward lean, left leg extended back, right leg forward, arms pumping"),
    (5, "run-2", "running pose, dynamic forward lean, right leg extended back, left leg forward, arms pumping"),
    (6, "ready", "ready stance, weapon raised diagonally in front, knees bent, weight centered, alert eyes"),
    (7, "jump", "jumping pose, both legs bent upward, arms raised for balance, weapon trailing behind"),
    (8, "windup", "windup pose, weapon drawn back behind shoulder, body coiled, preparing to strike"),
    (9, "strike", "strike pose, weapon extended forward horizontally, body lunging forward, full arm extension"),
    (10, "follow", "follow-through pose, weapon sweeping downward past target, body rotating, momentum carrying"),
    (11, "guard", "guard pose, weapon raised vertically in front of face, knees bent, defensive stance"),
    (12, "hurt", "hurt pose, recoiling backward, weapon dropped low, body flinching, pained expression"),
    (13, "down", "downed pose, kneeling on one knee, weapon on ground, head bowed, exhausted"),
    (14, "throw", "throwing pose, weapon arm extended forward releasing projectile, body following through"),
    (15, "victory", "victory pose, weapon raised high overhead, triumphant stance, chest out, proud"),
]

# الإطارات 16-31: لوحة الحركة (hero-<id>-move.webp)
MOVE_FRAMES = [
    (16, "run-cycle-1", "running cycle frame 1, left foot touching ground, body mid-stride, arms in motion"),
    (17, "run-cycle-2", "running cycle frame 2, left foot planted, body lowering, arms swinging"),
    (18, "run-cycle-3", "running cycle frame 3, right foot lifting, body rising, arms crossing"),
    (19, "run-cycle-4", "running cycle frame 4, right foot airborne, body highest, arms extended"),
    (20, "walk-cycle-1", "walking cycle frame 1, left heel striking ground, arms natural swing"),
    (21, "walk-cycle-2", "walking cycle frame 2, left foot flat, body passing over, arms swinging"),
    (22, "walk-cycle-3", "walking cycle frame 3, right heel striking, arms natural swing"),
    (23, "walk-cycle-4", "walking cycle frame 4, right foot flat, body passing over, arms swinging"),
    (24, "brake", "braking pose, leaning back, heels digging in, arms out for balance, weapon trailing"),
    (25, "start", "starting pose, leaning forward, pushing off ground, first step, explosive motion"),
    (26, "windup-low", "low windup pose, weapon drawn back low, body crouching, preparing for heavy strike"),
    (27, "mid-swing", "mid-swing pose, weapon at peak arc, body rotating, maximum power position"),
    (28, "slam", "slam pose, weapon striking downward, body bent forward, impact moment"),
    (29, "recover", "recovery pose, rising from strike, weapon pulling back, regaining balance"),
    (30, "knockback", "knockback pose, body thrown backward, limbs flailing, weapon flying"),
    (31, "fallen", "fallen pose, lying on ground, weapon beside body, defeated position"),
]

# ──────────────────────────────────────────────────────────────────────
# 3. نمط البرومبت (مطابق للأبطال الموجودين)
# ──────────────────────────────────────────────────────────────────────

STYLE_PREFIX = (
    "2D game sprite, single character, side view facing right, "
)

STYLE_SUFFIX = (
    ", full body visible, character centered in frame, "
    "transparent background, clean line art, flat colors, no shading gradients, "
    "no black outline, hard edges, "
    "desert fantasy theme, 256x256 pixels, "
    "no text, no letters, no logo, no watermark, no border, no frame, no UI, "
    "no background scenery, no shadows on ground"
)

HERO_PROMPT_TEMPLATE = (
    "{style_prefix}"
    "{hero_desc}, "
    "{pose_desc}, "
    "wearing {hero_colors}, "
    "{style_suffix}"
)

# ──────────────────────────────────────────────────────────────────────
# 4. API (autoglm — نفس نمط run-generation-pack.py)
# ──────────────────────────────────────────────────────────────────────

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


def api_headers(token):
    ts = str(int(time.time()))
    sign = hashlib.md5(("%s&%s&%s" % (APP_ID, ts, APP_KEY)).encode()).hexdigest()
    return {
        "Authorization": token,
        "Content-Type": "application/json",
        "X-Auth-Appid": APP_ID,
        "X-Auth-TimeStamp": ts,
        "X-Auth-Sign": sign,
    }


def generate_autoglm(prompt, token):
    body = json.dumps({"query": prompt}).encode()
    req = urllib.request.Request(API, data=body, headers=api_headers(token), method="POST")
    with urllib.request.urlopen(req, timeout=300) as r:
        data = json.loads(r.read().decode())
    if data.get("code") != 0:
        raise RuntimeError("API: %s" % data.get("msg"))
    return data["data"]["image_url"]


def download_url(url, dst):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=180) as r, open(dst, "wb") as f:
        f.write(r.read())
    return os.path.getsize(dst)


# ──────────────────────────────────────────────────────────────────────
# 5. OpenAI DALL-E backend (بديل)
# ──────────────────────────────────────────────────────────────────────

def generate_openai(prompt, api_key):
    """Generate image via OpenAI DALL-E 3 API."""
    body = json.dumps({
        "model": "dall-e-3",
        "prompt": prompt,
        "n": 1,
        "size": "1024x1024",
        "quality": "standard",
        "response_format": "url",
    }).encode()
    req = urllib.request.Request(
        "https://api.openai.com/v1/images/generations",
        data=body,
        headers={
            "Authorization": "Bearer " + api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=300) as r:
        data = json.loads(r.read().decode())
    return data["data"][0]["url"]


# ──────────────────────────────────────────────────────────────────────
# 6. إزالة الخلفية
# ──────────────────────────────────────────────────────────────────────

def remove_background_rembg(src, dst):
    """Remove background using rembg library."""
    try:
        from rembg import remove
        from PIL import Image
        inp = Image.open(src)
        out = remove(inp)
        out.save(dst)
        return True
    except ImportError:
        return False


def remove_background_color(src, dst, bg_color="white"):
    """Remove solid-color background by making it transparent."""
    from PIL import Image
    im = Image.open(src).convert("RGBA")
    # Determine background color to remove
    if bg_color.lower() in ("white", "w"):
        target = (255, 255, 255)
    elif bg_color.lower() in ("green", "g"):
        target = (0, 255, 0)
    elif bg_color.lower() in ("blue", "b"):
        target = (0, 0, 255)
    else:
        target = (255, 255, 255)

    data = list(im.getdata())
    new_data = []
    for px in data:
        # Calculate color distance
        dist = ((px[0] - target[0]) ** 2 +
                (px[1] - target[1]) ** 2 +
                (px[2] - target[2]) ** 2) ** 0.5
        if dist < 60:  # threshold for background
            new_data.append((px[0], px[1], px[2], 0))
        else:
            new_data.append(px)
    im.putdata(new_data)
    im.save(dst)
    return True


def remove_background(src, dst, bg_color="white"):
    """Try rembg first, fall back to color-based removal."""
    if remove_background_rembg(src, dst):
        return "rembg"
    remove_background_color(src, dst, bg_color)
    return "color-based"


# ──────────────────────────────────────────────────────────────────────
# 7. تركيب الشريط
# ──────────────────────────────────────────────────────────────────────

def assemble_sheet(hero, frames_dir, move=False):
    """Assemble 16 frames into a 4096x256 webp sheet."""
    from PIL import Image

    suffix = "-move" if move else ""
    frame_range = range(16, 32) if move else range(0, 16)

    frames = []
    for fn in frame_range:
        if move:
            path = os.path.join(frames_dir, f"{hero}_frame_{fn:02d}_move.png")
        else:
            path = os.path.join(frames_dir, f"{hero}_frame_{fn:02d}.png")
        if not os.path.exists(path):
            # Try without zero-padding variations
            alt = os.path.join(frames_dir, f"{hero}_frame_{fn}.png")
            if move:
                alt = os.path.join(frames_dir, f"{hero}_frame_{fn}_move.png")
            if os.path.exists(alt):
                path = alt
            else:
                print(f"  ⚠ Missing frame {fn}: {path}")
                return None
        frames.append(path)

    if len(frames) < 16:
        print(f"  ⚠ Need 16 frames, found {len(frames)} for {hero}{'-move' if move else ''}")
        return None

    out = Image.new("RGBA", (4096, 256), (0, 0, 0, 0))
    for i, fpath in enumerate(frames):
        im = Image.open(fpath).convert("RGBA").resize((256, 256), Image.LANCZOS)
        out.paste(im, (i * 256, 0), im)

    out_path = os.path.join(HEROES_DIR, f"hero-{hero}{suffix}.webp")
    os.makedirs(HEROES_DIR, exist_ok=True)
    out.save(out_path, "WEBP", lossless=True, quality=95)
    print(f"  ✓ Saved {out_path} ({out.size})")
    return out_path


# ──────────────────────────────────────────────────────────────────────
# 8. بناء حزمة البرومبتات
# ──────────────────────────────────────────────────────────────────────

def build_frame_prompt(hero_id, frame_num, pose_name, pose_desc, is_move=False):
    """Build a prompt for a single frame."""
    hero = HEROES[hero_id]
    hero_desc = hero["description"]
    hero_colors = hero["colors"]

    # إضافة وصف الوضعية
    full_pose = pose_desc

    # إضافة معلومات الإطار (للتناسق)
    frame_hint = "frame %d of 16 in sprite sheet" % frame_num

    prompt = HERO_PROMPT_TEMPLATE.format(
        style_prefix=STYLE_PREFIX,
        hero_desc=hero_desc,
        pose_desc=full_pose,
        hero_colors=hero_colors,
        style_suffix=STYLE_SUFFIX,
    )

    # إضافة تلميح الإطار
    prompt += " " + frame_hint

    return prompt


def build_pack(heroes_list):
    """Build the hero frames generation pack."""
    items = []
    for hero_id in heroes_list:
        if hero_id not in HEROES:
            print(f"  ⚠ Unknown hero: {hero_id}")
            continue
        hero = HEROES[hero_id]

        # إطارات أساسية (0-15)
        for frame_num, pose_name, pose_desc in BASE_FRAMES:
            prompt = build_frame_prompt(hero_id, frame_num, pose_name, pose_desc, is_move=False)
            items.append({
                "hero": hero_id,
                "frame": frame_num,
                "sheet": "base",
                "pose": pose_name,
                "filename": f"{hero_id}_frame_{frame_num:02d}.png",
                "path": f"_generated/hero-frames/{hero_id}_frame_{frame_num:02d}.png",
                "prompt": prompt,
            })

        # إطارات الحركة (16-31)
        for frame_num, pose_name, pose_desc in MOVE_FRAMES:
            prompt = build_frame_prompt(hero_id, frame_num, pose_name, pose_desc, is_move=True)
            items.append({
                "hero": hero_id,
                "frame": frame_num,
                "sheet": "move",
                "pose": pose_name,
                "filename": f"{hero_id}_frame_{frame_num:02d}_move.png",
                "path": f"_generated/hero-frames/{hero_id}_frame_{frame_num:02d}_move.png",
                "prompt": prompt,
            })

    pack = {
        "schema": 1,
        "project": "Desert Kingdom / ملك الصحراء",
        "description": "Hero sprite sheet frames (32 per hero: 16 base + 16 move)",
        "style": "clean line art, flat colors, no shading gradients, transparent background",
        "frame_size": "256x256",
        "sheet_size": "4096x256",
        "heroes": heroes_list,
        "counts": {
            "heroes": len(heroes_list),
            "frames_per_hero": 32,
            "total_frames": len(items),
        },
        "items": items,
    }
    return pack


# ──────────────────────────────────────────────────────────────────────
# 9. التوليد
# ──────────────────────────────────────────────────────────────────────

def generate_frames(pack, args):
    """Generate frames using the selected backend."""
    frames_dir = args.frames_dir
    os.makedirs(frames_dir, exist_ok=True)

    todo = pack["items"]
    if args.limit:
        todo = todo[:args.limit]

    # تصفية حسب البطل
    if args.hero and args.hero != "all":
        todo = [i for i in todo if i["hero"] == args.hero]

    # تخطّي الإطارات الموجودة (إلا مع --force)
    if not args.force:
        filtered = []
        for it in todo:
            dst = os.path.join(ROOT, it["path"])
            if os.path.exists(dst):
                print(f"  ⏭ Skip (exists): {it['hero']} frame {it['frame']} ({it['pose']})")
                continue
            filtered.append(it)
        todo = filtered

    if args.dry_run:
        print(f"\nمعاينة: {len(todo)} إطارًا")
        for it in todo:
            print(f"  - {it['hero']} frame {it['frame']:2d} ({it['pose']})")
        return 0, 0

    backend = args.backend
    api_key = args.api_key

    # إعداد API key
    if backend == "openai" and not api_key:
        api_key = os.environ.get("OPENAI_API_KEY", "")
        if not api_key:
            print("ERROR: مفتاح OpenAI غير موجود. استخدم --api-key أو env OPENAI_API_KEY")
            sys.exit(1)

    if backend == "autoglm":
        try:
            token = get_token()
        except Exception as e:
            print(f"ERROR: فشل الحصول على توكن autoglm: {e}")
            print("  تأكد من تشغيل الخدمة المحلية على منفذ 18432")
            sys.exit(1)

    ok = 0
    failed = 0
    urls = {}

    # تحميل URLs السابقة
    urls_path = os.path.join(frames_dir, "urls.json")
    if os.path.exists(urls_path):
        with open(urls_path, encoding="utf-8") as f:
            urls = json.load(f)

    for n, it in enumerate(todo, 1):
        dst = os.path.join(ROOT, it["path"])
        key = f"{it['hero']}_frame_{it['frame']:02d}{'_move' if it['sheet'] == 'move' else ''}"

        print(f"[{n}/{len(todo)}] {it['hero']} frame {it['frame']:2d} ({it['pose']})...", end=" ", flush=True)

        try:
            if backend == "autoglm":
                url = generate_autoglm(it["prompt"], token)
            elif backend == "openai":
                url = generate_openai(it["prompt"], api_key)
            else:
                print("SKIP (manual mode)")
                continue

            urls[key] = url
            with open(urls_path, "w", encoding="utf-8") as f:
                json.dump(urls, f, ensure_ascii=False, indent=2)

            # تنزيل
            tmp_dst = dst + ".tmp"
            size = download_url(url, tmp_dst)

            # إزالة الخلفية (إلا مع --skip-bg-remove)
            if not args.skip_bg_remove:
                remove_background(tmp_dst, dst, args.bg_color)
                os.remove(tmp_dst)
            else:
                os.rename(tmp_dst, dst)

            ok += 1
            print(f"✓ ({size // 1024} KB)")

        except Exception as exc:
            failed += 1
            print(f"✗ {exc}")

    print(f"\nنُزّل: {ok} · فشل: {failed}")
    if failed:
        print("الروابط الفاشلة محفوظة في", urls_path)
    return ok, failed


# ──────────────────────────────────────────────────────────────────────
# 10. التحقق
# ──────────────────────────────────────────────────────────────────────

def validate_sheets(heroes_list):
    """Validate generated sheets."""
    from PIL import Image
    all_ok = True
    for hero_id in heroes_list:
        for suffix in ["", "-move"]:
            path = os.path.join(HEROES_DIR, f"hero-{hero_id}{suffix}.webp")
            if not os.path.exists(path):
                print(f"  ✗ Missing: {path}")
                all_ok = False
                continue
            im = Image.open(path)
            if im.size != (4096, 256):
                print(f"  ✗ Wrong size: {path} = {im.size} (expected 4096x256)")
                all_ok = False
                continue
            if im.mode != "RGBA":
                print(f"  ✗ Wrong mode: {path} = {im.mode} (expected RGBA)")
                all_ok = False
                continue
            # Check transparency
            has_transparent = any(px[3] == 0 for px in im.getdata())
            if not has_transparent:
                print(f"  ⚠ No transparent pixels: {path}")
            print(f"  ✓ {path} ({im.size}, {im.mode}, transparent={has_transparent})")
    return all_ok


# ──────────────────────────────────────────────────────────────────────
# 11. CLI
# ──────────────────────────────────────────────────────────────────────

def main():
    ap = argparse.ArgumentParser(
        description="مولّد لوحات أبطال (sprite sheets) للعبة ملك الصحراء",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    ap.add_argument("--build-pack", action="store_true", help="بناء حزمة البرومبتات")
    ap.add_argument("--generate", action="store_true", help="توليد الإطارات عبر API")
    ap.add_argument("--assemble", action="store_true", help="تركيب الإطارات في شرائط webp")
    ap.add_argument("--all", action="store_true", help="خط أنابيب كامل")
    ap.add_argument("--prompts-only", action="store_true", help="تصدير البرومبتات فقط")
    ap.add_argument("--hero", default="all", help="warden | sorcerer | duelist | all")
    ap.add_argument("--backend", default="autoglm", choices=["autoglm", "openai", "manual"])
    ap.add_argument("--api-key", default="", help="مفتاح API")
    ap.add_argument("--frames-dir", default=FRAMES_DEFAULT, help="مجلد الإطارات")
    ap.add_argument("--out", default="", help="ملف الإخراج (للبرومبتات)")
    ap.add_argument("--force", action="store_true", help="إعادة توليد الإطارات الموجودة")
    ap.add_argument("--skip-bg-remove", action="store_true", help="لا تُزل الخلفية")
    ap.add_argument("--bg-color", default="white", help="لون الخلفية (white/green/blue)")
    ap.add_argument("--limit", type=int, default=0, help="حد أقصى للإطارات")
    ap.add_argument("--dry-run", action="store_true", help="معاينة فقط")
    ap.add_argument("--validate", action="store_true", help="التحقق من الشرائط")
    args = ap.parse_args()

    # تحديد قائمة الأبطال
    if args.hero == "all":
        heroes_list = list(HEROES.keys())
    else:
        heroes_list = [args.hero]

    # بناء الحزمة
    if args.build_pack or args.all or args.generate or args.prompts_only:
        print("بناء حزمة البرومبتات...")
        pack = build_pack(heroes_list)
        os.makedirs(os.path.dirname(PACK_PATH), exist_ok=True)
        with open(PACK_PATH, "w", encoding="utf-8") as f:
            json.dump(pack, f, ensure_ascii=False, indent=2)
        print(f"  ✓ {len(pack['items'])} إطارًا لـ {len(heroes_list)} أبطال → {PACK_PATH}")

    # تصدير البرومبتات
    if args.prompts_only:
        out_path = args.out or "hero-prompts.json"
        with open(PACK_PATH, encoding="utf-8") as f:
            pack = json.load(f)
        # تصدير بتنسيق مبسط
        simplified = []
        for it in pack["items"]:
            simplified.append({
                "hero": it["hero"],
                "frame": it["frame"],
                "pose": it["pose"],
                "prompt": it["prompt"],
                "output": it["filename"],
            })
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(simplified, f, ensure_ascii=False, indent=2)
        print(f"  ✓ تصدير {len(simplified)} برومبت → {out_path}")
        return

    # توليد
    if args.generate or args.all:
        with open(PACK_PATH, encoding="utf-8") as f:
            pack = json.load(f)
        print(f"\nتوليد {len(pack['items'])} إطارًا (backend: {args.backend})...")
        ok, failed = generate_frames(pack, args)
        if failed > 0:
            print(f"\n⚠ {failed} إطار فشل. راجع urls.json لإعادة المحاولة.")

    # تركيب
    if args.assemble or args.all:
        print("\nتركيب الشرائط...")
        for hero_id in heroes_list:
            # إطارات أساسية (0-15)
            assemble_sheet(hero_id, args.frames_dir, move=False)
            # إطارات الحركة (16-31)
            assemble_sheet(hero_id, args.frames_dir, move=True)

    # تحقق
    if args.validate or args.all:
        print("\nالتحقق من الشرائط...")
        all_ok = validate_sheets(heroes_list)
        if all_ok:
            print("  ✓ جميع الشرائط صحيحة")
        else:
            print("  ✗ بعض الشرائط بها مشاكل")

    # تعليمات التكامل (بعد التوليد)
    if args.all and not args.dry_run:
        print("\n" + "=" * 60)
        print("الخطوات التالية (تكامل الكود):")
        print("=" * 60)
        print("1. تحقق من الشرائط في assets/images/map/heroes/")
        print("2. حدّث server/logic/heroChoice.js:")
        print('   HERO_IDS = [..., "warden", "sorcerer", "duelist"]')
        print("3. حدّث js/combat/hero-rig.js:")
        print('   HERO_SHEETS = [..., "warden", "sorcerer", "duelist"]')
        print('   MOVE_SHEETS = new Set([... , "warden", "sorcerer", "duelist"])')
        print("   HERO_CHOICES append: warden, sorcerer, duelist")
        print("4. شغّل: npx vitest run && npm run build")
        print("=" * 60)


if __name__ == "__main__":
    main()

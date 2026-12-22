#!/usr/bin/env python3
"""Assemble 16 frames (256x256) into a 4096x256 webp sheet (transparent)."""
import sys, os, glob

def main():
    if len(sys.argv) < 3:
        print("Usage: assemble-hero-sheet.py <hero_id> <frames_dir> [--move]")
        sys.exit(1)
    hero = sys.argv[1]
    frames_dir = sys.argv[2]
    move = "--move" in sys.argv
    try:
        from PIL import Image
    except ImportError:
        print("Install pillow: pip install pillow"); sys.exit(1)
    frames = sorted(glob.glob(os.path.join(frames_dir, "frame_*.png")))
    if not frames:
        frames = sorted(glob.glob(os.path.join(frames_dir, "frame_*.webp")))
    if len(frames) < 16:
        print(f"Need 16 frames, found {len(frames)}"); sys.exit(1)
    frames = frames[:16]
    out = Image.new("RGBA", (4096, 256), (0,0,0,0))
    for i, f in enumerate(frames):
        im = Image.open(f).convert("RGBA").resize((256,256))
        out.paste(im, (i*256, 0), im)
    suffix = "-move" if move else ""
    path = f"assets/images/map/heroes/hero-{hero}{suffix}.webp"
    out.save(path, "WEBP", lossless=True, quality=95)
    print("Saved", path, out.size)

if __name__ == "__main__":
    main()

# Hero Addition Patch (apply after images arrive)

## New hero IDs
- warden (حارسة الواحة)
- sorcerer (الساحر)
- duelist (المبارز الأسود)

## Steps (after placing hero-<id>.webp and hero-<id>-move.webp in assets/images/map/heroes/)

### 1. server/logic/heroChoice.js
HERO_IDS = ["prince", "hooded", "horned", "lion", "ember", "warden", "sorcerer", "duelist"]

### 2. js/combat/hero-rig.js
HERO_SHEETS = ["prince", "hooded", "horned", "lion", "ember", "warden", "sorcerer", "duelist"]
MOVE_SHEETS = new Set(["prince", "hooded", "horned", "lion", "ember", "warden", "sorcerer", "duelist"])
HERO_CHOICES append:
  { id: "warden", name: "حارسة الواحة", sub: "..." },
  { id: "sorcerer", name: "الساحر", sub: "..." },
  { id: "duelist", name: "المبارز الأسود", sub: "..." }

### 3. Run quality gate
npx vitest run && npm run build

## Image spec (per frame)
- 256x256 per frame, 16 frames in a row = 4096x256 webp, transparent background.
- Pose order 0-1 idle, 2-3 walk, 4-5 run, 6 ready, 7 jump, 8 windup, 9 strike, 10 follow, 11 guard, 12 hurt, 13 down, 14 throw, 15 victory.
- Move sheet (frames 16-31): run cycle 16-19, walk 20-23, brake 24, start 25, windupLow 26, midSwing 27, slam 28, recover 29, knockback 30, fallen 31.

## Image generation prompt template (for AI generators)
"2D game sprite sheet, 16 frames in a single horizontal row, each frame 256x256 pixels, total 4096x256, transparent background (PNG alpha), character centered, consistent proportions, side view facing right, fantasy desert theme, frame poses: 0-1 idle breathing, 2-3 walk, 4-5 run, 6 ready stance, 7 jump, 8 windup (weapon back), 9 strike (weapon forward), 10 follow-through, 11 guard (weapon up), 12 hurt (recoil), 13 downed, 14 throw, 15 victory (weapon raised). Style: match existing heroes (clean line art, flat colors, no shading gradients). Character: <DESCRIPTION>."

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
build-generation-pack.py
يبني assets/prompts/generation-pack.json — حزمة برومبتات كاملة لكل أصل ناقص،
مبنية على قالب النمط المستخرج من أصول المشروع (docs/STYLE-GUIDE.md).

كل عنصر في الحزمة يحمل: المفتاح، المسار الهدف، المقاس، الاسم العربي، والبرومبت النهائي.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

STYLE = (
    "Semi-realistic painterly digital illustration, visible soft brushwork, "
    "NO black outline, NO cel-shading, NO flat vector look. Arabic desert fantasy, "
    "Arabian Peninsula feel. Palette strictly limited to: deep brown #4b2c13, warm sand "
    "#ca9a55, cream linen #f5d7aa, brass gold #d6994b, one madder-red accent #8f3b2c. "
    "Golden-hour backlight, thin warm rim light on shoulders and head edge, faces lit by "
    "warm bounce light, never white. Framed chest-up, slightly off-centre, 5-10 degree tilt. "
    "Background: softly blurred sunlit sand dunes and hazy warm sky, no sharp detail. "
    "Cinematic contrast, strong readable silhouette at 96x96 px. "
    "No text, no letters, no logo, no watermark, no border, no frame, no UI."
)

ICON_STYLE = (
    "Single game inventory icon on a plain white background, glossy casual-mobile 3D render, "
    "warm brass-gold #d6994b and terracotta #8f3b2c materials with cream #f5d7aa highlights, "
    "soft studio lighting from upper left, subtle contact shadow, crisp clean edges, "
    "object centred and filling 80% of the square, no text, no letters, no logo, "
    "no watermark, no border, no frame, no background scenery."
)

UI_STYLE = (
    "Mobile 4X strategy game UI asset, luxury Arabian Nights style: ornate brass-gold "
    "#c9a227 arabesque filigree over deep navy #16213e panels and cream parchment #f2e6cf "
    "surfaces, subtle inner bevel, soft top-light, crisp vector-clean edges, "
    "no text, no letters, no numbers, no logo, no watermark."
)

items = []


def add(kind, key, path, size, ar_name, subject, note="", style=STYLE):
    items.append({
        "key": key,
        "kind": kind,
        "path": path,
        "size": size,
        "name_ar": ar_name,
        "prompt": subject.strip().rstrip(".") + ". " + style,
        "note_ar": note,
    })


# ---------------------------------------------------------------- وحدات اللاعب
PLAYER = [
    ("spearman-guard", "assets/images/army/spearman_guard_96.png", "حرس الرماح",
     "A veteran desert spearman-guard: conical brass helmet with a long nose-guard and a "
     "cream cloth tail, lamellar armour over a cream linen tunic, a round leather shield with "
     "a hammered brass boss, holding a tall spear upright, weathered grey-flecked beard, calm "
     "stern eyes, a thin red sash across the chest",
     "وحدة دفاعية للمرحلة الثانية — تُكمل مثلث الرمح/السيف/القوس الناقص في جيش اللاعب."),
    ("horse-lancer", "assets/images/army/horse_lancer_96.png", "فرسان الخيل",
     "An Arab light cavalry lancer mounted on a bay horse with a white blaze: white turban "
     "wrapped with a red tail, cream cloak, brass-trimmed reins and stirrup, couched lance "
     "with a small pennant, short dark beard, focused gaze, dust rising at the horse's chest",
     "الخيّالة هم الفجوة الكبرى: عندك جمل لكن لا خيل. تخترق صفوف الرماح."),
    ("siege-engineer", "assets/images/army/siege_engineer_96.png", "مهندس الحصار",
     "A desert siege engineer: leather apron over a dust-stained tunic, brass-framed goggles "
     "pushed up on the forehead, coiled rope on the shoulder, wooden mallet in one hand and a "
     "rolled parchment plan in the other, oiled beard, sharp evaluating eyes",
     "الوحدة الوحيدة القادرة على هدم أسوار القلاع — غير موجودة في اللعبة إطلاقًا."),
    ("royal-guard", "assets/images/army/royal_guard_96.png", "الحرس الملكي",
     "An elite royal guard of the desert king: polished brass scale armour with gold arabesque "
     "engraving, a crimson plume on the helmet, a curved scimitar resting on the shoulder, "
     "a long cream cloak with gold hem, trimmed black beard, unreadable disciplined expression",
     "وحدة نخبة متأخرة اللعبة — تُستخدم كحرس شخصي للقائد في وضع الحصار."),
    ("bedouin-scout", "assets/images/army/bedouin_scout_96.png", "بدوي كشّاف",
     "A lean Bedouin scout: indigo-dyed head wrap, layered dust-coloured robes, a short bow "
     "slung across the back with a quiver, a brass spyglass in one hand, sun-weathered face "
     "with sharp narrowed eyes, sand grains on the shoulders",
     "وحدة استطلاع — تكشف ضباب الحرب على الخريطة (الميزة غير موجودة الآن)."),
    ("caravan-merchant", "assets/images/army/caravan_merchant_96.png", "تاجر القافلة",
     "A wealthy caravan merchant: cream turban with a gold-thread band, layered robes of "
     "terracotta and cream, brass rings and a heavy coin purse at the belt, one hand resting "
     "on a rolled carpet bundle, groomed dark beard, shrewd half-smile",
     "وحدة اقتصادية — ترفع عائد التجارة وتفتح مسارات القوافل."),
    ("falconer", "assets/images/army/falconer_96.png", "الصقّار",
     "A desert falconer: thick leather gauntlet on the raised forearm, a hooded peregrine "
     "falcon perched on it, cream head cloth, sand-coloured cloak, brass bell and jesses on "
     "the bird, weathered smiling face",
     "وحدة كشف جوي + شعار بصري قوي للعبة (الصقر رمز «صقر الصحراء»)."),
    ("shield-bearer", "assets/images/army/shield_bearer_96.png", "حامل الدرع",
     "A heavy shield-bearer: a tall rectangular tower shield of layered hide and brass bands "
     "planted in front of him, chainmail under a cream surcoat, helmet with a mail aventail, "
     "only the eyes and the bridge of the nose visible, braced stance",
     "درع أمامي (tank) — يمتص ضرر رشقات الرماة في وضع الحشد."),
]

for key, path, ar, subj, note in PLAYER:
    add("player-unit", key, path, "96x96", ar, subj, note)

# ---------------------------------------------------------------- أعداء بلا صورة
ENEMIES = [
    ("desert_scorpion", "assets/images/monsters/desert_scorpion_96.png", "عقرب صحراوي",
     "A desert scorpion the size of a dog: ochre-brown segmented carapace with sand-crusted "
     "plates, raised stinger dripping venom, two heavy pincers, small amber eyes, half-buried "
     "in a dune with loose sand sliding off its back",
     "المعرّف desert_scorpion (مستوى 3) — حالياً يرث صورة الذئب من _getMonsterImageKey."),
    ("desert_thief", "assets/images/monsters/desert_thief_96.png", "لص صحراوي",
     "A wiry desert thief: indigo face wrap, patched sand-coloured robes, a curved dagger "
     "held low, a stolen brass trinket clutched in the other hand, narrow watchful eyes",
     "المعرّف desert_thief (5) — يرث صورة الذئب حالياً."),
    ("palace-ghost", "assets/images/monsters/palace_ghost_96.png", "شبح القصر",
     "The translucent ghost of a forgotten palace king: faded royal robes, a broken circlet, "
     "pale blue-violet inner glow, hollow luminous eyes, dust motes and torn veil edges "
     "dissolving into the air, one hand raised in a silent command",
     "المعرّف palace_ghost (15) — يرث صورة محارب الظل حالياً."),
    ("shadow-knight", "assets/images/monsters/shadow_knight_96.png", "فارس الظل",
     "A shadow knight: blackened plate armour with faint violet rune glow in the seams, "
     "a closed visored helm with two burning purple eye-slits, a long straight sword held "
     "point-down, a tattered dark cloak that dissolves into smoke at the edges",
     "المعرّف shadow_knight (18) — بلا صورة."),
    ("sand-sorcerer", "assets/images/monsters/sand_sorcerer_96.png", "ساحر متجول",
     "A wandering sand sorcerer: layered dust-grey robes, a wide-brimmed woven hat, a carved "
     "bone staff crowned with a swirling vortex of sand and faint gold sparks, glowing amber "
     "eyes under the brim, a scarf across the lower face",
     "المعرّف sand_sorcerer (22) — بلا صورة."),
    ("mountain-warrior", "assets/images/monsters/mountain_warrior_96.png", "محارب الغزو",
     "A mountain-clan raider: heavy fur and hide over chainmail, a horned iron helmet, a "
     "two-handed axe resting across the shoulders, braided beard with brass rings, scarred "
     "cheek, cold grey-brown eyes",
     "المعرّف mountain_warrior (30) — بلا صورة."),
    ("iron-knight", "assets/images/monsters/iron_knight_96.png", "فارس الحديد",
     "An iron knight in full mail and plate of dull hammered iron: closed great-helm with a "
     "brass cross-shaped visor slit, a heavy kite shield with a riveted iron rim, a broad "
     "sword, dust and rust streaks on the metal, no skin visible",
     "المعرّف iron_knight (35) — بلا صورة."),
    ("mountain-eagle", "assets/images/monsters/mountain_eagle_96.png", "عصفور الجبل",
     "A gigantic mountain eagle: dark brown-gold plumage with cream chest, a hooked bone-"
     "coloured beak, one furious golden eye, spread wings filling the frame, talons curled, "
     "wind-torn feathers",
     "المعرّف mountain_eagle (40) — بلا صورة."),
    ("armored-knight", "assets/images/monsters/armored_knight_96.png", "فارس مدرع",
     "A fully armoured desert knight: brass-inlaid plate over scale, a crimson tabard, an "
     "ornate helmet with a narrow eye slit and a plume, a lance and a heater shield bearing "
     "a worn crescent, polished but battle-scored",
     "المعرّف armored_knight (55) — بلا صورة."),
    ("war-sorcerer", "assets/images/monsters/war_sorcerer_96.png", "ساحر حرب",
     "A war sorcerer: crimson and black layered robes with brass sigils, a bare tattooed "
     "forearm holding a curved dagger wreathed in ember-light, half the face painted with "
     "ochre sigils, braided beard, fanatic stare",
     "المعرّف war_sorcerer (60) — بلا صورة."),
    ("royal-rebel", "assets/images/monsters/royal_rebel_96.png", "متمرد ملكي",
     "A royal rebel pretender: a stolen royal breastplate over ragged cream robes, a "
     "half-broken gold circlet on dark hair, a scimitar with a royal hilt, bitter proud face "
     "with a thin scar, crimson sash torn at the edge",
     "المعرّف royal_rebel (75) — بلا صورة."),
    ("fleet-knight", "assets/images/monsters/fleet_knight_96.png", "فارس الأسطول",
     "A corsair fleet knight: salt-stained scale armour with a brass breastplate, a wet "
     "indigo cloak, a boarding axe in one hand and a rope-coiled grapnel in the other, "
     "sun-darkened face, sea wind in the background haze",
     "المعرّف fleet_knight (85) — بلا صورة."),
    ("dark-sorcerer", "assets/images/monsters/dark_sorcerer_96.png", "ساحر الظلام",
     "A dark sorcerer of the desert night: deep violet-black robes edged with tarnished "
     "silver, a hood casting the eyes into darkness except two pale violet glows, a staff "
     "topped with a floating black shard, wisps of shadow curling from the sleeves",
     "المعرّف dark_sorcerer (95) — بلا صورة."),
]

for eid, path, ar, subj, note in ENEMIES:
    add("enemy", eid, path, "96x96", ar, subj, note)

# ---------------------------------------------------------------- زعماء (موجودون في scratch فقط)
BOSSES = [
    ("wadi_boss", "assets/images/bosses/wadi_boss_96.png", "ذئب الواحة",
     "An alpha dune wolf chieftain standing on a rock: thick grey-gold fur, torn cream "
     "shoulder cloth, leather harness with teal gemstones, a scar over one eye, glowing amber "
     "eyes, snarling with bared fangs",
     "الصورة موجودة في scratch/boss-wadi_boss.jpg بأسلوب ملصقات مسطّح (cel) — تحتاج مطابقة أو تثبيت."),
    ("palace_boss", "assets/images/bosses/palace_boss_96.png", "ساحر الرمال",
     "A colossal sand sorcerer-lord of the ruined palace: layered sand-crusted robes, a "
     "floating ring of stone shards around the shoulders, glowing gold eyes, a staff of fused "
     "sand and bone, sand pouring from the sleeves",
     "موجود في scratch/boss-palace_boss.jpg — غير مربوط في assets."),
    ("mountain_boss", "assets/images/bosses/mountain_boss_96.png", "تنين الجبل",
     "A mountain dragon: slate-grey scaled hide with sand-gold underbelly, swept-back horns "
     "of dark iron, molten amber eyes, jaws half open with ember breath, wings folded tight",
     "موجود في scratch/boss-mountain_boss.jpg — غير مربوط."),
    ("plains_boss", "assets/images/bosses/plains_boss_96.png", "جيش الغزاة",
     "A warlord of the invader horde: tall brass-crested helm, blackened lamellar, a huge "
     "curved war-scythe, a crimson war-banner rising behind the shoulder, scarred jaw, "
     "burning determined eyes",
     "موجود في scratch/boss-plains_boss.jpg — غير مربوط."),
    ("final_boss", "assets/images/bosses/final_boss_96.png", "صقر الصحراء",
     "The Desert Falcon King, final boss: a crowned falcon-headed warlord in gold-and-crimson "
     "robes, wings spread behind like a royal mantle, curved talons, burning amber eyes, a "
     "sandstorm coiling around him",
     "موجود في scratch/boss-final_boss.jpg — غير مربوط. زعيم اللعبة النهائي (مستوى 100)."),
]

for bid, path, ar, subj, note in BOSSES:
    add("boss", bid, path, "96x96", ar, subj, note)

# ---------------------------------------------------------------- موارد (أيقونات)
RES = [
    ("resource-water", "assets/images/resources/water_32_hd.png", "ماء",
     "A round-bottom clay water jar with a brass rim, a thin stream of clear water pouring "
     "over the lip, one or two bright droplets catching the light",
     "الموجود الآن ماء.svg مسطّح لا يشبه عائلة gold/food/gems.", ICON_STYLE),
    ("resource-salt", "assets/images/resources/salt_32_hd.png", "ملح",
     "A shallow brass dish heaped with coarse white salt crystals, one crystal block standing "
     "upright, a few grains scattered beside it",
     "الموجود الآن مسطّح SVG.", ICON_STYLE),
    ("resource-leather", "assets/images/resources/leather_32_hd.png", "جلود",
     "A rolled and tied bundle of tanned leather hides, warm brown grain, a brass buckle and "
     "cord binding the roll",
     "الموجود الآن مسطّح SVG.", ICON_STYLE),
    ("resource-copper", "assets/images/resources/copper_32_hd.png", "نحاس",
     "A small heap of raw copper ore chunks with green patina veins and one smelted copper "
     "ingot resting on top",
     "الموجود الآن مسطّح SVG.", ICON_STYLE),
    ("resource-herbs", "assets/images/resources/herbs_32_hd.png", "أعشاب",
     "A small tied bundle of desert medicinal herbs — sage-green leaves, dried flowers and a "
     "twist of twine — lying beside a tiny clay vial",
     "الموجود الآن مسطّح SVG.", ICON_STYLE),
    ("resource-artifacts", "assets/images/resources/artifacts_32_hd.png", "قطع أثرية",
     "An ancient brass amulet with a turquoise inlay on a broken chain, resting against a "
     "chipped clay shard with faint carved script",
     "الملف artifacts_32.png موجود لكن المفتاح مكسور في config (يفتش عن assets/images/artifacts.png).",
     ICON_STYLE),
    ("resource-desertgem", "assets/images/resources/desertgem_32_hd.png", "جوهرة الصحراء",
     "A faceted desert gem: amber-to-gold crystal with an inner glow and a thin brass setting, "
     "tiny sand grains caught in the facets",
     "الملف desertgem_32.png موجود لكن المفتاح مكسور مثل artifacts.",
     ICON_STYLE),
]

for key, path, ar, subj, note, style in RES:
    add("resource-icon", key, path, "32x32", ar, subj, note, style)

# ---------------------------------------------------------------- واجهة
UI = [
    ("ui-panel-9slice", "assets/images/ui/panel_9slice.png", "إطار لوحة قابل للتمدد",
     "A vertical mobile game panel frame, 3x3 nine-slice layout: ornate brass arabesque corners, "
     "thin gold inner border, deep navy centre fill, empty centre area large and clean",
     "الواجهة الحالية صورة mockup واحدة فقط (img/ui-luxury-frame.jpg) — لا إطار قابل للتمدد.",
     UI_STYLE),
    ("ui-button-gold", "assets/images/ui/button_gold.png", "زر ذهبي",
     "A horizontal mobile game button, 3-slice: brass-gold face with bevel, arabesque end caps, "
     "soft top highlight and a darker lower lip, empty centre for a label",
     "الأزرار الآن CSS فقط — لا حالة مضغوطة ولا صورة.", UI_STYLE),
    ("ui-boss-banner", "assets/images/ui/boss_banner.png", "لافتة زعيم",
     "A wide boss announcement banner: brass filigree side ornaments, crimson and navy "
     "gradient field, a subtle sand-blast texture, empty centre for a name",
     "شاشة الزعيم تعرض نصًا فقط.", UI_STYLE),
]

for key, path, ar, subj, note, style in UI:
    add("ui", key, path, "1024x1024", ar, subj, note, style)

pack = {
    "schema": 1,
    "project": "Desert Kingdom / ملك الصحراء",
    "style_guide": "docs/STYLE-GUIDE.md",
    "style_prompt_suffix": STYLE,
    "icon_prompt_suffix": ICON_STYLE,
    "ui_prompt_suffix": UI_STYLE,
    "counts": {},
    "items": items,
}

for it in items:
    pack["counts"][it["kind"]] = pack["counts"].get(it["kind"], 0) + 1

out = os.path.join(ROOT, "assets", "prompts", "generation-pack.json")
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, "w", encoding="utf-8") as f:
    json.dump(pack, f, ensure_ascii=False, indent=2)

print("wrote", out, len(items), "items", pack["counts"])

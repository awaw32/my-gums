#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build-style-board.py — يبني docs/style-board.html من generation-pack.json"""
import json
import os
import html

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.join(ROOT, "assets", "prompts", "generation-pack.json")
OUT = os.path.join(ROOT, "docs", "style-board.html")

with open(PACK, encoding="utf-8") as f:
    pack = json.load(f)

PALETTE = [
    ("#271910", "ظل عميق", "خطوط الظل والقيعان"),
    ("#4b2c13", "بني غامق", "الجلود والشعر"),
    ("#6a3e22", "بني وسطي", "الأقمشة الصوفية"),
    ("#9f683b", "بني دافئ", "الحجر المشمس"),
    ("#ca9a55", "رمل", "الكثبان — اللون الأم"),
    ("#d6994b", "نحاس ذهبي", "النقوش والحلي"),
    ("#eaba83", "كريمي دافئ", "العمائم والأثواب"),
    ("#f5d7aa", "ضوء عالٍ", "حافة الضوء"),
    ("#8f3b2c", "أحمر عُنّابي", "لمسة تركيز واحدة"),
    ("#1383d0", "أزرق سماء", "فقط عند ظهور سماء"),
]

EXISTING = {
    "الجيش (10)": [
        "assets/images/army/leader-player.png", "assets/images/army/soldier-player.png",
        "assets/images/army/warrior_scimitar_96.png", "assets/images/army/archer_desert_96.png",
        "assets/images/army/healer_oasis_96.png", "assets/images/army/camel_rider_96.png",
        "assets/images/army/leader-enemy.png", "assets/images/army/soldier-enemy.png",
        "assets/images/army/bandit-br.png", "assets/images/army/avatar-player.png",
    ],
    "الوحوش (8)": [
        "assets/images/monsters/monster-1-wolf.png", "assets/images/monsters/scorpion_elite_96.png",
        "assets/images/monsters/giant_sand_96.png", "assets/images/monsters/monster-3-chief.png",
        "assets/images/monsters/sand_dragon_96.png", "assets/images/monsters/mystic_mage_96.png",
        "assets/images/monsters/monster-2-shadow.png", "assets/images/monsters/thief_assassin_96.png",
    ],
}

KIND_LABEL = {
    "player-unit": "وحدات جيش جديدة",
    "enemy": "أعداء بلا صورة",
    "boss": "زعماء",
    "resource-icon": "أيقونات موارد",
    "ui": "عناصر واجهة",
}


def exists(rel):
    return os.path.exists(os.path.join(ROOT, rel.replace("/", os.sep)))


def rel_from_docs(path):
    return "../" + path


parts = []
parts.append("""<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>لوحة النمط — ملك الصحراء</title>
<style>
  :root{
    --ink:#271910; --brown:#4b2c13; --sand:#ca9a55; --gold:#d6994b;
    --cream:#f5d7aa; --red:#8f3b2c; --panel:#1b1410; --panel2:#241a14;
  }
  *{box-sizing:border-box}
  html,body{max-width:100%}
  body{margin:0;background:linear-gradient(180deg,#140f0c,#241a14 40%,#140f0c);
       color:#f0e2cb;font-family:"Segoe UI","Tahoma",system-ui,sans-serif;line-height:1.7;
       overflow-x:hidden}
  header{padding:44px 32px 26px;border-bottom:1px solid rgba(214,153,75,.28);
         background:radial-gradient(80% 120% at 80% -10%,rgba(214,153,75,.18),transparent)}
  h1{margin:0 0 6px;font-size:30px;letter-spacing:.4px;color:#f3dcb4}
  h2{margin:38px 0 14px;font-size:21px;color:#e8c88f;border-right:4px solid var(--red);
     padding-right:12px}
  .sub{color:#b79a74;font-size:14px;max-width:70ch}
  main{padding:8px 24px 70px;max-width:1180px;margin:0 auto}
  .pal{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:10px;margin-top:8px}
  .sw{border-radius:10px;overflow:hidden;border:1px solid rgba(255,255,255,.07);background:#201712}
  .sw .chip{height:56px}
  .sw .txt{padding:7px 9px;font-size:11px;line-height:1.5}
  .sw code{display:block;color:#c9a877;font-size:10.5px;direction:ltr;text-align:left}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(108px,1fr));gap:12px}
  .card{background:var(--panel2);border:1px solid rgba(214,153,75,.16);border-radius:12px;
        overflow:hidden;text-align:center}
  .card img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:#120d0a}
  .card .nm{padding:6px 6px 8px;font-size:11px;color:#d8bd95}
  .slot{border-style:dashed;border-color:rgba(143,59,44,.5)}
  .slot .ph{aspect-ratio:1;display:grid;place-items:center;font-size:11px;color:#8d6f52;
            background:repeating-linear-gradient(45deg,#1d1510,#1d1510 8px,#221913 8px,#221913 16px)}
  table{width:100%;border-collapse:collapse;font-size:13px;margin-top:10px;table-layout:fixed}
  th,td{padding:8px 10px;border-bottom:1px solid rgba(214,153,75,.14);text-align:right;
        vertical-align:top;word-break:break-word;overflow-wrap:anywhere}
  th:nth-child(1){width:22%} th:nth-child(2){width:36%} th:nth-child(3){width:10%}
  th:nth-child(4){width:32%}
  th{color:#c9a877;font-weight:600;font-size:12px}
  code{background:rgba(214,153,75,.1);padding:1px 5px;border-radius:4px;direction:ltr;
       display:inline-block;font-size:12px;max-width:100%;overflow-wrap:anywhere;
       white-space:normal;unicode-bidi:plaintext}
  details{margin:6px 0;background:#1d1510;border:1px solid rgba(214,153,75,.14);border-radius:8px;padding:8px 12px}
  summary{cursor:pointer;color:#e2c69b;font-size:13px}
  details p{margin:8px 0 0;font-size:12px;color:#b49a78;direction:ltr;text-align:left;
            font-family:Consolas,monospace;line-height:1.6}
  .badge{display:inline-block;font-size:10.5px;padding:1px 8px;border-radius:99px;margin-inline-start:6px}
  .ok{background:rgba(120,180,110,.18);color:#9bd08f;border:1px solid rgba(120,180,110,.35)}
  .no{background:rgba(143,59,44,.22);color:#e2a196;border:1px solid rgba(143,59,44,.45)}
  .note{background:rgba(143,59,44,.12);border:1px solid rgba(143,59,44,.35);border-radius:10px;
        padding:12px 16px;font-size:13px;color:#e6c9be;margin:18px 0}
  .rules{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
  .rule{background:var(--panel2);border:1px solid rgba(214,153,75,.16);border-radius:12px;padding:12px 16px;font-size:13px}
  .rule b{color:#e8c88f;display:block;margin-bottom:4px}
</style>
</head>
<body>
<header>
  <h1>لوحة النمط البصري — ملك الصحراء</h1>
  <p class="sub">مستخرجة بالقياس من أصول المشروع القائمة (<code>army/*_96.png</code> ·
  <code>monsters/*_96.png</code> · <code>img/*.jpg</code>). كل أصل جديد يجب أن يطابق هذه
  اللوحة، لا أن يقترح نمطًا موازيًا. يُبنى هذا الملف آليًا من
  <code>assets/prompts/generation-pack.json</code>.</p>
</header>
<main>
""")

parts.append('<h2>1 · اللوحة اللونية المقيسة</h2><div class="pal">')
for hexv, name, use in PALETTE:
    parts.append(
        '<div class="sw"><div class="chip" style="background:%s"></div>'
        '<div class="txt">%s<code>%s</code><span style="color:#9c8163">%s</span></div></div>'
        % (hexv, name, hexv, use)
    )
parts.append("</div>")

parts.append("""
<h2>2 · القواعد الثلاث التي تحكم كل أصل</h2>
<div class="rules">
  <div class="rule"><b>ضوء واحد من الخلف</b>حافة ضوء دافئة رقيقة على الكتف/العمامة، والوجه
  يُضاء بضوء مرتد دافئ — لا أبيض. الظل بنّي دافئ لا رمادي.</div>
  <div class="rule"><b>لمسة مشبعة واحدة فقط</b>أحمر عُنّابي <code>#8f3b2c</code> أو فيروزي
  للوحوش السحرية. بقية اللوحة رمل وكريمي.</div>
  <div class="rule"><b>تُقرأ في 32 بكسل</b>ظلّ الشخصية (silhouette) يجب أن يبقى واضحًا عند
  التصغير — خلفية ضبابية بلا تفاصيل حادة.</div>
</div>
""")

parts.append('<h2>3 · الأصول القائمة (المرجع — لا تُعدّل)</h2>')
for group, files in EXISTING.items():
    parts.append('<div style="margin:6px 0 8px;color:#b79a74;font-size:12.5px">%s</div><div class="grid">' % group)
    for f in files:
        parts.append('<div class="card"><img src="%s" alt=""><div class="nm">%s</div></div>'
                     % (rel_from_docs(f), html.escape(os.path.basename(f))))
    parts.append("</div>")

parts.append('<h2>4 · الأصول المطلوبة (%d)</h2>' % len(pack["items"]))
parts.append('<p class="sub">المربعات المنقّطة = لم تُولّد بعد. كل عنصر يحمل برومبته الجاهز '
             'بقالب النمط نفسه.</p>')

order = ["player-unit", "enemy", "boss", "resource-icon", "ui"]
for kind in order:
    group = [i for i in pack["items"] if i["kind"] == kind]
    if not group:
        continue
    parts.append('<h3 style="color:#d9b884;font-size:15px;margin:22px 0 8px">%s — %d</h3>'
                 % (KIND_LABEL.get(kind, kind), len(group)))
    parts.append('<div class="grid">')
    for it in group:
        if exists(it["path"]):
            parts.append('<div class="card"><img src="%s" alt=""><div class="nm">%s'
                         '<span class="badge ok">جاهز</span></div></div>'
                         % (rel_from_docs(it["path"]), html.escape(it["name_ar"])))
        else:
            parts.append('<div class="card slot"><div class="ph">%s</div><div class="nm">%s'
                         '<span class="badge no">ناقص</span></div></div>'
                         % (html.escape(it["size"]), html.escape(it["name_ar"])))
    parts.append("</div>")

parts.append('<h2>5 · البرومبتات ومسارات الحفظ</h2>')
parts.append('<table><thead><tr><th>الأصل</th><th>المسار الهدف</th><th>المقاس</th>'
             '<th>الملاحظة</th></tr></thead><tbody>')
for it in pack["items"]:
    parts.append('<tr><td>%s<br><code>%s</code></td><td><code>%s</code></td><td>%s</td>'
                 '<td style="font-size:12px;color:#a98f70">%s</td></tr>'
                 % (html.escape(it["name_ar"]), html.escape(it["key"]),
                    html.escape(it["path"]), html.escape(it["size"]), html.escape(it["note_ar"])))
parts.append("</tbody></table>")

parts.append('<h2>6 · البرومبت الكامل لكل أصل</h2>')
for it in pack["items"]:
    parts.append('<details><summary>%s — <code>%s</code></summary><p>%s</p></details>'
                 % (html.escape(it["name_ar"]), html.escape(it["key"]),
                    html.escape(it["prompt"])))

parts.append("""
<h2>7 · طريقة التثبيت</h2>
<div class="note">
ضع كل الصور المولّدة في مجلد واحد بأسماء المفاتيح (مثل
<code>horse-lancer.jpg</code>)، ثم:
<div style="direction:ltr;text-align:left;font-family:Consolas,monospace;font-size:12.5px;
margin-top:8px;color:#d9c0a0">python scripts/install-generated-assets.py &lt;المجلد&gt;</div>
السكربت يقصّ من المنتصف إلى مربّع، ويصغّر إلى 96/32/1024، ويحفظ PNG في المسار الصحيح،
ويكتب تقريرًا في <code>assets/prompts/INSTALL-REPORT.md</code>. لا يلمس أي ملف قائم.
</div>
</main></body></html>
""")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    f.write("\n".join(parts))
print("wrote", OUT, os.path.getsize(OUT), "bytes")

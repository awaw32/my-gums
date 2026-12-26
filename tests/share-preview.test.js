import { describe, it, expect } from "vitest";
import fs from "node:fs";
import sharePreview from "../server/network/sharePreview.js";

const { inviteCode, invitePreview } = sharePreview;
const html = fs.readFileSync("index.html", "utf8");
const meta = (h, name) => h.match(new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)"`))?.[1];

describe("معاينة الرابط عند المشاركة", () => {
  it("صورة برابط كامل، موجودة، وأصغر من 300KB", () => {
    const url = new URL(meta(html, "og:image"));
    expect(url.origin).toBe("https://d-king.online");
    expect(fs.statSync(`.${url.pathname}`).size).toBeLessThan(300 * 1024);
    expect(meta(html, "twitter:image")).toBe(url.href);
  });

  it("يقبل رقم الدعوة فقط", () => {
    expect(inviteCode("/?invite=12345678")).toBe("12345678");
    expect(inviteCode("/?a=1&invite=55#x")).toBe("55");
    expect(inviteCode("/")).toBeNull();
    expect(inviteCode('/?invite=1"><script>')).toBeNull();
    expect(inviteCode("/?invite=%E0%A4%A")).toBeNull();
  });

  it("رابط الدعوة يغيّر العنوان والوصف ويحفظ الصورة وبقية الصفحة", () => {
    const out = invitePreview(html, "12345678");
    expect(meta(out, "og:title")).toContain("يدعوك");
    expect(meta(out, "twitter:title")).toBe(meta(out, "og:title"));
    expect(meta(out, "og:description")).toContain("هدية");
    expect(meta(out, "og:url")).toBe("https://d-king.online/?invite=12345678");
    expect(meta(out, "og:image")).toBe(meta(html, "og:image"));
    expect(out.slice(out.indexOf("</head>"))).toBe(html.slice(html.indexOf("</head>")));
  });
});

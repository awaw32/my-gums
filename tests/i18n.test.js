// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { tr, translateTree, RUN_RE } from "../js/i18n.js";
import EN from "../js/i18n-en.js";

describe("طبقة الترجمة الإنجليزية", () => {
  it("تترجم المقاطع وتبقي الأرقام والرموز", () => {
    expect(tr("💰 تحتاج 500 ذهب", { "تحتاج": "Needs", "ذهب": "gold" }, true)).toBe("💰 Needs 500 gold");
  });
  it("تحول علامات الترقيم العربية", () => {
    expect(tr("هل أنت متأكد؟ «نعم»، لا", { "هل أنت متأكد": "Are you sure", "نعم": "Yes", "لا": "No" }, true))
      .toBe('Are you sure? "Yes", No');
  });
  it("ما ليس في القاموس يبقى كما هو، والعربية الافتراضية لا تتغير", () => {
    expect(tr("كلمة مجهولة", {}, true)).toBe("كلمة مجهولة");
    expect(tr("الإعدادات")).toBe("الإعدادات");
  });
  it("القاموس يغطي نصوص الواجهة الأساسية", () => {
    for (const k of ["الإعدادات", "المتجر", "المعركة الملكية", "ابدأ الحشد", "إغلاق"]) expect(EN[k]).toBeTruthy();
    for (const [k, v] of Object.entries(EN)) {
      expect(k.match(RUN_RE)?.[0]).toBe(k);
      expect(/[ء-ي]/.test(v)).toBe(false);
    }
  });
  it("translateTree لا يلمس العناصر المعلّمة data-no-tr (في وضع العربية لا يتغير شيء)", () => {
    document.body.innerHTML = '<div title="إغلاق">إغلاق <b data-no-tr>العربية</b></div>';
    translateTree(document.body);
    expect(document.body.textContent).toContain("العربية");
  });
});

describe("المقاطع المركّبة", () => {
  it("تُترجم كلمةً كلمة بأطول تطابق", () => {
    expect(tr("ابنِ خيمة القائد", { "ابنِ": "Build", "خيمة القائد": "Leader's Tent" }, true)).toBe("Build Leader's Tent");
  });
});

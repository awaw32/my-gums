// 🧪 Node 25+ يعرّف localStorage/sessionStorage على المستوى العام، وبلا
// --localstorage-file يكون getter يُرجع undefined. هذا يحجب تخزين jsdom في بيئة
// الاختبار فتنهار الشاشات التي تقرأ localStorage. نعيد ربطهما بتخزين jsdom.
// على Node 20/22 (CI والإنتاج) لا يتغير شيء لأن الشرط لا يتحقق.
const dom = globalThis.jsdom;
if (dom && dom.window) {
  for (const key of ["localStorage", "sessionStorage"]) {
    if (globalThis[key] == null && dom.window[key]) {
      Object.defineProperty(globalThis, key, {
        value: dom.window[key],
        configurable: true,
        writable: true,
      });
    }
  }
}

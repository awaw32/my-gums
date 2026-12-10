/**
 * حارس التخزين المحلي — يُحمَّل قبل أي سكربت آخر.
 *
 * في التصفّح الخاص على Safari، أو عند حظر الكوكيز، أو امتلاء الحصة، يرمي
 * الوصول إلى localStorage / sessionStorage استثناءً فتتوقف اللعبة كلها.
 * إن تعذّر التخزين نضع بديلًا في الذاكرة بنفس الواجهة: تعمل اللعبة وتُحفظ
 * الجلسة على الخادم، ويضيع فقط ما كان سيُحفظ محليًا عند إغلاق الصفحة.
 */
(function () {
  "use strict";

  function memoryStorage() {
    var data = Object.create(null);
    return {
      get length() {
        return Object.keys(data).length;
      },
      key: function (i) {
        var k = Object.keys(data)[i];
        return k === undefined ? null : k;
      },
      getItem: function (k) {
        k = String(k);
        return k in data ? data[k] : null;
      },
      setItem: function (k, v) {
        data[String(k)] = String(v);
      },
      removeItem: function (k) {
        delete data[String(k)];
      },
      clear: function () {
        data = Object.create(null);
      },
    };
  }

  function works(name) {
    try {
      var s = window[name];
      if (!s) return false;
      var probe = "__dk_probe__";
      s.setItem(probe, "1");
      s.removeItem(probe);
      return true;
    } catch {
      return false;
    }
  }

  ["localStorage", "sessionStorage"].forEach(function (name) {
    if (works(name)) return;
    try {
      Object.defineProperty(window, name, {
        value: memoryStorage(),
        configurable: true,
        writable: true,
      });
      window.__storageFallback = true;
    } catch {
      /* لا يمكن الاستبدال: تبقى معالجات try/catch القائمة هي خط الدفاع */
    }
  });
})();

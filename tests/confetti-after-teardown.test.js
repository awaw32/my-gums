// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { confettiBurst } from "../js/celebrations.js";

it("قصاصات مؤجلة بعد زوال الصفحة لا ترمي خطأ (كانت تُسقط CI أحيانًا)", () => {
  vi.useFakeTimers();
  confettiBurst(3);
  vi.stubGlobal("document", undefined);
  delete globalThis.document;
  try { expect(() => vi.advanceTimersByTime(500)).not.toThrow(); }
  finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
});

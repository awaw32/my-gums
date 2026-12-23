import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const metrics = require('../server/metrics.js');
const { createAnalytics } = require('../server/logic/analytics.js');
const { createMemoryStateStore } = require('../server/db/globalState.js');

describe('📈 قياس زمن الاستجابة وtick drift يعيدان قيمًا حقيقية', () => {
  it('p95 يتحسب من العينات ويظهر أكبر من صفر', () => {
    for (const v of [5, 25, 55, 85, 120]) metrics.observeLatency(v);
    expect(metrics.getP95Latency()).toBe(120);
  });

  it('tick drift يعرض آخر قيمة مرسلة', () => {
    metrics.setTickDrift(37);
    expect(metrics.getTickDrift()).toBe(37);
  });
});

describe('📊 عدّادات التحليلات تبقى بعد إعادة التشغيل', () => {
  it('مخزن الحالة يحتفظ بعدّادات اليوم', () => {
    const store = createMemoryStateStore();
    const first = createAnalytics({ stateStore: store });
    first.track('player_registered');
    first.track('ftue_completed');
    first.track('player_registered');
    expect(first.getCounters().player_registered).toBe(2);

    const second = createAnalytics({ stateStore: store });
    expect(second.getCounters().player_registered).toBe(2);
    expect(second.getCounters().ftue_completed).toBe(1);
    expect(second.getCounters().guest_registered).toBe(0);
  });
});

"use strict";

const logger = require("./logger");
const ENABLED = process.env.ENABLE_METRICS !== "false";

let client, register, latencyHist, roomsGauge, tickDriftGauge;
// 📈 قيم متزامنة للوحة /health و/admin/stats: prom-client v15 يجعل get() غير متزامنة،
// فقراءة القيمة مباشرة كانت ترجع Promise فيظهر p95 وtick_drift صفرًا دائمًا.
const LATENCY_SAMPLE_MAX = 1000;
const latencySamples = [];
let lastTickDrift = 0;

if (ENABLED) {
  try {
    client = require("prom-client");
    register = new client.Registry();
    client.collectDefaultMetrics({ register });

    latencyHist = new client.Histogram({
      name: "ws_roundtrip_ms",
      help: "WebSocket round-trip latency in milliseconds",
      buckets: [20, 40, 60, 80, 100, 150, 200, 300, 500],
      registers: [register],
    });

    roomsGauge = new client.Gauge({
      name: "rooms_active",
      help: "Number of active game rooms",
      registers: [register],
    });

    tickDriftGauge = new client.Gauge({
      name: "tick_drift_ms",
      help: "Tick loop drift from expected 50ms interval",
      registers: [register],
    });

    logger.info("Prometheus metrics enabled");
  } catch (err) {
    logger.warn({ err: err.message }, "Failed to initialize prom-client, metrics disabled");
  }
}

module.exports = {
  enabled: ENABLED && !!register,

  getRegister: () => register,

  observeLatency: (ms) => {
    if (!latencyHist || !Number.isFinite(ms)) return;
    latencyHist.observe(ms);
    latencySamples.push(ms);
    if (latencySamples.length > LATENCY_SAMPLE_MAX) latencySamples.shift();
  },

  setRoomsActive: (count) => {
    if (roomsGauge) roomsGauge.set(count);
  },

  setTickDrift: (ms) => {
    const val = Math.max(0, Number(ms) || 0);
    lastTickDrift = val;
    if (tickDriftGauge) tickDriftGauge.set(val);
  },

  getP95Latency: () => {
    if (!latencyHist || !latencySamples.length) return 0;
    const sorted = [...latencySamples].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return Math.round(sorted[idx]);
  },

  getTickDrift: () => {
    if (!tickDriftGauge) return 0;
    return Math.round(lastTickDrift);
  },

  getMetricsText: async () => {
    if (!register) return "";
    return register.metrics();
  },

  getContentType: () => {
    if (!register) return "text/plain";
    return register.contentType;
  },
};

import { defineConfig } from "vite";

export default defineConfig({
  root: ".",
  base: "./",
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2020",
    minify: "esbuild",
    sourcemap: false,
    assetsInlineLimit: 4096,
    // اللعبة حزمة واحدة عمدًا (تُخزَّن في ذاكرة التطبيق دفعة واحدة)، فلا تحذير تحت 1.5MB
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: "index.html",
      output: {
        manualChunks: undefined,
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://localhost:3000",
      "/ws": { target: "ws://localhost:3000", ws: true },
    },
  },
});

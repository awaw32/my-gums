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
    // تقسيم الحزمة: ui (الواجهة) و world (الخريطة والقتال) و index (الأساسي) تُحمَّل بالتوازي،
    // وعند نشر تحديث يبقى الجزء غير المتغيّر في كاش المتصفح (immutable) فلا يُعاد تنزيله.
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: "index.html",
      output: {
        manualChunks(id) {
          if (!id.includes("/node_modules/")) {
            if (/\/js\/(world[^/]*|combat\/|modes\/|isometric|sprite-factory|engine|pathfinding|world-interaction)/.test(id)) return "world";
            if (/\/js\/ui\//.test(id)) return "ui";
          }
          return undefined;
        },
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

import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("."),
  publicDir: here("public"),
  plugins: [react()],
  resolve: { alias: { "@shared": here("../src/shared") } },
  build: {
    outDir: here("../dist/web"),
    emptyOutDir: true,
    manifest: true,
    target: "es2022",
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    strictPort: true,
    // The API (and its SSE streams) come from the Fastify dev server: npm run dev.
    proxy: { "/api": { target: `http://127.0.0.1:${process.env.PORT ?? "8080"}` } },
  },
});

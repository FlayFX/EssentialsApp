// Construit la démo web (un seul fichier HTML) : npm run build:demo
import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig({
  base: "./",
  plugins: [viteSingleFile()],
  build: { outDir: "dist-demo", rollupOptions: { input: "demo.html" } },
});

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

// Se sirve desde el servidor de Demon GPT en /static/app/
export default defineConfig({
  base: "/static/app/",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  build: { outDir: "../static/app", emptyOutDir: true },
  server: { proxy: { "/api": "http://127.0.0.1:6660", "/static/demon": "http://127.0.0.1:6660", "/static/logo.jpg": "http://127.0.0.1:6660" } },
});

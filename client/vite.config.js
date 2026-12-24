import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  server: {
    fs: { allow: [".", "../server/fonts"] },
    proxy: { "/api": "http://127.0.0.1:4000" },
  },
  plugins: [tailwindcss(), react()],
});

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// https://vite.dev/config/
export default defineConfig({
  server: {
    fs: { allow: [".", "../server/fonts"] },
    proxy: { "/api": "http://127.0.0.1:4000" },
  },
  plugins: [
    tailwindcss(),
    react(),
    {
      name: "offline-editor",
      apply: "build",
      generateBundle(_, bundle) {
        const files = Object.keys(bundle)
          .filter(
            (name) =>
              /\.(js|css|woff2)$/.test(name) && !name.startsWith("assets/pdf"),
          )
          .map((name) => "/" + name);
        const worker = readFileSync(
          new URL("./shell-worker.txt", import.meta.url),
          "utf8",
        ).replace("SHELL_FILES", JSON.stringify(files));
        const build = createHash("sha256")
          .update(worker)
          .digest("hex")
          .slice(0, 16);
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: worker.replace("BUILD_ID", JSON.stringify(build)),
        });
      },
    },
  ],
});

import path from "path";
import { fileURLToPath } from "url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Customize only delivery of the installed SDK's original Testnet WebAssembly bytes.
const binary = path.resolve(
  __dirname,
  "node_modules/@provablehq/wasm/dist/testnet/aleo_wasm.wasm",
);
const raw = readFileSync(binary);
function transport(): Plugin {
  return {
    name: "yutu-aleo-delivery",
    enforce: "pre",
    transform(code, id) {
      if (
        !id
          .split("\\")
          .join("/")
          .endsWith("/@provablehq/wasm/dist/testnet/index.js")
      )
        return;
      const target =
        /const module\$1 = new URL\("aleo_wasm.wasm", import.meta.url\);/;
      if (!target.test(code))
        throw Error("Review Testnet SDK loader before updating");
      return (
        'import {loadCore as loadYutuCore} from "@/wallet/core";\n' +
        code.replace(target, "const module$1 = await loadYutuCore();")
      );
    },
  };
}
export default defineConfig({
  envDir: false,
  define: {
    __ALEO_BYTES__: raw.length,
    __ALEO_DIGEST__: JSON.stringify(
      createHash("sha256").update(raw).digest("hex"),
    ),
  },
  plugins: [transport(), react(), tailwindcss()],
  worker: { format: "es", plugins: () => [transport()] },
  build: { target: "es2022", chunkSizeWarningLimit: 12000 },
  optimizeDeps: { exclude: ["@provablehq/sdk", "@provablehq/wasm"] },
  resolve: {
    alias: {
      "yutu-aleo-core?url": binary + "?url",
      "@": path.resolve(__dirname, "src"),
    },
  },
});

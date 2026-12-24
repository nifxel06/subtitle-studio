import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: [
      "src/**/*.test.ts",
      "src/**/*.test.tsx",
      "apps/native/src/**/*.test.ts",
    ],
    exclude: ["e2e/**", "node_modules/**", ".next/**", "apps/native/dist/**"],
  },
});

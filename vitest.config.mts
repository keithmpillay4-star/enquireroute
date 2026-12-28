import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**", "tools/**", "private/**", ".n8n/**"],
    restoreMocks: true,
    unstubEnvs: true,
  },
});

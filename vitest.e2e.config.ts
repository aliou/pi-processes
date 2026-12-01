import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/e2e/**/*.e2e.ts", "extensions/e2e/**/*.e2e.ts"],
    mockReset: true,
    testTimeout: 30_000,
  },
});

import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    env: { ...loadEnv("development", process.cwd(), "VITE_"), VITE_USE_EMULATORS: "true" },
  },
});

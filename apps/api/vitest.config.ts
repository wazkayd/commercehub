import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    globalSetup: ["./test/global-setup.ts"],
    // Integration tests share one test database, so files run one at a time.
    fileParallelism: false,
    // Argon2 hashing is deliberately slow.
    testTimeout: 20_000,
  },
});

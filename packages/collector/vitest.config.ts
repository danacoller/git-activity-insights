import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Only run this package's own tests; ignore cloned repos and build artifacts.
    exclude: [
      "node_modules/**",
      "dist/**",
      "data/**",
      "**/collector-data/**",
    ],
  },
});


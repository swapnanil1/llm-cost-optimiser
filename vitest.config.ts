import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  // Pin the test server to IPv4 loopback: some restricted containers have no
  // /etc/hosts, so resolving the hostname "localhost" fails at startup.
  server: {
    host: "127.0.0.1",
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    environment: "node",
    // Node 26's inert experimental `localStorage` global shadows jsdom's
    // storage in the VM context; see vitest.setup.ts.
    setupFiles: ["./vitest.setup.ts"],
  },
});
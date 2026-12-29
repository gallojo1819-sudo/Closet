import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/lib/detail-typing.speed.test.tsx", "src/lib/uniform-photo.speed.test.tsx"],
    testTimeout: 300000,
    hookTimeout: 300000,
  },
});

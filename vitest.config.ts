import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["src/lib/stylist/**/*.test.ts", "src/lib/house-profiles/**/*.test.ts", "src/lib/rotation.test.ts", "src/lib/redress-fill.test.ts", "src/lib/redress-live.test.ts", "src/lib/redress-rowdupe.test.ts", "src/lib/lookbook-header-count.test.tsx", "src/lib/stylist-notes/**/*.test.ts", "src/lib/snapshot-live.test.ts", "src/lib/today-pin.test.ts", "src/lib/stylist-today.test.ts", "src/lib/stylist-session.test.ts","src/lib/piece-label.test.ts", "src/lib/lookbook-crossrow.test.ts", "src/lib/hold-pages.test.ts", "src/lib/photo-source.test.tsx", "src/lib/clean-up-render.test.tsx", "src/lib/clean-up-cover.test.tsx", "src/lib/group-review.test.tsx", "src/lib/reprint-tile.test.tsx", "src/lib/piece-sheet-render.test.tsx", "src/lib/fit-chips.test.tsx", "src/lib/detail-typing.test.tsx", "src/lib/brand-render.test.tsx", "src/lib/untucked-render.test.tsx", "src/lib/closet-layers.test.ts", "src/lib/looks-back-render.test.tsx", "src/lib/assistant/**/*.test.ts", "src/lib/assistant/**/*.test.tsx", "src/lib/check-my-fit/**/*.test.ts", "src/lib/taste-feedback.test.tsx", "src/lib/probability.test.ts", "src/lib/stylist-timing.test.ts", "src/lib/on-me-timeout.test.ts", "src/lib/weather.test.ts", "src/lib/use-idea-rows.test.tsx", "src/lib/lookbook-rank.test.tsx", "src/lib/uniform-photo.test.tsx", "src/lib/gimg-plate.test.tsx", "src/lib/lookbook-book-switch.test.tsx", "src/lib/lookbook-book-lazy.test.tsx", "src/lib/lookbook-book-posts.test.tsx", "src/lib/trip/pack-page.test.tsx", "src/lib/whats-missing.test.tsx", "src/lib/buy-check/**/*.test.ts", "src/lib/buy-check/**/*.test.tsx", "src/lib/tailor-check/**/*.test.ts", "src/lib/tailor-check/**/*.test.tsx", "src/lib/week/**/*.test.ts", "src/lib/week/**/*.test.tsx"],
    exclude: ["**/node_modules/**", "**/*.speed.test.ts", "**/*.speed.test.tsx"],
    globalSetup: ["./src/lib/__fixtures__/vitest-global-setup.ts"],
    testTimeout: 300000,
    hookTimeout: 300000,
  },
});

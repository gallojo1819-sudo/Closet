/**
 * npm run test:speed: wall-clock budgets only. Same numbers as before the split.
 * A slow VM may fail; the exit code is the report.
 */
import { spawnSync } from "node:child_process";

const nodeSpeedTests = [
  "src/lib/lookbook-supply-speed.test.ts",
  "src/lib/lookbook-book.speed.test.ts",
  "src/lib/lookbook.speed.test.ts",
  "src/lib/family-weather.speed.test.ts",
  "src/lib/whats-missing.speed.test.ts",
  "src/lib/lookbook-speed.bench.test.ts",
];

function run(label, command, args) {
  console.log(`\n== ${label} ==`);
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  const code = result.status ?? 1;
  console.log(`== ${label} exit ${code} ==`);
  return code;
}

const nodeSrc = run("node speed", process.execPath, [
  "--import",
  "./scripts/review-clock.mjs",
  "--experimental-strip-types",
  "--test",
  ...nodeSpeedTests,
]);
const vitest = run("vitest speed", process.execPath, [
  "--import",
  "./scripts/review-clock.mjs",
  "./node_modules/vitest/vitest.mjs",
  "run",
  "--config",
  "vitest.speed.config.ts",
]);

if (nodeSrc !== 0 || vitest !== 0) {
  console.error(`npm run test:speed failed: node=${nodeSrc} vitest=${vitest}`);
  process.exit(1);
}
console.log("npm run test:speed passed");

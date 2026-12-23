// Starts every run from an empty database.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { STATE } from "./env.mjs";

rmSync(STATE, { recursive: true, force: true });
execFileSync("npx", ["wrangler", "d1", "migrations", "apply", "elixpochat", "--local", "--persist-to", STATE], {
  stdio: ["ignore", "ignore", "inherit"],
  env: { ...process.env, CI: "1" },
});

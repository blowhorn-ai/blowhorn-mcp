#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/*
 * CI helper for publish.yml: run the live hosted smoke only when a
 * SMOKE_HOSTED_TOKEN (or the staging token mapped into that name) is already
 * in the environment. A missing token skips with a notice that the local
 * gate is required; it does not fail the workflow. This script never reads a
 * password and never writes one. Tokens are not printed.
 *
 *   node hosted/scripts/ci-hosted-smoke.js
 *
 * Production: SMOKE_HOSTED_TOKEN in the environment, default base.
 * Staging: SMOKE_HOSTED_BASE plus the staging token in SMOKE_HOSTED_TOKEN.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOSTED = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = path.join(HOSTED, "..");

const SKIP_NOTICE =
  "SMOKE_HOSTED_* is not set; skipping CI hosted smoke. The local gate is required: after this workflow deploys, make cut-release runs make hosted-smoke-login on the maintainer machine (headless test-account sign-in; password from the Secrets spreadsheet, in the environment only, never a GitHub secret).";

/** Decide whether CI should run the live smoke. An empty or whitespace token skips. */
export function ciSmokeDecision(token) {
  if (token != null && String(token).trim() !== "") return { run: true };
  return { run: false, notice: SKIP_NOTICE };
}

export async function main({
  env = process.env,
  spawnImpl = spawn,
  write = (l) => process.stdout.write(`${l}\n`),
  exit = (c) => process.exit(c),
  cwd = REPO,
} = {}) {
  const decision = ciSmokeDecision(env.SMOKE_HOSTED_TOKEN);
  if (!decision.run) {
    write(`::notice::${decision.notice}`);
    write(decision.notice);
    return exit(0);
  }
  const child = spawnImpl("make", ["hosted-smoke"], {
    cwd,
    env,
    stdio: "inherit",
  });
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (c) => resolve(c ?? 1));
  });
  return exit(code === 0 ? 0 : code);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

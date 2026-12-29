#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/*
 * Wait for the exact publish.yml run returned by the workflow dispatch.
 * Used by make cut-release before the optional local hosted-smoke-login.
 *
 *   node hosted/scripts/wait-for-publish-workflow.js --repo blowhorn-ai/blowhorn-mcp --run-id 123456
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const RUN_ID = /^[1-9]\d*$/;

export function parseArgs(argv) {
  const out = { repo: "blowhorn-ai/blowhorn-mcp", runId: undefined, timeoutMs: 45 * 60 * 1000, intervalMs: 10_000 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const value = argv[++i];
    if (!value || value.startsWith("--")) return { error: `missing value for ${arg}` };
    if (arg === "--repo") out.repo = value;
    else if (arg === "--run-id") out.runId = value;
    else if (arg === "--timeout-ms") out.timeoutMs = Number(value);
    else if (arg === "--interval-ms") out.intervalMs = Number(value);
    else return { error: `unknown argument: ${arg}` };
  }
  if (!RUN_ID.test(out.runId)) return { error: "--run-id must be a positive workflow run ID" };
  for (const [flag, value] of [["--timeout-ms", out.timeoutMs], ["--interval-ms", out.intervalMs]]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647) {
      return { error: `${flag} must be a positive integer no greater than 2147483647` };
    }
  }
  return out;
}

export async function waitForPublishWorkflow({
  repo,
  runId,
  timeoutMs,
  intervalMs,
  exec = execFileAsync,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  write = (line) => process.stdout.write(`${line}\n`),
}) {
  const deadline = now() + timeoutMs;
  const endpoint = `repos/${repo}/actions/runs/${runId}`;
  const url = `https://github.com/${repo}/actions/runs/${runId}`;

  for (let remaining = deadline - now(); remaining > 0; remaining = deadline - now()) {
    let run;
    try {
      const { stdout } = await exec("gh", ["api", endpoint], { encoding: "utf8", timeout: remaining });
      run = JSON.parse(stdout);
    } catch (error) {
      if (error.killed && now() >= deadline) break;
      // A newly dispatched run may take time to be readable by ID.
      if (!/\bHTTP 404\b/.test(error.stderr ?? "")) throw error;
    }

    if (run) {
      if (String(run.id) !== runId) throw new Error(`GitHub returned the wrong run for ${url}`);
      if (run.status === "completed") {
        if (run.conclusion === "success") {
          write(`publish.yml succeeded: ${url}`);
          return 0;
        }
        write(`publish.yml ${url} concluded ${run.conclusion}; the release is failed and must be fixed. Do not recut the published version.`);
        return 1;
      }
      write(`publish.yml ${url} is ${run.status}; waiting`);
    } else {
      write(`waiting for publish.yml ${url} to appear`);
    }
    const delay = Math.min(intervalMs, deadline - now());
    if (delay > 0) await sleep(delay);
  }

  write(`timed out waiting for publish.yml ${url} to finish`);
  return 1;
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error) {
    console.error(parsed.error);
    return 1;
  }
  try {
    return await waitForPublishWorkflow(parsed);
  } catch (error) {
    console.error(`Could not check publish.yml run ${parsed.runId}: ${error.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}

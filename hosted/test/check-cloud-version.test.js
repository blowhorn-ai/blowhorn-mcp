// SPDX-License-Identifier: Apache-2.0
/*
 * Holds hosted/scripts/check-cloud-version.js to its version shapes and
 * verdicts. Network is a mock fetch; nothing here contacts Cloud.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  STAGING_HAS_NO_MINIMUM,
  assessCloudVersion,
  checkCloudVersion,
  compareCloudVersion,
  defaultUrl,
  parseArgs,
  parseProductionVersion,
  stagingBuildLabel,
} from "../scripts/check-cloud-version.js";

const SCRIPT = fileURLToPath(new URL("../scripts/check-cloud-version.js", import.meta.url));

test("parseProductionVersion accepts production-v and plain X.Y.Z, and nothing of staging's", () => {
  assert.deepEqual(parseProductionVersion("production-v1.0.394"), [1, 0, 394]);
  assert.deepEqual(parseProductionVersion("1.0.394"), [1, 0, 394]);
  assert.deepEqual(parseProductionVersion(" production-v1.0.412\n"), [1, 0, 412]);
  for (const bad of ["staging-6547", "staging-latest", "staging-v1.0.394", "v1.0.394", "production-vlatest", "6547", "", undefined, null]) {
    assert.equal(parseProductionVersion(bad), null, String(bad));
  }
});

test("stagingBuildLabel reads the label of a staging version: a pull request number, a release name or latest", () => {
  assert.equal(stagingBuildLabel("staging-6477"), "6477");
  assert.equal(stagingBuildLabel("staging-latest"), "latest");
  assert.equal(stagingBuildLabel("staging-v1.0.414"), "v1.0.414");
  assert.equal(stagingBuildLabel(" staging-6560\n"), "6560");
  // Not staging versions: an unreadable string is never taken for a build.
  for (const bad of ["latest", "6477", "staging-", "staging", "Staging-6477", "staging- 6477", "staging-64 77", "production-v1.0.405", "1.0.405", "", undefined, null]) {
    assert.equal(stagingBuildLabel(bad), null, String(bad));
  }
});

test("compareCloudVersion orders production versions by component", () => {
  assert.equal(compareCloudVersion([1, 0, 394], [1, 0, 394]), 0);
  assert.equal(compareCloudVersion([1, 0, 395], [1, 0, 394]), 1);
  assert.equal(compareCloudVersion([1, 0, 393], [1, 0, 394]), -1);
  assert.equal(compareCloudVersion([1, 1, 0], [1, 0, 999]), 1);
});

test("assessCloudVersion meets, misses and rejects a bad payload", () => {
  const meet = assessCloudVersion({ payload: { version: "production-v1.0.394" }, min: "1.0.394" });
  assert.equal(meet.ok, true);
  assert.match(meet.message, /Cloud production version production-v1\.0\.394 meets the minimum 1\.0\.394/);

  const above = assessCloudVersion({ payload: { version: "production-v1.0.400" }, min: "production-v1.0.394" });
  assert.equal(above.ok, true);

  const below = assessCloudVersion({ payload: { version: "production-v1.0.390" }, min: "1.0.394" });
  assert.equal(below.ok, false);
  assert.match(below.message, /below the minimum/);

  const missing = assessCloudVersion({ payload: {}, min: "1.0.394" });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /no version field/);

  // A staging string is never a production minimum, and never a production live version.
  for (const min of ["staging-1", "6568", "staging-latest", "latest"]) {
    const badMin = assessCloudVersion({ payload: { version: "production-v1.0.394" }, min });
    assert.equal(badMin.ok, false, min);
    assert.match(badMin.message, /is not a production Cloud version/);
  }
  for (const version of ["staging-latest", "staging-6477", "latest", "not-a-version"]) {
    const bad = assessCloudVersion({ payload: { version }, min: "1.0.405" });
    assert.equal(bad.ok, false, version);
    assert.match(bad.message, /is not a production Cloud version/);
  }
});

test("parseArgs requires --min, defaults the production URL, and refuses a staging minimum with the reason", () => {
  assert.equal(parseArgs([]).error, "--min is required");
  assert.deepEqual(parseArgs(["--min", "1.0.394"]), { min: "1.0.394", url: defaultUrl("production") });
  assert.deepEqual(parseArgs(["--kind", "production", "--min", "1.0.394", "--url", "https://example.test/v"]), { min: "1.0.394", url: "https://example.test/v" });
  // A staging version is a label (the pull request a build previews), so no number is a minimum for it.
  for (const argv of [["--kind", "staging", "--min", "6568"], ["--kind", "staging"], ["--min", "6568", "--kind", "staging"]]) {
    assert.equal(parseArgs(argv).error, STAGING_HAS_NO_MINIMUM, argv.join(" "));
  }
  assert.match(STAGING_HAS_NO_MINIMUM, /staging has no minimum version/);
  assert.match(STAGING_HAS_NO_MINIMUM, /orders no builds/);
  assert.match(parseArgs(["--kind", "other", "--min", "1"]).error, /kind must be production/);
  assert.equal(parseArgs(["--help"]).help, true);
  assert.notEqual(defaultUrl("staging"), defaultUrl("production"), "the smoke still reads staging's version from its own endpoint");
});

test("the script run with --kind staging exits 1 and says why, without contacting Cloud", () => {
  const run = spawnSync(process.execPath, [SCRIPT, "--kind", "staging", "--min", "6568"], { encoding: "utf8" });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /^staging has no minimum version: /);
  assert.match(run.stdout, /usage: node hosted\/scripts\/check-cloud-version\.js --min X\.Y\.Z/);
});

test("checkCloudVersion uses the mock fetch and does not follow redirects", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true,
      status: 200,
      json: async () => ({ version: "production-v1.0.394", commitsha: "abc" }),
    };
  };
  const result = await checkCloudVersion({ min: "1.0.390", url: "https://example.test/version", fetchImpl });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://example.test/version");
  assert.equal(calls[0].init.redirect, "error");

  const missing = await checkCloudVersion({
    min: "1.0.394",
    url: "https://example.test/version",
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({}) }),
  });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /HTTP 503/);
});

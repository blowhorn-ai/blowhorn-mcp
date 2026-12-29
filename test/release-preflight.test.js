// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");

const repo = path.resolve(__dirname, "..");
const unixMake = { skip: process.platform === "win32" };
const releaseCommand = /gh release create/;
const dispatchCommand = /actions\/workflows\/publish\.yml\/dispatches/;

function dryRun(target, version) {
  return spawnSync("make", ["-n", "-o", "check", "-j2", target, "MIN_CLOUD_VERSION=" + version], {
    cwd: repo,
    encoding: "utf8",
  });
}

test("release commands reject missing and malformed Cloud floors before any release action", unixMake, () => {
  for (const target of ["cut-release", "publish"]) {
    for (const version of ["", "typo", "staging-1.0.429", "1.0.429\ninvalid"]) {
      const result = dryRun(target, version);
      assert.ifError(result.error);
      assert.notEqual(result.status, 0, target + " accepted " + JSON.stringify(version));
      assert.match(result.stderr, version ? /MIN_CLOUD_VERSION must be/ : /MIN_CLOUD_VERSION is not set/);
      assert.doesNotMatch(result.stdout, releaseCommand);
      assert.doesNotMatch(result.stdout, dispatchCommand);
    }
  }
});

test("cut-release creates the release before dispatch for both supported Cloud floors", unixMake, () => {
  for (const version of ["1.0.429", "production-v1.0.429"]) {
    const result = dryRun("cut-release", version);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const release = result.stdout.search(releaseCommand);
    const dispatch = result.stdout.search(dispatchCommand);
    assert.ok(release >= 0 && dispatch > release, result.stdout);
    assert.ok(result.stdout.includes("inputs[min_cloud_version]=" + version), result.stdout);
  }
});

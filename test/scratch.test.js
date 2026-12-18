// SPDX-License-Identifier: Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { scratchFolders } = require("./support/scratch.js");

const scratch = scratchFolders("mcp-scratch-");

// Intent: a run of these tests leaves nothing in the temp folder. Runs once left dozens of folders
// each, some holding a copy of node.exe, until they filled the disks of the computers running them.
test("the other test files leave nothing in the temp folder", () => {
  const temp = scratch();
  const files = fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.js") && f !== path.basename(__filename));
  const env = { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp };
  // With this set, `node --test` takes itself for a nested run and runs no file.
  delete env.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ["--test", ...files.map((f) => path.join(__dirname, f))], { env, encoding: "utf8" });
  assert.deepStrictEqual(fs.readdirSync(temp), []);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});

// SPDX-License-Identifier: Apache-2.0
"use strict";
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

/**
 * Returns a function that makes a fresh scratch folder on each call. All of a test file's folders
 * sit under one root in the system temp folder, removed after the file's last test, pass or fail.
 *
 * node:test runs no hook when a file throws while loading, so call the returned function from a
 * test or a hook, never at the top level beside code that can throw.
 */
function scratchFolders(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  // win32 can hold a program file for a moment after it exits (a virus scan, a late handle
  // release), and rmSync then throws EBUSY or EPERM unless it may retry.
  test.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 }));
  return () => fs.mkdtempSync(path.join(root, "dir-"));
}

module.exports = { scratchFolders };

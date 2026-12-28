// SPDX-License-Identifier: Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { scratchFolders } = require("./support/scratch.js");

const scratch = scratchFolders("blowhorn-schemas-refresh-");
const ROOT = path.join(__dirname, "..");
const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

function layout(baseUrl) {
  const root = scratch();
  const scripts = path.join(root, "scripts");
  const vendor = path.join(root, "schemas", "vendor");
  fs.mkdirSync(scripts, { recursive: true });
  fs.mkdirSync(vendor, { recursive: true });
  fs.copyFileSync(path.join(ROOT, "scripts", "schemas-refresh.js"), path.join(scripts, "schemas-refresh.js"));
  const old = [Buffer.from('{"name":"one-old"}\n'), Buffer.from('{"name":"two-old"}\n')];
  const files = ["one.schema.json", "two.schema.json"];
  files.forEach((file, i) => fs.writeFileSync(path.join(vendor, file), old[i]));
  const sources = {
    files: files.map((file, i) => ({ file, url: `${baseUrl}/${i === 0 ? "one" : "two"}.json`, sha256: sha256(old[i]) })),
  };
  fs.writeFileSync(path.join(vendor, "SOURCES.json"), JSON.stringify(sources, null, 2) + "\n");
  const snapshot = () => [...files, "SOURCES.json"].map((file) => fs.readFileSync(path.join(vendor, file)));
  return { root, vendor, files, snapshot };
}

function run(script) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], { encoding: "utf8" });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    return await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("a download failure mid-loop leaves every vendor file and SOURCES.json untouched", async () => {
  await withServer((req, res) => {
    if (req.url === "/one.json") {
      res.end('{"name":"one-new"}\n');
    } else {
      res.writeHead(500);
      res.end("nope");
    }
  }, async (baseUrl) => {
    const { root, snapshot } = layout(baseUrl);
    const before = snapshot();
    const result = await run(path.join(root, "scripts", "schemas-refresh.js"));
    assert.strictEqual(result.status, 1, result.stderr);
    assert.match(result.stderr, /HTTP 500/);
    assert.deepStrictEqual(snapshot(), before);
  });
});

test("a successful refresh updates every vendor file and its recorded hash together", async () => {
  const fresh = [Buffer.from('{"name":"one-new"}\n'), Buffer.from('{"name":"two-new"}\n')];
  await withServer((req, res) => {
    res.end(fresh[req.url === "/one.json" ? 0 : 1]);
  }, async (baseUrl) => {
    const { root, vendor, files } = layout(baseUrl);
    const result = await run(path.join(root, "scripts", "schemas-refresh.js"));
    assert.strictEqual(result.status, 0, result.stderr);
    files.forEach((file, i) => assert.deepStrictEqual(fs.readFileSync(path.join(vendor, file)), fresh[i]));
    const sources = JSON.parse(fs.readFileSync(path.join(vendor, "SOURCES.json"), "utf8"));
    assert.deepStrictEqual(sources.files.map((entry) => entry.sha256), fresh.map(sha256));
    assert.match(result.stdout, /updated\s+one\.schema\.json/);
    assert.match(result.stdout, /updated\s+two\.schema\.json/);
  });
});

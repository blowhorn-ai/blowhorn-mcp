// SPDX-License-Identifier: Apache-2.0
import test from "node:test";
import assert from "node:assert";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const { scratchFolders } = createRequire(import.meta.url)("../../test/support/scratch.js");
const scratch = scratchFolders("blowhorn-hosted-schemas-refresh-");

const HOSTED = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const sha256 = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");

const ERROR_DEF = "schemas/dist/ErrorDefinition.schema.json";
const API = "schemas/constructs/v1beta2/core/api.yml";
const GENERATED = path.join("schemas", "generated", "org-required.schema.json");

const apiYaml = (title) =>
  ["components:", "  schemas:", "    OrganizationSelectionRequiredError:", "      type: object", `      title: ${title}`, ""].join("\n");

const oldError = Buffer.from('{"title":"error-old"}\n');
const oldApi = Buffer.from(apiYaml("api-old"));
const newError = Buffer.from('{"title":"error-new"}\n');
const newApi = Buffer.from(apiYaml("api-new"));

/** A scratch copy of hosted/ with the refresh scripts, an old vendored tree, and the installed packages linked in. */
function layout() {
  const root = scratch();
  const hosted = path.join(root, "hosted");
  fs.mkdirSync(path.join(hosted, "scripts"), { recursive: true });
  for (const file of ["schemas-refresh.js", "org-required-schema.js", "vendor.js"]) {
    fs.copyFileSync(path.join(HOSTED, "scripts", file), path.join(hosted, "scripts", file));
  }
  fs.copyFileSync(path.join(HOSTED, "package.json"), path.join(hosted, "package.json"));
  fs.symlinkSync(path.join(HOSTED, "node_modules"), path.join(hosted, "node_modules"), "dir");
  const vendor = path.join(hosted, "schemas", "vendor");
  fs.mkdirSync(path.join(vendor, "blowhorn", "schemas", "dist"), { recursive: true });
  fs.mkdirSync(path.join(vendor, "meshery", "schemas", "constructs", "v1beta2", "core"), { recursive: true });
  fs.mkdirSync(path.join(hosted, "schemas", "generated"), { recursive: true });
  fs.writeFileSync(path.join(vendor, "blowhorn", ERROR_DEF), oldError);
  fs.writeFileSync(path.join(vendor, "meshery", API), oldApi);
  fs.writeFileSync(path.join(hosted, GENERATED), '{"title":"generated-old"}\n');
  const sources = {
    sources: [
      { repo: "blowhorn-ai/blowhorn", ref: "0".repeat(40), sourcePr: "old", dir: "blowhorn", files: [{ path: ERROR_DEF, sha256: sha256(oldError) }] },
      { repo: "meshery/schemas", ref: "1".repeat(40), sourcePr: "old", dir: "meshery", files: [{ path: API, sha256: sha256(oldApi) }] },
    ],
  };
  fs.writeFileSync(path.join(vendor, "SOURCES.json"), JSON.stringify(sources, null, 2) + "\n");

  // Every file the refresh can write, plus the folder list, so a stray new file or folder shows up too.
  const snapshot = () => {
    const out = [];
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir).sort()) {
        const full = path.join(dir, name);
        const rel = path.relative(hosted, full);
        if (fs.lstatSync(full).isSymbolicLink()) continue;
        if (fs.statSync(full).isDirectory()) {
          out.push(`dir ${rel}`);
          walk(full);
        } else out.push(`file ${rel} ${sha256(fs.readFileSync(full))}`);
      }
    };
    walk(path.join(hosted, "schemas"));
    return out;
  };
  return { root, hosted, vendor, snapshot };
}

/**
 * Runs the copied script with fetch answered from `routes`, keyed by the path
 * after raw.githubusercontent.com/<repo>/<ref>/. A route is { status } or { body }.
 */
function run(hosted, routes) {
  const preload = path.join(hosted, "mock-fetch.mjs");
  fs.writeFileSync(
    preload,
    [
      "const routes = JSON.parse(process.env.MOCK_ROUTES);",
      "globalThis.fetch = async (url) => {",
      "  const u = new URL(String(url));",
      "  const file = u.pathname.split('/').slice(4).join('/');",
      "  const route = routes[file];",
      "  if (!route) return new Response('missing', { status: 404 });",
      "  if (route.status && route.status !== 200) return new Response('nope', { status: route.status });",
      "  return new Response(route.body);",
      "};",
      "",
    ].join("\n"),
  );
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", pathToFileURL(preload).href, fs.realpathSync(path.join(hosted, "scripts", "schemas-refresh.js"))], {
      env: { ...process.env, MOCK_ROUTES: JSON.stringify(routes), GITHUB_TOKEN: "", GH_TOKEN: "" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("a download failure after the first source leaves every vendored file, SOURCES.json and the generated schema untouched", async () => {
  const { hosted, snapshot } = layout();
  const before = snapshot();
  const result = await run(hosted, {
    [ERROR_DEF]: { body: newError.toString("utf8") },
    [API]: { status: 500 },
  });
  assert.strictEqual(result.status, 1, result.stderr);
  assert.match(result.stderr, /HTTP 500/);
  assert.deepStrictEqual(snapshot(), before);
});

test("a JSON parse error on a file reached by $ref leaves the tree untouched", async () => {
  const { hosted, snapshot } = layout();
  const before = snapshot();
  const result = await run(hosted, {
    [ERROR_DEF]: { body: JSON.stringify({ title: "error-new", properties: { cause: { $ref: "./Cause.schema.json" } } }) },
    "schemas/dist/Cause.schema.json": { body: "{not json" },
    [API]: { body: newApi.toString("utf8") },
  });
  assert.strictEqual(result.status, 1, result.stderr);
  assert.match(result.stderr, /schemas-refresh:/);
  assert.deepStrictEqual(snapshot(), before);
});

test("an OpenAPI document the generator rejects leaves the tree untouched", async () => {
  const { hosted, snapshot } = layout();
  const before = snapshot();
  const result = await run(hosted, {
    [ERROR_DEF]: { body: newError.toString("utf8") },
    [API]: { body: "components:\n  schemas: {}\n" },
  });
  assert.strictEqual(result.status, 1, result.stderr);
  assert.match(result.stderr, /OrganizationSelectionRequiredError is missing/);
  assert.deepStrictEqual(snapshot(), before);
});

test("a successful refresh updates every vendored file, its recorded hash and the generated schema together", async () => {
  const { hosted, vendor, snapshot } = layout();
  const result = await run(hosted, {
    [ERROR_DEF]: { body: newError.toString("utf8") },
    [API]: { body: newApi.toString("utf8") },
  });
  assert.strictEqual(result.status, 0, result.stderr);
  assert.deepStrictEqual(fs.readFileSync(path.join(vendor, "blowhorn", ERROR_DEF)), newError);
  assert.deepStrictEqual(fs.readFileSync(path.join(vendor, "meshery", API)), newApi);
  const sources = JSON.parse(fs.readFileSync(path.join(vendor, "SOURCES.json"), "utf8"));
  assert.deepStrictEqual(sources.sources.map((s) => s.files.map((f) => f.sha256)), [[sha256(newError)], [sha256(newApi)]]);
  const generated = fs.readFileSync(path.join(hosted, GENERATED), "utf8");
  assert.match(generated, /api-new/);
  assert.match(result.stdout, /generated schemas\/generated\/org-required\.schema\.json/);
});

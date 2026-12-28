#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/*
 * `make hosted-schemas-refresh`: downloads every vendored schema, each source
 * at one pinned commit, byte for byte into hosted/schemas/vendor/<dir>/,
 * following every relative $ref transitively, and rewrites
 * hosted/schemas/vendor/SOURCES.json with each file's sha256. The only
 * hosted/ script that touches the network; run it by hand, review the diff,
 * then run `make check`. A .json file is parsed and its relative $refs are
 * followed. A .yml file (an OpenAPI document) is vendored as raw bytes and its
 * refs are not followed: the one construct the Worker reads uses only local
 * (#/...) refs. After a refresh the derived JSON Schema is regenerated
 * (scripts/org-required-schema.js).
 *
 * Every download, parse and hash, and the regeneration of the derived JSON
 * Schema, happens before any file is written, so a network or parse failure
 * partway through leaves the vendor folder, SOURCES.json and the generated
 * schema exactly as they were instead of half-applied.
 *
 * blowhorn-ai/blowhorn is private, so its files need a GitHub token in
 * GITHUB_TOKEN or GH_TOKEN (for example `GITHUB_TOKEN=$(gh auth token)`).
 * The token is sent only to raw.githubusercontent.com and never printed.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HOSTED = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = path.join(HOSTED, "schemas", "vendor");

/**
 * Each vendored source: the repo, the pinned commit, the change that pins it,
 * the folder under hosted/schemas/vendor/ it lands in, and the files to start
 * from. Change a pin here, then run `make hosted-schemas-refresh`.
 */
export const SOURCES = [
  {
    // desktop-v2.18.0: the ErrorDefinition construct the latest published desktop release ships.
    repo: "blowhorn-ai/blowhorn",
    ref: "04a4e27be92fa25c370387245447d1cb75642541",
    sourcePr: "blowhorn-ai/blowhorn desktop-v2.18.0",
    dir: "blowhorn",
    roots: ["schemas/dist/ErrorDefinition.schema.json"],
  },
  {
    // v1.3.134 (lightweight tag): OrganizationSelectionRequiredError, the 409 body
    // Cloud answers when a caller with several organizations names none, and the
    // media asset operations Cloud 1.0.405 serves.
    repo: "meshery/schemas",
    ref: "1a230b3fd93ea6a8e8c2ccbbab0df804da2e44dc",
    sourcePr: "meshery/schemas v1.3.134",
    dir: "meshery",
    roots: ["schemas/constructs/v1beta2/core/api.yml"],
  },
];

/** Every relative file a parsed document's $refs name, resolved against `from`. */
export function refTargets(doc, from) {
  const out = new Set();
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node)) {
      if (k === "$ref" && typeof v === "string") {
        const file = v.split("#")[0];
        if (file && !/^[a-z][a-z0-9+.-]*:/i.test(file)) out.add(path.posix.normalize(path.posix.join(path.posix.dirname(from), file)));
      } else walk(v);
    }
  };
  walk(doc);
  return [...out];
}

/** The bytes of `file` in `repo` at `ref`, sent with the GitHub token when one is set. */
async function download(repo, ref, file) {
  const url = `https://raw.githubusercontent.com/${repo}/${ref}/${file}`;
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const res = await fetch(url, { redirect: "follow", headers: token ? { Authorization: `token ${token}` } : {} });
  if (res.status === 404 && !token) throw new Error(`${url}: HTTP 404; ${repo} may be private: set GITHUB_TOKEN (for example GITHUB_TOKEN=$(gh auth token))`);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** Downloads one source, with every file its $refs reach, into memory and returns its SOURCES.json entry plus the bytes. Writes nothing. */
async function refresh({ repo, ref, sourcePr, dir, roots }) {
  const queue = [...roots];
  const seen = new Set();
  const files = [];
  while (queue.length) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    if (file.startsWith("..")) throw new Error(`${repo} ${file}: $ref leaves the repo`);
    const bytes = await download(repo, ref, file);
    const refs = file.endsWith(".json") ? refTargets(JSON.parse(bytes.toString("utf8")), file) : [];
    files.push({ path: file, bytes, sha256: crypto.createHash("sha256").update(bytes).digest("hex") });
    process.stdout.write(`fetched ${repo} ${file}\n`);
    queue.push(...refs);
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { repo, ref, sourcePr, dir, files };
}

async function main() {
  // Download, parse and hash every source before writing any of them.
  const downloaded = [];
  for (const source of SOURCES) downloaded.push(await refresh(source));

  // Regenerate the derived JSON Schema from the downloaded bytes, still
  // before writing, so a document the generator rejects writes nothing.
  const { OUT, API_FILE, generate } = await import("./org-required-schema.js");
  const api = downloaded.find((s) => s.repo === "meshery/schemas");
  if (!api) throw new Error("SOURCES.json: no meshery/schemas source");
  const apiFile = api.files.find((f) => f.path === API_FILE);
  if (!apiFile) throw new Error(`${api.repo} ${API_FILE}: not downloaded`);
  const generated = JSON.stringify(generate(apiFile.bytes.toString("utf8"), api), null, 2) + "\n";

  for (const { dir, files } of downloaded) {
    for (const { path: file, bytes } of files) {
      const dest = path.join(VENDOR, dir, file);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, bytes);
    }
  }
  const sources = downloaded.map(({ repo, ref, sourcePr, dir, files }) => ({
    repo,
    ref,
    sourcePr,
    dir,
    files: files.map(({ path: file, sha256 }) => ({ path: file, sha256 })),
  }));
  fs.writeFileSync(path.join(VENDOR, "SOURCES.json"), JSON.stringify({ sources }, null, 2) + "\n");
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, generated);
  process.stdout.write(`generated ${path.relative(HOSTED, OUT)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`schemas-refresh: ${err.message}\n`);
    process.exit(1);
  });
}

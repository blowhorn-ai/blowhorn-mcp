#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
"use strict";
/*
 * Writes every marketplace listing file from listing/listing.json and
 * package.json, the only two places those facts live, and the generated
 * hosted-tools regions of the docs from hosted/schemas/hosted-mcp-tools.json
 * (scripts/tools-docs.js). Never hand-edit an output: change a source and run
 * `make generate`; `make check` fails when an output drifts from what this
 * script writes.
 *
 *   node scripts/generate.js            write the outputs into the repo
 *   node scripts/generate.js --out DIR  write them under DIR instead
 *
 * Every listing output is stable 2-space JSON with a trailing newline, and a
 * doc changes only between its region markers, so running it twice changes
 * nothing.
 */
const fs = require("node:fs");
const path = require("node:path");
const toolsDocs = require("./tools-docs.js");

const ROOT = path.join(__dirname, "..");

/** The Claude plugin directory reads only this folder, so it holds exactly what the plugin ships. */
const PLUGIN_DIR = "plugins/claude";

/**
 * [dest, src] byte copies written next to the generated files. These are
 * duplications made so the plugin folder is self-contained: the Claude plugin
 * directory only reads the plugin folder and bans symlinks, so the icon,
 * license and skill cannot be linked in. The drift check (scripts/check.js)
 * compares every copy byte for byte with its source and keeps them honest.
 * A src that is also a generated doc is copied from its rendered text (the
 * hosted-tools regions written), never from whatever is on disk.
 */
function copies(listing) {
  return [
    [`${PLUGIN_DIR}/.claude-plugin/icon.png`, listing.logo.png],
    [`${PLUGIN_DIR}/LICENSE`, "LICENSE"],
    [`${PLUGIN_DIR}/skills/blowhorn/SKILL.md`, "skills/blowhorn/SKILL.md"],
  ];
}

/** https://github.com/owner/repo from package.json's "git+https://...git" repository url. */
function repoUrl(pkg) {
  const url = typeof pkg.repository === "string" ? pkg.repository : pkg.repository.url;
  return url.replace(/^git\+/, "").replace(/\.git$/, "");
}

/** { relativePath: object } for every generated file. */
function outputs(listing, pkg) {
  const repository = repoUrl(pkg);
  const { version, license } = pkg;
  const docs = listing.urls.docs;
  const author = { name: listing.author.name, url: listing.author.url };
  const claudeMcp = { mcpServers: { [listing.slug]: listing.commands.claudePlugin } };
  return {
    // MCP Registry. Its version is this npm launcher's version, not the
    // desktop app's: every registry publish pairs with an npm publish, and
    // the launcher works with any Blowhorn from minimumAppVersion on.
    "server.json": {
      $schema: "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
      name: pkg.mcpName,
      title: listing.title,
      description: listing.registryDescription,
      repository: { url: repository, source: "github" },
      websiteUrl: docs,
      version,
      remotes: listing.remotes,
    },

    // Claude Code plugin, in its own self-contained folder (see copies()).
    // The plugin directory takes the icon from .claude-plugin/icon.png, a
    // square PNG of 512 to 2048 px, so the manifest names none. The manifest
    // names no privacyPolicyUrl: that field is not in the plugin manifest
    // schema, and the privacy policy stays linked from the plugin README.
    [`${PLUGIN_DIR}/.claude-plugin/plugin.json`]: {
      $schema: "https://json.schemastore.org/claude-code-plugin-manifest.json",
      name: listing.slug,
      version,
      description: listing.shortDescription,
      author,
      homepage: docs,
      repository,
      license,
      keywords: listing.keywords,
    },
    // Claude Code expands ${VAR} environment variables in a plugin's .mcp.json.
    [`${PLUGIN_DIR}/.mcp.json`]: claudeMcp,
    // The repo root keeps one too: Claude Code opened here offers the project server.
    ".mcp.json": claudeMcp,
    // A self-hosted marketplace: /plugin marketplace add blowhorn-ai/blowhorn-mcp.
    ".claude-plugin/marketplace.json": {
      $schema: "https://json.schemastore.org/claude-code-marketplace.json",
      name: listing.slug,
      owner: { name: listing.author.name, url: listing.author.url },
      metadata: { description: listing.shortDescription, version },
      plugins: [
        {
          name: listing.slug,
          source: `./${PLUGIN_DIR}`,
          description: listing.shortDescription,
          version,
          author,
          homepage: docs,
          repository,
          license,
          keywords: listing.keywords,
        },
      ],
    },

    // Cursor plugin. Cursor interpolates ${userHome} in .cursor-plugin/mcp.json
    // and leaves ${HOME} unexpanded. The manifest names that file, so Cursor
    // reads neither .mcp.json (Claude Code, ${HOME}) nor root mcp.json
    // (Agent Plugins). Cursor's documented form has no $schema and no "type".
    ".cursor-plugin/plugin.json": {
      name: listing.slug,
      description: listing.shortDescription,
      version,
      author: { name: listing.author.maintainerName, email: listing.author.email },
      homepage: docs,
      repository,
      license,
      keywords: listing.keywords,
      logo: listing.logo.png,
      mcpServers: "./.cursor-plugin/mcp.json",
    },
    ".cursor-plugin/mcp.json": {
      mcpServers: { [listing.slug]: listing.commands.cursorPlugin },
    },

    // Agent Plugins 1.0 MCP config, which GitHub Copilot CLI reads from the
    // plugin root. $schema is required. type streamable-http is the hosted
    // server (Agent Plugins MCP schema), not a local stdio command.
    "mcp.json": {
      $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
      mcpServers: { [listing.slug]: listing.commands.copilotPlugin },
    },

    // Agent Plugins 1.0, which GitHub Copilot CLI installs. plugin.json at the
    // repo root is the Copilot CLI manifest; the Claude manifest lives in
    // plugins/claude. Skills stay
    // at skills/<name>/SKILL.md. No agents, hooks, or other Copilot-only components.
    "plugin.json": {
      $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
      name: listing.slug,
      version,
      description: listing.shortDescription,
      author,
      homepage: docs,
      repository,
      license,
      keywords: listing.keywords,
    },
    // Copilot CLI marketplace, separate from .claude-plugin/marketplace.json:
    // copilot plugin marketplace add blowhorn-ai/blowhorn-mcp
    // copilot plugin install blowhorn@blowhorn
    ".github/plugin/marketplace.json": {
      name: listing.slug,
      owner: { name: listing.author.name },
      metadata: { description: listing.shortDescription, version },
      plugins: [
        {
          name: listing.slug,
          source: "./",
          description: listing.shortDescription,
          version,
          author,
          homepage: docs,
          repository,
          license,
          keywords: listing.keywords,
        },
      ],
    },

    // Gemini CLI extension; its version must equal the GitHub release tag.
    // The extension connects to the hosted server by url. Gemini CLI does not
    // start a local process for that entry.
    "gemini-extension.json": {
      name: listing.slug,
      version,
      description: listing.shortDescription,
      mcpServers: { [listing.slug]: listing.commands.geminiExtension },
    },

    // Glama.
    "glama.json": {
      $schema: "https://glama.ai/mcp/schemas/server.json",
      maintainers: listing.maintainers,
    },
  };
}

function serialize(doc) {
  return JSON.stringify(doc, null, 2) + "\n";
}

function readSources(root = ROOT) {
  const read = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
  return { listing: read("listing/listing.json"), pkg: read("package.json") };
}

/** { relativePath: text or Buffer } for every generated file and byte copy, from the sources under `root`. */
function render(root = ROOT) {
  const { listing, pkg } = readSources(root);
  const out = {};
  for (const [file, doc] of Object.entries(outputs(listing, pkg))) out[file] = serialize(doc);
  const docs = { ...out, ...toolsDocs.renderDocs(root) };
  for (const [dest, src] of copies(listing)) docs[dest] = src in docs ? docs[src] : fs.readFileSync(path.join(root, src));
  return docs;
}

/** Write every output under `outDir`; returns the relative paths written. */
function write(outDir, root = ROOT) {
  const files = render(root);
  for (const [file, text] of Object.entries(files)) {
    const dest = path.join(outDir, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, text);
  }
  return Object.keys(files);
}

module.exports = { PLUGIN_DIR, copies, outputs, render, write, readSources, repoUrl, serialize, ROOT };

if (require.main === module) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--out");
  const outDir = at === -1 ? ROOT : path.resolve(args[at + 1] || "");
  if (at !== -1 && !args[at + 1]) {
    process.stderr.write("usage: generate.js [--out DIR]\n");
    process.exit(2);
  }
  // Refuse to write from a listing.json its own schema rejects.
  const { validateFile } = require("./validate.js");
  for (const source of ["listing/listing.json", toolsDocs.CONTRACT_FILE]) {
    const errors = validateFile(path.join(ROOT, source), source);
    if (errors.length) {
      process.stderr.write(`${source} is invalid:\n${errors.map((e) => `  ${e}`).join("\n")}\n`);
      process.exit(1);
    }
  }
  let written;
  try {
    written = write(outDir);
  } catch (err) {
    process.stderr.write(`generate: ${err.message}\n`);
    process.exit(1);
  }
  for (const file of written) process.stdout.write(`wrote ${path.relative(process.cwd(), path.join(outDir, file)) || file}\n`);
}

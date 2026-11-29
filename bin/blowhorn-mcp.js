#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
"use strict";
/*
 * The npm launcher for blowhorn-mcp. The MCP server itself ships inside the
 * Blowhorn app as its engine binary's `blowhorn mcp-server` (Blowhorn 2.18.1
 * and later); this launcher finds that binary and runs it over stdio, handing
 * every argument, stdin, stdout and the exit code straight through. It never
 * runs an interpreter: whatever the binary still hands to the engine's Python
 * it hands over itself.
 *
 * Where it looks, first match wins:
 *   1. ~/.local/bin/blowhorn-mcp, the launcher the app writes (never this
 *      npm launcher, never a node script);
 *   2. the engine binary the app recorded in
 *      ~/Library/Application Support/Blowhorn/engine.json (its `binary`;
 *      a record from an app that predates it names an interpreter instead and
 *      is passed over);
 *   3. the app bundle: /Applications/Blowhorn.app, then ~/Applications/Blowhorn.app
 *      (the order the app-written shim uses). Its own `blowhorn` command serves
 *      MCP (`blowhorn mcp-server`) and is also the command every tool call runs;
 *      the launcher asks it once whether it can, since an app older than
 *      Blowhorn 2.18.1 carries a `blowhorn` with no `mcp-server`. Such an app
 *      is refused with the way to update it.
 *
 * The binary runs every tool call through itself unless BLOWHORN_MCP_CLI
 * names another `blowhorn`, which reaches it as the user set it.
 *
 * stdout belongs to the server's JSON-RPC: this launcher writes there only
 * for `--launcher-version`. Its own errors go to stderr as TOON, exit 1.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// The shared launcher core, which the private repo's blowhorn-axi launcher uses too.
const { INSTALL_URL, toon, isExecutable, findInstalledLauncher, passthrough } = require("../lib/launcher-common.js");

const PKG = require("../package.json");
/** The first Blowhorn whose engine binary serves MCP itself. */
const MINIMUM_APP_VERSION = "2.18.1";
/** How long an app's `blowhorn` may take to say whether it serves MCP. */
const PROBE_TIMEOUT_MS = 15000;

/**
 * The engine binary the app recorded in engine.json (`binary`), or null when the record is
 * missing, unreadable, from an app that names an interpreter instead, or names a file that will
 * not run. A second reader of the record beside the app's own engine-record.sh; the app's
 * engine-record.ts names both.
 */
function recordedBinary(home) {
  const record = path.join(home, "Library", "Application Support", "Blowhorn", "engine.json");
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(record, "utf8"));
  } catch {
    return null;
  }
  if (!doc || typeof doc.binary !== "string" || !doc.binary) return null;
  return isExecutable(doc.binary) ? doc.binary : null;
}

/**
 * The app bundle's own `blowhorn` command, which serves MCP itself and runs every tool call, or
 * null when the bundle has none that can serve. An app's `blowhorn` is no proof by itself: apps
 * older than 2.18.1 carry one that has no `mcp-server`. So it is asked once, with the server's own
 * coverage check (it reads only the tool list and exits 0 when it can serve); a refusal, a failure
 * or a hang past the bound means it cannot.
 */
function bundleBinary(engineDir, env) {
  const binary = path.join(engineDir, "bin", "blowhorn");
  if (!isExecutable(binary)) return null;
  const asked = spawnSync(binary, ["mcp-server", "--check-coverage"], { env, stdio: "ignore", timeout: PROBE_TIMEOUT_MS });
  return asked.status === 0 ? binary : null;
}

/** The first Blowhorn.app under `applicationsDirs`, in order, or null. */
function findBundle(applicationsDirs) {
  for (const dir of applicationsDirs) {
    const bundle = path.join(dir, "Blowhorn.app");
    if (fs.existsSync(bundle)) return bundle;
  }
  return null;
}

/**
 * What to run for `argv`: `{ file, args, env }`, or `{ error }` (a TOON
 * record for stderr) when no Blowhorn app is found or the one found cannot
 * serve. The roots are parameters so a test can point them anywhere.
 */
function resolveServer(argv, { env = process.env, home = os.homedir(), applicationsDirs = ["/Applications", path.join(home, "Applications")], self = __filename } = {}) {
  const shim = findInstalledLauncher([path.join(home, ".local", "bin", "blowhorn-mcp")], self);
  if (shim) return { file: shim, args: argv, env };
  const recorded = recordedBinary(home);
  if (recorded) return { file: recorded, args: ["mcp-server", ...argv], env };
  const bundle = findBundle(applicationsDirs);
  const binary = bundle ? bundleBinary(path.join(bundle, "Contents", "Resources", "engine"), env) : null;
  if (binary) return { file: binary, args: ["mcp-server", ...argv], env };
  if (bundle) {
    return {
      error: toon(
        [["error", { code: "blowhorn_mcp_server_missing", detail: `found ${bundle} but not the MCP server inside it; this Blowhorn is damaged or older than Blowhorn ${MINIMUM_APP_VERSION}` }]],
        [`Update or reinstall Blowhorn from ${INSTALL_URL}`, "Then open Blowhorn once and start your MCP client again"],
      ),
    };
  }
  const looked = applicationsDirs.map((dir) => path.join(dir, "Blowhorn.app")).join(" or ");
  return {
    error: toon(
      [["error", { code: "blowhorn_missing", detail: `the Blowhorn app was not found (${looked}); blowhorn-mcp runs the MCP server inside it` }]],
      [`Install Blowhorn from ${INSTALL_URL}`, "Open Blowhorn once so it finishes setting up", "Then start your MCP client again"],
    ),
  };
}

function main(argv) {
  if (argv[0] === "--launcher-version") {
    process.stdout.write(`${PKG.version}\n`);
    return;
  }
  const server = resolveServer(argv);
  if (server.error) {
    process.stderr.write(server.error);
    process.exit(1);
  }
  passthrough(server.file, server.args, {
    env: server.env,
    onError: (err) => process.stderr.write(toon([["error", { code: "launch_failed", detail: `${server.file}: ${err.message}` }]], [`Update or reinstall Blowhorn from ${INSTALL_URL}`])),
  });
}

module.exports = { resolveServer };

if (require.main === module) main(process.argv.slice(2));

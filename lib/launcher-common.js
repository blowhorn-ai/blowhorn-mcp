// SPDX-License-Identifier: Apache-2.0
"use strict";
/*
 * The launcher core the blowhorn-mcp and blowhorn-axi npm launchers share.
 * Its home is the public blowhorn-ai/blowhorn-mcp repo, where blowhorn-mcp's
 * bin requires it as ../lib/launcher-common.js and the npm tarball ships it
 * at that path. The private Blowhorn repo mounts this repo as a git submodule
 * at release/npm/blowhorn-mcp, and its blowhorn-axi launcher requires
 * release/npm/blowhorn-mcp/lib/launcher-common.js.
 *
 * The exported API below is stable: keep every export, its name, signature
 * and behavior exactly as they are. A change here also changes blowhorn-axi
 * once that repo bumps the submodule, so add rather than alter, and test both.
 * It requires nothing but Node's own modules.
 */
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

const INSTALL_URL = "https://blowhorn.ai/download";

function q(value) {
  const s = String(value);
  return /^[A-Za-z0-9_.\/:@~+-]+$/.test(s) && s !== "" ? s : JSON.stringify(s);
}

/** A TOON record: `fields` as `[key, value]` pairs (an object value nests one level), then help[]. */
function toon(fields, helps) {
  const lines = [];
  for (const [key, value] of fields) {
    if (value && typeof value === "object") {
      lines.push(`${key}:`);
      for (const [k, v] of Object.entries(value)) lines.push(`  ${k}: ${q(v)}`);
    } else {
      lines.push(`${key}: ${q(value)}`);
    }
  }
  lines.push(`help[${helps.length}]:`);
  for (const h of helps) lines.push(`  ${h}`);
  return lines.join("\n") + "\n";
}

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function realpath(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

/** The first `bytes` bytes of `file` as text, reading no more than that however large the file is. */
function readHead(file, bytes = 200) {
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.alloc(bytes);
    let read = 0;
    while (read < bytes) {
      const count = fs.readSync(fd, buffer, read, bytes - read, read);
      if (count === 0) break;
      read += count;
    }
    return buffer.toString("utf8", 0, read);
  } finally {
    fs.closeSync(fd);
  }
}

/** Whether `file` starts with a node shebang, so it is an npm launcher rather than a program. */
function isNodeScript(file) {
  try {
    return /^#!.*\bnode\b/.test(readHead(file));
  } catch {
    return false;
  }
}

/**
 * `<dir>/<name>` for each non-empty segment of `env.PATH`, in order. An empty
 * segment (`::`, a leading or trailing `:`) is skipped, never read as the
 * working directory.
 */
function pathCandidates(name, env = process.env) {
  return (env.PATH || "").split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, name));
}

/** The first executable `<dir>/<name>` on `env.PATH` (empty segments skipped), or null. */
function findOnPath(name, env = process.env) {
  return pathCandidates(name, env).find(isExecutable) || null;
}

/**
 * The first of `candidates` that is an executable file and not an npm
 * launcher: never `selfFile` (the calling bin, through any symlink) and never
 * a node script, which is another copy of an npm launcher.
 */
function findInstalledLauncher(candidates, selfFile) {
  const me = realpath(selfFile);
  for (const file of candidates) {
    if (!isExecutable(file)) continue;
    const real = realpath(file);
    if (real === me) continue;
    if (isNodeScript(real)) continue;
    return file;
  }
  return null;
}

/**
 * Run `file` with `args` and this process's stdin, stdout and stderr, forward
 * SIGINT and SIGTERM to it, and exit with its exit code (1 when a signal
 * ended it). A child that cannot start calls `onError(err)`, then exits 1.
 */
function passthrough(file, args, { env = process.env, onError } = {}) {
  const child = spawn(file, args, { stdio: "inherit", env });
  child.on("error", (err) => {
    if (onError) onError(err);
    process.exit(1);
  });
  child.on("exit", (code, signal) => process.exit(signal ? 1 : code ?? 1));
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
  return child;
}

/*
 * Platform-aware lookup and launch (blowhorn-ai/blowhorn#4703). The exports
 * above keep their macOS behavior; these take the platform as an argument
 * so both launchers can run on Windows and tests can exercise either OS from
 * any machine.
 *
 * On Windows a program is only ever `<name>.exe`, never `.cmd`, `.bat` or
 * `.ps1`: those are npm's own shims for these launchers (a match would run
 * the launcher again), Node cannot spawn them without a shell, and a batch
 * file turns Ctrl+C into a "Terminate batch job (Y/N)?" prompt.
 */

/** Set in the environment of the program a launcher starts, so a launcher that finds itself again stops. */
const LAUNCHER_ENV = "BLOWHORN_NPM_LAUNCHER";

/** `win32` path functions on Windows, the POSIX ones elsewhere. */
function pathFor(platform) {
  return platform === "win32" ? path.win32 : path.posix;
}

/** The file name a program called `name` has on `platform`: `name.exe` on Windows, `name` elsewhere. */
function programFile(name, platform = process.platform) {
  return platform === "win32" ? `${name}.exe` : name;
}

/** `env.PATH` (or Windows' `Path`, since an injected env is case-sensitive), split for `platform`, empty segments dropped. */
function pathDirs(env = process.env, platform = process.platform) {
  const value = env.PATH ?? (platform === "win32" ? env.Path : undefined) ?? "";
  return value.split(platform === "win32" ? ";" : ":").filter(Boolean);
}

/** `<dir>/<program file>` for each PATH directory, in order. */
function programCandidates(name, env = process.env, platform = process.platform) {
  const p = pathFor(platform);
  return pathDirs(env, platform).map((dir) => p.join(dir, programFile(name, platform)));
}

/**
 * Whether `file` is a program this platform runs directly: on Windows a
 * regular file whose name ends `.exe` (Windows has no execute bit), elsewhere
 * `isExecutable`.
 */
function isProgram(file, platform = process.platform) {
  if (platform !== "win32") return isExecutable(file);
  if (!/\.exe$/i.test(file)) return false;
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** The first program called `name` on `env.PATH`, or null. */
function findProgramOnPath(name, env = process.env, platform = process.platform) {
  return programCandidates(name, env, platform).find((file) => isProgram(file, platform)) || null;
}

/**
 * The folders Blowhorn's installer puts its commands in, most specific first.
 * macOS: `~/.local/bin`, the shims the app writes. Windows: the engine folder
 * of the per-user install (`%LOCALAPPDATA%\Programs\blowhorn-desktop\resources\engine\bin`),
 * where `blowhorn.exe`, `blowhorn-axi.exe` and `blowhorn-mcp.exe` sit side by side.
 * `blowhorn-desktop` is the desktop package's name: electron-builder names a
 * per-user install's folder after it, never after the product name `Blowhorn`.
 */
function installDirs(env = process.env, home = require("node:os").homedir(), platform = process.platform) {
  if (platform !== "win32") return [path.posix.join(home, ".local", "bin")];
  const local = env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local");
  return [path.win32.join(local, "Programs", "blowhorn-desktop", "resources", "engine", "bin")];
}

/**
 * The first of `candidates` that is a program on `platform` and not an npm
 * launcher: never `selfFile` (through any symlink), never a node script.
 * On Windows only `.exe` files qualify, which rules out npm's `.cmd`, `.ps1`
 * and `sh` shims.
 */
function findInstalledProgram(candidates, selfFile, platform = process.platform) {
  const me = realpath(selfFile);
  for (const file of candidates) {
    if (!isProgram(file, platform)) continue;
    const real = realpath(file);
    if (real === me) continue;
    if (isNodeScript(real)) continue;
    return file;
  }
  return null;
}

/** Whether this process was started by a launcher it would start again (an `.exe` shim of this package on PATH). */
function launcherLoop(env = process.env) {
  return Boolean(env[LAUNCHER_ENV]);
}

/**
 * `passthrough` that is right on Windows too. The child gets this process's
 * streams and `LAUNCHER_ENV`, and this process exits with the child's code.
 * On Windows the console has already delivered Ctrl+C to the child, so SIGINT
 * is not forwarded (forwarding is TerminateProcess, which skips the child's
 * own clean stop); this process waits for the child instead. SIGTERM and
 * SIGBREAK end the child. Elsewhere SIGINT and SIGTERM are forwarded, as
 * `passthrough` does.
 */
function passthroughProgram(file, args, { env = process.env, onError, platform = process.platform, spawnFn = spawn, proc = process } = {}) {
  const child = spawnFn(file, args, { stdio: "inherit", env: { ...env, [LAUNCHER_ENV]: "1" }, windowsHide: true });
  child.on("error", (err) => {
    if (onError) onError(err);
    proc.exit(1);
  });
  child.on("exit", (code, signal) => proc.exit(signal ? 1 : code ?? 1));
  if (platform === "win32") {
    proc.on("SIGINT", () => {});
    for (const sig of ["SIGTERM", "SIGBREAK"]) proc.on(sig, () => child.kill());
  } else {
    for (const sig of ["SIGINT", "SIGTERM"]) proc.on(sig, () => child.kill(sig));
  }
  return child;
}

/**
 * How to run npm with `args` without a shell where possible: node itself on
 * npm's own `npm-cli.js` beside it (Windows: `<node dir>\node_modules\npm`;
 * Unix installs: `<prefix>/lib/node_modules/npm`). When neither exists (a
 * version manager's layout), plain `npm`, through the shell on Windows,
 * where npm is a `.cmd` that Node cannot spawn otherwise; only the launcher's
 * own fixed arguments ever reach that shell.
 */
function npmCommand(args, { execPath = process.execPath, platform = process.platform, exists = fs.existsSync } = {}) {
  const p = pathFor(platform);
  const dir = p.dirname(execPath);
  const scripts = [
    p.join(dir, "node_modules", "npm", "bin", "npm-cli.js"),
    p.join(dir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  const script = scripts.find((s) => exists(s));
  if (script) return { command: execPath, args: [script, ...args], shell: false };
  return { command: "npm", args, shell: platform === "win32" };
}

module.exports = {
  INSTALL_URL,
  q,
  toon,
  isExecutable,
  realpath,
  pathCandidates,
  findOnPath,
  findInstalledLauncher,
  passthrough,
  LAUNCHER_ENV,
  programFile,
  pathDirs,
  programCandidates,
  isProgram,
  findProgramOnPath,
  installDirs,
  findInstalledProgram,
  launcherLoop,
  passthroughProgram,
  npmCommand,
};

// SPDX-License-Identifier: Apache-2.0
"use strict";
// The platform-aware half of lib/launcher-common.js (blowhorn-ai/blowhorn#4703), run for Windows
// and macOS from any machine: the platform is an argument, so these never depend on the host OS.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const L = require("../lib/launcher-common.js");
const { scratchFolders } = require("./support/scratch.js");

const scratch = scratchFolders("launcher-common-");

function write(file, text, mode = 0o644) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
  return file;
}

/**
 * A Windows PATH whose folders are real directories on this machine: `win32` joins with `\`,
 * which only a Windows host resolves, so the lookup is checked here through the POSIX folders and
 * the `.exe` names the win32 functions build. The npm prefix holds npm's three shims for the
 * package, as `npm install -g` writes them on Windows.
 */
function windowsLayout() {
  const root = scratch();
  const npmPrefix = path.join(root, "npm");
  write(path.join(npmPrefix, "blowhorn-axi.cmd"), '@ECHO off\r\nnode "%~dp0\\node_modules\\blowhorn-axi\\bin\\blowhorn-axi.js" %*\r\n');
  write(path.join(npmPrefix, "blowhorn-axi.ps1"), "#!/usr/bin/env pwsh\n& node blowhorn-axi.js $args\n");
  write(path.join(npmPrefix, "blowhorn-axi"), '#!/bin/sh\nexec node "$basedir/node_modules/blowhorn-axi/bin/blowhorn-axi.js" "$@"\n');
  const engine = path.join(root, "engine-bin");
  write(path.join(engine, "blowhorn-axi.exe"), "MZ fake program");
  return { root, npmPrefix, engine };
}

test("programFile names a Windows program .exe and leaves other platforms bare", () => {
  assert.deepStrictEqual(
    ["win32", "darwin", "linux"].map((p) => L.programFile("blowhorn-axi", p)),
    ["blowhorn-axi.exe", "blowhorn-axi", "blowhorn-axi"],
  );
});

test("pathDirs splits on the platform's separator, reads Windows' Path, and drops empty segments", () => {
  const cases = [
    [{ PATH: "C:\\a;;C:\\b;" }, "win32", ["C:\\a", "C:\\b"]],
    [{ Path: "C:\\a;C:\\b" }, "win32", ["C:\\a", "C:\\b"]],
    [{ PATH: "/a::/b:" }, "darwin", ["/a", "/b"]],
    [{ Path: "/a" }, "darwin", []],
    [{}, "win32", []],
  ];
  for (const [env, platform, want] of cases) assert.deepStrictEqual(L.pathDirs(env, platform), want, `${platform} ${JSON.stringify(env)}`);
});

test("programCandidates builds <dir>\\<name>.exe on Windows", () => {
  assert.deepStrictEqual(L.programCandidates("blowhorn", { Path: "C:\\x;D:\\y" }, "win32"), ["C:\\x\\blowhorn.exe", "D:\\y\\blowhorn.exe"]);
  assert.deepStrictEqual(L.programCandidates("blowhorn", { PATH: "/x:/y" }, "darwin"), ["/x/blowhorn", "/y/blowhorn"]);
});

test("isProgram on Windows takes an .exe file and refuses npm's .cmd, .ps1 and sh shims", () => {
  const { npmPrefix, engine } = windowsLayout();
  const cases = [
    [path.join(engine, "blowhorn-axi.exe"), true],
    [path.join(npmPrefix, "blowhorn-axi.cmd"), false],
    [path.join(npmPrefix, "blowhorn-axi.ps1"), false],
    [path.join(npmPrefix, "blowhorn-axi"), false],
    [path.join(engine, "missing.exe"), false],
    [engine, false],
  ];
  for (const [file, want] of cases) assert.strictEqual(L.isProgram(file, "win32"), want, file);
});

test("findInstalledProgram on Windows passes over npm's shims to the engine's .exe", () => {
  const { npmPrefix, engine, root } = windowsLayout();
  const self = write(path.join(root, "self", "blowhorn-axi.js"), "#!/usr/bin/env node\n");
  const candidates = ["blowhorn-axi", "blowhorn-axi.cmd", "blowhorn-axi.ps1"].map((f) => path.join(npmPrefix, f));
  assert.strictEqual(L.findInstalledProgram(candidates, self, "win32"), null);
  const exe = path.join(engine, "blowhorn-axi.exe");
  assert.strictEqual(L.findInstalledProgram([...candidates, exe], self, "win32"), exe);
});

test("findInstalledProgram never answers the calling launcher or a node script", () => {
  const root = scratch();
  const self = write(path.join(root, "a", "blowhorn-axi.exe"), "#!/usr/bin/env node\n", 0o755);
  const nodeScript = write(path.join(root, "b", "blowhorn-axi.exe"), "#!/usr/bin/env node\nrequire('x')\n", 0o755);
  const real = write(path.join(root, "c", "blowhorn-axi.exe"), "MZ", 0o755);
  for (const platform of ["win32", "darwin"]) {
    assert.strictEqual(L.findInstalledProgram([self, nodeScript, real], self, platform), real, platform);
  }
});

test("findInstalledProgram and findInstalledLauncher check only the head of a large candidate", () => {
  const root = scratch();
  const self = write(path.join(root, "self", "blowhorn-axi"), "#!/usr/bin/env node\n", 0o755);
  const largeNodeScript = write(path.join(root, "a", "blowhorn-axi"), "#!/usr/bin/env node\n", 0o755);
  const largeProgram = write(path.join(root, "b", "blowhorn-axi"), "MZ", 0o755);
  // Sparse, so the candidates are large without writing hundreds of megabytes.
  fs.truncateSync(largeNodeScript, 256 * 1024 * 1024);
  fs.truncateSync(largeProgram, 256 * 1024 * 1024);
  const started = Date.now();
  assert.strictEqual(L.findInstalledProgram([largeNodeScript, largeProgram], self, "darwin"), largeProgram);
  assert.strictEqual(L.findInstalledLauncher([largeNodeScript, largeProgram], self), largeProgram);
  assert.ok(Date.now() - started < 2000, "checking a large candidate took too long");
});

test("findInstalledProgram takes an empty or short candidate as a program", () => {
  const root = scratch();
  const self = write(path.join(root, "self", "blowhorn-axi"), "#!/usr/bin/env node\n", 0o755);
  const empty = write(path.join(root, "a", "blowhorn-axi"), "", 0o755);
  const short = write(path.join(root, "b", "blowhorn-axi"), "#!", 0o755);
  assert.strictEqual(L.findInstalledProgram([empty], self, "darwin"), empty);
  assert.strictEqual(L.findInstalledProgram([short], self, "darwin"), short);
});

test("installDirs: ~/.local/bin on macOS, the per-user install's engine folder on Windows", () => {
  assert.deepStrictEqual(L.installDirs({}, "/Users/jo", "darwin"), ["/Users/jo/.local/bin"]);
  assert.deepStrictEqual(L.installDirs({ LOCALAPPDATA: "C:\\Users\\Jo Doe\\AppData\\Local" }, "C:\\Users\\Jo Doe", "win32"), [
    "C:\\Users\\Jo Doe\\AppData\\Local\\Programs\\blowhorn-desktop\\resources\\engine\\bin",
  ]);
  assert.deepStrictEqual(L.installDirs({}, "C:\\Users\\jo", "win32"), ["C:\\Users\\jo\\AppData\\Local\\Programs\\blowhorn-desktop\\resources\\engine\\bin"]);
});

test("launcherLoop is set only by a launcher's own child", () => {
  assert.strictEqual(L.launcherLoop({}), false);
  assert.strictEqual(L.launcherLoop({ [L.LAUNCHER_ENV]: "1" }), true);
});

/** A fake child and process, to see what passthroughProgram does with signals and exits. */
function fakeRun(platform) {
  const child = Object.assign(new EventEmitter(), { kills: [], kill(sig) { this.kills.push(sig ?? "default"); } });
  const proc = Object.assign(new EventEmitter(), { exits: [], exit(code) { this.exits.push(code); } });
  let spawned;
  const spawnFn = (file, args, opts) => {
    spawned = { file, args, opts };
    return child;
  };
  L.passthroughProgram("C:\\b\\blowhorn-axi.exe", ["home"], { env: { A: "1" }, platform, spawnFn, proc });
  return { child, proc, spawned };
}

test("passthroughProgram marks the child's environment, hides its window, passes no shell", () => {
  const { spawned } = fakeRun("win32");
  assert.strictEqual(spawned.opts.env[L.LAUNCHER_ENV], "1");
  assert.strictEqual(spawned.opts.env.A, "1");
  assert.strictEqual(spawned.opts.windowsHide, true);
  assert.strictEqual(spawned.opts.shell, undefined);
  assert.deepStrictEqual(spawned.args, ["home"]);
});

test("passthroughProgram on Windows lets Ctrl+C reach the child itself and ends it only on SIGTERM or SIGBREAK", () => {
  const { child, proc } = fakeRun("win32");
  proc.emit("SIGINT");
  assert.deepStrictEqual(child.kills, []);
  assert.deepStrictEqual(proc.exits, []);
  proc.emit("SIGTERM");
  proc.emit("SIGBREAK");
  assert.deepStrictEqual(child.kills, ["default", "default"]);
  child.emit("exit", 3, null);
  assert.deepStrictEqual(proc.exits, [3]);
});

test("passthroughProgram elsewhere forwards SIGINT and SIGTERM, and exits 1 when a signal ended the child", () => {
  const { child, proc } = fakeRun("darwin");
  proc.emit("SIGINT");
  proc.emit("SIGTERM");
  assert.deepStrictEqual(child.kills, ["SIGINT", "SIGTERM"]);
  child.emit("exit", null, "SIGINT");
  assert.deepStrictEqual(proc.exits, [1]);
});

test("passthroughProgram reports a child that cannot start and exits 1", () => {
  const seen = [];
  const proc = Object.assign(new EventEmitter(), { exits: [], exit(code) { this.exits.push(code); } });
  const child = Object.assign(new EventEmitter(), { kill() {} });
  L.passthroughProgram("x.exe", [], { platform: "win32", spawnFn: () => child, proc, onError: (e) => seen.push(e.message) });
  child.emit("error", new Error("ENOENT"));
  assert.deepStrictEqual([seen, proc.exits], [["ENOENT"], [1]]);
});

test("npmCommand runs npm-cli.js with node where it exists, else npm through the shell only on Windows", () => {
  const cases = [
    ["win32", "C:\\node\\node.exe", ["C:\\node\\node_modules\\npm\\bin\\npm-cli.js"], { command: "C:\\node\\node.exe", args: ["C:\\node\\node_modules\\npm\\bin\\npm-cli.js", "install", "-g", "x@1"], shell: false }],
    ["darwin", "/opt/homebrew/bin/node", ["/opt/homebrew/lib/node_modules/npm/bin/npm-cli.js"], { command: "/opt/homebrew/bin/node", args: ["/opt/homebrew/lib/node_modules/npm/bin/npm-cli.js", "install", "-g", "x@1"], shell: false }],
    ["win32", "C:\\volta\\node.exe", [], { command: "npm", args: ["install", "-g", "x@1"], shell: true }],
    ["darwin", "/v/bin/node", [], { command: "npm", args: ["install", "-g", "x@1"], shell: false }],
  ];
  for (const [platform, execPath, present, want] of cases) {
    const exists = (f) => present.includes(f);
    assert.deepStrictEqual(L.npmCommand(["install", "-g", "x@1"], { execPath, platform, exists }), want, `${platform} ${execPath}`);
  }
});

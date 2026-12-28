// SPDX-License-Identifier: Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { agentSkillProblems, pluginProblems, pluginFiles, mcpConfigProblems, proseWords, pngSize, frontmatter, factProblems, packFiles, RULES, rulesFor } = require("../scripts/check.js");

const broken = (line) => RULES.filter(([, re]) => re.test(line)).map(([rule]) => rule);

test("pngSize reads width and height from the IHDR chunk, and null for anything else", () => {
  assert.deepStrictEqual(pngSize(fs.readFileSync(path.join(__dirname, "..", "assets", "blowhorn-logo-512.png"))), { width: 512, height: 512 });
  assert.strictEqual(pngSize(fs.readFileSync(path.join(__dirname, "..", "assets", "blowhorn-logo.svg"))), null);
  assert.strictEqual(pngSize(Buffer.alloc(10)), null);
});

test("frontmatter reads the leading --- block, and null when there is none", () => {
  assert.deepStrictEqual(frontmatter("---\nname: blowhorn\ndescription: \"Use it.\"\n---\n# Body\n"), { name: "blowhorn", description: "Use it." });
  assert.strictEqual(frontmatter("# No frontmatter\n"), null);
});

test("agentSkillProblems flags skill copies in agent skill folders and keeps the product skill", () => {
  const files = [".agents/skills/cut-release/SKILL.md", ".claude/skills/x", ".cursor/skills/y/SKILL.md", ".claude/settings.json", "skills/blowhorn/SKILL.md", "plugins/claude/skills/blowhorn/SKILL.md"];
  assert.deepStrictEqual(agentSkillProblems(files), [".agents/skills/cut-release/SKILL.md", ".claude/skills/x", ".cursor/skills/y/SKILL.md"]);
  assert.deepStrictEqual(agentSkillProblems(["skills/blowhorn/SKILL.md", ".agents/skillset/a"]), []);
});

test("packFiles reads npm pack --json output from npm 10 and 11 (an array) and npm 12 (keyed by name)", () => {
  const files = [{ path: "package.json" }, { path: "LICENSE" }];
  assert.deepStrictEqual(packFiles(JSON.stringify([{ name: "blowhorn-mcp", files }]), "blowhorn-mcp"), ["LICENSE", "package.json"]);
  assert.deepStrictEqual(packFiles(JSON.stringify({ "blowhorn-mcp": { name: "blowhorn-mcp", files } }), "blowhorn-mcp"), ["LICENSE", "package.json"]);
  assert.throws(() => packFiles(JSON.stringify({ other: { files } }), "blowhorn-mcp"), /no files list for blowhorn-mcp/);
  assert.throws(() => packFiles(JSON.stringify([{ name: "blowhorn-mcp" }]), "blowhorn-mcp"), /no files list for blowhorn-mcp/);
});

test("copy rules catch what they forbid and pass plain copy", () => {
  assert.ok(broken(`a ${String.fromCharCode(0x2014)} b`).length);
  assert.ok(broken(`a ${String.fromCharCode(0x2013)} b`).length);
  for (const line of ["Calls https://cloud.blowhorn.ai", "Works on Windows", "See pricing", "Blowhorn is listed on Glama", "Blowhorn is listed on the Copilot Marketplace", "Blowhorn is published in the GitHub Copilot Marketplace"]) {
    assert.ok(broken(line).length, line);
  }
  for (const line of ["Blowhorn runs locally on your Mac over stdio.", "Connect to the hosted server at https://mcp.blowhorn.ai", "Sign in with OAuth", "blowhorn-mcp is published on npm: npx -y blowhorn-mcp", "Published in the MCP Registry as io.github.blowhorn-ai/blowhorn", "runs-on: ubuntu-latest", "copilot plugin marketplace add blowhorn-ai/blowhorn-mcp", "copilot plugin install blowhorn@blowhorn"]) {
    assert.deepStrictEqual(broken(line), [], line);
  }
});

test("hosted/ is exempt only from the Cloud origin hostname rule", () => {
  const brokenIn = (file, line) => rulesFor(file).filter(([, re]) => re.test(line)).map(([rule]) => rule);
  for (const line of ["Calls https://cloud.blowhorn.ai"]) {
    assert.ok(brokenIn("README.md", line).length, line);
    assert.deepStrictEqual(brokenIn("hosted/README.md", line), [], line);
  }
  for (const line of [`a ${String.fromCharCode(0x2014)} b`, "Layer5 Cloud", "Ask Casey", "Works on Linux", "Runs on Windows", "See pricing", "Blowhorn is listed on Glama"]) {
    assert.ok(brokenIn("hosted/src/index.js", line).length, line);
  }
});

test("the launcher core and its tests may name an OS; the launcher, the docs and hosted/ may not claim one", () => {
  const brokenIn = (file, line) => rulesFor(file).filter(([, re]) => re.test(line)).map(([rule]) => rule);
  const claim = "no Windows or Linux support claims: macOS only";
  for (const file of ["lib/launcher-common.js", "test/launcher-common.test.js"]) {
    assert.deepStrictEqual(brokenIn(file, "On Windows a program is <name>.exe"), [], file);
    assert.ok(brokenIn(file, "Ask Casey").length, file);
  }
  for (const file of ["launcher/blowhorn-mcp.js", "README.md", "hosted/src/index.js", "lib/sub/x.js", "lib/notes.md"]) {
    assert.deepStrictEqual(brokenIn(file, "Runs on Windows"), [claim], file);
  }
});

const listing = {
  minimumAppVersion: "1.2.3",
  longDescription: "Requires Blowhorn 1.2.3 or later.",
  urls: { docs: "https://e.test/docs", setup: "https://e.test/setup", privacy: "https://e.test/privacy", terms: "https://e.test/terms", support: "https://e.test/support", download: "https://e.test/download" },
};
const good = {
  "README.md": "https://e.test/setup https://e.test/privacy https://e.test/terms",
  "MAINTAINERS.md": "Blowhorn 1.2.3. https://e.test/support https://e.test/download",
};
good["plugins/claude/README.md"] = "https://e.test/docs https://e.test/setup https://e.test/privacy https://e.test/terms https://e.test/support";
const pkg = { version: "1.0.0", homepage: "https://e.test/docs", repository: { type: "git", url: "git+https://github.com/blowhorn-ai/blowhorn-mcp.git" } };

test("factProblems passes docs that match the listing and names each mismatch", () => {
  assert.deepStrictEqual(factProblems(listing, pkg, (f) => good[f]), []);
  const stale = { ...good, "MAINTAINERS.md": "Blowhorn 9.9.9. https://e.test/support" };
  const problems = factProblems(listing, pkg, (f) => stale[f]);
  assert.strictEqual(problems.length, 2, problems.join("\n"));
  assert.ok(problems.some((p) => p.includes("MAINTAINERS.md") && p.includes("1.2.3")));
  assert.ok(problems.some((p) => p.includes("urls.download")));
  const drifted = { ...good, "plugins/claude/README.md": "https://e.test/docs https://e.test/setup https://e.test/privacy https://e.test/terms" };
  const readmeProblems = factProblems(listing, pkg, (f) => drifted[f]);
  assert.strictEqual(readmeProblems.length, 1, readmeProblems.join("\n"));
  assert.ok(readmeProblems[0].includes("plugins/claude/README.md") && readmeProblems[0].includes("urls.support"));
});

test("factProblems requires package.json's plain version, homepage and repository", () => {
  const readDoc = (f) => good[f];
  assert.deepStrictEqual(factProblems(listing, pkg, readDoc), []);
  const wrong = { version: "1.0.0-rc.1", homepage: "https://e.test/", repository: { type: "git", url: "git+https://github.com/someone/fork.git" } };
  const problems = factProblems(listing, wrong, readDoc);
  assert.strictEqual(problems.length, 3, problems.join("\n"));
  assert.ok(problems.some((p) => p.includes("version") && p.includes("1.0.0-rc.1")));
  assert.ok(problems.some((p) => p.includes("homepage")));
  assert.ok(problems.some((p) => p.includes("repository.url")));
});

/** A minimal PNG header, `size` px square. */
function png(size) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(size, 16);
  buf.writeUInt32BE(size, 20);
  return buf;
}
const file = (p, content = "x", extra = {}) => {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return { path: p, isSymlink: false, mode: 0o644, size: bytes.length, bytes, ...extra };
};
const README = file("README.md", Array.from({ length: 50 }, (_, i) => `word${i}`).join(" "));
const MCP = JSON.stringify({ mcpServers: { blowhorn: { type: "http", url: "https://mcp.blowhorn.ai" } } });
const goodPlugin = () => [file(".claude-plugin/plugin.json", "{}"), file(".claude-plugin/icon.png", png(512)), file(".mcp.json", MCP), file("skills/blowhorn/SKILL.md", "# s"), file("LICENSE", "license"), README];
const withExtra = (...extra) => pluginProblems([...goodPlugin(), ...extra]).join("\n");

test("pluginProblems passes a minimal shippable plugin folder", () => {
  assert.deepStrictEqual(pluginProblems(goodPlugin()), []);
});

test("pluginProblems names each thing a plugin folder must not hold", () => {
  assert.match(withExtra(file("AGENTS.md")), /AGENTS\.md: does not belong/);
  assert.match(withExtra(file("package.json", "{}")), /package\.json: does not belong/);
  assert.match(withExtra(file("skills/link.md", "x", { isSymlink: true, bytes: null })), /link\.md: is a symlink/);
  assert.match(withExtra(file("tool.json", "{}", { mode: 0o755 })), /tool\.json: has an executable bit/);
  assert.match(withExtra(file("archive.zip")), /archive\.zip: type ".zip" is not allowed/);
  assert.match(withExtra(file("bin/run.json", "{}")), /must not be under/);
  assert.match(withExtra(file("notes", "x")), /type "none" is not allowed/);
  assert.match(withExtra(file(".hidden.md")), /hidden files/);
  assert.match(withExtra(file("my file.md")), /names may use only/);
  assert.match(withExtra(file("big.md", Buffer.alloc(256 * 1024))), /big\.md: is 262144 bytes/);
  assert.match(withExtra(file("broken.png", "not a png")), /broken\.png: is not a complete PNG/);
});

test("pluginProblems requires its files, a real README and a square 512 to 2048 px icon", () => {
  assert.match(pluginProblems(goodPlugin().filter((f) => f.path !== "LICENSE")).join("\n"), /LICENSE: missing/);
  assert.match(pluginProblems(goodPlugin().filter((f) => f.path !== ".claude-plugin/plugin.json")).join("\n"), /plugin\.json: missing/);
  assert.match(pluginProblems([...goodPlugin().filter((f) => f.path !== "README.md"), file("README.md", "Too short.")]).join("\n"), /at least 40 words/);
  const fenced = "```\n" + "word ".repeat(100) + "\n```\nshort";
  assert.ok(proseWords(fenced) <= 1);
  assert.match(pluginProblems([...goodPlugin().filter((f) => f.path !== "README.md"), file("README.md", fenced)]).join("\n"), /at least 40 words/);
  const icon = (img) => pluginProblems([...goodPlugin().filter((f) => !f.path.endsWith("icon.png")), file(".claude-plugin/icon.png", img)]).join("\n");
  assert.match(icon(png(256)), /icon must be square/);
  assert.match(icon(png(4096)), /icon must be square/);
  const wide = png(512);
  wide.writeUInt32BE(600, 20);
  assert.match(icon(wide), /512x600/);
  assert.strictEqual(icon(png(2048)), "");
});

test("mcpConfigProblems wants an https remote of an allowed type with no headers, env or local command", () => {
  assert.deepStrictEqual(mcpConfigProblems(MCP), []);
  const server = (s) => JSON.stringify({ mcpServers: { blowhorn: s } });
  assert.match(mcpConfigProblems(server({ type: "http", url: "https://mcp.blowhorn.ai", headers: { Authorization: "x" } })).join(), /must not set "headers"/);
  assert.match(mcpConfigProblems(server({ type: "http", url: "https://mcp.blowhorn.ai", env: {} })).join(), /"env"/);
  assert.match(mcpConfigProblems(server({ command: "npx", args: ["x"] })).join(), /"command"/);
  assert.match(mcpConfigProblems(server({ type: "http", url: "http://mcp.blowhorn.ai" })).join(), /url must be https/);
  assert.match(mcpConfigProblems(server({ type: "stdio", url: "https://x.test" })).join(), /type must be one of/);
  assert.match(mcpConfigProblems("{").join(), /\.mcp\.json:/);
  assert.match(pluginProblems([...goodPlugin().filter((f) => f.path !== ".mcp.json"), file(".mcp.json", server({ type: "http", url: "https://x.test", headers: {} }))]).join(), /must not set "headers"/);
});

test("the real plugins/claude folder is shippable", () => {
  assert.deepStrictEqual(pluginProblems(pluginFiles()), []);
});

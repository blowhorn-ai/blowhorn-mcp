#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
"use strict";
/*
 * The repo's own checks, one per subcommand, each run by `make check`:
 *
 *   drift  every generated file, and every generated hosted-tools region of the docs, equals what
 *          scripts/generate.js writes now
 *   copy   the copy rules hold in every tracked text file
 *   skill  every skills/<name>/SKILL.md has valid frontmatter
 *   facts  MAINTAINERS.md names Blowhorn <minimumAppVersion> and the docs carry listing.json's urls;
 *          package.json's version, homepage and repository agree with them; the hand-written copy
 *          around the generated hosted-tools regions (and listing.json's longDescription) states no
 *          tool count and names no tool or scope hosted/schemas/hosted-mcp-tools.json does not serve
 *   logo   listing.json's logo.png is a 512x512 PNG
 *   plugin plugins/claude/ holds only what the Claude plugin ships (the plugin directory reads that
 *          folder alone): required files, regular files, allowed types and sizes, a square icon
 *   pack   the npm tarball holds exactly the launcher's files
 *   agents no skill is committed under .agents/skills, .claude/skills or .cursor/skills: fleet skills
 *          load from koopverse/firstmate (skills/ and plugins/ hold the product skill, which stays)
 *
 * Every generated file and byte copy is compared as bytes, so the plugin folder's PNG is held too.
 *
 * The copy rules are written out below, and test/check.test.js feeds them
 * the phrases they forbid, so those two files are only held to the dash
 * rules; every other tracked file is held to all of them.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, execSync } = require("node:child_process");
const generate = require("./generate.js");
const toolsDocs = require("./tools-docs.js");

const ROOT = path.join(__dirname, "..");
// "/"-separated like the git ls-files paths rulesFor() is given, on every OS.
const RULE_FILES = [path.relative(ROOT, __filename).split(path.sep).join("/"), "test/check.test.js"];

function fail(lines) {
  process.stderr.write(`${[].concat(lines).join("\n")}\n`);
  process.exit(1);
}

function drift() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "blowhorn-mcp-generate-"));
  let problem;
  try {
    const stale = [];
    let written;
    try {
      written = generate.write(tmp);
    } catch (err) {
      problem = ["Generated files cannot be written:", err.message];
      return;
    }
    for (const file of written) {
      const want = fs.readFileSync(path.join(tmp, file));
      const have = fs.existsSync(path.join(ROOT, file)) ? fs.readFileSync(path.join(ROOT, file)) : null;
      if (have === null) stale.push(`  ${file}: missing`);
      else if (!have.equals(want)) stale.push(`  ${file}: ${file in toolsDocs.DOC_REGIONS ? `a generated hosted-tools region differs from what scripts/generate.js writes from ${toolsDocs.CONTRACT_FILE}` : "differs from what scripts/generate.js writes"}`);
    }
    if (stale.length) {
      problem = [`Generated files are out of date with listing/listing.json, package.json and ${toolsDocs.CONTRACT_FILE}:`, ...stale, "Run `make generate` and commit the result. Never hand-edit a generated file or a generated region."];
      return;
    }
    process.stdout.write(`ok generated files match listing/listing.json, package.json and ${toolsDocs.CONTRACT_FILE}\n`);
  } finally {
    // fail() exits the process, so it runs only after the scratch tree is gone.
    fs.rmSync(tmp, { recursive: true, force: true });
    if (problem) fail(problem);
  }
}

/** [rule, RegExp] pairs every tracked text file is held to. */
const RULES = [
  ["no em dash (U+2014); use a hyphen", /\u2014/],
  ["no en dash (U+2013); use a hyphen", /\u2013/],
  ["never \"Layer5 Cloud\"", /Layer5 Cloud/i],
  ["no persona names", /\b(Alex|Casey|Riley|Jordan|Sam)\b/],
  ["no cloud.blowhorn.ai: the server runs locally", /cloud\.blowhorn\.ai/i],
  ["no Windows or Linux support claims: macOS only", /\b(Windows|Linux)\b/],
  ["no pricing", /\b(pricing|price[sd]?|per month|free trial|subscription)\b/i],
  ["no claims of existing marketplace listings", /\b(available|listed|published|find (us|it|Blowhorn)) (on|in) (the )?(Glama|Smithery|PulseMCP|mcp\.so|Cline (MCP )?Marketplace|Cursor (Plugin )?(Marketplace|Directory)|Gemini (CLI )?Extensions? Gallery|GitHub Copilot (Plugin )?(Marketplace|Directory)|Copilot (Plugin )?(Marketplace|Directory))\b/i],
];

/**
 * hosted/ is the one place that describes the gateway, a Cloud-facing
 * service, so it is exempt from the rule that forbids naming Cloud's origin
 * hostname. Every other rule still holds there, macOS only included:
 * hosted/ docs may not claim the local server runs on Windows or Linux.
 */
const LOCAL_ONLY_RULES = [
  "no cloud.blowhorn.ai: the server runs locally",
];

/**
 * The launcher core and its tests handle each OS by name (blowhorn-ai/blowhorn#4703:
 * the blowhorn-axi launcher that shares the core runs on Windows). Naming a platform
 * in code is not a support claim, so that one rule is lifted there; the README,
 * the listings, the skill and the launcher's messages are still held to it.
 */
const PLATFORM_CODE = /^(lib|test)\/[^/]+\.js$/;
const PLATFORM_CLAIM_RULE = "no Windows or Linux support claims: macOS only";

/** The RULES `file` is held to. */
function rulesFor(file) {
  if (RULE_FILES.includes(file)) return RULES.slice(0, 2);
  if (file.startsWith("hosted/")) return RULES.filter(([rule]) => !LOCAL_ONLY_RULES.includes(rule));
  if (PLATFORM_CODE.test(file)) return RULES.filter(([rule]) => rule !== PLATFORM_CLAIM_RULE);
  return RULES;
}

/** Tracked and untracked-but-not-ignored paths (under `dir` when given), relative to the repo root. */
function repoFiles(dir) {
  const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z", ...(dir ? ["--", dir] : [])], { cwd: ROOT, encoding: "utf8" });
  return out.split("\0").filter(Boolean);
}

/** Tracked and untracked-but-not-ignored text files, minus the exempt ones (a LICENSE anywhere, vendored schemas, lock files). */
function textFiles() {
  return repoFiles()
    .filter((f) => path.basename(f) !== "LICENSE" && !f.startsWith("schemas/vendor/") && !f.startsWith("hosted/schemas/vendor/") && path.basename(f) !== "package-lock.json")
    .filter((f) => fs.existsSync(path.join(ROOT, f)))
    .filter((f) => !fs.readFileSync(path.join(ROOT, f)).includes(0));
}

function copy() {
  const problems = [];
  for (const file of textFiles()) {
    const lines = fs.readFileSync(path.join(ROOT, file), "utf8").split("\n");
    const rules = rulesFor(file);
    lines.forEach((line, i) => {
      for (const [rule, re] of rules) {
        const m = line.match(re);
        if (m) problems.push(`  ${file}:${i + 1}: ${rule}: "${m[0]}"`);
      }
    });
  }
  if (problems.length) fail(["Copy rules broken:", ...problems]);
  process.stdout.write("ok copy rules\n");
}

/** The `key: value` pairs of a SKILL.md's leading `---` block, or null when there is none. */
function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) fields[kv[1]] = kv[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return fields;
}

function skill() {
  const dir = path.join(ROOT, "skills");
  const problems = [];
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory()) : [];
  if (!names.length) problems.push("  skills/: no skill folders");
  for (const name of names) {
    const file = path.join("skills", name, "SKILL.md");
    if (!fs.existsSync(path.join(ROOT, file))) {
      problems.push(`  ${file}: missing`);
      continue;
    }
    const fm = frontmatter(fs.readFileSync(path.join(ROOT, file), "utf8"));
    if (!fm) {
      problems.push(`  ${file}: no --- frontmatter block at the top`);
      continue;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fm.name || "")) problems.push(`  ${file}: name "${fm.name || ""}" is not lowercase kebab-case`);
    if (fm.name !== name) problems.push(`  ${file}: name "${fm.name || ""}" does not match its folder "${name}"`);
    if (!fm.description) problems.push(`  ${file}: description is missing`);
    else if (fm.description.length > 1024) problems.push(`  ${file}: description is ${fm.description.length} characters; the limit is 1024`);
  }
  if (problems.length) fail(["Skill frontmatter invalid:", ...problems]);
  process.stdout.write(`ok skills: ${names.join(", ")}\n`);
}

/** Files that must name `Blowhorn <minimumAppVersion>`, and files one of which must carry each URL. */
const VERSION_DOCS = ["MAINTAINERS.md"];
const URL_DOCS = ["README.md", "MAINTAINERS.md"];
const DOC_URLS = ["setup", "privacy", "terms", "support", "download"];
const PLUGIN_README = "plugins/claude/README.md";
const PLUGIN_README_URLS = ["docs", "setup", "privacy", "terms", "support"];
const REPOSITORY = "https://github.com/blowhorn-ai/blowhorn-mcp";

/**
 * Problem strings for `listing` and `pkg` (package.json) against the docs, read by
 * `readDoc(file)`; [] when they agree. urls are copy maintainers paste into
 * marketplace forms, so they must appear in the docs. The launcher's minimum
 * app version is named in MAINTAINERS.md. The version is plain X.Y.Z, never a
 * prerelease, so a publish can never make one npm's `latest`.
 */
function factProblems(listing, pkg, readDoc) {
  const problems = [];
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) problems.push(`  package.json: version "${pkg.version}" is not plain X.Y.Z`);
  if (pkg.homepage !== listing.urls.docs) problems.push(`  package.json: homepage "${pkg.homepage}" is not urls.docs ${listing.urls.docs}`);
  const repo = pkg.repository && generate.repoUrl(pkg);
  if (repo !== REPOSITORY) problems.push(`  package.json: repository.url points at "${repo}", not ${REPOSITORY}`);
  const want = `Blowhorn ${listing.minimumAppVersion}`;
  for (const file of VERSION_DOCS) {
    if (!readDoc(file).includes(want)) problems.push(`  ${file}: does not mention "${want}" (minimumAppVersion in listing/listing.json)`);
  }
  const docs = URL_DOCS.map(readDoc);
  for (const key of DOC_URLS) {
    const url = listing.urls[key];
    if (!docs.some((text) => text.includes(url))) problems.push(`  urls.${key} ${url}: in neither ${URL_DOCS.join(" nor ")}`);
  }
  const pluginReadme = readDoc(PLUGIN_README);
  for (const key of PLUGIN_README_URLS) {
    if (!pluginReadme.includes(listing.urls[key])) problems.push(`  ${PLUGIN_README}: does not carry urls.${key} ${listing.urls[key]}`);
  }
  return problems;
}

/**
 * Problem strings for the hand-written tool copy: every doc with generated hosted-tools regions
 * (outside them) and listing.json's longDescription, which marketplace forms take as written.
 */
function toolCopyProblems(listing, contract, readDoc) {
  const problems = [];
  for (const file of Object.keys(toolsDocs.DOC_REGIONS)) problems.push(...toolsDocs.handCopyProblems(file, readDoc(file), contract));
  problems.push(...toolsDocs.handCopyProblems("listing/listing.json longDescription", listing.longDescription, contract));
  return problems;
}

function facts() {
  const { listing, pkg } = generate.readSources();
  const readDoc = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
  const problems = factProblems(listing, pkg, readDoc);
  if (problems.length) fail(["The docs and package.json disagree with listing/listing.json:", ...problems]);
  const tools = toolCopyProblems(listing, toolsDocs.readContract(), readDoc);
  if (tools.length) fail([`Hand-written copy disagrees with ${toolsDocs.CONTRACT_FILE}:`, ...tools, "Tool counts and tool tables live only in the generated hosted-tools regions: edit the contract and run `make generate`."]);
  process.stdout.write("ok docs and package.json match listing/listing.json's minimumAppVersion and urls\n");
  process.stdout.write(`ok hand-written tool copy states no count and names only tools and scopes ${toolsDocs.CONTRACT_FILE} serves\n`);
}

/** { width, height } from a PNG's signature and IHDR chunk, or null when `buf` is not a PNG. */
function pngSize(buf) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(signature) || buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function logo() {
  const file = generate.readSources().listing.logo.png;
  const size = pngSize(fs.readFileSync(path.join(ROOT, file)));
  if (!size) fail(`${file}: not a PNG`);
  if (size.width !== 512 || size.height !== 512) fail(`${file}: ${size.width}x${size.height}, want 512x512`);
  process.stdout.write(`ok ${file} is a 512x512 PNG\n`);
}

const PLUGIN_DIR = generate.PLUGIN_DIR;
const PLUGIN_REQUIRED = [".claude-plugin/plugin.json", "README.md", "LICENSE"];
const PLUGIN_EXTENSIONS = [".json", ".md", ".png"];
const PLUGIN_BANNED_NAMES = ["package.json", "package-lock.json", "AGENTS.md", "CLAUDE.md", "CLAUDE.local.md", ".npmrc", ".DS_Store", "Thumbs.db", "desktop.ini"];
const PLUGIN_BANNED_DIRS = ["bin", "scripts", "hooks"];
const PLUGIN_HIDDEN = [".claude-plugin", ".mcp.json"];
const PLUGIN_NAME = /^[A-Za-z0-9._-]+$/;
const PLUGIN_MAX_FILES = 512;
const PLUGIN_MAX_BYTES = 256 * 1024;
const PLUGIN_README_WORDS = 40;
const PLUGIN_ICON = ".claude-plugin/icon.png";
const PLUGIN_ICON_PX = [512, 2048];
const MCP_TYPES = ["http", "sse", "ws"];

/** Words in `markdown` outside ``` fences. */
function proseWords(markdown) {
  return markdown.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").split(/\s+/).filter(Boolean).length;
}

/** Problems with one .mcp.json's text: https remote servers of an allowed type, nothing local, no credentials. */
function mcpConfigProblems(text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (err) {
    return [`.mcp.json: ${err.message}`];
  }
  const problems = [];
  for (const [name, server] of Object.entries((doc && doc.mcpServers) || {})) {
    if (!MCP_TYPES.includes(server.type)) problems.push(`.mcp.json: server "${name}" type must be one of ${MCP_TYPES.join(", ")}`);
    if (typeof server.url !== "string" || !server.url.startsWith("https://")) problems.push(`.mcp.json: server "${name}" url must be https`);
    for (const key of ["headers", "env", "command", "args"]) {
      if (key in server) problems.push(`.mcp.json: server "${name}" must not set "${key}"`);
    }
  }
  return problems;
}

/**
 * Problem strings for the plugin folder's `files`, a list of
 * { path (relative to the folder, "/" separated), isSymlink, mode, size, bytes }; [] when it is shippable.
 * The Claude plugin directory reads only that folder, so it holds exactly what the plugin ships.
 */
function pluginProblems(files) {
  const problems = [];
  const have = new Set(files.map((f) => f.path));
  for (const required of PLUGIN_REQUIRED) if (!have.has(required)) problems.push(`  ${required}: missing`);
  if (files.length > PLUGIN_MAX_FILES) problems.push(`  ${files.length} files; the limit is ${PLUGIN_MAX_FILES}`);
  for (const f of files) {
    const parts = f.path.split("/");
    const base = parts[parts.length - 1];
    const bad = (why) => problems.push(`  ${f.path}: ${why}`);
    if (f.isSymlink) {
      bad("is a symlink; the directory bans them, copy the file instead (scripts/generate.js copies())");
      continue;
    }
    if (parts.some((p) => !PLUGIN_NAME.test(p))) bad("names may use only letters, digits, dot, hyphen and underscore");
    if (parts.slice(0, -1).some((p) => PLUGIN_BANNED_DIRS.includes(p))) bad(`must not be under ${PLUGIN_BANNED_DIRS.join("/, ")}/`);
    if (PLUGIN_BANNED_NAMES.includes(base)) bad("does not belong in a plugin folder");
    if (parts.some((p, i) => p.startsWith(".") && !(i === 0 && PLUGIN_HIDDEN.includes(p)))) bad("hidden files are allowed only as .claude-plugin/ and .mcp.json");
    const ext = path.posix.extname(f.path);
    if (!PLUGIN_EXTENSIONS.includes(ext) && f.path !== "LICENSE") bad(`type "${ext || "none"}" is not allowed (${PLUGIN_EXTENSIONS.join(" ")} and LICENSE)`);
    if (f.mode & 0o111) bad("has an executable bit");
    if (ext !== ".png" && f.size >= PLUGIN_MAX_BYTES) bad(`is ${f.size} bytes; the limit is under ${PLUGIN_MAX_BYTES}`);
    if (ext === ".png") {
      const size = pngSize(f.bytes);
      if (!size) bad("is not a complete PNG");
      else if (f.path === PLUGIN_ICON && (size.width !== size.height || size.width < PLUGIN_ICON_PX[0] || size.width > PLUGIN_ICON_PX[1])) bad(`is ${size.width}x${size.height}; the icon must be square, ${PLUGIN_ICON_PX.join(" to ")} px`);
    }
    if (f.path === "README.md" && proseWords(f.bytes.toString("utf8")) < PLUGIN_README_WORDS) bad(`needs at least ${PLUGIN_README_WORDS} words outside code blocks`);
    if (f.path === ".mcp.json") for (const p of mcpConfigProblems(f.bytes.toString("utf8"))) problems.push(`  ${p}`);
  }
  return problems;
}

/** The plugin folder's tracked and untracked-not-ignored files, read for pluginProblems. */
function pluginFiles(dir = PLUGIN_DIR) {
  return repoFiles(dir)
    .filter((f) => fs.lstatSync(path.join(ROOT, f), { throwIfNoEntry: false }))
    .map((f) => {
      const st = fs.lstatSync(path.join(ROOT, f));
      return { path: path.posix.relative(dir, f), isSymlink: st.isSymbolicLink(), mode: st.mode & 0o777, size: st.size, bytes: st.isFile() ? fs.readFileSync(path.join(ROOT, f)) : null };
    });
}

function plugin() {
  const files = pluginFiles();
  const problems = pluginProblems(files);
  if (problems.length) fail([`${PLUGIN_DIR}/ cannot be submitted to the Claude plugin directory:`, ...problems]);
  process.stdout.write(`ok ${PLUGIN_DIR}/ holds ${files.length} files, all shippable\n`);
}

const TARBALL = ["LICENSE", "README.md", "launcher/blowhorn-mcp.js", "lib/EngineRecord.schema.json", "lib/launcher-common.js", "package.json"];

// The file paths in `npm pack --dry-run --json` output for package `name`.
// npm 10 and 11 print an array of packs; npm 12 prints an object keyed by
// package name. Throws on any other shape rather than guessing.
function packFiles(out, name) {
  const parsed = JSON.parse(out);
  const entry = Array.isArray(parsed) ? parsed.find((p) => p && p.name === name) : parsed && parsed[name];
  if (!entry || !Array.isArray(entry.files)) throw new Error(`npm pack --json: no files list for ${name} in its output`);
  return entry.files.map((f) => f.path).sort();
}

function pack() {
  // Through a shell: on Windows npm is npm.cmd, which Node runs only from a shell.
  const out = execSync("npm pack --dry-run --json --ignore-scripts", { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const name = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).name;
  let files;
  try {
    files = packFiles(out, name);
  } catch (e) {
    fail(e.message);
  }
  const extra = files.filter((f) => !TARBALL.includes(f));
  const missing = TARBALL.filter((f) => !files.includes(f));
  if (extra.length || missing.length) {
    fail([
      "npm pack would publish the wrong files:",
      ...extra.map((f) => `  unexpected: ${f}`),
      ...missing.map((f) => `  missing: ${f}`),
      'Fix "files" in package.json.',
    ]);
  }
  process.stdout.write(`ok npm tarball: ${files.join(", ")}\n`);
}

const AGENT_SKILL_DIRS = [".agents/skills", ".claude/skills", ".cursor/skills"];

// Fleet skills have one canonical copy, in koopverse/firstmate fleet/skills/, linked into
// ~/.agents/skills on every fleet machine. A copy committed here drifts from it, so every path
// under an agent skill folder is a problem. The product skill in skills/ and plugins/ is not one.
function agentSkillProblems(files) {
  return files.filter((f) => AGENT_SKILL_DIRS.some((d) => f === d || f.startsWith(d + "/")));
}

function agents() {
  const problems = agentSkillProblems(repoFiles());
  if (problems.length) {
    fail(["Skills committed here instead of loaded from koopverse/firstmate fleet/skills/:", ...problems.map((f) => "  " + f), "Keep the one copy in koopverse/firstmate and delete these."]);
  }
  process.stdout.write("ok no agent skill copies under " + AGENT_SKILL_DIRS.join(", ") + "\n");
}

const CHECKS = { drift, copy, skill, facts, logo, plugin, pack, agents };

module.exports = { agentSkillProblems, pluginProblems, mcpConfigProblems, proseWords, pngSize, frontmatter, factProblems, toolCopyProblems, pluginFiles, packFiles, RULES, rulesFor };

if (require.main === module) {
  const names = process.argv.slice(2);
  if (!names.length || names.some((n) => !CHECKS[n])) fail(`usage: check.js ${Object.keys(CHECKS).join("|")} ...`);
  for (const n of names) CHECKS[n]();
}

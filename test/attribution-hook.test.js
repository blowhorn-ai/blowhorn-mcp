// SPDX-License-Identifier: Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const HOOK = path.join(__dirname, "..", ".claude", "hooks", "no-ai-attribution.sh");
const hasJq = spawnSync("jq", ["--version"], { encoding: "utf8" }).status === 0;

// The hook guards git and GitHub text only: file contents and plain vendor
// links are allowed, attribution in a commit, pull request, issue or comment
// is denied. These cases run the hook itself, the way Claude Code does.
const TRAILER = "Co-Authored-By: Claude <noreply@anthropic.com>";
const FOOTER = "Generated with [Claude Code](https://claude.ai/code/session/abc123)";

function decision(toolName, toolInput, cwd) {
  const payload = { tool_name: toolName, tool_input: toolInput };
  if (cwd) payload.cwd = cwd;
  const run = spawnSync("bash", [HOOK], { input: JSON.stringify(payload), encoding: "utf8" });
  assert.strictEqual(run.status, 0, run.stderr);
  return run.stdout.includes('"permissionDecision": "deny"') || run.stdout.includes('"permissionDecision":"deny"')
    ? "deny"
    : "allow";
}

const DENIED = [
  ["commit message trailer", "Bash", { command: `git commit -m "fix the thing\n\n${TRAILER}"` }],
  ["commit footer behind a global option", "Bash", { command: `git -C /tmp/repo commit -m "${FOOTER}"` }],
  ["tag message footer", "Bash", { command: `git tag -a v1.0.0 -m "${FOOTER}"` }],
  ["pull request body footer", "Bash", { command: `gh pr create --title fix --body "${FOOTER}"` }],
  ["issue comment trailer behind -R", "Bash", { command: `gh -R blowhorn-ai/blowhorn-mcp issue comment 1 --body "${TRAILER}"` }],
  ["gh api field footer", "Bash", { command: `gh api repos/o/r/issues -f title=fix -f body="${FOOTER}"` }],
  ["session link in a review", "Bash", { command: 'gh pr review 1 --comment --body "see https://claude.ai/share/abc123"' }],
  ["MCP pull request body footer", "mcp__github__create_pull_request", { title: "fix", body: FOOTER }],
  ["MCP commit message trailer", "mcp__github__push_files", { message: `docs\n\n${TRAILER}`, files: [{ path: "a.md", content: "hi" }] }],
];

const ALLOWED = [
  ["plain vendor link in a pull request body", "Bash", { command: 'gh pr create --title fix --body "docs: https://anthropic.com/news"' }],
  ["vendor link written to a file", "Bash", { command: 'echo "see https://claude.ai/docs" > page.md' }],
  ["searching for the vendor domain", "Bash", { command: 'gh pr list --search "claude.ai"' }],
  ["reading history that mentions attribution", "Bash", { command: 'git log --grep="Generated with Claude"' }],
  ["file edit carrying a footer", "Write", { content: FOOTER }],
  ["MCP file content carrying a footer", "mcp__github__push_files", { message: "docs update", files: [{ path: "a.md", content: FOOTER }] }],
  ["ordinary status command", "Bash", { command: "git status" }],
];

test("attribution hook denies attribution in git and GitHub text", (t) => {
  if (!hasJq) return t.skip("jq is not installed; the hook itself refuses to run without it");
  for (const [label, tool, input] of DENIED) assert.strictEqual(decision(tool, input), "deny", label);
});

test("attribution hook allows file contents and plain vendor links", (t) => {
  if (!hasJq) return t.skip("jq is not installed; the hook itself refuses to run without it");
  for (const [label, tool, input] of ALLOWED) assert.strictEqual(decision(tool, input), "allow", label);
});

test("attribution hook reads message and body files the command references", (t) => {
  if (!hasJq) return t.skip("jq is not installed; the hook itself refuses to run without it");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "attribution-hook-"));
  try {
    fs.writeFileSync(path.join(dir, "footer.md"), FOOTER);
    fs.writeFileSync(path.join(dir, "link.md"), "plain https://claude.ai/docs link");
    assert.strictEqual(decision("Bash", { command: "gh pr create --body-file footer.md" }, dir), "deny");
    assert.strictEqual(decision("Bash", { command: "git commit -F footer.md" }, dir), "deny");
    assert.strictEqual(decision("Bash", { command: "gh api repos/o/r/pulls --input footer.md" }, dir), "deny");
    assert.strictEqual(decision("Bash", { command: "gh api repos/o/r/issues/1/comments -F body=@footer.md" }, dir), "deny");
    assert.strictEqual(decision("Bash", { command: "gh pr create --body-file link.md" }, dir), "allow");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

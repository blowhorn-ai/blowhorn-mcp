// SPDX-License-Identifier: Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { BEGIN, END, DOC_REGIONS, handCopy, handCopyProblems, readContract, renderDoc, renderDocs, words } = require("../scripts/tools-docs.js");
const { toolCopyProblems } = require("../scripts/check.js");
const { validateDoc } = require("../scripts/validate.js");

const ROOT = path.join(__dirname, "..");
const CONTRACT = readContract();
const LISTING = require("../listing/listing.json");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const region = (name) => `${BEGIN(name)}\nstale\n${END(name)}`;

/** The contract as Cloud would grow it: a schedule write with its own scope, at a new floor. */
function grown() {
  const c = JSON.parse(JSON.stringify(CONTRACT));
  c.operations.push({ name: "createSchedule", access: "write", scope: "schedule:write", served: true, summary: "Creates a schedule." });
  const top = c.floors.at(-1);
  c.floors.push({ name: "schedules", production: "1.0.420", required: [...top.required, "createSchedule"], optional: [] });
  return c;
}

/** Every generated region's body in `text`, by region name. */
function bodies(text) {
  return Object.fromEntries([...text.matchAll(/<!-- BEGIN GENERATED hosted-tools:([a-z-]+):[^>]*-->\n([\s\S]*?)\n<!-- END GENERATED hosted-tools:\1 -->/g)].map((m) => [m[1], m[2]]));
}

test("the contract validates against its machine schema, and the schema refuses a read with no scope", () => {
  assert.deepStrictEqual(validateDoc(CONTRACT, "hosted/schemas/hosted-mcp-tools.json"), []);
  const c = JSON.parse(JSON.stringify(CONTRACT));
  delete c.operations[0].scope;
  assert.match(validateDoc(c, "hosted/schemas/hosted-mcp-tools.json").join("\n"), /operations\/0: must have required property 'scope'/);
});

test("every doc carries its regions once, rendered from the contract, and rendering twice changes nothing", () => {
  const docs = renderDocs();
  assert.deepStrictEqual(Object.keys(docs).sort(), Object.keys(DOC_REGIONS).sort());
  for (const [file, text] of Object.entries(docs)) {
    assert.deepStrictEqual(Object.keys(bodies(text)), DOC_REGIONS[file], file);
    assert.strictEqual(renderDoc(file, text, CONTRACT), text, file);
  }
  const served = CONTRACT.floors.at(-1).required;
  const table = bodies(docs["README.md"]).table.split("\n").slice(2);
  assert.deepStrictEqual(table.map((row) => row.split(" | ")[0].replace(/^\| `|`$/g, "")), served);
  for (const op of CONTRACT.operations.filter((o) => served.includes(o.name))) {
    assert.ok(table.includes(`| \`${op.name}\` | ${op.access === "read" ? "Read" : "Write"} | \`${op.scope}\` | ${op.summary} |`), op.name);
  }
  assert.match(bodies(docs["README.md"]).summary, new RegExp(`^At Cloud ${CONTRACT.floors.at(-1).production.replace(/\./g, "\\.")} and later the hosted server lists ${served.length} tools\\.`));
});

test("a new tool with a new scope at a new floor updates every table and count from the contract alone", () => {
  const c = grown();
  const docs = Object.fromEntries(Object.keys(DOC_REGIONS).map((file) => [file, bodies(renderDoc(file, read(file), c))]));
  const summary = docs["README.md"].summary;
  // The counts come from the grown contract, so this test does not change when Cloud adds a tool to the real one.
  const served = c.floors.at(-1).required.map((name) => c.operations.find((o) => o.name === name));
  const reads = served.filter((o) => o.access === "read").length;
  const writes = served.length - reads;
  const Word = (n) => words(n)[0].toUpperCase() + words(n).slice(1);
  assert.match(summary, new RegExp(`^At Cloud 1\\.0\\.420 and later the hosted server lists ${served.length} tools\\. ${Word(reads)} read: `));
  assert.match(summary, new RegExp(`${Word(writes)} write: `));
  assert.match(summary, /write: `insertContentItem`, `updateContentItem`, `createMediaAsset` and `completeMediaAsset` need the `content:write` scope; `createSchedule` needs the `schedule:write` scope\./);
  assert.strictEqual(docs["llms-install.md"].summary, summary.replace("](#tools)", "](https://github.com/blowhorn-ai/blowhorn-mcp#tools)"));
  assert.match(docs["README.md"].table, /\n\| `createSchedule` \| Write \| `schedule:write` \| Creates a schedule\. \|$/);
  assert.match(docs["skills/blowhorn/SKILL.md"].skill, new RegExp(`^The hosted server lists ${served.length} tools: ${words(reads)} read and ${words(writes)} write\\.\\n\\n\\| Tool \\|`));
  assert.match(docs["hosted/README.md"].floors, new RegExp(`\\n\\| schedules \\| 1\\.0\\.420 \\| ${served.length} \\| \`createSchedule\` \\|$`));
  // The hand-written copy needs no edit: it states no count and names no tool the contract drops.
  assert.deepStrictEqual(toolCopyProblems(LISTING, c, read), []);
});

test("rendering refuses a doc whose regions are missing, repeated, unknown or unpaired", () => {
  const file = "llms-install.md";
  assert.throws(() => renderDoc(file, "no regions\n", CONTRACT), /llms-install\.md: the generated region hosted-tools:summary appears 0 times, not once/);
  assert.throws(() => renderDoc(file, `${region("summary")}\n${region("summary")}\n`, CONTRACT), /appears 2 times/);
  assert.throws(() => renderDoc(file, `${region("summary")}\n${region("table")}\n`, CONTRACT), /hosted-tools:table is not a region this file carries/);
  assert.throws(() => renderDoc(file, `${region("summary")}\n${BEGIN("summary")}\n`, CONTRACT), /marker has no partner/);
});

test("hand-written copy may not state a tool count, and only names tools and scopes the contract serves", () => {
  const problems = (text, file = "README.md") => handCopyProblems(file, text, CONTRACT).join("\n");
  for (const line of ["The hosted server lists 14 tools.", "Ten read: `getEvents`.", "Four write, and need a scope.", "It exposes ten read tools.", "Two write tools save content.", "the seven reads and the two content writes", "The five media tools are these.", "| U6 | nine tools |", "Ten read your profiles.", "It lists twenty-one tools."]) {
    assert.match(problems(line), /states a tool count/, line);
  }
  for (const line of ["60 tool calls per 60 s", "and one read `tools/call` succeeds", "Read with those tools.", "A token signed in with `openid offline_access` alone", "Images up to 20 MiB, at most 20 distinct `ready` assets", "Tools that write need a scope.", "no one reads it", "60 reads per minute", "sends two tools/call requests", "One write-up covers it", "two write scopes", "`getConnections` and `insertContentItem` need `content:write`."]) {
    assert.strictEqual(problems(line), "", line);
  }
  assert.match(problems("Call `deleteContentItem` to remove it."), /README\.md:1: names deleteContentItem, which no Cloud version in hosted\/schemas\/hosted-mcp-tools\.json serves/);
  assert.match(problems("Call getUser."), /names getUser/);
  assert.strictEqual(problems("Call getUser.", "hosted/README.md"), "", "the contract's own doc may name a contract-only operation");
  assert.strictEqual(problems("`updateMediaAsset` is not a hosted tool."), "");
  assert.match(problems("needs `content:delete` or `billing:write`"), /names scope billing:write, which no operation/);
  // A count inside a generated region is the generator's, and line numbers still point at the file.
  const text = `intro\n${BEGIN("summary")}\nlists 14 tools\n${END("summary")}\nIt lists 14 tools.\n`;
  assert.strictEqual(handCopy(text).split("\n").length, text.split("\n").length);
  assert.deepStrictEqual(handCopyProblems("README.md", text, CONTRACT), ['  README.md:5: states a tool count ("14 tools"); counts live only in the generated hosted-tools regions']);
});

test("make generate into a scratch tree writes the docs as they are, so a hand edit inside a region is drift", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "blowhorn-tools-docs-"));
  try {
    const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "generate.js"), "--out", out], { encoding: "utf8" });
    assert.strictEqual(r.status, 0, r.stderr);
    for (const file of Object.keys(DOC_REGIONS)) assert.strictEqual(fs.readFileSync(path.join(out, file), "utf8"), read(file), `${file} is out of date: run make generate`);
    const edited = read("README.md").replace(/lists \d+ tools/, "lists 99 tools");
    assert.notStrictEqual(renderDoc("README.md", edited, CONTRACT), edited);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

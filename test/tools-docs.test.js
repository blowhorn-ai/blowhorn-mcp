// SPDX-License-Identifier: Apache-2.0
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { BEGIN, END, DOC_REGIONS, arrivingTools, handCopy, handCopyProblems, liveFloor, nextFloor, readContract, renderDoc, renderDocs, servedTools, words } = require("../scripts/tools-docs.js");
const { toolCopyProblems } = require("../scripts/check.js");
const { validateDoc } = require("../scripts/validate.js");
const { scratchFolders } = require("./support/scratch.js");

const ROOT = path.join(__dirname, "..");
const CONTRACT = readContract();
const LISTING = require("../listing/listing.json");
const scratch = scratchFolders("blowhorn-tools-docs-");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const region = (name) => `${BEGIN(name)}\nstale\n${END(name)}`;

/** A deep copy of the real contract. */
const copy = () => JSON.parse(JSON.stringify(CONTRACT));

/**
 * The contract as Cloud would grow it: a campaign write with its own scope, at a new floor. `released`
 * false makes the new floor the next release's; otherwise every floor, the new one included, is live.
 */
function grown({ released = true } = {}) {
  const c = copy();
  c.operations.push({ name: "createCampaign", access: "write", scope: "campaigns:write", served: true, sensitive: false, planGated: true, summary: "Creates a campaign." });
  for (const f of c.floors) delete f.released;
  const top = c.floors.at(-1);
  c.floors.push({ name: "campaigns", production: "1.0.420", ...(released ? {} : { released: false }), required: [...top.required, "createCampaign"], optional: [] });
  return c;
}

/** The tool names of a generated table (the first table in `body` unless `index` says otherwise). */
function tableNames(body, index = 0) {
  const tables = body.split("\n\n").filter((part) => part.startsWith("| Tool |"));
  return tables[index].split("\n").slice(2).map((row) => row.split(" | ")[0].replace(/^\| `|`$/g, ""));
}

/** The row a table prints for `op`. */
const row = (op) => `| \`${op.name}\` | ${op.access === "read" ? "Read" : op.sensitive ? "Sensitive write" : "Write"} | \`${op.scope}\` | ${op.planGated ? "Yes" : "No"} | ${op.summary} |`;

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
  // Available is the highest released floor; the tools of a floor marked released: false are a second table.
  const live = liveFloor(CONTRACT);
  const served = servedTools(CONTRACT).map((o) => o.name);
  assert.deepStrictEqual([...served].sort(), [...live.required, ...live.optional].sort());
  const table = bodies(docs["README.md"]).table;
  assert.deepStrictEqual(tableNames(table), served);
  for (const op of CONTRACT.operations) {
    if (served.includes(op.name) || arrivingTools(CONTRACT).includes(op)) assert.ok(table.split("\n").includes(row(op)), op.name);
  }
  assert.match(bodies(docs["README.md"]).summary, new RegExp(`^At Blowhorn Cloud ${live.production.replace(/\./g, "\\.")} and later the hosted server lists ${served.length} tools\\.`));
  const next = nextFloor(CONTRACT);
  if (next) {
    assert.deepStrictEqual(tableNames(table, 1), arrivingTools(CONTRACT).map((o) => o.name));
    assert.ok(table.includes(`Arriving with the next Blowhorn Cloud release (${next.production}), not available before it:`));
    assert.ok(bodies(docs["README.md"]).summary.includes(`The next Blowhorn Cloud release (${next.production}) adds `));
    assert.match(bodies(docs["hosted/README.md"]).floors, new RegExp(`\\| ${next.name} \\| ${next.production.replace(/\./g, "\\.")} \\(the next release; not live yet\\) \\|`));
  }
});

test("a floor marked released: false is documented as arriving with the next release, never as available", () => {
  const c = grown({ released: false });
  const docs = Object.fromEntries(Object.keys(DOC_REGIONS).map((file) => [file, bodies(renderDoc(file, read(file), c))]));
  const live = c.floors.at(-2);
  assert.match(docs["README.md"].summary, new RegExp(`^At Blowhorn Cloud ${live.production.replace(/\./g, "\\.")} and later the hosted server lists ${live.required.length} tools\\. `));
  assert.match(docs["README.md"].summary, / The next Blowhorn Cloud release \(1\.0\.420\) adds one write: `createCampaign`\. They are not available before that release\. /);
  assert.ok(!tableNames(docs["README.md"].table).includes("createCampaign"));
  assert.deepStrictEqual(tableNames(docs["README.md"].table, 1), ["createCampaign"]);
  assert.deepStrictEqual(tableNames(docs["skills/blowhorn/SKILL.md"].skill, 1), ["createCampaign"]);
  assert.match(docs["skills/blowhorn/SKILL.md"].skill, new RegExp(`^The hosted server lists ${live.required.length} tools: `));
  assert.match(docs["hosted/README.md"].floors, /\n\| campaigns \| 1\.0\.420 \(the next release; not live yet\) \| /);
  // Hand copy may already name the arriving tool, so the release needs no copy edit.
  assert.strictEqual(handCopyProblems("README.md", "Call `createCampaign` once it arrives.", c).join("\n"), "");
  // With nothing released there is nothing to call available: rendering refuses.
  const none = copy();
  none.floors = [{ ...none.floors[0], released: false }];
  assert.throws(() => renderDoc("llms-install.md", read("llms-install.md"), none), /no floor is released/);
});

test("a new tool with a new scope at a new floor updates every table and count from the contract alone", () => {
  const c = grown();
  const docs = Object.fromEntries(Object.keys(DOC_REGIONS).map((file) => [file, bodies(renderDoc(file, read(file), c))]));
  const summary = docs["README.md"].summary;
  // The counts come from the grown contract, so this test does not change when Cloud adds a tool to the real one.
  const served = c.floors.at(-1).required.map((name) => c.operations.find((o) => o.name === name));
  assert.deepStrictEqual(arrivingTools(c), [], "every floor of the grown contract is released");
  const reads = served.filter((o) => o.access === "read").length;
  const writes = served.length - reads;
  const Word = (n) => words(n)[0].toUpperCase() + words(n).slice(1);
  assert.match(summary, new RegExp(`^At Blowhorn Cloud 1\\.0\\.420 and later the hosted server lists ${served.length} tools\\. ${Word(reads)} read: `));
  assert.match(summary, new RegExp(`${Word(writes)} write: `));
  assert.match(summary, /need the `controls:write` scope; `createCampaign` needs the `campaigns:write` scope\./);
  assert.ok(!summary.includes("next Blowhorn Cloud release"));
  assert.strictEqual(docs["llms-install.md"].summary, summary.replace("](#tools)", "](https://github.com/blowhorn-ai/blowhorn-mcp#tools)"));
  assert.match(docs["README.md"].table, /\n\| `createCampaign` \| Write \| `campaigns:write` \| Yes \| Creates a campaign\. \|$/);
  assert.match(docs["skills/blowhorn/SKILL.md"].skill, new RegExp(`^The hosted server lists ${served.length} tools: ${words(reads)} read and ${words(writes)} write\\.\\n\\n\\| Tool \\|`));
  assert.match(docs["hosted/README.md"].floors, new RegExp(`\\n\\| campaigns \\| 1\\.0\\.420 \\| ${served.length} \\| \`createCampaign\` \\|$`));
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
  // A contract-only operation (served: false) is named only in the contract's own doc.
  const contractOnly = copy();
  contractOnly.operations.push({ name: "getBillingAccount", access: "read", scope: "account:read", served: false, sensitive: false, planGated: false, summary: "Reads billing." });
  assert.match(handCopyProblems("README.md", "Call getBillingAccount.", contractOnly).join("\n"), /names getBillingAccount/);
  assert.deepStrictEqual(handCopyProblems("hosted/README.md", "Call getBillingAccount.", contractOnly), [], "the contract's own doc may name a contract-only operation");
  // A tool the next release adds may be named; the copy says it arrives.
  for (const op of arrivingTools(CONTRACT)) assert.strictEqual(problems(`\`${op.name}\` arrives with the next release.`), "", op.name);
  assert.strictEqual(problems("`updateMediaAsset` is not a hosted tool."), "");
  assert.match(problems("needs `content:delete` or `billing:write`"), /names scope billing:write, which no operation/);
  // A count inside a generated region is the generator's, and line numbers still point at the file.
  const text = `intro\n${BEGIN("summary")}\nlists 14 tools\n${END("summary")}\nIt lists 14 tools.\n`;
  assert.strictEqual(handCopy(text).split("\n").length, text.split("\n").length);
  assert.deepStrictEqual(handCopyProblems("README.md", text, CONTRACT), ['  README.md:5: states a tool count ("14 tools"); counts live only in the generated hosted-tools regions']);
});

test("make generate into a scratch tree writes the docs as they are, so a hand edit inside a region is drift", () => {
  const out = scratch();
  const r = spawnSync(process.execPath, [path.join(ROOT, "scripts", "generate.js"), "--out", out], { encoding: "utf8" });
  assert.strictEqual(r.status, 0, r.stderr);
  for (const file of Object.keys(DOC_REGIONS)) assert.strictEqual(fs.readFileSync(path.join(out, file), "utf8"), read(file), `${file} is out of date: run make generate`);
  const edited = read("README.md").replace(/lists \d+ tools/, "lists 99 tools");
  assert.notStrictEqual(renderDoc("README.md", edited, CONTRACT), edited);
});

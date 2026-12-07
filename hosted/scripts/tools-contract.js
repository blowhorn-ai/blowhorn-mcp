// SPDX-License-Identifier: Apache-2.0
/*
 * The consistency rules for schemas/hosted-mcp-tools.json, held offline by
 * `make hosted-check` (scripts/check-drift.js). The file records, per Cloud
 * version, the exact tools Cloud's /mcp lists. The rules keep it from saying
 * something the contract (meshery/schemas docs/mcp-operation-contract.md) does
 * not: a tool in a floor must be an operation Cloud serves, a contract-only
 * operation (served: false) is never required or optional, and the floors rise
 * on production. Floors record production only: a staging version is a label
 * (the pull request a build previews, a release name or latest) that orders no
 * builds, so the schema refuses a floor's `staging` key. The shape comes first, from
 * schemas/hosted-mcp-tools.schema.json; the rules below are what a schema
 * cannot say.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Validator } from "@cfworker/json-schema";
import { compareCloudVersion, parseProductionVersion } from "./check-cloud-version.js";

const HOSTED = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The machine schema of schemas/hosted-mcp-tools.json. */
export const TOOLS_CONTRACT_SCHEMA = JSON.parse(readFileSync(path.join(HOSTED, "schemas", "hosted-mcp-tools.schema.json"), "utf8"));

/** Schema violations of `contract`, one line each, empty when the shape is valid. */
function shapeProblems(contract) {
  const result = new Validator(TOOLS_CONTRACT_SCHEMA, "2020-12", false).validate(contract);
  if (result.valid) return [];
  // The wrapper keywords only say a child failed; keep the leaves, or every error when there is no leaf, so an invalid file never reads as valid.
  const leaves = result.errors.filter((e) => e.keyword !== "properties" && e.keyword !== "items" && e.keyword !== "$ref");
  return (leaves.length ? leaves : result.errors).map((e) => `${e.instanceLocation}: ${e.error}`);
}

/** Human-readable problems with `contract`, empty when it is consistent. A contract with the wrong shape reports only that. */
export function toolsContractProblems(contract) {
  const shape = shapeProblems(contract);
  if (shape.length) return shape.map((p) => `does not match schemas/hosted-mcp-tools.schema.json: ${p}`);
  const problems = [];
  const ops = new Map();
  for (const op of contract.operations ?? []) {
    if (ops.has(op.name)) problems.push(`operation ${op.name} is listed twice`);
    ops.set(op.name, op);
    if (!op.scope?.endsWith(`:${op.access}`)) problems.push(`${op.access} operation ${op.name} names scope ${JSON.stringify(op.scope)}, not a :${op.access} scope`);
  }
  const sets = [["belowFloor", contract.belowFloor], ...(contract.floors ?? []).map((f) => [`floor ${f.name}`, f])];
  for (const [label, set] of sets) {
    if (!set) {
      problems.push(`${label} is missing`);
      continue;
    }
    const all = [...(set.required ?? []), ...(set.optional ?? [])];
    if (new Set(all).size !== all.length) problems.push(`${label} lists a tool twice`);
    for (const name of all) {
      if (!ops.has(name)) problems.push(`${label} names ${name}, which is not an operation`);
      else if (!ops.get(name).served) problems.push(`${label} names ${name}, which Cloud does not serve (served: false)`);
    }
  }
  const served = [...ops.values()].filter((o) => o.served).map((o) => o.name);
  const top = contract.floors?.at(-1);
  if (top) {
    const listed = new Set([...top.required, ...top.optional]);
    for (const name of served) if (!listed.has(name)) problems.push(`${name} is served but the highest floor (${top.name}) lists it neither as required nor optional`);
  }
  const floors = contract.floors ?? [];
  const seen = new Set();
  for (const f of floors) {
    if (seen.has(f.name)) problems.push(`floor ${f.name} is listed twice`);
    seen.add(f.name);
  }
  for (let i = 0; i < floors.length; i++) {
    const f = floors[i];
    const v = parseProductionVersion(f.production);
    if (!v) problems.push(`floor ${f.name} has no numeric production version (${JSON.stringify(f.production)})`);
    else if (i > 0) {
      const before = parseProductionVersion(floors[i - 1].production);
      if (before && compareCloudVersion(v, before) <= 0) problems.push(`floor ${f.name} production ${f.production} is not above the floor before it (${floors[i - 1].production})`);
    }
    const previous = i === 0 ? contract.belowFloor : floors[i - 1];
    if (previous) {
      const have = new Set([...f.required, ...f.optional]);
      for (const name of previous.required) if (!f.required.includes(name)) problems.push(`floor ${f.name} drops ${name}, which the set below it requires`);
      for (const name of previous.optional ?? []) if (!have.has(name)) problems.push(`floor ${f.name} drops ${name}, which the set below it lists`);
    }
  }
  return problems;
}

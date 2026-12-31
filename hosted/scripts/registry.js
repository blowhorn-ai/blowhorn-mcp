// SPDX-License-Identifier: Apache-2.0
/*
 * Checks hosted/errors/mcp.json, the gateway's error code registry: every
 * definition against the vendored ErrorDefinition construct
 * (schemas/vendor/blowhorn/), plus the gateway's own rules: the component is
 * blowhorn/blowhorn-mcp, a code is blowhorn-mcp-NNNN and its numericCode equals those
 * digits (the construct allows a number of any length), codes and monikers
 * are unique, no code falls inside reserved (this gateway's own key: the
 * numbers blowhorn-ai/blowhorn's registry holds for its stdio server, never
 * allocated here), and nextErrorCode is one past the larger of the highest
 * code and reserved.to. Every
 * definition has a non-empty shortDescription (omitting
 * it is still allowed by the construct, but src/proxy.js uses it as the
 * JSON-RPC error message, so this check refuses a missing or empty one),
 * every definition names at least one probable cause and every cause at least
 * one remediation (the construct's minItems refuses an empty list; omitting
 * probableCauses is still allowed by the construct, so this check refuses
 * that too), and every outcome
 * src/errors.js maps has a definition, and every definition is either mapped
 * or a retired tombstone. blowhorn-ai/blowhorn's registry has
 * further rules of its own; they are not copied here, so they cannot drift.
 * Offline. scripts/check-drift.js and test/errors.test.js both run it.
 */
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Validator } from "@cfworker/json-schema";
import { CODES, RETIRED } from "../src/errors.js";
import { HOSTED, VENDOR, vendored } from "./vendor.js";

export const REGISTRY = path.join(HOSTED, "errors", "mcp.json");
export const ERROR_DEFINITION = "schemas/dist/ErrorDefinition.schema.json";
const REGISTRY_KEYS = ["$comment", "component", "definitions", "nextErrorCode", "reserved"];
const COMPONENT = { type: "blowhorn", name: "blowhorn-mcp" };

export function readRegistry(file = REGISTRY) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** The vendored ErrorDefinition JSON Schema. */
export function errorDefinitionSchema(vendor = VENDOR) {
  return JSON.parse(fs.readFileSync(vendored("blowhorn", ERROR_DEFINITION, vendor), "utf8"));
}

/**
 * The validator for one ErrorDefinition instance: the vendored construct
 * under @cfworker/json-schema, the one every registry and 429 check uses.
 */
export function errorDefinitionValidator(schema = errorDefinitionSchema()) {
  return new Validator(schema, "2020-12", false);
}

/**
 * Problem strings for `registry`, each naming a definition by its index and
 * code, or an outcome of `codes` (src/errors.js CODES) by name; [] when it is
 * sound. A definition is either mapped by an outcome in `codes` or listed in
 * `retired` (RETIRED, the tombstones), and never both: a number is never
 * reused, and a retired code is never reported again.
 */
export function registryProblems(registry = readRegistry(), schema = errorDefinitionSchema(), codes = CODES, retired = RETIRED) {
  const problems = [];
  const keys = Object.keys(registry).sort();
  if (!isDeepStrictEqual(keys, REGISTRY_KEYS)) problems.push(`  keys are ${keys.join(", ")}; want ${REGISTRY_KEYS.join(", ")}`);
  const { component, nextErrorCode, definitions } = registry;
  if (!isDeepStrictEqual(component, COMPONENT)) problems.push('  component is not {"type": "blowhorn", "name": "blowhorn-mcp"}');
  if (!Number.isInteger(nextErrorCode)) problems.push("  nextErrorCode is not an integer");
  const { reserved } = registry;
  if (!Number.isInteger(reserved?.from) || !Number.isInteger(reserved?.to)) problems.push("  reserved is not {from, to} integers");
  if (!Array.isArray(definitions) || !definitions.length) return [...problems, "  definitions is not a non-empty list"];

  const validator = errorDefinitionValidator(schema);
  const seen = new Set();
  const monikers = new Set();
  let highest = -Infinity;
  definitions.forEach((d, i) => {
    const where = `  definitions[${i}] ${d?.code ?? "(no code)"}`;
    const { valid, errors } = validator.validate(d);
    if (!valid) {
      for (const e of errors) problems.push(`${where} ${e.instanceLocation.replace(/^#/, "") || "/"}: ${e.error}`);
    }
    if (typeof d?.shortDescription !== "string" || d.shortDescription.trim() === "") problems.push(`${where}: shortDescription is missing or empty`);
    if (Array.isArray(d?.probableCauses)) {
      if (!d.probableCauses.length) problems.push(`${where}: no probable cause`);
      for (const c of d.probableCauses) if (!c?.remediations?.length) problems.push(`${where}: cause ${c?.id ?? "(no id)"} has no remediation`);
    } else if (valid) problems.push(`${where}: no probable cause`);
    if (!valid) return;
    // The construct's code pattern allows any length of trailing digits.
    // The gateway allocates exactly four, and the number is those digits,
    // never the last four characters of a longer code.
    const codeMatch = /^blowhorn-mcp-([0-9]{4})$/.exec(d.code);
    if (!codeMatch) {
      problems.push(`${where}: code must be blowhorn-mcp-NNNN`);
    } else if (d.numericCode !== codeMatch[1]) {
      problems.push(`${where}: numericCode ${d.numericCode} is not ${codeMatch[1]}`);
    }
    const number = codeMatch ? Number(codeMatch[1]) : NaN;
    if (codeMatch && Number.isInteger(reserved?.from) && Number.isInteger(reserved?.to) && number >= reserved.from && number <= reserved.to) {
      problems.push(`${where}: number is inside reserved ${reserved.from} to ${reserved.to}`);
    }
    if (codeMatch) highest = Math.max(highest, number);
    if (!isDeepStrictEqual(d.component, COMPONENT)) problems.push(`${where}: component is not blowhorn/blowhorn-mcp`);
    if (codeMatch && !(number < nextErrorCode)) problems.push(`${where}: number is not below nextErrorCode ${nextErrorCode}`);
    if (seen.has(d.code)) problems.push(`${where}: code is used twice`);
    seen.add(d.code);
    if (monikers.has(d.moniker)) problems.push(`${where}: moniker ${d.moniker} is used twice`);
    monikers.add(d.moniker);
  });
  if (Number.isInteger(reserved?.from) && Number.isInteger(reserved?.to)) {
    if (reserved.to < reserved.from) problems.push(`  reserved.to ${reserved.to} is below reserved.from ${reserved.from}`);
    const want = Math.max(highest, reserved.to) + 1;
    if (Number.isInteger(nextErrorCode) && nextErrorCode !== want) {
      problems.push(`  nextErrorCode is ${nextErrorCode}; want ${want}, one past the highest code or reserved.to`);
    }
  }
  for (const [outcome, code] of Object.entries(codes)) {
    if (!seen.has(code)) problems.push(`  outcome ${outcome}: no definition for ${code}`);
    if (retired.includes(code)) problems.push(`  outcome ${outcome}: ${code} is retired`);
  }
  for (const code of retired) {
    if (!seen.has(code)) problems.push(`  retired ${code}: no definition, so its number could be reused`);
  }
  const mapped = new Set(Object.values(codes));
  for (const code of seen) {
    if (!mapped.has(code) && !retired.includes(code)) problems.push(`  ${code}: no outcome maps to it and it is not retired`);
  }
  return problems;
}

// SPDX-License-Identifier: Apache-2.0
/*
 * The exact tools/list the hosted smoke expects from Cloud, per environment
 * and Cloud version. The data is schemas/hosted-mcp-tools.json (the contract
 * is meshery/schemas docs/mcp-operation-contract.md, the x-mcp annotations).
 * Version parsing and comparison are check-cloud-version.js's, not repeated here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareCloudVersion, parseProductionVersion, stagingBuildLabel } from "./check-cloud-version.js";

const HOSTED = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TOOLS_CONTRACT = JSON.parse(readFileSync(path.join(HOSTED, "schemas", "hosted-mcp-tools.json"), "utf8"));

const freeze = (list) => Object.freeze([...list]);
/** The pre-U6 sets: the six reads, with getPlatformSessions optional. */
export const BELOW_FLOOR_REQUIRED = freeze(TOOLS_CONTRACT.belowFloor.required);
export const BELOW_FLOOR_OPTIONAL = freeze(TOOLS_CONTRACT.belowFloor.optional);
/** Tools that write (a content item saved for the person's schedule, or a file upload); each needs its own `scope`. */
export const WRITE_TOOLS = freeze(TOOLS_CONTRACT.operations.filter((o) => o.access === "write").map((o) => o.name));
/** Tool name to the OAuth scope its x-mcp annotation names, reads included. */
export const TOOL_SCOPES = Object.freeze(Object.fromEntries(TOOLS_CONTRACT.operations.map((o) => [o.name, o.scope])));
/** Every distinct scope a write tool needs, in contract order. */
export const WRITE_SCOPES = freeze(new Set(WRITE_TOOLS.map((n) => TOOL_SCOPES[n])));

/** The scope `tool` needs. Throws for a name the contract does not list: a guess would test the wrong scope. */
export function scopeOf(tool) {
  const scope = TOOL_SCOPES[tool];
  if (!scope) throw new Error(`${tool} is not an operation in schemas/hosted-mcp-tools.json`);
  return scope;
}

/**
 * `tools` grouped by the scope each needs, as "a, b without s1; c without s2" in first-seen order.
 * With one scope it reads "a, b without s1".
 */
export function describeWithoutScope(tools) {
  const byScope = new Map();
  for (const t of tools) byScope.set(scopeOf(t), [...(byScope.get(scopeOf(t)) ?? []), t]);
  return [...byScope].map(([scope, names]) => `${names.join(", ")} without ${scope}`).join("; ");
}

/** The tool that publishes the media limits and the caller's Drive connections. */
export const MEDIA_QUOTA_TOOL = "getMediaAssetQuota";
/** The tool that starts a media upload. */
export const MEDIA_CREATE_TOOL = "createMediaAsset";
/** The tool that finishes a media upload. */
export const MEDIA_COMPLETE_TOOL = "completeMediaAsset";
/** The scopes a token needs for the media create and upload steps, joined for messages ("content:write"). */
export const MEDIA_WRITE_SCOPES = [...new Set([MEDIA_CREATE_TOOL, MEDIA_COMPLETE_TOOL].map((n) => TOOL_SCOPES[n] ?? `(${n} is not in the contract)`))].join(" and ");

/** Every recorded set, newest first: each floor, then the pre-U6 set below them. */
const RECORDED_SETS = Object.freeze([...TOOLS_CONTRACT.floors.map((f) => ({ name: f.name, required: f.required, optional: f.optional }))].reverse().concat([{ name: null, required: TOOLS_CONTRACT.belowFloor.required, optional: TOOLS_CONTRACT.belowFloor.optional }]));

/** What a message calls a recorded set: its floor's name, or "pre-U6" for the set below every floor. */
export const setLabel = (floor) => floor ?? "pre-U6";

/** True when `names` (a Set) is exactly `set`: every required tool, and nothing but its required and optional ones. */
const isExactly = (set, names) => set.required.every((n) => names.has(n)) && [...names].every((n) => set.required.includes(n) || set.optional.includes(n));

/**
 * The tools Cloud must list, as { required, optional, floor, version, chosenBy }, for `kind`
 * ("production" or "staging") at the live `versionRaw`, or { error } when the kind is unknown or
 * the version cannot be read. `floor` is the name of the set's floor, or null for the pre-U6 set.
 * There is no loose default: an unreadable version is an error, never one of the lists.
 *
 * Production orders its builds, so the version picks the set: the highest floor it meets
 * (`chosenBy` "version").
 *
 * Staging does not. Its version is staging-<label>, the pull request the build previews, a release
 * name or "latest", and a label says nothing about which code the build holds. So `listed`, the
 * names of the live tools/list, picks the set (`chosenBy` "list"): the list must be exactly one of
 * the recorded sets, and `matched` says whether it is. When it is none of them the newest set is
 * returned with `matched` false, so the caller's missing and extra tools say how the list differs
 * from what a current build serves. A set no build ever served still fails; only the order is gone.
 */
export function expectedToolsForCloudVersion(kind, versionRaw, listed = []) {
  const version = String(versionRaw ?? "").trim();
  if (kind === "production") {
    const live = parseProductionVersion(versionRaw);
    if (!live) return { error: `Cloud production version ${JSON.stringify(versionRaw ?? null)} is not a production version (X.Y.Z or production-vX.Y.Z)` };
    const met = TOOLS_CONTRACT.floors.filter((f) => compareCloudVersion(live, parseProductionVersion(f.production)) >= 0).at(-1);
    const set = met ?? TOOLS_CONTRACT.belowFloor;
    return { required: freeze(set.required), optional: freeze(set.optional), floor: met?.name ?? null, version, chosenBy: "version" };
  }
  if (kind === "staging") {
    if (stagingBuildLabel(versionRaw) === null) return { error: `Cloud staging version ${JSON.stringify(versionRaw ?? null)} is not a staging version (staging-<label>)` };
    const names = new Set(listed);
    const equal = RECORDED_SETS.find((set) => isExactly(set, names));
    const set = equal ?? RECORDED_SETS[0];
    return { required: freeze(set.required), optional: freeze(set.optional), floor: set.name, version, chosenBy: "list", matched: Boolean(equal) };
  }
  return { error: `no tool floor is recorded for environment '${kind}'` };
}

/** The lowest production version at which a tool is required, as its floor lists it, or undefined when no floor requires it. */
export function floorVersionRequiring(tool) {
  return TOOLS_CONTRACT.floors.find((f) => f.required.includes(tool))?.production;
}

/** The name of the newest floor: the set a current build serves. */
export const NEWEST_FLOOR = TOOLS_CONTRACT.floors.at(-1)?.name ?? null;

/** Reads that act in one organization: Cloud must list each with `organizationId`, as it lists the writes. */
export const ORGANIZATION_SCOPED_READS = freeze(["getPlatformSessions", "getChromeProfileMappings"]);

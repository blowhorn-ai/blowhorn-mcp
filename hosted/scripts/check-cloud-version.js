#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/*
 * Compares production Cloud's live /api/system/version to a minimum version,
 * and reads the version strings both environments report.
 *
 * Production reports production-vX.Y.Z, and those order its builds.
 *
 * Staging reports staging-<label>. The label is whatever the build was stamped
 * with when it was deployed there: the number of the pull request it previews
 * (staging-6477), a release name, or "latest". It names the build and orders
 * nothing: the preview of pull request 6477 can be built after, and from newer
 * code than, the preview of pull request 6560. So staging has no minimum to
 * compare, and this script refuses one. The hosted smoke checks what staging
 * serves from its tools/list instead (expectedToolsForCloudVersion in
 * hosted-tools.js).
 *
 * The default URL is production Cloud. This script is the only place this
 * repository names that version endpoint, so listing files and skills can
 * point here instead of repeating the hostname.
 *
 *   node hosted/scripts/check-cloud-version.js --min 1.0.394
 *
 * Exit 0 when the live version is at least the minimum, 1 otherwise.
 * Prints the live version and the verdict; never prints secrets.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const PRODUCTION_URL = "https://cloud.layer5.io/api/system/version";
const STAGING_URL = "https://staging-cloud.layer5.io/api/system/version";

/** Why staging takes no minimum, for every message that refuses one. */
export const STAGING_HAS_NO_MINIMUM =
  "staging has no minimum version: a staging build reports staging-<label>, where the label is the pull request it previews, a release name or latest, and a label orders no builds. The hosted smoke checks what staging serves";

/**
 * Parse a production Cloud version: production-vX.Y.Z or X.Y.Z, as [major, minor, patch].
 * Returns null for anything else, a staging version included.
 */
export function parseProductionVersion(raw) {
  const m = String(raw ?? "").trim().match(/^(?:production-v)?(\d+)\.(\d+)\.(\d+)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/**
 * The label of a staging Cloud version: what follows "staging-" (a pull request number, a release
 * name or "latest"). Returns null when the string is not a staging version, so an unreadable one
 * is never taken for a build. The label names a build; it never orders two of them.
 */
export function stagingBuildLabel(raw) {
  const m = String(raw ?? "").trim().match(/^staging-([0-9A-Za-z][0-9A-Za-z._-]*)$/);
  return m ? m[1] : null;
}

/** Compare two parsed production versions. Returns -1, 0 or 1. */
export function compareCloudVersion(a, b) {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left < right) return -1;
    if (left > right) return 1;
  }
  return 0;
}

/**
 * Verdict for a live production payload against a minimum. `payload` is the JSON
 * object from /api/system/version. Does not fetch.
 */
export function assessCloudVersion({ payload, min }) {
  const liveRaw = payload && typeof payload === "object" ? payload.version : undefined;
  const live = parseProductionVersion(liveRaw);
  const expected = parseProductionVersion(min);
  if (!expected) {
    return {
      ok: false,
      live: liveRaw,
      min,
      message: `minimum '${min}' is not a production Cloud version (X.Y.Z or production-vX.Y.Z)`,
    };
  }
  if (liveRaw === undefined || liveRaw === "") {
    return { ok: false, live: liveRaw, min, message: "Cloud version response has no version field" };
  }
  if (!live) {
    return {
      ok: false,
      live: liveRaw,
      min,
      message: `live version '${liveRaw}' is not a production Cloud version`,
    };
  }
  if (compareCloudVersion(live, expected) < 0) {
    return {
      ok: false,
      live: liveRaw,
      min,
      message: `Cloud production version ${liveRaw} is below the minimum ${min}`,
    };
  }
  return {
    ok: true,
    live: liveRaw,
    min,
    message: `Cloud production version ${liveRaw} meets the minimum ${min}`,
  };
}

/** The version endpoint of `kind` ("staging", else production). */
export function defaultUrl(kind) {
  return kind === "staging" ? STAGING_URL : PRODUCTION_URL;
}

/** Parse argv into { min, url } or a usage error string. */
export function parseArgs(argv) {
  let kind = "production";
  let min;
  let url;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--kind") {
      kind = argv[++i];
    } else if (a === "--min") {
      min = argv[++i];
    } else if (a === "--url") {
      url = argv[++i];
    } else if (a === "--help" || a === "-h") {
      return { help: true };
    } else {
      return { error: `unknown argument: ${a}` };
    }
  }
  if (kind === "staging") return { error: STAGING_HAS_NO_MINIMUM };
  if (kind !== "production") {
    return { error: `kind must be production, not '${kind}'` };
  }
  if (!min) return { error: "--min is required" };
  return { min, url: url || PRODUCTION_URL };
}

const USAGE = `usage: node hosted/scripts/check-cloud-version.js --min X.Y.Z [--url URL]
  default URL: ${PRODUCTION_URL}
  Production only: a staging version is a label and orders no builds, so staging takes no minimum.`;

export async function checkCloudVersion({ min, url, fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(url, { redirect: "error" });
  if (!res.ok) {
    return { ok: false, live: undefined, min, message: `GET ${url} returned HTTP ${res.status}` };
  }
  let payload;
  try {
    payload = await res.json();
  } catch {
    return { ok: false, live: undefined, min, message: `GET ${url} did not return JSON` };
  }
  return assessCloudVersion({ payload, min });
}

async function main(argv = process.argv.slice(2), { write = (l) => process.stdout.write(`${l}\n`), fetchImpl = globalThis.fetch, exit = (c) => process.exit(c) } = {}) {
  const parsed = parseArgs(argv);
  if (parsed.help) {
    write(USAGE);
    return exit(0);
  }
  if (parsed.error) {
    write(`${parsed.error}\n${USAGE}`);
    return exit(1);
  }
  let result;
  try {
    result = await checkCloudVersion({ ...parsed, fetchImpl });
  } catch (err) {
    write(`could not reach ${parsed.url}: ${err?.message ?? err}`);
    return exit(1);
  }
  write(result.message);
  return exit(result.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}

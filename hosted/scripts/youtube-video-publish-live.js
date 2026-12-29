#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/*
 * OPT-IN LIVE PREFLIGHT for the YouTube video publish flow (blowhorn-mcp#85).
 * It only reads. It never uploads, queues, schedules, approves or posts.
 *
 *   BLOWHORN_YOUTUBE_LIVE=1 npm run youtube:preflight --prefix hosted [-- --base URL]
 *
 * Without BLOWHORN_YOUTUBE_LIVE=1 it prints a skip and exits 0, so it is safe
 * anywhere. With it, and a token in SMOKE_HOSTED_WRITE_TOKEN or
 * SMOKE_HOSTED_TOKEN (or BLOWHORN_MCP_TOKEN), it reads getConnections
 * (kind youtube), getProfileConnectionMappings, getProfiles and
 * getMediaAssetQuota from the hosted server, then asks
 * scripts/youtube-video-publish.js to plan the flow for a placeholder video.
 * No YouTube connection, or no Google Drive connection, is a named skip and
 * exit 0. A plan that is ready prints the resolved connection, profile and
 * privacy, and the ordered calls, and exits 0. A refused plan, a tool error or
 * a transport failure exits 1. The token is read from the environment only and
 * never printed; only ids, names and counts of the account's own connections
 * and profiles are printed.
 */
import { pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { listAll, MAX_LIST_PAGES, normalizeBase, smokeFetch, USER_AGENT } from "./smoke-hosted.js";
import { planYouTubeVideoPublish } from "./youtube-video-publish.js";

export const LIVE_ENV = "BLOWHORN_YOUTUBE_LIVE";
const TOKEN_ENV = ["SMOKE_HOSTED_WRITE_TOKEN", "SMOKE_HOSTED_TOKEN", "BLOWHORN_MCP_TOKEN"];
const PUBLIC_ORIGIN = "https://mcp.blowhorn.ai";

/** A placeholder video: the preflight plans, it never uploads, so the bytes are never read. */
const PLACEHOLDER_VIDEO = { contentType: "video/mp4", bytes: 1, sha256: "0".repeat(64), name: "youtube-preflight.mp4" };

function payload(result) {
  if (result?.structuredContent && typeof result.structuredContent === "object") return result.structuredContent;
  const text = result?.content?.find((c) => c.type === "text")?.text;
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

export function liveInputs(env = process.env, argv = process.argv.slice(2)) {
  const tokenName = TOKEN_ENV.find((n) => env[n]);
  const baseFlag = argv.indexOf("--base");
  const base = normalizeBase(baseFlag >= 0 && argv[baseFlag + 1] ? argv[baseFlag + 1] : env.SMOKE_HOSTED_BASE || PUBLIC_ORIGIN);
  const organizationId = env.SMOKE_HOSTED_ORGANIZATION_ID || env.BLOWHORN_CLOUD_ORGANIZATION || undefined;
  return { optedIn: env[LIVE_ENV] === "1", tokenName, token: tokenName ? env[tokenName] : undefined, base, organizationId };
}

/**
 * Every tool the planned flow calls, in plan order. The preflight must refuse
 * to pass when the server stops serving any of them, including the read-back
 * calls (getScheduleById, getContentItem) that only run after scheduling.
 * A test pins this list to the plan's calls so the two cannot drift apart.
 */
export const NEEDED_TOOLS = ["getConnections", "getProfileConnectionMappings", "getProfiles", "getMediaAssetQuota", "createMediaAsset", "completeMediaAsset", "insertContentItem", "createSchedule", "getScheduleById", "getContentItem"];

/** Page size asked of page-paged lists; a server may answer fewer per page. */
export const PAGE_SIZE = 50;
/** The list tools the preflight reads that page by page/pageSize (getConnections also takes a cursor, which it follows first). */
export const PAGE_PAGED_TOOLS = new Set(["getConnections", "getProfileConnectionMappings", "getProfiles"]);

/**
 * Reads every page of one list tool. Follows nextCursor while the answer
 * carries one; otherwise, when the answer is page-paged (page, pageSize,
 * totalCount, as getProfileConnectionMappings answers), reads the next page
 * until every item totalCount counts is read. Throws when a page has no key
 * array, a cursor repeats, a page makes no progress, or there are more than
 * MAX_LIST_PAGES pages.
 */
export async function readAll(client, name, args, key) {
  const items = [];
  const cursors = new Set();
  let first;
  let cursor;
  let page = 0;
  // Page-paged tools get the same pageSize on every page, page 0 included, so pages line up whatever the server default is.
  const pagePagedTool = PAGE_PAGED_TOOLS.has(name);
  let pageSize = PAGE_SIZE;
  for (let n = 0; n < MAX_LIST_PAGES; n++) {
    const sent = { ...args, ...(cursor !== undefined ? { cursor } : {}), ...(pagePagedTool ? { page, pageSize } : {}) };
    const result = await client.callTool({ name, arguments: sent });
    if (result.isError) throw new Error("tools/call " + name + " returned an error result");
    const answer = payload(result);
    if (!Array.isArray(answer?.[key])) throw new Error("tools/call " + name + ": a page has no " + key + " array");
    first ??= answer;
    const before = items.length;
    items.push(...answer[key]);
    const next = answer.nextCursor;
    if (next !== undefined && next !== null && next !== "") {
      if (cursors.has(next)) throw new Error("tools/call " + name + ": nextCursor repeats");
      cursors.add(next);
      cursor = next;
      continue;
    }
    cursor = undefined;
    const pagePaged = Number.isInteger(answer.page) && Number.isInteger(answer.totalCount);
    if (!pagePaged || items.length >= answer.totalCount) return { ...first, [key]: items };
    if (items.length === before) throw new Error("tools/call " + name + ": page " + answer.page + " added no " + key + " before totalCount " + answer.totalCount);
    if (Number.isInteger(answer.pageSize) && answer.pageSize > 0) pageSize = answer.pageSize;
    page = answer.page + 1;
  }
  throw new Error("tools/call " + name + ": more than " + MAX_LIST_PAGES + " pages");
}

export async function readFlowInputs(client, organizationId) {
  const org = organizationId ? { organizationId } : {};
  const connections = await readAll(client, "getConnections", { ...org, kind: ["youtube"] }, "connections");
  const mappings = await readAll(client, "getProfileConnectionMappings", org, "mappings");
  const profiles = await readAll(client, "getProfiles", org, "profiles");
  const quotaResult = await client.callTool({ name: "getMediaAssetQuota", arguments: org });
  if (quotaResult.isError) throw new Error("tools/call getMediaAssetQuota returned an error result");
  return { connections, mappings, profiles, quota: payload(quotaResult) };
}

export async function main(env = process.env, argv = process.argv.slice(2), log = console.log) {
  const input = liveInputs(env, argv);
  if (!input.optedIn) {
    log(`SKIP youtube-preflight: opt-in live preflight; set ${LIVE_ENV}=1 to run it`);
    return 0;
  }
  if (!input.token) {
    log(`SKIP youtube-preflight: no token (${TOKEN_ENV.join(", ")})`);
    return 0;
  }
  const client = new Client({ name: "blowhorn-mcp-youtube-preflight", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL("/mcp", input.base), {
    requestInit: { headers: { Authorization: `Bearer ${input.token}`, "User-Agent": USER_AGENT } },
    fetch: smokeFetch(),
  });
  try {
    await client.connect(transport);
    const tools = (await listAll((params) => client.listTools(params), "tools")).map((t) => t.name);
    const missing = NEEDED_TOOLS.filter((n) => !tools.includes(n));
    if (missing.length) {
      log(`FAIL youtube-preflight: tools/list lacks ${missing.join(", ")}`);
      return 1;
    }
    const reads = await readFlowInputs(client, input.organizationId);
    const request = {
      ...(input.organizationId ? { organizationId: input.organizationId } : {}),
      title: "YouTube preflight",
      video: PLACEHOLDER_VIDEO,
      idempotencyKeys: { insertContentItem: "youtube-preflight-insert", createSchedule: "youtube-preflight-schedule" },
    };
    const youtube = (reads.connections.connections ?? []).filter((c) => c.kind === "youtube");
    log(`INFO youtube-preflight: ${input.base}: ${youtube.length} YouTube connection(s), ${(reads.quota?.driveConnections ?? []).length} Google Drive connection(s)`);
    const plan = planYouTubeVideoPublish({ request, reads });
    if (plan.status === "skip") {
      log(`SKIP youtube-preflight: ${plan.reason}`);
      return 0;
    }
    if (plan.status === "refused") {
      log(`FAIL youtube-preflight: ${plan.reason}`);
      return 1;
    }
    log(`PASS youtube-preflight: plan ready for YouTube connection ${plan.resolved.connectionId} as profile ${plan.resolved.profileName} (${plan.resolved.profileId}), privacy ${plan.resolved.privacy}`);
    log(`INFO youtube-preflight: calls ${plan.calls.map((c) => c.tool).join(" -> ")}; nothing was uploaded, queued, scheduled or posted`);
    return 0;
  } catch (err) {
    const message = String(err?.message ?? err).replaceAll(input.token, "(token)");
    log(`FAIL youtube-preflight: ${message.slice(0, 200)}`);
    return 1;
  } finally {
    await client.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}

// SPDX-License-Identifier: Apache-2.0
/*
 * The YouTube video publish flow through the hosted MCP server (blowhorn-mcp#85),
 * shape A of the design plan in #141: no new tool, only the served ones.
 *
 *   getConnections (kind youtube) -> getProfileConnectionMappings + getProfiles
 *   -> getMediaAssetQuota -> createMediaAsset -> PUT the bytes to upload.url
 *   -> completeMediaAsset -> insertContentItem (platform youtube, mediaAssetIds)
 *   -> createSchedule (post, that profile, youtube) -> getContentItem, whose
 *   data.promotion_link carries the YouTube video id once the item posted.
 *
 * This module plans and judges; it sends nothing. planYouTubeVideoPublish turns
 * a request and the read answers into the ordered calls, or a named skip (a
 * prerequisite the account lacks, such as no YouTube connection) or refusal (a
 * request the served contract would refuse). judgeYouTubeVideoPublish holds a
 * recorded run of those calls to the same rules. Every call's arguments and
 * every answer are validated against the served schemas copied into
 * schemas/youtube-video-publish-tools.schema.json, and the request, reads and
 * plan against schemas/youtube-video-publish.schema.json.
 *
 * Defaults keep a planned flow from publishing by accident: privacy is
 * unlisted, the item is a draft (data.approved false) and the post schedule is
 * a rehearsal (dryRun true), unless the request says otherwise.
 */
import { readFileSync } from "node:fs";
import { Validator } from "@cfworker/json-schema";

const load = (name) => JSON.parse(readFileSync(new URL(`../schemas/${name}`, import.meta.url), "utf8"));

export const FLOW_SCHEMA = load("youtube-video-publish.schema.json");
export const TOOLS_SCHEMA = load("youtube-video-publish-tools.schema.json");

export const DEFAULT_PRIVACY = "unlisted";
export const YOUTUBE = "youtube";
/** The connection status a YouTube connection needs before a post can reach it. */
export const CONNECTED = "connected";
export const PLACEHOLDERS = Object.freeze({ mediaAssetId: "$mediaAssetId", contentItemId: "$contentItemId", scheduleId: "$scheduleId" });

const validator = (schema) => new Validator(schema, "2020-12", false);
const flowValidator = validator(FLOW_SCHEMA);
const toolValidators = new Map();

function toolValidator(tool, part) {
  const key = `${tool}.${part}`;
  if (!toolValidators.has(key)) {
    const schema = TOOLS_SCHEMA.tools[tool]?.[part];
    if (!schema) throw new Error(`no ${part} recorded for ${tool}`);
    toolValidators.set(key, validator(schema));
  }
  return toolValidators.get(key);
}

function problemsOf(result) {
  return result.errors.map((e) => `${e.instanceLocation || "#"} ${e.error}`).slice(0, 5);
}

/** Validation errors of `value` against one tool's input or output schema; empty when valid. */
export function toolSchemaProblems(tool, part, value) {
  const result = toolValidator(tool, part).validate(value);
  return result.valid ? [] : problemsOf(result);
}

/** Validation errors of a flow document ({ request, reads, plan }) against the flow schema. */
export function flowSchemaProblems(doc) {
  const result = flowValidator.validate(doc);
  return result.valid ? [] : problemsOf(result);
}

const live = (row) => row && (row.deletedAt === undefined || row.deletedAt === null || row.deletedAt === "");

/**
 * The YouTube video id a promotion link names, or null. Reads the same link
 * forms as the engine (engine/rust/core/src/youtube_link.rs): watch?v=,
 * youtu.be/ and shorts/. A promotion link written for every profile is
 * `<profile>: <link>` entries joined by "; "; the first id found wins.
 */
export function youtubeVideoIdFromPromotionLink(link) {
  if (typeof link !== "string") return null;
  const pattern = /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/g;
  const found = pattern.exec(link);
  return found ? found[1] : null;
}

function skip(reason) {
  return { status: "skip", reason };
}
function refused(reason) {
  return { status: "refused", reason };
}

function withOrg(args, organizationId) {
  return organizationId ? { organizationId, ...args } : args;
}

/**
 * Plans the flow. `doc` is { request, reads } as the flow schema defines it.
 * Returns a plan: { status: "ready", resolved, calls } or
 * { status: "skip" | "refused", reason }. Throws when the document itself
 * does not match the flow schema.
 */
export function planYouTubeVideoPublish(doc) {
  const docProblems = flowSchemaProblems({ request: doc?.request, reads: doc?.reads });
  if (docProblems.length) throw new Error(`the flow document does not match youtube-video-publish.schema.json: ${docProblems.join("; ")}`);
  const { request, reads } = doc;
  const org = request.organizationId;

  // 1. The YouTube connection.
  const connections = (reads.connections.connections ?? []).filter((c) => live(c) && c.kind === YOUTUBE);
  let connection;
  if (request.connectionId) {
    connection = connections.find((c) => c.id === request.connectionId);
    if (!connection) return skip(`connection ${request.connectionId} is not a YouTube connection of this account`);
    if (connection.status !== CONNECTED) return skip(`YouTube connection ${connection.id} is ${connection.status}, not connected`);
  } else {
    const connected = connections.filter((c) => c.status === CONNECTED);
    if (!connected.length) return skip(connections.length ? "no connected YouTube connection (the YouTube connections found are not connected)" : "no YouTube connection on this account");
    if (connected.length > 1) return refused(`${connected.length} connected YouTube connections; name one as connectionId`);
    [connection] = connected;
  }

  // 2. The profile that posts through it. insertContentItem takes the profile id; a schedule's params.profile is the profile name.
  const profileIds = [...new Set((reads.mappings.mappings ?? []).filter((m) => live(m) && m.connectionId === connection.id).map((m) => m.profileId))];
  if (!profileIds.length) return refused(`YouTube connection ${connection.id} is not linked to a publishing profile`);
  if (profileIds.length > 1) return refused(`YouTube connection ${connection.id} is linked to ${profileIds.length} publishing profiles; the flow posts as one`);
  const [profileId] = profileIds;
  const profile = (reads.profiles.profiles ?? []).find((p) => p.id === profileId && live(p));
  if (!profile) return refused(`profile ${profileId}, linked to the YouTube connection, is not among the profiles the caller can see`);

  // 3. The upload.
  const quota = reads.quota;
  if (!(quota.backends ?? []).includes("gdrive")) return skip("the upload backend gdrive is not served for this organization");
  const drives = quota.driveConnections ?? [];
  if (!drives.length) return skip("no Google Drive connection (driveConnections is empty)");
  let driveConnectionId;
  if (request.driveConnectionId) {
    if (!drives.some((d) => d.id === request.driveConnectionId)) return refused(`driveConnectionId ${request.driveConnectionId} is not one of the caller's live Google Drive connections`);
    driveConnectionId = request.driveConnectionId;
  } else if (drives.length > 1) {
    return refused(`${drives.length} Google Drive connections; name one as driveConnectionId`);
  }
  if (Array.isArray(quota.contentTypes) && quota.contentTypes.length && !quota.contentTypes.includes(request.video.contentType)) {
    return refused(`${request.video.contentType} is not among the content types this provider accepts`);
  }
  if (typeof quota.maxVideoBytes === "number" && request.video.bytes > quota.maxVideoBytes) {
    return refused(`the video is ${request.video.bytes} bytes, over the ${quota.maxVideoBytes}-byte video limit`);
  }

  const privacy = request.privacy ?? DEFAULT_PRIVACY;
  const video = request.video;
  const create = withOrg({
    backend: "gdrive",
    contentType: video.contentType,
    bytes: video.bytes,
    sha256: video.sha256,
    locationStripped: video.locationStripped ?? false,
    ...(video.name ? { name: video.name } : {}),
    ...(driveConnectionId ? { connectionId: driveConnectionId } : {}),
  }, org);

  const calls = [
    { step: "find-youtube-connection", tool: "getConnections", arguments: withOrg({ kind: [YOUTUBE] }, org) },
    { step: "map-connection-to-profile", tool: "getProfileConnectionMappings", arguments: withOrg({}, org) },
    { step: "read-profile-name", tool: "getProfiles", arguments: withOrg({}, org) },
    { step: "read-upload-quota", tool: "getMediaAssetQuota", arguments: withOrg({}, org) },
    { step: "start-upload", tool: "createMediaAsset", arguments: create },
    { step: "finish-upload", tool: "completeMediaAsset", arguments: withOrg({ mediaAssetId: PLACEHOLDERS.mediaAssetId }, org), binds: { mediaAssetId: PLACEHOLDERS.mediaAssetId } },
    {
      step: "queue-video",
      tool: "insertContentItem",
      arguments: withOrg({
        profile: profileId,
        idempotencyKey: request.idempotencyKeys.insertContentItem,
        mediaAssetIds: [PLACEHOLDERS.mediaAssetId],
        data: {
          platform: YOUTUBE,
          title: request.title,
          ...(request.description !== undefined ? { message_text: request.description } : {}),
          approved: request.markReady ?? false,
          extra: { Visibility: privacy },
        },
      }, org),
      binds: { "mediaAssetIds[0]": PLACEHOLDERS.mediaAssetId },
    },
    {
      step: "schedule-post",
      tool: "createSchedule",
      arguments: withOrg({
        name: `Post ${request.title} to YouTube`,
        action: "post",
        params: { profile: profile.name, platform: YOUTUBE },
        dryRun: request.rehearse ?? true,
        ...(request.runAt ? { runAt: request.runAt } : {}),
        idempotencyKey: request.idempotencyKeys.createSchedule,
      }, org),
    },
    { step: "follow-schedule", tool: "getScheduleById", arguments: withOrg({ scheduleId: PLACEHOLDERS.scheduleId }, org), binds: { scheduleId: PLACEHOLDERS.scheduleId } },
    { step: "read-back", tool: "getContentItem", arguments: withOrg({ contentItemId: PLACEHOLDERS.contentItemId }, org), binds: { contentItemId: PLACEHOLDERS.contentItemId } },
  ];

  const plan = {
    status: "ready",
    resolved: { connectionId: connection.id, profileId, profileName: profile.name, privacy, ...(driveConnectionId ? { driveConnectionId } : {}) },
    calls,
  };
  const problems = planProblems(plan);
  if (problems.length) return refused(`the planned calls do not match the served schemas: ${problems.join("; ")}`);
  return plan;
}

/** Schema errors in a ready plan: the plan shape, and each call's arguments against its tool's input schema. */
export function planProblems(plan) {
  const problems = [];
  const shape = flowSchemaProblems({ request: { title: "x", video: { contentType: "video/mp4", bytes: 1, sha256: "0".repeat(64) }, idempotencyKeys: { insertContentItem: "a", createSchedule: "b" } }, reads: { connections: {}, mappings: {}, profiles: {}, quota: {} }, plan });
  problems.push(...shape.map((p) => `plan ${p}`));
  for (const call of plan.calls ?? []) {
    const args = JSON.parse(JSON.stringify(call.arguments).replaceAll(/"\$(?:mediaAssetId|contentItemId|scheduleId)"/g, JSON.stringify("00000000-0000-4000-8000-000000000000")));
    for (const p of toolSchemaProblems(call.tool, "inputSchema", args)) problems.push(`${call.step} ${call.tool}: ${p}`);
  }
  return problems;
}

/**
 * Judges a recorded run of a ready plan. `run` maps step names to the answers:
 *   start-upload: the createMediaAsset answer ({ mediaAsset, upload })
 *   upload-bytes: { status, sentAuthorization } of the PUT to upload.url
 *   finish-upload: the completeMediaAsset answer (the asset)
 *   queue-video: the insertContentItem answer (the item)
 *   schedule-post: the createSchedule answer (the schedule)
 *   read-back: the getContentItem answer (the item)
 * Returns { problems, videoId }: problems is empty when the run matches the
 * flow; videoId is the id in data.promotion_link once the item posted, else null.
 */
export function judgeYouTubeVideoPublish(plan, run) {
  const problems = [];
  if (plan?.status !== "ready") return { problems: [`the plan is ${plan?.status ?? "missing"}, not ready`], videoId: null };
  const call = (step) => plan.calls.find((c) => c.step === step);
  const answer = (step, tool, part = "outputSchema") => {
    const value = run[step];
    if (value === undefined) {
      problems.push(`${step}: no answer recorded`);
      return undefined;
    }
    for (const p of toolSchemaProblems(tool, part, value)) problems.push(`${step} ${tool} answer: ${p}`);
    return value;
  };

  const created = answer("start-upload", "createMediaAsset");
  const assetId = created?.mediaAsset?.id;
  if (created) {
    if (created.mediaAsset?.status !== "pending") problems.push(`start-upload: asset status ${JSON.stringify(created.mediaAsset?.status ?? null)}, not pending`);
    const upload = created.upload;
    if (typeof upload?.url !== "string" || !upload.url.startsWith("https://")) problems.push("start-upload: no https upload URL");
    if (Object.keys(upload?.headers ?? {}).some((h) => h.toLowerCase() === "authorization")) problems.push("start-upload: the upload headers carry an Authorization header");
  }

  const put = run["upload-bytes"];
  if (!put) problems.push("upload-bytes: no answer recorded");
  else {
    if (put.sentAuthorization) problems.push("upload-bytes: the PUT carried an Authorization header; the session URL is the whole grant");
    if (!(put.status >= 200 && put.status < 300)) problems.push(`upload-bytes: PUT answered HTTP ${put.status}`);
  }

  const completed = answer("finish-upload", "completeMediaAsset");
  if (completed) {
    if (completed.status !== "ready") problems.push(`finish-upload: asset status ${JSON.stringify(completed.status ?? null)}, not ready`);
    if (assetId && completed.id !== assetId) problems.push("finish-upload: completed a different asset than start-upload created");
    if (!String(completed.contentType ?? "").startsWith("video/")) problems.push(`finish-upload: asset is ${completed.contentType}, not a video`);
  }

  const queued = answer("queue-video", "insertContentItem");
  const want = call("queue-video").arguments;
  if (queued) {
    if (queued.profile !== want.profile) problems.push("queue-video: the item belongs to another profile");
    if (queued.data?.platform !== YOUTUBE) problems.push(`queue-video: platform ${JSON.stringify(queued.data?.platform ?? null)}, not youtube`);
    if ((queued.data?.title ?? null) !== (want.data.title ?? null)) problems.push("queue-video: the stored title differs from the request");
    if ((queued.data?.extra?.Visibility ?? null) !== want.data.extra.Visibility) problems.push(`queue-video: stored Visibility ${JSON.stringify(queued.data?.extra?.Visibility ?? null)}, requested ${want.data.extra.Visibility}`);
    if (assetId && !(queued.mediaAssetIds ?? []).includes(assetId)) problems.push("queue-video: the item does not name the uploaded asset in mediaAssetIds");
    if (queued.retractedAt) problems.push("queue-video: the item is retracted");
  }

  const scheduled = answer("schedule-post", "createSchedule");
  const wantSchedule = call("schedule-post").arguments;
  if (scheduled) {
    if (scheduled.action !== "post") problems.push(`schedule-post: action ${scheduled.action}, not post`);
    if (scheduled.params?.platform !== YOUTUBE) problems.push("schedule-post: the schedule is not for youtube");
    if (scheduled.params?.profile !== wantSchedule.params.profile) problems.push("schedule-post: the schedule runs as another profile");
    if (Boolean(scheduled.dryRun) !== Boolean(wantSchedule.dryRun)) problems.push(`schedule-post: dryRun ${Boolean(scheduled.dryRun)}, requested ${Boolean(wantSchedule.dryRun)}`);
  }

  const readBack = answer("read-back", "getContentItem");
  let videoId = null;
  if (readBack) {
    if (queued?.id && readBack.id !== queued.id) problems.push("read-back: read a different item than queue-video created");
    if ((readBack.data?.extra?.Visibility ?? null) !== want.data.extra.Visibility) problems.push("read-back: the stored Visibility changed");
    const link = readBack.data?.promotion_link;
    if (readBack.data?.date_promoted && link) {
      videoId = youtubeVideoIdFromPromotionLink(link);
      if (!videoId) problems.push("read-back: the item posted but data.promotion_link names no YouTube video id");
    }
  }
  return { problems, videoId };
}

// SPDX-License-Identifier: Apache-2.0
/*
 * The YouTube video publish flow (blowhorn-mcp#85) planned and judged offline
 * from fixtures, with every call held to the served schemas of Cloud
 * production-v1.0.431. Nothing here contacts mcp.blowhorn.ai, Cloud, Google
 * Drive or YouTube, and no YouTube connection is needed.
 */
import test from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_PRIVACY,
  flowSchemaProblems,
  judgeYouTubeVideoPublish,
  planProblems,
  planYouTubeVideoPublish,
  toolSchemaProblems,
  youtubeVideoIdFromPromotionLink,
} from "../scripts/youtube-video-publish.js";
import { LIVE_ENV, liveInputs, NEEDED_TOOLS, readAll } from "../scripts/youtube-video-publish-live.js";

const LIVE = fileURLToPath(new URL("../scripts/youtube-video-publish-live.js", import.meta.url));
const runLive = async (env) => {
  try {
    const { stdout } = await promisify(execFile)(process.execPath, [LIVE], { env: { PATH: process.env.PATH, ...env } });
    return { code: 0, out: stdout };
  } catch (err) {
    return { code: err.code, out: String(err.stdout ?? "") };
  }
};


const fixture = JSON.parse(readFileSync(new URL("./fixtures/youtube-video-publish.json", import.meta.url), "utf8"));
const clone = (v) => structuredClone(v);
const doc = (reads = fixture.withYouTube, request = {}) => ({ request: { ...clone(fixture.request), ...request }, reads: clone(reads) });
const step = (plan, name) => plan.calls.find((c) => c.step === name);

const ASSET = "3156c771-a266-4ecc-9f08-46c858084ac2";
const ITEM = "0d251b37-ccb9-4891-a19b-db2789be3271";
const SCHEDULE = "5c4ed01e-0000-4000-8000-000000000001";
const PROFILE = "09f06380-ef9e-40d8-a55f-96f50d802fb4";

const ORG = "11111111-2222-4333-8444-555555555555";
const STAMP = "2026-12-28T18:00:00Z";
/** The fields every served media asset answer carries. */
const ASSET_BASE = { organizationId: ORG, backend: "gdrive", kind: "video", contentType: fixture.request.video.contentType, bytes: fixture.request.video.bytes, sha256: fixture.request.video.sha256, locationStripped: false, expiresAt: "2027-01-27T18:00:00Z", createdAt: STAMP, updatedAt: STAMP };
/** The fields every served content item answer carries. */
const ITEM_BASE = { organizationId: ORG, rowNumber: 7, fingerprint: "f".repeat(64), createdAt: STAMP, updatedAt: STAMP };
/** The fields every served schedule answer carries. */
const SCHEDULE_BASE = { organizationId: ORG, enabled: true, timezone: "UTC", retryCount: 0, maxRetries: 0, visibility: "public", createdAt: STAMP, updatedAt: STAMP };

function recordedRun(plan, { posted = false } = {}) {
  const queued = step(plan, "queue-video").arguments;
  const scheduled = step(plan, "schedule-post").arguments;
  const video = fixture.request.video;
  const item = {
    ...ITEM_BASE,
    id: ITEM,
    profile: PROFILE,
    approved: true,
    data: { ...clone(queued.data), ...(posted ? { date_promoted: "2026-12-29 10:00:00", promotion_link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } : {}) },
    mediaAssetIds: [ASSET],
  };
  return {
    "start-upload": {
      mediaAsset: { ...ASSET_BASE, id: ASSET, status: "pending" },
      upload: { url: "https://upload.example.test/session/one-file", method: "PUT", headers: { "Content-Type": video.contentType }, expiresAt: "2026-12-29T16:00:00Z" },
    },
    "upload-bytes": { status: 200, sentAuthorization: false },
    "finish-upload": { ...ASSET_BASE, id: ASSET, status: "ready" },
    "queue-video": item,
    "schedule-post": { ...SCHEDULE_BASE, id: SCHEDULE, action: "post", name: scheduled.name, params: { ...scheduled.params, rowNumber: 3 }, dryRun: scheduled.dryRun, status: "scheduled" },
    "read-back": clone(item),
  };
}

test("plans the served flow in order, with the YouTube fields and the safe defaults", () => {
  const d = doc();
  const plan = planYouTubeVideoPublish(d);
  assert.strictEqual(plan.status, "ready", plan.reason);
  assert.deepStrictEqual(plan.calls.map((c) => c.tool), [
    "getConnections", "getProfileConnectionMappings", "getProfiles", "getMediaAssetQuota",
    "createMediaAsset", "completeMediaAsset", "insertContentItem", "createSchedule", "getScheduleById", "getContentItem",
  ]);
  assert.deepStrictEqual(step(plan, "find-youtube-connection").arguments, { kind: ["youtube"] });
  assert.deepStrictEqual(plan.resolved, { connectionId: "c0ffee00-0000-4000-8000-000000000002", profileId: PROFILE, profileName: "Launch team", privacy: DEFAULT_PRIVACY });

  const create = step(plan, "start-upload").arguments;
  assert.strictEqual(create.backend, "gdrive");
  assert.strictEqual(create.contentType, "video/mp4");
  assert.ok(!("connectionId" in create), "one Drive connection: createMediaAsset names none");

  const insert = step(plan, "queue-video").arguments;
  assert.strictEqual(insert.profile, PROFILE, "insertContentItem takes the profile id");
  assert.strictEqual(insert.data.platform, "youtube");
  assert.strictEqual(insert.data.title, "Launch day walkthrough");
  assert.strictEqual(insert.data.message_text, "A short walkthrough of the launch.");
  assert.strictEqual(insert.data.extra.Visibility, "unlisted", "privacy defaults to unlisted, never public");
  assert.strictEqual(insert.data.approved, false, "a draft until the person marks it ready");
  assert.deepStrictEqual(insert.mediaAssetIds, ["$mediaAssetId"]);
  assert.strictEqual(insert.idempotencyKey, "yt-fixture-insert-0001");
  for (const key of ["promotion_link", "date_promoted"]) assert.ok(!(key in insert.data), `an AI app never sends ${key}`);

  const schedule = step(plan, "schedule-post").arguments;
  assert.strictEqual(schedule.action, "post");
  assert.deepStrictEqual(schedule.params, { profile: "Launch team", platform: "youtube" }, "a schedule's params.profile is the profile name");
  assert.strictEqual(schedule.dryRun, true, "the post schedule rehearses unless asked otherwise");
  assert.deepStrictEqual(planProblems(plan), []);
  assert.deepStrictEqual(flowSchemaProblems({ ...d, plan }), []);
});

test("privacy, ready and rehearsal follow the request, and public is only ever explicit", () => {
  for (const privacy of ["private", "unlisted", "public"]) {
    const plan = planYouTubeVideoPublish(doc(fixture.withYouTube, { privacy, markReady: true, rehearse: false }));
    assert.strictEqual(plan.status, "ready", plan.reason);
    assert.strictEqual(step(plan, "queue-video").arguments.data.extra.Visibility, privacy);
    assert.strictEqual(step(plan, "queue-video").arguments.data.approved, true);
    assert.strictEqual(step(plan, "schedule-post").arguments.dryRun, false);
  }
  assert.throws(() => planYouTubeVideoPublish(doc(fixture.withYouTube, { privacy: "friends" })), /youtube-video-publish\.schema\.json/);
  assert.throws(() => planYouTubeVideoPublish(doc(fixture.withYouTube, { title: "x".repeat(101) })), /youtube-video-publish\.schema\.json/);
  assert.throws(() => planYouTubeVideoPublish(doc(fixture.withYouTube, { video: { ...fixture.request.video, contentType: "image/png" } })), /youtube-video-publish\.schema\.json/);
});

test("no YouTube connection is a named skip, as on the test account recorded on #85", () => {
  const plan = planYouTubeVideoPublish(doc(fixture.noYouTube));
  assert.deepStrictEqual(plan, { status: "skip", reason: "no YouTube connection on this account" });
  assert.deepStrictEqual(flowSchemaProblems({ ...doc(fixture.noYouTube), plan }), []);
});

test("a YouTube connection that is not connected is a skip; several connected ones need connectionId", () => {
  const off = clone(fixture.withYouTube);
  off.connections.connections[1].status = "disconnected";
  assert.match(planYouTubeVideoPublish(doc(off)).reason, /not connected/);

  const two = clone(fixture.withYouTube);
  two.connections.connections.push({ id: "c0ffee00-0000-4000-8000-000000000003", kind: "youtube", name: "Second channel", status: "connected", type: "platform" });
  const unnamed = planYouTubeVideoPublish(doc(two));
  assert.strictEqual(unnamed.status, "refused");
  assert.match(unnamed.reason, /name one as connectionId/);
  const named = planYouTubeVideoPublish(doc(two, { connectionId: "c0ffee00-0000-4000-8000-000000000002" }));
  assert.strictEqual(named.status, "ready", named.reason);
  assert.strictEqual(planYouTubeVideoPublish(doc(two, { connectionId: "c0ffee00-0000-4000-8000-000000000001" })).status, "skip", "a Drive connection is not a YouTube connection");
});

test("profile resolution: unlinked or linked to several profiles is refused", () => {
  const unlinked = clone(fixture.withYouTube);
  unlinked.mappings.mappings = [];
  assert.match(planYouTubeVideoPublish(doc(unlinked)).reason, /not linked to a publishing profile/);
  const shared = clone(fixture.withYouTube);
  shared.mappings.mappings.push({ id: "3a000000-0000-4000-8000-000000000002", profileId: "09f06380-ef9e-40d8-a55f-96f50d802fb5", connectionId: "c0ffee00-0000-4000-8000-000000000002" });
  assert.match(planYouTubeVideoPublish(doc(shared)).reason, /linked to 2 publishing profiles/);
  const gone = clone(fixture.withYouTube);
  gone.mappings.mappings[0].deletedAt = "2026-12-01T00:00:00Z";
  assert.match(planYouTubeVideoPublish(doc(gone)).reason, /not linked/);
});

test("upload prerequisites: no Drive is a skip; several Drive connections need driveConnectionId; size and type limits refuse", () => {
  const noDrive = clone(fixture.withYouTube);
  noDrive.quota.driveConnections = [];
  assert.deepStrictEqual(planYouTubeVideoPublish(doc(noDrive)), { status: "skip", reason: "no Google Drive connection (driveConnections is empty)" });

  const twoDrives = clone(fixture.withYouTube);
  twoDrives.quota.driveConnections.push({ id: "02eac7ba-4a63-438a-ac1d-0554a4e92258", name: "Second Drive" });
  assert.match(planYouTubeVideoPublish(doc(twoDrives)).reason, /name one as driveConnectionId/);
  const picked = planYouTubeVideoPublish(doc(twoDrives, { driveConnectionId: "02eac7ba-4a63-438a-ac1d-0554a4e92258" }));
  assert.strictEqual(picked.status, "ready", picked.reason);
  assert.strictEqual(step(picked, "start-upload").arguments.connectionId, "02eac7ba-4a63-438a-ac1d-0554a4e92258");

  const small = clone(fixture.withYouTube);
  small.quota.maxVideoBytes = 1024;
  assert.match(planYouTubeVideoPublish(doc(small)).reason, /over the 1024-byte video limit/);
  const types = clone(fixture.withYouTube);
  types.quota.contentTypes = ["image/png"];
  assert.match(planYouTubeVideoPublish(doc(types)).reason, /not among the content types/);
});

test("organizationId is carried on every call when the request names one", () => {
  const org = "11111111-2222-4333-8444-555555555555";
  const plan = planYouTubeVideoPublish(doc(fixture.withYouTube, { organizationId: org }));
  assert.strictEqual(plan.status, "ready", plan.reason);
  for (const c of plan.calls) assert.strictEqual(c.arguments.organizationId, org, c.step);
});

test("the served schemas refuse what the contract refuses", () => {
  const plan = planYouTubeVideoPublish(doc());
  const insert = clone(step(plan, "queue-video").arguments);
  insert.data.extra.Visibility = "friends";
  assert.ok(toolSchemaProblems("insertContentItem", "inputSchema", insert).length, "Visibility outside private, unlisted, public");
  const unknown = { ...clone(step(plan, "queue-video").arguments), connectionId: "c0ffee00-0000-4000-8000-000000000002" };
  assert.ok(toolSchemaProblems("insertContentItem", "inputSchema", unknown).length, "insertContentItem has no connection field");
  const image = { ...clone(step(plan, "start-upload").arguments), sha256: "not-a-hash" };
  assert.ok(toolSchemaProblems("createMediaAsset", "inputSchema", image).length, "sha256 must be lowercase hex");
  const rowNumber = clone(step(plan, "schedule-post").arguments);
  rowNumber.params.rowNumber = 3;
  assert.ok(toolSchemaProblems("createSchedule", "inputSchema", rowNumber).length, "params.rowNumber is refused");
});

test("a recorded run that queued the video and rehearsed the post passes, with no video id before it posts", () => {
  const plan = planYouTubeVideoPublish(doc());
  const result = judgeYouTubeVideoPublish(plan, recordedRun(plan));
  assert.deepStrictEqual(result.problems, []);
  assert.strictEqual(result.videoId, null);
});

test("a recorded run whose item posted reports the YouTube video id from data.promotion_link", () => {
  const plan = planYouTubeVideoPublish(doc());
  const result = judgeYouTubeVideoPublish(plan, recordedRun(plan, { posted: true }));
  assert.deepStrictEqual(result.problems, []);
  assert.strictEqual(result.videoId, "dQw4w9WgXcQ");
});

test("a recorded run is caught when the upload, the asset, the privacy, the attachment or the rehearsal is wrong", () => {
  const plan = planYouTubeVideoPublish(doc());
  const cases = [
    [(r) => { r["finish-upload"].status = "rejected"; }, /not ready/],
    [(r) => { r["finish-upload"].contentType = "image/png"; }, /not a video/],
    [(r) => { r["upload-bytes"].sentAuthorization = true; }, /Authorization header/],
    [(r) => { r["queue-video"].data.extra.Visibility = "public"; }, /stored Visibility/],
    [(r) => { r["queue-video"].mediaAssetIds = []; }, /mediaAssetIds/],
    [(r) => { r["schedule-post"].dryRun = false; }, /dryRun/],
    [(r) => { r["read-back"].data.date_promoted = "2026-12-29 10:00:00"; r["read-back"].data.promotion_link = "https://example.test/post/1"; }, /names no YouTube video id/],
  ];
  for (const [mutate, expected] of cases) {
    const run = recordedRun(plan);
    mutate(run);
    const { problems } = judgeYouTubeVideoPublish(plan, run);
    assert.ok(problems.some((p) => expected.test(p)), `${expected}: ${problems.join("; ")}`);
  }
});

test("the video id is read from watch, youtu.be and shorts links, and from every-profile entries", () => {
  assert.strictEqual(youtubeVideoIdFromPromotionLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.strictEqual(youtubeVideoIdFromPromotionLink("https://youtu.be/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.strictEqual(youtubeVideoIdFromPromotionLink("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.strictEqual(youtubeVideoIdFromPromotionLink("https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.strictEqual(youtubeVideoIdFromPromotionLink("Launch team: https://youtu.be/dQw4w9WgXcQ; Other: https://example.test"), "dQw4w9WgXcQ");
  assert.strictEqual(youtubeVideoIdFromPromotionLink("https://www.youtube.com/watch?v=short"), null);
  assert.strictEqual(youtubeVideoIdFromPromotionLink("https://example.test/watch?v=dQw4w9WgXcQ"), null);
  assert.strictEqual(youtubeVideoIdFromPromotionLink(null), null);
});

test("the live preflight requires every tool the plan calls, including getScheduleById", () => {
  const plan = planYouTubeVideoPublish(doc());
  assert.strictEqual(plan.status, "ready", plan.reason);
  assert.deepStrictEqual(NEEDED_TOOLS, plan.calls.map((c) => c.tool));
  assert.ok(NEEDED_TOOLS.includes("getScheduleById"));
});

test("the opt-in live preflight skips cleanly unless opted in, and without a token", async () => {
  const off = await runLive({ SMOKE_HOSTED_TOKEN: "youtube-preflight-test-token" });
  assert.strictEqual(off.code, 0);
  assert.match(off.out, /^SKIP youtube-preflight: opt-in live preflight; set BLOWHORN_YOUTUBE_LIVE=1 to run it\n$/);
  assert.ok(!off.out.includes("youtube-preflight-test-token"));
  const noToken = await runLive({ [LIVE_ENV]: "1" });
  assert.strictEqual(noToken.code, 0);
  assert.match(noToken.out, /^SKIP youtube-preflight: no token \(SMOKE_HOSTED_WRITE_TOKEN, SMOKE_HOSTED_TOKEN, BLOWHORN_MCP_TOKEN\)\n$/);
});

test("the live preflight prefers the write token and reads the organization from the environment", () => {
  const input = liveInputs({ [LIVE_ENV]: "1", SMOKE_HOSTED_WRITE_TOKEN: "w", SMOKE_HOSTED_TOKEN: "r", SMOKE_HOSTED_ORGANIZATION_ID: "org-1" }, []);
  assert.strictEqual(input.optedIn, true);
  assert.strictEqual(input.tokenName, "SMOKE_HOSTED_WRITE_TOKEN");
  assert.strictEqual(input.organizationId, "org-1");
  assert.strictEqual(input.base, "https://mcp.blowhorn.ai");
  assert.strictEqual(liveInputs({}, ["--base", "https://mcp-staging.blowhorn.ai/"]).base, "https://mcp-staging.blowhorn.ai");
});

test("the live preflight reads every page of a page-paged list and of a cursor-paged list", async () => {
  const mappings = Array.from({ length: 120 }, (_, i) => ({ id: "m-" + i, profileId: "p-" + i, connectionId: "c-" + i }));
  const asked = [];
  const paged = {
    callTool: async ({ arguments: args }) => {
      asked.push(args);
      const page = args.page ?? 0;
      const size = args.pageSize ?? 10; // the server default when no pageSize is sent, as getConnections declares
      return { structuredContent: { mappings: mappings.slice(page * size, (page + 1) * size), page, pageSize: size, totalCount: mappings.length } };
    },
  };
  const all = await readAll(paged, "getProfileConnectionMappings", {}, "mappings");
  assert.strictEqual(all.mappings.length, 120);
  assert.deepStrictEqual(asked.map((a) => a.page ?? 0), [0, 1, 2]);
  assert.ok(asked.every((a) => a.pageSize === 50), "every page, page 0 included, asks for the same pageSize");
  assert.deepStrictEqual(all.mappings.map((m) => m.id), mappings.map((m) => m.id), "every row is read exactly once, in order");

  // A server that caps pageSize below what was asked: later pages follow the size it reported.
  const cappedAsked = [];
  const capped = {
    callTool: async ({ arguments: args }) => {
      cappedAsked.push(args);
      const page = args.page ?? 0;
      const size = Math.min(args.pageSize ?? 10, 25);
      return { structuredContent: { mappings: mappings.slice(page * size, (page + 1) * size), page, pageSize: size, totalCount: mappings.length } };
    },
  };
  const cappedAll = await readAll(capped, "getProfileConnectionMappings", {}, "mappings");
  assert.deepStrictEqual(cappedAll.mappings.map((m) => m.id), mappings.map((m) => m.id));
  assert.strictEqual(cappedAsked.length, 5);

  const profiles = Array.from({ length: 3 }, (_, i) => ({ id: "p-" + i, name: "Profile " + i }));
  const cursored = {
    callTool: async ({ arguments: args }) => {
      const start = args.cursor ? Number(args.cursor) : 0;
      const next = start + 1 < profiles.length ? String(start + 1) : null;
      return { content: [{ type: "text", text: JSON.stringify({ profiles: [profiles[start]], nextCursor: next }) }] };
    },
  };
  assert.deepStrictEqual((await readAll(cursored, "getProfiles", {}, "profiles")).profiles, profiles);

  const stuck = { callTool: async () => ({ structuredContent: { mappings: [], page: 0, pageSize: 50, totalCount: 5 } }) };
  await assert.rejects(readAll(stuck, "getProfileConnectionMappings", {}, "mappings"), /added no mappings/);
});

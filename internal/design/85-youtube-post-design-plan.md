# Design plan: post a video to a YouTube connection through the hosted MCP server

Issue: blowhorn-ai/blowhorn-mcp#85.

## Goal

An MCP client signed in to the hosted server at `https://mcp.blowhorn.ai`
can ask Blowhorn to post one video to one YouTube connection, and get back
enough to follow it: the content item id, its status, and, once it goes
out, the YouTube video id (or the promotion link that carries it).

Inputs from the issue: `connectionId` (mapped to a profile), `title`,
`description`, `privacy` (`unlisted`, `private` or `public`), and either a
`videoUrl` or an upload. Output: item id, status, YouTube video id.

## Where things stand, checked 2026-12-14

- There is no YouTube-specific tool in the hosted contract
  (`hosted/schemas/hosted-mcp-tools.json` on master `603257d`). The hosted
  server is a transport proxy; the tools are served by Blowhorn Cloud from
  its catalog, which is generated from the `x-mcp` annotations in
  meshery/schemas. A new tool is therefore Cloud and schemas work first,
  and a contract, docs and smoke change in this repo second. The edge
  itself gains no tool, no identity and no tenancy decision, per
  `VISION.md`.
- The write path the issue was blocked on has partly landed since it was
  filed. The contract records `insertContentItem` and
  `updateContentItem` as served writes under `content:write` (the U6
  floor), and the media asset tools (`getMediaAssetQuota`,
  `listMediaAssets`, `getMediaAsset`, `createMediaAsset`,
  `completeMediaAsset`) as served (the media floor). A content item
  carries `profile`, `data` (`platform`, `message_text`, and what the
  platform needs, such as `title`) and `mediaAssetIds` for uploaded
  media, and it posts only when both approval gates are open. The hosted
  smoke already filters `getConnections` by kind `youtube`.
- Still open upstream: blowhorn-ai/blowhorn#1511 (agent writes with
  approval, the U5 to U8 tracker) and layer5io/meshery-cloud#6358
  (media_asset). The media tools shipping while #6358 stays open needs
  reconciling on that issue: either it is done and should close, or the
  remaining part is named.
- Not yet verified live: that a dynamically registered MCP client can
  actually be granted `content:write` (on 2026-12-10 the authorization
  server still advertised only sign-in scopes, so the hosted upload path
  had never run end to end), and that the test account has a YouTube
  connection to post to. Both are slice 1 below, before any tool work.

## The two shapes this can take

### A. Compose the served tools, no new tool

Resolve the connection to a profile (`getConnections`,
`getProfileConnections`), upload the video (`getMediaAssetQuota`,
`createMediaAsset`, `completeMediaAsset`) or pass a media link, then
`insertContentItem` with an `idempotencyKey`, `platform` set for YouTube,
the title and description in `data`, and the asset id in
`mediaAssetIds`. Document the recipe in the skill, and cover it in the
hosted smoke. This is the smallest change and keeps one write path with
one approval policy.

Open points that decide whether A is enough:

- Which `data` fields carry YouTube title, description and privacy, and
  does the engine honour a privacy value set through the hosted write?
  The engine maps a privacy status on upload; the hosted contract does
  not name the field.
- Does a YouTube item accept `mediaAssetIds`, a `videoUrl` the account
  fetches, or both? The issue asks for both; the upload path is the one
  with a served tool today.
- Where does the caller read the YouTube video id back? Today that is
  `data.promotion_link` on the item once posted. If that is not stable
  enough to parse, the read side needs a field, which is schemas work.

### B. One task-shaped tool, served by Cloud

A single write tool that takes the issue's inputs and returns item id and
status, composing the same account calls behind one name. `VISION.md`
allows composing several account calls into one task-shaped tool; it
resists the edge deciding tenancy or approval, so the tool lives in
Cloud's catalog with its own `x-mcp` annotation and `content:write`
scope, and this repo records it in the contract, regenerates the docs
and extends the smoke. B is worth it only if A leaves callers stitching
together fields that are easy to get wrong (privacy above all), or if
the video id cannot be read back cleanly.

Recommendation: run slice 1, then pick. If the `data` fields exist and
privacy is honoured, ship A and record on #85 why no new tool was
needed. If any of the three open points fails, that failure is the
specification for B, filed against Cloud and schemas with this plan as
the input.

## Slices

1. Verify the ground, no code. Mint a token for a dynamically registered
   client and confirm `content:write` can be granted and used; run the
   hosted media upload smoke that was skipped when the media tools
   shipped; confirm a YouTube connection exists on the test account (or
   record who connects one); read the engine's YouTube upload mapping
   and answer the three open points under A from code, not from the
   issue text. Post the answers on #85.
2. Ship the chosen shape. For A: skill workflow, hosted smoke coverage,
   and any contract floor change in this repo. For B: the schemas
   annotation and Cloud catalog entry first, then the contract entry,
   `make generate`, docs and smoke here. Either way the write keeps the
   existing gates: `idempotencyKey` so a retry creates nothing twice,
   the approval hold where the organization's policy sets one, the
   plan gate, and an activity event per call. Privacy defaults to
   `unlisted` or `private`, never `public`, when the caller does not
   say.
3. Prove it end to end. Post one short test video as `unlisted` to the
   test connection through the hosted server, approve it the way a
   person would, and confirm the item reports posted with a promotion
   link that opens the video at the requested privacy. Record the item
   id and video id on #85, then remove the test video or leave it
   unlisted by agreement with the channel owner. A `public` post is not
   part of the proof.
4. Say only what is true. Listing and skill copy name the capability
   only once the tool or recipe is served in production and the smoke
   passes against it. Until then the copy stays future tense or silent.

## Done when

- Slice 1 answers are posted on #85, including the scope grant result.
- A signed-in MCP client can queue a YouTube video with title,
  description and privacy, through served tools only, and read back the
  item status and, once posted, the video link.
- The end-to-end proof in slice 3 is recorded on #85.
- The desktop tools named in the issue keep working as they do today;
  nothing in this plan changes them.

## Open questions

- Who owns the authorization server scope allowlist change if slice 1
  shows `content:write` still cannot be granted to a registered client?
- Is `videoUrl` in the first slice, or does the upload path ship first
  and the URL follow? The issue asks for both; the upload is the one
  with served tools today.
- Which channel is the test connection, and who approves the test post?
- Does #6358 close as done, or is there a remaining media_asset part
  this work depends on?

## Out of scope

- No new tool in the edge or the Worker; the hosted server stays a
  proxy.
- No change to approval policy, tenancy or entitlement decisions; those
  stay with the account.
- No other platform's video path; this plan is YouTube only, and the
  shape it picks is the pattern the next platform reuses.

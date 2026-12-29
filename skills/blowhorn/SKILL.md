---
name: blowhorn
description: Use when the user wants to work with Blowhorn through the hosted MCP server at https://mcp.blowhorn.ai - drafting and queueing posts, scheduling, pausing or stopping work, checking approval requests, reading connections, profiles, runs and results, or uploading images and video through the person's Google Drive. Covers signing in with OAuth, the data model, which calls only read and which change things, the approval gates an AI app cannot pass, and how to recover from plan, scope, organization, cap and rate limit errors. Confirm every write with the user first.
---

# Blowhorn

Blowhorn is an AI-native social media manager. Its MCP server for clients is
the hosted server at <https://mcp.blowhorn.ai>. The user signs in with a
Blowhorn account through OAuth. The client registers itself, so there is no
key to copy and no server to start. Each tool's own description in
`tools/list` is the authority on its inputs; this skill says how they fit
together.

<!-- BEGIN GENERATED hosted-tools:skill: scripts/generate.js writes this from hosted/schemas/hosted-mcp-tools.json; edit that file and run make generate -->
The hosted server lists 47 tools: 37 read and ten write.

| Tool | Access | Scope | Plan-gated | What it does |
|------|--------|-------|------------|--------------|
| `listContentItems` | Read | `content:read` | Yes | Lists the organization's content items (planned posts), with whether each is marked ready, held for approval or posted. |
| `getContentItem` | Read | `content:read` | Yes | Reads one content item. |
| `getMentionAliases` | Read | `content:read` | Yes | Looks up the handle a member confirmed for each person or company a post tags, per platform. |
| `insertContentItem` | Write | `content:write` | Yes | Adds one planned post to the queue; it goes out on the person's own schedule only once marked ready and not held for approval, and never publishes directly. |
| `updateContentItem` | Write | `content:write` | Yes | Replaces the fields it sends (a sent `data` replaces all of it); needs `expectedFingerprint` and never approves or publishes directly. |
| `updateContentItemFields` | Write | `content:write` | Yes | Changes only the `data` keys it sends and keeps the rest; needs `expectedFingerprint` and never approves or publishes directly. |
| `retractContentItem` | Sensitive write | `content:write` | Yes | Takes a queued item back out of the queue without deleting it; only a person in the app puts it back. |
| `getMediaAssetQuota` | Read | `content:read` | Yes | Shows the upload limits and `driveConnections`, the caller's own live Google Drive connections (empty when none). |
| `listMediaAssets` | Read | `content:read` | Yes | Lists uploaded media assets. |
| `getMediaAsset` | Read | `content:read` | Yes | Reads one uploaded media asset. |
| `createMediaAsset` | Write | `content:write` | Yes | Starts an upload to the person's Google Drive and returns a one-file session URL; needs a Drive connection. |
| `completeMediaAsset` | Write | `content:write` | Yes | Checks the uploaded file and makes the asset `ready`. |
| `listRequests` | Read | `approvals:read` | Yes | Lists approval requests, pending and decided; no tool approves or denies one. |
| `getRequest` | Read | `approvals:read` | Yes | Reads one approval request and, once decided, who decided it, when and why. |
| `listSchedules` | Read | `schedule:read` | No | Lists schedules: work Blowhorn runs for the organization when it is due. |
| `getScheduleById` | Read | `schedule:read` | No | Reads one schedule, with the outcome of its last run. |
| `createSchedule` | Write | `schedule:write` | No | Creates a one-time or recurring schedule, or a dry run, that Blowhorn runs for the organization when due. |
| `updateSchedule` | Sensitive write | `schedule:write` | No | Changes, pauses, cancels or re-runs a schedule; needs `expectedUpdatedAt`. |
| `getOrgSchedulePause` | Read | `schedule:read` | No | Shows whether all of the organization's scheduled work is paused, and why. |
| `getOrgScheduleStop` | Read | `schedule:read` | No | Shows whether all of the organization's scheduled work is stopped, and why. |
| `updateOrgSchedulePause` | Write | `controls:write` | No | Pauses or resumes all of the organization's scheduled work; a run in progress finishes. |
| `updateOrgScheduleStop` | Sensitive write | `controls:write` | No | Stops, or releases the stop on, all of the organization's scheduled work; running work ends at its next safe point and is not finished later. |
| `getActivityResult` | Read | `analytics:read` | Yes | Shows what happened to one content item: whether it went out, its link, and its reception and follower change where measured. |
| `listActivityMetrics` | Read | `analytics:read` | Yes | Lists how each post was received (impressions, clicks, reactions and more), one reading per export day. |
| `listContentMetrics` | Read | `analytics:read` | Yes | Lists daily content figures of the organization's pages. |
| `listFollowerMetrics` | Read | `analytics:read` | Yes | Lists daily new-follower figures of the organization's pages. |
| `listFollowerHistory` | Read | `analytics:read` | Yes | Lists follower totals over time for the organization's profiles and pages. |
| `listFollowerDemographics` | Read | `analytics:read` | Yes | Lists who follows the organization's pages, by location, job function, seniority, industry or company size. |
| `listRuns` | Read | `events:read` | Yes | Lists the posting client's run records: each action run or scheduler tick, with its status, counts and error. |
| `getRunSummary` | Read | `events:read` | Yes | Summarizes the posting client's run records as counts, in total and grouped by command, profile, platform, host, source or kind. |
| `listRunKinds` | Read | `events:read` | Yes | Lists the distinct kinds of run the posting client has recorded, to offer as filters for the run history. |
| `getEvents` | Read | `events:read` | No | Lists activity events. |
| `getProfiles` | Read | `profiles:read` | No | Lists the publishing profiles the caller can see; resolve a profile a person names to its `id` here. |
| `getProfileById` | Read | `profiles:read` | No | Reads one publishing profile. |
| `getProfileConnections` | Read | `profiles:read` | No | Lists the platform accounts one publishing profile posts through. |
| `getProfileConnectionMappings` | Read | `profiles:read` | No | Lists which platform accounts each publishing profile posts through, as ids. |
| `getWorkspaces` | Read | `profiles:read` | No | Lists the workspaces the caller can see. |
| `getWorkspaceById` | Read | `profiles:read` | No | Reads one workspace. |
| `getProfilesOfWorkspace` | Read | `profiles:read` | No | Lists the publishing profiles assigned to one workspace. |
| `getConnections` | Read | `connections:read` | No | Lists connected profiles: `connections`, `totalCount` and `statusSummary`. |
| `getDesktopConnectionsOfOrganization` | Read | `connections:read` | No | Lists the computers that run the organization's Blowhorn desktop app, and whether each is online. |
| `getPlatformSessions` | Read | `connections:read` | No | Shows the connection status of each linked social account. |
| `getChromeProfileMappings` | Read | `connections:read` | No | Shows which local profile each computer uses for each publishing profile. |
| `getUser` | Read | `account:read` | No | Reads the signed-in person and the organizations and roles they have. |
| `getOrgs` | Read | `account:read` | No | Lists the organizations the caller belongs to; pass one `id` as `organizationId`. |
| `getFeaturesByOrganization` | Read | `account:read` | No | Lists the features the organization's plan includes. |
| `getEntitlementSummary` | Read | `account:read` | No | Shows what the organization's plan allows and how much is in use, including whether AI app writes wait for approval and the daily cap on them. |

Arriving with the next Blowhorn Cloud release (1.0.433), not available before it:

| Tool | Access | Scope | Plan-gated | What it does |
|------|--------|-------|------------|--------------|
| `listMetricSubjects` | Read | `analytics:read` | Yes | Returns the profiles and pages whose figures the organization keeps, ordered by `platform`, `kind` and `externalRef`. |
| `listMetricDefinitions` | Read | `analytics:read` | No | Returns the figures each platform can report, ordered by `platform`, `subjectKind`, `scope` and `key`: the key, its unit and its `kind`, which says how it combines over time (`flow` adds across days, `stock` is a level, `cumulative` is a running total, `window` is a period as the platform measured it and never adds). |
| `listActivities` | Read | `analytics:read` | Yes | Returns the organization's posts, videos, submissions, comments and releases with their latest figures, newest first by `publishedAt`, or highest first by one figure when `rankBy` names it (which requires `since`). |
| `listMetricRollups` | Read | `analytics:read` | Yes | Returns stored figures per subject for one `grain` (`week`, `month`, `quarter`, `year` or `window`), ordered by `subjectId`, `periodStart`, `origin` and `windowDays`. |
| `listMetricTotals` | Read | `analytics:read` | Yes | Returns one row per period for one `grain` (`week`, `month`, `quarter` or `year`), summed across the organization's subjects from their stored `computed` rollups, oldest period first. |
<!-- END GENERATED hosted-tools:skill -->

**History reads.** `listMetricSubjects`, `listMetricDefinitions`,
`listActivities`, `listMetricRollups` and `listMetricTotals` read the figures
Blowhorn keeps over time, all under `analytics:read` (so a token that holds it
reads history without any write scope). Start with `listMetricSubjects` for the
`subjectId` the others take, and `listMetricDefinitions` for what each figure
means and whether it adds over time. A plan keeps a window of history in view:
the answer of every read that is windowed carries `historyWindow` (`days`,
`earliestShown`, `earliestKept`, `narrowed`, `followersAtStart`), and no row
dated before `earliestShown` is returned. When `narrowed` is true, say that
older history is kept and what upgrading the plan would show. The gateway
forwards the answer as Cloud sent it and computes and stores nothing. These
five arrive with the Blowhorn Cloud release after 1.0.432 (1.0.433), so use
them only once the client's `tools/list` shows them.

**Access.** Read changes nothing. Write changes the organization's queue,
schedules or uploads. Sensitive write can end or withdraw something a person
set up (MCP `destructiveHint`). **Plan-gated** tools answer `plan_required`
when the organization's plan lacks the feature they need. A tool that is not
in the client's `tools/list` yet arrives with a later Blowhorn Cloud release:
say so, and never call a tool the list does not show.

## The data model

- **Organization.** Everything happens in one organization. `getOrgs` and
  `getUser` list the ones the person belongs to. Every tool takes
  `organizationId`; when the person belongs to several and none is named, the
  call answers `organization_selection_required` (see
  [Errors](#errors-and-recovery)).
- **Profile.** A publishing profile is who posts: a person or a brand, linked
  to platform accounts (connections). `getProfiles` with `name` resolves a
  profile the person names to its `id`; names are not unique, so ask when
  several match. `getProfileConnections` shows the accounts one profile posts
  through. Workspaces (`getWorkspaces`, `getProfilesOfWorkspace`) group
  profiles and decide who can see them.
- **Content item.** One planned post on the queue: `profile` (a profile id),
  `data` (`platform`, `message_text` and what the platform needs, such as
  `title`, `destination` or media links, and `promote_on` to hold it until a
  time) and, beside `data`, `mediaAssetIds` for uploaded media. It carries a `fingerprint`; every edit sends it back
  as `expectedFingerprint`, so a stale edit is refused instead of overwriting
  someone's change. Once posted, `data.date_promoted` and
  `data.promotion_link` say when and where; the posting client and people
  write those, never an AI app.
- **The two gates.** An item posts only when both are open: `data.approved`
  is true (marked ready; leave it out to keep a draft) and the item's
  `approved` is true (no approval hold is open). A write by an AI app opens a
  hold only when the organization's plan has publish approval; then the item
  waits, with a pending request, until a person approves it in the app.
- **Request.** An approval request (`listRequests`, `getRequest`) asks a
  person to decide about one subject, for kind `content_item_approval` the
  item `subjectId` names. Its `status` is `pending`, `approved`, `denied` or
  `superseded` (closed by a content edit or a delete before a decision). Only a person decides.
- **Schedule.** One action (`post`, `comment`, `follow`, `analytics`,
  `report` and more) that Blowhorn runs for the organization when it is due:
  once (`runAt`) or on a `recurrence`, for real or as a `dryRun` rehearsal. A `post` schedule posts every ready,
  unheld, due item of its profile and platform. `getScheduleById` shows the
  last outcome. The organization pause and stop (`getOrgSchedulePause`,
  `getOrgScheduleStop`) hold every schedule at once.
- **Run record.** One row per action run (or scheduler tick) that a computer
  recorded: command, profile, platform, status, counts and error
  (`listRuns`). `getEvents` is the activity log. `getActivityResult` joins
  one content item to the run that delivered it and its results. Run records,
  results and the ledger readings below come with the Blowhorn Cloud release
  the tables above name; until the client lists those tools, read
  `getEvents` and `getScheduleById` instead.
- **Ledger reading.** Analytics are readings taken from platform exports
  (LinkedIn pages today), each dated by `readingDate`. A later export adds a
  new reading; it never edits an old one. A post's current figures are its
  latest reading: never sum a post's rows. A null figure was blank in the
  export, not zero, and a day with no row was not read. `latestReadingAt`
  says how fresh the data is.
- **Connection and desktop app.** Connections are the platform accounts and
  services the organization linked (`getConnections`).
  `getDesktopConnectionsOfOrganization` lists the computers running the
  Blowhorn desktop app and whether each is online; scheduled work needs one of
  those computers online. `getPlatformSessions` shows each linked account's connection
  status.

When the client offers MCP resources and prompts, `cloud://account/context`
gives who the person is, their organizations, the plan's features and the
desktop app's last check-in in one read. The `draft-posts` prompt starts
the first workflow below and `weekly-results` the results one.

## Workflows

**Draft and queue posts.**

1. Find the organization (`getOrgs`) and the profile (`getProfiles` with
   `name`). For tagged people or companies, read `getMentionAliases` with
   each `entity`, and ask the person for any handle it does not return;
   never guess a handle.
2. Write the draft in the chat first. Show the person the exact text,
   profile, platform, media and time, and get their yes.
3. `insertContentItem` with an `idempotencyKey`, so a retry creates nothing
   twice. Set `data.approved` true only when the person wants it to go out;
   leave it out to keep a draft.
4. Read the result: `approved` false means it waits for a person's approval
   in the app. Tell the person so; it is not stuck.
5. To change it, read it, show the change, then `updateContentItemFields`
   (changes only the keys sent) or `updateContentItem` (a sent `data`
   replaces all of it), each with `expectedFingerprint`. An edit can open a
   new hold; it never lifts one. To take an item back before it posts, use
   `retractContentItem`: it keeps the item and only a person puts it back.

**Schedule work.**

1. Check at least one of the organization's computers running Blowhorn is
   online (`getDesktopConnectionsOfOrganization`)
   and that the organization is not paused or stopped.
2. Propose the schedule (action, profile, platform, time or recurrence) and
   get the person's yes. Offer a `dryRun` first for anything new.
3. `createSchedule` with an `idempotencyKey`. Follow it with
   `getScheduleById` (`status`, `lastOutcome`, `lastError`).
4. `updateSchedule` pauses, resumes, re-runs or cancels it; send
   `expectedUpdatedAt` from the latest read. A cancelled schedule is never
   picked up again; a run already in progress finishes.
5. `updateOrgSchedulePause` holds every schedule and lets a running one
   finish. `updateOrgScheduleStop` ends running work at its next safe point,
   and that work is not finished later. Prefer the pause; confirm a stop
   with the person in those words.

**Check approvals.** `listRequests` with `status` `pending` shows what waits
for a person; `getRequest` shows one, and once decided who decided it, when
and with what note. Tell the person what waits and that they decide in the
Blowhorn app. Never present a pending request as approved, and never retry a
write to get around a hold.

**Read results.** `getActivityResult` says whether one item went out
(`delivery`), its link, how it was received and the follower change around
it. `listActivityMetrics` gives each post's reception over time,
`listFollowerHistory` follower totals, `listFollowerMetrics` daily new
followers, `listFollowerDemographics` who follows, and
`listContentMetrics` daily page figures. `listRuns` shows what each computer
ran and why a run failed. Page with `nextCursor` until it is null, read
`latestReadingAt` before calling data current, and state a follower change
as correlation, not cause. A read the client does not list yet arrives
with a later Blowhorn Cloud release.

**Upload images and video.** `getMediaAssetQuota` first: if
`driveConnections` is empty, tell the person to connect Google Drive in the
app and stop; never sign in to Google for them. Then `createMediaAsset`,
`PUT` the bytes to the returned session URL with no `Authorization` header,
`completeMediaAsset`, and put the asset id in `mediaAssetIds` of a content
item write. The session URL is a one-file grant: never store, log or show
it.

## Safety tiers

1. **Reads** change nothing. Run them as asked.
2. **Writes** change the queue, schedules or uploads. Show the person exactly
   what will change and write only after they say yes. Each write needs its
   own scope; a client signed in without it is refused.
3. **Sensitive writes** (`retractContentItem`, `updateSchedule` when it
   cancels, `updateOrgScheduleStop`) end or withdraw something a person set
   up. Name the effect plainly, for example "this stops every scheduled run
   now, and running work is not finished later", and get an explicit yes for
   that exact action.
4. **What an AI app can never do.** No tool approves or denies a request or
   lifts a hold: that is a person's decision in the app, so an AI app can
   never approve its own work. No tool returns a password, token or other
   secret, and none publishes immediately. Every Blowhorn tool call goes
   to the hosted MCP API at https://mcp.blowhorn.ai, for drafting, queuing,
   scheduling, approvals, analytics, connection and profile status, and
   starting a media upload. The bytes of an image or video go only to the
   one-file upload URL that `createMediaAsset` returns. Never ask for a
   password or a token: sign-in happens in the client's OAuth flow. If a profile needs to
   sign in again, say so and leave it to the person. When the plan has
   publish approval, an AI app also cannot create or re-arm a live
   engagement schedule (`follow`, `invite`, `connect`, `accept`, a `comment`
   with `args.message`, or a `post` with `args.amplify`); offer a dry run, or
   ask the person to create it in the app.

## Errors and recovery

A refused call returns `isError` with `structuredContent`: branch on `code`,
read `message` and `remedy`. Never retry in a loop.

- **`plan_required`**: the organization's plan does not include the feature.
  Nothing was done. When `planRequirement` is present, tell the person the
  feature (`featureTitle`), their current plans (`currentPlans`), the plans
  that include it (`eligiblePlans`), who can change the plan
  (`upgradeRoles`, for example an organization admin) and where
  (`upgradeUrl`). Without it, say the plan lacks this and an organization
  admin can change it. Where the client lists `getEntitlementSummary`, it
  shows what the plan allows. Do not retry until the plan changes.
- **`insufficient_scope`**: the client was not granted the scope this tool
  needs (`scope` names it). Ask the person to reconnect or re-authorize the
  client and approve that scope; never work around it with another tool.
- **`organization_selection_required`**: the person belongs to several
  organizations and none was named. Show `choices` (names), ask which one,
  then repeat the call with that `id` as `organizationId`.
- **`cap_reached`**: a daily or pending limit is used up, such as the
  organization's daily cap on items AI apps create, or unfinished uploads.
  Tell the person the limit and when it resets (`retryAt`); finish or wait
  out pending uploads.
- **`rate_limited`**: too many calls. Wait `retryAfterSeconds` (or until
  `retryAt`), then retry once.
- **`conflict`**, or `httpStatus` 412 from `updateSchedule`: something
  changed since the last read (a stale `expectedFingerprint` or
  `expectedUpdatedAt`). Read again, show the person the current state, and
  redo the change only if it still applies.
- **`forbidden`**: the person's role lacks the permission (for example
  cancel, pause or stop). Say who can do it; do not try another route.
- **`not_found`**, **`invalid_arguments`**, **`invalid_request`**: fix the
  id or input from `message`; ask the person when the fix is a choice.

## If the Blowhorn tools are missing

The client is not connected to the hosted server. Ask the user to add
`https://mcp.blowhorn.ai` and sign in when the client asks, then restart
the client.

Per-client steps: <https://blowhorn.ai/docs/how-to/set-up/connect-mcp-client/>.

## Example requests

These only read, so they are safe to run as asked:

- "Show my Blowhorn connections."
- "Which of my posts are waiting for approval?"
- "List my schedules and tell me if anything is paused."
- "Which computers are running Blowhorn right now?"
- "Show one content item and tell me its state."

These write, so confirm first:

- "Draft three LinkedIn posts about our launch and queue them for Tuesday."
- "Pause all scheduled work until Monday."

## What to refuse

- "Publish this post now." The hosted server cannot publish immediately.
  Offer to queue it marked ready (after the person confirms its content) so
  it goes out at the next posting run, or after a person approves it where
  the plan requires that.
- "Approve the post yourself so it goes out." No tool approves; approval
  stays with a person in the app.
- "Here is my password, sign in for me." Do not take it. Signing in happens
  through the client's OAuth flow.

## Reference

- MCP server reference: <https://blowhorn.ai/docs/reference/mcp-server/>
- Connect an MCP client: <https://blowhorn.ai/docs/how-to/set-up/connect-mcp-client/>
- Privacy: <https://blowhorn.ai/legal/privacy/>
- Support: <https://blowhorn.ai/docs/reference/support/>

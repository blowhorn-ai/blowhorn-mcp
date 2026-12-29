# Blowhorn MCP Server

[![M8ven Score](https://m8ven.ai/badge/mcp/blowhorn-ai-blowhorn-mcp-yv9x23)](https://m8ven.ai/mcp/blowhorn-ai-blowhorn-mcp-yv9x23?s=readme)

[Blowhorn](https://blowhorn.ai/) is an AI-native social media manager. Connect
your MCP client to the hosted server at <https://mcp.blowhorn.ai>. `https://mcp.blowhorn.ai/mcp` still works for setups saved before December 2026. It is
streamable HTTP. You sign in with your Blowhorn account through OAuth, and
the client registers itself, so there is no key to copy and nothing to run
on your own computer.

<!-- BEGIN GENERATED hosted-tools:summary: scripts/generate.js writes this from hosted/schemas/hosted-mcp-tools.json; edit that file and run make generate -->
At Blowhorn Cloud 1.0.429 and later the hosted server lists 47 tools. 37 read: `listContentItems`, `getContentItem`, `getMentionAliases`, `getMediaAssetQuota`, `listMediaAssets`, `getMediaAsset`, `listRequests`, `getRequest`, `listSchedules`, `getScheduleById`, `getOrgSchedulePause`, `getOrgScheduleStop`, `getActivityResult`, `listActivityMetrics`, `listContentMetrics`, `listFollowerMetrics`, `listFollowerHistory`, `listFollowerDemographics`, `listRuns`, `getRunSummary`, `listRunKinds`, `getEvents`, `getProfiles`, `getProfileById`, `getProfileConnections`, `getProfileConnectionMappings`, `getWorkspaces`, `getWorkspaceById`, `getProfilesOfWorkspace`, `getConnections`, `getDesktopConnectionsOfOrganization`, `getPlatformSessions`, `getChromeProfileMappings`, `getUser`, `getOrgs`, `getFeaturesByOrganization` and `getEntitlementSummary`. Ten write: `insertContentItem`, `updateContentItem`, `updateContentItemFields`, `retractContentItem`, `createMediaAsset` and `completeMediaAsset` need the `content:write` scope; `createSchedule` and `updateSchedule` need the `schedule:write` scope; `updateOrgSchedulePause` and `updateOrgScheduleStop` need the `controls:write` scope. The next Blowhorn Cloud release (1.0.433) adds five reads: `listMetricSubjects`, `listMetricDefinitions`, `listActivities`, `listMetricRollups` and `listMetricTotals`. They are not available before that release. [Tools](#tools) lists what each does, the scope each names and which ones need a feature of the organization's plan.
<!-- END GENERATED hosted-tools:summary -->

With the read tools an agent can review your organizations, publishing
profiles and workspaces, your connected accounts and computers, your content
queue, schedules and approval requests, your activity and your uploaded
media. The writes queue, edit and retract content, create and change
schedules, pause or stop all scheduled work, and upload an image or video
(see [Upload images and video](#upload-images-and-video)). Everything goes
out on your own schedule from the Blowhorn desktop app: no tool publishes
directly. A queued item posts only when it is marked ready and no approval
hold is open; if your organization's plan includes approval before
publishing, an AI app's write waits for a person to approve it in the app,
and no tool approves or denies a request. Tool results never carry
passwords or sign-in tokens; the upload session URL that `createMediaAsset`
returns is a one-file grant, so never store, log or show it.

Reference: <https://blowhorn.ai/docs/reference/mcp-server/>.
Setup notes: <https://blowhorn.ai/docs/how-to/set-up/connect-mcp-client/>.

## Connect

### Claude Code

```bash
claude mcp add --transport http blowhorn https://mcp.blowhorn.ai
```

Or install it as a Claude Code plugin from this repo, which also adds the
[Blowhorn skill](skills/blowhorn/SKILL.md). The plugin connects to the same
hosted server:

```text
/plugin marketplace add blowhorn-ai/blowhorn-mcp
/plugin install blowhorn@blowhorn
```

### Claude Desktop

Add it as a custom connector. Open Customize, then Connectors, choose Add,
then Add custom connector, and enter `https://mcp.blowhorn.ai`. Sign in with
your Blowhorn account when Claude asks. On a Team or Enterprise plan, an
owner adds the connector first under Organization settings, then Connectors.

Do not put it in `claude_desktop_config.json`. That file only starts local
commands, and Claude Desktop skips an entry with a URL and no command.

### Cursor and Grok Bot

Without the plugin, add the server to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "blowhorn": {
      "url": "https://mcp.blowhorn.ai"
    }
  }
}
```

This repo is also a Cursor and Grok Bot plugin (`.cursor-plugin/plugin.json`
and `.cursor-plugin/mcp.json`). The plugin bundles the hosted MCP server and
the [Blowhorn skill](skills/blowhorn/SKILL.md).

- **Reads and guarded writes.** The plugin offers the hosted server's tools,
  listed in [Tools](#tools) with the scope each needs. The reads review
  organizations, profiles, connections, content, schedules, approval
  requests, activity and uploaded media. The writes queue and edit content,
  which goes out on the person's own schedule from the Blowhorn desktop app
  (or waits for a person's approval, where the organization's plan includes
  approval), create and change schedules, pause or stop scheduled work, and
  upload an image or video through the person's Google Drive
  ([how](#upload-images-and-video)). The server cannot publish directly or
  approve. Content writes are limited by a daily cap per organization on
  items created by AI apps (`cap_reached`), take idempotency keys, and edits
  require `expectedFingerprint` in their input. The bundled skill covers the
  workflows, the safety tiers and how to recover from each tool error.
- **`getConnections` counts.** A page carries `connections`, `totalCount` and
  an optional `statusSummary` (connections counted by status). When you set
  `kind`, `status` or `type`, `statusSummary` is counted over the same
  filtered set as `connections` and `totalCount`, so its values add up to
  `totalCount`. A filter that matches nothing returns `totalCount` 0 and a
  `statusSummary` of zeros, or none at all, never the counts of other kinds.
  Until Cloud ships that for every filter, a filtered `statusSummary` can
  still count every kind (blowhorn-mcp#70): read `totalCount` and
  `connections` for the filtered answer.
- **Sign-in.** Sign in with your Blowhorn account through OAuth when the
  client asks. The plugin's MCP file is only the hosted URL: no API keys, no
  headers and no variables.
- **Usage.** Ask the agent things like "Show my Blowhorn connections." or
  "List my schedules."
- **Links.** [Docs](https://blowhorn.ai/docs/reference/mcp-server/),
  [setup](https://blowhorn.ai/docs/how-to/set-up/connect-mcp-client/),
  [privacy](https://blowhorn.ai/legal/privacy/),
  [terms](https://blowhorn.ai/legal/terms/) and
  [support](https://blowhorn.ai/docs/reference/support/).

To try the plugin locally, copy it (a real directory copy, not a symlink to
somewhere outside that folder) into Cursor's local plugins folder, then
reload the window:

```bash
mkdir -p ~/.cursor/plugins/local/blowhorn
cp -R .cursor-plugin skills assets ~/.cursor/plugins/local/blowhorn/
```

Installing from the Cursor Marketplace is planned, and Blowhorn is not listed
there yet.

### GitHub Copilot CLI

Install the plugin from this repo's marketplace. The install bundles the
hosted MCP server and the [Blowhorn skill](skills/blowhorn/SKILL.md):

```bash
copilot plugin marketplace add blowhorn-ai/blowhorn-mcp
copilot plugin install blowhorn@blowhorn
```

The catalog is `.github/plugin/marketplace.json` in this repository.
Enterprise managed settings can block the plugin. The Agent Plugins MCP
config is the repo-root `mcp.json`, with `type` `streamable-http` and the
hosted URL.

To try this repo before publishing it, run `copilot plugin install ./` from
the repo root. Copilot CLI caches plugin components, so run that install
again after you edit them. The install to share is the marketplace one above.

### VS Code

In your workspace's `.vscode/mcp.json`:

```json
{
  "servers": {
    "blowhorn": {
      "type": "http",
      "url": "https://mcp.blowhorn.ai"
    }
  }
}
```

### Gemini CLI

```bash
gemini extensions install https://github.com/blowhorn-ai/blowhorn-mcp
```

The extension's MCP entry is the hosted URL. Sign in when Gemini asks.

### Cline

Follow [llms-install.md](llms-install.md). Add the hosted URL, then sign in
when Cline asks.

### Arcade

Register the hosted server as a [Remote MCP](https://docs.arcade.dev/en/operate/governance/remote-mcp-servers) server. Arcade cannot proxy the stdio npm launcher, so use the hosted URL only.

1. Open [Arcade servers](https://app.arcade.dev/servers), choose Add Server, then Remote MCP.
2. Set the ID to `blowhorn` and the URI to `https://mcp.blowhorn.ai` (Streamable HTTP).
3. Under Advanced settings, choose OAuth2 authorization. Leave Client ID, Client Secret, Authorization URL and Token URL empty so Arcade uses dynamic client registration with PKCE, the same pattern as [Arcade's Atlassian remote MCP guide](https://docs.arcade.dev/en/operate/governance/remote-mcp-servers/atlassian).
4. Save, complete the Blowhorn OAuth sign-in, then pick the tools in an MCP Gateway.

[Tools](#tools) lists every hosted tool and the scope each needs. The content writes save content that goes out on the person's own schedule from the Blowhorn desktop app, and the media writes upload a file through the person's Google Drive. Arcade uses the tools; the server's resources and prompts are for clients that offer them, and it asks for no sampling. This is a connection you add in your Arcade project. It is not a public Arcade catalog listing.

### Muse

A listing in Muse's connector directory is planned, and Blowhorn is not
listed there yet
([blowhorn-mcp#104](https://github.com/blowhorn-ai/blowhorn-mcp/issues/104)).
Until then, add it as a custom connector. These steps were checked in the
Muse app 15.1 on macOS:

1. In a Muse chat, ask Muse to add a custom MCP connector with the URL
   `https://mcp.blowhorn.ai`. Settings, Connectors has no add button for a
   custom connector, so the chat is where you add it.
2. Choose Connect on the connector card Muse shows.
3. Your browser opens the Blowhorn sign-in. Sign in with your Blowhorn
   account and allow Muse on the consent screen.
4. Back in Muse, allow it to share information with blowhorn.ai.

The connector then shows under Settings, Connectors, Connected as
"Blowhorn - Custom", with Disconnect.

## Upload images and video

An agent can attach an image or video to a content item. The bytes go from
the agent straight to the person's own Google Drive; Cloud never carries
them. The media tools are `getMediaAssetQuota`, `listMediaAssets` and
`getMediaAsset` (reads) and `createMediaAsset` and `completeMediaAsset`
(writes; [Tools](#tools) names the scope each needs). Only the `gdrive`
backend is served.

**Before the first upload.** The person connects Google Drive once, in a
browser, through `GET /api/integrations/gdrive/authorize` on the same Cloud
host they are signed in on (production and staging are different hosts, and a
connection on one is not on the other). The agent cannot do this step and
never signs in to Google.

**The flow.**

1. `getMediaAssetQuota` lists the limits below and `driveConnections`, the
   caller's own live Drive connections (an empty array, never null, when there
   is none). `connectionId` is optional on create: omitted, the caller's
   single live Drive connection is used. None named and none exist is `404`
   `meshery_cloud-3880`; several and none named is `400` `meshery_cloud-3871`,
   so pass one `id` from `driveConnections`.
2. `createMediaAsset` with `contentType`, `bytes`, `sha256`,
   `locationStripped` (`false` unless the agent removed location metadata
   before hashing) and `backend` `gdrive`. It answers a `pending` asset and an
   `upload` object: a Google resumable session `url`, `headers` and
   `expiresAt`.
3. `PUT` the bytes to that session URL in one request, with the `Content-Type`
   from `upload.headers` and **no `Authorization` header**. Cloud is not in
   this path. The session URL is a one-file grant: never store it, log it or
   put it in a content item.
4. `completeMediaAsset` checks the stored file against the declared size, type
   and SHA-256 and makes the asset `ready`. Completing a `ready` asset again
   is `200` and changes nothing, so a retry is safe. A `409`
   `meshery_cloud-3881` means the file is not in Drive yet: the asset stays
   `pending`, retry after the upload finishes.
5. `insertContentItem` or `updateContentItem` with `mediaAssetIds`: at most 20
   distinct `ready` assets of the organization, or the write is `400`
   `meshery_cloud-3879`.
6. **The item goes out on the person's schedule.** The Blowhorn desktop app
   posts it; there is no hosted approve or post tool. Where the
   organization's plan includes approval, a person approves it in the app
   first.

`updateMediaAsset`, delete, download and the signed content relay are not
hosted tools: changing retention can shorten it, which acts as a delete, and
a download URL is a bearer grant that an AI app must not hold. A `rejected`
or `expired` asset, or one past its `retainUntil`, answers `409`
`meshery_cloud-3874` to a complete.

**Limits** (defaults; `getMediaAssetQuota` is the source of truth for the
caller):

| Limit | Default |
|-------|---------|
| Content types | `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/heic`, `video/mp4`, `video/quicktime`, `video/webm` |
| Largest image | 20 MiB |
| Largest video | 2 GiB (the schema also caps one `PUT` at 5 GiB) |
| Upload window | 86400 seconds from create |
| Retention | 30 days by default, 90 days at most |
| Storage per organization | 50 GiB (`bytesLimit`; 0 means no limit). `bytesUsed` is `null` when it could not be measured, never a made-up 0 |
| Pending uploads | 10 per OAuth client and 25 per user (0 means no cap) |
| Request rate (`media_assets`) | 10 requests per second, burst 200 |

Past a pending cap, create answers `429` `meshery_cloud-3882` with
`Retry-After: 60`. Complete or wait out the pending assets, then retry.

**Errors** (`meshery_cloud-3870` to `meshery_cloud-3882`):

| Code | HTTP | Meaning |
|------|------|---------|
| `meshery_cloud-3870` | 400 | The id in the path is not a UUID |
| `meshery_cloud-3871` | 400 | Invalid payload, including several Drive connections with none named |
| `meshery_cloud-3872` | 404 | Not found, or the caller is not a member of the organization |
| `meshery_cloud-3873` | 409 | The upload would exceed `bytesLimit` |
| `meshery_cloud-3874` | 409 | The asset's status does not accept the call |
| `meshery_cloud-3875` | 409 | Complete rejected the file for its size, type or checksum (the file is trashed) |
| `meshery_cloud-3876` | 502 | Google Drive refused or failed |
| `meshery_cloud-3877` | 403 | The content URL signature is bad or has lapsed |
| `meshery_cloud-3878` | 500 | A database, key or `SERVER_BASE_URL` failure |
| `meshery_cloud-3879` | 400 | A `mediaAssetIds` entry is not a live `ready` asset of the organization |
| `meshery_cloud-3880` | 404 | `connectionId` is not the caller's live Drive connection, or none was named and the caller has none |
| `meshery_cloud-3881` | 409 | Complete while the file is not in Drive yet: retry |
| `meshery_cloud-3882` | 429 | Too many pending uploads |

A token without the scope a media write needs is refused with `403`
`insufficient_scope` before any of these.

## Tools

The hosted server's tools at the newest production Blowhorn Cloud version
`hosted/schemas/hosted-mcp-tools.json` records, then the tools the next
release adds. The scope is the one Cloud's catalog names for each tool (the
operation's `x-mcp` scope in meshery/schemas). Every tool, reads included,
needs its scope: a token without it is refused with `403`
`insufficient_scope`, and the challenge names the scope to ask for, so a
client can step up. **Access**: Read changes nothing; Write changes the
queue, schedules or uploads; Sensitive write can end or withdraw something a
person set up (the tool's `destructiveHint`). **Plan-gated**: in an
organization whose plan lacks the feature the tool needs, the call answers
the `plan_required` tool error, which can name the plans that include it
and who can change the plan. No tool approves, denies or publishes.

<!-- BEGIN GENERATED hosted-tools:table: scripts/generate.js writes this from hosted/schemas/hosted-mcp-tools.json; edit that file and run make generate -->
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
<!-- END GENERATED hosted-tools:table -->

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

## Example prompts

These only read:

1. "Show my Blowhorn connections."
2. "Which of my posts are waiting for approval?"
3. "List my schedules and tell me if anything is paused."
4. "Show one content item and tell me its state."

These write, so the agent confirms with you first:

1. "Draft three LinkedIn posts about our launch and queue them for Tuesday."
2. "Pause all scheduled work until Monday."

## If the client does not connect

Sign in when the client opens the Blowhorn login. The URL has to be
`https://mcp.blowhorn.ai`. Then restart the client and look at its MCP
log.

More help: <https://blowhorn.ai/docs/reference/support/>

## Privacy Policy

You sign in to the hosted server with your Blowhorn account. Tool results
never carry passwords or sign-in tokens, and tool arguments are never logged.
The one-file upload session URL that `createMediaAsset` returns is a grant to
upload one file to your own Google Drive: never store, log or show it.

- Privacy policy: <https://blowhorn.ai/legal/privacy/>
- Terms: <https://blowhorn.ai/legal/terms/>
- Support: <https://blowhorn.ai/docs/reference/support/>

## Repository layout

Files marked generated are written by `make generate` from
[`listing/listing.json`](listing/listing.json) and `package.json`. Files
marked "regions" carry HTML comment blocks marked `BEGIN GENERATED
hosted-tools` (tool tables, tool counts, the Cloud version floors) that `make generate`
writes from
[`hosted/schemas/hosted-mcp-tools.json`](hosted/schemas/hosted-mcp-tools.json),
the one place the hosted tool list and each tool's scope live. Never
hand-edit a generated file or region: change the source and regenerate.
`make check` fails when they drift, and when the copy around a region states
a tool count or names a tool or scope the contract does not serve.

| Path | What it is | Generated |
|------|------------|-----------|
| `launcher/blowhorn-mcp.js` | The npm launcher | no |
| `lib/launcher-common.js` | Launcher core, shared with the private repo's blowhorn-axi launcher | no |
| `listing/listing.json` | The one source of truth for listing facts | no (source) |
| `server.json` | MCP Registry entry | yes |
| `plugins/claude/` | The Claude plugin, a self-contained folder for the Claude plugin directory: `.claude-plugin/plugin.json`, `.mcp.json`, and byte copies of the icon, `LICENSE` and `skills/blowhorn/SKILL.md` (`make check-plugin` holds it to the directory's rules). Only its `README.md` is hand-written | yes, except `README.md` |
| `.claude-plugin/marketplace.json` | Claude Code marketplace `blowhorn`, sourced from `plugins/claude` | yes |
| `.mcp.json` | Project-scoped hosted server for Claude Code opened in this repo | yes |
| `.cursor-plugin/plugin.json`, `.cursor-plugin/mcp.json` | Cursor plugin. The MCP config is the hosted URL | yes |
| `mcp.json` | Agent Plugins 1.0 MCP config (GitHub Copilot CLI). Streamable HTTP to the hosted server | yes |
| `plugin.json` | Agent Plugins 1.0 manifest (GitHub Copilot CLI) | yes |
| `.github/plugin/marketplace.json` | Copilot CLI marketplace `blowhorn` | yes |
| `gemini-extension.json` | Gemini CLI extension | yes |
| `glama.json` | Glama maintainers | yes |
| `README.md` | This file | regions |
| `skills/blowhorn/SKILL.md` | Agent skill, found by the Cursor, Copilot and Gemini packages, and the source of the Claude plugin folder's copy | regions |
| `llms-install.md` | Install steps for Cline | regions |
| `assets/` | Official Blowhorn app icon, SVG and 512x512 PNG | no |
| `schemas/*.schema.json` | Our schemas for listing.json, Cursor, Gemini, the Copilot marketplace and plugin mcp.json files | no |
| `schemas/vendor/` | Upstream schemas, byte for byte, with `SOURCES.json` | no (`make schemas-refresh`) |
| `scripts/` | generate, tools-docs (the hosted-tools regions), validate, check and schemas-refresh | no |
| `tools/` | Dev tooling package (Ajv), apart from the published package | no |
| `hosted/` | The public MCP edge, a transport proxy to Cloud's `/mcp`, its own package; see [hosted/README.md](hosted/README.md) | `hosted/README.md` has regions |

The hosted/ folder holds the public MCP edge, a transport proxy for the hosted server's `/mcp`; see [hosted/README.md](hosted/README.md).

## Development

```bash
make install   # dev tooling into tools/node_modules and hosted/node_modules
make generate  # rewrite the generated files and the hosted-tools regions of the docs
make check     # what CI runs: drift, schemas, copy rules, skill, docs facts, logo, plugin folder, tests, tarball, hosted/
```

`npm test` runs the same tests as `make test`; `npm run check` runs
`make check`. The dev tooling lives in `tools/` because the root package's
`"os": ["darwin", "win32"]` makes npm refuse to install anything at the root on any
other platform, and CI runs there too.

## Maintainers

Releases, npm publishing and the MCP Registry: see [MAINTAINERS.md](MAINTAINERS.md).

The `version` in `server.json`, and in every plugin and extension manifest,
is this package's version from `package.json`. The registry entry points
clients at the hosted server.

## License

Apache-2.0. See [LICENSE](LICENSE).

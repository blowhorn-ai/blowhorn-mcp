# Changelog

All notable changes to this repo. Versions are the `blowhorn-mcp` npm
launcher's, which every listing file follows.

## 1.6.0

- Hosted error codes: the gateway's error codes now name their component
  `blowhorn-mcp`, the component blowhorn-ai/blowhorn's registry uses for the
  stdio server too, and codes 1000 to 1014 are published there (1000 to 1009
  retired, 1010 to 1014 live). Codes 1015 to 1022 are that registry's, reserved
  here so the gateway never allocates them. A rate-limited call's error data
  therefore names `blowhorn-mcp` where it named `mcp`.

- Hosted tool contract: add the `history-reads` floor (production 1.0.433) with the five analytics
  history reads Cloud now serves under `analytics:read`: `listMetricSubjects`,
  `listMetricDefinitions`, `listActivities`, `listMetricRollups` and
  `listMetricTotals`. Their entries come from Cloud's generated tool catalog.
  The gateway stays a forwarder: a proxy test holds a narrowed
  `listMetricRollups` answer, with its `historyWindow`, to come back as
  Cloud's exact bytes. The generated docs and the skill
  say so, and list 52 tools from that release.

## 1.5.2

- Claude plugin: drop the unrecognized `privacyPolicyUrl` field from the
  generated plugin manifest, and describe every Blowhorn tool call as going
  to the hosted MCP API at https://mcp.blowhorn.ai, including starting a
  media upload, with file bytes going only to the one-file upload URL that
  `createMediaAsset` returns. The generated tool summaries describe
  connection and profile status, and schedules as work Blowhorn runs.

- Hosted tool contract: add the `run-summary` floor (production 1.0.429) with
  `getRunSummary` and `listRunKinds`, the two reads production Blowhorn Cloud
  has listed since 1.0.429. The scheduled hosted smoke had failed
  `user-token-tools-list` on production every day since 2026-12-23 with those
  two as extra tools. Staging still serves the 45 of the `results` floor, and
  staging is held to whichever recorded set its list equals, so staging keeps
  passing. The generated docs now list 47 tools.

- Hosted gateway: allow `Mcp-Protocol-Version` in the OAuth metadata CORS
  preflight, which MCP clients send when they fetch that metadata (#163).
- Hosted gateway: the landing page's `Vary` header lists `Accept`,
  `Sec-Fetch-Mode` and `Authorization`, every header that selects between
  the landing page and the 401 OAuth challenge, so a shared cache no longer
  serves the landing page to a request that should get the challenge (#165).
- npm launcher: check for a node shebang by reading only the first 200 bytes
  of each candidate, instead of reading the whole file (#158).
- Schema refresh: `schemas-refresh` and `hosted/scripts/schemas-refresh.js`
  download, parse and hash every vendored file before writing any of them, so
  a failed refresh leaves the tree as it was (#167, #168).

- Claude plugin README: says what to ask, which requests change something,
  and what the plugin sends and where, including media uploads to the
  person's own Google Drive (#5).

## 1.5.1

- Hosted gateway: allow trace headers in hosted CORS preflight (#140).
- Hosted tool contract: the `results` floor (1.0.418) is released. Production
  Blowhorn Cloud serves its tools, so the floor drops `released: false` and
  the generated docs list `getActivityResult`, `listActivityMetrics`,
  `listContentMetrics`, `listFollowerMetrics`, `listFollowerHistory`,
  `listFollowerDemographics`, `listRuns` and `getEntitlementSummary` as
  available.
  The production hosted smoke had failed `user-token-floor-released` on
  every scheduled run since production reached that version.
- Hosted smoke: the test account sign-in listens on a loopback port the OS
  picks for each run and registers that exact redirect, instead of the fixed
  `http://127.0.0.1:8976/oauth/callback`. Two `make check` runs at once on
  one computer no longer fail the hosted smoke tests with `EADDRINUSE`.

- npm launcher: `package.json` `os` is now `["darwin", "win32"]`, so
  `npm install -g blowhorn-mcp` no longer stops with `EBADPLATFORM` on a
  win32 machine. The launcher already looks for the engine in the app's
  install folder there. macOS behaves as before; other platforms and win32
  on Arm stay unsupported.
- Claude plugin directory: the Claude plugin moves to its own minimal folder,
  `plugins/claude/` (the path to enter in the submission form), because the
  directory validator rejected the repo root. `scripts/generate.js` writes its
  manifest (no `icon` field; the directory reads `.claude-plugin/icon.png`),
  `.mcp.json` and byte copies of the icon, `LICENSE` and the skill; `make
  check` compares them as bytes. A new `make check-plugin` enforces the
  directory's folder rules. The root `.claude-plugin/plugin.json` is gone; the
  marketplace entry's source is `./plugins/claude`, so the install line is
  unchanged.
- Gemini CLI extension: the hosted server entry in `gemini-extension.json`
  now says `"type": "http"`, so Gemini CLI connects over Streamable HTTP
  and never falls back to SSE. Without `type`, Gemini CLI tries Streamable
  HTTP first and retries as SSE when that fails. The schema adds `type`,
  `migratedTo` and `plan` from the current extension reference.
- Claude plugin directory readiness (#5): the npm launcher moves from
  `bin/blowhorn-mcp.js` to `launcher/blowhorn-mcp.js`, because claude.ai
  refuses a plugin with files in `bin/`. The installed command is still
  `blowhorn-mcp`. The plugin manifest gains `privacyPolicyUrl` (the
  listing's privacy URL) and the listing logo ships as
  `plugins/claude/.claude-plugin/icon.png` (no manifest `icon` field), and
  `claude plugin validate plugins/claude` now reports nothing.
- Hosted tool contract catches up with Cloud: `hosted/schemas/hosted-mcp-tools.json`
  records every tool Cloud's catalog serves, each with its scope, a
  `sensitive` flag (its destructive hint) and a `planGated` flag, and two
  floors production already serves (`schedule-controls` at 1.0.415,
  `profiles-approvals` at 1.0.416). The hosted smoke had failed on both
  production and staging since 1.0.415 because the contract stopped at the
  15 tools of 1.0.412. A new `results` floor at 1.0.418 is marked
  `released: false` (schema and `scripts/tools-contract.js` rule: only the
  highest floor may be): staging and Cloud master serve it, production does
  not yet, so the production smoke keeps checking what production serves, the
  docs list its tools as arriving with the next Blowhorn Cloud release, and
  `*-floor-released` fails once production reaches it until the field is
  dropped. The smoke also holds `destructiveHint` to `sensitive`.
- Docs: the generated tool tables gain Access (Read, Write, Sensitive write)
  and Plan-gated columns and a table of the tools the next release adds. The
  Blowhorn skill is rewritten with workflows (draft and queue posts, schedule
  work, check approvals, read results, upload media), a data-model primer,
  safety tiers (what an AI app can never do) and recovery for each tool error
  code (`plan_required` with `planRequirement`, `insufficient_scope`,
  `organization_selection_required`, `cap_reached`, `rate_limited`). The
  README, llms-install, listing copy, `hosted/README.md` and the Tool
  contract section of MAINTAINERS.md follow, and stale claims go: read
  scopes are enforced, and the server offers resources and prompts.
- Docs: the README sets up Claude Desktop with a custom connector under
  Connectors, not a `claude_desktop_config.json` entry. Claude Desktop skips
  an entry with a URL and no command in that file.
- Docs: the Cline entry in `llms-install.md` sets
  `"type": "streamableHttp"`. Without it Cline falls back to its legacy SSE
  transport, which the hosted server does not speak.

## 1.5.0

- Launcher: the shared core `lib/launcher-common.js` gains additive,
  platform-aware exports for the blowhorn-axi launcher (private repo, through
  the submodule): `programFile`, `pathDirs`, `programCandidates`, `isProgram`,
  `findProgramOnPath`, `installDirs`, `findInstalledProgram`,
  `launcherLoop`/`LAUNCHER_ENV`, `passthroughProgram` and `npmCommand`. No
  existing export changes. This repository's own bin stays as it was
  (blowhorn-ai/blowhorn-mcp#121, refs blowhorn-ai/blowhorn#4703).

- Hosted smoke: a new floor, production 1.0.412, expects 15 tools: the
  read `getChromeProfileMappings` (scope `connections:read`), which must
  take `organizationId`. The scheduled smoke had failed on production since
  1.0.412 with `extra getChromeProfileMappings`. The generated tool tables
  and counts follow from the contract.
- Hosted smoke and release: staging has no floors and no minimum version.
  Staging reports `staging-<label>`, where the label is the pull request the
  deployed build previews, a release name or `latest`, and a label orders no
  builds (a preview of an older pull request can carry newer code, as
  `staging-6477` did). The smoke now requires staging's `tools/list` to
  equal one of the recorded sets exactly and says which; production still
  picks its set by version. The contract schema refuses a floor's `staging`
  key, the floors table drops its staging column, `check-cloud-version.js`
  is production only and refuses `--kind staging` with the reason, and
  `MIN_STAGING_CLOUD_VERSION` (`make publish`, `make cut-release`) and
  `publish.yml`'s `min_staging_cloud_version` input are gone.
- Docs: the README gains a Muse entry under Connect with the steps checked
  in the Muse app 15.1 on macOS (ask Muse in a chat to add a custom MCP
  connector, Connect, sign in, allow); the directory listing stays planned
  (blowhorn-mcp#104). "Tool results never carry secrets" was false for the
  one-file upload URL `createMediaAsset` returns; the README and listing now
  say results never carry passwords or sign-in tokens and treat that URL as
  a grant.

- Hosted gateway: a `resources/read` now spends the per-caller rate limit
  (60 a minute per token), sharing one budget with `tools/call`, because
  Cloud runs its own API routes for the caller to answer it
  (`cloud://account/context`, layer5io/meshery-cloud#6606). The list
  methods, `prompts/get`, `initialize` and `ping` stay free. A batch
  carrying either is still refused uncounted. The `method` key still counts
  however it is cased, and when any of two spellings names a counted
  method. The caller `429` answers the refused message's `id`, read the
  same way. Its log line now names the `method`. `resources/read` is not
  mapped to a tool error: Cloud answers a missing organization inside the
  resource. blowhorn-mcp-1010's descriptions say "tool calls and resource
  reads".
- Hosted docs: `hosted/README.md` describes what Cloud serves through
  the gateway unchanged: tool titles and annotations, and from
  layer5io/meshery-cloud#6606 output schemas, cursor paging, structured tool errors (`code`, `message`, `httpStatus`,
  `errorCode`, `retryAfterSeconds`, `retryAt`, `remedy`), the
  `cloud://account/context` resource and the `draft-posts` and
  `weekly-results` prompts. Cloud contract items 6 and 7 name the new
  methods and the parity rule for counting them.
- Hosted smoke: `tools/list` is read to its last page (following
  `nextCursor`, at most 20 pages). New feature-detected checks
  `*-tool-annotations`, `*-resources` and `*-prompts`: a Cloud that does
  not serve titles and annotations is a named skip, and one that does not
  advertise the `resources` or `prompts` capability is a named skip citing
  layer5io/meshery-cloud#6606; once served, every tool needs a title and
  annotations with `readOnlyHint` true on reads and not on writes,
  `resources/list` and `prompts/list` must list something, and a prompt with
  no required argument must answer.
- Hosted gateway: Cloud's `403` `insufficient_scope` step-up challenge, which
  every tool can now answer (layer5io/meshery-cloud#6604 gates reads by
  scope), gets the same `resource_metadata` rewrite as a `401`: it names
  this origin's RFC 9728 document for the path the client used (`/` or
  `/mcp`), so a client that re-authorizes from it targets the public
  resource, never Cloud's. `error`, `scope`, `error_description` and the
  body are kept byte for byte; a Bearer challenge on any other answer gets
  the same rewrite, and a `403` without one is untouched. The challenge is
  now parsed as auth-params, so text inside a quoted value is never mistaken for `resource_metadata`, and a malformed
  challenge is replaced rather than passed with a foreign URL.
- Hosted smoke: `user-token-write-scope` also requires each write's `403`
  challenge to name `resource_metadata` for this origin's `/mcp` document,
  so the live run proves the rewrite end to end.
- Hosted smoke: ready for Cloud gating reads by scope
  (layer5io/meshery-cloud#6604). The test account registers its client with,
  and asks for, `openid offline_access` plus the contract scope of each read
  tool it calls, kept only where the authorization server's
  `scopes_supported` lists it, and never a write scope. Consent is given for
  exactly those scopes: a consent form or consent request listing another
  set fails without consenting. A new `user-token-read-scopes` check passes
  when every read scope was advertised, requested and granted, fails when
  the grant drops one, and is a named skip naming each scope Cloud does not
  advertise yet (production today), whose tools are called as before. A read
  refused with `403 insufficient_scope` fails, naming the tool and the scope,
  and whether the smoke had requested it. The write-scope check reads the
  needed scope as the first one Cloud's step-up challenge names.
- Hosted README: a Cloud contract item for scopes; the stale notes that the
  signed-in smoke had not run in production and that each run leaves an
  OAuth client are corrected (both run, and RFC 7592 cleanup deletes it).
- Hosted tool contract: every operation in
  `hosted/schemas/hosted-mcp-tools.json` names its own scope, reads included
  (`content:read`, `connections:read`, `events:read`, `schedule:read`,
  `account:read`), as Cloud's catalog does, plus a one-line summary. A new
  machine schema, `hosted/schemas/hosted-mcp-tools.schema.json`, holds the
  file's shape, and a read must name a `:read` scope and a write a `:write`
  one. No tool, floor or scope changes for the existing tools.
- Hosted smoke: the write-scope check derives each write tool's scope from
  the contract instead of one `content:write` for all, and a `403` whose
  challenge names another scope than the contract's fails, naming the tool.
  With today's tools every message reads as before.
- Docs: the tool tables and counts in the README (new `## Tools` section),
  `llms-install.md`, the skill and `hosted/README.md` (new `## Tool floors`)
  are generated from the contract by `make generate`, and `make check` fails
  when they drift or when hand-written copy, the listing's long description
  included, states a tool count or names a tool or scope the contract does
  not serve. Fixed drift on master: the hosted README's "seven reads" and the
  skill's frontmatter, which did not mention uploads.

- Hosted smoke: `mcp-get-landing` and `mcp-get-landing-root` ignore a
  Cloudflare Insights beacon the blowhorn.ai zone may append to the HTML.
  The Worker's page still has no script, and the CSP still does not allow
  one to run. Any other script still fails the check.

## 1.4.1

- Hosted server: opening https://mcp.blowhorn.ai (or `/mcp`) in a browser now
  shows a small landing page with the connector URL to copy and links to the
  setup guide, instead of a raw `401` body. Only browser navigations (GET or
  HEAD, no `Authorization` header, `Accept: text/html` or
  `Sec-Fetch-Mode: navigate`) get it; MCP and JSON clients, curl, every
  request with an `Authorization` header, POST, DELETE and OPTIONS behave
  exactly as before. Staging shows the same page marked staging. The live
  smoke gains `mcp-get-landing` and `mcp-get-landing-root`.

## 1.4.0

- Docs, listings and skill: content items written through the hosted server
  (`insertContentItem`, `updateContentItem`) no longer wait for a person's
  approval. Approval before publishing becomes a plan entitlement; until an
  organization's plan includes it, a written item lands approved and goes out
  on the person's own schedule from the Blowhorn desktop app. The README,
  `llms-install.md`, `hosted/README.md` and the listing drop the "queue for
  human approval" (`approved=false`, pending request) promise, and the
  listing's `approval` keyword goes from every generated manifest. The skill
  now tells the agent to confirm content with the user before writing, and
  that it still cannot publish immediately, approve or run a schedule. The
  other safeguards stay: `content:write`, the daily cap per organization on
  items created by AI apps (`429`), idempotency keys and
  `expectedFingerprint`. The gateway does not change. Cloud made the
  change in production-v1.0.409 (layer5io/meshery-cloud#6593;
  blowhorn-ai/blowhorn-mcp#109).

- Listings, the README, plugins, the skill and server.json use the public
  URL https://mcp.blowhorn.ai. https://mcp.blowhorn.ai/mcp still works
  as an alias (blowhorn-ai/blowhorn-mcp#107).
- The hosted gateway (`hosted/`, blowhorn-mcp-hosted) is permanent, the
  public MCP edge for `https://mcp.blowhorn.ai/mcp`, not an interim proxy to
  retire. Its `/healthz` no longer reports `interim: true`; it answers
  `{ ok, name, version }` (blowhorn-ai/blowhorn-mcp#103). Nothing else changes.
- The hosted gateway answers MCP at the root, `https://mcp.blowhorn.ai`, the
  public MCP URL (blowhorn-ai/blowhorn#735, blowhorn-ai/blowhorn-mcp#106), as well as at
  `https://mcp.blowhorn.ai/mcp`, which keeps working as an alias. Staging is
  the same at `https://mcp-staging.blowhorn.ai`. Both paths behave the same
  (methods, Origin allowlist, one shared rate limit budget, body bounds,
  organization-required handling) and both are carried to Cloud's `/mcp`;
  every other path is still a `404`. The root RFC 9728 document,
  `/.well-known/oauth-protected-resource`, now names the root resource
  (`https://mcp.blowhorn.ai`, no trailing slash), and
  `/.well-known/oauth-protected-resource/mcp` keeps naming
  `https://mcp.blowhorn.ai/mcp`. Every `401` challenge, the gateway's own and
  Cloud's rewritten one, names the metadata for the path the client used, and
  `X-Forwarded-Mcp-Resource` names that path's resource. Cloud accepts both
  as audiences (layer5io/meshery-cloud#6588). The post-deploy check and the
  hosted smoke cover both paths: both metadata documents, the unauthenticated
  `GET` and `POST` on `/` and `/mcp`, and a second test-account sign-in that
  mints a root-audience token and runs `initialize` and the exact
  `tools/list` against `/` (the new checks carry `-root` in their names; the
  `/mcp` check names are unchanged).
- Hosted smoke: `getConnections` pages are held to a contract, a
  `statusSummary` counted over the same filtered set as `connections` and
  `totalCount` when `kind`, `status` or `type` is set (blowhorn-mcp#70). A
  local schema, `hosted/schemas/get-connections-page.schema.json`, and a
  helper, `hosted/scripts/connections-summary.js`, pin the shape and the sum.
  The smoke calls `getConnections` unfiltered and with `kind` `["youtube"]`
  (plus a status and a type the unfiltered list does not use, when the tool
  lists those inputs): an unfiltered summary that does not sum to `totalCount`
  fails, and a filtered summary that still counts every kind is a named skip
  that cites blowhorn-mcp#70, because Cloud's `getConnectionsStatusSummary`
  ignores the filters until Cloud ships the fix. The offline mock serves
  valid `getConnections` pages. Nothing here ships in the npm launcher or
  changes the gateway.

## 1.3.0

- Docs, listings and skill: the hosted server lists 14 tools at Cloud 1.0.405,
  the previous nine plus the media tools `getMediaAssetQuota`,
  `listMediaAssets`, `getMediaAsset`, `createMediaAsset` and
  `completeMediaAsset`. README, `llms-install.md` and the skill document the
  upload flow (a Google Drive connection made once, then create, `PUT` to the
  Drive session with no `Authorization` header, complete, and
  `mediaAssetIds` on a content item, which a person approves), the limits
  and error codes `meshery_cloud-3870` to `meshery_cloud-3882`
  (blowhorn-mcp#85).
- Hosted smoke: the exact tool list has two floors above the pre-U6 set, U6
  (production 1.0.397, staging 6560, nine tools) and media (production
  1.0.405, staging 6568, fourteen). Write-scope refusals cover the media
  writes. A test-account token that is granted `content:write` without
  requesting it fails. Media-write steps (404 `meshery_cloud-3880` with no
  Drive connection, and the optional full upload) run only from an explicitly
  supplied write-token input. The optional upload step is a named skip
  without a Drive-connected account and `content:write`. `make check` also
  holds the floors to the served operations.
- Hosted: Cloud version parsing reads staging's `staging-latest` as newer
  than every numbered staging build (unreadable versions still fail closed),
  and the vendored meshery/schemas pin is v1.3.134.
- Listing: the minimum app version is Blowhorn 2.18.1 (was 1.61.0), the first
  whose engine binary serves `blowhorn mcp-server`; the launcher has no Python
  route, so an older app is refused with the way to update it.

## 1.2.2

- Docs and listings: the hosted server has seven read tools and two
  approval-gated writes, `insertContentItem` and `updateContentItem`, which
  need `content:write` and queue content for human approval. The hosted
  smoke expects that exact nine-tool list at or above Cloud 1.0.397
  (staging 6560), and checks that a write without that scope is refused
  with `403 insufficient_scope` (#93).
- Release: test-account sign-in is pinned per environment. Production Cloud
  uses `BLOWHORN_MCP_TEST_PASSWORD`. Staging (`https://mcp-staging.blowhorn.ai`)
  signs in at `https://staging-cloud.layer5.io` when
  `BLOWHORN_MCP_TEST_PASSWORD_STAGING` is set, and that signed-in path is
  then a hard gate. When the staging secret is unset, the step is a named
  skip (`staging test account not provisioned`) and does not fail the
  release. No other authorization server host receives the password (#92).

## 1.2.1

- Launcher: route 2 (a recorded engine.json and no ~/.local/bin/blowhorn-mcp)
  starts that checkout's Rust `blowhorn mcp-server`, and a missing or older
  binary is a clear error. There is no `python -m` fallback on any route,
  including an older app bundle whose `blowhorn` has no `mcp-server`.
  engine.json is read with the vendored EngineRecord schema's `checkout`
  field (#90).
- Release: `publish.yml` runs signed-in hosted smoke against production and
  staging after deploy, using repo secrets `BLOWHORN_MCP_TEST_PASSWORD` and
  `BLOWHORN_MCP_TEST_EMAIL` (sourced from the Secrets spreadsheet, never
  printed). Production signed-in initialize and tools/list stay a hard gate.
  When the test account is pinned to production Cloud, staging's signed-in
  step is a named skip (`staging test account not provisioned`) and does not
  fail the release; every other staging check stays a hard gate. A missing
  password or a red smoke fails the release. A manual `hosted-smoke.yml`
  workflow can run the same gate anytime. `make cut-release` waits for that
  workflow; local `make hosted-smoke-login` is optional. Procedure:
  `.agents/skills/cut-release/SKILL.md` (#87, #90).

## 1.2.0

- Launcher: serves MCP through the app bundle's own Rust `blowhorn mcp-server`
  when that binary can serve (checked once with `mcp-server --check-coverage`,
  capped at 15 s). An older app falls back to its Python engine.
  `~/.local/bin/blowhorn-mcp` and a recorded engine still win over the bundle (#83).
- Hosted gateway: a staging environment with its own issuer per resource and a
  known-pairs allowlist (#68).
- Hosted gateway: Cloud's organization-required 409 becomes a `tools/call` tool
  error that names `organizationId`; bodies are read under a deadline (#73).
- Hosted gateway: gateway error codes are held to `blowhorn-mcp-NNNN` with a
  matching `numericCode`, and the vendored `ErrorDefinition` follows
  desktop-v2.18.0 (#77, #78).
- Hosted gateway: advertises Cloud as the OAuth issuer and
  serves the OpenAI apps domain challenge from a Worker secret (#54).
- Hosted CI: longer wait for staging DNS in the smoke (#72), a steadier
  org-required test (#75), deploy on every release and on affecting desktop
  releases (#76), and a warning instead of a failure when a desktop release
  removes a vendored file (#82).
- Cursor and Grok Bot plugin: marketplace-ready, with the official 512 logo, a
  maintainer author, and listing text that names all six hosted tools (#65, #61).
- Docs: clients connect to `https://mcp.blowhorn.ai/mcp` with OAuth, including
  Arcade; no page tells anyone to start a local server (#51, #53, #60).
  `server.json` lists that remote.
- Dependencies: wrangler 4.168.0, @cfworker/json-schema 4.1.6.

## 1.1.0

- GitHub Copilot CLI plugin: Agent Plugins 1.0 `plugin.json`, a self-hosted
  marketplace at `.github/plugin/marketplace.json` (`copilot plugin marketplace add blowhorn-ai/blowhorn-mcp`,
  then `copilot plugin install blowhorn@blowhorn`). Root `mcp.json` is the
  Agent Plugins config (`$schema`, `"type": "stdio"`, command `node`, args
  `${PLUGIN_ROOT}/bin/blowhorn-mcp.js`). Cursor's MCP config is
  `.cursor-plugin/mcp.json` and keeps `${userHome}/.local/bin/blowhorn-mcp`.
  Claude Code's `.mcp.json` keeps `${HOME}/.local/bin/blowhorn-mcp` (#33).
- `hosted/`: every request forwarded to Cloud's `/mcp` includes
  `X-Forwarded-Mcp-Resource: https://mcp.blowhorn.ai/mcp` (the public
  resource). A client-supplied value is overwritten (blowhorn-ai/blowhorn#1509,
  layer5io/meshery-cloud#6452).
- `hosted/README.md`: Cloud dynamic client registration is on
  (layer5io/meshery-cloud#6402, Cloud v1.0.367). `POST /oauth2/register`
  returns 400 asking for `redirect_uris`, not 403. End-to-end sign-in is
  still waiting on Cloud accepting tokens for `https://mcp.blowhorn.ai/mcp`.
- `hosted/`: an unauthenticated `GET /mcp` (no usable Bearer token) is answered
  here with the `401` challenge, so a browser `Accept: text/html` is not
  forwarded and turned into `blowhorn-mcp-1013` (#38).
- `hosted/`: `make hosted-smoke` (`npm run smoke:hosted`) is an opt-in live
  smoke of `https://mcp.blowhorn.ai`, run by hand after a release and never by
  `make check` or CI. See `hosted/README.md`, Post-release smoke.
- `hosted/`: with `BLOWHORN_MCP_TEST_EMAIL` and `BLOWHORN_MCP_TEST_PASSWORD`
  set, the live smoke signs the test account in without a browser
  (authorization code + PKCE, `resource=https://mcp.blowhorn.ai/mcp`, code
  caught on the loopback redirect) and runs the signed-in checks with that
  token. It reads Cloud's wrapped login flow, and when the consent page is a
  JavaScript widget it accepts through `POST /api/identity/oauth/consent-requests/accept`.
  It skips, naming the step a person must do, while the account's email is
  unverified or a hop still needs a browser. When the test account is set and
  `SMOKE_HOSTED_WRONG_AUD_TOKEN` is not, it also mints a token for another
  audience and checks that `/mcp` refuses it.

## 1.0.2

- Round-2 listing copy names social media management and the supported platforms (#5).
- `server.json` gains a `remotes` entry for the hosted server (`https://mcp.blowhorn.ai/mcp`), generated from `listing.remotes`.
- Copy rules now allow naming the hosted server and OAuth; Cloud's origin hostname stays confined to `hosted/`.

## 1.0.0

- First stable release. The version jumps from 0.1.4 to 1.0.0; there are no
  launcher feature changes in this cut.
- Relicensed first-party code under Apache License 2.0 (#29). npm `blowhorn-mcp`
  and the MCP Registry entry `io.github.blowhorn-ai/blowhorn` now publish as
  Apache-2.0 (0.1.4 on npm still carried `AGPL-3.0-only`).
- `hosted/`: `/mcp` rate limits are a strict fixed-window Durable Object
  (`RateLimiter`, bound as `RATE_LIMITER`) instead of Cloudflare's simple
  `ratelimits` bindings, which do not enforce on a live worker
  (cloudflare/workers-sdk#16097). Counts stay 1200 requests / 60 s per
  address and 60 tool calls / 60 s per caller, in the `RATE_LIMITS` var.
  A missing binding or a limiter error fails closed with `503`. `Retry-After`
  is the seconds left in the window (#13).

## 0.1.4

- README: the "npm launcher (coming)" section is now "npm": `blowhorn-mcp`
  is on npm and in the official MCP Registry, with the `npx -y blowhorn-mcp`
  install for JSON configs and Claude Code. `llms-install.md` and
  `AGENTS.md` say the same, and `make check` no longer requires npm and
  MCP Registry availability to be future tense.

## 0.1.3

- The README, the long description and the Blowhorn skill name the risky
  tools hidden by default without a count, and add the two that Blowhorn
  hides after 1.84.0: `service_adopt` and
  `chrome_attach_chrome_uninstall_agent` (blowhorn-ai/blowhorn#1513).

## 0.1.2

- Listing copy, the README and the Blowhorn skill no longer say every
  Blowhorn command is a tool or quote a tool count. From Blowhorn 1.62.0
  five risky tools are hidden by default (`uninstall`,
  `service_uninstall`, `auth_logout`, `desktop_build`, `desktop_install`);
  the README and the long description say how to opt in with
  `--allow-hidden-tool` or `BLOWHORN_MCP_ALLOW_HIDDEN_TOOLS`
  (blowhorn-ai/blowhorn#1514).
- `hosted/`: an interim read-only gateway, a Cloudflare Worker with its own
  package, until Cloud serves `/mcp` itself (#8). Its tools are generated
  from vendored meshery/schemas and checked by `make check`. It is not part
  of the npm package. See `hosted/README.md`.
- `hosted/`: every tool call is recorded as a `tool_called` event in the
  caller's Cloud activity (`POST /api/events`, with the caller's own token),
  posted with `ctx.waitUntil` and validated against the vendored event
  schemas (#11). See "What the gateway records" in `hosted/README.md`.
- `hosted/`: wrangler 4.156.0 is a locked devDependency, and
  `make hosted-deploy` runs it from `hosted/node_modules` instead of
  `npx --yes wrangler@4.156.0`. Deploying needs Node 22 (`hosted/.nvmrc`);
  on an older Node the Makefile stops with one sentence naming the version
  (`hosted/scripts/require-node.js`). Every deploy reinstalls from the
  lockfile first, so a stale `node_modules` never deploys another wrangler.
  The Worker tests still run on Node 20 (#12).
- `hosted/`: rate limits on `/mcp` with Cloudflare's Workers Rate Limiting
  bindings in `wrangler.jsonc`: 1200 requests a minute per network address,
  every `/mcp` request counted, checked before authentication and shared by
  every client behind one egress address (the only bound on a client that
  rotates made-up tokens, so one address can still send that many requests
  a minute that reach Cloud and are refused there with `401`), and 60 tool
  calls a minute per caller, keyed by the hex SHA-256 of the bearer token, checked before any
  Cloud call. Only a `tools/call` message counts per caller, one each;
  `initialize`, notifications, `tools/list` and `ping` never do. The body
  is parsed once and a JSON-RPC batch is refused with `400` before the
  caller limit, so it counts nothing, and a body that does not parse is not
  counted. Over a limit, HTTP `429` with `Retry-After` and a
  JSON-RPC error carrying the new code `blowhorn-mcp-1010`
  (`ErrRateLimited`), whose `data` is the code's ErrorDefinition with only
  the refusing limit's cause, and whose `id` is the refused `tools/call`'s
  for the caller limit and `null` for the address limit, which refuses
  before the body is read; the request is not sent to Cloud,
  records no activity event, and logs one `rate_limited` line without the
  token. A binding missing from `env` lets requests through and logs one
  `ratelimit_unbound` line per isolate naming it (#13).
- `hosted/`: the gateway's error codes moved out of `src/events.js` into a
  registry file, `hosted/errors/mcp.json`, in the shape of
  blowhorn-ai/blowhorn's registry. Every definition gains a moniker,
  severity, short and long description and reference URL, and is validated
  by `make hosted-check` against blowhorn-ai/blowhorn's ErrorDefinition
  construct, now vendored in `hosted/schemas/vendor/blowhorn/`, and by the
  gateway's own rules: unique codes and monikers, `nextErrorCode` one past
  the highest code, at least one cause per definition and one remediation
  per cause. Events send
  the same `metadata.error` as before; a failed call's event `description`
  now gives its code's `shortDescription` as the reason, the only copy of
  that text. `hosted/schemas/vendor/SOURCES.json`
  lists one entry per pinned repo (#13).

## 0.1.1

- The publish workflow now also publishes `server.json` to the MCP Registry
  with GitHub OIDC (`mcp-publisher`, pinned and checksum-verified), right
  after the npm publish.
- The workflow waits for npm to serve the new version before the registry
  publish, and a rerun for a version already on npm publishes only to the
  registry.
- First version published through npm trusted publishing, with provenance.

## 0.1.0

- Moved the `blowhorn-mcp` npm launcher and its shared core
  (`lib/launcher-common.js`) here from the private Blowhorn repo, which now
  mounts this repo as a submodule for its blowhorn-axi launcher. The launcher
  requires `../lib/launcher-common.js` directly; the prepack copy step is gone.
- Listing files generated from one source, `listing/listing.json`, and
  validated against their schemas: `server.json` for the MCP Registry, now
  versioned with the npm launcher.
- Claude Code plugin (`.claude-plugin/plugin.json`, `.mcp.json`) and a
  self-hosted Claude Code marketplace (`.claude-plugin/marketplace.json`).
- Cursor plugin (`.cursor-plugin/plugin.json`, `mcp.json`).
- Gemini CLI extension (`gemini-extension.json`).
- Glama maintainers (`glama.json`).
- Cline install steps (`llms-install.md`).
- Agent skill `skills/blowhorn/SKILL.md`.

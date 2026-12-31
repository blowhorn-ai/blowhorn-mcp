# AGENTS.md

Notes for coding agents working in this repo.

- **Vision**: `VISION.md` is the acceptance policy for this repo. Read it
  before a change that widens the edge, adds a tool or changes sign-in, and
  hold the change to its "aligns" and "resisted" tests.
- **Generated files**: `server.json`, `plugins/claude/.claude-plugin/plugin.json`,
  `plugins/claude/.claude-plugin/icon.png`, `plugins/claude/.mcp.json`,
  `plugins/claude/LICENSE`, `plugins/claude/skills/blowhorn/SKILL.md`,
  `.claude-plugin/marketplace.json`, `.mcp.json`, `.cursor-plugin/plugin.json`,
  `.cursor-plugin/mcp.json`, `mcp.json`, `plugin.json`, `.github/plugin/marketplace.json`,
  `gemini-extension.json` and `glama.json` are written by
  `scripts/generate.js` from `listing/listing.json` and `package.json`. Never
  edit them by hand: change the source, run `make generate`, commit both.
- **`plugins/claude/`** is the Claude plugin, a generated, self-contained
  folder: the Claude plugin directory reads only that folder and bans
  symlinks, so the icon, `LICENSE` and `SKILL.md` are byte copies (the root
  `skills/` stays the source for the other packages) listed in `copies()` in
  `scripts/generate.js`, and `make check` fails when one drifts. Only its
  `README.md` is hand-written. Never add a `package.json`, `AGENTS.md`,
  `CLAUDE.md`, scripts, `bin/` or symlinks there; `make check-plugin` enforces
  what the directory accepts.
- **Generated doc regions**: the `<!-- BEGIN GENERATED hosted-tools:... -->`
  blocks in `README.md`, `llms-install.md`, `skills/blowhorn/SKILL.md` and
  `hosted/README.md` (tool tables, tool counts, Cloud version floors) are
  written by `make generate` (`scripts/tools-docs.js`) from
  `hosted/schemas/hosted-mcp-tools.json`, the one place the hosted tool list
  and each tool's scope live. Never edit inside them. Hand-written copy
  around them, and `listing/listing.json`'s `longDescription`, must not state
  a tool count and may name only served tools and contract scopes (`make
  check-facts`). A new tool or floor is one contract edit plus `make
  generate`; see `hosted/README.md` Tool floors.
- **Check before you finish**: run `make check`. It fails on drift between
  the sources and the generated files, schema errors, copy rule breaks, a bad
  skill frontmatter, a `plugins/claude/` folder the plugin directory would refuse, docs that disagree with `listing/listing.json`'s
  `minimumAppVersion` or `urls`, a wrong logo size, failing tests, or a tarball holding
  anything but the launcher.
- **Copy rules** (all text files except `LICENSE`, `schemas/vendor/` and
  lock files): hyphens, never em or en dashes; say "Blowhorn"; no persona
  names. Clients connect to the hosted server at mcp.blowhorn.ai and may
  sign in with OAuth. The npm launcher installs on macOS and win32 (`os` in `package.json`). Never name Cloud's
  origin hostname outside `hosted/`. The npm package
  and the official MCP Registry entry are published; other marketplace
  listings are future tense until they exist. A self-hosted repo marketplace
  install line (Claude Code or GitHub Copilot CLI) is fine. The
  full list, enforced by `make check`, is `RULES` in `scripts/check.js`.
- **`lib/launcher-common.js` is a stable API** shared with the private
  repo's blowhorn-axi launcher through a submodule. Add, never change.
- **`schemas/vendor/`** stays byte for byte; refresh it only with
  `make schemas-refresh`.
- **`hosted/`** is the permanent public MCP edge at
  `https://mcp.blowhorn.ai` (the root, the public MCP URL) and its alias
  `https://mcp.blowhorn.ai/mcp`, a transport proxy to Cloud's `/mcp`, a
  Cloudflare Worker with its own package. `/` and `/mcp` behave the same and
  both go to Cloud's `/mcp`; each is its own protected resource
  (`https://mcp.blowhorn.ai` and `https://mcp.blowhorn.ai/mcp`), with its own
  RFC 9728 document and its own `resource_metadata` in the 401 and 403
  `insufficient_scope` challenges. The Worker carries
  MCP requests to Cloud's `/mcp` and the answers back.
  An unauthenticated GET on `/` or `/mcp` (no usable Bearer token) is answered here
  and is not forwarded: a browser navigation (GET or HEAD, no Authorization header,
  `Accept: text/html` or `Sec-Fetch-Mode: navigate`, and no JSON or event-stream
  Accept) gets the public HTML landing page (`hosted/src/landing.js`, declared by
  `landing` on the routes in `ROUTES`); everything else gets the 401 challenge. Cloud owns token validation
  (it accepts both resources as audiences), the authorization server, the
  tokens and the tools.
  Never make the Worker an MCP server, an authorization server, a token
  validator or a REST gateway, and never forward a token to a REST API. The
  upstream URL is a constant, never built from the inbound request; only the
  header allowlists in `hosted/src/proxy.js` plus the gateway's own
  `User-Agent` and `X-Forwarded-Mcp-Resource` (always the public resource of
  the path used) cross the Worker (no cookie, forwarded host or client
  identity); redirects are never followed; answers stream. Keep the Origin
  policy on `/` and `/mcp` and both rate limits. The vendored
  schema (`hosted/schemas/vendor/`) stays byte for byte; refresh it only with
  `make hosted-schemas-refresh`. Deploy is automatic on merge to master, so
  the "Cloud contract" list in `hosted/README.md` must be verified against
  Cloud first. The gateway's error codes (`blowhorn-mcp-NNNN`, never
  reused; a retired code stays as a tombstone in `RETIRED`) are data in
  `hosted/errors/mcp.json`, each definition valid against the vendored
  ErrorDefinition construct: add a code there first, after checking that
  blowhorn-ai/blowhorn's registry (`schemas/data/error-codes/mcp.json`) does
  not hold the number, bump `nextErrorCode`, then map its outcome in
  `hosted/src/errors.js` and add its row to the Error codes table in
  `hosted/README.md` (a test holds the table to both). Each rate limit lives
  only in the `RATE_LIMITS` var in `hosted/wrangler.jsonc` (and the table in
  `hosted/README.md`, which a test holds to it). The enforcer is the
  `RateLimiter` Durable Object bound as `RATE_LIMITER` (a missing binding
  fails closed); Cloudflare simple `ratelimits` bindings do not enforce
  live. `LIMITS` in `hosted/src/ratelimit.js` keeps only each limit's
  cause, and a test fails when the Durable Object binding, its
  `new_sqlite_classes` migration, or a period differs.
  `hosted/schemas/rate-limits.schema.json` is the config shape. hosted/ is exempt
  from the local-only copy rules, never from the others.
- **Agent skills**: fleet skills have one canonical copy, in
  koopverse/firstmate `fleet/skills/`, and load from `~/.agents/skills/` on
  every fleet machine. Never commit one under `.agents/skills`,
  `.claude/skills` or `.cursor/skills`; `make check-agent-skills` fails if
  one appears. `skills/blowhorn` (and its plugin byte copy) is the product
  skill this repo ships, and stays here.
- **Cutting a release**: follow the `blowhorn-mcp-cut-release` skill. The
  front door is `make cut-release MIN_CLOUD_VERSION=...` on master after the
  bump PR merges. `publish.yml` publishes npm and the MCP Registry, deploys
  the hosted gateway to production and staging, verifies Cloud's version,
  and runs signed-in hosted smoke (test account repo secrets, never
  printed). Production signed-in is a hard gate. Staging signed-in is a
  named skip (`staging test account not provisioned`) while
  `BLOWHORN_MCP_TEST_PASSWORD_STAGING` is unset, and a hard gate once
  that secret is set. `hosted-smoke.yml` also runs the same smoke on both
  origins daily (schedule) or on dispatch. Local `make hosted-smoke-login`
  is optional. Never cut a desktop
  DMG from this repository, and never trigger a Cloud or schemas release
  from here.
- **No AI attribution**: commits, PR titles and bodies, comments and merge
  commits carry no AI tool attribution (no co-author or sign-off trailer
  naming an AI tool, no "Generated with" footer, no session link) and no AI
  tool identity as author or committer. Commits are signed off (DCO) by the
  human author. This is enforced for Claude Code sessions, local and cloud,
  by `.claude/hooks/no-ai-attribution.sh` and the `attribution` keys in
  `.claude/settings.json`. The hook checks only that text: files may
  mention or link to any vendor.
- **Tests** run behavior (execute scripts and the launcher, parse output);
  never grep source code. Scratch folders in `test/` come from
  `test/support/scratch.js`, which removes them; `test/scratch.test.js` fails
  when a run leaves anything in the temp folder.
- **Project MCP server**: Claude Code in this repo offers a project
  `blowhorn` MCP server from the root `.mcp.json`. It is the hosted server at `https://mcp.blowhorn.ai`.
  Sign in with OAuth when the client asks.

# Vision

`blowhorn-mcp` exists so that an AI assistant can work with a person's Blowhorn account through MCP, signed in as that person, with no key to copy and nothing to run on their own computer (#30, #51, #107).
It serves people who connect Claude, Cursor, GitHub Copilot, Grok Bot or another MCP client to Blowhorn, and the registries and catalogs that list Blowhorn (#6, #36, #47, #65).
It owns exactly one thing: the public MCP edge at mcp.blowhorn.ai in front of Cloud, together with the listing files that point clients at it and the macOS launcher (#1, #103, #106).

## The gateway carries MCP and decides nothing

The hosted Worker is a transport proxy to Cloud's `/mcp`, and Cloud validates the token, runs the tools and owns the authorization server (#30, #60, #103).
The Worker is never an MCP server, an authorization server, a token validator or a REST gateway, and it never forwards a token to a REST API (#30, #103).
The upstream URL is a constant, only allow-listed headers cross the Worker, and redirects are never followed (#9, #30, #68).
The public origin comes from a known deployment pair, never from the inbound Host, and an unknown pair fails closed (#68).
Tenancy stays in Cloud: the organization selector reaches Cloud byte for byte, the gateway adds no identity header, and it never filters or rewrites rows (#67, #73).
A wrong answer from Cloud is fixed in Cloud, and the gateway pins the contract in its smoke instead of patching the answer (#99, #101).
The edge is permanent, and a URL that saved setups use keeps working as an alias when the public URL moves (#103, #106, #107).

## Abuse costs the caller, never Cloud

Each address and each caller has a rate limit, held by a Durable Object that fails closed when its binding is missing (#17, #25, #26).
A refused call gets 429 with `Retry-After`, never reaches Cloud and records no activity event (#17).
An unauthenticated GET gets the 401 challenge at the edge without a call to Cloud, and only a browser navigation with no Authorization header gets a small public landing page instead (#39, #111).
The landing page loads no script and no outside resource, and the live smoke fails on any script except the zone's own Insights beacon (#111, #113).
The gateway keeps no copy of a token and never logs one, so revoking it at Cloud ends access on the next call (#9, #10, #11).
Recording a tool call as an activity event never delays or fails the call, and it is never retried (#11).

## Contracts are data with a schema

`listing/listing.json` is the single source, every manifest is generated from it, and a drift check fails on a hand edit (#1, #36, #47).
Vendored schemas stay byte for byte, pinned by hash, and change only through their refresh target (#1, #9, #77).
Gateway error codes are `blowhorn-mcp-NNNN` definitions in `hosted/errors/mcp.json`, valid against the vendored ErrorDefinition construct, with a matching `numericCode`, and a retired code stays as a tombstone and is never reused (#9, #17, #77, #78).
The smoke's `tools/list` check is exact and derived from the schemas and a Cloud version floor, and it is never loosened to "at least" (#93, #97).
Tests run the scripts, the launcher and the Worker and read their output, and they never grep source code (#1, #67, #83).

## Copy says only what is true today

Docs describe the behavior production has now, and a change that depends on an unshipped Cloud change waits until Cloud ships it (#62, #109).
The npm package and the official MCP Registry entry are named as published, and every other catalog listing stays future tense until it exists (#1, #23, #65).
Docs and `listing/listing.json` agree on the tool list, the URLs and the minimum app version, and `make check` fails when they drift (#65, #95, #107).
Copy says "Blowhorn", uses plain hyphens, names no personas, and names Cloud's origin hostname only inside `hosted/` (#1, #36, #60).
The public docs do not name the authorization server's implementation (#60).
No tool publishes directly, approves or runs a schedule, and the Blowhorn skill confirms content with the person before a write (#109).

## One release run ships and proves it

Releases publish from master with trusted publishing and no stored npm token (#1, #6).
One run publishes npm and the MCP Registry, deploys production and staging, checks Cloud's version and runs the signed-in smoke, and production signed-in is a hard gate (#76, #87, #88).
The smoke runs daily on both origins as the public conformance check (#102).
A desktop release that changes a vendored file redeploys the gateway, and a removed file warns instead of blocking the deploy (#76, #82).

## Scope

`blowhorn-mcp` is not where tools are defined or run, and it never triggers a Cloud, schemas or desktop release (#67, #87).
The npm launcher runs on macOS only, finds a local Blowhorn by what it can serve rather than by what is installed, and fails with a clear error when nothing can (#1, #83, #90, #95).
`lib/launcher-common.js` is a stable API shared with a private launcher, so it gains functions and never changes existing ones (#1).
First-party code is Apache 2.0, and vendored schemas keep their own terms (#29).
Every commit carries a DCO sign-off (#29, MAINTAINERS.md).

A change aligns when it keeps the gateway a constant-upstream proxy, makes the edge harder to abuse without loading Cloud, turns a contract into a schema or an exact test, keeps the docs true to production, or makes one release run prove more.
A change should be resisted when it lets the Worker decide, validate, store or rewrite what Cloud owns, builds a URL or identity from the request, hand-edits a generated or vendored file, loosens an exact check, describes behavior production does not have, names a listing that does not exist, or changes an existing launcher API.

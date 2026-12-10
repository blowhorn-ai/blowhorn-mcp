# Vision

`blowhorn-mcp` exists so that any AI agent can work with a person's Blowhorn account through one standard, safe door.
It serves people who use MCP clients - Claude, ChatGPT, Cursor, GitHub Copilot, Gemini and others - and the agents acting for them.
It turns an MCP client's sign-in into scoped tools over the person's account: content, media, schedules, connections, sessions and activity.
It owns exactly one thing: Blowhorn's public MCP edge - the hosted server at mcp.blowhorn.ai, its listings and its skill.

## A light, permanent edge

The hosted server sits in front of the account's MCP and adds no identity and no tenancy of its own.
It may compose several account calls into one task-shaped tool and cache answers briefly, so agents need fewer round trips, but it never changes what the account decided.
Tenancy, authorization and approval policy are decided by the account; the edge never filters out, alters or invents a row.
The edge is permanent and its address is stable: an address once published keeps working.
It owns only what an edge must: OAuth discovery, rate limits per caller and per address, body and time bounds, origin policy, and error codes in its own range.
Its upstream is one fixed path on the account's host: only allow-listed headers cross it, a redirect is never followed, and the public origin comes from a known deployment, never from the inbound Host.
A call over a rate limit gets 429 with `Retry-After`, never reaches the account and records no activity event, and a resource read spends the same budget as a tool call.
A wrong answer from the account is fixed in the account, and the edge pins the contract in its smoke instead of patching the answer.

## Safe by construction

A person signs in with their own Blowhorn account through OAuth, and the client registers itself.
A headless agent that cannot finish a browser sign-in may use a long-lived, scoped API key the person issued and can revoke.
A clearly labelled demo set of read-only tools answers over seeded demo data without sign-in, so evaluators and directory reviewers can try Blowhorn; it never reaches a real account.
Every tool names the scope it needs, and a client gets only the scopes the person granted.
A 401 or a 403 `insufficient_scope` challenge from the account gets its `resource_metadata` rewritten to this origin, so a client that signs in again never targets the account's host.
A tool may approve or deny a held post where the organization's written policy allows an agent to, and may ask the person's computer to run an approved item now instead of at its slot.
Either way the public action still runs through the engine, in the person's own Chrome or through the account's official API, never from the edge.
Tool results never carry passwords or sign-in tokens, and no token is ever logged.
Every tool call is recorded as an activity event in the person's account, without delaying or failing the call.
Local tools that could break a person's setup are hidden by default and opted into by the person.

## Everywhere agents look

Blowhorn is listed in every MCP marketplace, registry, catalog and plugin directory that will take it, and blowhorn-axi is listed wherever agent CLIs and skills are catalogued.
Each listing is generated from one listing source and says only what is true today.

## One contract, generated everywhere

The hosted tool list and each tool's scope live in one contract file, and every tool table, count, skill and listing is generated from it.
Shared shapes are vendored byte for byte from meshery/schemas and refreshed only by tool.
Copy says only what is true today: a published listing is present tense, everything else future tense, and hand-written copy names no tool count.
A daily public smoke against the live edge is the conformance check, and its tool list check is exact, never loosened to "at least".
An error code is never reused: a retired one stays as a tombstone.

## One hosted door

The hosted edge is the one MCP door: the npm launcher and local stdio server are retired in its favour, so there is one surface to keep exact.
What only a local process could reach is reached through the blowhorn-axi CLI, not a second MCP server.
The launcher's shared core stays a stable API for as long as blowhorn-axi's launcher uses it: it is added to, never changed.

## Scope

blowhorn-mcp is not a second Blowhorn engine: it never acts on a social platform itself.
It does not write content: Blowhorn's built-in model runs in the person's Blowhorn account, and generation never happens in the edge.
It is not where tenancy, approval or entitlement are decided, and not a place where secrets or back-end hostnames are kept outside the hosted folder.

A change aligns when it lets an agent reach more of the person's own Blowhorn account through a scoped, generated, tested tool, puts Blowhorn in front of more agents, keeps the edge stable, or makes the public account of the tools more exact.
A change should be resisted when it puts identity or tenancy decisions in the edge, changes what the account decided, lets an agent act around the organization's approval policy, acts on a platform from the edge, carries or logs a secret, breaks a published address, or describes a tool the account does not serve.

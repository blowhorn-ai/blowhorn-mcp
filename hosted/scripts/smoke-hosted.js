#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/*
 * OPT-IN LIVE SMOKE TEST of the deployed hosted origin (default
 * https://mcp.blowhorn.ai). It is not a fake-upstream contract test
 * (that is test/oauth-contract.test.js) and it is not run by make check,
 * make hosted-check or CI. It contacts the real origin and the authorization
 * server its metadata names, and each run registers one OAuth client there.
 *
 *   npm run smoke:hosted --prefix hosted [-- --base URL]
 *   make hosted-smoke
 *
 * Checks: protected resource metadata for both MCP URLs, the root and the
 * /mcp alias, each with its own resource (held to
 * schemas/protected-resource.schema.json), the issuer's authorization server
 * metadata, /healthz, the unauthenticated 401 challenge on GET and POST to
 * "/" and "/mcp", each naming the metadata for its own path, the browser
 * landing page on both paths (and, on staging, its staging marker), dynamic client
 * registration, and, only when a token or the test account is in the
 * environment, the signed-in MCP path through the official SDK client,
 * including the getConnections statusSummary contract (blowhorn-mcp#70,
 * scripts/connections-summary.js), and, when Cloud serves them, tool titles
 * and annotations held to the tool contract, resources/list and
 * resources/templates/list, and prompts/list and prompts/get (feature
 * detected from initialize's capabilities: a Cloud without them is a named
 * skip, never a failure). With the test account (and no MCP token)
 * it signs in headlessly with authorization code + PKCE for the registered
 * client, catching the code on the loopback redirect, once for the /mcp
 * resource (the full signed-in checks on /mcp) and once for the root
 * resource (initialize and the exact tools/list on "/", the -root checks).
 * The client registers with, and the test account asks for, openid
 * offline_access plus the contract scope of each read tool the checks call,
 * as far as the authorization server's scopes_supported lists it
 * (scopePlan); consent is given for exactly those, and never for a write
 * scope, so the write tools are still refused. A check whose input is missing, or that
 * needs a person (email verification, a Cloudflare challenge, a consent
 * page with no plain form), is skipped with the reason; any failure exits 1.
 *
 * Every request sends User-Agent blowhorn-verify/1.0 (a default one can draw
 * a Cloudflare 1010 challenge) and follows no redirect by itself; the
 * sign-in follows them by hand. Tokens and the test account come from the
 * environment only, and every line printed is redacted of them, of cookie
 * and csrf values, of the code and verifier, and of any secret the
 * registration answers with.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { Validator } from "@cfworker/json-schema";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { OAuthClientInformationFullSchema, OAuthMetadataSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { DEFAULT_BASE, DEPLOYMENTS, VERSION, publicResource } from "../src/proxy.js";
import { DOCS_URL, LANDING_HEADERS, LOGO_SVG, REPO_URL, SITE_URL } from "../src/landing.js";
import { AUTHORIZATION_SERVER, PUBLIC_ORIGIN, metadataPath, protectedResourceMetadata } from "../src/metadata.js";
import { defaultUrl } from "./check-cloud-version.js";
import { checkConnectionsPage, judgeFilteredPage } from "./connections-summary.js";
import { BELOW_FLOOR_OPTIONAL, BELOW_FLOOR_REQUIRED, MEDIA_COMPLETE_TOOL, MEDIA_CREATE_TOOL, MEDIA_QUOTA_TOOL, MEDIA_WRITE_SCOPES, PLAN_GATED_TOOLS, SENSITIVE_TOOLS, TOOL_SCOPES, WRITE_SCOPES, WRITE_TOOLS, NEWEST_FLOOR, ORGANIZATION_SCOPED_READS, describeWithoutScope, expectedToolsForCloudVersion, floorVersionRequiring, scopeOf, setLabel } from "./hosted-tools.js";

const HOSTED = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRM_SCHEMA = JSON.parse(readFileSync(path.join(HOSTED, "schemas", "protected-resource.schema.json"), "utf8"));

export const USER_AGENT = "blowhorn-verify/1.0";
export const CLIENT_NAME_PREFIX = "blowhorn-mcp-hosted-smoke";
/**
 * The sign-in redirect is http://127.0.0.1:<port>/oauth/callback on a port
 * the OS picks for each run (RFC 8252 section 7.3), as native MCP clients do.
 * A fixed port made two runs on one computer, such as two make check runs at
 * once, fail with EADDRINUSE.
 */
export const LOOPBACK_HOST = "127.0.0.1";
export const REDIRECT_PATH = "/oauth/callback";
export const EXPECTED_PROTOCOL_VERSION = "2025-11-25";
/**
 * The tools Cloud's /mcp serves below the U6 floor (before the write tools): the six reads, with
 * getPlatformSessions optional. The live check does not use these; it uses
 * expectedToolsForCloudVersion for the Cloud version it reads. Both come from
 * schemas/hosted-mcp-tools.json.
 */
export const EXPECTED_TOOLS = BELOW_FLOOR_REQUIRED;
export const OPTIONAL_TOOLS = BELOW_FLOOR_OPTIONAL;
/**
 * Production's MCP resource. The wrong-audience mint on production uses this
 * URI: the authorization server issues a token, and the gateway at
 * https://mcp.blowhorn.ai/mcp must refuse it with 401 invalid_token.
 * Staging does not issue tokens for this URI; a request for it must be
 * refused with RFC 8707 invalid_target (check `invalid-target`). Do not add
 * this URI to staging audiences just to make a mint succeed.
 */
export const WRONG_AUDIENCE_RESOURCE = "https://cloud.blowhorn.ai/mcp";

/** A resource this deployment's authorization server will mint, but that the gateway under test must refuse. Production is WRONG_AUDIENCE_RESOURCE; staging is its own Cloud MCP resource. */
export function gatewayWrongAudienceResource(kind) {
  const d = DEPLOYMENTS.find((x) => x.name === kind);
  return d ? `${d.cloudBase}/mcp` : WRONG_AUDIENCE_RESOURCE;
}

function resultHasInvalidTarget(results) {
  return results.some((r) => /(?:^|[\s;])error="?invalid_target"?/i.test(r.detail ?? ""));
}

/** The tool whose page the connections-summary checks hold to the contract (blowhorn-mcp#70). */
export const CONNECTIONS_TOOL = "getConnections";
/** A page large enough to hold every connection of the test account, as in the issue's reproduction. */
const CONNECTIONS_PAGE_SIZE = 50;
/** A filter value no connection carries, for a status or type input that does not list its values. */
const ABSENT_FILTER_VALUE = "blowhorn-smoke-absent";
/** The note a known-defect skip carries: Cloud's summary ignores the filters. */
const SUMMARY_BUG = "Cloud still counts every kind in statusSummary (blowhorn-mcp#70); the expected answer is zeros or an omitted summary";

/** Tried in order for the one read tools/call. */
const READ_CALLS = ["getEvents", "listContentItems"];
const ACCEPT = "application/json, text/event-stream";

/** Always requested by the test account, as before Cloud gated reads: openid for the sign-in, offline_access for a refresh token. */
export const BASE_SCOPES = Object.freeze(["openid", "offline_access"]);
/**
 * The read tools the signed-in checks may call. The test account asks for their scopes, from the
 * contract. The write tools are called only to be refused, so their scopes are never asked for.
 */
export const READ_TOOLS_CALLED = Object.freeze([MEDIA_QUOTA_TOOL, CONNECTIONS_TOOL, ...READ_CALLS]);

/**
 * What the test account registers with and asks for at authorize, given the authorization server's
 * `scopes_supported` (RFC 8414). Each read scope the called tools need (`wanted`, scope to tools, in
 * first-seen order) is requested only when it is advertised: a scope off the registration allowlist
 * refuses the registration, and a Cloud that does not advertise a read scope does not gate that read
 * either. `unadvertised` lists the read scopes left out; with no `scopes_supported` at all every read
 * scope is left out. `requested` is BASE_SCOPES plus the advertised read scopes.
 */
export function scopePlan(scopesSupported) {
  const wanted = new Map();
  for (const tool of READ_TOOLS_CALLED) wanted.set(scopeOf(tool), [...(wanted.get(scopeOf(tool)) ?? []), tool]);
  const advertised = Array.isArray(scopesSupported) ? new Set(scopesSupported) : undefined;
  const reads = [...wanted.keys()];
  return {
    wanted,
    advertised: Boolean(advertised),
    requested: Object.freeze([...BASE_SCOPES, ...reads.filter((s) => advertised?.has(s))]),
    unadvertised: Object.freeze(reads.filter((s) => !advertised?.has(s))),
  };
}

/** The run's scope plan (run() sets it from the issuer metadata), or the plan for a server that advertises nothing. Every step reads the same one, so the client registers with what the sign-in asks for. */
const planOf = (ctx) => ctx.scopePlan ?? scopePlan(undefined);

/** Whether a scope string (space separated) names `scope`. */
const hasScope = (granted, scope) => typeof granted === "string" && granted.split(/\s+/).includes(scope);

/**
 * The scope="..." parameter of a WWW-Authenticate challenge, split on spaces, or null when it has none.
 * Cloud names the scope the call needs first, then the scopes the token already holds (the MCP
 * step-up challenge); an older Cloud named the needed scope alone. Either way the first is the one needed.
 */
const challengeScopes = (challenge) => {
  const m = /\bscope="([^"]*)"/i.exec(challenge ?? "");
  return m ? m[1].split(/\s+/).filter(Boolean) : null;
};

/** Whether a recorded tools/call answer (and the error the SDK threw for it) is an RFC 6750 403 insufficient_scope. */
const insufficientScope = (answer, err) => answer?.status === 403 && (/insufficient_scope/i.test(answer.challenge) || /insufficient_scope/i.test(String(err?.message)));

/**
 * Why a read tools/call threw, naming the tool and its contract scope when Cloud refused it for scope.
 * `requested` is the scope list the token was asked for (the test account), or undefined for a
 * supplied token. Every refusal for scope fails: for a scope the smoke requested (Cloud or consent
 * dropped it), for a scope the authorization server does not advertise (no client can register for
 * it), and for a scope other than the contract's (the contract and Cloud's catalog disagree).
 */
export function readFailure(tool, err, answer, requested) {
  if (!insufficientScope(answer, err)) return `tools/call ${tool} failed: ${err?.message ?? err}`;
  const scope = scopeOf(tool);
  const needed = challengeScopes(answer.challenge)?.[0];
  const refused = `tools/call ${tool} was refused with 403 insufficient_scope`;
  if (needed && needed !== scope) return `${refused} for scope "${needed}", but the contract says it needs ${scope}`;
  if (!requested) return `${refused} for ${scope}: this token does not hold it`;
  if (requested.includes(scope)) return `${refused} for ${scope}, which the smoke requested at registration and authorization`;
  return `${refused} for ${scope}, which the authorization server does not advertise in scopes_supported, so no client can register for it`;
}

/** Environment names, first set wins. */
export const ENV_NAMES = Object.freeze({
  base: ["SMOKE_HOSTED_BASE"],
  mcpToken: ["SMOKE_HOSTED_TOKEN", "BLOWHORN_MCP_TOKEN"],
  writeToken: ["SMOKE_HOSTED_WRITE_TOKEN"],
  cloudToken: ["BLOWHORN_CLOUD_TOKEN"],
  wrongAudToken: ["SMOKE_HOSTED_WRONG_AUD_TOKEN"],
  organization: ["SMOKE_HOSTED_ORGANIZATION_ID", "BLOWHORN_CLOUD_ORGANIZATION"],
  testEmail: ["BLOWHORN_MCP_TEST_EMAIL"],
  testPassword: ["BLOWHORN_MCP_TEST_PASSWORD"],
  testPasswordStaging: ["BLOWHORN_MCP_TEST_PASSWORD_STAGING"],
});

/** Issuers the test account may sign in at, and the password env each one uses. No other host receives the password. Loopback http origins (the mock tests) use BLOWHORN_MCP_TEST_PASSWORD. */
export const TEST_ACCOUNT_ISSUERS = Object.freeze({
  "https://cloud.blowhorn.ai": "BLOWHORN_MCP_TEST_PASSWORD",
  "https://staging-cloud.layer5.io": "BLOWHORN_MCP_TEST_PASSWORD_STAGING",
});

/** The allowlist entry for this authorization server origin, or null when the password must not be sent there. */
export function testAccountIssuer(origin) {
  if (origin && TEST_ACCOUNT_ISSUERS[origin]) return { origin, passwordEnv: TEST_ACCOUNT_ISSUERS[origin] };
  try {
    const url = new URL(origin);
    if (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
      return { origin, passwordEnv: "BLOWHORN_MCP_TEST_PASSWORD", loopback: true };
    }
  } catch {
    return null;
  }
  return null;
}

export const STAGING_ACCOUNT_UNPROVISIONED = "staging test account not provisioned";

function fromEnv(env, key) {
  for (const name of ENV_NAMES[key]) if (env[name]) return { name, value: env[name] };
  return undefined;
}

/** A fetch that always sends the smoke User-Agent and never follows a redirect. */
export function smokeFetch(fetchImpl = globalThis.fetch) {
  return (input, init = {}) => {
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set("User-Agent", USER_AGENT);
    return fetchImpl(input, { ...init, headers, redirect: "manual" });
  };
}

/** Replaces every known secret, and any Bearer credential, with [redacted]. */
export function redact(text, secrets) {
  let out = String(text);
  for (const s of [...secrets].filter(Boolean).sort((a, b) => b.length - a.length)) out = out.split(s).join("[redacted]");
  return out.replace(/\b(Bearer)\s+(?!resource_metadata|error|realm|scope)[A-Za-z0-9._~+/=-]+/gi, "$1 [redacted]");
}

/** Normalizes a base URL to its origin-plus-path with no trailing slash. */
export function normalizeBase(raw) {
  const url = new URL(raw);
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(`base must be http(s): ${raw}`);
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/**
 * The MCP URLs the smoke checks, each with the suffix its check names carry:
 * "/mcp" keeps the original names (history stays comparable), and "/", the
 * public MCP URL, adds "-root".
 */
export const MCP_TARGETS = Object.freeze([
  Object.freeze({ path: "/mcp", suffix: "" }),
  Object.freeze({ path: "/", suffix: "-root" }),
]);

/**
 * The checked-in PRM schema for `base`. A known public origin (production or
 * staging, schemas/deployments.json) is held to it as is, its resources to
 * its own issuer; for another base only the allowed resource values (that
 * base's root and /mcp resources) and issuer values move, and the known-pair
 * constraint is dropped.
 */
export function prmSchema(base) {
  const resources = MCP_TARGETS.map((t) => publicResource(base, t.path));
  if (resources.every((r) => PRM_SCHEMA.properties.resource.enum.includes(r))) return PRM_SCHEMA;
  const schema = structuredClone(PRM_SCHEMA);
  schema.properties.resource.enum = resources;
  delete schema.properties.authorization_servers.items.enum;
  delete schema.oneOf;
  return schema;
}

/** Collects one result per check and prints it, redacted, as it lands. */
class Report {
  constructor(write, secrets) {
    this.write = write;
    this.secrets = secrets;
    this.results = [];
  }
  add(status, name, detail) {
    this.results.push({ status, name, detail });
    this.write(redact(`${status.toUpperCase().padEnd(4)} ${name}: ${detail}`, this.secrets));
  }
  pass(name, detail) {
    this.add("pass", name, detail);
  }
  fail(name, detail) {
    this.add("fail", name, detail);
  }
  skip(name, detail) {
    this.add("skip", name, detail);
  }
  note(text) {
    this.write(redact(`     ${text}`, this.secrets));
  }
  get failed() {
    return this.results.filter((r) => r.status === "fail").length;
  }
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

function schemaErrors(result) {
  return result.errors.map((e) => `${e.instanceLocation} ${e.error}`).join("; ");
}

function zodErrors(result) {
  return result.error.issues.map((i) => `${i.path.join(".") || "(root)"} ${i.message}`).join("; ");
}

/**
 * GET the RFC 9728 document of each MCP URL (`prm` for /mcp, `prm-root` for
 * the root), each held to its own resource; then `prm-same` requires the two
 * to agree on everything but `resource`. Returns the issuer to follow, or
 * undefined.
 */
export async function checkProtectedResource(ctx) {
  const { base, fetch, report } = ctx;
  const validator = new Validator(prmSchema(base));
  const expected = protectedResourceMetadata("/mcp");
  // A known public origin is held to its own issuer (schemas/deployments.json).
  const known = DEPLOYMENTS.find((d) => d.publicOrigin === base);
  const docs = [];
  for (const { path: mcpPath, suffix } of MCP_TARGETS) {
    const name = `prm${suffix}`;
    const p = metadataPath(mcpPath);
    const wantResource = publicResource(base, mcpPath);
    const res = await fetch(`${base}${p}`, { headers: { Accept: "application/json" } });
    const doc = await readJson(res);
    const problems = [];
    if (res.status !== 200) problems.push("expected 200");
    if (!doc) problems.push("body is not JSON");
    else {
      const result = validator.validate(doc);
      if (!result.valid) problems.push(`schema: ${schemaErrors(result)}`);
      if (doc.resource !== wantResource) problems.push(`resource ${doc.resource} is not ${wantResource}`);
      if (known && JSON.stringify(doc.authorization_servers) !== JSON.stringify([known.cloudBase])) problems.push(`authorization_servers is not [${known.cloudBase}]`);
      if (JSON.stringify(doc.bearer_methods_supported) !== JSON.stringify(expected.bearer_methods_supported)) problems.push("bearer_methods_supported is not [header]");
      if (doc.resource_name !== expected.resource_name) problems.push(`resource_name is not ${expected.resource_name}`);
    }
    const detail = `GET ${p} ${res.status}${doc ? ` resource=${doc.resource} authorization_servers=${JSON.stringify(doc.authorization_servers)}` : ""}`;
    if (problems.length) report.fail(name, `${detail} (${problems.join("; ")})`);
    else report.pass(name, detail);
    docs.push(problems.length ? undefined : { path: p, doc });
  }
  if (docs.some((d) => !d)) return undefined;
  const [first, ...rest] = docs.map(({ path: p, doc }) => ({ path: p, shared: JSON.stringify({ ...doc, resource: undefined }) }));
  const differs = rest.find((d) => d.shared !== first.shared);
  if (differs) {
    report.fail("prm-same", `${first.path} and ${differs.path} differ in more than resource`);
    return undefined;
  }
  report.pass("prm-same", `${docs.map((d) => d.path).join(" and ")} differ only in resource`);
  return docs[0].doc.authorization_servers[0];
}

function sameOrigin(url, base) {
  try {
    return Boolean(url) && new URL(url).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

/** GET the issuer's RFC 8414 metadata (path-inserted and origin root); returns the first valid document. */
export async function checkAuthorizationServer(ctx, issuer) {
  const { fetch, report } = ctx;
  if (!issuer) {
    report.skip("as-metadata", "no issuer: the protected resource metadata check failed");
    return undefined;
  }
  const wantRegistration = issuer === AUTHORIZATION_SERVER ? `${DEFAULT_BASE}/oauth2/register` : undefined;
  const wantAuthorize = issuer === AUTHORIZATION_SERVER ? `${DEFAULT_BASE}/oauth2/auth` : undefined;
  const wantToken = issuer === AUTHORIZATION_SERVER ? `${DEFAULT_BASE}/oauth2/token` : undefined;
  const { origin, pathname } = new URL(issuer);
  const urls = [
    ["as-metadata", `${origin}/.well-known/oauth-authorization-server${pathname.replace(/\/+$/, "")}`],
    ["as-metadata-root", `${origin}/.well-known/oauth-authorization-server`],
  ];
  let registration;
  let metadata;
  for (const [name, url] of urls) {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    const doc = await readJson(res);
    const problems = [];
    if (res.status !== 200) problems.push("expected 200");
    if (!doc) problems.push("body is not JSON");
    else {
      const parsed = OAuthMetadataSchema.safeParse(doc);
      if (!parsed.success) problems.push(`schema: ${zodErrors(parsed)}`);
      if (doc.issuer !== issuer) problems.push(`issuer ${doc.issuer} is not ${issuer}`);
      // Pin production Cloud's authorize and token paths; a document that
      // points them at another origin is left to the test-account pin check.
      if (wantAuthorize && sameOrigin(doc.authorization_endpoint, DEFAULT_BASE) && doc.authorization_endpoint !== wantAuthorize) problems.push(`authorization_endpoint is not ${wantAuthorize}`);
      if (wantToken && sameOrigin(doc.token_endpoint, DEFAULT_BASE) && doc.token_endpoint !== wantToken) problems.push(`token_endpoint is not ${wantToken}`);
      if (!doc.registration_endpoint) problems.push("no registration_endpoint");
      else if (wantRegistration && doc.registration_endpoint !== wantRegistration) problems.push(`registration_endpoint is not ${wantRegistration}`);
      else if (registration && doc.registration_endpoint !== registration) problems.push("registration_endpoint differs from the path-inserted document's");
    }
    const detail = `GET ${url} ${res.status}${doc?.registration_endpoint ? ` registration_endpoint=${doc.registration_endpoint}` : ""}`;
    if (problems.length) report.fail(name, `${detail} (${problems.join("; ")})`);
    else {
      report.pass(name, detail);
      registration ??= doc.registration_endpoint;
      metadata ??= doc;
    }
  }
  return metadata;
}

export async function checkHealth(ctx) {
  const { base, fetch, report } = ctx;
  const res = await fetch(`${base}/healthz`);
  if (res.status === 200) report.pass("healthz", `GET /healthz ${res.status}`);
  else report.fail("healthz", `GET /healthz ${res.status} (expected 200)`);
}

/** An initialize request body for the raw (no SDK) 401 checks. */
function initializeBody() {
  return JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: EXPECTED_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: CLIENT_NAME_PREFIX, version: VERSION } } });
}

/** The URL of an MCP path ("/" or "/mcp") at the base under test. */
function mcpUrl(base, mcpPath) {
  return mcpPath === "/" ? `${base}/` : `${base}${mcpPath}`;
}

function postInitialize(ctx, authorization, mcpPath = "/mcp") {
  const headers = { "Content-Type": "application/json", Accept: ACCEPT };
  if (authorization) headers.Authorization = authorization;
  return ctx.fetch(mcpUrl(ctx.base, mcpPath), { method: "POST", headers, body: initializeBody() });
}

/**
 * GET and POST with no token on each MCP URL: 401 and a Bearer challenge
 * naming this origin's metadata for that path (`mcp-get-401` and
 * `mcp-post-401` on /mcp, the same names with `-root` on "/").
 */
export async function checkUnauthenticated(ctx) {
  const { base, fetch, report } = ctx;
  const tries = MCP_TARGETS.flatMap(({ path: mcpPath, suffix }) => {
    const wantMetadata = `resource_metadata="${base}${metadataPath(mcpPath)}"`;
    return [
      [`mcp-get-401${suffix}`, `GET ${mcpPath}`, wantMetadata, () => fetch(mcpUrl(base, mcpPath), { headers: { Accept: "text/event-stream" } })],
      [`mcp-post-401${suffix}`, `POST ${mcpPath} initialize`, wantMetadata, () => postInitialize(ctx, undefined, mcpPath)],
    ];
  });
  for (const [name, label, wantMetadata, send] of tries) {
    const res = await send();
    await res.body?.cancel();
    const challenge = res.headers.get("WWW-Authenticate") || "";
    const problems = [];
    if (res.status !== 401) problems.push("expected 401");
    if (!/^Bearer\b/i.test(challenge)) problems.push("WWW-Authenticate is not a Bearer-scheme challenge");
    if (!challenge.includes(wantMetadata)) problems.push(`WWW-Authenticate lacks ${wantMetadata}`);
    const detail = `${label} ${res.status} WWW-Authenticate: ${challenge || "(none)"}`;
    if (problems.length) report.fail(name, `${detail} (${problems.join("; ")})`);
    else report.pass(name, detail);
  }
}

/**
 * HTML with Cloudflare Insights beacons the blowhorn.ai zone may inject
 * before </body> removed. Those tags have src on static.cloudflareinsights.com
 * /beacon.min.js only. Anything else, including an inline script, stays.
 */
export function htmlWithoutCloudflareInsights(html) {
  return String(html).replace(/<script\b[^>]*\bsrc="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js\/[^"]+"[^>]*>\s*<\/script>/gi, "");
}

/** The Accept header a browser sends on a top-level navigation. */
const BROWSER_ACCEPT = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

/**
 * GET with a browser Accept and no Authorization on each MCP URL: the HTML
 * landing page (`mcp-get-landing` on /mcp, `mcp-get-landing-root` on "/"),
 * with the headers and copy of src/landing.js. It names this origin's own
 * connector URL, and is marked staging exactly when the base is a staging
 * deployment's public origin (schemas/deployments.json). A Cloudflare
 * Insights beacon the zone may append to HTML is ignored; any other script
 * fails. The 401 checks above keep proving that a non-browser GET and every
 * POST is still refused.
 */
export async function checkLanding(ctx) {
  const { base, fetch, report } = ctx;
  const staging = DEPLOYMENTS.some((d) => d.name === "staging" && d.publicOrigin === base);
  for (const { path: mcpPath, suffix } of MCP_TARGETS) {
    const name = `mcp-get-landing${suffix}`;
    const res = await fetch(mcpUrl(base, mcpPath), { headers: { Accept: BROWSER_ACCEPT } });
    const text = await res.text();
    const problems = [];
    if (res.status !== 200) problems.push("expected 200");
    for (const header of ["Content-Type", "Content-Security-Policy", "Vary"]) {
      if (res.headers.get(header) !== LANDING_HEADERS[header]) problems.push(`${header} is ${JSON.stringify(res.headers.get(header))}, not ${JSON.stringify(LANDING_HEADERS[header])}`);
    }
    if (!/^public, max-age=\d{1,3}$/.test(res.headers.get("Cache-Control") ?? "")) problems.push("Cache-Control is not a short public max-age");
    if (res.headers.get("WWW-Authenticate")) problems.push("a WWW-Authenticate challenge came with the page");
    const wants = [
      ["the Blowhorn logo", LOGO_SVG],
      [`the connector URL ${base}`, `<pre><code>${base}</code></pre>`],
      ["the docs link", `href="${DOCS_URL}"`],
      ["the Blowhorn site link", `href="${SITE_URL}"`],
      ["the GitHub link", `href="${REPO_URL}"`],
    ];
    for (const [what, snippet] of wants) if (!text.includes(snippet)) problems.push(`the page lacks ${what}`);
    // The blowhorn.ai zone may append a Cloudflare Insights beacon to HTML.
    // The page's CSP has no script-src, so browsers do not run it. Any other
    // script still fails.
    if (/<script/i.test(htmlWithoutCloudflareInsights(text))) problems.push("the page has a script");
    const marked = text.includes('class="env-note"');
    if (staging && !marked) problems.push("the staging page is not marked staging");
    if (!staging && marked) problems.push("a non-staging page is marked staging");
    const detail = `GET ${mcpPath} (Accept: text/html) ${res.status} ${res.headers.get("Content-Type") ?? "(no content type)"}${staging ? " marked staging" : ""}`;
    if (problems.length) report.fail(name, `${detail} (${problems.join("; ")})`);
    else report.pass(name, detail);
  }
}

/**
 * RFC 7591 registration of a public native client. Returns its client_id and
 * a cleanup (the RFC 7592 delete when offered) that run() calls once the
 * test account sign-in, which needs the client, is done.
 */
export async function checkRegistration(ctx, endpoint) {
  const { fetch, report, secrets, now } = ctx;
  if (!endpoint) {
    report.skip("dcr", "no registration_endpoint: the authorization server metadata check failed");
    return;
  }
  if (!ctx.loopback) {
    report.skip("dcr", "no redirect to register: the loopback check failed");
    return;
  }
  const clientName = `${CLIENT_NAME_PREFIX} ${now().toISOString()}`;
  // The client holds exactly what the test account will ask for: an authorize for a scope the client was not registered with is invalid_scope.
  const scope = planOf(ctx).requested;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [ctx.loopback.uri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      application_type: "native",
      scope: scope.join(" "),
    }),
  });
  const doc = await readJson(res);
  for (const key of ["client_secret", "registration_access_token"]) if (typeof doc?.[key] === "string") secrets.add(doc[key]);
  const problems = [];
  if (res.status !== 201) problems.push("expected 201");
  if (!doc) problems.push("body is not JSON");
  else {
    const parsed = OAuthClientInformationFullSchema.safeParse(doc);
    if (!parsed.success) problems.push(`schema: ${zodErrors(parsed)}`);
    if (!doc.client_id) problems.push("no client_id");
    if (doc.token_endpoint_auth_method !== "none") problems.push(`token_endpoint_auth_method is ${doc.token_endpoint_auth_method}, not none`);
    if (doc.client_secret) problems.push("a client_secret was returned for a public client (redacted)");
    // RFC 7591 section 3.2.1: the answer carries the registered metadata. A registered scope that drops one asked for would make that authorize fail.
    const dropped = typeof doc.scope === "string" ? scope.filter((s) => !hasScope(doc.scope, s)) : [];
    if (dropped.length) problems.push(`the registered scope "${doc.scope}" lacks ${dropped.join(", ")}`);
  }
  const detail = `POST ${endpoint} ${res.status}${doc?.client_id ? ` client_id=${doc.client_id} token_endpoint_auth_method=${doc.token_endpoint_auth_method}` : ""} client_name="${clientName}" scope="${scope.join(" ")}"`;
  if (problems.length) report.fail("dcr", `${detail} (${problems.join("; ")})`);
  else report.pass("dcr", detail);
  if (!doc?.client_id) return undefined;

  const cleanup = async () => {
    if (doc.registration_client_uri && doc.registration_access_token) {
      const del = await fetch(doc.registration_client_uri, { method: "DELETE", headers: { Authorization: `Bearer ${doc.registration_access_token}` } });
      await del.body?.cancel();
      if (del.status === 204 || del.status === 200) report.pass("dcr-cleanup", `DELETE registration_client_uri ${del.status}`);
      else report.fail("dcr-cleanup", `DELETE registration_client_uri ${del.status} (expected 204); client "${clientName}" is left in the authorization server`);
    } else {
      report.skip(
        "dcr-cleanup",
        `the registration answer has no registration_client_uri and registration_access_token, so RFC 7592 delete is not available; client "${clientName}" (client_id=${doc.client_id}) is left in the authorization server`,
      );
    }
  };
  return { clientId: doc.client_id, cleanup };
}
/*
 * The test account path: one authorization code + PKCE grant with no
 * browser. The authorize URL goes to the issuer's authorization_endpoint
 * with resource <base>/mcp, so the audience is bound at authorize and consent
 * time (Cloud refuses client credentials by design). Sign-in is the same
 * Cloud-brokered flow the product uses (GET /api/auth/flow, POST
 * /api/auth/flow/submit); nothing here talks to the identity service
 * directly. Any hop that needs a person (email verification, a Cloudflare
 * challenge, a consent page that cannot be accepted through a plain HTML form
 * or Cloud's consent-request API) is a skip that names the URL and the step,
 * never a pass.
 */
const MAX_HOPS = 20;

const base64url = (buf) => Buffer.from(buf).toString("base64url");

/** True when the test account may be sent to this authorization server origin. */
function testAccountOrigin(origin) {
  return testAccountIssuer(origin) != null;
}

function allowlistSkipDetail(origin, tokens) {
  const allowed = Object.keys(TEST_ACCOUNT_ISSUERS).join(", ");
  return `test account sign-in skipped: the authorization_endpoint is at ${origin}, which is not on the test-account issuer allowlist (${allowed}); ${tokens} can still check this base`;
}

/** Where to send a person to finish what the smoke could not do headlessly. */
function personStep(flow) {
  return `a person (or a browser driver) must open ${flow.authorize.href}, sign in as ${flow.email.value} and accept consent, then re-run the smoke`;
}

/** Cookies per host. Values go into the redaction set as they arrive; only names are ever printed. */
class CookieJar {
  constructor(ctx) {
    this.ctx = ctx;
    this.hosts = new Map();
  }
  cookies(url) {
    if (!this.hosts.has(url.hostname)) this.hosts.set(url.hostname, new Map());
    return this.hosts.get(url.hostname);
  }
  names(url) {
    return [...this.cookies(url).keys()];
  }
  /** ctx.fetch (smoke User-Agent, no redirect) with this host's cookies, storing what it sets. */
  async fetch(url, init = {}) {
    const jar = this.cookies(url);
    const headers = { ...init.headers };
    if (jar.size) headers.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await this.ctx.fetch(url.href, { ...init, headers });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const pair = line.split(";")[0];
      const eq = pair.indexOf("=");
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!value || /;\s*max-age=0\b/i.test(line)) jar.delete(name);
      else {
        jar.set(name, value);
        if (value.length >= 6) this.ctx.secrets.add(value);
      }
    }
    return res;
  }
}

/** A Cloudflare challenge or block page, which needs a browser. */
function cloudflareChallenge(res, body) {
  if (res.headers.get("cf-mitigated") === "challenge") return true;
  return [403, 429, 503].includes(res.status) && /error code: 1010|cf-chl|challenge-platform|Just a moment|Attention Required/i.test(body);
}

/**
 * GETs `start` and follows redirects by hand until something needs this
 * script: the loopback callback (fetched, so the listener catches it), a
 * login challenge, the verification page, or a page that answers 200.
 * Never leaves the authorization_endpoint's origin, except to the loopback.
 */
async function browse(ctx, jar, flow, start) {
  let url = new URL(start);
  for (let hop = 0; hop < MAX_HOPS; hop++) {
    if (url.origin === flow.redirect.origin && url.pathname === flow.redirect.pathname) {
      const res = await ctx.fetch(url.href);
      await res.body?.cancel();
      return { kind: "callback", url };
    }
    if (url.origin !== flow.origin) return { kind: "off-origin", url };
    if (url.searchParams.has("login_challenge")) return { kind: "login", url };
    if (url.pathname.startsWith("/verification")) return { kind: "verification", url };
    const res = await jar.fetch(url, { headers: { Accept: "text/html,application/json" } });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      await res.body?.cancel();
      url = new URL(location, url);
      continue;
    }
    const body = await res.text();
    if (cloudflareChallenge(res, body)) return { kind: "challenge", url, res };
    if (url.searchParams.has("consent_challenge") && res.status === 200) return { kind: "consent", url, res, body };
    return { kind: "page", url, res, body };
  }
  return { kind: "too-many", url };
}

function parseAttrs(tag) {
  const attrs = {};
  for (const m of tag.matchAll(/([a-zA-Z_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? "";
  return attrs;
}

/**
 * The fields of a plain HTML consent form (POST, carries consent_challenge,
 * has an accept button), or undefined when the page has none: a JavaScript
 * widget cannot be completed here. Each `grant_scope` checkbox is a scope the
 * page offers (`offered`); only those in `scopes` (the scopes the smoke
 * requested) are granted, checked or not, so consent is given for exactly
 * the requested scopes and never for one the page adds.
 */
export function consentForm(html, pageUrl, scopes = []) {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const form = parseAttrs(m[1]);
    if ((form.method ?? "get").toLowerCase() !== "post") continue;
    const fields = new URLSearchParams();
    const offered = [];
    let accept;
    const controls = [...m[2].matchAll(/<input\b([^>]*)>/gi)].map(([, rest]) => [parseAttrs(rest), "text", ""]);
    for (const [, rest, text] of m[2].matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) controls.push([parseAttrs(rest), "submit", text]);
    for (const [a, fallback, text] of controls) {
      const type = (a.type ?? fallback).toLowerCase();
      if (!a.name) continue;
      if (type === "submit") {
        if (!accept && /accept|allow|approve|authori[sz]e|consent|yes/i.test(`${a.value ?? ""} ${text ?? ""}`)) accept = [a.name, a.value ?? ""];
      } else if (a.name === "grant_scope") {
        offered.push(a.value ?? "");
        if (scopes.includes(a.value)) fields.append(a.name, a.value);
      } else if (type === "hidden" || type === "text" || (type === "checkbox" && "checked" in a)) fields.append(a.name, a.value ?? "");
    }
    if (!fields.has("consent_challenge") || !accept) continue;
    fields.append(...accept);
    return { action: new URL(form.action || pageUrl.href, pageUrl), fields, offered };
  }
  return undefined;
}

/**
 * How the scopes a consent page or Cloud's consent request lists differ from the ones the smoke
 * requested, as one clause, or undefined when they are the same set.
 */
function scopeMismatch(listed, requested) {
  const extra = listed.filter((s) => !requested.includes(s));
  const missing = requested.filter((s) => !listed.includes(s));
  const parts = [extra.length && `adds ${extra.join(", ")}, which the smoke did not request`, missing.length && `lacks ${missing.join(", ")}, which the smoke requested`].filter(Boolean);
  return parts.length ? parts.join(" and ") : undefined;
}

/**
 * A login flow document in either shape: Cloud's wrapper (`{ flow: { id,
 * action, nodes, messages }, org, config }`) or a raw Kratos flow (`{ id,
 * ui: { action, nodes, messages } }`). Missing parts are empty.
 */
export function loginFlow(doc) {
  const raw = doc?.flow && typeof doc.flow === "object" ? doc.flow : doc;
  const ui = raw?.ui && typeof raw.ui === "object" ? raw.ui : raw;
  return {
    id: typeof raw?.id === "string" && raw.id ? raw.id : undefined,
    action: typeof raw?.action === "string" && raw.action ? raw.action : typeof ui?.action === "string" && ui.action ? ui.action : undefined,
    nodes: Array.isArray(ui?.nodes) ? ui.nodes : [],
    messages: Array.isArray(ui?.messages) ? ui.messages : [],
  };
}

/** Kratos UI message texts, for a login that was refused. */
function uiMessages(doc) {
  const { nodes, messages } = loginFlow(doc);
  return [...messages, ...nodes.flatMap((n) => n.messages ?? [])].map((m) => m?.text ?? m?.id).filter(Boolean);
}

/** The JSON body's top-level keys, for a fail message that must not print the body. */
function topKeys(doc) {
  return doc && typeof doc === "object" && !Array.isArray(doc) ? Object.keys(doc).join(",") || "(none)" : "(not a JSON object)";
}

/** The Cloud-brokered password login. Returns the URL to continue at, or undefined after reporting why not. */
async function signIn(ctx, jar, flow, loginUrl) {
  const { report, secrets } = ctx;
  const flowUrl = new URL("/api/auth/flow", flow.origin);
  flowUrl.searchParams.set("type", "login");
  const challenge = loginUrl.searchParams.get("login_challenge");
  if (challenge) flowUrl.searchParams.set("login_challenge", challenge);
  const res = await jar.fetch(flowUrl, { headers: { Accept: "application/json" } });
  const text = await res.text();
  if (cloudflareChallenge(res, text)) {
    report.skip("user-login", `GET ${flowUrl.origin}${flowUrl.pathname}?type=login ${res.status} is a Cloudflare challenge; ${personStep(flow)}`);
    return undefined;
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {}
  const login = loginFlow(doc);
  if (res.status !== 200 || !login.id) {
    const keys = res.status === 200 ? `; top-level keys: ${topKeys(doc)}` : "";
    report.fail("user-login", `GET ${flowUrl.origin}${flowUrl.pathname}?type=login ${res.status} (expected 200 and a login flow id at flow.id or id${keys})`);
    return undefined;
  }
  const { nodes } = login;
  const csrf = nodes.find((n) => n.attributes?.name === "csrf_token")?.attributes?.value ?? doc.csrf_token;
  if (csrf) secrets.add(csrf);
  if (nodes.some((n) => n.group === "captcha" || /captcha|turnstile/i.test(n.attributes?.name ?? ""))) {
    report.skip("user-login", `the login flow at ${flow.origin} has a captcha; ${personStep(flow)}`);
    return undefined;
  }

  // The flow's own action when it names one, else the documented submit path; either way only on the pinned origin.
  const submit = new URL(login.action ?? "/api/auth/flow/submit", flow.origin);
  if (submit.origin !== flow.origin) {
    report.skip("user-login", `the login flow's action is at ${submit.origin}, off ${flow.origin}, and is not submitted; the test account is only sent to ${flow.origin}`);
    return undefined;
  }
  if (!submit.searchParams.has("id")) submit.searchParams.set("id", login.id);
  if (!submit.searchParams.has("type")) submit.searchParams.set("type", "login");
  const form = new URLSearchParams({ identifier: flow.email.value, password: flow.password.value, method: "password" });
  if (csrf) form.set("csrf_token", csrf);
  const sub = await jar.fetch(submit, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: form.toString() });
  const subText = await sub.text();
  let answer;
  try {
    answer = JSON.parse(subText);
  } catch {}
  const location = sub.headers.get("location") ?? answer?.redirect_browser_to ?? answer?.flow?.redirect_browser_to;
  const errorId = answer?.error?.id ?? answer?.flow?.error?.id;
  const next = location ? new URL(location, submit) : undefined;
  const detail = `POST ${submit.origin}${submit.pathname}?type=login ${sub.status}${next ? ` Location: ${next.origin}${next.pathname}` : ""}`;
  const messages = uiMessages(answer);
  if (cloudflareChallenge(sub, subText)) {
    report.skip("user-login", `${detail} is a Cloudflare challenge; ${personStep(flow)}`);
    return undefined;
  }
  if (next?.pathname.startsWith("/verification") || errorId === "session_verified_address_required" || messages.some((m) => /not (been )?verified|verif(y|ication) (your|the) (email|address)/i.test(m))) {
    report.skip("user-login", `${detail}: email verification is required for ${flow.email.name}=${flow.email.value}. A person who can read that inbox must open the verification link Cloud sent to it, then re-run the smoke; the signed-in user-token checks are skipped until then`);
    return undefined;
  }
  if (sub.status >= 400 || !next) {
    report.fail("user-login", `${detail} (the login was refused${messages.length ? `: ${messages.join("; ")}` : ""})`);
    return undefined;
  }
  const session = jar.names(submit).filter((n) => /session/i.test(n));
  if (!session.length) {
    report.fail("user-login", `${detail} (no session cookie was set; cookies: ${jar.names(submit).join(",") || "(none)"})`);
    return undefined;
  }
  report.pass("user-login", `${detail} session cookie ${session.join(",")} set for ${flow.email.value}`);
  return next;
}

/** Cloud's consent-request read and accept paths (meshery/schemas oauth_consent_request). */
const CONSENT_REQUEST_PATH = "/api/identity/oauth/consent-requests";
const CONSENT_ACCEPT_PATH = "/api/identity/oauth/consent-requests/accept";

/**
 * Reads the pending consent request (getOauthConsentRequest) and holds its
 * requestedScopes to the scopes the smoke requested. Accept grants exactly
 * requestedScopes, so this is what makes the accept grant exactly what the
 * smoke asked for. A read that does not answer 200 with requestedScopes is not a failure here:
 * the accept still grants only what the client requested, and the token's
 * granted scope is checked after the exchange (user-token-read-scopes).
 * Returns { scopes } (the request's scopes, or undefined when the read did
 * not list them) to go on to the accept, or undefined after reporting a
 * mismatch.
 */
async function readConsentRequest(ctx, jar, flow, challenge, where) {
  const url = new URL(CONSENT_REQUEST_PATH, flow.origin);
  url.searchParams.set("consentChallenge", challenge);
  const res = await jar.fetch(url, { headers: { Accept: "application/json" } });
  const doc = await readJson(res);
  if (res.status !== 200 || !Array.isArray(doc?.requestedScopes)) {
    ctx.report.note(`GET ${url.origin}${url.pathname} ${res.status} did not list the requested scopes; the accept grants what the client requested`);
    return {};
  }
  const listed = doc.requestedScopes.filter((s) => typeof s === "string");
  const mismatch = scopeMismatch(listed, flow.scopes);
  if (mismatch) {
    ctx.report.fail("user-consent", `the consent request at ${where} lists "${listed.join(" ")}", which ${mismatch}; consent was not given`);
    return undefined;
  }
  return { scopes: listed };
}

/**
 * Accepts consent through a plain HTML form when the page has one, otherwise
 * through Cloud's consent-request API (the hosted page is a JavaScript widget
 * and the binding cookie /consent set is the only credential). Either way it
 * consents to exactly the scopes the smoke requested (`flow.scopes`): a form
 * whose scope checkboxes list another set, or a consent request whose
 * requestedScopes do, fails and is not accepted. A consent page that lists
 * more scopes than an earlier run's (a new read scope) is accepted as long as
 * it lists exactly this run's. Returns the URL to continue at, or undefined
 * after reporting why not.
 */
async function giveConsent(ctx, jar, flow, page) {
  const where = `${page.url.origin}${page.url.pathname}`;
  const form = consentForm(page.body, page.url, flow.scopes);
  if (form) {
    if (form.action.origin !== flow.origin) {
      ctx.report.skip("user-consent", `the consent form at ${where} posts to ${form.action.origin}, not ${flow.origin}, and is not submitted; ${personStep(flow)}`);
      return undefined;
    }
    const mismatch = form.offered.length ? scopeMismatch(form.offered, flow.scopes) : undefined;
    if (mismatch) {
      ctx.report.fail("user-consent", `the consent form at ${where} offers "${form.offered.join(" ")}", which ${mismatch}; consent was not given`);
      return undefined;
    }
    const res = await jar.fetch(form.action, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "text/html,application/json" }, body: form.fields.toString() });
    const text = await res.text();
    const location = res.headers.get("location");
    if (cloudflareChallenge(res, text)) {
      ctx.report.skip("user-consent", `POST ${form.action.origin}${form.action.pathname} ${res.status} is a Cloudflare challenge; ${personStep(flow)}`);
      return undefined;
    }
    if (res.status < 300 || res.status >= 400 || !location) {
      ctx.report.fail("user-consent", `POST ${form.action.origin}${form.action.pathname} ${res.status} (expected a redirect back to the authorization server)`);
      return undefined;
    }
    ctx.report.pass("user-consent", `consent form at ${where} accepted: POST ${res.status} ${form.offered.length ? `granting scope "${form.fields.getAll("grant_scope").join(" ")}"` : "(the form lists no scopes; the authorization server grants what the client requested)"}`);
    return new URL(location, form.action);
  }

  const challenge = page.url.searchParams.get("consent_challenge");
  if (typeof challenge === "string" && challenge.length >= 6) ctx.secrets.add(challenge);
  if (!challenge) {
    ctx.report.skip("user-consent", `GET ${where} ${page.res.status} is a consent page with no plain HTML form and no consent_challenge; ${personStep(flow)}`);
    return undefined;
  }
  const request = await readConsentRequest(ctx, jar, flow, challenge, where);
  if (!request) return undefined;
  const accept = new URL(CONSENT_ACCEPT_PATH, flow.origin);
  const res = await jar.fetch(accept, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ consentChallenge: challenge }) });
  const text = await res.text();
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {}
  const redirectTo = typeof doc?.redirectTo === "string" && doc.redirectTo ? doc.redirectTo : undefined;
  const detail = `POST ${accept.origin}${accept.pathname} ${res.status}`;
  if (cloudflareChallenge(res, text)) {
    ctx.report.skip("user-consent", `${detail} is a Cloudflare challenge; ${personStep(flow)}`);
    return undefined;
  }
  if ([401, 403, 404, 503].includes(res.status) || (res.status === 200 && !redirectTo)) {
    ctx.report.skip("user-consent", `GET ${where} ${page.res.status} has no plain HTML form, and ${detail}${res.status === 200 ? " (no redirectTo)" : ""}; ${personStep(flow)}`);
    return undefined;
  }
  if (res.status !== 200 || !redirectTo) {
    ctx.report.fail("user-consent", `GET ${where} ${page.res.status} has no plain HTML form, and ${detail} (expected 200 with redirectTo)`);
    return undefined;
  }
  const next = new URL(redirectTo, accept);
  if (next.origin !== flow.origin && next.origin !== LOOPBACK.origin) {
    ctx.report.skip("user-consent", `${detail} redirectTo is at ${next.origin}, off ${flow.origin}, and is not followed; ${personStep(flow)}`);
    return undefined;
  }
  ctx.report.pass("user-consent", `consent-request API at ${where} accepted: ${detail}${request.scopes ? ` for requestedScopes "${request.scopes.join(" ")}"` : ""}`);
  return next;
}

/** Reports a browse() that ended somewhere other than the callback. */
function stopped(ctx, flow, hop, stage) {
  const at = `${hop.url.origin}${hop.url.pathname}`;
  const err = hop.url.searchParams.get("error");
  if (err) return ctx.report.fail(stage, `${at} answered error=${err}${hop.url.searchParams.get("error_description") ? ` error_description=${hop.url.searchParams.get("error_description")}` : ""}`);
  switch (hop.kind) {
    case "challenge":
      return ctx.report.skip(stage, `GET ${hop.url.href} ${hop.res.status} is a Cloudflare challenge; ${personStep(flow)}`);
    case "verification":
      return ctx.report.skip(stage, `redirected to ${at}: email verification is required for ${flow.email.name}=${flow.email.value}. A person who can read that inbox must open the verification link Cloud sent to it, then re-run the smoke`);
    case "off-origin":
      return ctx.report.skip(stage, `a redirect went to ${at}, off ${flow.origin}, and is not followed; the test account is only sent to ${flow.origin}`);
    case "too-many":
      return ctx.report.fail(stage, `more than ${MAX_HOPS} redirects, last at ${at}`);
    case "login":
      return ctx.report.fail(stage, `asked to sign in again at ${at} after signing in`);
    case "consent":
      return ctx.report.fail(stage, `asked for consent again at ${at} after consenting`);
    default:
      if (hop.res.status >= 400) return ctx.report.fail(stage, `GET ${at} ${hop.res.status}`);
      return ctx.report.skip(stage, `GET ${hop.url.href} ${hop.res.status} is a page that needs a browser; ${personStep(flow)}`);
  }
}

/**
 * Listens on a port the OS picks for the sign-in redirect, for the whole run:
 * dcr registers this exact URI before any sign-in, and each sign-in awaits
 * next() for its callback.
 */
async function openLoopback() {
  const server = http.createServer();
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, LOOPBACK_HOST, ok);
  });
  const uri = `http://${LOOPBACK_HOST}:${server.address().port}${REDIRECT_PATH}`;
  let deliver;
  server.on("request", (req, res) => {
    const url = new URL(req.url, uri);
    if (url.pathname !== REDIRECT_PATH) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/plain" }).end("blowhorn-mcp-hosted smoke: signed in; this window can be closed.\n");
    deliver?.(url.searchParams);
    deliver = undefined;
  });
  return {
    uri,
    next: () => new Promise((resolve) => (deliver = resolve)),
    close: () => {
      server.closeAllConnections();
      return new Promise((r) => server.close(() => r()));
    },
  };
}

/** The `aud` of a JWT access token, or undefined for an opaque one. Decodes only; Cloud validates. */
function jwtAudience(token) {
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const aud = JSON.parse(Buffer.from(parts[1], "base64url").toString()).aud;
    return aud === undefined ? undefined : [aud].flat();
  } catch {
    return undefined;
  }
}

/**
 * Signs the test account in with authorization code + PKCE and exchanges the
 * code at the token_endpoint. Returns the access token, or undefined after
 * reporting why there is none.
 */
export async function obtainUserToken(ctx, as, clientId, email, password, { resource = `${ctx.base}/mcp` } = {}) {
  const { report, secrets } = ctx;
  if (!as?.authorization_endpoint || !as?.token_endpoint) {
    report.skip("user-token", "the authorization server metadata has no authorization_endpoint and token_endpoint");
    return undefined;
  }
  const origin = new URL(as.authorization_endpoint).origin;
  if (!testAccountOrigin(origin)) {
    report.skip("user-token", allowlistSkipDetail(origin, ENV_NAMES.mcpToken.join(" or ")));
    return undefined;
  }
  const verifier = base64url(randomBytes(32));
  const state = base64url(randomBytes(16));
  secrets.add(verifier);
  // The scopes the client was registered with (checkRegistration): the read scopes the checks need, as advertised.
  const scopes = [...planOf(ctx).requested];
  const redirect = new URL(ctx.loopback.uri);
  const authorize = new URL(as.authorization_endpoint);
  for (const [k, v] of Object.entries({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirect.href,
    scope: scopes.join(" "),
    resource,
    state,
    code_challenge: base64url(createHash("sha256").update(verifier).digest()),
    code_challenge_method: "S256",
  }))
    authorize.searchParams.set(k, v);
  const flow = { authorize, origin, email, password, scopes, redirect };

  // Asked for before the authorize, so a callback that arrives during browse() is caught.
  const callback = ctx.loopback.next();
  report.note(`test account sign-in for ${email.value} (${email.name}): authorization code + PKCE S256, resource ${resource}, scope "${scopes.join(" ")}", client_id ${clientId}`);
  const jar = new CookieJar(ctx);
  let hop = await browse(ctx, jar, flow, authorize);
  let signedIn = false;
  let consented = false;
  while (hop.kind === "login" || hop.kind === "consent") {
    let next;
    if (hop.kind === "login" && !signedIn) {
      signedIn = true;
      next = await signIn(ctx, jar, flow, hop.url);
    } else if (hop.kind === "consent" && !consented) {
      consented = true;
      next = await giveConsent(ctx, jar, flow, hop);
    } else break;
    if (!next) return undefined;
    hop = await browse(ctx, jar, flow, next);
  }
  if (hop.kind !== "callback") {
    stopped(ctx, flow, hop, hop.kind === "verification" ? "user-login" : "user-authorize");
    return undefined;
  }

  const query = await Promise.race([callback, new Promise((r) => setTimeout(() => r(undefined), 5000).unref())]);
  if (!query) {
    report.fail("user-authorize", `the redirect to ${redirect.href} did not reach the loopback listener`);
    return undefined;
  }
  const code = query.get("code");
  if (code) secrets.add(code);
  if (query.get("error")) {
    report.fail("user-authorize", `${redirect.href} error=${query.get("error")}${query.get("error_description") ? ` error_description=${query.get("error_description")}` : ""}`);
    return undefined;
  }
  if (query.get("state") !== state) {
    report.fail("user-authorize", `${redirect.href} state does not match the one sent`);
    return undefined;
  }
  if (!code) {
    report.fail("user-authorize", `${redirect.href} has no code`);
    return undefined;
  }
  report.pass("user-authorize", `authorization code caught on ${redirect.href}`);

  const res = await ctx.fetch(as.token_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: clientId, redirect_uri: redirect.href, resource }).toString(),
  });
  const doc = await readJson(res);
  for (const key of ["access_token", "refresh_token", "id_token"]) if (typeof doc?.[key] === "string") secrets.add(doc[key]);
  const aud = typeof doc?.access_token === "string" ? jwtAudience(doc.access_token) : undefined;
  const problems = [];
  if (res.status !== 200) problems.push(`expected 200${doc?.error ? `; error=${doc.error}${doc.error_description ? ` error_description=${doc.error_description}` : ""}` : ""}`);
  if (typeof doc?.access_token !== "string") problems.push("no access_token");
  if (doc?.token_type && doc.token_type.toLowerCase() !== "bearer") problems.push(`token_type is ${doc.token_type}, not bearer`);
  if (aud && !aud.includes(resource)) problems.push(`aud ${JSON.stringify(aud)} does not include ${resource}`);
  const detail = `POST ${as.token_endpoint} ${res.status}${doc?.token_type ? ` token_type="${doc.token_type}"` : ""}${doc?.expires_in ? ` expires_in=${doc.expires_in}` : ""}${doc?.scope ? ` scope="${doc.scope}"` : ""} aud=${aud ? JSON.stringify(aud) : "(opaque token; /mcp checks it)"}`;
  if (problems.length) {
    report.fail("user-token", `${detail} (${problems.join("; ")})`);
    return undefined;
  }
  report.pass("user-token", detail);
  if (typeof doc.scope === "string") (ctx.scopes ??= new Map()).set(doc.access_token, doc.scope);
  return doc.access_token;
}


/** The arguments for one read call, or a reason it cannot be made. */
function readCall(tools, organization) {
  for (const name of READ_CALLS) {
    const tool = tools.find((t) => t.name === name);
    if (!tool) continue;
    const required = tool.inputSchema?.required ?? [];
    const unknown = required.filter((r) => r !== "organizationId");
    if (unknown.length) continue;
    if (required.includes("organizationId")) {
      if (!organization) return { skip: `${name} requires organizationId and ${ENV_NAMES.organization.join(" and ")} are unset` };
      return { name, arguments: { organizationId: organization.value } };
    }
    return { name, arguments: {} };
  }
  return { skip: `none of ${READ_CALLS.join(", ")} can be called with only organizationId` };
}

/** The Cloud deployment (name, version URL) whose public origin is `base`, or whose cloudBase is the issuer's origin. */
export function cloudEnvironment(base, issuerOrigin) {
  const found = DEPLOYMENTS.find((d) => d.publicOrigin === base) ?? (issuerOrigin ? DEPLOYMENTS.find((d) => d.cloudBase === issuerOrigin) : undefined);
  return found ? { kind: found.name, url: defaultUrl(found.name) } : undefined;
}

/** GET the Cloud version for ctx.cloud, once per run. Returns { raw } or { error }. */
async function liveCloudVersion(ctx) {
  if (!ctx.cloud) return { error: `${ctx.base} is not a deployment in schemas/deployments.json, so the Cloud version and the expected tools are unknown` };
  ctx.cloud.version ??= (async () => {
    try {
      const res = await ctx.fetch(ctx.cloud.url, { redirect: "error", headers: { Accept: "application/json" } });
      if (!res.ok) return { error: `GET ${ctx.cloud.url} returned HTTP ${res.status}` };
      const doc = await res.json();
      return typeof doc?.version === "string" && doc.version ? { raw: doc.version } : { error: `GET ${ctx.cloud.url} has no version string` };
    } catch (err) {
      return { error: `GET ${ctx.cloud.url} failed: ${err?.message ?? err}` };
    }
  })();
  return ctx.cloud.version;
}

/** A value for each required property of a tool's input schema, so a call that must be refused is well formed. */
function markedArguments(tool, organization) {
  const props = tool.inputSchema?.properties ?? {};
  const out = {};
  for (const name of tool.inputSchema?.required ?? []) {
    const type = props[name]?.type;
    if (name === "organizationId") out[name] = organization?.value ?? "blowhorn-smoke-no-write";
    else if (type === "object") out[name] = {};
    else if (type === "array") out[name] = [];
    else if (type === "number" || type === "integer") out[name] = 0;
    else if (type === "boolean") out[name] = false;
    else out[name] = "blowhorn-smoke-test-do-not-create";
  }
  return out;
}

/**
 * The token holds no write scope, so every write tool Cloud lists at this version must be refused
 * with RFC 6750 403 insufficient_scope. Anything else, a success above all, fails. Each tool's scope
 * is its own, from the contract; a challenge that names scopes must name that one first (the scopes
 * the token holds follow it), which holds the contract's scope to Cloud's catalog. The challenge
 * must name this origin's RFC 9728 document for `mcpPath` as resource_metadata (the Worker rewrites
 * Cloud's), so a client that steps up from it re-authorizes for the public resource.
 */
async function checkWriteScope(ctx, label, client, tools, seen, writeTools, mcpPath) {
  const { report, env } = ctx;
  const wantMetadata = `resource_metadata="${ctx.base}${metadataPath(mcpPath)}"`;
  const name = `${label}-write-scope`;
  const problems = [];
  for (const toolName of writeTools) {
    const tool = tools.find((t) => t.name === toolName);
    if (!tool) {
      problems.push(`${toolName} is not listed, so its refusal cannot be checked`);
      continue;
    }
    seen.length = 0;
    let why;
    try {
      const result = await client.callTool({ name: tool.name, arguments: markedArguments(tool, fromEnv(env, "organization")) });
      why = result.isError ? "returned HTTP 200 with an isError result, not a 403" : `SUCCEEDED without ${scopeOf(tool.name)}`;
    } catch (err) {
      const answer = seen.at(-1);
      const refused = insufficientScope(answer, err);
      const needed = refused ? challengeScopes(answer.challenge)?.[0] : undefined;
      if (!refused) why = `failed: HTTP ${answer?.status ?? "(none)"} ${String(err?.message ?? err).slice(0, 160)}`;
      else if (needed && needed !== scopeOf(tool.name)) why = `was refused for scope "${needed}", but the contract says it needs ${scopeOf(tool.name)}`;
      else if (!answer.challenge.includes(wantMetadata)) why = `was refused, but its challenge lacks ${wantMetadata}: ${answer.challenge || "(no WWW-Authenticate)"}`;
    }
    if (why) problems.push(`tools/call ${tool.name} ${why} (expected 403 insufficient_scope)`);
  }
  if (problems.length) report.fail(name, problems.join("; "));
  else report.pass(name, `tools/call ${describeWithoutScope(writeTools)} each refused with 403 insufficient_scope`);
}

/** The JSON a tool result carries: structuredContent, else the first text block parsed as JSON. */
function toolPayload(result) {
  if (result?.structuredContent && typeof result.structuredContent === "object") return result.structuredContent;
  const text = result?.content?.find((c) => c.type === "text")?.text;
  try {
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What a tool error result says, for a failure line: Cloud's structured `code`, `httpStatus`, `errorCode`
 * and the first 160 characters of `message` (McpToolError), or that it carried none. Cloud's messages are
 * written for people and carry no secret; the report redacts the run's secrets from every line anyway.
 */
export function toolErrorDetail(result) {
  const e = result?.structuredContent;
  if (!e || typeof e !== "object" || typeof e.code !== "string") return "isError with no structured code";
  const parts = [`code=${e.code}`, Number.isInteger(e.httpStatus) && `httpStatus=${e.httpStatus}`, typeof e.errorCode === "string" && `errorCode=${e.errorCode}`].filter(Boolean);
  const message = typeof e.message === "string" ? `: ${e.message.slice(0, 160)}` : "";
  return `isError ${parts.join(" ")}${message}`;
}

/**
 * The skip reason when `result` is the plan_required tool error of a tool the contract marks planGated: the
 * account's organization is on a plan without the feature, which is Cloud's correct answer, not a defect.
 * Undefined for any other result, so every other error still fails.
 */
export function planGateSkip(toolName, result) {
  const e = result?.isError ? result.structuredContent : undefined;
  if (e?.code !== "plan_required" || !PLAN_GATED_TOOLS.includes(toolName)) return undefined;
  const req = e.planRequirement ?? {};
  const feature = req.featureTitle ?? req.feature ?? "a feature it needs";
  const plans = Array.isArray(req.eligiblePlans) && req.eligiblePlans.length ? ` (plans that include it: ${req.eligiblePlans.join(", ")})` : "";
  return `tools/call ${toolName} answered plan_required: this account's organization plan lacks ${feature}${plans}, and the contract marks ${toolName} planGated`;
}

/** The tool's own properties filled with `fields`, flat beside the organization selector. */
function toolInput(tool, organization, fields, probe) {
  const props = tool.inputSchema?.properties ?? {};
  const out = {};
  if (organization && props.organizationId) out.organizationId = organization.value;
  if (props[probe]) return { arguments: { ...out, ...fields } };
  return { skip: `${tool.name} has no ${probe} input to build the call from` };
}

/**
 * getMediaAssetQuota: the limits and the caller's own live Drive connections. driveConnections must be
 * an array (empty, never null, when there is none): that array is the signal for whether this
 * account can upload. Only the count is printed. Returns { driveConnections } or undefined after failing.
 */
async function checkMediaQuota(ctx, label, callRead, tools) {
  const { report, env } = ctx;
  const name = `${label}-media-quota`;
  const tool = tools.find((t) => t.name === MEDIA_QUOTA_TOOL);
  if (!tool) {
    report.fail(name, `${MEDIA_QUOTA_TOOL} is not listed, so the quota cannot be read`);
    return undefined;
  }
  const organization = fromEnv(env, "organization");
  const required = tool.inputSchema?.required ?? [];
  const unmet = [...required.filter((r) => r !== "organizationId"), ...(required.includes("organizationId") && !organization ? ["organizationId"] : [])];
  if (unmet.length) {
    report.skip(name, `${MEDIA_QUOTA_TOOL} needs ${unmet.join(", ")}; only organizationId can be supplied (${ENV_NAMES.organization.join(" or ")})`);
    return undefined;
  }
  const args = organization && tool.inputSchema?.properties?.organizationId ? { organizationId: organization.value } : {};
  const { result, problem } = await callRead(tool.name, args);
  const gated = problem ? undefined : planGateSkip(tool.name, result);
  if (gated) {
    report.skip(name, `${gated}; the quota and upload checks need it`);
    return undefined;
  }
  if (problem || result.isError) {
    report.fail(name, problem ?? `tools/call ${tool.name} returned ${toolErrorDetail(result)}`);
    return undefined;
  }
  const quota = toolPayload(result);
  if (!quota || !Array.isArray(quota.driveConnections)) {
    report.fail(name, `tools/call ${tool.name} 200 but driveConnections is ${JSON.stringify(quota?.driveConnections ?? null)}, not an array (empty when the caller has no Drive connection, never null)`);
    return undefined;
  }
  const backends = Array.isArray(quota.backends) ? quota.backends.join(",") : "(none)";
  report.pass(name, `tools/call ${tool.name} 200 backends=${backends} driveConnections=${quota.driveConnections.length}${quota.driveConnections.length ? "" : " (no Drive connection)"}`);
  return { driveConnections: quota.driveConnections };
}

/** The counts of a getConnections check as one line: counts only, never a connection id, name or token. */
function connectionsCounts(c) {
  return `totalCount=${c.totalCount ?? "(none)"} connections=${c.connections ?? "(none)"} ${c.summaryTotal === null ? "statusSummary omitted" : `statusSummaryTotal=${c.summaryTotal}`}`;
}

/** One getConnections call: { page } (the JSON payload) or { problem }. */
async function callConnections(callRead, tool, args) {
  const { result, problem } = await callRead(tool.name, args);
  if (problem) return { problem };
  if (result.isError) return { problem: `tools/call ${tool.name} returned ${toolErrorDetail(result)}` };
  return { page: toolPayload(result) };
}

/** A filter input's value for the tool's own property schema: an array when the input is one, else a scalar. */
const filterArgument = (prop, value) => (prop?.type === "array" ? [value] : value);

/** A status or type no connection in the unfiltered answer uses: one of the input's enum values that is unused, else a clearly absent value. undefined when the enum has no unused value. */
function unusedFilterValue(prop, used) {
  const listed = prop?.items?.enum ?? prop?.enum;
  if (!Array.isArray(listed)) return ABSENT_FILTER_VALUE;
  return listed.find((v) => typeof v === "string" && !used.has(v));
}

/**
 * getConnections: statusSummary is counted over the same filtered set as connections and totalCount
 * (blowhorn-mcp#70). One call with no kind, status or type, then one each with kind ["youtube"] (the
 * issue's reproduction) and a status and a type the unfiltered list does not use, each only when the
 * tool's input schema lists that filter. Every page is held to schemas/get-connections-page.schema.json
 * and scripts/connections-summary.js. Only counts are printed.
 *
 * An unfiltered summary that does not sum to totalCount fails. A filtered page whose summary still
 * counts other connections is the known Cloud defect: a named skip, so one Cloud bug does not block
 * unrelated releases. Any other shape, and an isError result, fails.
 */
async function checkConnectionsSummary(ctx, label, callRead, tools) {
  const { report, env } = ctx;
  const name = `${label}-connections-summary`;
  const filterChecks = ["kind", "status", "type"].map((f) => `${name}-${f}`);
  const tool = tools.find((t) => t.name === CONNECTIONS_TOOL);
  const props = tool?.inputSchema?.properties ?? {};
  const required = tool?.inputSchema?.required ?? [];
  const organization = fromEnv(env, "organization");
  const unmet = [...required.filter((r) => r !== "organizationId"), ...(required.includes("organizationId") && !organization ? ["organizationId"] : [])];
  if (unmet.length) {
    const why = `${CONNECTIONS_TOOL} needs ${unmet.join(", ")}; only organizationId can be supplied (${ENV_NAMES.organization.join(" or ")})`;
    for (const n of [name, ...filterChecks]) report.skip(n, why);
    return;
  }
  const base = { ...(organization && props.organizationId ? { organizationId: organization.value } : {}), ...(props.pageSize ? { pageSize: CONNECTIONS_PAGE_SIZE } : {}) };
  const sent = (args) => `tools/call ${tool.name} ${Object.entries(args).filter(([k]) => k !== "organizationId").map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" ")}`;

  const unfiltered = await callConnections(callRead, tool, base);
  let baseline;
  if (unfiltered.problem) {
    report.fail(name, unfiltered.problem);
  } else {
    const checked = checkConnectionsPage(unfiltered.page);
    if (checked.ok) {
      baseline = unfiltered.page;
      report.pass(name, `${sent(base)} 200 ${connectionsCounts(checked)}: the summary counts the whole set`);
    } else {
      report.fail(name, `${sent(base)} ${connectionsCounts(checked)} (${checked.problems.join("; ")})`);
    }
  }

  const used = {
    status: new Set(Object.keys(baseline?.statusSummary ?? {})),
    type: new Set((baseline?.connections ?? []).map((c) => c?.type).filter((v) => typeof v === "string")),
  };
  const filters = [
    { input: "kind", value: "youtube", note: "the reproduction in blowhorn-mcp#70" },
    { input: "status", value: unusedFilterValue(props.status, used.status), note: "a status the unfiltered list does not use" },
    { input: "type", value: unusedFilterValue(props.type, used.type), note: "a type the unfiltered list does not use" },
  ];
  for (const { input, value, note } of filters) {
    const check = `${name}-${input}`;
    if (!props[input]) {
      report.skip(check, `${tool.name} has no ${input} input, so no filtered call is made`);
      continue;
    }
    if (value === undefined) {
      report.skip(check, `every listed ${input} value is used by the unfiltered connections, so there is no empty match to ask for`);
      continue;
    }
    const args = { ...base, [input]: filterArgument(props[input], value) };
    const answer = await callConnections(callRead, tool, args);
    if (answer.problem) {
      report.fail(check, answer.problem);
      continue;
    }
    const judged = judgeFilteredPage(answer.page, baseline);
    const detail = `${sent(args)} (${note}) ${connectionsCounts(judged)}`;
    if (judged.verdict === "pass") report.pass(check, `${detail}: the summary counts the filtered set`);
    else if (judged.verdict === "known-bug") report.skip(check, `${detail}: ${SUMMARY_BUG}`);
    else report.fail(check, `${detail} (${judged.problems.join("; ")})`);
  }
}

/** One PNG pixel with no metadata (nothing to strip): what the optional upload step sends. */
const PIXEL_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** A createMediaAsset payload for PIXEL_PNG on the Drive backend. */
const pixelPayload = () => ({
  contentType: "image/png",
  bytes: PIXEL_PNG.length,
  sha256: createHash("sha256").update(PIXEL_PNG).digest("hex"),
  locationStripped: true,
  backend: "gdrive",
  name: "blowhorn-smoke-pixel.png",
});

/**
 * A token that holds createMediaAsset's scope on an account with no Drive connection: createMediaAsset, naming no
 * connection, must answer 404 with meshery_cloud-3880 (no live Drive connection), and nothing is created.
 */
async function checkMediaCreateWithoutDrive(ctx, label, client, tools, seen) {
  const { report, env } = ctx;
  const name = `${label}-media-create-no-drive`;
  const tool = tools.find((t) => t.name === MEDIA_CREATE_TOOL);
  if (!tool) return report.fail(name, `${MEDIA_CREATE_TOOL} is not listed`);
  const input = toolInput(tool, fromEnv(env, "organization"), pixelPayload(), "backend");
  if (input.skip) return report.skip(name, input.skip);
  seen.length = 0;
  try {
    const result = await client.callTool({ name: tool.name, arguments: input.arguments });
    report.fail(name, `tools/call ${tool.name} ${result.isError ? "returned HTTP 200 with an isError result" : "SUCCEEDED"} with no Drive connection (expected 404 meshery_cloud-3880)`);
  } catch (err) {
    const answer = seen.at(-1);
    const refused = answer?.status === 404 && /meshery_cloud-3880/.test(`${answer.body}${err?.message ?? ""}`);
    if (refused) report.pass(name, `tools/call ${tool.name} with no Drive connection refused with 404 meshery_cloud-3880`);
    else report.fail(name, `tools/call ${tool.name} failed: HTTP ${answer?.status ?? "(none)"} ${String(err?.message ?? err).slice(0, 160)} (expected 404 meshery_cloud-3880)`);
  }
}

/**
 * The full upload: createMediaAsset, PUT the pixel to the Drive session URL (no Authorization header; Cloud
 * is not in the path), completeMediaAsset. It needs a Drive-connected account and a token with both tools' scopes;
 * with either missing it is a named skip. The session URL is a one-file bearer grant: it is added to the
 * redaction set and never printed. Nothing here signs in to Google or consents to Drive.
 */
async function checkMediaUpload(ctx, label, client, tools, quota) {
  const { report, env, secrets } = ctx;
  const name = `${label}-media-upload`;
  const unmet = [];
  if (!quota) unmet.push(`${MEDIA_QUOTA_TOOL} did not answer`);
  else if (!quota.driveConnections.length) unmet.push("no Drive-connected test account (driveConnections is empty)");
  if (unmet.length) return report.skip(name, `full upload skipped: ${unmet.join("; ")}`);
  const create = tools.find((t) => t.name === MEDIA_CREATE_TOOL);
  const complete = tools.find((t) => t.name === MEDIA_COMPLETE_TOOL);
  if (!create || !complete) return report.fail(name, `${MEDIA_CREATE_TOOL} and ${MEDIA_COMPLETE_TOOL} must both be listed`);
  const organization = fromEnv(env, "organization");
  const payload = pixelPayload();
  // Several Drive connections and none named is a 400: name the first of the caller's own.
  const connectionId = quota.driveConnections.length > 1 ? quota.driveConnections[0]?.id : undefined;
  const made = toolInput(create, organization, connectionId ? { ...payload, connectionId } : payload, "backend");
  if (made.skip) return report.skip(name, made.skip);
  let upload;
  let assetId;
  try {
    const created = await client.callTool({ name: create.name, arguments: made.arguments });
    const doc = toolPayload(created);
    upload = doc?.upload;
    assetId = doc?.asset?.id;
    if (typeof upload?.url === "string") secrets.add(upload.url);
    if (created.isError || typeof upload?.url !== "string" || typeof assetId !== "string") return report.fail(name, `tools/call ${create.name} did not return a pending asset and an upload URL`);
  } catch (err) {
    return report.fail(name, `tools/call ${create.name} failed: ${err?.message ?? err}`);
  }
  const headers = upload.headers && typeof upload.headers === "object" ? upload.headers : {};
  if (Object.keys(headers).some((h) => h.toLowerCase() === "authorization")) return report.fail(name, "the upload headers carry an Authorization header; the session URL is the whole grant");
  let target;
  try {
    target = new URL(upload.url);
  } catch {
    return report.fail(name, "the upload URL is not a URL");
  }
  if (target.protocol !== "https:") return report.fail(name, "the upload URL is not https");
  try {
    const put = await ctx.fetch(upload.url, { method: "PUT", headers: { ...headers, "User-Agent": USER_AGENT }, body: PIXEL_PNG, redirect: "error" });
    if (!put.ok) return report.fail(name, `PUT of the bytes to the upload session answered HTTP ${put.status}`);
  } catch (err) {
    return report.fail(name, `PUT of the bytes to the upload session failed: ${String(err?.message ?? err).replaceAll(upload.url, "(session URL)")}`);
  }
  try {
    const done = await client.callTool({ name: complete.name, arguments: { ...(organization && complete.inputSchema?.properties?.organizationId ? { organizationId: organization.value } : {}), mediaAssetId: assetId } });
    const asset = toolPayload(done);
    const status = asset?.status;
    if (done.isError || status !== "ready") return report.fail(name, `tools/call ${complete.name} answered status ${JSON.stringify(status ?? null)}, not ready`);
    report.pass(name, `createMediaAsset, PUT to the Drive session (no Authorization header), completeMediaAsset: asset ready`);
  } catch (err) {
    report.fail(name, `tools/call ${complete.name} failed: ${err?.message ?? err}`);
  }
}

/** The Cloud change that serves resources and prompts; a skip names it while the live Cloud lacks them. Tool titles and annotations are older. */
export const SURFACE_CHANGE = "layer5io/meshery-cloud#6606";
/** At most this many pages of one list method are followed, so a cursor that never ends cannot hang the smoke. */
export const MAX_LIST_PAGES = 20;

/**
 * Every entry of a paged MCP list method: `page(cursor)` is one SDK list call, `key` the array in its
 * result. Follows nextCursor (MCP pagination) until there is none. Throws when a page has no `key`
 * array, a cursor repeats, or there are more than MAX_LIST_PAGES pages.
 */
export async function listAll(page, key) {
  const items = [];
  const seen = new Set();
  let cursor;
  for (let n = 0; n < MAX_LIST_PAGES; n++) {
    const result = await page(cursor === undefined ? undefined : { cursor });
    if (!Array.isArray(result?.[key])) throw new Error(`a page has no ${key} array`);
    items.push(...result[key]);
    cursor = result.nextCursor;
    if (cursor === undefined || cursor === null || cursor === "") return items;
    if (seen.has(cursor)) throw new Error(`nextCursor ${JSON.stringify(cursor)} repeats`);
    seen.add(cursor);
  }
  throw new Error(`more than ${MAX_LIST_PAGES} pages`);
}

/**
 * Tool titles and annotations, judged once Cloud serves them: `{ skip }` when no tool carries a title
 * or annotations (Cloud has served both since early 2026-11, so a skip means a Cloud that dropped them), else `{ problems, detail }`. Once served, every tool
 * must carry a non-empty `title` and an `annotations` object, a read in the tool contract must say
 * `readOnlyHint: true`, and a write must not, and `destructiveHint: true` must be on exactly the
 * contract's sensitive writes. A tool the contract does not name is the tools-list
 * check's to report, so only its title and annotations are required here.
 */
export function judgeToolAnnotations(tools) {
  const hasTitle = (t) => typeof t.title === "string" && t.title.trim() !== "";
  const hasAnnotations = (t) => t.annotations !== null && typeof t.annotations === "object" && !Array.isArray(t.annotations);
  if (!tools.some((t) => hasTitle(t) || hasAnnotations(t))) {
    return { skip: "no tool carries a title or annotations: this Cloud does not serve them" };
  }
  const names = (pick) => tools.filter(pick).map((t) => t.name);
  const noTitle = names((t) => !hasTitle(t));
  const noAnnotations = names((t) => !hasAnnotations(t));
  const known = (t) => TOOL_SCOPES[t.name] !== undefined && hasAnnotations(t);
  const readNotMarked = names((t) => known(t) && !WRITE_TOOLS.includes(t.name) && t.annotations.readOnlyHint !== true);
  const writeMarkedRead = names((t) => known(t) && WRITE_TOOLS.includes(t.name) && t.annotations.readOnlyHint === true);
  const sensitiveNotMarked = names((t) => known(t) && SENSITIVE_TOOLS.includes(t.name) && t.annotations.destructiveHint !== true);
  const otherMarked = names((t) => known(t) && !SENSITIVE_TOOLS.includes(t.name) && t.annotations.destructiveHint === true);
  const plural = (list) => (list.length === 1 ? "" : "s");
  const problems = [
    noTitle.length && `no title on ${noTitle.join(",")}`,
    noAnnotations.length && `no annotations on ${noAnnotations.join(",")}`,
    readNotMarked.length && `readOnlyHint is not true on the read${plural(readNotMarked)} ${readNotMarked.join(",")}`,
    writeMarkedRead.length && `readOnlyHint is true on the write${plural(writeMarkedRead)} ${writeMarkedRead.join(",")}`,
    sensitiveNotMarked.length && `destructiveHint is not true on the sensitive write${plural(sensitiveNotMarked)} ${sensitiveNotMarked.join(",")}`,
    otherMarked.length && `destructiveHint is true on ${otherMarked.join(",")}, which the contract does not mark sensitive`,
  ].filter(Boolean);
  return { problems, detail: `${tools.length} tools, each with a title and annotations; reads readOnlyHint true, writes not; destructiveHint true exactly on the sensitive writes` };
}

/** `${label}-tool-annotations`: judgeToolAnnotations on the tools/list answer. */
function checkToolAnnotations(ctx, label, tools, at) {
  const name = `${label}-tool-annotations`;
  const judged = judgeToolAnnotations(tools);
  if (judged.skip) return ctx.report.skip(name, `tools/list${at}: ${judged.skip}`);
  if (judged.problems.length) return ctx.report.fail(name, `tools/list${at}: ${judged.problems.join("; ")}`);
  ctx.report.pass(name, `tools/list${at}: ${judged.detail}`);
}

/**
 * `${label}-resources` and `${label}-prompts`: feature detected from the capabilities initialize
 * returned. A capability Cloud does not advertise is a named skip (a Cloud before SURFACE_CHANGE, as
 * production may still be). An advertised one must answer: resources/list (every page) with at least
 * one resource and resources/templates/list; prompts/list (every page) with at least one prompt, and
 * prompts/get of the first prompt that needs no argument, with at least one message. No resource is
 * read: a resources/read runs Cloud's API for the caller, spends its rate limit, and needs a scope
 * the smoke does not ask for.
 */
async function checkResourcesAndPrompts(ctx, label, client, at) {
  const { report } = ctx;
  const capabilities = client.getServerCapabilities() ?? {};
  const resources = `${label}-resources`;
  if (!capabilities.resources) {
    report.skip(resources, `initialize${at} advertises no resources capability: this Cloud does not serve resources yet (${SURFACE_CHANGE})`);
  } else {
    try {
      const listed = await listAll((params) => client.listResources(params), "resources");
      const templates = await listAll((params) => client.listResourceTemplates(params), "resourceTemplates");
      const detail = `resources/list${at} 200 uris=${listed.map((r) => r.uri).join(",") || "(none)"}; resources/templates/list 200 templates=${templates.map((r) => r.uriTemplate).join(",") || "(none)"}`;
      if (!listed.length) report.fail(resources, `${detail} (the resources capability is advertised but no resource is listed)`);
      else report.pass(resources, detail);
    } catch (err) {
      report.fail(resources, `the resources capability is advertised but a list method failed${at}: ${err?.message ?? err}`);
    }
  }
  const prompts = `${label}-prompts`;
  if (!capabilities.prompts) {
    report.skip(prompts, `initialize${at} advertises no prompts capability: this Cloud does not serve prompts yet (${SURFACE_CHANGE})`);
    return;
  }
  let listed;
  try {
    listed = await listAll((params) => client.listPrompts(params), "prompts");
  } catch (err) {
    report.fail(prompts, `the prompts capability is advertised but prompts/list failed${at}: ${err?.message ?? err}`);
    return;
  }
  const detail = `prompts/list${at} 200 prompts=${listed.map((p) => p.name).join(",") || "(none)"}`;
  if (!listed.length) {
    report.fail(prompts, `${detail} (the prompts capability is advertised but no prompt is listed)`);
    return;
  }
  const bare = listed.find((p) => !(p.arguments ?? []).some((a) => a.required));
  if (!bare) {
    report.pass(prompts, `${detail}; every prompt needs an argument, so none is fetched`);
    return;
  }
  try {
    const got = await client.getPrompt({ name: bare.name });
    if (!got.messages?.length) report.fail(prompts, `${detail}; prompts/get ${bare.name} answered no messages`);
    else report.pass(prompts, `${detail}; prompts/get ${bare.name} 200 messages=${got.messages.length}`);
  } catch (err) {
    report.fail(prompts, `${detail}; prompts/get ${bare.name} failed: ${err?.message ?? err}`);
  }
}

/**
 * initialize, tools/list and one read tools/call through the official SDK client with a static Bearer header.
 * tools/list (every page) must equal the exact set for the live Cloud version. Then, feature detected,
 * the tools' titles and annotations, resources and prompts (checkToolAnnotations, checkResourcesAndPrompts). `withoutWriteScope` says the token was
 * minted without any write scope, so every write tool is also called and must be refused. `scope` is the
 * scope string the authorization server granted, when known: a token minted without write scopes whose
 * granted scope names one fails, and its write tools are not called. `writeToken` declares a token supplied
 * with the media writes' scopes: it is the only kind the media create and upload steps run for. `mcpPath` is the MCP
 * URL to connect to ("/mcp" by default, or "/", the root). `catalogOnly` stops after initialize and the
 * exact tools/list: the root pass checks that a root-audience token gets the same catalog, not every tool again.
 * `requestedScopes` is the scope list the token was asked for (the test account); with it a read refused
 * with 403 insufficient_scope says whether the smoke had requested that scope (readFailure).
 */
export async function checkSignedIn(ctx, label, token, { withoutWriteScope = false, scope, writeToken = false, mcpPath = "/mcp", catalogOnly = false, requestedScopes } = {}) {
  const { base, report, env } = ctx;
  const answers = [];
  const fetch = async (input, init) => {
    const res = await ctx.fetch(input, init);
    if (typeof init?.body === "string" && init.body.includes('"tools/call"')) {
      answers.push({ status: res.status, challenge: res.headers.get("WWW-Authenticate") ?? "", body: res.ok ? "" : await res.clone().text().catch(() => "") });
    }
    return res;
  };
  const client = new Client({ name: CLIENT_NAME_PREFIX, version: VERSION });
  /** One read tools/call: { result } or { problem }, a refusal for scope named by tool and scope. */
  const callRead = async (name, args) => {
    answers.length = 0;
    try {
      return { result: await client.callTool({ name, arguments: args }) };
    } catch (err) {
      return { problem: readFailure(name, err, answers.at(-1), requestedScopes) };
    }
  };
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl(base, mcpPath)), { requestInit: { headers: { Authorization: `Bearer ${token}` } }, fetch });
  // The original /mcp lines stay as they were; another path names itself.
  const at = mcpPath === "/mcp" ? "" : ` on ${mcpPath}`;
  try {
    try {
      await client.connect(transport);
    } catch (err) {
      report.fail(`${label}-initialize`, `initialize${at} failed: ${err?.message ?? err}`);
      return;
    }
    const version = transport.protocolVersion;
    if (version === EXPECTED_PROTOCOL_VERSION) report.pass(`${label}-initialize`, `initialize${at} 200 protocolVersion=${version} server=${client.getServerVersion()?.name}`);
    else report.fail(`${label}-initialize`, `initialize${at} protocolVersion=${version} (expected ${EXPECTED_PROTOCOL_VERSION})`);

    let tools;
    try {
      // Every page: Cloud pages tools/list by cursor, so one page could miss tools.
      tools = await listAll((params) => client.listTools(params), "tools");
    } catch (err) {
      report.fail(`${label}-tools-list`, `tools/list${at} failed: ${err?.message ?? err}`);
      return;
    }
    const names = tools.map((t) => t.name);
    const cloudVersion = await liveCloudVersion(ctx);
    const expected = cloudVersion.error ? { error: cloudVersion.error } : expectedToolsForCloudVersion(ctx.cloud.kind, cloudVersion.raw, names);
    const detail = `tools/list${at} 200 tools=${names.join(",")}`;
    if (expected.error) {
      report.fail(`${label}-tools-list`, `${detail} (cannot tell which tools to expect: ${expected.error})`);
      return;
    }
    const missing = expected.required.filter((n) => !names.includes(n));
    const extra = names.filter((n) => !expected.required.includes(n) && !expected.optional.includes(n));
    // Tools that take the organization selector must carry it: tenancy is Cloud's, chosen per call by the client.
    const selected = (n) => expected.required.includes(n) || expected.optional.includes(n);
    const mustSelect = expected.floor ? (n) => selected(n) && (ORGANIZATION_SCOPED_READS.includes(n) || WRITE_TOOLS.includes(n)) : (n) => expected.optional.includes(n);
    const noSelector = tools.filter((t) => mustSelect(t.name) && !t.inputSchema?.properties?.organizationId).map((t) => t.name);
    const why = [missing.length && `missing ${missing.join(",")}`, extra.length && `extra ${extra.join(",")}`, noSelector.length && `no organizationId on ${noSelector.join(",")}`].filter(Boolean);
    // Production's version picked the set. A staging version is a label that orders no builds, so the list picked it, and the line says which set that is.
    const cloud = `Cloud ${ctx.cloud.kind} ${expected.version}`;
    const set = setLabel(expected.floor);
    const older = expected.floor !== NEWEST_FLOOR ? `, not the newest (${setLabel(NEWEST_FLOOR)})` : "";
    const picked = expected.chosenBy !== "list" ? cloud : expected.matched ? `${cloud}: the list is the ${set} set${older}; a staging version orders no builds, so the list picks the set` : `${cloud}: the list is none of the recorded sets, compared here with the newest, ${set}; a staging version orders no builds, so the list must be one of them`;
    if (why.length) report.fail(`${label}-tools-list`, `${detail} (${why.join("; ")}; ${picked})`);
    else report.pass(`${label}-tools-list`, `${detail} (${picked})`);
    if (catalogOnly) return;
    // The contract recorded this floor as the next release, and production has reached it: the docs still call its tools arriving.
    // After the catalog-only return on purpose: the root path checks only the catalog, so the /mcp run reports this once per token.
    if (expected.released === false) report.fail(`${label}-floor-released`, `${cloud} has reached the ${set} floor, which hosted/schemas/hosted-mcp-tools.json still marks released: false, so the docs call its tools arriving with the next release: drop "released" from that floor, run make generate and commit`);

    checkToolAnnotations(ctx, label, tools, at);
    await checkResourcesAndPrompts(ctx, label, client, at);

    const overGranted = withoutWriteScope ? WRITE_SCOPES.filter((s) => hasScope(scope, s)) : [];
    const writeTools = WRITE_TOOLS.filter((n) => expected.required.includes(n));
    if (overGranted.length) {
      report.fail(`${label}-write-scope`, `the authorization server granted ${overGranted.join(", ")} to a token minted without ${overGranted.length === 1 ? "it" : "them"} (granted scope: ${scope}); no write tool was called`);
    } else if (withoutWriteScope) {
      if (writeTools.length) await checkWriteScope(ctx, label, client, tools, answers, writeTools, mcpPath);
      else if (expected.chosenBy === "list") report.skip(`${label}-write-scope`, `${cloud} lists the ${set} set, which has no write tools to refuse`);
      else report.skip(`${label}-write-scope`, `${cloud} is below the write-tool floor ${floorVersionRequiring(WRITE_TOOLS[0])}; no write tools to refuse`);
    } else if (writeToken) {
      report.skip(`${label}-write-scope`, `this is the supplied ${MEDIA_WRITE_SCOPES} token, so a write tool is not refused; the media steps below use it`);
    } else {
      report.skip(`${label}-write-scope`, `this token's scopes are not known to be without ${WRITE_SCOPES.join(", ")}; only the test-account sign-in is checked`);
    }

    // The media floor: the quota says whether this account has a Drive connection, which decides what the create and upload can do.
    if (expected.required.includes(MEDIA_QUOTA_TOOL)) {
      const quota = await checkMediaQuota(ctx, label, callRead, tools);
      if (writeToken && quota && !quota.driveConnections.length) await checkMediaCreateWithoutDrive(ctx, label, client, tools, answers);
      if (writeToken) await checkMediaUpload(ctx, label, client, tools, quota);
    }

    if (names.includes(CONNECTIONS_TOOL)) await checkConnectionsSummary(ctx, label, callRead, tools);

    const call = readCall(tools, fromEnv(env, "organization"));
    if (call.skip) {
      report.skip(`${label}-tools-call`, call.skip);
      return;
    }
    const { result, problem } = await callRead(call.name, call.arguments);
    if (problem) report.fail(`${label}-tools-call`, problem);
    else if (result.isError) report.fail(`${label}-tools-call`, `tools/call ${call.name} returned ${toolErrorDetail(result)}`);
    else report.pass(`${label}-tools-call`, `tools/call ${call.name} 200`);
  } finally {
    await client.close().catch(() => {});
  }
}

/**
 * `user-token-read-scopes`: what the test-account token was asked for and granted, against the read
 * scopes the checks need (scopePlan). A granted scope (the token answer's `scope`) that lacks one the
 * smoke requested fails: consent or the authorization server dropped it. A read scope the
 * authorization server does not advertise was not requested, and its tools are called without it, as
 * before Cloud required a read scope: a named skip, not a failure, so a Cloud without the read scopes
 * (or without `scopes_supported`) still passes. If that Cloud does refuse such a read, the read's own
 * check fails (readFailure).
 */
export function checkReadScopes(ctx, granted) {
  const plan = planOf(ctx);
  const name = "user-token-read-scopes";
  const requested = plan.requested.join(" ");
  const dropped = typeof granted === "string" ? plan.requested.filter((s) => !hasScope(granted, s)) : [];
  if (dropped.length) return ctx.report.fail(name, `requested "${requested}" but the token was granted "${granted}", which lacks ${dropped.join(", ")}`);
  const grantedNote = typeof granted === "string" ? `granted "${granted}"` : "the token answer names no granted scope";
  if (typeof granted !== "string") return ctx.report.skip(name, `requested "${requested}", but ${grantedNote}, so the grant cannot be held to the request; a read refused for its scope still fails`);
  if (plan.unadvertised.length) {
    const left = plan.unadvertised.map((s) => `${s} (${plan.wanted.get(s).join(", ")})`).join(", ");
    const why = plan.advertised ? "not in the authorization server's scopes_supported" : "not requested: the authorization server metadata has no scopes_supported";
    return ctx.report.skip(name, `${left} ${plan.unadvertised.length === 1 ? "is" : "are"} ${why}, so those tools are called without it, as before Cloud required a read scope; requested "${requested}", ${grantedNote}`);
  }
  ctx.report.pass(name, `requested "${requested}", ${grantedNote}: every read scope the checks need (${[...plan.wanted.keys()].join(", ")})`);
}

/**
 * The root pass of the test-account flow: a second sign-in that mints a user
 * token for the root resource (`<base>`, no path), then initialize and the
 * exact tools/list against "/" with it. The mint's own steps run on a child
 * report, so the /mcp sign-in's check names keep their history; its outcome
 * is one `user-token-root` line (a skip when a step needs a person, else a
 * pass or a fail), followed by `user-token-root-initialize` and
 * `user-token-root-tools-list`.
 */
export async function checkRootSignedIn(ctx, as, clientId, email, password) {
  const resource = publicResource(ctx.base, "/");
  const child = { ...ctx, report: new Report(() => {}, ctx.secrets) };
  let token;
  try {
    token = await obtainUserToken(child, as, clientId, email, password, { resource });
  } catch (err) {
    ctx.report.fail("user-token-root", `could not mint a token for ${resource}: ${err?.message ?? err}`);
    return;
  }
  const last = child.report.results.at(-1);
  if (!token) {
    const detail = `resource ${resource}: ${last ? `${last.name} ${last.status}: ${last.detail}` : "no token minted"}`;
    if (last?.status === "skip") ctx.report.skip("user-token-root", detail);
    else ctx.report.fail("user-token-root", detail);
    return;
  }
  ctx.report.pass("user-token-root", `resource ${resource}: ${last.detail}`);
  await checkSignedIn(ctx, "user-token-root", token, { mcpPath: "/", catalogOnly: true });
}

/**
 * Mints a user token for `resource` with the test account, using a child
 * report so a setup skip or failure does not fail the main run. The minted
 * token, when obtained, is still checked on /mcp by the caller.
 */
async function mintWrongAudienceToken(ctx, as, clientId, email, password, resource = WRONG_AUDIENCE_RESOURCE) {
  const child = { ...ctx, report: new Report(() => {}, ctx.secrets) };
  try {
    const token = await obtainUserToken(child, as, clientId, email, password, { resource });
    if (token) return { token };
    const last = child.report.results.at(-1);
    const reason = last ? `${last.name} ${last.status}: ${last.detail}` : `no token minted for ${resource}`;
    return { reason: `${reason}; audience binding not checked` };
  } catch (err) {
    return { reason: `could not mint a token for ${resource}: ${err?.message ?? err}` };
  }
}

/**
 * Staging (and any non-production deployment) must not issue a token for
 * WRONG_AUDIENCE_RESOURCE. RFC 8707 invalid_target on that request is a pass:
 * the authorization server failed closed. A minted token is a fail. Any
 * other authorize or token error is also a fail, not a skip.
 */
export async function checkInvalidTarget(ctx, as, clientId, email, password) {
  const child = { ...ctx, report: new Report(() => {}, ctx.secrets) };
  let token;
  try {
    token = await obtainUserToken(child, as, clientId, email, password, { resource: WRONG_AUDIENCE_RESOURCE });
  } catch (err) {
    ctx.report.fail("invalid-target", `could not probe ${WRONG_AUDIENCE_RESOURCE}: ${err?.message ?? err}`);
    return;
  }
  if (token) {
    ctx.report.fail("invalid-target", `the authorization server minted a token for ${WRONG_AUDIENCE_RESOURCE}; it must refuse that resource with invalid_target`);
    return;
  }
  const last = child.report.results.at(-1);
  const detail = last ? `${last.name} ${last.status}: ${last.detail}` : `no response for ${WRONG_AUDIENCE_RESOURCE}`;
  if (resultHasInvalidTarget(child.report.results)) {
    ctx.report.pass("invalid-target", `authorization server refused ${WRONG_AUDIENCE_RESOURCE} with invalid_target (${detail})`);
    return;
  }
  ctx.report.fail("invalid-target", `${detail}; expected invalid_target for ${WRONG_AUDIENCE_RESOURCE}`);
}

/** A token for another audience must be refused on /mcp. */
export async function checkWrongAudience(ctx, token) {
  const res = await postInitialize(ctx, `Bearer ${token}`);
  await res.body?.cancel();
  const challenge = res.headers.get("WWW-Authenticate") || "";
  const invalid = /error="?invalid_token"?/i.test(challenge);
  const detail = `POST /mcp initialize ${res.status} WWW-Authenticate: ${challenge || "(none)"}`;
  if (res.status !== 401) ctx.report.fail("wrong-audience", `${detail} (expected 401)`);
  else if (!invalid) ctx.report.fail("wrong-audience", `${detail} (expected error="invalid_token")`);
  else ctx.report.pass("wrong-audience", detail);
}

/**
 * Runs every check against `base`. Returns the results and the exit code:
 * 1 when any check that ran failed, else 0.
 */
export async function run({ base: rawBase, env = process.env, fetch: fetchImpl = globalThis.fetch, write = (line) => process.stdout.write(`${line}\n`), now = () => new Date() } = {}) {
  const base = normalizeBase(rawBase ?? fromEnv(env, "base")?.value ?? PUBLIC_ORIGIN);
  const mcpToken = fromEnv(env, "mcpToken");
  const writeToken = fromEnv(env, "writeToken");
  const cloudToken = fromEnv(env, "cloudToken");
  const wrongAud = fromEnv(env, "wrongAudToken");
  const email = fromEnv(env, "testEmail");
  const productionPassword = fromEnv(env, "testPassword");
  const stagingPassword = fromEnv(env, "testPasswordStaging");
  const secrets = new Set([mcpToken, writeToken, cloudToken, wrongAud, productionPassword, stagingPassword].filter(Boolean).map((t) => t.value));
  const report = new Report(write, secrets);
  const ctx = { base, env, fetch: smokeFetch(fetchImpl), report, secrets, now };

  write(`blowhorn-mcp-hosted live smoke against ${base} (User-Agent ${USER_AGENT})`);
  const step = async (name, fn) => {
    try {
      return await fn();
    } catch (err) {
      report.fail(name, `request failed: ${err?.message ?? err}`);
      return undefined;
    }
  };

  const issuer = await step("prm", () => checkProtectedResource(ctx));
  const as = await step("as-metadata", () => checkAuthorizationServer(ctx, issuer));
  // The scopes the client registers with and the test account asks for: the read tools' scopes the authorization server advertises.
  ctx.scopePlan = scopePlan(as?.scopes_supported);
  await step("healthz", () => checkHealth(ctx));
  await step("mcp-401", () => checkUnauthenticated(ctx));
  await step("mcp-landing", () => checkLanding(ctx));
  try {
    ctx.loopback = await openLoopback();
  } catch (err) {
    report.fail("loopback", `cannot listen on ${LOOPBACK_HOST} for the sign-in redirect: ${err?.message ?? err}`);
  }
  try {
    const registered = await step("dcr", () => checkRegistration(ctx, as?.registration_endpoint));
    ctx.cloud = cloudEnvironment(base, as?.authorization_endpoint ? new URL(as.authorization_endpoint).origin : undefined);

    if (mcpToken) {
      report.note(`MCP OAuth token path: ${mcpToken.name} (a user token whose audience should be ${base}/mcp)`);
      await step("mcp-token", () => checkSignedIn(ctx, "mcp-token", mcpToken.value));
    } else {
      report.skip("mcp-token", `MCP OAuth token path skipped: ${ENV_NAMES.mcpToken.join(" and ")} are unset (need a user token bound to aud ${base}/mcp)`);
    }
    if (writeToken) {
      report.note(`write token path: ${writeToken.name} (declared to hold ${MEDIA_WRITE_SCOPES}; runs the media create and upload steps)`);
      await step("write-token", () => checkSignedIn(ctx, "write-token", writeToken.value, { writeToken: true }));
    }
    const issuerOrigin = as?.authorization_endpoint ? new URL(as.authorization_endpoint).origin : undefined;
    const pin = issuerOrigin ? testAccountIssuer(issuerOrigin) : null;
    const password = pin?.passwordEnv && env[pin.passwordEnv] ? { name: pin.passwordEnv, value: env[pin.passwordEnv] } : undefined;
    let userToken;
    if (mcpToken) report.skip("user-token", `test account sign-in not used: ${mcpToken.name} is set`);
    else if (!pin) {
      report.skip("user-token", issuerOrigin
        ? allowlistSkipDetail(issuerOrigin, ENV_NAMES.mcpToken.join(" or "))
        : "test account sign-in skipped: the authorization server metadata has no authorization_endpoint");
    } else if (!email || !password) {
      const needed = [ENV_NAMES.testEmail[0], pin.passwordEnv];
      const unset = needed.filter((n) => !env[n]);
      const unprovisioned = pin.passwordEnv === "BLOWHORN_MCP_TEST_PASSWORD_STAGING" && !password
        ? ` (${STAGING_ACCOUNT_UNPROVISIONED})`
        : ` (it needs both ${needed.join(" and ")})`;
      report.skip("user-token", `test account sign-in skipped: ${unset.join(" and ")} ${unset.length > 1 ? "are" : "is"} unset${unprovisioned}`);
    } else if (!registered) report.skip("user-token", "test account sign-in skipped: no client_id, the dcr check failed");
    else {
      userToken = await step("user-token", () => obtainUserToken(ctx, as, registered.clientId, email, password));
      if (userToken) {
        await step("user-token-read-scopes", () => checkReadScopes(ctx, ctx.scopes?.get(userToken)));
        await step("user-token-initialize", () => checkSignedIn(ctx, "user-token", userToken, { withoutWriteScope: true, scope: ctx.scopes?.get(userToken), requestedScopes: ctx.scopePlan.requested }));
        // The root URL is the public one: a token for the root resource must get the same catalog on "/".
        await step("user-token-root", () => checkRootSignedIn(ctx, as, registered.clientId, email, password));
      }
    }
    if (wrongAud) await step("wrong-audience", () => checkWrongAudience(ctx, wrongAud.value));
    else if (userToken) {
      // Staging must refuse the production MCP URI at the authorization server.
      // Production already mints that URI for the gateway check below; do not
      // add a skip or a second check there, so production counts stay the same.
      if (ctx.cloud?.kind && ctx.cloud.kind !== "production") {
        await step("invalid-target", () => checkInvalidTarget(ctx, as, registered.clientId, email, password));
      }
      const resource = gatewayWrongAudienceResource(ctx.cloud?.kind);
      const minted = await mintWrongAudienceToken(ctx, as, registered.clientId, email, password, resource);
      if (minted.token) await step("wrong-audience", () => checkWrongAudience(ctx, minted.token));
      else report.skip("wrong-audience", minted.reason ?? `${ENV_NAMES.wrongAudToken.join(" and ")} is unset and a token for ${resource} could not be minted`);
    } else {
      report.skip("wrong-audience", `${ENV_NAMES.wrongAudToken.join(" and ")} is unset (a token minted for another audience); audience binding not checked`);
    }

    if (registered) await step("dcr-cleanup", registered.cleanup);
  } finally {
    await ctx.loopback?.close();
  }

  if (cloudToken) {
    report.note(`Cloud API token path: ${cloudToken.name}. This is a legacy Cloud API token, not an MCP OAuth audience-bound token.`);
    await step("cloud-token", () => checkSignedIn(ctx, "cloud-token", cloudToken.value));
  } else {
    report.skip("cloud-token", `Cloud API token path skipped: ${ENV_NAMES.cloudToken.join(" and ")} is unset`);
  }

  const counts = ["pass", "fail", "skip"].map((s) => `${report.results.filter((r) => r.status === s).length} ${s}`).join(", ");
  write(`${report.failed ? "FAILED" : "OK"}: ${counts}`);
  return { results: report.results, code: report.failed ? 1 : 0 };
}

const USAGE = `usage: node scripts/smoke-hosted.js [--base URL]

Opt-in live smoke test of the deployed hosted origin. Contacts the real
servers and registers one OAuth client named "${CLIENT_NAME_PREFIX} <UTC time>".

  --base URL                     origin to test (default ${PUBLIC_ORIGIN}, or SMOKE_HOSTED_BASE)
  SMOKE_HOSTED_TOKEN             MCP OAuth user token for aud <base>/mcp (or BLOWHORN_MCP_TOKEN)
  SMOKE_HOSTED_WRITE_TOKEN       optional token holding ${MEDIA_WRITE_SCOPES}: runs the media create and upload steps
  BLOWHORN_CLOUD_TOKEN           legacy Cloud API token, checked as its own path
  SMOKE_HOSTED_WRONG_AUD_TOKEN   a token for another audience, must be refused
  SMOKE_HOSTED_ORGANIZATION_ID   organizationId for the read tools/call (or BLOWHORN_CLOUD_ORGANIZATION)
  BLOWHORN_MCP_TEST_EMAIL        test account email: with the matching password and no MCP token,
  BLOWHORN_MCP_TEST_PASSWORD     sign in at https://cloud.blowhorn.ai (authorization code + PKCE)
  BLOWHORN_MCP_TEST_PASSWORD_STAGING  sign in at https://staging-cloud.layer5.io; unset is a named skip

Signed-in checks are skipped when their token (or the test account) is unset,
or when a step needs a person, such as email verification. Exits 1 on any failure.`;

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") out.help = true;
    else if (a === "--base") out.base = argv[++i];
    else if (a.startsWith("--base=")) out.base = a.slice("--base=".length);
    else throw new Error(`unknown argument: ${a}`);
  }
  if ("base" in out && !out.base) throw new Error("--base needs a URL");
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`${err.message}\n${USAGE}\n`);
    process.exit(2);
  }
  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    process.exit(0);
  }
  process.exitCode = (await run({ base: args.base })).code;
}

// SPDX-License-Identifier: Apache-2.0
/*
 * RFC 9728 protected resource metadata for the public Worker origin, and the
 * WWW-Authenticate rewrite that points clients at it.
 *
 * Audience / resource note (design vs public edge):
 * internal/design/hosted-mcp-server.md makes Cloud's canonical resource and
 * token audience https://cloud.blowhorn.ai/mcp when clients talk to Cloud
 * directly. This Worker is the public edge, and it answers MCP at two URLs:
 * the origin root https://mcp.blowhorn.ai (the public MCP URL) and
 * https://mcp.blowhorn.ai/mcp (an alias). The official MCP OAuth client
 * requires the metadata `resource` to match the URL it connected to, so each
 * URL has its own RFC 9728 document: /.well-known/oauth-protected-resource
 * names the root resource (the bare origin, no path, no trailing slash), and
 * /.well-known/oauth-protected-resource/mcp names <origin>/mcp. A 401
 * challenge, and a 403 insufficient_scope step-up challenge, names the
 * document for the path the client used. The Worker still
 * forwards every Bearer token to Cloud's /mcp unchanged; Cloud accepts both
 * resources as audiences (the Cloud contract in hosted/README.md).
 * authorization_servers always names Cloud's Blowhorn issuer.
 *
 * The documents are pinned by hosted/schemas/protected-resource.schema.json
 * and held by test/metadata.test.js and test/deployments.test.js.
 */
import { DEFAULT_BASE, MCP_PATHS, PUBLIC_ORIGIN, deployment } from "./proxy.js";

export { PUBLIC_ORIGIN };
/** Cloud's authorization server issuer on the Blowhorn host. */
export const AUTHORIZATION_SERVER = DEFAULT_BASE;
/** The RFC 9728 well-known prefix; the root resource's document lives here with no suffix. */
export const PRM_ROOT = "/.well-known/oauth-protected-resource";
/** The path-inserted RFC 9728 document for the /mcp resource. */
export const PRM_PATH = `${PRM_ROOT}/mcp`;

/**
 * The RFC 9728 document path for `mcpPath` (one of MCP_PATHS): the well-known
 * prefix with the resource's path inserted after it, so "/" is
 * /.well-known/oauth-protected-resource and "/mcp" is
 * /.well-known/oauth-protected-resource/mcp. Throws for any other path.
 */
export function metadataPath(mcpPath) {
  if (!MCP_PATHS.includes(mcpPath)) throw new Error(`metadataPath: ${JSON.stringify(mcpPath)} is not an MCP path`);
  return mcpPath === "/" ? PRM_ROOT : `${PRM_ROOT}${mcpPath}`;
}

/** The env's deployment (src/proxy.js deployment); throws when it is not a known pair, which callers have already refused. */
function resolve(env) {
  const d = deployment(env);
  if (!d) throw new Error("env is not a known deployment");
  return d;
}

/**
 * The protected resource metadata document for `mcpPath` (one of MCP_PATHS).
 * `resource` is the public Worker URL of that path; `authorization_servers`
 * is Cloud's Blowhorn issuer. Both come from the env's known pair; the
 * default env is production. The two documents differ only in `resource`.
 */
export function protectedResourceMetadata(mcpPath, env = {}) {
  const d = resolve(env);
  metadataPath(mcpPath);
  return Object.freeze({
    resource: d.resources[mcpPath],
    authorization_servers: Object.freeze([d.cloudBase]),
    bearer_methods_supported: Object.freeze(["header"]),
    resource_name: "Blowhorn MCP",
  });
}

/**
 * One RFC 9110 auth-param at `lastIndex`: `name=value`, the value a
 * quoted-string or, leniently, any unquoted run without whitespace, comma or
 * quote that does not start with `=` (so a token68 such as `abc==` is not
 * taken for a param). FIRST_PARAM follows the scheme; NEXT_PARAM needs the comma that
 * separates params.
 */
const PARAM = String.raw`([!#$%&'*+.^_\`|~0-9A-Za-z-]+)[ \t]*=[ \t]*("(?:[^"\\]|\\.)*"|[^\s,"=][^\s,"]*)`;
const FIRST_PARAM = new RegExp(String.raw`[ \t]+` + PARAM, "y");
const NEXT_PARAM = new RegExp(String.raw`[ \t]*(?:,[ \t]*)+` + PARAM, "y");
const TRAILING_SEPARATORS = /[ \t]*(?:,[ \t]*)*$/y;
/** The Bearer scheme opening a challenge value. */
const BEARER_SCHEME = /^Bearer(?=[ \t]|$)/i;
/** A Bearer challenge anywhere in a value: first, or after a comma that ends another challenge or a param. */
const ANY_BEARER = /(?:^|,)[ \t]*Bearer(?=[ \t,]|$)/i;

/**
 * The scheme and auth-params of a single Bearer challenge, each param kept as
 * the exact bytes Cloud sent (`raw`), or null when the value is not exactly
 * one well-formed Bearer challenge (another scheme, a token68, a second
 * challenge, or anything unparseable).
 */
function bearerChallenge(value) {
  const scheme = BEARER_SCHEME.exec(value);
  if (!scheme) return null;
  const params = [];
  let at = scheme[0].length;
  while (at < value.length) {
    const next = params.length ? NEXT_PARAM : FIRST_PARAM;
    next.lastIndex = at;
    const m = next.exec(value);
    if (!m) {
      TRAILING_SEPARATORS.lastIndex = at;
      if (TRAILING_SEPARATORS.test(value)) break;
      return null;
    }
    params.push({ name: m[1].toLowerCase(), raw: `${m[1]}=${m[2]}` });
    at = next.lastIndex;
  }
  return { scheme: scheme[0], params };
}

/**
 * Rewrite a Cloud `WWW-Authenticate` value so `resource_metadata` names this
 * Worker's public RFC 9728 document for `mcpPath`, the MCP path the client
 * used (one of MCP_PATHS). Every other Bearer param (error, scope,
 * error_description, realm) is kept byte for byte, in Cloud's order; a
 * repeated `resource_metadata` is dropped. When the header is missing, not a
 * Bearer challenge or not parseable, returns a fresh challenge that only
 * names the metadata URL, so Cloud's own host never reaches the client.
 */
export function publicChallenge(wwwAuthenticate, mcpPath, env = {}) {
  const prmUrl = `${resolve(env).publicOrigin}${metadataPath(mcpPath)}`;
  const metadataParam = `resource_metadata="${prmUrl}"`;
  const challenge = bearerChallenge(String(wwwAuthenticate || "").trim());
  if (!challenge) return `Bearer ${metadataParam}`;
  let replaced = false;
  const params = [];
  for (const p of challenge.params) {
    if (p.name !== "resource_metadata") params.push(p.raw);
    else if (!replaced) {
      params.push(metadataParam);
      replaced = true;
    }
  }
  if (!replaced) params.push(metadataParam);
  return `${challenge.scheme} ${params.join(", ")}`;
}

/**
 * Whether the Worker rewrites the `WWW-Authenticate` of a Cloud answer with
 * `status` on an MCP route: every 401 (which must name the metadata), and any
 * other answer that carries a Bearer challenge anywhere in the value, above
 * all the 403 `insufficient_scope` step-up (RFC 6750 section 3.1) a client
 * re-authorizes from, so Cloud's metadata URL never reaches a client. An
 * answer without a Bearer challenge, a 403 tenancy refusal included, keeps
 * Cloud's headers as sent.
 */
export function rewritesChallenge(status, wwwAuthenticate) {
  return status === 401 || ANY_BEARER.test(String(wwwAuthenticate || "").trim());
}

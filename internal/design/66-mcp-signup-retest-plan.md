# Design plan: re-test new-account sign-up through the hosted MCP connector

Issue: blowhorn-ai/blowhorn-mcp#66. Follow-up for the Cursor / Grok Bot catalog listing (related to #5 and #65).

## Goal

Prove that a brand-new Blowhorn account can sign up through the hosted MCP connector before the listing is submitted. A catalog reviewer may try exactly this path, so the re-test runs it end to end and records what happened.

## Background

New-account sign-up through the Grok Bot / Cursor connector was broken, then fixed in layer5io/meshery-cloud#6507 (Cloud v1.0.372). That path has not been re-tested since the fix. The hosted server lives at `https://mcp.blowhorn.ai/mcp` (alias; the root `https://mcp.blowhorn.ai` behaves the same), a transport proxy to Blowhorn Cloud's `/mcp`.

## The test

Run from Grok Bot or Cursor, by a person (this cannot run on a headless machine):

1. Add the hosted server at `https://mcp.blowhorn.ai/mcp` (or install the plugin from this repo).
2. In the OAuth flow, create a brand-new Blowhorn account (not an existing one) and complete consent.
3. After sign-in, a read tool succeeds (`getConnections` or `listContentItems`).
4. Record on #66: the client used, the Cloud version, the date, and the consent-screen wording, including whether the app still appears as an unverified "Cursor" client.

Do not put tokens or passwords in the issue or in chat.

## Done when

- The four steps above all pass, and the record from step 4 is posted on #66.
- If any step fails, the failure is posted on #66 with the step, the client, and what the client showed, instead of a pass.

## Open questions

- Who runs it: the test needs a person with Grok Bot or Cursor, and a fresh account to sign up with. The runner is still to be decided.
- The signed-in smoke has not yet run against production because the test account's email is not verified yet. If that is what blocks this run too, the runner should say so on #66.

## Out of scope

- No code changes in this plan.
- No existing-account sign-in, and no listing submission: the submission follows the re-test.

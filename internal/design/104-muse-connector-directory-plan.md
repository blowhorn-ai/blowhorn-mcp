# Design plan: submit the Blowhorn MCP server to the Meta Muse connector directory

Issue: blowhorn-ai/blowhorn-mcp#104. Requested by Lee Calcote on 18 December 2026: post a design plan on the issue and open a PR for it. This document is that plan. It does not submit anything.

## Goal

List the hosted Blowhorn MCP server (`https://mcp.blowhorn.ai/mcp`, Streamable HTTP, OAuth 2.1 with Dynamic Client Registration and PKCE S256) in the Meta Muse connector directory at https://platform.muse.ai/, so a Muse user can connect a Blowhorn account through OAuth without a manual MCP setup, and a directory reviewer can sign in with the test account and run the five example prompts from the field sheet.

## Where things stand (verified 18 December 2026)

- Nothing has been submitted. The field sheet linked from #104 holds ready-to-paste form answers, but parts of it are stale: the issue body still describes six read-only tools, the 7 December refresh took it to 15 tools, and production Cloud has since shipped a 37-tool set (recorded in `hosted/schemas/hosted-mcp-tools.json` by #131; #127 closed 17 December confirming `retractContentItem` and `updateContentItemFields` are in the contract on master). `listing/listing.json` already carries the current read/write description: read tools see profiles, accounts, queue, schedules, approvals, activity and media; write tools queue and edit content, manage schedules, pause scheduled work and upload media; none publish directly or approve.
- The corrected write tool descriptions are in released Cloud code (meshery/schemas#1469, released in schemas v1.3.144, pinned by Cloud v1.0.417). What production actually serves still needs a live, signed-in check; unauthenticated, the hosted endpoint returns 401, as expected.
- The hosted smoke is currently red on master (run 50342529450, 18 December, head f6e84631), so the pre-submit verification below cannot pass until that is understood or green.
- Submission authority needs reconciling before anyone submits: the field sheet names Lee Calcote as submitter and does not authorize anyone else; on 14 December miacycle gave hortison submission authority on #104, superseding the field sheet; on 18 December Lee asked Carlos for this plan. The plan assumes the submitter is whoever Lee confirms on #104, and no one submits on the strength of this document alone.

## Blockers that gate submission, in order

1. layer5io/meshery-cloud#6614: the consent screen offers no read-only choice (Muse section 3.1 asks for one), and the REST API ignores a third-party token's scopes. Still open and unassigned; Lee's 16 December restart notes split it into the REST API half (priority high, not started, no branch or PR) and the consent read-only half. Either this lands, or Lee records on #104 that submission proceeds without it and how the form answers describe consent honestly.
2. Authenticated live verification against the hosted endpoint: signed-in `tools/list` matching the contract in `hosted/schemas/hosted-mcp-tools.json`, plus the five example prompts from the field sheet. This needs the reviewer test account through Muse's secure credential intake only; the password never goes in the issue, a PR, or chat. The hosted smoke on master should be green, or its failure explained on #104, before this step is signed off.
3. Field sheet TODOs, refreshed to the current catalog: confirm the category field offers Productivity; confirm incident response will notify vendor-incident@meta.com within 48 hours of a security incident involving user data; leave staff-access, encryption-at-rest, MFA, code scanning, pen-test and SOC 2 unticked unless each claim is verified; confirm MCP access-log and backup retention, backup-purge timing after deletion, and the subprocessor wording; update the tool count, scopes and description from `listing/listing.json` and the hosted contract, not from the issue body's six read-only tools.

## Submission sequence, once the blockers clear

1. The confirmed submitter reads the Muse Connector Terms in the signed-in portal, ticks the three attestations only if each is true as refreshed, and submits at https://platform.muse.ai/submission using the field sheet answers.
2. Record the submission URL on #104 the same day.
3. Complete the portal intake: business verification, data processing questionnaire, integration credentials, and the test account (credential through the portal / secure intake only).
4. Re-run the reviewer path end to end as a reviewer would: connect from Muse, sign in with the test account, run the five example prompts, and record the result, client version and date on #104.
5. Keep #104 current as #6614 and the hosted smoke move; if the directory asks for changes, record each request and answer on #104 rather than in side channels.

## Done when

- The connector is submitted and the submission URL is recorded on #104.
- Portal intake is complete (business verification, data processing questionnaire, integration credentials, test account).
- A reviewer can sign in with the test account and run the five example prompts against the hosted endpoint, with that run recorded on #104.

## Decisions needed from Lee

- Who submits: hortison under the 14 December grant, Carlos, or Lee as the field sheet names?
- Does #6614 gate submission, or does submission proceed with the consent behaviour described as it is today?
- Who owns driving #6614, and who provides the signed-in session / test account route for the live verification?

## Out of scope

- No submission, attestation, or credential entry under this plan.
- No code changes in this PR; #6614 is meshery-cloud work and gets its own PRs there.
- No listing-copy change here: `listing/listing.json` already matches the read/write surface; any field sheet refresh happens in the sheet and is recorded on #104.

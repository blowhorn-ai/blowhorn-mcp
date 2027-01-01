# Blowhorn for Claude

Blowhorn is social media and marketing management that grows replies, comments and real conversation, and posts, reposts and amplifies, across the platforms your audience uses. This plugin connects Claude to your Blowhorn account through the hosted MCP server at https://mcp.blowhorn.ai.

## How it works

- Claude connects to the hosted server over HTTP and you sign in with your Blowhorn account through OAuth in the client. There are no keys to copy and nothing to paste.
- The plugin runs no local code, installs nothing on your computer and reads no local credentials.
- Every Blowhorn tool call goes to the hosted MCP API at https://mcp.blowhorn.ai, for drafting, queuing, scheduling, approvals, analytics, connection and profile status, and starting a media upload. When you ask to upload an image or video, the file bytes go only to the one-file upload URL that `createMediaAsset` returns.
- It ships one skill that tells Claude how to use the Blowhorn tools well, and one MCP server entry that points at the hosted URL.

## What you can ask

These only read:

- "Which of my posts are waiting for approval?"
- "List my schedules and tell me if anything is paused."
- "Show my Blowhorn connections."

These change something, so the skill tells Claude to show you the change and wait for your yes:

- "Draft three LinkedIn posts about our launch and queue them for Tuesday."
- "Pause all scheduled work until Monday."

No tool publishes a post immediately or approves one. Queued posts and schedules are carried out by the Blowhorn desktop app on your computer. Some tools need a Blowhorn plan that includes the feature; the server says so when one does not.

## What it sends, and where

- **To Blowhorn, at https://mcp.blowhorn.ai:** each tool call and its inputs, such as the text of a post you ask Claude to queue. The server passes the call to your Blowhorn account, which records it in your Blowhorn activity.
- **To your own Google Drive:** only when you ask Claude to upload an image or video for a post, and only if you connected Google Drive in Blowhorn. The file goes to a one-file upload address that Google Drive gives for that upload.
- **Back to Claude:** what the tool returns from your Blowhorn account, such as posts, schedules, profiles, connections and results. No tool returns a password, token or cookie.

When you sign in, Blowhorn shows the permissions Claude is asking for. The skill tells Claude never to ask you for a password or a token.

## Install

```
/plugin marketplace add blowhorn-ai/blowhorn-mcp
/plugin install blowhorn@blowhorn
```

## Links

- Docs: https://blowhorn.ai/docs/reference/mcp-server/
- Setup guide: https://blowhorn.ai/docs/how-to/set-up/connect-mcp-client/
- Privacy policy: https://blowhorn.ai/legal/privacy/
- Terms: https://blowhorn.ai/legal/terms/
- Support: https://blowhorn.ai/docs/reference/support/

## License

Apache-2.0. See LICENSE.

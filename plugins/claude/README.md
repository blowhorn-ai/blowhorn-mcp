# Blowhorn for Claude

Blowhorn is social media and marketing management that grows replies, comments and real conversation, and posts, reposts and amplifies, across the platforms your audience uses. This plugin connects Claude to your Blowhorn account through the hosted MCP server at https://mcp.blowhorn.ai.

## How it works

- Claude connects to the hosted server over HTTP and you sign in with your Blowhorn account through OAuth in the client. There are no keys to copy and nothing to paste.
- The plugin runs no local code, installs nothing on your computer and reads no local credentials.
- Every Blowhorn tool call goes to the hosted MCP API at https://mcp.blowhorn.ai, for drafting, queuing, scheduling, approvals, analytics, connection and profile status, and starting a media upload. When you ask to upload an image or video, the file bytes go only to the one-file upload URL that `createMediaAsset` returns.
- It ships one skill that tells Claude how to use the Blowhorn tools well, and one MCP server entry that points at the hosted URL.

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

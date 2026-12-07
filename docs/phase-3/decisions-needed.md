# Phase 3 — decisions needed before building (recommendations)

Status: **proposal, nothing built.** Phase 3 (AI and developer connectivity) starts only when you approve or change the three recommendations below. Each has the reason, the cost and what I would do if you say yes. Facts about assistants were checked on 2026-12-07; where a source is third-party I say so.

## 1. Which AI assistants first (Q8)

### What I found

| Assistant | Connects how | Signs in with | Reaches a server on your laptop? |
|---|---|---|---|
| Claude (claude.ai, Desktop, mobile) | Remote MCP over Streamable HTTP, **from Anthropic's cloud** | OAuth, **or** a fixed API key / bearer header on custom connectors (vendor docs) | **No.** Public internet only, standard HTTPS port 443 (vendor docs) |
| ChatGPT (web) | Remote MCP over Streamable HTTP | OAuth, or none. **Cannot send your own bearer token** (third-party sources) | No (needs a tunnel) |
| Claude Code, Cursor, VS Code Copilot, Codex, Gemini CLI, Zed | stdio **or** HTTP | OAuth **or** a bearer header | **Yes** (stdio, or localhost HTTP) |

Sources: [Claude connector docs](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) and [authentication](https://claude.com/docs/connectors/building/authentication) (vendor); [mcptest.io client matrix](https://mcptest.io/learn/mcp-client-support-matrix) and [synapticrelay guide](https://synapticrelay.com/en/guides/connect-mcp-server) (third-party, last verified by them 2026-10-20). I have **not** connected any of these myself: the sandbox cannot reach them.

### Consequence for the plan
Doc 08 said "token auth first" for everything. That is wrong for ChatGPT, which needs OAuth, and it is blocked for both web assistants until Gayflo has a **public HTTPS address on port 443** (Q2 and Q3, still open). So "web AI assistants" and "works today on your machine" are two different deliveries.

### Recommendation
1. **Tier 1, build in Phase 3 (testable now):** `gayflo mcp` over **stdio** (uses the CLI's login) and Streamable HTTP on **loopback with a bearer token**. Covers Claude Code, Cursor, VS Code Copilot, Codex, Gemini CLI, Zed. Verified here with the MCP SDK client; you confirm with one real assistant on your machine.
2. **Tier 2, design now, ship when Q2/Q3 are answered:** the same server on a public HTTPS URL with **OAuth 2.1** (Client ID Metadata Documents plus Dynamic Client Registration). That unlocks ChatGPT and Claude.ai (Claude.ai could also take the bearer token, but OAuth is what both share, so one implementation serves both).
3. Say in the docs, plainly, which assistants work today and which wait for hosting.

**Why:** it gets the real goal (an agent edits a file, the preview updates) working this phase without waiting on hosting, and does not pretend the web assistants can connect to a laptop. **Cost:** the "web assistant" half of the goal slips to after hosting; the exit criterion "one external assistant" is met with a desktop/CLI assistant.

**Your call:** which assistant do you actually use day to day? (Decides which one I write the setup guide and the manual test for first.)

## 2. Token scopes

Starting point: doc 03 §4 has four scopes. I recommend changing it to six, because two risks are not covered by it:

| Scope | Allows | Default in the wizard |
|---|---|---|
| `project:read` | list projects, list/read files, read revisions | on |
| `project:write` | create project, create/update files | on |
| `project:delete` (**new**) | delete files (never the project itself) | **off** |
| `preview:trigger` | trigger a build, read build status and the preview URL | on |
| `share:manage` (**split from preview:trigger**) | create/revoke public share links | **off** |
| `logs:read` | read console, network and build diagnostics | on |

Why the changes: a token that can create a **public link** can hand your app to anyone (T-31), so it must not ride along with "can rebuild". Threat T-30 already says destructive tools must be separately scopable but the matrix never listed one.

Never grantable to a token (session only): account changes, token management, billing, **deleting a project**, share passwords (gate G3).

Defaults and limits (T-33 and T-32):
- **One project** unless "all projects" is switched on explicitly.
- **Expires in 7 days by default, 90 days maximum, no tokens that never expire.** Note: doc 03's table says the default is 90 days while T-33 says 7. They disagree; I recommend 7.
- Prefix `gfl_`, shown once, stored as a SHA-256 hash, revoke takes effect within 5 s including open sockets and MCP sessions.
- Writes limited to **60 a minute per token**; builds coalesce.
- Three presets in the UI: **Reviewer** (read + logs), **Editor** (the defaults above), **Editor + sharing**.
- Every mutating call goes in the audit log with the token id, with one-click revert to the previous revision.

**Cost:** one more scope to explain and a slightly longer wizard. **Your call:** approve the six scopes and the 7-day default, or tell me what to change.

## 3. Should `read_logs` need logs stored on the server?

Logs exist **only in the author's workbench tab** (the app runs in the browser; share viewers send nothing). So an agent cannot read logs unless something carries them from that tab to the server. Without that, `read_logs` would silently return "nothing" whenever the tab is closed.

### Recommendation: yes, but as little as possible
- The workbench **uploads logs only while the project has at least one active token that has `logs:read`**. No such token, nothing leaves the browser.
- Same caps as today: console text 4 KB, bodies 2 KB, 40 headers, credential headers already redacted. The upload endpoint accepts a signed-in session only (not tokens), is rate limited, and passes every event through the same `sanitizeEvents`.
- Server keeps a **bounded ring per project** (2,000 console, 1,000 network). **Retention 24 hours by default**, owner can clear it, deleted with the project and the account.
- `read_logs` and `read_network` return **typed JSON clearly marked as untrusted data**, never free text instructions (T-30, with a hostile-log test).
- Honest limit, stated in the docs: **no open workbench tab, no new logs.** A headless runner that previews without a browser belongs to Phase 5 (container workers).

**Why not keep it browser-only:** the agent loop (see the error, fix it, see it gone) is the main reason to connect an agent. **Why not store everything for 7 days as doc 03 says:** logs can contain your end users' data from response bodies; storing less, for less time, only when a token needs it, avoids a retention and privacy problem we do not yet have an answer to (Q9). **Cost:** one new ingest endpoint and one conditional in the workbench; logs older than 24 hours are gone.

**Your call:** 24 hours, or 7 days as in doc 03?

## What I will do once you answer
Build in this order, one commit per group, then checkpoint with BUILT / VERIFY / REMAINS:
1. Token model, scopes, `authorize` extended and the **exhaustive scope × action test matrix** (G3).
2. Token UI (create, show once, revoke, audit log, revert).
3. API token auth on HTTP and WebSocket, revocation to live sockets ≤ 5 s, rate limits.
4. Log ingest and `read_logs`.
5. MCP server (stdio and loopback HTTP), prompt-injection fixtures.
6. CLI (`login`, `init`, `link`, `dev`, `logs`, `open`, `token`, `logout`, with `--json`).
7. VS Code extension as a `.vsix`.

What stays **not verified** in this sandbox no matter what: installing the extension in a real VS Code, and connecting a real external assistant (Q4b-style: needs your machine). I will give you the exact manual steps and a log template for those, and mark them NOT RUN until you report back.

# 03 — Data model

PostgreSQL 16 in production; PGlite (same SQL dialect, WASM) in local dev. Schema owned by Drizzle migrations, forward-only, each migration tested on an empty DB and on the previous schema with seed data.

## 1. ERD

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ projects : owns
  users ||--o{ api_tokens : issues
  projects ||--o{ project_files : contains
  projects ||--o{ revisions : versions
  revisions ||--o{ revision_files : snapshots
  projects ||--o{ builds : produces
  revisions ||--o{ builds : built_from
  projects ||--o{ share_links : exposes
  projects ||--o{ preview_logs : emits
  api_tokens ||--o{ token_projects : restricted_to
  projects ||--o{ token_projects : allows
  users ||--o{ audit_events : acts
  api_tokens ||--o{ audit_events : acts_via
```

## 2. Tables

Conventions: `id` is UUIDv7 (time-sortable); `created_at/updated_at timestamptz not null default now()`; soft-delete via `deleted_at` only where noted; all FKs `ON DELETE` as stated.

### users
| Column | Type | Notes |
|---|---|---|
| id | uuid pk | |
| email | citext unique not null | lower-cased |
| display_name | text | ≤ 80 chars |
| status | enum(`active`,`suspended`,`pending_delete`) | |
| deleted_at | timestamptz null | 30-day purge (RF-28) |

### sessions
| id | uuid pk | |
|---|---|---|
| user_id | uuid fk users cascade | |
| secret_hash | bytea not null | SHA-256 of opaque cookie value; raw never stored |
| expires_at, last_seen_at, user_agent, ip_prefix | | IP truncated (/24, /48) |

### login_challenges (magic link)
`id`, `email`, `code_hash`, `expires_at` (10 min), `consumed_at`, `attempts int` (max 5).

### projects
| Column | Type | Notes |
|---|---|---|
| id | uuid pk | |
| owner_id | uuid fk users cascade | |
| name | text | unique per owner, `^[a-z0-9][a-z0-9-]{1,38}$` (this is the CLI `link [name]` handle) |
| template | text | |
| head_revision | uuid fk revisions null | latest saved |
| published_build | uuid fk builds null | latest *successful* build (the "last good") |
| bytes_total | int | quota counter |
| deleted_at | timestamptz null | |

### project_files (working tree, current head)
`project_id`, `path` (pk together), `content text`, `size int`, `sha256 bytea`, `updated_at`.
Constraints: path is normalised, no `..`, no leading `/`, no NUL, ≤ 255 chars, case-insensitive unique per project (`unique (project_id, lower(path))`). Binary assets: Phase 1 supports text only; images go to object storage in Phase 2.

### revisions / revision_files
Immutable snapshot per save batch. `revisions(id, project_id, parent_id, author_kind enum(user,token,system), author_id, created_at, summary)`. `revision_files(revision_id, path, sha256, blob_key)`; contents deduplicated by hash in object storage. Retention: last 200 revisions or 30 days, whichever is more.

### builds
| Column | Type | Notes |
|---|---|---|
| id | uuid pk | |
| project_id, revision_id | fk | |
| status | enum(`queued`,`building`,`ok`,`error`,`cancelled`,`timeout`) | |
| artifact_key | text null | `bundles/<sha256>.js` |
| artifact_hash | bytea null | |
| diagnostics | jsonb | `[{file,line,col,severity,message}]`, ≤ 100 items |
| toolchain_version | text | part of cache key |
| queued_at, started_at, finished_at | timestamptz | |

Index: `(project_id, created_at desc)`, partial index on `status in ('queued','building')`.

### share_links
| Column | Type | Notes |
|---|---|---|
| id | uuid pk | internal |
| project_id | fk cascade | |
| token_hash | bytea unique | SHA-256 of 128-bit random; raw shown once in URL |
| password_hash | text null | argon2id |
| expires_at | timestamptz null | |
| revoked_at | timestamptz null | |
| created_by | uuid fk users | |
| view_count | int | |

### api_tokens
| Column | Type | Notes |
|---|---|---|
| id | uuid pk | |
| user_id | fk cascade | |
| name | text | |
| prefix | text | first 8 chars for display, e.g. `gfl_a1b2` |
| secret_hash | bytea unique | SHA-256 of full token (high-entropy, so a fast hash is appropriate) |
| scopes | text[] | subset of the scope enum |
| expires_at | timestamptz null | default 7 days in the form, at most 90 (ADR-032) |
| revoked_at | timestamptz null | |
| last_used_at, last_used_ip_prefix | | |

`token_projects(token_id, project_id)` — if any rows exist the token is restricted to those projects; zero rows means all of the owner's projects.

### preview_logs
`id bigserial`, `project_id`, `session_id`, `kind enum(console,network,error)`, `level`, `payload jsonb` (≤ 16 KB, truncated with a marker), `ts`. Partitioned by day; retention **24 hours** and 2,000 console + 1,000 network rows per project (ADR-033, Phase 3 built it as `preview_logs`).

### audit_events
`id`, `user_id`, `token_id null`, `actor_kind`, `action` (e.g. `file.write`, `token.create`, `share.revoke`), `project_id null`, `meta jsonb` (no file contents), `ip_prefix`, `created_at`. Append-only (insert-only DB role). Retention 1 year.

### quotas / usage (Phase 5)
`usage_daily(user_id, day, builds, bytes_written, ws_minutes)` with limits in config.

## 3. Authorization rules (enforced in services, tested)

1. A session user may access a project iff `projects.owner_id = user.id`.
2. A token may access project P iff `token.user_id = P.owner_id` ∧ scope allows the action ∧ (no `token_projects` rows ∨ P ∈ rows) ∧ not expired/revoked.
3. A share link grants **read-only** `publish`/`build-status` subscription and bundle fetch for exactly one project. Nothing else.
4. Row access is checked through one `authorize(actor, action, resource)` function; no other code compares owner IDs.

## 4. Scope matrix

| Scope | Allows |
|---|---|
| `project:read` | list projects, read files, read revisions |
| `project:write` | create/update/delete files, create project |
| `preview:trigger` | trigger build, create/revoke share link |
| `logs:read` | read console/network logs, build diagnostics |

Not grantable to tokens: account changes, token management, billing, deleting a project. These need a session.

## 5. Storage layout (object store)
```
bundles/<sha256>.js           immutable, cacheable forever
blobs/<sha256>                source file contents (dedupe)
exports/<user>/<ts>.zip       project exports, 24 h TTL
```

## 6. Retention summary
| Data | Retention |
|---|---|
| Sessions | 30 days sliding, 90 absolute |
| Login challenges | 10 minutes |
| Revisions | 200 / 30 days |
| Bundles | 14 days unreferenced; current published kept |
| Preview logs | 24 hours (ADR-033) |
| Audit events | 1 year |
| Deleted account | purged ≤ 30 days |

## 7. Migrations policy
Forward-only; destructive changes are a two-step expand/contract across releases; every migration has an up test and a data-preserving test; no migration runs application code.

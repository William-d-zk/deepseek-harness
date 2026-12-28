---
kind: upgrade-guide
description: "Session deletion moves to the registry's reservation protocol: the Host always stops running work first, the client reports refusals through WorkspaceCommandError, and persistence backends expose reserveDeletion instead of delete."
---

# Session deletion runs through reservations

English | [中文](guide.zh.md)

## Change

The permanent Session-delete surface moves onto the upstream `WorkspaceRegistry` deletion design:

- `WorkspaceRegistry.deleteSession(sessionId)` stops the Session's running work (its own turn, subagents, background jobs, and active schedules) as part of the removal and no longer takes options. A release that does not finish within `deleteReleaseTimeoutMs` fails with `WorkspaceSessionReleaseTimeoutError`; the stop keeps running, so a retry can succeed.
- The `workspace/session-active` refusal no longer applies to deletion. Archiving keeps it. The Host delete command reports its failures through new codes: `workspace/session-delete-origin` (a subagent is deleted with its creator), `workspace/session-delete-unsupported` (the backend cannot delete), `workspace/session-release-timeout`, and `workspace/session-delete-failed`.
- The Client `WorkspaceController.deleteSession(sessionId, { stopActivity })` still accepts `stopActivity` for surface compatibility, but the Host stops running work in both cases. A refusal now raises `WorkspaceCommandError` (code `WORKSPACE_COMMAND_REFUSED`); the dedicated `WorkspaceSessionDeleteError` class is gone.
- A `SessionPersistence` backend no longer implements a direct `delete(id)`. It reports `capabilities().delete` and implements `reserveDeletion(id)`, which returns a `SessionDeletionReservation` whose `delete()` removes the history while holding the write lock and whose `release()` backs out. The JSONL backend reports `delete: true`; the SQLite backend reports `delete: false` because forked Sessions share its Segments.

## Migration

1. Callers of the client `deleteSession` that caught `WorkspaceSessionDeleteError` should catch `WorkspaceCommandError` and switch on `rpcError.code`. The active-work branch that read `workspace/session-active` details disappears; `workspace/session-release-timeout` names the retryable case.
2. Callers that relied on `stopActivity: false` refusing a running Session must instead stop the work themselves (or present the confirmation dialog's running-work warning, which the workspace UI already does).
3. Custom `SessionPersistence` backends replace their `delete(id, options?)` member with `capabilities()` and `reserveDeletion(id, options?)`. The reservation's `delete()` runs while the cross-process write lock is held; `release()` is idempotent.

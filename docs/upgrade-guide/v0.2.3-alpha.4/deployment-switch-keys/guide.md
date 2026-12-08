---
kind: upgrade-guide
description: The openWorkspacePath and initializeDefaultModel deployment switches moved from the session controller to the workspace-files and settings controllers.
---

# Move the per-method deployment switches

English | [中文](guide.zh.md)

## Change

The `openWorkspacePath` and `initializeDefaultModel` deployment switches no longer live in the session controller's configuration. Upstream moved the desktop handoff into the `workspace-files` plugin and the model catalog into the settings controller, and each switch moved with its verb. Deployments that pinned these keys on the `session-controller` row keep running with both switches on (the default), silently undoing the multi-tenant hardening.

## Migration

1. In `cordis.yml` or bundle patches, remove `openWorkspacePath` and `initializeDefaultModel` from the `@deepseek-ai/dsh-api-session-controller` row. Setting either there now fails configuration loading, because the session controller no longer declares these keys.
2. Add `openWorkspacePath: false` to the `@deepseek-ai/dsh-api-workspace-files` row to disable the desktop handoff verbs (`desktopFiles/open`, `applications`, and their capability probes).
3. Add `initializeDefaultModel: false` to the `@deepseek-ai/dsh-api-settings-controller` row to disable the host-wide default-model write.
4. Update refusal-code checks: `session/desktop-open-disabled` becomes `workspace/desktop-open-disabled`, and `session/default-model-init-disabled` becomes `models/default-model-init-disabled`.
5. Confirm by calling a desktop verb and `models/initializeDefaultModel` under a pinned deployment: both refuse with the new codes, and the configuration loads without unknown-key errors.

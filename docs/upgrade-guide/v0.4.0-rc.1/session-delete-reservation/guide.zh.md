---
kind: upgrade-guide
description: "会话删除改走 registry 的保留协议：Host 总是先停止运行中工作，客户端经 WorkspaceCommandError 报告拒绝，持久层后端以 reserveDeletion 取代 delete。"
---

# 会话删除改走保留协议

[English](guide.md) | 中文

## 变更

会话永久删除面迁移到上游 `WorkspaceRegistry` 的删除设计：

- `WorkspaceRegistry.deleteSession(sessionId)` 会在移除过程中停止该 Session 的运行中工作（其自身的 turn、子代理、后台任务与活动日程），不再接受选项。释放若未在 `deleteReleaseTimeoutMs` 内完成，将以 `WorkspaceSessionReleaseTimeoutError` 失败；停止仍在后台进行，因此重试可能成功。
- `workspace/session-active` 拒绝不再适用于删除（归档仍保留它）。Host 的 delete 命令改用新错误码报告失败：`workspace/session-delete-origin`（子代理须与创建者一起删除）、`workspace/session-delete-unsupported`（后端不支持删除）、`workspace/session-release-timeout`、`workspace/session-delete-failed`。
- 客户端 `WorkspaceController.deleteSession(sessionId, { stopActivity })` 仍接受 `stopActivity` 以保持表面兼容，但 Host 在两种取值下都会先停止运行中工作。拒绝现抛出 `WorkspaceCommandError`（错误码 `WORKSPACE_COMMAND_REFUSED`）；专属的 `WorkspaceSessionDeleteError` 类已移除。
- `SessionPersistence` 后端不再实现直接的 `delete(id)`。它需报告 `capabilities().delete` 并实现 `reserveDeletion(id)`，返回 `SessionDeletionReservation`：其 `delete()` 在持有写锁期间移除历史，`release()` 原样退出。JSONL 后端报告 `delete: true`；SQLite 后端报告 `delete: false`，因为 fork 出的 Session 共享其 Segment。

## 迁移

1. 捕获 `WorkspaceSessionDeleteError` 的客户端 `deleteSession` 调用方应改为捕获 `WorkspaceCommandError` 并按 `rpcError.code` 分支。读取 `workspace/session-active` details 的活跃工作分支消失；`workspace/session-release-timeout` 指明可重试的情形。
2. 依赖 `stopActivity: false` 拒绝运行中 Session 的调用方，须改为自行停止工作（或呈现确认对话框的运行中警告——工作区 UI 已如此做）。
3. 自定义 `SessionPersistence` 后端把 `delete(id, options?)` 成员替换为 `capabilities()` 与 `reserveDeletion(id, options?)`。保留的 `delete()` 在跨进程写锁持有期间执行；`release()` 幂等。

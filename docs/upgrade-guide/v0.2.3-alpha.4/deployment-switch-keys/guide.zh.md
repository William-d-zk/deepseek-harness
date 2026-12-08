---
kind: upgrade-guide
description: openWorkspacePath 与 initializeDefaultModel 部署开关已从 session controller 迁至 workspace-files 与 settings controllers。
---

# 迁移按方法划分的部署开关

[English](guide.md) | 中文

## 变更

`openWorkspacePath` 与 `initializeDefaultModel` 部署开关不再位于 session controller 的配置中。上游将桌面交接移入 `workspace-files` 插件、将模型目录移入 settings controller，各开关随其动词一并迁移。仍把这两个键钉在 `session-controller` 行上的部署会以两开关全开（默认值）继续运行，悄然抵消多租户加固。

## 迁移

1. 在 `cordis.yml` 或 bundle patch 中，从 `@deepseek-ai/dsh-api-session-controller` 行移除 `openWorkspacePath` 与 `initializeDefaultModel`。session controller 已不再声明这些键，继续设置会使配置加载失败。
2. 在 `@deepseek-ai/dsh-api-workspace-files` 行添加 `openWorkspacePath: false`，以禁用桌面交接动词（`desktopFiles/open`、`applications` 及其能力探测）。
3. 在 `@deepseek-ai/dsh-api-settings-controller` 行添加 `initializeDefaultModel: false`，以禁用宿主级默认模型写入。
4. 更新拒绝码检查：`session/desktop-open-disabled` 改为 `workspace/desktop-open-disabled`，`session/default-model-init-disabled` 改为 `models/default-model-init-disabled`。
5. 确认方式：在被钉住开关的部署下调用一个桌面动词与 `models/initializeDefaultModel`，两者都应以新错误码拒绝，且配置加载不再出现未知键错误。

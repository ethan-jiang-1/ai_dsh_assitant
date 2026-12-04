---
status: 排查中
severity: P2
opened: 2026-12-04
---

# BUG-366：随包分发的 `packages/dsh-smart-assistant/README.md` 存在指向仓内 `../../docs/testing.md` 的相对链接

> 严重级别：P2（发包文档死链）｜发现：2026-12-04（独立只读 `semantic-drift-audit` 审计）｜状态：排查中

## 现象与现场证据

1. [`packages/dsh-smart-assistant/package.json`](../../packages/dsh-smart-assistant/package.json#L52-L62) 的 `files` 字段包含 `README.md`，但不包含仓根 `docs/` 目录。
2. [`packages/dsh-smart-assistant/README.md`](../../packages/dsh-smart-assistant/README.md#L73) 第 73 行写了相对链接 `[docs/testing.md](../../docs/testing.md)`：在仓库内运行 Gate 13 可解析，但打入 npm tarball 后对外部消费者是越界死链。

## 根因（读码确认）

Gate 14 目前在 `checks/gates/docs-collab.mjs` 仅拦截随包 `README.md` 引用 `_backlog/` 与 `notes/`，未拦截指向包目录外相对路径（`../`）的链接，导致 `../../docs/testing.md` 留在发包文档中。

## 复现

1. 查看 `packages/dsh-smart-assistant/package.json` 的 `files` 数组（不含 `docs/`）；
2. 查看 `packages/dsh-smart-assistant/README.md` 第 73 行的 `../../docs/testing.md` 链接；
3. 解包 `pnpm --filter dsh-smart-assistant pack` 产出的 tarball，验证 `README.md` 中的相对链接无对应目标文件。

## 修复方案（候选，未选定）

- **方案 A**：将 `packages/dsh-smart-assistant/README.md` 第 73 行改为纯文字/反引号引用（或说明位于源码仓库 `docs/testing.md`），并在 Gate 14（`checks/gates/docs-collab.mjs`）统一禁止随包 `README.md` 使用跳出包根（`../`）的相对 Markdown 链接。代价：需补跑 `pnpm pack-parity && pnpm release-smoke && pnpm bootstrap-guards-smoke`。
- **方案 B**：仅改第 73 行为纯文字，不扩 Gate 14。代价：后续编辑仍可能重新引入 `../../` 相对死链。

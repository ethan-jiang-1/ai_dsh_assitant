---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-691：classifyMcpToolName 将落盘动词归为只读且未切分 camelCase 导致读写与外网判定失效

> 严重级别：P1（只读席位与公网/写围栏对常见命名 MCP 工具分类失准）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

合同定向探索：用 tsx 临时脚本直调 `classifyMcpToolName` 传入 `mcp__fs__download_file`、`mcp__crm__export_csv`、`mcp__chrome__screenshot`、`mcp__webFetch__get`、`mcp__fs__writeFile_status`，实跑全部判为 `read` / 非 web。

## 现象与现场证据
- 读码检查 [tool-catalog.ts](../../packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts#L633-L685) 与 [guard.ts](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L294-L315)。
- 实跑 PoC（`P10_mcp_classify`）：`mcp__fs__download_file` -> `{ browser: false, web: false, mutating: false, verb: "read" }`；`mcp__crm__export_csv` -> `{ mutating: false, verb: "read" }`；`mcp__chrome__screenshot` -> `{ browser: true, web: true, mutating: false, verb: "read" }`；`mcp__webFetch__get` -> `{ browser: false, web: false, mutating: false, verb: "read" }`；`mcp__fs__writeFile_status` -> `{ mutating: false, verb: "read" }`。

## 根因（读码确认）
- `nameTokens` 仅按 `/[-_]/u` 切分，未切分 camelCase/PascalCase 边界；且会写本地磁盘的动词（`download`/`export`/`screenshot`）未被归为写动词。

## 复现
1. 直接调用 `classifyMcpToolName` 传入上述 5 个工具名，观察 `mutating` 与 `web` 均为 `false`。

## 修复方案（候选，未选定）
- 方案 A：在 `nameTokens` 中增加 camelCase 边界切分，并将 `download`/`export`/`screenshot`/`save`/`dump` 移入写动词集合（代价：含上述词的只读工具需显式策略覆盖）。
- 方案 B：对 `fsMode: "read-only"` 席位默认拦截携带可写路径参数或非白名单精确动词的 MCP 工具（代价：需补充回归测试矩阵）。

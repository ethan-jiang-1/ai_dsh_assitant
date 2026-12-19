---
status: 排查中
severity: P1
opened: 2026-12-19
source: contract
---

# BUG-693：位于 deskDir / ownAdvisor / shared 内部的只读 authorizedDirs（mode: read）被静默忽略并允许写入

> 严重级别：P1（声明为只读的参考目录仍可被工具改写）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：排查中

## 抓法

合同定向探索：用 tsx 临时脚本为席位配置位于 `<deskDir>/readonly-ref` 的 `mode: 'read'` 授权目录，直调 `checkHardGuardSync(ctx, 'write', ...)` 实跑返回 `undefined`。

## 现象与现场证据
- 读码检查 [guard.ts](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L705)：`if (matchedAuth !== undefined && matchedAuth.mode === "read" && !inDeskOrOwn)` 直接放过了位于工作台/自身目录内的只读授权目录。
- 实跑 PoC（`PoC8`）：给席位配置 `authorizedDirs: [{ path: "<deskDir>/readonly-ref", mode: "read" }]` 后，调用 `checkHardGuardSync(ctx, "write", { file_path: "<deskDir>/readonly-ref/a.md" })` 返回 `undefined`（允许写入）。

## 根因（读码确认）
- 写入检查先判断 `inDeskOrOwn` 并短路放行，导致嵌套在工作台内的 `mode: "read"` 授权目录约束失效。

## 复现
1. 将 `mode: "read"` 授权目录配为 `<deskDir>` 的子目录。
2. 对该目录内文件执行 `write` 调用 `checkHardGuardSync`，观察返回 `undefined`。

## 修复方案（候选，未选定）
- 方案 A：按最长前缀优先匹配（longest-prefix match），更具体的 `mode: "read"` 授权目录优先于外层 `deskDir`/`ownAdvisor` 拒绝写入（代价：同时存在嵌套 `read-write` 子目录需同样按最长前缀消歧）。
- 方案 B：校验期直接禁止将 `mode: "read"` 授权目录配置为 `deskDir` 子目录并引导移出（代价：打破把只读参考放工作台内的用法）。

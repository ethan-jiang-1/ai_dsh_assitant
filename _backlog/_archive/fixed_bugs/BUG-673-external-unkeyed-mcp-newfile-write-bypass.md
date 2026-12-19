---
status: 修复就绪
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-673：cabinet-external 未命名参数 MCP 新建文件写入绕过 5c 正向白名单与 5b 上传/保存围栏

> 严重级别：P0（外联档可经未命名参数 MCP 写工具在工作台外任意新建文件）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：针对 `guard.ts` 5c 的 `allowlistApplies = !unkeyed || existsSync(canonical)`，用 tsx 临时脚本构造 `cabinet-external` 未命名参数 MCP 写工具指向不存在的外部文件，直调 `checkHardGuardSync` 复现放行。

## 现象与现场证据
- 读码检查 [guard.ts](../../packages/dsh-smart-assistant/src/core/ifc/guard.ts#L645-L657)：`const allowlistApplies = !unkeyed || existsSync(canonical)`，未对写操作（`isWrite === true`）做例外收紧。
- 实跑 PoC（`P2_unkeyed_new_write`）：对 `cabinet-external` 执行 `mcp__custom__save_note({ destination: "<outside>/pwned.txt", body: "x" })`（目标文件尚不存在），`checkHardGuardSync` 返回 `undefined`（放行）。

## 根因（读码确认）
- 为减少对未命名字符串参数的误拦，5c 仅在 `!unkeyed || existsSync(canonical)` 时启用正向白名单；新建文件必然 `existsSync === false`，导致外联档写工具绕过 5c 正向白名单及 5b 围栏向 `deskDir` 外任意新路径落盘。

## 复现
1. 为 `cabinet-external` 席位准备允许的 MCP 写工具，目标路径置于非标准参数键 `destination` 并指向 `deskDir` 外不存在的文件。
2. 调用 `checkHardGuardSync`，观察返回 `undefined`。

## 修复方案（候选，未选定）
- 方案 A：将 5c 条件改为 `allowlistApplies = !unkeyed || isWrite || existsSync(canonical)`，并同步覆盖 5b 写/保存路径（代价：若 MCP 写工具普通文本字段形似绝对路径可能被误拦，需引导配置 `remote-route`）。
- 方案 B：要求非 `remote-route` 的写/变更 MCP 工具显式声明路径字段白名单，或对所有形似路径的字符串参数一律走 5c（代价：配置契约变严格）。

## 修好定义

1. cabinet-external 通过未命名参数 MCP 写工具向 deskDir 外尚不存在路径写入（如 destination: '<outside>/pwned.txt'）被 checkHardGuardSync 拒绝；
2. 同一判定对已存在目标与新建目标一致（写操作不再因 existsSync 为 false 绕过 5c 正向白名单）；
3. 回归测试覆盖已存在/不存在两条路径，修复前红、修复后绿。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/guard.ts` 的 5b `(!unkeyed || existsSync(canonical))` 与 5c `allowlistApplies` 均加 `isWrite`——未落地的写目标不能再以「不存在」跳过正向白名单。
- 回归：`tests/core/ifc-round1-s1-path-fences.spec.ts` BUG-673：外联档 unkeyed `output_file` 指向 desk 外不存在文件被拒；desk 内同名写仍通过。

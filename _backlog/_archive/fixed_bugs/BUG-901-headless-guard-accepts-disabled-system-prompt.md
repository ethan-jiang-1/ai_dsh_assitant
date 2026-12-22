---
status: 已修
severity: P1
opened: 2026-12-23
source: audit
---

# BUG-901：headless-guard.ts 接受 disabled: true 的 system-prompt 行作为人设替换证据

> 严重级别：P1（Headless fail-closed 护栏绕过）｜发现：2026-12-23（Round-6 对抗审计 · audit）｜状态：已修 ｜ 审查：agent — S3 4-shot 对抗复核抓出 F1–F10（非 HTTP MCP URI 回归、inbox/attachments/untrustedFiles 反向包含、ws:/协议相对/ftps/ldaps/gophers 与 //TODO 误报、通配符 producesUntrusted、preAuthorizedOverflow 预留、looksLikeLocalPath 复用 isSensitiveEnvBasename、authorizedDirs/knowledge 签名与清理、纯空白 patch 头、corrupt 告警、假绿断言）已全部当场修齐 ｜ 去向：none

## 抓法
读码审计 `packages/dsh-smart-assistant/src/host/headless-guard.ts:113-135`。

## 现象与现场证据
- 源码 `headless-guard.ts:114-120` 未检查 `options.disabled !== true`，后出现的禁用行可覆盖 `sawSystemPrompt` 与 `personaMatches`。
- 若 Headless 组合中存在一个活跃的 coding `system-prompt` 行和一个后置 `disabled: true` 的 cabinet `system-prompt` 行，`headlessOverlayRefusal` 错误返回 `undefined`（放行）。

## 根因（读码确认）
- 只判断了 rowId/packageName 与 `personaPrefix` 文案，遗漏了对行是否活跃及是否存在多条冲突 `system-prompt` 行的检查。

## 复现
1. 构造 mock loader entries：`[{ id: "system-prompt", config: { personaPrefix: "coding" } }, { id: "system-prompt-cab", name: "@deepseek-ai/dsh-system-prompt", disabled: true, config: { personaPrefix: "principal's long-lived personal advisor" } }]`。
2. 调用 `headlessOverlayRefusal(ctx)`，确认返回 `undefined`。

## 修复方案（候选，未选定）
- 方案 A：忽略 `options.disabled === true` 的 `system-prompt` 行，且要求活跃 `system-prompt` 行恰好为 1 条且匹配 `HEADLESS_PERSONA_MARKER`（代价：极小，补负例单测）。
- 方案 B：仅跳过 `options.disabled === true`（代价：多条活跃 `system-prompt` 行仍可能出现后覆盖前）。

## 修好定义
- 值域：`tests/host/headless-overlay-guard.spec.ts` `BUG-901: rejects disabled, duplicated, or config-less active system-prompt rows`。
- 表示：同上 `it()` — 覆盖禁用、重复与缺 config 三态。
- 时序：不适用 + 理由：启动期纯快照检查。
- 相反证据：既有合法 overlay 测试全绿。

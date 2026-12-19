---
status: 已修
severity: P1
opened: 2026-12-19
source: audit
---

# BUG-708：cabinet-core.patch.yml 未禁用 DSH 0.3.0 新增 preset-chat，chat 会话被回退误判为 primary-topic

> 严重级别：P1（非幕僚预设逃逸禁用清单并误获主席身份/记忆工具）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S8 回归 2+5 绿 · headless/composition/role suite 28+13 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

读码审计：对照 `docs/contracts/presets.md` 的三档隔离合同与 `cabinet-core.patch.yml`，静态确认 DSH 0.3.0 的 `preset-chat` 未禁，且 `service.ts` 的 `resolveLiveAgentPreset` / `classifySessionRole` 将未知预设回退为 `cabinet-general` / `primary-topic`。

## 现象与现场证据
- 读码检查 [cabinet-core.patch.yml](../../packages/dsh-smart-assistant/patches/cabinet-core.patch.yml#L318-L329) 与上游 [chat.patch.yml](../../vendor/dsh/packages/bundle/web-app/presets/chat.patch.yml#L5-L6)：上游 `web-app` 默认插入 `preset-chat`（自带 `tool-web`），而本仓仅禁用了 4 个旧预设。
- 读码检查 [service.ts](../../packages/dsh-smart-assistant/src/host/service.ts#L639-L705)：`resolveLiveAgentPreset` 对不在三档内的 `agentPreset: "chat"` 回退到 `defaultConfiguredPreset()`（`"cabinet-general"`），在 `cwd === deskDir` 时被 `classifySessionRole` 误分类为 `"primary-topic"`。

## 根因（读码确认）
- 升级 DSH 0.3.0 时漏将 `preset-chat` 加入禁用清单，且运行时预设解析对未知预设 fail-open 回退至 `cabinet-general`。

## 复现
1. 检查 Web 组合启用预设可见 `preset-chat`。
2. 用 `agentPreset: "chat"` 且 `cwd = deskDir` 创建会话，观察 `resolveLiveAgentPreset` 返回 `"cabinet-general"`、`classifySessionRole` 返回 `"primary-topic"`。

## 修复方案（候选，未选定）
- 方案 A：在 `cabinet-core.patch.yml` 禁用 `preset-chat`（同步登记 `docs/contracts/product.md` 与 `vendor/UPSTREAM.md`），并在 Gate 8 自动断言所有非 `cabinet-*` 上游预设已禁用（代价：需更新台账与门禁）。
- 方案 B：同时让 `resolveLiveAgentPreset`/`classifySessionRole` 将非 `cabinet-*` 预设归类为 `ephemeral` 且绝不授予 `primary-topic`（代价：双保险防未来新增预设）。

## 修好定义

1. cabinet-core.patch.yml 增 `- id: preset-chat` `disabled: true`。
2. resolveLiveAgentPreset 对显式非 cabinet 预设返回 undefined（不再回退默认），classifySessionRole 判 ephemeral；resolveEffectiveSeat 不得返回主席 seat。
3. 回归 + 原 composition/role 测试仍绿。

## 修复落地（2026-12-20）

- 变更：`patches/cabinet-core.patch.yml` 增 `- id: preset-chat` `disabled: true`；`src/host/service.ts` `resolveLiveAgentPreset` 对显式非 cabinet preset 返回 undefined（不回退默认），`classifySessionRole` 判 ephemeral，`resolveEffectiveSeat` 用匿名 seat（而非 primary）。
- 回归：`tests/host/round1-s8-headless-preset.spec.ts` BUG-708：patch 中 preset-chat disabled；agentPreset chat 的会话 classify=ephemeral 且 seat 非主席；cabinet-host-and-roster 与 ifc-taint-hardening 28/28 绿。

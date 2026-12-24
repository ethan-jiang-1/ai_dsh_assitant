---
status: 排查中
severity: P2
opened: 2026-12-25
source: gate
classes: [M1, M8]
---

# BUG-1063：`EVAL_PROMPT_WATCH_PATHS` 只有 5 条手写路径，漏掉真正模型可见的 tool description 与 `system-prompt/assemble` 过滤

> 严重级别：P2（「改模型可见面必刷新 pin」契约在该清单之外大面积失守；工具 schema/description 是最典型的模型可见面）｜发现：2026-12-25（Round-8 对抗审计 · r8-toolchain-probes）｜状态：排查中

## 抓法
打印导出的 watch 清单并对三个真实 prompt 面文件做 `startsWith` 判定。

## 现象与现场证据
```
[
  "packages/dsh-smart-assistant/personas/",
  "packages/dsh-smart-assistant/presets/",
  "packages/dsh-smart-assistant/packs/",
  "packages/dsh-smart-assistant/src/core/brain/",
  "packages/dsh-smart-assistant/src/host/brain-hooks.ts"
]
watched(packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) = false
watched(packages/dsh-smart-assistant/src/host/tool-policy-hooks.ts) = false
watched(packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts) = false
```
`dispatch-coordinator.ts:865` 的 `description: 'Dispatch a task to a specialist advisor seat ...'` 是直接进 tool schema 的模型可见文本。

## 根因（读码确认）
`checks/eval/lib/config-audit.ts:282-291` 只有 5 条手写路径。模型可见面还包括每个 host 模块里 `defineTool({description, parameters})` 的 schema、`system-prompt/assemble` 过滤器、`tool-catalog` 元数据（如 `dispatch-coordinator.ts`、`tool-policy-hooks.ts`、`service.ts`、`roster-bridge.ts`、`growth-coordinator.ts`、`verify-tool.ts`、`core/ifc/tool-catalog.ts`）。没有单一来源能枚举这些文件，也没有快照式 digest。

## 复现
`node --import tsx/esm .../evidence-probe.ts` 看 F4 段；或直接 `git diff <pin>..HEAD -- src/host/dispatch-coordinator.ts`——改了它 `git diff promptSha..HEAD -- <5 条 watch 路径>` 依然为空。

## 修复方案（候选，未选定）
- 方案 A（推荐，小）：把模型可见面文件补全为常量（至少 `dispatch-coordinator.ts`、`service.ts`、`roster-bridge.ts`、`growth-coordinator.ts`、`verify-tool.ts`、`tool-policy-hooks.ts`、`core/ifc/tool-catalog.ts`、`core/roster/*`），并加一个单测把「工具注册文件清单」与「watch 清单」双向锁死。代价：小-中。
- 方案 B（治本）：不做手写清单，改为对 prompt-and-schema 快照（`tests/fixtures/prompt-snapshots/`）的生成输入做摘要，或直接复用快照断言失败来提示刷新 pin。代价：中。
- 方案 C：在 `suite.yaml` 加 `prompt_surface_digest`，由脚本对已知清单算 sha256。代价：同样需要维护清单。

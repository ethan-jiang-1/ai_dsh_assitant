---
status: 已修
severity: P2
opened: 2026-12-13
---

# BUG-636：启用 power-user.overlay.yml 后，主屏原生预设选择器点击切换档位无任何反馈并静默回弹

> 严重级别：P2（开发者扩展叠层 UX 缺陷：界面开放可点击下拉却无法生效且无提示）｜发现：2026-12-13（Phase 3 `power-user.overlay.yml` 实机浏览器 CDP 探索）｜状态：已修 ｜ 去向：[2026-12-13-sentinel-tool-policy-and-companion-seams.md](../../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) ｜ 审查：agent — 已对照修好定义核验源码、704/704 单测、17/17 门禁、26/26 probe 与 12/12 CDP E2E 通过

## 现象与现场证据
- 使用 `tools/dev/overlays/power-user.overlay.yml`（将 `ui-agent-preset` 设回 `disabled: false`）启动隔离 dev Web 实例并用无头 Chrome 操作：
- 主屏 Hero 区渲染出 `综合协调档 · General` 下拉按钮并可展开三个隔离档位选项；点击切换为 `情报外联档 · Research` 后，前端与 `/api/cabinet.state` 在无任何错误 Toast 或提示的情况下静默回弹回 `综合协调档 · General`：

```json
{
  "presetPickerProbe": {
    "found": true,
    "options": [
      "综合协调档 · General...",
      "情报外联档 · Research...",
      "内密核算档 · Sealed..."
    ],
    "clickedSwitch": "情报外联档 · Research...",
    "labelAfter": "综合协调档 · General",
    "chiefPresetAfter": "cabinet-general"
  },
  "consoleProblems": [],
  "exceptions": [],
  "failedRequests": []
}
```

- 同时“设置”面板开启了 `Agent 预设` 独立页签，与右侧“我的幕僚”中由席位模型管控（主入口席位须固定为 `cabinet-general`）的双套入口互搏。

## 根因（读码确认）
[power-user.overlay.yml](../../../tools/dev/overlays/power-user.overlay.yml#L32-L33) 重新启用了 `ui-agent-preset`，而 [seat-lifecycle.ts](../../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) 与 `cabinet-roster` 强制根据席位清单把绑定会话的预设锁回席位声明（主理人锁定为 `cabinet-general`），但前端与 overlay 未对此给出只读指示或禁用提示。

## 复现
1. 带 `--patch "$PWD/tools/dev/overlays/power-user.overlay.yml"` 启动隔离 Web UI。
2. 在前台主会话点击 Hero 区的 `综合协调档 · General` 下拉，选择 `情报外联档 · Research`。
3. 等待 1s 后观察按钮文字与 `/api/cabinet.state` 中 `chief.preset` 静默回退到 `cabinet-general` 且界面零提示。

## 修复方案（候选，未选定）
- 方案 A：在 `power-user.overlay.yml` 中保持 `ui-agent-preset` 仅作只读或注释说明为何仍需在幕僚面板中调整专席档位（或在 client UI 层监听主会话时提示用户通过“我的幕僚”管理专席预设）。（优点：消除开发态用户“点下去没报错却无效”的困惑；缺点：若保留隐藏则开发者看不到原生切换器。）
- 方案 B：当 `ui-agent-preset` 启用且处于临时/自由会话时允许切换，而在绑定了固定席位（尤其 `primary` 主理人）时将原生选择器置灰并附带 tooltip 提示“该会话由幕僚席位档位绑定”。（优点：既保留开发视角可见性又把约束讲明白；缺点：依赖 DSH 原生预设选择组件的只读/提示扩展能力或外部提示拦截。）

## 修好定义
- 在 `roster-bridge.ts` 通过 HMR 安全的 `ctx.effect` 包裹 `agentPresets.select(agent, agentPreset)`（严格保留形参名），对已绑定启用幕僚席位的会话拦截跨档切换并抛出明确中文错误（原生 `ui-agent-preset` 自动展示警示 Toast 并恢复显示），同时允许宿主合法切档与自由未绑定会话切换；
- 宿主测试验证绑定会话拒绝并零脏事件追加、自由会话放行以及插件卸载后 `agentPresets.select` 还原。

## 落地结果

- 已在 `roster-bridge.ts` 通过 `ctx.inject(["agentPresets"])` + `ctx.effect` 守卫活跃绑定席位/专事的原生 `agentPresets.select`（保留原型参数签名，不破坏 Typert SRC 反射，并随 HMR 卸载还原），以明确中文错误引导至「幕僚管理」。经 `ifc-taint-hardening.spec.ts` 验证。
- 验证：`pnpm check`（5/5 typecheck、0 lint、0 dup、87 文件 704/704 测试、17/17 门禁）、`pnpm probe:gates`（26/26）与 `pnpm e2e`（12/12）全绿；`vendor/dsh/` 零改动。

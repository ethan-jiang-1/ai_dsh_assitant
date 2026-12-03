---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-202：`composer-controls.ts` 模块级 `modelDirectories` 单例在插件卸载 / HMR 重载后不清理，遗留失效句柄

> 严重级别：P2（HMR 生命周期泄漏 / 卸载后误调用已销毁服务）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L17) 将 `modelDirectories` 保存为模块级可变单例，而第 `77-80` 行的 `ctx.inject(['modelDirectories'], scope => ...)` 只在注入回调中赋值，未在 `scope.effect` 返回清理函数。插件卸载或 HMR 重载进入新实例（未提供或尚未注册 `modelDirectories`）时，点击深度开关仍会调用上一代已销毁实例的 `directory.select`。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro-2.spec.ts`（`Repro 9`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro-2.spec.ts
```

先挂载带 `modelDirectories` 的第 1 代插件再彻底 `dispose()`，随后在不注册 `modelDirectories` 的第 2 代插件下点击 `[data-testid="dsha-input-depth-deep"]`，观察已销毁的第 1 代 `deadDirectory.select` 被调用（`selections.length === 1`）。

## 根因（读码确认）

[`composer-controls.ts`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L17) 与 [`77-80`](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts#L77-L80) 仅单向赋值 `modelDirectories = service`，缺少 `scope.effect(() => () => { if (modelDirectories === service) modelDirectories = undefined })` 注销逻辑。

## 复现

1. 挂载含 `modelDirectories` 服务的客户端插件实例并调用 `dispose()`。
2. 在无 `modelDirectories` 的新实例下点击输入框「深想」按钮，观察其仍调用旧实例已被卸载服务的 `select()`。

## 修复方案（候选，未选定）

- **方案 A（在 `registerComposerControls` 内登记 `scope.effect` 清理回调）**：
  - 卸载时仅当 `modelDirectories === service` 时将其重置为 `undefined`。
  - **代价**：最小改动，立即消除 HMR 残留。
- **方案 B（取消模块级全局变量，将 `modelDirectories` 引用挂载在每个插件实例的局部上下文中传入）**：
  - **代价**：彻底根除跨实例状态污染，便于并行挂载多个独立测试上下文。

## 修好定义

1. 插件停用或重载后模块级 `modelDirectories` 清除，不再持有已销毁服务实例；
2. 二次挂载重新绑定新实例工作正常。

## 验收证据

- [composer-controls.ts](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts): 通过 `scope.effect`（兜底 `ctx.effect`）在清理阶段归零 `modelDirectories`。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增 BUG-202 scope 销毁清理与 `syncDepthToNative` 验证。

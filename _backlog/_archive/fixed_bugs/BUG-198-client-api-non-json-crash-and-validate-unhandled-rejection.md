---
status: 已修
severity: P2
opened: 2026-12-03
---

# BUG-198：`callJson()` / `deskOp()` 遇到非 JSON 错误响应（如 502 HTML）抛 `SyntaxError`，且「校验」按钮存在未处理 Promise 拒绝

> 严重级别：P2（错误处理崩溃与界面静默失败）｜发现：2026-12-03（Charter c4 探索测试实测复现）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `spec`/`e2e`/`checks` 回归 + `pnpm check` + 实机浏览器验证｜去向：none
> 可关闭：是

[`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L21-L26) 的 `callJson` 与 [`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L66-L73) 的 `deskOp` 直接调用 `await res.json()`，当反向代理或服务端异常返回 HTML / 纯文本错误页（如 `502 Bad Gateway`）时抛出 `SyntaxError: Unexpected token '<'` 而掩盖真实 HTTP 状态码；此外 `cabinet-panel.ts:201` 的「校验」按钮调用 `void store.deskOp(...).then(...)` 未挂 `.catch(...)`，异常时直接触发未处理 Promise 拒绝且面板无提示。

## 现象与现场证据

2026-12-03 实跑 `runtime/tmp/explore-c4/c4-repro.spec.ts`（`Repro 1`）及 `runtime/tmp/explore-c4/c4-repro-2.spec.ts`（`Repro 10`）：

```sh
pnpm exec vitest run --config runtime/tmp/explore-c4/vitest.config.ts runtime/tmp/explore-c4/c4-repro.spec.ts runtime/tmp/explore-c4/c4-repro-2.spec.ts
```

502 HTML 响应下 `store.refresh()` 与 `deskOp` 均抛出 `SyntaxError` 而非 `HTTP 502`，且点击工作台「校验」按钮时触发 `unhandledRejection`、`dsha-cab-notice` 为 `null`。

## 根因（读码确认）

1. [`api.ts`](../../../packages/dsh-smart-assistant/src/client/api.ts#L23) 与 [`67`](../../../packages/dsh-smart-assistant/src/client/api.ts#L67) 无条件调用 `await res.json()`，未先读取 `res.text()` 或保护 `JSON.parse`。
2. `cabinet-panel.ts:201` 点击「校验」时使用 `.then(...)` 却未补 `.catch(...)`。

## 复现

1. Mock `fetch` 对 `api/cabinet.state` 或 `api/cabinet.desk` 返回状态 `502` 且 body 为 `<html><body>502 Bad Gateway</body></html>`。
2. 调用 `store.refresh()` 或在 Cabinet 面板点击工作台「校验」按钮 → 抛出 `SyntaxError` 并产生 `unhandledRejection`，面板无错误提示。

## 修复方案（候选，未选定）

- **方案 A（先读 `res.text()` 尝试 `JSON.parse` 并在「校验」按钮补 `.catch()`）**：
  - 在 `callJson` 与 `deskOp` 中先读取 `const raw = await res.text()`，尝试 `JSON.parse(raw)`；若解析失败且 `!res.ok`（或直接抛出/返回 `HTTP ${res.status}` 摘要），在 `cabinet-panel.ts:201` 加 `.catch(e => setNotice(...))`。
  - **代价**：零额外依赖，同时兼容空 body 与非 JSON 代理错误页。
- **方案 B（先检查 `content-type` 再调 `res.json()`）**：
  - **代价**：若服务端错标 `content-type: application/json` 但返回空 body 仍会抛 `SyntaxError`，不如方案 A 稳健。

## 修好定义

1. HTTP 502/HTML 响应抛出可读 `HTTP <status>` 并清零 `relocate` 状态；
2. 「校验」按钮异常捕获并渲染可读错误通知。

## 验收证据

- [api.ts](../../../packages/dsh-smart-assistant/src/client/api.ts) · [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts): 抽出 `readJsonPayload` 并在 Validate 按钮 `.then(..., onErr)` 捕获异常。
- [companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts): 新增 HTML 502 错误处理回归用例。

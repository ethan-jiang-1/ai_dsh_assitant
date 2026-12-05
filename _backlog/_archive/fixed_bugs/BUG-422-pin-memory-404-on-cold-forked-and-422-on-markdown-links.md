---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-422：对话句尾「记住这条」在冷/已归档/分支前回复上误报 404，且含 Markdown 链接的外联会话回复直接报 422 英文生错

> 严重级别：P1（核心一键记忆动作在两类极其常见的高频回复上直接失败并弹出误导性提示或原始英文报错，用户无法收藏助手结论）｜发现：2026-12-05（读码确认）｜状态：已修（归档）｜审查：agent — `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC） + `pnpm probe:gates`（15/15） + `pnpm cdp:journeys`（8/8） + `pnpm walk:dirty`（全绿） + live CDP 实机探针全绿｜去向：none
> 可关闭：是

## 现象与现场证据
- **失败场景 A（冷会话 / 已归档会话 / Fork 前消息误报「没有可摘录正文」）**：
  - 用户打开刚重启尚未热加载进 `ctx.agents` 的历史会话、已归档事项，或分支会话（Fork）中分叉前的任意一条可见助手回复，点击句尾 **`记住这条`**。
  - 后端返回 `404 Assistant message not found`，前端将其无差别映射为 **`当前回复没有可摘录的正文要点。`**——用户眼睁睁看着一整段助手文字却被告知「没有正文」。
- **失败场景 B（带外部来源的回复中只要含一个 Markdown 链接就报 422 英文生错）**：
  - 任何曾接收过外联调研结果（持久化 `web-tainted` 污点）的客厅或事项会话中，助手回复常带引用链接如 `[财报原文](https://example.com/report)`。
  - 用户点击 **`记住这条`** 后，界面弹出原始英文报错 Toast：**`Untrusted context memory proposals may not embed raw URLs.`**（HTTP 422），完全无法记住。

## 根因（读码确认）
- [`packages/dsh-smart-assistant/src/host/cabinet-routes.ts`](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts) 第 1358–1394 行：
  - 第 1358–1359 行仅查内存中的 `ctx.get('agents')?.list?.()` 且只读 `agent.session.ownEvents()`，既不按需解析冷/已归档会话日志，也不包含 Fork 继承的祖先事件。
  - 第 1383–1388 行的 `cleaned` 仅清掉了代码块与 `#>*`_` 符号，**完整保留了 Markdown 链接的 `(https://...)` 原始 URL**，随后直接传给 `normalizeMemoryBullet(truncated, { untrustedContext: true })`（[`packages/cabinet-core/src/brain/proposals.ts`](../../../packages/cabinet-core/src/brain/proposals.ts) 第 53、69–71 行），被其中的 URL 正则当场以 422 拒收。
- [`packages/dsh-smart-assistant/src/client/assistant-actions.ts`](../../../packages/dsh-smart-assistant/src/client/assistant-actions.ts) 第 23 行把所有 `404` 统一翻译成「当前回复没有可摘录的正文要点」。

## 复现
1. **场景 A**：对已有回复的会话执行 Fork（或重启后打开未发过新消息的历史/已归档会话），在可见助手消息下方点击 `记住这条` → 报错「当前回复没有可摘录的正文要点。」。
2. **场景 B**：在带 `web-tainted` 标记的会话中，对任意包含 `[文字](https://...)` 链接的助手回复点击 `记住这条` → 弹出 422 原始英文报错 `Untrusted context memory proposals may not embed raw URLs.`。

## 修复方案（候选，未选定）
- 方案 A（读全谱系会话事件 + 摘录前将 Markdown 链接降为纯文字并剥离外联裸 URL）：在 `handlePinMemory` 中通过 `sessionController` / 只读会话存储读取完整谱系事件（覆盖冷会话、已归档与 Fork 祖先）；在 `cleaned` 中先把 `[label](url)` 转为 `label`（对齐 `session-views.ts:33` 的 `cleanPreview`），当 `untrustedContext === true` 时再安全剥离残余裸 URL 后送入 `normalizeMemoryBullet`，且 404 细分错误码。代价：既守住不可信记忆禁带外链的安全边界，又保留了人类可读结论。
- 方案 B（保留宿主校验并在前端区分错误码与提示）：仅把 422 翻译为中文并引导手工去掉链接。代价：用户仍无法一键记住含来源链接的调研结论，体验远不如方案 A。

## 修好定义

- handlePinMemory 通过 sessionQuery.observeSession / snapshotEvents 读取冷或归档会话历史文本，并将 Markdown 链接替换为仅标签文本、去除裸 URL 后摘录记忆要点，失败按结构化 errorCode 返回清晰中文提示。

## 验收证据

- 收口归档卡片：[261205-bugs-395-424-systemic-remediation.md](../settled_issues/261205-bugs-395-424-systemic-remediation.md)（Slice 3 · Wave 3）
- 关联验证套件：[cabinet-routes.spec.ts](../../../tests/host/cabinet-routes.spec.ts)、[companion-and-provenance.spec.ts](../../../tests/client/companion-and-provenance.spec.ts)
- 验证结果：全仓 `pnpm check`（409/409 测试 + 17/17 门禁，Gate 7b 客户端 2671/3000 LOC）、`pnpm probe:gates`（15/15）、`pnpm cdp:journeys`（8/8）、`pnpm walk:dirty`（4 视口全绿）与 fresh dev 实例实机 CDP 复测全部通过；`pnpm verify-notes-archive` 封条校验通过。

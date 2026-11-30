---
status: 已修
severity: P1
opened: 2026-11-30
---

# BUG-094 · `pnpm cdp:journeys` J1 在客户端重构后超时——冻结旅程与当前 UI 漂移

> 发现：2026-11-30 ｜ 状态：已修 ｜ 严重级：P1 ｜ 审查：agent（`pnpm cdp:journeys` 连跑两次 5/5 全绿，负控见红） ｜ 去向：none ｜ 可关闭：是 ｜ 结案：2026-11-30

**症状：** `pnpm cdp:journeys` 在 J1 失败：

```
webui-frozen-journeys: FAIL — Error: CDP timeout waiting for "J1 Matter turn card button" after 20000ms
```

DOM 诊断显示页面正常（hero、`dsha-composer-controls`、`dsha-input-depth-*` 均在，`hasComposer: true`），但保留的探针 home（`runtime/tmp/cdp-frozen/home-IjPCAC`）里**主会话只有 `session/title` 事件**——没有 `user/message`、没有 `turn/start`，说明 `submitComposerPrompt()` 的提交从未触达模型，旅程停在等卡片那一步。

**当前判断（假设，待确认根因）：** 旅程写于 `8b13dc9`（`feat(te-s3)`），其后 `9a07e21`（`refactor(client,ci): deduplicate client UI primitives (-226 LOC)`）改动了客户端原语。`submitComposerPrompt()` 依赖「点 `button[aria-label="发送消息"|"Send message"…]`，否则派发 Enter」这条提交路径；重构很可能改变了发送按钮的 aria-label、禁用条件，或 contenteditable 的受控更新方式（`Input.insertText` 后 React 未收到变更 → 输入为空 → 发送被禁用）。

**已排除：**
- 非环境问题：Chrome 可启动、页面可加载、`consoleProblems` 未报错即超时。
- 非本轮 TL-S1..S9 引入：本分支未改 `packages/dsh-smart-assistant/src/client/**` 与 `probes/cdp/**`（`git diff --stat d87db1f..HEAD -- …` 为空）；次要证据是本轮只删了两处服务端 `export default`。
- 非探针脚手架自身崩溃：`frozen-journeys-core.mjs` 的 CDP 连接、等待与诊断都正常输出了 DOM 快照。

## 根因（已确认）

**不是客户端回归，是探针提交助手的单发时序假设。** 在 `submitComposerPrompt()` 内加诊断后，两次运行给出互斥的两种失败形态：

- 运行 A：`insertText` 落进 DOM（`innerText` 正确），但发送按钮 `aria-label="发送消息"` **已存在且 `disabled:false`**，点击后仍无 `user/message`；
- 运行 B：`activeIsEl:false` + `innerText:""` + 发送按钮 `disabled:true`——焦点在视图切换中丢失，文字根本没落。

即：原生 composer 是 Lexical contenteditable，编辑器 state 与发送按钮的可用性依赖视图切换完成；旧助手「一次点击 → 一次 insertText → 一次点击/Enter」把这两步当成了同步瞬时完成，任何一次竞态都会静默 no-op，然后旅程在原地等 20s 的卡片。`9a07e21` 的客户端重构改变了视图切换时序，把这处既有的隐性竞态暴露出来。

## 修法

`probes/cdp/frozen-journeys-core.mjs` 的 `submitComposerPrompt()` 改为**可验证的重试循环**（8s 预算）：

1. 真实指针点击 + DOM `focus()` 兜底，并核对 `document.activeElement`；
2. 先 `selectAll`/`delete` 清残留，再 `Input.insertText`；**验证 `innerText` 真的包含目标文本**，否则回退 `document.execCommand('insertText')`；
3. 只在发送按钮 `!disabled` 时点击，否则退回 Enter；
4. **验证 composer 已释放草稿**（文本消失）才算提交成功，否则整轮重试；
5. 预算耗尽则抛 `composer submit never took … (last state …)`——大声失败，而不是让旅程空等。

## 修好定义

`pnpm cdp:journeys` 的 J1–J5 连续两次全绿（`consoleProblems=0`、`exceptions=0`、`assistantCalls=4`、`activeSessions=3`），且提交助手在无法提交时投递明确错误而非超时。**实测**：连跑两次全绿；负控把重试预算置空 → `FAIL — composer submit never took …`。

## 后续

CI 的观察性 gate 随本卡关闭翻成阻塞（`continue-on-error` 移除），见 `.github/workflows/ci.yml`。

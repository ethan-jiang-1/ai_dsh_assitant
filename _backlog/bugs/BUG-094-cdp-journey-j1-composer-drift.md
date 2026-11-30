---
status: 排查中
severity: P1
opened: 2026-11-30
---

# BUG-094 · `pnpm cdp:journeys` J1 在客户端重构后超时——冻结旅程与当前 UI 漂移

> 发现：2026-11-30 ｜ 状态：排查中 ｜ 严重级：P1 ｜ 可关闭：否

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

**下一步：** 抓一次带 `--keep-tmp` 的运行，在 `submitComposerPrompt` 后立即 dump `document.querySelector('[data-composer-input]').innerText` 与发送按钮的 `aria-label`/`disabled`，确认是「输入未落」还是「按钮选择器漂移」；随后二选一：修旅程的提交助手，或修客户端槽位使受控输入接受 `insertText`。修好后把 J1–J5 全绿作为 `## 修好定义`。

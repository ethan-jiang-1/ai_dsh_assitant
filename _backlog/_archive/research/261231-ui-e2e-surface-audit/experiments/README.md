# 二轮修复信心实验（2026-12-31）

这些脚本只读地驱动 `pnpm e2e:ui --fresh` 起的隔离 Web，不改源码。运行方式（在仓根）：

```sh
URL='<e2e:ui 输出的隔离 URL>'
node _backlog/research/261231-ui-e2e-surface-audit/experiments/probe-f3-owner.ts "$URL" \
  > _backlog/research/261231-ui-e2e-surface-audit/experiments/f3-owner-4.log 2>&1
```

| 文件 | 作用 | 主要结果 |
|---|---|---|
| [probe-f3-session.ts](probe-f3-session.ts) → [f3-session-1.log](f3-session-1.log) | 记录 reload 前后 `dsh.sessions.current` 与 surface 序列 | 先恢复专席 `5f85…`，随后变主理人 `e0ca…`；`lobby → specialist → lobby` |
| [probe-f3-stack.ts](probe-f3-stack.ts) → [f3-stack-1.log](f3-stack-1.log) | 包 `Storage.setItem` 与 fetch 记录时序 | 第一次 setItem 来自 DSH `restoreSelection`，第二次经 `Proxy.openSession` |
| [probe-f3-owner.ts](probe-f3-owner.ts) → [f3-owner-3.log](f3-owner-3.log) | 提高 `Error.stackTraceLimit` 抓调用栈 | 命中 `maybeFocusPrimaryOnDay0` 的 450ms 重试 `shouldOpen()` |
| [probe-f3-bundle-line.ts](probe-f3-bundle-line.ts) → [f3-bundle-line-1.log](f3-bundle-line-1.log) | 拉当前 served client bundle 的第 11256 行做映射 | 该行正是 `if (shouldOpen()) ctx.uiWorkspace?.openSession(sid);` |
| [probe-f3-nonblank.ts](probe-f3-nonblank.ts) → [f3-nonblank-1.log](f3-nonblank-1.log) | 对照：给机要秘书发一条消息让 `blank=false` 再 reload | 停在 `specialist`，无切换、无 console error |
| [probe-f2-reopen.ts](probe-f2-reopen.ts) → [f2-reopen-1.log](f2-reopen-1.log) | 校验失败 → 取消 → 再开新增表单 | 旧横幅仍在，且新目录字段被旧 `field=dir` 标成 `aria-invalid=true` |
| [probe-window-globals.ts](probe-window-globals.ts)、[probe-boot-shape.ts](probe-boot-shape.ts) | 找可注入的运行时上下文 | 只有 boot 清单，没有可用 ctx；这条路线放弃，改走 `Storage.setItem` 栈 |

关键截图在上级 [assets/](../assets/)；主报告在 [../261231-ui-e2e-surface-audit.md](../261231-ui-e2e-surface-audit.md)，修复信心结论在 [../261231-ui-e2e-fix-confidence.md](../261231-ui-e2e-fix-confidence.md)。

注意：`probe-f3-nonblank.ts` 往隔离 home 的机要秘书会话发了一条短消息并立即停止生成，使该专席从空白变成非空白；这是为了做对照实验，不是源码或产品数据改动。`probe-f2-reopen.ts` 只填了未保存的草稿，浏览器关闭即丢弃，没有保存席位；重开 e2e home 前可用 `pnpm e2e:clean` 清测试区。

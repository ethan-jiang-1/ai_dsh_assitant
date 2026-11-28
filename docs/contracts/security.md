# 安全与隔离契约（V2 Lite-IFC）

## 一、物理拆散致命三要素

本架构通过工具物理裁剪 + Host 级同步守卫，拆散“**私密数据 + 不可信外部输入 + 外发/Shell 执行**”三要素：

1. **全席硬拒敏感面**：任何席位（及其派生子代理）均硬拒读写 `<dshHome>/.credentials*`、`~/.ssh`、`~/.aws`、`~/.gnupg` 与 `mcp__*` 的 `file://` URL / `mcp__playwright-mcp__browser_run_code_unsafe`。
2. **`cabinet-external` 读围栏**：无 Shell、无跨会话检索；纯同步 `checkHardGuard`（基于会话 `cwd` 缓存 + `realpathSync` 归一）硬拒读 `<dshHome>/sessions/`、`confidential/`、其他幕僚目录及未显式授权外部路径。
3. **`cabinet-sealed` 断网围栏**：无外网工具且默认不挂通用 `tool-bash`（因 DSH 原生 `sandbox-local` 全平台不断网）；算术走本地无网 `cabinet_calc`；仅 Linux/macOS 可选显式内核断网沙箱。
4. **双防线挂载与防误弹窗**：纯同步 `checkHardGuardSync` 同时挂在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard`（不可推翻兜底），确保硬拒动作先于审批卡生效，并沿 `session.header.parentSession` 覆盖子代理。
5. **反投毒与防盲等**：外部内容不自动写长期记忆、记忆冲突冻结进 `shared/conflicts.json` 交人二选一；`cabinet_ask({ wait: true })` 监听 `'session/event'` 遇待决审批或 `ask_user_question` 即刻返回结构化提醒，杜绝死锁。

## 二、4 条 DSH 跨版本护栏 + 防拆会话铁律（Gate 2 硬守）

1. 枚举活跃会话只用 `ctx.agents.list()`，**严禁**调 `agents.roots()`；
2. 冷唤醒走 `sessionController`，**严禁**调 `agents.resume()`；
3. 配置用 Cordis `Schema`，**严禁**调 `settings.register()`；
4. **绝不**向 DSH 会话 JSONL 写入自定义事件；自定义消息源须走 v4 `MessageSourceMap` 声明合并且交叉 `& ContextFormed`。

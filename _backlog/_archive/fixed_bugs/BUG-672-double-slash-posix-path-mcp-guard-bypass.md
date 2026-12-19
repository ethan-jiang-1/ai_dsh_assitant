---
status: 修复就绪
severity: P0
opened: 2026-12-19
source: contract
---

# BUG-672：双斜杠 POSIX 路径（//...）绕过 paths.ts 未命名 MCP 路径提取与 5a–5d 围栏

> 严重级别：P0（任意未命名参数 MCP 工具绕过全套路径安全围栏）｜发现：2026-12-19（Round-1 深度对抗审计）｜状态：已修 ｜ 审查：agent — S1 回归 9/9 绿 · 相关 core/host 12 文件 107/107 绿 · typecheck 5/5 · lint 0 ｜ 去向：none（修复与证据住本卡及新回归测试）

## 抓法

合同定向探索：读码发现 `ABSOLUTE_POSIX_RE` 排除 `//` 开头路径后，用 tsx 临时脚本向未命名参数 MCP 工具传入 `//...` 机密/凭据路径直调 `checkHardGuardSync`，复现放行。

## 现象与现场证据
- 读码检查 [paths.ts](../../packages/dsh-smart-assistant/src/core/ifc/paths.ts#L374-L394)：`ABSOLUTE_POSIX_RE = /^\/(?!\/)/u` 明确排除了所有双斜杠开头字符串。
- 实跑 PoC（`P1_double_slash_ssh`、`P1_double_slash_conf`）：对未命名参数 MCP 工具传入 `//Users/.../.ssh/id_rsa` 与 `//.../shared/confidential/secret.md` 调用 `checkHardGuardSync`，均返回 `undefined`（放行）。

## 根因（读码确认）
- `ABSOLUTE_POSIX_RE` 为排除协议相对 URL（`//host/path`）而排除了所有 `//...` 字符串；但在 POSIX 与 Node `fs` 中 `//...` / `///...` 等价于 `/...`，导致任何使用非白名单参数名（如 `filename`、`target_file`）的 MCP 工具传入 `//...` 时完全跳过 5a–5d 围栏。

## 复现
1. 对策略允许的 MCP 读/写工具传入未命名路径键 `{ filename: "//<dshHome>/cabinet/shared/confidential/secret.md" }`。
2. 调用 `checkHardGuardSync(ctx, toolName, args)`，观察返回 `undefined`。

## 修复方案（候选，未选定）
- 方案 A：区分协议相对 URL（`//<domain-with-dot-or-port>/`）与双斜杠本地路径，在 POSIX 上对非主机形式或任何 `//` 前缀一并抽取并折叠前导斜杠（代价：需避免误伤合法协议相对 URL）。
- 方案 B：在 `checkHardGuardSync` 对非 `remote-route` 工具的字符串参数拒绝 `^/{2,}` 前缀，强制单斜杠绝对路径（代价：极少数合法 UNC/协议相对参数需显式标注 `remote-route`）。

## 修好定义

1. looksLikeLocalPath 把 //... 与 ///...（非协议相对 URI）的 POSIX 绝对路径识别为本地路径，checkHardGuardSync 对 //<dshHome>/.../.ssh/... 与 //.../shared/confidential/... 返回拒绝；
2. 不破坏正常 //host/path 协议相对 URL 与业务字符串；
3. 回归测试覆盖 //、///、/ 三种拼写对同一目标得到同一判定。

## 修复落地（2026-12-20）

- 变更：`src/core/ifc/paths.ts` 的 `ABSOLUTE_POSIX_RE` 改为 `/^\//u`（`//...` / `///...` 与 `/...` 同判——Node fs 在 POSIX 上等价折叠）；unkeyed MCP 的 `//...` 参数重新进入 5a–5d。
- 回归：`tests/core/ifc-round1-s1-path-fences.spec.ts` BUG-672：`looksLikeLocalPath('//etc/passwd') === true`，`mcp__filesystem__read_file` 以 `//.../confidential/secret.md` 被硬拒。

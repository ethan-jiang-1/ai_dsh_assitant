---
status: 排查中
severity: P2
opened: 2026-12-02
---

# BUG-168：`ifc-hooks` 缺少 `prepend` 致守卫与 `WriteApprover` 失去最前端优先级，且 `checkHardGuardSync` 存在 `view-source:file://`、嵌套授权目录与 macOS ENOENT 大小写绕过

> 严重级别：P2（纵深防御优先级违约与边界绕过）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：排查中

[security.md](../../docs/contracts/security.md) §一.1 与 §一.4 承诺 `checkHardGuardSync` 挂在 `'tools/pre-execute'` **最前端**（先于审批卡生效），全席硬拒本地 `file://` 协议与凭据路径，并严格执行只读/读写授权目录。实测发现监听器缺少 `{ prepend: true }` 以及三处路径/URL 判定边角绕过。

## 现象与现场证据

1. 运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-prepend-and-memory-edge.ts`（第 1–2 节）实测：
   - 先注册的 `tools/pre-execute` 监听器抢在 `checkHardGuardSync` 之前返回 `{ kind: 'ask' }`（`earlierPreExecuteAsked: true`）；
   - 先注册的 `approval/request` 监听器（如 HMR 重载后已挂载的 `ui-approval`）抢在 `WriteApprover` 之前弹窗/拒批（`earlierUiApprovalPrompted: true, outcome: rejected`）。
2. 运行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-paths-and-guard.ts`（第 6–8 节）实测：
   - `view-source:file:///etc/passwd` 与 `\0file:///etc/passwd` 传给浏览器/抓取工具均返回 `undefined`（`ALLOWED`）；
   - 嵌套授权目录 `[{ path: '/biz', mode: 'read-write' }, { path: '/biz/ro-sub', mode: 'read' }]` 下，写入 `/biz/ro-sub/file.txt` 返回 `ALLOWED`（绕过只读子目录）；反之父只读子读写则误拒写入；
   - macOS 大小写不敏感文件系统上，目标尚不存在（ENOENT）时写入 `shared/memory.md`、`<dshHome>/.CREDENTIALS.new.json`、`~/.AWS/credentials` 均返回 `ALLOWED`。

## 根因（读码确认）

1. [ifc-hooks.ts:157](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L157) 与 [ifc-hooks.ts:381](../../packages/dsh-smart-assistant/src/host/ifc-hooks.ts#L381)：`ctx.on('tools/pre-execute', ...)` 与 `ctx.on('approval/request', ...)` 均未传 `{ prepend: true }`。
2. [guard.ts:124](../../packages/cabinet-core/src/ifc/guard.ts#L124)：仅检查 `/^\s*file:/iu.test(url)`，未剔除控制字符也未拒绝 `view-source:` 嵌套 `file:`。
3. [guard.ts:217](../../packages/cabinet-core/src/ifc/guard.ts#L217)：`authorizedCanonical.find(...)` 按数组顺序首匹配，未按最长路径前缀匹配。
4. [guard.ts:47, 58, 209](../../packages/cabinet-core/src/ifc/guard.ts#L47-L58) 与 [paths.ts:37-42](../../packages/cabinet-core/src/ifc/paths.ts#L37-L42)：在 `darwin`/`win32` 上对 ENOENT 路径做大小写敏感比较。

## 复现

1. 执行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-prepend-and-memory-edge.ts`，观察第 1、2 节。
2. 执行 `node --import tsx runtime/tmp/explore/e1-ifc-security/probe-paths-and-guard.ts`，观察第 6、7、8 节。

## 修复方案（候选，未选定）

- **方案 A（推荐）**：为 `ifc-hooks.ts:157, 381` 增加 `{ prepend: true }`；`guard.ts:124` 剔除控制字符并改用正向协议白名单（仅允许 `https?://` 与 `about:blank`）；`guard.ts:217` 按 `dir.canonical.length` 降序取最长前缀匹配（同长度优先 `read`）；在 `darwin`/`win32` 平台对 `isInsideDir` 与敏感路径文件名做大小写不敏感归一化。代价：四处均为局部精准修复，零破坏性。
- **方案 B（最小止血）**：仅补 `{ prepend: true }` 与 `view-source:` / 控制字符 URL 拦截，暂缓嵌套目录与 macOS ENOENT 大小写。

---
status: 已修
severity: P2
opened: 2026-12-02
---

# BUG-168：`ifc-hooks` 缺少 `prepend` 致守卫与 `WriteApprover` 失去最前端优先级，且 `checkHardGuardSync` 存在 `view-source:file://`、嵌套授权目录与 macOS ENOENT 大小写绕过

> 严重级别：P2（纵深防御优先级违约与边界绕过）｜发现：2026-12-02（RE-03 探索式测试 E1 实跑探针确认）｜状态：已修（归档）｜审查：agent — 代码 + 回归测试 + `pnpm check` 通过｜去向：none
> 可关闭：是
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

## 修复方案（选定：方案 A，大小写折叠可注入以便测试）

- **方案 A（推荐）**：为 `ifc-hooks.ts:157, 381` 增加 `{ prepend: true }`；`guard.ts:124` 剔除控制字符并改用正向协议白名单（仅允许 `https?://` 与 `about:blank`）；`guard.ts:217` 按 `dir.canonical.length` 降序取最长前缀匹配（同长度优先 `read`）；在 `darwin`/`win32` 平台对 `isInsideDir` 与敏感路径文件名做大小写不敏感归一化。代价：四处均为局部精准修复，零破坏性。
- **方案 B（最小止血）**：仅补 `{ prepend: true }` 与 `view-source:` / 控制字符 URL 拦截，暂缓嵌套目录与 macOS ENOENT 大小写。

## 修好定义

1. `tools/pre-execute`（硬守卫 + Lite-IFC + 写盘额度）与 `approval/request`（`WriteApprover`）以 `{ prepend: true }` 注册：任何**先注册**的竞争监听器（返回 `ask` 的守卫替身、返回 `rejected` 的审批替身）都不能抢在它们之前；HMR 重载后被重挂的监听器同样不会。
2. URL 判定由黑名单改为**正向白名单**：仅 `https?://…`（大小写不敏感）与 `about:blank` 放行；`file:`、`FILE:`、`view-source:file:`、控制字符变形（`\0file:`、`file:///pa\0th`）、`javascript:`、`data:`、`ftp:`、以及「公网前缀 + 空白 + 第二协议」走私一律硬拒；三条式拒绝文案不回显任何控制字符。
3. 嵌套授权目录按**最长前缀**归属，不再按数组顺序首匹配：`[{/biz: read-write}, {/biz/ro-sub: read}]` 下写入 `/biz/ro-sub/file.txt` 被拒、写 `/biz/*.txt` 放行；反向 `[{/biz-ro: read}, {/biz-ro/rw-sub: read-write}]` 下写子目录放行、写父目录被拒；等长冲突取更严的 `read`。外联档（`cabinet-external`）的正向白名单与通用档的只读校验共用同一归属结果。
4. `darwin`/`win32` 上所有路径包含/等值判定与敏感文件名（`.credentials*`）比较**大小写不敏感**，覆盖 ENOENT 目标与已存在路径的大小写变体：`<dshHome>/.CREDENTIALS.new.json`、`~/.AWS/credentials`、`~/.SSH/id_ed25519`、`~/.Netrc`、`shared/Memory.md`、`USER.MD`、`CABINET.YAML` 全部硬拒；大小写敏感卷保持区分（`HardGuardContext.caseInsensitiveFs` 可显式覆盖平台判定，供测试与非折叠卷使用）。
5. 测试：`tests/core/ifc-and-calc.spec.ts` 三条对抗用例（URL 11 型禁用 + 4 型放行、嵌套授权目录双向、ENOENT 大小写折叠与折叠关闭对照）；`tests/host/ifc-taint-hardening.spec.ts` 一条真实 HMR 重载顺序用例；移除 `{ prepend: true }` 时顺序用例转红。

## 验收证据

- 代码：`packages/cabinet-core/src/ifc/guard.ts` 新增 `CASE_FOLDING_PLATFORMS` / `URL_INVISIBLE_CHARS_RE` / `ALLOWED_WEB_URL_RE` / `isAllowedWebUrl` / `matchAuthorizedDir`，`fold`+`inside`+`sameFile` 贯穿凭据、sessions/confidential/advisors、外联白名单、宿主控制面与只读授权目录；`packages/dsh-smart-assistant/src/host/ifc-hooks.ts` 两处 `ctx.on(..., { prepend: true })`（含 BUG-144 祖先污点代码未回退）。
- 单测（真跑）：
  - `node checks/test/run.mjs --lane spec tests/core/ifc-and-calc.spec.ts` → 15 passed（含新增 3 条）。
  - `node checks/test/run.mjs --lane spec tests/host/ifc-taint-hardening.spec.ts` → 3 passed（BUG-144 祖先 grep 污点、BUG-145 持久化两条原样存活 + 新增顺序一条）。
  - `node checks/test/run.mjs --lane spec tests/host/cabinet-composition.spec.ts` → 7 passed（未回归 REAL composition）。
  - 邻近回归面（同轮实跑）：`tests/host/cabinet-host-and-roster.spec.ts` → 19 passed（守卫 waterfall / `WriteApprover` / 审批用例）；`tests/host/real-loop-replay-and-chaos.spec.ts` → 5 passed（真实 AgentLoop 内的硬拒与 IFC 审批）。
- 反假绿对照：临时删除两处 `{ prepend: true }` 后 `tests/host/ifc-taint-hardening.spec.ts` 的「denies and auto-approves below a gate that registered first」转红（`expected 'ask' to be 'deny'`），恢复后转绿；顺序用例先注册竞争门，再由 `hostFiber.dispose()` + 重挂 `cabinet-host` 制造「守卫晚于竞争门注册」的真实 HMR 场景。
- `pnpm typecheck` → exit 0（cabinet-core / dsh-smart-assistant / tests / scripts 四段全绿）。
- **残余风险**：(a) 未跑 `pnpm build`，`packages/dsh-smart-assistant/lib/` 仍是修前产物——按裸包名从 `lib/` 启动的实例在下次构建前看不到 `prepend` 修复（源码级 spec 已覆盖）；(b) 大小写折叠只落在 `guard.ts` 的判定内，`paths.isInsideDir` 的其余调用方（`WriteApproverState` 等）仍逐字比较——硬守卫仍是安全边界，但两处语义不完全同构；(c) 正向白名单会拒绝未来若需要的 `data:`/自定义协议，必须显式列入；(d) 等长授权目录冲突按 `read` 保守处理，可能的极端布局下比用户预期更严。

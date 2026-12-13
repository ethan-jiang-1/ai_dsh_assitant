# 安全与隔离契约（V3 动态 Lite-IFC）

## 一、物理拆散致命三要素

本架构通过工具物理裁剪 + Host 级同步守卫，拆散“**私密数据 + 不可信外部输入 + 外发/Shell 执行**”三要素：

1. **全席硬拒敏感面与 `web_fetch` 双层 SSRF 防护**：任何席位（及其派生子代理）均硬拒读写 `<dshHome>/.credentials*`、`~/.ssh`、`~/.aws`、`~/.gnupg`，URL 采用正向白名单（仅 `https?://` 与 `about:blank`；`file:`、`data:`、`javascript:`、`view-source:` 及控制字符混淆一律拒绝），并硬拒 `mcp__playwright-mcp__browser_run_code_unsafe`。针对 DSH 0.2.2+ `web_fetch`，Layer 1（`src/core` 纯同步，挂入 `'tools/pre-execute'` 与 `ctx.tools.guard`）硬拒内嵌凭据、`localhost`/`*.local`/`*.internal`/`*.home.arpa`/单段主机名以及回环/私网/CGNAT/链路本地与云元数据/多播保留 IPv4、IPv6 与 IPv4-mapped IPv6；Layer 2（宿主异步 `'tools/pre-execute'`，仅在未配置 `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY` 直连时生效）执行 `dns.lookup(..., { all: true })` 拦截 DNS 重绑定至私网地址，兼容代理环境 Fake-IP。
2. **`cabinet-external` 读围栏**：无 Shell、无跨会话检索；纯同步 `checkHardGuardSync`（基于会话 `cwd` 缓存 + `realpathSync` 归一）硬拒读 `<dshHome>/sessions/`、`confidential/`、其他幕僚目录及未显式授权外部路径。
3. **`cabinet-sealed` 断网围栏**：物理零外网工具、零外部 MCP 与零共享 MCP 资源工具（策略、提示段、`tools.restrict` 与 `guard` 四面一致拦截），默认不挂通用 `tool-bash`（因 DSH 原生 `sandbox-local` 全平台不断网）；算术走本地无网 `cabinet_calc`（接入 `checkHardGuardSync` 路径校验与 `shared/knowledge/` 机密集合双拦，且无论成功与失败均按 `filesRead` 传导 `confidentialRead`/`untrustedInput` 并包裹不可信返回）；仅 Linux/macOS 可选显式内核断网沙箱。
4. **双防线挂载与防误弹窗**：纯同步 `checkHardGuardSync` 同时挂在 `'tools/pre-execute'` 最前端与 `ctx.tools.guard`（不可推翻兜底），确保硬拒动作先于审批卡生效，并沿 `session.header.parentSession` 覆盖子代理。
5. **V3 动态 `confidentialRead` Lite-IFC 门控与知识集合分级**：
   - 未触及机密且 `contextFiles` 为空、载荷不含敏感路径/凭据特征的纯公网查询直接放行并落审计 `allowed-clean-query`；
   - **精细密级与可信度**：`shared/knowledge/`、`advisors/<id>/knowledge/`、显式 `knowledge:` 集合与 `authorizedDirs` 均支持声明 `classification: public | internal | confidential` 与 `trust: curated | external-untrusted`（`authorizedDirs` 省略 `classification` 时向下兼容默认按 `confidential` 处理）。读取或通过 `kb_search` 检索 `public` / `internal` 集合**不会**误触发 `confidentialRead`；读取 `confidential` 集合立即置位 `confidentialRead`；读取或检索 `external-untrusted` 集合立即置位 `untrustedInput` 并自动包裹 `<untrusted_external_data>`；`cabinet-external` / `internal` 席在校验期与运行期双重硬拒 `confidential` 集合；所有只读知识库集合均禁止 `write`/`edit` 篡改；
   - 一旦读取 `shared/confidential/`、机密 `authorizedDirs`/知识集合、接收 `cabinet-sealed` 或已染污 `cabinet-general` 专席 `cabinet_ask` 结果、或经 `session_recall` 召回受污染会话，`confidentialRead` 即刻动态置位（新建独立专事亦继承发起会话污点，且带外部 `initialSeat` 的 `cabinet_open_matter` 同受 Lite-IFC 审批门约束），后续向 `cabinet-external` 发简报 **100% 触发原生 SHA-256 审批卡**；
   - 接收 `cabinet-external` 结果、经 `session_recall` 召回含外源污点的会话、或接收已染 `untrustedInput` 专席回传时同步置位 `untrustedInput` 并以 `<untrusted_external_data>` 隔离包装。
6. **反投毒活记忆与异步防循环**：
   - `remember_preference` 按污点分轨：干净轮原子写入 `USER.md`/`shared/MEMORY.md` 并给 1-click 撤回回执；污点轮入 `shared/memory-proposals.json` 轻确认队列（绝不静默改写，亦不丢进不可见草稿箱），硬拒提示注入与不可信 URL；
   - **来源诚实**：只有主人逐字原话才可标 `origin: user-explicit`；主理人引申必须写入 `synthesis` 并在落盘行内显式分离「原话 / 引申」（`model-synthesis`）。同名标题的既有口径与新口径不一致时**不静默覆盖**，改冻结进 `shared/conflicts.json` 交主人在面板二选一；
   - **核验不执行席位代码**：`verify_deliverable` 的 `script` 只能是受限算式（由纯解析器求值，全程无 `eval`/`Function`）或随包脚本文件名（仅校验存在，不执行）；散文与缺文件直接红，绝不把「自报」渲染成「已复核」；
   - **核验可信度分级**：交付目录里的 `verification.json` 是席位自写材料，宿主逐条把声明数字回溯到交付正文（`crossCheckDeclaredNumbers`）：全部对得上才标 `host-recomputed`（界面「已机械复核」），否则标 `seat-declared`（界面「席位自报，未经宿主复算」）并附降级原因；
   - 45s 后台无工具巩固仅提取直接人类原话（`source.kind === 'user'`），冲突冻结进 `shared/conflicts.json` 交人二选一；
   - 异步 `cabinet_ask`（默认 `wait: false`）经 `primaryAgent.followup()`（`派单回传` / `DISPATCH_RESULT_SOURCE_KIND`，历史旧值 `cabinet-dispatch-result`，`form: 'notice'`，绝不用 `inject()`）与 1.5s 合并窗回流，设 `maxConsecutiveWakes = 3` 硬熔断（仅人类发新消息重置）；显式 `wait: true` 仍监听 `approval/asked` 与 `ask_user_question` 杜绝死锁。
7. **Sentinel `ToolPolicy` 与 MCP 四面围堵**：
   - **三源单调合并与通配符红线**：`BUILTIN_TOOL_POLICY_RULES` < 伴生插件 `ctx.cabinetHost.registerToolPolicy(sourceId, rules)` < 用户 `<cabinetHome>/tool-policies.yaml`（`tool-policies.yaml` 由 `checkHardGuardSync` 保护防模型篡改）；`web_search` / `web_fetch` 物理限定 `cabinet-external`，所有非 `deny` 规则禁用 `*`/`mcp_*`/`mcp__*`/`mcp-resource:*`/`web*` 等宽通配符且伴生 `mcp__*` 须具名服务匹配；Shell / Workflow / `working_directory` / `*run_code_unsafe*` 永久锁定 `deny`，所有 `mcp__*` 与 `mcp-resource:*` 自动钳出 `cabinet-sealed`；
   - **动态 `confidentialRead` 外联审批与致命三角硬拒**：持有 `confidentialRead` 时公网/浏览器外联（含浏览器 MCP）同步硬拒，调用已授权伴生 `mcp__*` 或 `MCP_RESOURCE_TOOLS` 必经带载荷 SHA-256 哈希的原生审批（`[confidentialRead · sha256:...]`）；若同时持有 `confidentialRead` 与 `untrustedInput`（致命三角），`checkHardGuardSync` 双防线同步硬拒全部外联；
   - **MCP 四面围堵、事务性降权与 `isError` 污点**：(A) 由 `isToolAllowedInSeatSurface` 统一裁剪准则，对受限档与未知 `mcp__*` 采用**先安装新层再释放旧层**的事务性 `tools.restrict({ allow })`（零 fail-open 空窗；若安装异常则激活 `allow: []` + `restrictionFailed` 同步锁死非宿主工具），并借助 `acquireScope(preset)` + `'agent-preset/selected'` 与 `'tools/change'` 实时刷新预设切换后的可用工具；(B) `system-prompt/assemble` 裁剪未授权 `tool:<name>` / `mcp:<server>` 段并重写或移除 `mcp-resource-servers`；(C) `ctx.tools.guard` 与 `'tools/pre-execute'` 前端每次现取最新 `buildHardGuardContext`（无 `WeakMap` 跨审批 TOCTOU），非浏览器伴生 MCP 豁免 FS 祖先子树误报但保留凭据、`file://` 与 SSRF 拦截；真实分发（通过 `'tools/execute'`，排除 `ToolNotFoundError`/`ABORTED`）即使返回 `isError: true` 仍按策略传导污点；(D) `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` 按 `arguments.server` 校验授权并传导污点，同步对非内置 `DeliverableVerifier` 实施独立 `try/catch` + 5s 超时 fail-closed 隔离。

## 二、5 条 DSH 跨版本护栏 + 防拆会话铁律（Gate 2 硬守）

1. 枚举活跃会话只用 `ctx.agents.list()`，**严禁**调 `agents.roots()`；
2. 冷唤醒走 `sessionController`，**严禁**调 `agents.resume()`；
3. 配置用 Cordis `Schema`，**严禁**调 `settings.register()`；
4. **绝不**直接读写 DSH 会话 JSONL 文件或写入非 `ignorable` 业务事件；只读诊断迹线仅允许经 `@deepseek-ai/dsh-session` 官方 `appendPluginRecord(session, 'plugin:cabinet/...', data)`（`ignorable: true`）追加，自定义消息源须走 v4 `MessageSourceMap` 声明合并且交叉 `& ContextFormed`；
5. function 插件入口只用具名导出 `name` / `inject` / `apply`，**严禁** `export default`（`Loader.unwrapExports` 优先取 `.default`，会绕过 `inject` 声明；DSH postmortem 0001）。

## 三、关键决策与已否决路线（唯一正本在 `notes/`）

- **安全与隔离决策正本**：[Sentinel ToolPolicy、MCP 四面围堵与三类狗粮伴生扩展位](../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md) · [幕僚显性蓝图包、DSH 原生能力裁剪与一等知识库架构](../../notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md) · [升级 DSH 0.2.2 架构边界与分发版本 0.3.0](../../notes/implemented/architecture/2026-12-06-dsh-022-migration-and-boundaries.md) · [动态 `confidentialRead` Lite-IFC 与来源分轨活记忆](../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md) · [单事项污点隔离与受控跨档子代理](../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md) · [原生 `ignorable` 留痕与脱敏日志](../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)
- **已否决禁区（重提前先读重启条件）**：[V1 单主脑 / 外置不可关写工具面 / 自绘外壳](../../notes/rejected/architecture/2026-11-27-v1-pivot.md)

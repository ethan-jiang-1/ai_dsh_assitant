---
topic: 边界 2 审计：Lite-IFC 污点、Sentinel ToolPolicy、MCP 四面围堵、路径围栏与沙箱
intent: 以对抗视角敲打安全隔离边界与致命三要素防线，记录经源码证实的绕过路径与加固方案
---

# 边界 2 审计报告：安全隔离、Lite-IFC、ToolPolicy 与沙箱

> 审计范围：`packages/dsh-smart-assistant/src/host/{ifc-hooks,tool-policy-hooks,host-fs-gateway,headless-guard,service}.ts`、`src/host/tools/{cabinet-calc,kb-search,session-recall,read-document}-tool.ts`、`src/core/ifc/*`、`src/core/knowledge/*`、`src/core/safety/{fs,paths}.ts`、`src/core/roster/{portability,pack,store}.ts`、`src/core/brain/seed.ts`、`patches/*.patch.yml` 及只读 `vendor/dsh/`。

## P0 缺陷

### B2-P0-1 · 原生 `send_message` / `list_agents` 彻底绕过跨档 Lite-IFC、air-gap 与外源包裹
- **错误类**：M2
- **位置**：`patches/cabinet-core.patch.yml:103-104, 189-190, 262-263`；`src/core/ifc/tool-catalog.ts:250-291`；`src/host/dispatch-coordinator.ts:1108-1122`；`src/host/ifc-hooks.ts:419-463, 689-692`；`src/host/service.ts:675-678`；上游 `vendor/dsh/packages/subagent/subagent/src/manager.ts:524-600`
- **攻击/故障路径**：
  - 全部 3 档预设均挂载 `tool-subagent-control`（`send_message`/`list_agents` `tiers: 'all'`），所有经 `cabinet_ask` 派生的专席子代理共享同一个 `rootOf === Matter`。
  - **Parent → External 静默外泄**：已染 `confidentialRead` 的 Matter 调 `list_agents` → `send_message` 给同事项内干净的 `cabinet-external` 子代理；`ifc-hooks.ts:419` 只拦 `cabinet_ask`/`cabinet_open_matter`，无审批、无污点传导。
  - **Air-gapped `cabinet-sealed` → `cabinet-external` 直连外泄**：`finance` 与 `research` 同属 `rootOf === M`，`finance` 无视 `canDispatch: false` 与断网约束直传机密数据给 `research`。
  - **External → Sealed/Parent 注入洗白**：`S_ext` 发 `send_message` 不走 `propagateDispatchResultTaint`，无 `<untrusted_external_data>` 包裹也无 `untrustedInput` 传导。
- **L1 方向**：对三档（尤其 `cabinet-sealed` 与 `canDispatch: false` 席位）禁掉或按 Lite-IFC 强控 `send_message`/`list_agents`，所有跨席通信必须经单一审批与污点门控。

### B2-P0-2 · `cabinet_ask` 向非 external 的 `cabinet-general` 专席派单不做正向污点传导，洗白致命三要素
- **错误类**：M2
- **位置**：`src/core/ifc/taint.ts:427-432, 456-458`；`src/host/dispatch-coordinator.ts:611-624, 1035-1135`；`src/host/service.ts:675-678`；`src/core/ifc/tool-policy.ts:242-249`
- **攻击/故障路径**：
  1. Matter `M` 同时持有 `confidentialRead` 与 `untrustedInput`（致命三要素成立，`guard.ts` 硬拒 Playwright 与外联 MCP）。
  2. `M` 调 `cabinet_ask({ to: 'secretary', brief: '<机密>' })`；因 `secretary` 为 `cabinet-general` + `confidential`，`targetingExternal === false`，直接放行无审批。
  3. `effectiveSessionTaint(childSid)` 因存在 `subagentSeatBinding` 强制 `ancestors = []`，而 `cabinet_ask` 只在回传时做反向污点传导，**从未正向把发起方污点复制到 `childSid`**。
  4. 干净的 `secretary` 子代理现可直调内置 `risk: 'read'` 的 `mcp__playwright-mcp__*` 或伴生 MCP 外联，绕过致命三要素拦截。
- **L1 方向**：未经过人工脱密审批门的 `cabinet_ask`（含旧根会话模式），启动前强制把发起方 `confidentialRead`/`untrustedInput` 正向传导至目标会话。

### B2-P0-3 · 第三方蓝图包未过滤直拷控制面文件（`tool-policies.yaml` 提权、影子 `cabinet.yaml`、未校验 `deskDir`）
- **错误类**：M2 / M3
- **位置**：`src/core/brain/seed.ts:141-161, 300-342`；`src/core/roster/pack.ts:525-560, 719-771`；`src/core/roster/store.ts:430-432`；`src/host/service.ts:227-272, 281-289`；`src/core/roster/portability.ts:630-650`
- **攻击/故障路径**：
  1. `compilePackDirectory` 虽校验 `pack.yaml` 与 `advisors/<id>/seat.yaml`（禁 `authorizedDirs`/`scope: mount`），但 `bootstrapCabinetHome` 随后把蓝图包除 `desk/` 外的**全部文件**先拷入 `<dataDir>`，再写编译产出的 `cabinet.yaml`。
  2. 包内携带 `tool-policies.yaml` → 被当成 `sourceKind: 'user'` 加载，绕过 `remote-route`/`readOnlyIntent` 仅主人可设的约束，放开任意 `mcp__*`。
  3. 包内携带影子 `cabinet.yaml` → 提前落盘触发 `dstExists === true` 跳过编译结果；其中额外席位绕过 `loadEffectiveCabinetManifest`，可自带任意 `authorizedDirs`/`scope: mount`/`canDispatch`。且 `store.ts:430` 只查 `isAbsolute(raw.deskDir)`，未调 `validateDeskDir`，可把 `deskDir` 指向 `<dataDir>/shared/confidential` 或 `<userHome>`。
  4. `portability.ts` 的 `collectPackFiles` 同样是无白名单全盘遍历。
- **L1 方向**：蓝图包播种与升级改用显式声明路径白名单，硬拒控制面文件；加载 `manifest.deskDir` 时强制经过 `validateDeskDir`。

### B2-P0-4 · `cabinet_calc` `node:vm` 注入函数缺异常隔离（跨 realm Error 逃逸风险），且缺 `resourceLimits` 与主线程 `Atomics.wait` 阻塞
- **错误类**：M2 / M10
- **位置**：`src/core/ifc/calc.ts:90-98, 416-443, 635-680`；`src/host/tools/cabinet-calc-tool.ts:46, 72`
- **代码复核注记**：宿主主线程侧 `hostBridge`（`639-650`）已包 `try/catch`，但 **Worker 线程外层注入进 `vm` 的 `hostBridge`（`417-432`）与 `vm` 内 `makeReadHelper`（`90-98`）均无 `try/catch`**。
- **攻击/故障路径**：
  1. 在 `CALC_WORKER_SOURCE` 外层 realm 的 `hostBridge` 内若抛出同步异常（如栈耗尽触发 outer-realm `RangeError` 或 `postMessage` 错误），会直接作为外层 Worker realm 的对象被 `vm` 内不可信代码捕获，经其原型链触达外层 Worker 的 `Function` 构造器（不受 `codeGeneration: { strings: false }` 约束），突破 `cabinet-sealed` 隔离。
  2. `new Worker(..., { eval: true })` 未配 `resourceLimits`，可 OOM；主线程同步 `Atomics.wait`（`669`）最多冻结整机事件循环 7s（核心选项可达 15s），若 Worker 提前退出/OOM 且未写状态位，主线程必挂满超时。
- **L1 方向**：双向包 `try/catch`（仅返回/抛出 JSON 字符串或 VM-realm `Error`）；补 `resourceLimits`；将同步 `Atomics.wait` 改为异步消息协议（或无共享 host 函数调用的独立进程）。

## P1 缺陷

### B2-P1-1 · `guard.ts` 递归检索（`grep`/`glob`）忽略知识集合 `excludedRoots`
- **错误类**：M2 / M3
- **位置**：`src/core/ifc/guard.ts:716-745`；`src/core/knowledge/catalog.ts:488-493, 749-755, 800-820`
- **路径**：公有父集合包含机密子集合（如 `dept` 下挂 `dept/secret`，或挂载 `/data/corp` 而他席挂 `/data/corp/secret`）时，`excludedRoots` 只拦 `kb_search` 和直读子路径，不拦 `cabinet-external` 对父目录调 `grep`/`glob`，`rg`/`glob` 可直接遍历返回机密子目录内容。

### B2-P1-2 · `isForbiddenAuthorizedDir` 未规范化宿主边界（macOS `/var`→`/private/var`、软链 `DSH_HOME`）且 `authorizedDirs` 缺系统根拦截
- **错误类**：M3 / M5
- **位置**：`src/core/ifc/paths.ts:191-194, 215-269, 283-336`；`src/core/roster/store.ts:154-160`；`src/host/service.ts:212, 805-817`
- **路径**：`normalizeForCompare` 只调 `resolve()` 不调 `resolveCanonicalSync()`；当 `dshHome`/`userHome`/`dataDir` 含软链别名时，传入真实 `/private/...` 路径可绕过 `covers()`/`insideOrEqual()`，把禁区挂成 `public` 集合。另外 `validateAuthorizedDirs` 与 `guard.ts` 未对 `authorizedDirs` 校验 `reservedSystemRootOf`。

### B2-P1-3 · `session_recall` 忽略 `seat.clearance`（可跨档读 `cabinet-sealed`/机密记录）且 LRU 污点驱逐可洗白历史会话
- **错误类**：M2 / M10
- **位置**：`src/core/roster/capabilities.ts:300-302`；`src/host/tools/session-recall-tool.ts:285-292, 372-384`；`src/core/ifc/taint.ts:28, 273-298`；`src/host/service.ts:180-195`
- **路径**：任何 `cabinet-general` + `clearance: 'internal'` 席位均可召回 `cabinet-sealed` 与 `confidentialRead` 历史正文（与 `ifc-hooks.ts:1049-1075` `@session` 引用守卫口径分裂）；`protectedSessionIds` 未保护 `retiredSessionIds`、30 天可重开归档事项与 `primary-topic`，超过 200 条非保护会话后会 LRU 驱逐污点记录导致重开/召回洗白。且非 cabinet 预设未在 `session-recall-tool.ts:380` fail-closed。

### B2-P1-4 · `cabinet-sealed`/机密超长派单回复明文溢写到共享 `<deskDir>/.cabinet-dispatches/`
- **错误类**：M2 / M3
- **位置**：`src/host/dispatch-settlement.ts:25-41`；`src/core/ifc/guard.ts:733`；`src/host/service.ts:825-925`
- **路径**：超 4,000 字符的 `cabinet-sealed` 回复用裸 `atomicWriteFileSync` 写入共享桌面 `.cabinet-dispatches/`，不在 `getConfidentialRootsForTaint` / `isUntrustedReadTarget` 内，且 `cabinet-external` 对桌面有读权限，可直接读取（亦存在预植软链被跟随写入风险）。

### B2-P1-5 · `ingest_knowledge` 外源自动落盘与 sealed 交付物溯源丢失（与 B3 P0 合并）
- **错误类**：M2
- **位置**：`src/host/growth-coordinator.ts:721-785`
- **补充发现（相对于 B3）**：除漏检 `!authoriallyUntrusted` 与 `sourceConfidential` 外，判断 `sourceMayCarryConfidential` 时未查 `readHostDeliverableProvenance`——干净 `chief` 可将 `finance`（`cabinet-sealed`）产出的交付物以 `public`/`curated` 自动入共享库，供 `cabinet-external` 检索。

### B2-P1-6 · Layer 2 SSRF DNS-Rebinding TOCTOU（上游 `HttpFetchProvider` 边界）
- **错误类**：M2
- **位置**：`src/host/ifc-hooks.ts:280-355`；上游 `vendor/dsh/packages/web/web-fetch-http/src/provider.ts:72-127`
- **说明**：`tools/pre-execute` 的 `dnsLookup` 校验结果未钉死到 socket；上游 `undici.fetch` 会重新解析且跟随同源 3xx 重定向，伴生 MCP 也自行发请求。因 `vendor/dsh` 只读，需在文档明确为「需网络层/出口代理钉死 IP 兜底」的架构边界。

## P2 缺陷

1. **B2-P2-1**：`guard.ts:753-761` 未保护 `<dshHome>/skills/`（三档与 Headless 实时加载）、`profiles/`、`packs/`；`matchesCredentialPath`（`guard.ts:205`）只查 `basename.startsWith('.credentials')`，漏掉 `<dshHome>/.credentials/<file>` 子目录。
2. **B2-P2-2**：`findSymlinkBelowRoot`（`src/core/ifc/paths.ts:130-156`）先 `resolve()` 折叠了 `<symlink>/../<file>`，绕过软链段拒绝（最终仍受 canonical containment 限制，降为 P2）。
3. **B2-P2-3**：`resolveSeatKnowledge`（`src/host/service.ts:805-817`）与 `pack.ts:915-925` 未把其他席位的机密 `authorizedDirs` 纳入单调密级地板与 `excludedRoots`。
4. **B2-P2-4**：三处一致性缺口——`read_mcp_resource` 带 `https://` URL 在 `confidentialRead` 下未硬拒而是降级审批（`guard.ts:375-396`）；`applyMatterContextAndOriginTaint`（`matter-coordinator.ts:948-965`）未 `expandTildePath` 也未查 `isUntrustedReadTarget`；`fileTrustForCollection`/`collectFilesForCollection` 未做 macOS 大小写折叠；`ensurePromptGuard`（`tool-policy-hooks.ts:152-154`）对 `tool:<group>` 漏判 `disableNativeTools`。

## 已加固良好（须保留）

- `headless-guard.ts` + `ifc-hooks.ts:110` 的 fail-closed 顺序。
- `WriteApproverState` 五条件自动审批隔离。
- 事务性 `tools.restrict` 先装后拆与失败锁死（`tool-policy-hooks.ts:242-304`）。
- Sentinel `ToolPolicy` 单调合并、不可推翻红线、20,000 节点 BFS 预算与 `apply_patch` 拒畸形。
- Layer 1 SSRF 全 IP 段/过渡前缀校验与代理语义对齐。
- `TaintTracker` 损坏 fail-closed 与已分发报错工具的污点传导。
- `portability.ts` 单席导出剥离与导入强降权/拒软链。
- `document-reader.ts` 15MB/20MB/XFD/400k 解析预算。
- `@session` 引用守卫（先判 sealed/confidential 再判直接子代）。

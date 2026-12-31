# `_backlog/_archive/fixed_bugs/`

V2 纪元已修复并完成回归验证的缺陷卡归档索引（`status: 已修`；L0 热窗仅列在盘文件）。

| Bug | 标题与修复关联 | 归档日期 |
|---|---|---|
| [BUG-101](BUG-101-glob-path-plus-slashed-pattern-returns-empty.md) | glob 同时给 path 与含 / pattern 静默返空，修复为 workspace-discovery 技能绕行约定 + persona 探测诚实条款 + triggers 上游反馈 | 2026-11-30 |
| [BUG-129](BUG-129-composer-depth-conflicts-with-native-low-and-dev-jargon.md) | 输入框「快答 / 深想」与原生模型栏「`Low`」脱节打架，且暴露「`工作区内修改`」「`Custom`」「`描述你想要构建的内容`」等开发者文案 | 2026-12-03 |
| [BUG-606](BUG-606-audit-columns-truncate.md) | 审计表固定 126/124/118/112px 列宽把时间、类型、工具静默省略，且无 title 可看全文 | 2026-12-09 |
| [BUG-607](BUG-607-dispatch-running-unknown.md) | queued/running 派发在交接轨显示“状态未知/Unknown”，error 与等待审批同为琥珀色 | 2026-12-09 |
| [BUG-608](BUG-608-routines-false-empty.md) | 流程规则页在 state 未就绪/失败时显示“尚未配置规则”，无加载/错误/重试 | 2026-12-09 |
| [BUG-609](BUG-609-manual-refresh-silent.md) | 进展与成果/记忆与成果的手动刷新仍用 silent refresh，state 失败无提示，旧数据冒充最新 | 2026-12-09 |
| [BUG-610](BUG-610-verify-link-outside-bundle-reported-as-missing.md) | `verify_deliverable` 把「链接跳出 bundle」报成「file does not exist」，现合并说明三种原因并给出跨包引用写法 | 2026-12-09 |
| [BUG-611](BUG-611-verify-arithmetic-mismatch-shows-identical-numbers.md) | 算术门「声明 X 但求得 X」显示精度与判定精度不一致，现回执给全精度值、差值与容差 | 2026-12-09 |
| [BUG-612](BUG-612-write-budget-notice-misleads-never-seat.md) | never 席位写盘额度预警未说明超限只审计不拦截，现预警直说 | 2026-12-09 |
| [BUG-613](BUG-613-consult-subsession-title-leaks-marker.md) | `cabinet_ask` 派出的专席子会话标题泄出 `[[CABINET_CONSULT:…]]` 内部标记，现派单后经 `sessionTitle` 服务命名为「专席 · 任务」 | 2026-12-09 |
| [BUG-614](BUG-614-companion-view-resident-composer.md) | 只读伴随镜头（进展与成果 / TA 记得的）仍挂会话输入座，输入变成看不见的静默死路；现镜头挂载即隐藏原生输入座，改由本页 sticky 页脚提供「回到对话继续」与运行中「停止」 | 2026-12-10 |
| [BUG-615](BUG-615-e2e-j9-citation-highlight-flake.md) | `pnpm e2e` 的 J9 引文高亮间歇 30s 超时：探针用裸 `[data-testid^="dsha-reader-fact-"]` 命中无引文的不可点事实（`<div>`）后空等（现场既无源面板也无错误行，反证 `cabinet.source` 从未发起）；现 J9 只选带引文的 `button` 形态并连跑 3/3 全绿 | 2026-12-10 |
| [BUG-616](BUG-616-ux-walk-dirty-companion-view-footer-and-hidden-composer.md) | `pnpm walk:dirty` 在只读伴生页把 `display:none` 原生 composer 当浮动输入框、并把粘性 `ViewFooter` 中途遮挡误判为不可达；现净空探针只认可见输入框，几何不变量只在容器仍可滚动时把可见底栏当滚动地板（walk 6→0） | 2026-12-11 |
| [BUG-617](BUG-617-e2e-with-key-workflow-permanently-red.md) | `E2E (with-key)` 28/28 每次提交必红却无密钥；触发面收窄为 `schedule` + `workflow_dispatch`，保留 preflight fail-loud 与双工作流触发面守卫（`ecaa663` 推送 0 条 E2E 误触发） | 2026-12-13 |
| [BUG-618](BUG-618-ci-has-no-environment-precondition-assertion.md) | 洁净环境与缓存命中前缺少完整前置判定；收束至单源 `vendor-artifacts.ts`（含 `types`、多条件 `exports`、`web-dist`、`deps` 与 Linux `--host-addon-only` `node-api` 收窄），`check-vendor-ready`/`prepare.sh`/`ci.yml`/`e2e.yml` 共用并在 Ubuntu run `49059694994` 实测 `ok 1454 declared vendored entries present on linux-x64` | 2026-12-13 |
| [BUG-619](BUG-619-ci-rebuilds-vendor-artifacts-every-run.md) | CI 每轮从零构建 `vendor/dsh` 产物（4m43s / 43%）；落地内容寻址印记 `vendor-stamp.ts`、去 `UPSTREAM.md` mtime 依赖与精确按钉位 `actions/cache@v4`（无 `restore-keys`，覆含 `vendor/*/lib` + 双 lockfile），Ubuntu run `49059694994` attempt 2 `Restore` `1s` + `Prepare` `10s`，总作业从 `10m58s` 降至 `4m53s`（`-55.5%`） | 2026-12-13 |
| [BUG-620](BUG-620-lethal-trifecta-confidential-exfil-bypass.md) | `web_search`/`web_fetch` 回收仅 `cabinet-external`；`confidentialRead` 对公网/浏览器同步硬拒、对伴生外联 MCP/`MCP_RESOURCE_TOOLS` 走 SHA-256 强制原生审批；`confidentialRead && untrustedInput` 致命三角在双防线 `checkHardGuardSync` 同步硬拒所有外联（且移除 TOCTOU 缓存） | 2026-12-13 |
| [BUG-621](BUG-621-tool-policy-broad-wildcard-bypass.md) | 在 `validateToolPolicyRuleInput` 与 `compileToolPolicySnapshot` 双层拒绝 `*`/`mcp_*`/`mcp__*`/`mcp-resource:*`/`web*` 等非 `deny` 宽通配符，伴生 `mcp__*` 须具名服务匹配；保留 `*run_code_unsafe*` 等 `deny` 红线规则并更新 Schema 描述 | 2026-12-13 |
| [BUG-622](BUG-622-cabinet-calc-taint-laundering-and-kb-leak.md) | `runOfflineCalc` 接入 `checkPath` 硬守卫与 `shared/knowledge/` 机密集合拦截；`cabinet_calc` 按实时 `seat` 传 `checkHardGuardSync`、无论 `res.ok` 真假均回溯 `filesRead` 传导 `confidentialRead`/`untrustedInput` 污点并以不可信包裹输出 | 2026-12-13 |
| [BUG-623](BUG-623-verify-tool-stale-closure-revocation-and-switch.md) | `verify-tool.ts` 与 `dispatch-coordinator.ts` 改为在每次 `execute` 动态解析实时 `seat`/`cwd`；`cabinet_calc`/`session_recall` 拆为独立 disposer 并监听 `onSessionBindingChange` 与 `agent-preset/selected` 热插拔（兼执行期二次门禁） | 2026-12-13 |
| [BUG-624](BUG-624-preset-switch-stale-agent-preset-tools.md) | `tool-policy-hooks.ts` 以 `presetToolsByPreset` + `acquireScope(preset)` 与 `restrictableNativeToolsForPreset` 同步刷新预设切换工具集，叠加 `agent-preset/selected` 监听解决空白会话原地切档丢工具问题 | 2026-12-13 |
| [BUG-625](BUG-625-tools-restrict-throw-fail-open-window.md) | `tool-policy-hooks.ts` 事务化 `tools.restrict({ allow })`（先叠加新限制层再释放旧层，零 fail-open 空窗）；异常时降级 `allow: []` + `restrictionFailed` 在 `checkHardGuardSync` 同步锁死非宿主工具直至恢复 | 2026-12-13 |
| [BUG-626](BUG-626-sealed-offline-mcp-cross-surface-contradiction.md) | 确定 `cabinet-sealed` 物理零 MCP 策略口径：`tool-policy.ts`、`guard.ts` 与 `tool-policy-hooks.ts` 四面统一对 `cabinet-sealed` 拒绝全部 `mcp__*` 与 `MCP_RESOURCE_TOOLS` | 2026-12-13 |
| [BUG-627](BUG-627-guard-false-positive-on-companion-mcp-args.md) | `guard.ts` 细化 Step 4 URL 与 Step 5 路径分流，对非浏览器伴生 MCP 保留凭据/波浪号、`file://` 等伪协议与 SSRF 拦截，豁免 desk/RO/ext 本地 FS 子树参数误报 | 2026-12-13 |
| [BUG-628](BUG-628-prompt-guard-strips-mcp-resource-sections.md) | `tool-policy.ts` 提取统一谓词 `isToolAllowedInSeatSurface` 供 `tool-policy-hooks.ts` 面 A（`tools.restrict`）与面 B（`system-prompt/assemble` `tool:<name>`）共用，修复获批 `MCP_RESOURCE_TOOLS` 提示段被误删 | 2026-12-13 |
| [BUG-629](BUG-629-untrusted-mcp-error-payload-skips-taint.md) | `ifc-hooks.ts` 通过 `dispatchedExecs` WeakSet 识别真实经过 `tools/execute` 分发（排除 `ToolNotFoundError`/`ABORTED`）的 `result.isError: true` 返回，同步传导 `untrustedInput`/`readsConfidential` 污点 | 2026-12-13 |
| [BUG-630](BUG-630-validate-ignores-tool-policies-and-stale-instance.md) | `inspectCabinetWorkspace`（`home` 模式）补全 `loadHomeToolPolicies` 校验，且 `tools/dev/instance.ts` 将 `<home>/cabinet/tool-policies.yaml` 纳入热复用制品 mtime 跟踪（不盯可变 `cabinet.yaml`） | 2026-12-13 |
| [BUG-631](BUG-631-unscoped-companion-activepack-silently-falls-back.md) | `resolveBlueprintPackLocation` 在本地路径缺失后回退解析未加作用域 npm 伴生包名，并在 `/cabinet-diagnostics status` 显式展示已注册 `packSources`、`deliverableVerifiers` 与伴生 `ToolPolicy` | 2026-12-13 |
| [BUG-632](BUG-632-import-seat-wipes-primary-seat-routines.md) | `portability.ts` 的 `importSeatPackage` 自动回连主席时改调共享 `writeSeatYaml(dataDir, updatedPrimary)`，完整保留主席位 `seat.yaml` 内嵌 `routines` | 2026-12-13 |
| [BUG-633](BUG-633-seat-yaml-symlink-escape-escalates-tier.md) | `loadEffectiveCabinetManifest`、`writeSeatYaml` 与 `<dshHome>/packs/<id>` 全面接入 `SafeBoundaryFs` 与 `lstatSync` 符号链接拦截，fail-closed 阻断越界软链提权 | 2026-12-13 |
| [BUG-634](BUG-634-deliverable-verifier-throw-crashes-verify-tool.md) | `verify-tool.ts` 对所有非内置 `DeliverableVerifier`（`match` 与 `verify`）加独立 `try/catch` + 5s 超时隔离，异常或超时按 fail-closed 记入阻塞性 `issues` 并阻断误发绿标 | 2026-12-13 |
| [BUG-635](BUG-635-bootstrap-second-pack-corrupts-pack-lock.md) | `bootstrapCabinetHome` 检测到 `<cabinetHome>` 已由不同 `packId` 初始化时完全跳过播种、绝不改写 `.pack-lock.json` 并返回明确 `warning`（由宿主记录 warn 日志） | 2026-12-13 |
| [BUG-636](BUG-636-power-user-preset-picker-silent-revert.md) | `roster-bridge.ts` 经 `ctx.inject(['agentPresets'])` + `ctx.effect` 守卫已绑定活跃席位/专事的原生 `agentPresets.select`（保留原型反射签名并随 HMR 还原），以明确中文提示引导至「幕僚管理」 | 2026-12-13 |
| [BUG-637](BUG-637-mcp-non-browser-path-fence-bypass.md) | 移除 `!isBrowserMcp` 一刀切跳过；`ToolPolicyRuleInput` 增单调可选 `pathSemantics`（默认 `'local-fs'`），非浏览器 MCP 全量执行 5a/5a-2 控制面硬拒、`isMcpMutatingToolName` 写语义拦截与 5c/5d 围栏 | 2026-12-13 |
| [BUG-638](BUG-638-mcp-fetch-chrome-exfil-and-url-bypass.md) | 扩充 `isBrowserMcpTool`/`isBrowserOrWebTool` 匹配规则并支持 `channelKind`；`confidentialRead` 同步硬拒扩展网页/浏览器与带 `http(s)://` URL 的 `mcp__*` 工具，Layer 2 DNS SSRF 同步覆盖 | 2026-12-13 |
| [BUG-639](BUG-639-knowledge-seat-topics-shared-id-leak.md) | `catalog.ts` 改为 `${seat.id}-topics`；`index-engine.ts` SQLite Schema 升至 v3（记录 `root_path`、`doc_key` 含根哈希、双向校验 `(collection_id, root_path)` 与 `abs_path`），彻底消除跨席命中泄漏 | 2026-12-13 |
| [BUG-640](BUG-640-ingest-knowledge-confidential-to-external.md) | `confidentialRead` 模型工具 `ingest_knowledge` 指向 `cabinet-external` 同步 403 硬拒；向非机密共享/`internal`/他席写入或 `cabinet-sealed` 交付物强制 `pending` + `confidentialContext: true` 且须记忆中心复核 | 2026-12-13 |
| [BUG-641](BUG-641-calc-checkpath-broken-when-read-disabled.md) | `HardGuardContext` 新增 `ignoreToolDenyList?: boolean` 供 `cabinet_calc` `checkPath` 独立过路径密级与凭据围栏，不再被 `disableNativeTools: ['read']` 误杀 | 2026-12-13 |
| [BUG-642](BUG-642-agentpresets-guard-skips-topic-and-subagent.md) | `roster-bridge.ts` `agentPresets.select` 守卫基于 `classifySessionRole` 与 `resolveEffectiveSeat` 扩展拦截 `primary-topic` 会话与宿主绑定的专席子代理，仅放行 `ephemeral` 与同预设同步 | 2026-12-13 |
| [BUG-643](BUG-643-xlsx-cell-column-rangeerror-dos.md) | `document-reader.ts` 为 `.xlsx` 解析引入 OOXML XFD 上限（`16_383`）与稀疏 `Map` / `MAX_XLSX_COL_GAP = 64` 组装及异常兜底，阻断 `RangeError` DoS 与索引清空 | 2026-12-13 |
| [BUG-644](BUG-644-sleep-synthesis-taint-and-confidential-leak.md) | 休眠综合仅消费 `status === 'applied'` 记忆、保留 `untrustedContext`/`confidentialContext` 并禁涉密晋升进共享，跨席口径对齐双重排除 `cabinet-sealed`/`confidential` 席位且跳过非用户发言 | 2026-12-13 |
| [BUG-645](BUG-645-knowledge-ingest-trust-laundering.md) | `taint.untrustedInput` 入库默认标记 `external-untrusted`，`ingestFileIntoKnowledgeDir` 对既有单/多集合 `index.yaml` 实施 `classification` 与 `trust` 双单调上升棘轮 | 2026-12-13 |
| [BUG-646](BUG-646-untrusted-remember-replaces-bypasses-conflict.md) | 新增 `findReplacementTargetLine`；外源受污染会话带 `replaces` 调 `remember_preference` 或 HTTP 确认且命中不同既有行时强制冻结进 `conflicts.json`（保留干净会话原地替换） | 2026-12-13 |
| [BUG-647](BUG-647-deliverable-bundle-cache-ignores-host-receipts.md) | `host-fs-gateway.ts` 导出 `getVerificationReceiptsSignature`（epoch+stat），`deliverable-routes.ts` 将其与 `canonical(dataDir)`、`seatsSig` 纳入 `bundleCache` 命中判断消除回执滞后 | 2026-12-13 |
| [BUG-648](BUG-648-desk-relocate-misses-unloaded-active-matters.md) | `seat-lifecycle.ts` `runRelocateDeskDir` 搬家前调用 `reconcileActiveMatters()` 并阻断全部未归档在办专事（含冷态未加载进 `ctx.agents` 的专事） | 2026-12-13 |
| [BUG-649](BUG-649-seat-editor-preset-switch-400-stale-capabilities.md) | `cabinet-panel.tsx` 新增客户端局部 `buildSeatToolsCapabilities` 在切档保存时按目标档物理边界裁剪 `calc`/`sessionRecall`/`disableNativeTools`（零 `src/core` 运行时导入） | 2026-12-13 |
| [BUG-650](BUG-650-growth-skill-frontmatter-and-rule-cap-revert.md) | `mergeSkillFrontmatter` 改用 YAML 结构化合并保留扩展元数据；`GrowthProposalRecord` 补 `appliedBullet`/`previousLine` 且规则应用与撤回统一委托 `applyMemoryBullet`/`revertMemoryBullet` | 2026-12-13 |
| [BUG-651](BUG-651-growth-lifecycle-dismiss-applied-and-scope-override.md) | `resolveProposal` 强制单调状态机守卫（404/409）；HTTP 控制面 `ingest-deliverable`/`ingest-inbox` 传递 `principalInitiated: true`（模型侧非主入口 `scope: 'shared'` 显式 403 不降级） | 2026-12-13 |
| [BUG-652](BUG-652-knowledge-mount-escapes-host-root-fences.md) | `knowledge` 的 `scope: mount` 无敏感根围栏（`~`/`$HOME`/`<dshHome>`/`/etc` 均可挂），外席经 `kb_search`/`read_document` 直读宿主文件；复发 BUG-580 —— 围栏下沉到 `catalog` 接缝（校验期+解析期）+ 蓝图禁 mount + 凭据段兜底 + topics 符号链接拒绝 | 2026-12-14 |
| [BUG-653](BUG-653-mcp-web-name-classification-false-positives.md) | MCP 名称关键词分类过宽（`*_search_*` 业务 MCP 被当公网工具，撞 URL 白名单/`confidentialRead` 硬拒；`edge_case_reader` 被当浏览器工具）；收口为 `classifyMcpToolName` 服务段优先 + 动作整词白名单 | 2026-12-14 |
| [BUG-654](BUG-654-companion-declared-remote-route-bypasses-fs-fences.md) | 伴生插件自行声明 `pathSemantics: 'remote-route'` 即关闭 5c/5d 全部本地路径围栏；改为只有主人 `tool-policies.yaml` 能放宽，guard 另加 `!isWrite && risk==='read'` 兜底 | 2026-12-14 |
| [BUG-655](BUG-655-mcp-mutating-verb-list-gaps-bypass-write-fences.md) | MCP 写语义动词表缺 `commit/push/run/apply/...`，写能力 MCP 逃过只读席位与写围栏；反转为读动词白名单（未知动词按写），放宽出口为主人层 `readOnlyIntent` 且只对未知动词生效 | 2026-12-14 |
| [BUG-656](BUG-656-xlsx-silent-cell-truncation-and-corrupt-mislabel.md) | 宽表 `.xlsx` 静默截断到 4,096 单元格且列号越界被误报为 ZIP 损坏；上限提到 OOXML 真上限 + 整簿单元格预算，越界单独文案，截断经 `omittedCells`/哨兵自报 | 2026-12-14 |
| [BUG-657](BUG-657-external-deliverable-ingest-curated-trust.md) | `cabinet-external` 席位交付物入库被标 `trust: curated`；信任推导加「作者档位」维度（`deriveIngestTrust`，只能升高） | 2026-12-14 |
| [BUG-658](BUG-658-kb-ingest-readme-filename-collision.md) | 知识入库按原文件名落盘，交付包惯例 `README.md` 导致反复覆盖；改为「内容哈希 + 来源登记表」三态判定（幂等 / 同源替代 / 异源限定名） | 2026-12-14 |
| [BUG-659](BUG-659-preset-switch-clamp-misses-tier-only-disable-native-tools.md) | 档位切换裁剪不完整（客户端手写两份 `*_ONLY_NATIVE_TOOLS` 与服务端 `restrictableNativeToolsForPreset` 漂移，`session_recall` 致切档稳定 400）；改为服务端切档幂等收敛 + 客户端删掉第二份真相 | 2026-12-14 |
| [BUG-660](BUG-660-collection-level-trust-ratchet-degrades-curated-handbook.md) | 单篇外源文档入库把整个集合降级为 `external-untrusted`；改为文档级 `untrustedFiles` 登记，集合保持 `curated` | 2026-12-14 |
| [BUG-661](BUG-661-collections-form-index-ingest-orphan-invisible.md) | `collections:` 形态 `index.yaml` 下入库写集合根成孤儿（`kb_search` 0 命中）；新增 `resolveKnowledgeIngestTarget` 解析容器形态，多集合无根条目时 400 列候选 | 2026-12-14 |
| [BUG-662](BUG-662-memory-panel-dismiss-on-applied-proposal-409.md) | 记忆面板对已生效进修提案的 10 分钟回执窗口不可见（且放宽即会渲染必得 409 的「忽略」）；按 `status` 分支 + 新增可撤回回执区，`knowledge` 种类不给必然 409 的撤回 | 2026-12-14 |
| [BUG-663](BUG-663-mcp-path-fence-arg-key-blindspot.md) | `mcp__*` 路径围栏只认 15 个参数键名 → 改为按参数值识别的 fail-closed 围栏（负向规则对不存在的目标同样生效，正向白名单以存在性为门，业务串不回归） | 2026-12-14 |
| [BUG-664](BUG-664-authorized-dirs-load-seam-no-boundaries.md) | `authorizedDirs` 加载接缝无边界 + 符号链接 laundering → 加载链补 `userHome`/`dshHome`/`dataDir` 边界并 fail-loud，执行点对 canonical 后仍命中禁止根的授权目录直接丢弃 | 2026-12-14 |
| [BUG-665](BUG-665-e2e-j9-citation-source-recurrence.md) | `pnpm e2e` J9 引文源高亮在 BUG-615 选择器修复后仍间歇超时：同目标刷新返回相同内容仍清空刚选中的引文源；Reader 同内容刷新保留选择，J9 显式等待 citing fact 并单次点击（删除静默跳过/250ms 二次补点），组件回归 + 3/3 e2e + `pnpm check` 828/828 | 2026-12-14 |
| [BUG-670](BUG-670-e2e-run-hangs-after-success.md) | `pnpm e2e` 旅程全绿后进程偶发不退出：成功路径补 `registerProbeTeardown`、`SIGTERM` 后 400ms 仍存活则 `SIGKILL`、顶层 finally 后加 unref 的 3s 退出看门狗；修复后连续 2 次自行 exit 0 且 12/12 绿 | 2026-12-17 |
| [BUG-714](BUG-714-seat-rotation-archived-session-cross-seat-memory-leak.md) | 席位轮转旧章被误判 primary-topic，旧席私密对话被巩固进主理人 MEMORY.md | 2026-12-21 |
| [BUG-719](BUG-719-clear-pending-question-resets-archived-window.md) | clearMatterPendingQuestion 不守 archived，重置 updatedAt 续期 30 天窗口 | 2026-12-21 |
| [BUG-726](BUG-726-retired-session-cap-20-leaks-21st-chapter-back-to-topics.md) | retiredSessionIds 只留 20 条 → 第 21 个旧章漏回「分话题」 | 2026-12-21 |
| [BUG-727](BUG-727-cold-topic-archive-skips-consolidation.md) | 冷态（重启后未加载）话题归档不触发记忆巩固 | 2026-12-21 |
| [BUG-728](BUG-728-rearchive-archived-matter-resets-30d-window.md) | 对已归档事项再次 close-and-archive 重置 updatedAt，30 天窗口续期 | 2026-12-21 |
| [BUG-729](BUG-729-rearchive-reconsolidates-same-transcript.md) | archive→unarchive→archive 每次都重新全量巩固同一 transcript | 2026-12-21 |
| [BUG-731](BUG-731-failed-consolidation-still-advances-watermark.md) | 归档巩固失败也推进 lastReflectedCount 并清 idle timer | 2026-12-21 |
| [BUG-730](BUG-730-trim-matter-records-keeps-by-creation-order-drops-newest-archive.md) | trim 按创建序而非 updatedAt → 刚归档的旧事项被裁掉 | 2026-12-21 |
| [BUG-739](BUG-739-is-matter-window-accepts-future-updatedAt.md) | isMatterWithinContinuationWindow 不拒未来 updatedAt | 2026-12-21 |
| [BUG-740](BUG-740-active-matters-over-1000-not-trimmed.md) | activeCount > 1000 时 trimMatterRecords 无上限 | 2026-12-21 |
| [BUG-716](BUG-716-session-recall-external-meta-outside-untrusted-wrapper.md) | session_recall 外源 meta 标题在 `<untrusted_external_data>` 包裹之外 | 2026-12-21 |
| [BUG-717](BUG-717-session-recall-title-meta-newline-forged-hit-line.md) | 元数据标题未转义，换行+引号可伪造第二条命中行 | 2026-12-21 |
| [BUG-718](BUG-718-session-recall-cjk-fallback-48-candidate-cap-drops-sessions.md) | CJK fallback 48 候选硬截断 + 桶优先级，静默丢 otherSessions/旧命中 | 2026-12-21 |
| [BUG-725](BUG-725-recall-fallback-gated-by-any-fts-hit-non-monotonic.md) | 一条无关 FTS 命中就压掉拉丁查询 fallback（召回非单调） | 2026-12-21 |
| [BUG-732](BUG-732-extract-lexical-snippet-lowercase-index-loses-match.md) | extractLexicalSnippet 用 toLowerCase 下标切原串，İ 等展开字符使片段丢命中 | 2026-12-21 |
| [BUG-733](BUG-733-query-has-cjk-range-mismatch-extension-a-zero-hits.md) | queryHasCjk 与 tokenizeLexical 字符域不一致，扩展 A/兼容区查询零命中 | 2026-12-21 |
| [BUG-734](BUG-734-recall-cjk-fallback-scans-48-full-logs-no-signal-cost.md) | 每次不足额 CJK 查询全量 listSessions + 48 次 filterEvents，无 signal | 2026-12-21 |
| [BUG-736](BUG-736-limit-20-off-by-one-after-self-filter.md) | limit=20 时自会话过滤后最多 19 条 | 2026-12-21 |
| [BUG-737](BUG-737-title-only-fallback-snippet-points-to-unrelated-message.md) | 仅标题命中时 snippet/seq 指向无关的最后一条消息 | 2026-12-21 |
| [BUG-715](BUG-715-batch-archive-partial-failure-close-without-undo.md) | 批量归档 close 成功 + archive 失败 → 已 archived 却报失败且不在「撤销全部」 | 2026-12-21 |
| [BUG-723](BUG-723-restore-undo-clears-entire-toast-queue.md) | 点一个 Undo 的 restore 清空整个 Toast 队列，吞掉另一个撤销 | 2026-12-21 |
| [BUG-724](BUG-724-partial-failure-undo-test-never-clicks-undo-false-green.md) | 「partial failure Undo」测试从未点 Undo，把 0 次 reopen 写成期望 | 2026-12-21 |
| [BUG-735](BUG-735-batch-response-order-stale-matters-snapshot.md) | 并行批量归档响应乱序 → 旧 matters 快照覆盖新快照 | 2026-12-21 |
| [BUG-720](BUG-720-board-fold-toggle-during-search-persists-inverted-fold.md) | 搜索中折叠开关是 no-op 却写反 fold，清空后不恢复折叠态 | 2026-12-21 |
| [BUG-721](BUG-721-interrupted-dispatch-shown-as-ready-in-role-projection.md) | interrupted 派单计为待确认告警，角色投影却报 ready | 2026-12-21 |
| [BUG-722](BUG-722-subagent-preview-reregister-misses-dispatch-only-child.md) | preview composer 重注册 key 只看 specialistChildren，dispatch-only 子会话漏掉 | 2026-12-21 |
| [BUG-738](BUG-738-is-session-draggable-fail-open-empty-sessions.md) | sessionsById 为空时 isSessionDraggable fail-open | 2026-12-21 |
| [BUG-741](BUG-741-seat-yaml-overlay-drops-retired-session-ids-restart.md) | seat.yaml 覆盖层丢弃 retiredSessionIds：轮转旧章重启后回落 primary-topic（BUG-714/726 回归） | 2026-12-21 |
| [BUG-742](BUG-742-corrupt-knowledge-index-overwritten-downgrade.md) | 损坏的 index.yaml 被下一次 ingest 静默覆盖并降级：confidential/external-untrusted → internal/curated | 2026-12-21 |
| [BUG-743](BUG-743-mcp-unkeyed-path-fence-depth-4-bypass.md) | MCP 参数值路径围栏在嵌套深度 >4 时静默放弃：`{meta:{x:{y:{z:{w: ~/.ssh/id_rsa}}}}}` 放行 | 2026-12-21 |
| [BUG-744](BUG-744-mcp-url-fence-depth-5-bypass-ssrf.md) | MCP 参数 URL 围栏在嵌套深度 >5 时静默放弃：深层 `http://169.254.169.254/…` 跳过 SSRF 与机密外联检查 | 2026-12-21 |
| [BUG-745](BUG-745-unknown-native-tool-default-allow-sealed.md) | 未列入策略的原生工具默认放行（含 cabinet-sealed）：DSH 升级新增的工具直接穿透物理天花板 | 2026-12-21 |
| [BUG-746](BUG-746-commitments-ledger-missing-write-fence.md) | shared/commitments.md 不在宿主写入围栏：普通席可用 write 直接改写注入全席热记忆的承诺账本 | 2026-12-21 |
| [BUG-747](BUG-747-session-reference-direct-child-skips-clearance.md) | @session 引用：直系子会话在保密级别检查之前直接放行，internal 席可读 confidential 子席原文 | 2026-12-21 |
| [BUG-748](BUG-748-sync-dispatch-error-paths-skip-taint-propagation.md) | 同步专席派单的错误收尾跳过污点传导：confidentialRead/untrustedInput 未置位即结束 | 2026-12-21 |
| [BUG-750](BUG-750-dispatch-coordinator-archived-matter-updatedat-bump.md) | 归档后派单仍回写 updatedAt：`dispatch-coordinator.ts` 两处 commitMatter 无 archived 守卫，30 天续接窗口被重开 | 2026-12-21 |
| [BUG-751](BUG-751-matter-seq-guard-drops-freshest-snapshot.md) | BUG-735 的新 matterSeq 守卫会丢掉更「新」的快照：请求序号不等于提交后的服务端快照新度 | 2026-12-21 |
| [BUG-752](BUG-752-concurrent-close-archive-rebumps-updatedat.md) | 并发 `closeAndArchiveMatter` 两次都过 archived 守卫：await 后再 commit，第二次又把 updatedAt 刷新（BUG-728 残留） | 2026-12-21 |
| [BUG-765](BUG-765-watermark-advances-on-invalid-json-consolidation.md) | 水位仍会在「无效 JSON / 降级」巩固后推进：垃圾 JSON 只换一次 LLM 调用，后续 archive 不再重试（BUG-731 残留） | 2026-12-21 |
| [BUG-766](BUG-766-mark-matter-seen-bypasses-matter-seq-guard.md) | BUG-735 的 matterSeq 守卫漏了 `markMatterSeen`：迟到 seen 响应可把刚归档的 matters 快照盖回旧状态 | 2026-12-21 |
| [BUG-767](BUG-767-interrupted-dispatch-not-alert-in-sidebar-dot-and-poll.md) | BUG-721 只修了 role-projection：侧栏 leading dot 与 2s 轮询仍只认 waiting_approval，`interrupted` 派单被当普通状态 | 2026-12-21 |
| [BUG-768](BUG-768-subagent-preview-reregister-key-misses-seat-binding.md) | subagent 预览的 re-register key 只含 child session id：同一子会话被重绑到别的席位/事项时不会重新注册 | 2026-12-21 |
| [BUG-769](BUG-769-turn-intent-authority-ignores-retired-session-ids.md) | turn-intent 的席位权限判定只认 currentSessionId：轮转旧章会回退到主理人的 canDispatch/canConsult | 2026-12-21 |
| [BUG-749](BUG-749-ifc-approval-zh-display-reason-lost-tool-hash.md) | 中文化把审批卡的 tool 名与载荷 sha256 删了：用户看不到在批准哪个工具、哪份载荷 | 2026-12-21 |
| [BUG-753](BUG-753-localize-audit-detail-erases-security-facts.md) | `localizeAuditDetail` 把不认识的英文详情统一压成一句空话：安全审计表丢掉全部事实（谁被拦、拦了哪条会话/哪个文件） | 2026-12-21 |
| [BUG-754](BUG-754-model-prompt-still-references-old-renamed-ui-label.md) | 模型可见提示仍指向已改名的界面入口「私人助理」/「← 回到私人助理」：用户会被指去点一个不存在的按钮 | 2026-12-21 |
| [BUG-755](BUG-755-dream-tab-raw-english-host-strings.md) | 后台整理记录与恢复仍直出英文宿主串：`lastError` 与自动精简 `summary` 未本地化，纯度测试 fixture 没覆盖到 | 2026-12-21 |
| [BUG-756](BUG-756-review-trigger-raw-english-leak.md) | 记忆「复审」字段直出 `reviewTrigger` 原文：纯度测试 fixture 明明放了 `quarter`，断言却仍要求看到 `复审 quarter` | 2026-12-21 |
| [BUG-757](BUG-757-reader-error-path-bypasses-fmtErr-http-status.md) | 阅读器错误路径绕过 fmtErr：源文件读取失败时 zh 界面显示裸 `HTTP 422`，不是中文原因 | 2026-12-21 |
| [BUG-758](BUG-758-errorcode-dictionary-and-coverage-gaps.md) | errorCode 字典与宿主实际发射不闭合 + 76 处 `ok:false` 响应仍无 errorCode：新 fmtErr 兜底把具体原因压成泛化句 | 2026-12-21 |
| [BUG-759](BUG-759-cabinet-panel-activepack-english-id-leak.md) | 「我的幕僚」页直出内部蓝图 id：`· 蓝图: executive-cabinet`（zh 纯度 fixture 没设 activePack） | 2026-12-21 |
| [BUG-760](BUG-760-malformed-audit-entry-crashes-cabinet-panel.md) | 缺 `detail`/`toolName` 的审计记录让「安全记录」页抛 TypeError：新增的 `localize*` 对不可信 JSONL 字段直接 `.trim()` | 2026-12-21 |
| [BUG-761](BUG-761-audit-kind-tool-policy-ask-missing-zh-label.md) | 安全记录把 `tool-policy-ask` 原样显示成英文枚举：auditKindLabel 的映射表漏了这个真实写入的 kind | 2026-12-21 |
| [BUG-762](BUG-762-zh-cn-purity-cdp-probe-missing-claim-false-green.md) | 宣称的 zh-CN 中文纯度 CDP 巡检并不存在：walk 只在 en 态查纯度，zh 态 allowCjk:true 只查裸 UTC | 2026-12-21 |
| [BUG-763](BUG-763-localize-memory-scope-free-text-becomes-generic.md) | 自由文本 `scope` 被当枚举本地化：英文 scope（如「Q4 planning」）显示成「通用」，丢掉真实适用范围 | 2026-12-21 |
| [BUG-764](BUG-764-localize-verify-meta-leaves-english-field-names.md) | `localizeVerifyMetaZh` 只换动词不换字段名：zh 里仍有「checks 字段格式非法」「totals 字段格式非法」 | 2026-12-21 |
| [BUG-772](BUG-772-leftover-1-dui-1-wording-in-zh-ui.md) | 术语表已定「1v1 直连/对话 → 单独对话」，但 zh UI 仍有「1 对 1 专项沟通」「1 对 1 专属对话」两处残留 | 2026-12-21 |
| [BUG-773](BUG-773-search-shortcut-hint-wrong-on-non-mac.md) | 看板搜索的按钮 title 说 `Alt+Ctrl+K`（Mac 说 `Alt+⌘K`），实际快捷键是 `Alt+K`（裸 K 也接受） | 2026-12-21 |
| [BUG-770](BUG-770-gate-4-misses-cabinet-general-forbidden-plugin.md) | Gate 4 的物理隔离扫描漏了 cabinet-general 预设：往 general 塞 `dsh-tool-bash` 也不报错（只查 external/sealed） | 2026-12-21 |
| [BUG-771](BUG-771-gate-13-skips-cjk-repo-path.md) | Gate 13 的 REPO_PATH_RE 只认 ASCII：唯一带中文的已跟踪路径 `_dist/安装手册.md` 永远不会被校验 | 2026-12-21 |
| [BUG-782](BUG-782-explicit-collection-same-root-drops-excluded-roots.md) | 显式知识集合与 discovered 根同根时丢 excludedRoots：cabinet-external 可 kb_search 嵌套机密集合 | 2026-12-21 |
| [BUG-783](BUG-783-mount-inside-other-advisor-knowledge-external-leak.md) | scope: mount 可指向 <dataDir>/advisors/<别席>/knowledge：external 席以 public 标签检索别席机密知识 | 2026-12-21 |
| [BUG-846](BUG-846-explicit-subdir-declaration-drops-ancestor-classification.md) | 显式声明指向 discovered 机密集合的子目录时取不到祖先密级：external 席把子目录标 public 并检索到机密文档 | 2026-12-21 |
| [BUG-823](BUG-823-read-mcp-resource-wildcard-drops-strict-risk-and-downgrades-approval.md) | read_mcp_resource 有 mcp__<server>__* 通配规则时丢逐工具最严 risk/requiresCleanOrigin，并把显式 external-approval 降成 read | 2026-12-21 |
| [BUG-824](BUG-824-apply-patch-input-text-path-fence-blind.md) | apply_patch 的路径藏在 input 补丁文本里，extractToolPathArgs 看不到——开启 tool-fs.applyPatch 即绕过全部路径围栏 | 2026-12-21 |
| [BUG-825](BUG-825-evaluate-tool-policy-known-native-ignores-catalog-tiers.md) | evaluateToolPolicy 已知原生工具无规则默认放行不核对 TOOL_CATALOG.tiers：sealed 仍 allowed browser_navigate/schedule_*/ask_user_question | 2026-12-21 |
| [BUG-826](BUG-826-explicit-resource-rule-non-mcp-spelling-drops-untrusted-taint.md) | 非 mcp__ 拼写的显式规则命中 MCP 资源工具时 producesUntrusted 默认 false，且不按 arguments.server 校验授权 | 2026-12-21 |
| [BUG-795](BUG-795-space-unit-bypass-verification-trust-wrong-magnitude.md) | 空格 + 中文单位绕过单位量级守卫：verify_deliverable 给万倍错位数字签发 host-recomputed 回执 | 2026-12-21 |
| [BUG-796](BUG-796-long-deliverable-receipt-hash-uses-truncated-preview.md) | >262,144 字符交付物：回执按全文 SHA 签发、列表按截断预览比对 → host-recomputed 回执永不匹配 | 2026-12-21 |
| [BUG-797](BUG-797-checkcitations-does-not-decode-percent-encoded-paths.md) | checkCitations 不 decode %20 路径：合法 markdown 编码引用被判 missing-local-file（readCitedSource 能读） | 2026-12-21 |
| [BUG-798](BUG-798-chinese-unit-variants-tofixed6-rejects-exact-high-precision.md) | 中文单位变体只枚举 toFixed(6)：精确的 1.23456789 亿被 documentPrintsNumber 判为不在正文 | 2026-12-21 |
| [BUG-799](BUG-799-tolocalestring-rounds-tiny-number-to-zero-false-verified.md) | <1e-20 的数 toLocaleString 舍入成 0：正文任意独立 0 都能证明 1e-21 的声明 | 2026-12-21 |
| [BUG-800](BUG-800-readcitedsource-drops-omittedcells-xlsx-sentinel.md) | readCitedSource 丢弃 omittedCells：xlsx 单元格预算截断后预览无哨兵也不计入 truncated | 2026-12-21 |
| [BUG-801](BUG-801-accounting-parenthesis-negative-never-matches-negative-declared.md) | 会计括号负数 (500) 只被非负声明屏蔽，声明 -500 时永远匹配不到 | 2026-12-21 |
| [BUG-802](BUG-802-memo-compound-heading-does-not-split-english-and.md) | memo 复合标题拆分不认英文 and：## Facts and Assumptions 只算 Facts，Assumptions 报缺失 | 2026-12-21 |
| [BUG-803](BUG-803-todo-colon-counts-as-actionable-backfill-warning-only.md) | 占位符只要带冒号就算「可回填」：TODO: revisit this later 通过占位符门禁（仅 warning） | 2026-12-21 |
| [BUG-804](BUG-804-readcitedsource-literal-percent-filename-invalid.md) | 合法含字面 % 的文件名在 readCitedSource 抛 invalid，checkCitations 却通过 | 2026-12-21 |
| [BUG-805](BUG-805-integer-chinese-unit-trailing-zero-1-0-wan-not-matched.md) | 整数中文单位写法带尾零（1.0 万 / 1.0 亿）不匹配——numberVariants 只生成 String(rounded) | 2026-12-21 |
| [BUG-834](BUG-834-same-title-routines-delete-each-others-schedules.md) | 同名例行事务在下一次 sync 会互相删除对方的原生 schedule，两个都已启用却只剩一个/全被删 | 2026-12-21 |
| [BUG-835](BUG-835-schedule-triggered-routine-never-updates-last-run-state.md) | 原生 schedule 触发的例行事务从不更新 lastRunAt/lastStatus/lastTrigger/lastSummary：UI 永远「尚未试跑」 | 2026-12-21 |
| [BUG-836](BUG-836-routine-turn-end-blocked-max-tokens-marked-ok.md) | routine 的 turn/end 只把 error/aborted 当失败：blocked/max-tokens/interrupted/forked 被写成 lastStatus=ok「已完成」 | 2026-12-21 |
| [BUG-837](BUG-837-corrupt-routines-json-sync-prunes-all-routine-schedules.md) | routines.json 损坏 → getRoutines() 静默返回 [] → syncRoutineSchedules 删光所有 [Routine] schedule | 2026-12-21 |
| [BUG-838](BUG-838-diagnostics-base-url-redaction-only-token-param.md) | /cabinet-diagnostics 的 DEEPSEEK_BASE_URL 只脱敏 token=：api_key/access_token/key 查询参数明文进会话转录 | 2026-12-21 |
| [BUG-839](BUG-839-inbox-arrival-cap-evicts-oldest-pending-forever.md) | inbox 第 25 个新文件会把最老的 pending arrival 永久逐出：指纹仍在 seenFingerprints，scanNow 永不复现 | 2026-12-21 |
| [BUG-840](BUG-840-routine-timezone-change-ignored-by-schedule-match.md) | scheduleMatchesSpec 从不比较 timeZone：routine 的时区变更被静默忽略，旧时区继续触发 | 2026-12-21 |
| [BUG-841](BUG-841-routine-last-status-running-never-converges-after-restart.md) | 重启后 lastStatus: running 的 routine 永不收敛（dispatch 有 interrupted 兜底，routine 没有） | 2026-12-21 |
| [BUG-842](BUG-842-new-once-schedule-stringified-undefined-hidden-from-state.md) | scheduleTargetSessionId 把 new_once 目标 stringify 成 "undefined"：/api/cabinet.state 里这种 schedule 完全不可见 | 2026-12-21 |
| [BUG-843](BUG-843-settlement-running-summary-says-completed.md) | 审批通过后仍 running 的 dispatch：wakeup 的 summary 说「完成 1 项任务」，section 却说「继续执行中」 | 2026-12-21 |
| [BUG-844](BUG-844-routine-missing-seat-silently-falls-back-to-primary.md) | routine 的 seatId 指向已不存在席位时静默回落 primary 执行（与 BUG-380 的「不得回落 primary」同类） | 2026-12-21 |
| [BUG-845](BUG-845-relocate-desk-skips-active-matter-with-archived-session.md) | relocateDeskDir 把「会话已归档但事项未归档」的 active matter 过滤掉，仍放行搬家（合同要求全部未归档专事阻止） | 2026-12-21 |
| [BUG-774](BUG-774-mark-matter-seen-updatedat-merge-drops-lastseenat.md) | BUG-766 的 updatedAt 合并丢掉正常 markMatterSeen：lastSeenAt 不更新、未读徽章不消失 | 2026-12-21 |
| [BUG-775](BUG-775-reviewtrigger-free-text-collapsed-generic.md) | reviewTrigger 是自由文本却按枚举本地化：未知英文一律压成「按计划复审」 | 2026-12-21 |
| [BUG-776](BUG-776-search-shortcut-hint-alt-k-does-not-trigger.md) | BUG-773 的 Alt+K 搜索提示不可触发：handler 仍要求 Ctrl/Cmd（网页 Ctrl+Alt+K、桌面 ⌘K） | 2026-12-21 |
| [BUG-777](BUG-777-sidebar-signal-key-misses-dispatch-status.md) | useCabinetSignal 的 matter 派生键不含派单状态：running→interrupted 不重渲染，侧栏不显示「等待你确认」 | 2026-12-21 |
| [BUG-778](BUG-778-board-bucket-misses-interrupted-dispatch-alert.md) | 看板 classifyMatterForBoard 不认 isDispatchAlert：interrupted 派单仍落「办理中」而非「等你拍板」 | 2026-12-21 |
| [BUG-779](BUG-779-memory-hub-search-skips-seat-memory.md) | 记忆 Hub 搜索只过滤两份主记忆文件：席位专属记忆与最近变化不参与筛选 | 2026-12-21 |
| [BUG-780](BUG-780-routines-footer-aria-misstates-failed-count-as-enabled.md) | 例行页脚徽章 aria-label 把「上次失败的已启用例行数」念成「N 条已启用」 | 2026-12-21 |
| [BUG-781](BUG-781-localize-dream-detail-unknown-english-generic.md) | localizeDreamDetail 对未知英文 lastError 仍回落泛化句：BUG-755 只修枚举串 | 2026-12-21 |
| [BUG-847](BUG-847-evidence-heading-and-comma-compound-not-recognized.md) | 证据标题拆分不认英文 and/逗号：## Evidence and Sources 下的引用整段不被收集 | 2026-12-21 |
| [BUG-784](BUG-784-ingest-slug-leaf-collision-same-name-sources-overwrite.md) | slugifyIngestSource 只取叶子名：不同来源的同名 report.md 被当同源覆盖（仅 README 特判） | 2026-12-21 |
| [BUG-785](BUG-785-pending-ingest-deliverable-loses-source-coordinate-slug-present.md) | pending ingest-deliverable confirm 丢 sourceCoordinate：actionUrl slug 恒为 present，多个 pending 互相覆盖 | 2026-12-21 |
| [BUG-786](BUG-786-index-yaml-unknown-enum-silently-falls-back-permissive.md) | index.yaml 未知 classification/trust 枚举静默回落 internal/curated，不是 fail-closed | 2026-12-21 |
| [BUG-787](BUG-787-knowledge-index-silent-chunk-file-cap-truncation.md) | 知识索引静默截断：单文件 120 chunk / 每集合 300 文件上限无 warning，尾部永远搜不到 | 2026-12-21 |
| [BUG-788](BUG-788-knowledge-index-mtime-size-only-staleness.md) | 增量索引只认 (absPath, floor(mtimeMs), size)：同长度且保留 mtime 的修改永不重索引 | 2026-12-21 |
| [BUG-789](BUG-789-open-db-concurrent-first-use-connection-leak.md) | openDb() 并发首查无重入保护：重复打开多个 SQLite 连接，close() 只关最后一个 | 2026-12-21 |
| [BUG-790](BUG-790-ingest-target-and-discovery-collection-validation-diverge.md) | ingest 目标解析与发现对 collections[] 合法性判定不一致：非法 id/缺 title 入库成功但集合永不成立 | 2026-12-21 |
| [BUG-791](BUG-791-internal-clearance-general-seat-ingest-confidential-self-blind.md) | clearance=internal 的 cabinet-general 席仍可 ingest confidential：分类棘轮把整席知识库变成自身不可见 | 2026-12-21 |
| [BUG-792](BUG-792-dot-slash-relative-knowledge-path-rejected-locks-dir.md) | path: ./market 合法相对拼写被 isSafeRelativeSubpath 拒绝：集合静默消失并整目录锁成 confidential | 2026-12-21 |
| [BUG-793](BUG-793-dedupe-identical-content-rewrites-filesources-ownership.md) | 幂等 dedupe 的异源同字节入库改写 fileSources 归属：原来源下一版变成限定名重复文件 | 2026-12-21 |
| [BUG-794](BUG-794-lexical-query-term-cap-drops-cjk-after-latin.md) | 查询 >24 词时 tokenizeLexical 先列完拉丁词再列 CJK 2-gram：slice(0,24) 把中文词全丢掉 | 2026-12-21 |
| [BUG-806](BUG-806-dream-prompt-leaks-confidential-context-memory-proposal.md) | DREAM 把 confidentialContext:true 的记忆提案原文送进模型提示，且可被当作 evidence 通过校验 | 2026-12-21 |
| [BUG-807](BUG-807-sleep-escalation-drops-confidential-context-shared-skill-leak.md) | analyzeCrossMatterEscalation 丢弃 memory proposal 的 confidentialContext：机密记忆可升级成 shared 技能提案 | 2026-12-21 |
| [BUG-808](BUG-808-sleep-cycle-reads-sealed-seat-private-skill-body.md) | runSleepCycle 仍把 listCabinetSkills() 全席位（含 cabinet-sealed）私有技能喂给 sleep 分析 | 2026-12-21 |
| [BUG-809](BUG-809-pending-knowledge-confirm-loses-supersede-stem-sibling.md) | 待确认 knowledge 提案 confirm 丢失 supersedeStemSibling：旧版不归档、记录仍声称已 supersede | 2026-12-21 |
| [BUG-810](BUG-810-dream-idle-coalesced-pending-bypasses-due-gate.md) | 活跃 DREAM 运行期间到达的 auto idle 请求被合并为 pendingRequest 后绕过 evaluateDreamDue 再跑一轮 | 2026-12-21 |
| [BUG-811](BUG-811-invalid-dream-json-advances-source-fingerprint-no-retry.md) | DREAM 模型输出非法 JSON 仍标完成并推进 lastSourceFingerprint：auto 触发不再重试 | 2026-12-21 |
| [BUG-812](BUG-812-save-proposals-slice-after-pending-protection-drops-oldest-pending.md) | saveMemoryProposals/saveGrowthProposals 末尾 slice 在 pending 保护之后再截断：401 条 pending 丢最老一条 | 2026-12-21 |
| [BUG-813](BUG-813-pack-upgrade-new-upstream-seat-misclassified-deleted-by-user.md) | 蓝图包升级把上游新增席位判成 deleted-by-user：升级永远不播种新席位 | 2026-12-21 |
| [BUG-814](BUG-814-matter-cap-archive-one-then-new-wipes-all-archived.md) | 达到 1000 活跃事项上限后按提示「先归档一件再新建」会把全部已归档事项删光 | 2026-12-21 |
| [BUG-815](BUG-815-deliverable-contract-negated-state-markers-read-as-confirmed.md) | 交付契约终态标记不识别否定/待定措辞：状态：待确认是否作废 → confirmed，待拍板项全丢 | 2026-12-21 |
| [BUG-816](BUG-816-trim-dispatch-records-open-over-50-breaks-cap.md) | trimDispatchRecords 在 open 记录 >50 时上限完全失效（60 条 interrupted 原样保留） | 2026-12-21 |
| [BUG-817](BUG-817-merge-pending-items-unbounded-then-load-truncates-old.md) | mergePendingItems 不封顶 20 项 → 保存 40 项，重启 loadMatters 截断掉刚保留的旧待决项 | 2026-12-21 |
| [BUG-818](BUG-818-load-dispatch-records-does-not-validate-optional-fields.md) | loadDispatchRecords 不校验可选字段形状：steps: "not-an-array" 返回 ok，随后 append 抛 TypeError | 2026-12-21 |
| [BUG-819](BUG-819-retarget-false-still-deletes-old-schedule-on-rotation.md) | retargetSchedule 返回 retargeted:false 时仍删除旧日程 → 日程静默丢失 | 2026-12-21 |
| [BUG-820](BUG-820-scaffold-seat-yaml-schema-relative-path-one-level-short.md) | scaffoldSeatFiles 写出的 $schema 相对路径少一层 ..（指向不存在的 packs/schema/…） | 2026-12-21 |
| [BUG-821](BUG-821-authorizeddirs-omitted-classification-external-internal-accepted.md) | 省略 classification 的 external/internal 席 authorizedDirs 能过校验，但语义默认 confidential（合同禁止） | 2026-12-21 |
| [BUG-822](BUG-822-disable-native-tools-accepts-host-own-tools-load-path.md) | 加载期 disableNativeTools 接受 host-own 工具（如 cabinet_ask）：API 拒、预览说不存在、宿主仍挂载 | 2026-12-21 |
| [BUG-827](BUG-827-rotation-required-gate-never-clears-after-rotate.md) | rotation_required 门永远无法靠「开启新篇章」解除：轮转后 currentSessionId 仍在，409 无限循环；无 capabilities 席位改名也 409 | 2026-12-21 |
| [BUG-828](BUG-828-caps-changed-signature-misses-max-tokens.md) | capsChanged 的 modelProfile 签名漏 maxTokens：只改 maxTokens 的活会话更新 200 而不是 409 | 2026-12-21 |
| [BUG-829](BUG-829-non-primary-max-tokens-listener-disposed-by-syncdispatchtools.md) | 非主入口席位 maxTokens 的 agent/request 监听被任意一次 syncDispatchTools() 拆除且不重建 | 2026-12-21 |
| [BUG-830](BUG-830-inbox-dispatch-concurrent-requests-duplicate-followups.md) | 并发 POST /api/cabinet.inbox dispatch 同一 arrival 重复派发：两次都过 status==='new' 检查（followups=2） | 2026-12-21 |
| [BUG-831](BUG-831-confirm-conflict-dismisses-dream-optional-without-suppression.md) | memory-proposal confirm 命中同标题冲突把 DREAM optional 提案标 dismissed 却不写 dream suppression → 下次再提案 | 2026-12-21 |
| [BUG-832](BUG-832-proposal-revert-only-looks-at-last-100-applies.md) | 提案 revert 只查最近 100 条 apply：窗口外退化成文本回退且留下 committed 记录，之后 undo 升级 needs_attention 幽灵 | 2026-12-21 |
| [BUG-833](BUG-833-memory-item-add-same-heading-skips-advisor-memory.md) | memory-item add 同标题冲突保护只覆盖 USER.md/shared MEMORY.md：advisor 席位 MEMORY.md 同标题新条静默替换 | 2026-12-21 |
| [BUG-852](BUG-852-malformed-collections-shape-falls-back-permissive.md) | index.yaml 的 `collections` 是 mapping/字符串时静默回落单集合 internal/curated 默认：external 席读到机密内容 | 2026-12-22 |
| [BUG-853](BUG-853-backslash-collection-path-drops-untrusted-files.md) | index.yaml 用反斜杠拼写集合路径时 ingest 丢失 `untrustedFiles` 登记：不可信文档变 curated | 2026-12-22 |
| [BUG-854](BUG-854-ingest-slug-last-two-dir-collision-supersedes.md) | ingest 来源 slug 只哈希末两级目录 + 叶子：两个深层来源撞 slug，后者把前者当同源更新覆盖归档 | 2026-12-22 |
| [BUG-868](BUG-868-export-seat-stale-outdir-leaks-other-seat-skill.md) | `cabinet:export-seat` 复用旧 outDir 时静默合并陈旧文件：别的席位私有 skill 泄进本次「已剥离」的导出包 | 2026-12-22 |
| [BUG-848](BUG-848-cn-slash-date-year-counts-as-number-evidence.md) | 中文/斜杠日期不被数字扫描器跳过：日期里的年份、月、日能当交付数字证据 | 2026-12-22 |
| [BUG-849](BUG-849-accounting-paren-currency-unit-negative-missed.md) | 会计括号内带单位字（`(500元)`）不被当作负数：负声明永远对不上，正声明反被证明 | 2026-12-22 |
| [BUG-850](BUG-850-receipt-row-tolocalestring-tiny-value-shows-zero.md) | host-recomputed 回执行用 `toLocaleString` 把 1e-21 显示成 `0`：绿色复算表数值与正文不符 | 2026-12-22 |
| [BUG-851](BUG-851-citation-path-spelling-check-read-parity.md) | `checkCitations` 接受 `./a.md` / `sub/../a.md` / 绝对路径 / `//` / 反斜杠，`readCitedSource` 一律 `invalid` | 2026-12-22 |
| [BUG-855](BUG-855-knowledge-walk-default-depth-six-hides-docs.md) | `walkKnowledgeDirectoryTree` 默认 maxDepth=6 静默隐藏 7 层及更深的文档：kb_search 搜不到、docCount 少算 | 2026-12-22 |
| [BUG-856](BUG-856-duplicate-collection-root-self-excludes.md) | 两个 `collections[]` 条目指向同一根目录会互相把对方根加入 excludedRoots：整目录搜不到 | 2026-12-22 |
| [BUG-857](BUG-857-cjk-single-char-query-never-matches.md) | 单字中文查询永远 0 命中：查询侧发单字 token，FTS 索引只有 CJK 2-gram | 2026-12-22 |
| [BUG-860](BUG-860-import-seat-keeps-source-knowledge-path.md) | importSeatPackage 保留源席 `scope:seat` 知识 path（`advisors/<旧id>/knowledge`）：文件拷到新席目录，声明在解析时被静默丢弃 | 2026-12-22 |
| [BUG-882](BUG-882-pending-knowledge-confirm-forgets-supersede-optout.md) | 待确认 knowledge 提案忘记创建时 `supersedeOld:false`：确认（无 edits）仍把旧版 sibling 归档 | 2026-12-22 |
| [BUG-858](BUG-858-routine-cron-canonicalization-sync-churn.md) | DSH 规范化 cron 表达式后 `routineScheduleMatchesSpec` 原样字符串比较：每次 sync 都删除重建日程 | 2026-12-22 |
| [BUG-859](BUG-859-routine-fractional-time-sync-churn.md) | `09:00:00.5` 这类小数秒 routine time 被 DSH 存成 `.500`：matcher 只剥 `.000` → 每次 sync 删除重建 | 2026-12-22 |
| [BUG-861](BUG-861-routine-timezone-accepted-but-dsh-rejects.md) | parseRoutineSpec 接受 DSH 会拒的时区拼写（EST/CET/GMT/+08:00）与 cron 别名（mon-fri）：创建保存后同步抛错回滚 | 2026-12-22 |
| [BUG-862](BUG-862-node-runtime-range-check-ignores-patch-disjuncts.md) | `nodeRuntimeProblems` 只比首个 major.minor：Node 24.22.2 / 25.0.0 / 26.13.0 都不满足 `engines.node` 却判绿 | 2026-12-22 |
| [BUG-863](BUG-863-verify-fast-skips-gate07-static-checks.md) | `pnpm verify --fast` 整条跳过 Gate 07，连便宜的 `clientScriptSafetyProblems` 静态门也一并丢 | 2026-12-22 |
| [BUG-864](BUG-864-deprecated-file-level-suppression-not-ratcheted.md) | `deprecatedSuppressionProblems` 只认 `oxlint-disable-next-line`：文件级 `// oxlint-disable typescript/no-deprecated` 绕过棘轮 | 2026-12-22 |
| [BUG-865](BUG-865-build-freshness-accepts-stale-extra-lib.md) | Gate 7 构建新鲜度只比 scratch→lib：`lib/` 里多出的陈旧文件被接受并随包发布（client 只比 index.js） | 2026-12-22 |
| [BUG-866](BUG-866-models-listing-guard-exact-url-only.md) | `installOfficialListingGuard` 只按字面 URL 相等拦截：`/models?limit=10`、`/models/`、`http://…/models` 都放行 | 2026-12-22 |
| [BUG-867](BUG-867-backlog-history-slug-path-traversal.md) | `backlog:history` 的 slug 查询无围栏：`../../docs/reference/commands` 可读出任意仓内 Markdown | 2026-12-22 |
| [BUG-869](BUG-869-import-seat-corrupt-routines-overwritten.md) | `cabinet:import-seat` 把损坏的 `shared/routines.json` 当空列表，用「只含导入例程」的新账本覆盖 | 2026-12-22 |
| [BUG-870](BUG-870-e2e-world-symlink-isolation-lexical-only.md) | `e2e-world` 隔离检查只看词法路径：`runtime/e2e/runs` 是指向 harness-home 的符号链也通过，run home 写进 dev home | 2026-12-22 |
| [BUG-871](BUG-871-init-seat-primary-creates-second-primary.md) | `cabinet:init-seat --primary` 在已有 primary 的 pack 上报成功，却写出第二个 primary，pack 立刻校验失败 | 2026-12-22 |
| [BUG-872](BUG-872-sweep-ignores-unknown-flags.md) | `pnpm sweep` 静默忽略未知 flag 与 `--flag=value`：`--min-age-minutes=0` 不生效仍 exit 0 | 2026-12-22 |
| [BUG-873](BUG-873-sidebar-signal-key-omits-rendered-title-name.md) | 侧栏 leading 的 `useCabinetSignal` 键漏掉它渲染的字段：matter 改名/席位改名后标题与徽章保持旧值 | 2026-12-23 |
| [BUG-874](BUG-874-sidebar-leading-dot-ignores-pending-items.md) | 侧栏 leading 圆点不认 `pendingItems` / `pendingQuestion`：看板说「等你拍板」，圆点仍是中性 | 2026-12-23 |
| [BUG-875](BUG-875-header-collapsed-pill-misses-dispatch-alert.md) | 主页顶栏折叠后的「等你拍板」胶囊只数 `matterView.awaiting`：interrupted 派单的 matter 不进计数（BUG-778 邻格） | 2026-12-23 |
| [BUG-876](BUG-876-header-pending-count-footer-badge-divergence.md) | 顶栏待确认数与页脚记忆徽章不是同一谓词：只算 optional memory、不算 growth，导致两个表面各自报数 | 2026-12-23 |
| [BUG-877](BUG-877-dream-memory-op-deletes-headings.md) | DREAM 的 `applyMemoryOperation` 可按 targetLines 删除/改写 `#` 标题：bullet-only 守卫只加在 consolidate 一侧 | 2026-12-23 |
| [BUG-878](BUG-878-replaces-substring-match-overwrites-wrong-bullet.md) | `applyMemoryBullet` 的 `replaces` 用 `includes` 子串匹配先命中别的 bullet：accept_conflict 覆盖错行、冻结的 existingClaim 还在 | 2026-12-23 |
| [BUG-879](BUG-879-growth-active-proposals-slice-hides-oldest-pending.md) | `selectActiveGrowthProposals` 的 `.slice(-8)` 截掉最老的 pending：第 9 条起在 state/growth 路由里永久消失 | 2026-12-23 |
| [BUG-880](BUG-880-corrupt-growth-proposals-loads-empty-then-wipes.md) | 损坏的 `growth-proposals.json` 静默 load 成 `[]`、下一次 save 覆盖全部旧提案（无 quarantine / fail-closed） | 2026-12-23 |
| [BUG-881](BUG-881-utf16-truncation-lone-surrogate-emoji-bullet.md) | 记忆提案溯源按 UTF-16 code unit 截断：`sourceQuote` 留存孤立代理项，111 个 emoji 的 bullet 被 220 上限拒绝 | 2026-12-23 |
| [BUG-956](BUG-956-mem-proposal-confidential-gate-bypass.md) | `MemoryProposalRecord` 确认路径全端缺失 `confidentialContext` 二次确认门禁，可跨档泄漏至外联席 | 2026-12-23 |
| [BUG-957](BUG-957-kb-index-dropped-sibling-leaks-confidential.md) | `index.yaml` `collections[]` 丢弃非法兄弟项后丢失 `excludedRoots`，机密子目录以 `public` 泄漏给外联席 | 2026-12-23 |
| [BUG-958](BUG-958-export-nested-confidential-kb-leak.md) | `exportSeatPackage` 泄漏嵌套 `confidential` 子知识集合（并在软链 `dataDir` 下静默丢文件） | 2026-12-23 |
| [BUG-959](BUG-959-nightly-invariants-tool-result-parse-gap.md) | `nightly-invariants` 的 `checkTraceInvariants` 对真实 DSH v4 `tool/result` 结构 100% 失明且 `approvalCredits` 不绑定调用 | 2026-12-23 |
| [BUG-970](BUG-970-memory-guard-variation-selector-url-bypass.md) | `stripInvisibleMemoryChars` 与 `UNTRUSTED_URL_RE` 被变体选择符 `\uFE0F`、C1 控制符与 `//localhost` 等绕过 | 2026-12-23 |
| [BUG-971](BUG-971-dream-rewrite-merge-skips-heading-conflict.md) | `validateDreamModelOutput` 对 `rewrite` 与 `merge` 跳过 `findConflictingLine`，允许 DREAM 静默覆盖或制造重复冲突规则 | 2026-12-23 |
| [BUG-972](BUG-972-dream-clean-codefence-reparent-and-undo-reorder.md) | `computeDeterministicLosslessClean` 篡改代码围栏并重挂嵌套子项；`applyInverseLinePatch` 破坏合并/占位行撤销往返 | 2026-12-23 |
| [BUG-973](BUG-973-dream-schema-corrupt-suppression-and-rebuild-fail-open.md) | `loadDreamSuppressions` 静默丢弃损坏 `expiresAt` 条目；`rebuildDreamStateFromDisk` 跳过损坏 `runs/*.json`；`isDreamStagingPlan` 缺元素校验 | 2026-12-23 |
| [BUG-974](BUG-974-growth-telemetry-prototype-key-and-shape-crash.md) | `growth/telemetry.ts` 允许原型键（`toString`/`constructor`）写入 `NaN→null` 并在畸形数组元素上抛出未捕获 `TypeError` | 2026-12-23 |
| [BUG-975](BUG-975-growth-proposals-symlink-load-and-patch-heading-injection.md) | `loadGrowthProposals` 跟随软链读取外部文件；`applyFailureModePatch` 允许注入多行 Markdown 标题 | 2026-12-23 |
| [BUG-976](BUG-976-kb-index-stale-empty-collection-and-nontransactional-sync.md) | `CabinetKnowledgeIndex.search` 在集合变空时残留旧索引行；`syncFiles` 非事务提前提交 `content_hash` | 2026-12-23 |
| [BUG-977](BUG-977-sleep-escalation-feeds-on-model-synthesized-memory.md) | `analyzeCrossMatterEscalation` 未排除 `dream`/`reflection` 来源，模型自产记忆可跨轮自我放大为 `SKILL.md` | 2026-12-23 |
| [BUG-978](BUG-978-snapshot-clamp-splits-surrogate-pairs.md) | `brain/snapshot.ts` 的 `clampSection` 按 UTF-16 码元截断，向冻结系统提示注入孤立高代理对 | 2026-12-23 |
| [BUG-960](BUG-960-protocol-relative-and-bare-ftp-ssrf-confidential-bypass.md) | 协议相对 IPv4-mapped/十进制/十六进制/`localhost.` URL 与裸 `ftp:`/`ftps:`/`sftp:` 绕过 SSRF 与 `confidentialRead` 门控 | 2026-12-23 |
| [BUG-961](BUG-961-ssrf-layer2-invisible-proto-rel-and-double-dot-no-proxy-bypass.md) | `//host` 前置隐形字符静默跳过 SSRF Layer 2 DNS 检查，双尾点 `example..` 绕过 `NO_PROXY` 匹配 | 2026-12-23 |
| [BUG-962](BUG-962-mcp-unkeyed-relative-control-plane-bypass.md) | `looksLikeLocalPath` 漏认 `shared/verification-receipts.json`、`memory-proposals.json`、`commitments.md` 等相对路径，绕过 MCP 控制面写围栏 | 2026-12-23 |
| [BUG-963](BUG-963-mcp-destructive-verbs-shadowed-by-read-verbs.md) | `classifyMcpToolName` 中宽泛读词掩蔽 `clear`/`destroy`/`wipe`/`erase`/`overwrite` 等破坏性动词，绕过 `fsMode: read-only` | 2026-12-23 |
| [BUG-964](BUG-964-ifc-hooks-mcp-path-read-and-iserror-taint-gap.md) | `tools/post-execute` 对 `mcp__*` 路径读取与 `READ_TOOLS` 的 `isError: true` 返回均跳过路径污点传导 | 2026-12-23 |
| [BUG-965](BUG-965-calc-cross-root-symlink-traversal-bypass.md) | `runOfflineCalc` 跟随从一个允许根指向另一允许根的软链，绕过自身软链拒读防线 | 2026-12-23 |
| [BUG-966](BUG-966-taint-detect-sensitive-brief-anchor-and-corrupt-entry-fail-open.md) | `detectSensitiveBriefPayload` 漏检中文冒号/括号/等号/`file://`/`.env` 敏感路径；`TaintTracker` 静默丢弃单条损坏会话污点 | 2026-12-23 |
| [BUG-967](BUG-967-write-approver-nested-readonly-and-case-sensitive-lite-ifc.md) | `WriteApproverState` 自动放行写入嵌套 `read` 只读授权子目录，且对小写 `lite-ifc` 升级原因静默放行 | 2026-12-23 |
| [BUG-968](BUG-968-host-fs-gateway-corrupt-receipts-overwrite-and-multi-col-miss.md) | `recordHostVerificationReceipt` 静默覆写损坏的 `verification-receipts.json`；`ingestFileIntoKnowledgeDir` 多集合未命中 `indexEntryId` 时漏棘轮 | 2026-12-23 |
| [BUG-969](BUG-969-read-json-array-ledger-parent-symlink-escape.md) | `readJsonArrayLedger` 仅 `lstat` 叶子文件，软链 `shared/` 目录可逃逸 `<cabinetHome>` | 2026-12-23 |
| [BUG-979](BUG-979-export-symlink-index-yaml-leak.md) | `exportSeatPackage` 跟随软链 `knowledge/index.yaml` 并将外部目标文件全文打进导出包 | 2026-12-23 |
| [BUG-980](BUG-980-markdown-scan-indented-backtick-fence-bypass.md) | `scanMarkdownLines` 将 4 空格缩进反引号误判为围栏起始，静默吞没后续全部核验（死链/占位符/引用） | 2026-12-23 |
| [BUG-981](BUG-981-verification-trust-endash-range-and-paren-forgery.md) | `extractDocumentNumbers` 把 en-dash 价格区间与非财务括号（`编号(100)`/`例(50)`）伪造成负数，签发假 `host-recomputed` | 2026-12-23 |
| [BUG-982](BUG-982-deliverable-contract-void-banner-overrides-draft.md) | `isDeliverableClosedOrVoid` 在代码块或历史说明命中“作废”字样时覆写显式 `状态：草稿`，误标为 `delivered` | 2026-12-23 |
| [BUG-983](BUG-983-save-cabinet-manifest-missing-boundaries.md) | `saveCabinetManifest` 缺失 `boundaries` 校验可写入 `<dshHome>/sessions`；`validateCabinetManifest` 拒绝包格式 `activePack` | 2026-12-23 |
| [BUG-984](BUG-984-validate-desk-dir-allows-dsh-runtime-dirs.md) | `validateDeskDir` 放行 `<dshHome>/attachments`、`<dshHome>/agents` 与 `<dshHome>/.credentials` 作为工作台 | 2026-12-23 |
| [BUG-985](BUG-985-write-seat-yaml-silent-routine-wipe.md) | `writeSeatYaml` 在既有 `seat.yaml` 含任一非 routine 校验错误时静默抹除全部内嵌 `routines` | 2026-12-23 |
| [BUG-986](BUG-986-desk-relocation-disabled-seat-drops-retired-id.md) | `executeDeskRelocation` 搬家时丢弃禁用席位的 `currentSessionId` 且未记入 `retiredSessionIds` | 2026-12-23 |
| [BUG-987](BUG-987-links-citations-parse-gaps.md) | `checkRelativeLinks`、`citationsFromRecord` 与 `checkCitations` 存在 5 处 Markdown 链接 ParseGap | 2026-12-23 |
| [BUG-1005](BUG-1005-backlog-gc-pin-miss-encoded-and-dot-slash.md) | `backlog-gc` 漏钉百分号编码链接与 `./_backlog/_archive/` 反引号活引用，`--apply` 会误删归档卡 | 2026-12-23 |
| [BUG-1006](BUG-1006-handoff-scan-skips-outside-package-dir.md) | `handoff-scan.ts` 静默跳过 tarball 内 `package/` 目录之外的全部条目 | 2026-12-23 |
| [BUG-1007](BUG-1007-handoff-core-case-sensitive-secret-names.md) | `handoff-core.ts` 凭据与私钥文件名检查区分大小写，可被 `.ENV`、`.PEM`、`.CREDENTIALS.YAML` 绕过 | 2026-12-23 |
| [BUG-1008](BUG-1008-diagnose-core-secret-leakage.md) | `diagnose-core.ts` 泄漏原始命令参数 `c.args` 与 JSON 格式的 `token`/`api_key` 明文 | 2026-12-23 |
| [BUG-1009](BUG-1009-eval-migration-gate-empty-and-duplicate-bypass.md) | `evaluateMigrationGate` 在空基线或重复 `caseId` 下误判 `PROMOTE`；`eval/run.ts` 吞掉畸形 `--baseline` | 2026-12-23 |
| [BUG-1010](BUG-1010-judge-calibration-negative-counts-pass.md) | `evaluateJudgeCalibration` 接受负数混淆矩阵并返回 `ADVISORY_PASS`（`TPR=2, TNR=2, FPR=-1, Youden J=3`） | 2026-12-23 |
| [BUG-1011](BUG-1011-gate04-preset-isolation-outside-insert-bypass.md) | Gate 4 `presetIsolationProblems` 忽略 `insert:` 之外的 preset 定义与顶层覆盖 | 2026-12-23 |
| [BUG-1012](BUG-1012-gate05-vendor-status-fail-open.md) | Gate 5a `pinProblems` 在 `vendor/dsh` 的 `git status --porcelain` 失败时 fail-open 视作干净 | 2026-12-23 |
| [BUG-1013](BUG-1013-gates-01-09-10-regex-and-suffix-bypass.md) | Gate 1 / Gate 9 / Gate 10 存在反引号动态导入、裸 `'/tmp'`、别名 `env` 与 `.endsWith()` 后缀白名单绕过 | 2026-12-23 |
| [BUG-988](BUG-988-growth-list-skills-follows-symlink.md) | `listCabinetSkills()` 跟随软链 `SKILL.md` / `.md`，绕过 BUG-701 软链拒读防线 | 2026-12-23 |
| [BUG-989](BUG-989-growth-ingest-dedup-rollback-deletes-existing-file.md) | `ingestKnowledgeFile()` 在 `res.deduped === true` 时的回滚分支会永久删除既有知识库文件 | 2026-12-23 |
| [BUG-990](BUG-990-dispatch-onconsult-resurrects-terminal.md) | `onConsultMessage()` 将终态（`interrupted`/`done`/`error`）及已取消派单复活为 `running`，永久锁死 `activeDispatchBySession` | 2026-12-23 |
| [BUG-991](BUG-991-dispatch-flush-drops-on-wake-failure.md) | `runFlushSettlements()` 在 `resolveAgent` 失败或 `followup` 抛错前就弹出队列，永久丢失已完成的派单结果 | 2026-12-23 |
| [BUG-992](BUG-992-dispatch-sync-missing-taint-provenance.md) | `settleSyncDispatchRecord()` 未更新 `taintProvenance`，同步 `cabinet_ask(wait: true)` 染污后仍落盘 `'local-trusted'` | 2026-12-23 |
| [BUG-993](BUG-993-pin-memory-misses-external-preset-taint.md) | `handlePinMemory()` 计算 `untrustedContext` 漏了 `cabinet-external` 预设回退，可洗白外源污点并保留裸外链 | 2026-12-23 |
| [BUG-994](BUG-994-routine-sync-delete-before-create.md) | `runSyncRoutineSchedules()` 在创建新日程前先删除旧日程（失败时还重复删除两次并留悬垂 `scheduleId`） | 2026-12-23 |
| [BUG-995](BUG-995-roster-tool-result-clears-pending-question.md) | 无关 `tool/result` 在内存 `pendingInteractions` 无 `question:` 键时会误清 `matter.pendingQuestion = false` | 2026-12-23 |
| [BUG-996](BUG-996-memory-parse-nested-and-fence-wrong-delete.md) | `memory-parse.ts` 忽视代码围栏并拍平缩进，行内删改会删错嵌套兄弟项并破坏层级 | 2026-12-23 |
| [BUG-997](BUG-997-memhub-409-load-latest-stale-draftsha.md) | Memory Hub 遇 `409` 点击「载入最新」未更新 `draftShas`/`draftText`，陷入永久 409 死循环 | 2026-12-23 |
| [BUG-998](BUG-998-cabinet-panel-savefile-stale-sha-and-draft-loss.md) | `cabinet-panel.tsx` `saveFile` 丢弃服务端返回的 `sha256` 且在途键入会被无条件清空 | 2026-12-23 |
| [BUG-999](BUG-999-seat-mutate-missing-expected-revision.md) | 席位修改请求缺失 `expectedRevision`，陈旧页签保存会静默覆写他端收紧的安全边界 | 2026-12-23 |
| [BUG-1000](BUG-1000-api-set-turn-intent-concurrency-race.md) | `api.ts` `setTurnIntent` 并发回滚与整表覆盖竞态会静默抹掉已提交意图 | 2026-12-23 |
| [BUG-1001](BUG-1001-routines-commitments-silent-error-empty-lie.md) | `routines-panel.tsx` `refreshCommitments` 吞掉全部读取错误并谎报「暂无待跟踪的承诺事项」 | 2026-12-23 |
| [BUG-1002](BUG-1002-reader-tab-stale-truncated-and-subfile-wipe.md) | `reader-tab.tsx` 源读取失败残留旧 `sourceTruncated` 警告；子文件错误销毁多文件 tab 切换栏并清缓存 | 2026-12-23 |
| [BUG-1003](BUG-1003-reader-sr-only-false-fail-label.md) | `source-linked-reader.tsx` 向无障碍树把所有 `seat-declared` 与中性行朗读为「失败 / Fail」 | 2026-12-23 |
| [BUG-1004](BUG-1004-reader-model-unsafe-scheme-and-tilde-fence.md) | `reader-model.ts` 把 `javascript:`/`data:`/`vbscript:`/`file:` 当作本地引用提取，且忽略 `~~~` 波浪号围栏 | 2026-12-23 |
| [BUG-1014](BUG-1014-retry-each-bypasses-static-guard.md) | `it.each` 等链式调用的 `{ retry: N }` 逃过禁 retry 静态守卫，失败重试后整轮报绿 | 2026-12-25 |
| [BUG-1015](BUG-1015-asset-discipline-baseline-missing-fail-open.md) | `asset-discipline.baseline.json` 缺失时资产棘轮整段被跳过，删基线即关掉守卫 | 2026-12-25 |
| [BUG-1016](BUG-1016-fail-open-ratchet-misses-early-return-shape.md) | fail-open 棘轮只认显式 `else`/三元，`if (kind === 'ok') return value` 后接空 `return` 的常见形状完全漏检 | 2026-12-25 |
| [BUG-1017](BUG-1017-ci-commit-evidence-first-push-only-last-commit.md) | CI 首次推送新分支时 commit-evidence 只检查 `HEAD~1..HEAD`，同批更早提交不查 | 2026-12-25 |
| [BUG-1018](BUG-1018-merge-commit-bypasses-commit-evidence.md) | merge commit 绕过 commit-evidence——CLI 的 `git show --name-only` 对合并提交返回空文件表，CI 又用 `--no-merges` 跳过 | 2026-12-25 |
| [BUG-1019](BUG-1019-markdown-comment-fence-swallows-verification.md) | HTML 注释里的围栏起始行会开启永不闭合的围栏，吞掉之后的断链、占位符与 memo 结构 | 2026-12-25 |
| [BUG-1020](BUG-1020-markdown-multiline-link-ref-definition-false-green.md) | CommonMark 跨行链接引用定义不被识别，坏引用式链接静默假绿 | 2026-12-25 |
| [BUG-1021](BUG-1021-deliverable-attribution-from-any-tool-args.md) | 任意工具参数里的 deliverable 路径都被当「产出归属」证据，读一下别事项的交付包就错归给自己 | 2026-12-25 |
| [BUG-1022](BUG-1022-revise-memory-user-explicit-origin-bypass.md) | `revise_memory` 把模型改写文本标成 `origin: 'user-explicit'`，绕过 BUG-977 的 sleep 升级来源闸门 | 2026-12-25 |
| [BUG-1023](BUG-1023-ftps-sftp-backslash-authority-ssrf-bypass.md) | `ftps:`/`sftp:` 反斜杠 authority 在改写成 `https:` 后换主机，绕过 SSRF 双层检查 | 2026-12-25 |
| [BUG-1024](BUG-1024-protocol-relative-idn-fullwidth-percent-host-ssrf.md) | 协议相对 URL 的主机正则漏掉 WHATWG 归一化后的 IDN/全角/百分号编码/下划线主机，SSRF 层 1/2 均跳过 | 2026-12-25 |
| [BUG-1025](BUG-1025-unkeyed-path-scan-ignores-object-keys.md) | 未键名路径/URL 扫描只看 `Object.values`，敏感路径放在对象 key 即绕过 5a/5c/5d 与 SSRF | 2026-12-25 |
| [BUG-1026](BUG-1026-tool-policy-pathargs-ignored-on-non-mcp-tools.md) | `ToolPolicy.pathArgs` 只在 `mcp__*` 工具上生效，非 MCP 工具声明了也被静默忽略 | 2026-12-25 |
| [BUG-1027](BUG-1027-bootstrap-stop-stale-pid-kills-unrelated-process-group.md) | bootstrap `--stop` 只信 pid 文件、不校验进程身份——重启后 PID 复用会 SIGTERM 无关进程组 | 2026-12-25 |
| [BUG-1034](BUG-1034-memory-inline-edit-load-latest-targetline-stale.md) | Memory Hub 行内编辑「载入最新」只换 SHA、不重锚 `targetLine`，之后每次保存都 409 `target_missing` | 2026-12-25 |
| [BUG-1028](BUG-1028-markdown-link-regex-commonmark-parse-gaps.md) | `extractMarkdownLinks` 的扁平正则不懂 CommonMark 的嵌套标签/括号目的地/转义，链接门禁既假绿又假红 | 2026-12-25 |
| [BUG-1029](BUG-1029-nightly-invariants-trace-vocabulary-blind.md) | `nightly-invariants` 的离线 LTL 检查器对真实会话日志失明——事件名/dispatch 相位/结束标记全是自造词 | 2026-12-25 |
| [BUG-1030](BUG-1030-e2e-eval-shallow-checkout-pin-unreachable.md) | 定时 L4 live eval 在 `actions/checkout` 默认浅克隆下必红——`prompt_sha` 不在对象库，pin 可达性检查 exit 1 | 2026-12-25 |
| [BUG-1031](BUG-1031-dispatch-fifo-promotion-misattributes-reply.md) | `cleanupDispatchTracking` 把队列里的下一张派单直接升 running 并绑 active，下一回合是真人/例程消息时被写成「已完成」且真回复永久丢失 | 2026-12-25 |
| [BUG-1032](BUG-1032-routine-disable-swallows-schedule-delete-failure.md) | 停用例程时底层 `schedule.edit(delete)` 失败被吞——`toggleRoutine` 返回成功并丢掉 `scheduleId`，原生定时例程继续触发 | 2026-12-25 |
| [BUG-1033](BUG-1033-seat-edit-revision-conflict-refresh-never-rebinds.md) | 席位编辑遇 `revision_conflict` 后「刷新」不重绑 `expectedRevision`，永远 409 只能丢草稿 | 2026-12-25 |
| [BUG-1035](BUG-1035-ambient-dock-prune-approve-one-click.md) | AmbientDock「批准」对 prune 成长提案一键删技能，绕过 Memory Hub 的二次确认 | 2026-12-25 |
| [BUG-1036](BUG-1036-eval-negative-control-allows-noop-pass.md) | `auditEvalCases` 允许没有正向里程碑的负控——空操作 trace 也能把 negative-control 判成 PASS | 2026-12-25 |
| [BUG-1037](BUG-1037-protection-floor-negative-coverage-only-grep.md) | 「每道门都有负控覆盖」的 protection-floor 只是 grep 标识符，注释/字符串/正向调用都算覆盖 | 2026-12-25 |
| [BUG-1038](BUG-1038-migrate-desk-follows-destination-symlink.md) | `migrateDeskContents` 只查源树软链、不查目标目录既有软链——搬家可把机密交付物写到工作台外 | 2026-12-25 |
| [BUG-1039](BUG-1039-sensitive-brief-home-profile-path-variants-missed.md) | 跨席敏感简报检测漏 `$HOME` / `%USERPROFILE%` / `/root` 路径与 `~/.npmrc` 等凭据名，clean-query 直接放行 | 2026-12-25 |
| [BUG-1040](BUG-1040-root-fallback-wait-timeout-loses-reply.md) | root-session fallback 的 `wait:true` 同步派单超时/中止后把派单标成终态并清 active——专席仍在跑的回合结束后结果永久丢失 | 2026-12-25 |
| [BUG-1041](BUG-1041-dream-lossless-clean-not-idempotent.md) | `computeDeterministicLosslessClean` 不幂等——同一文件连续两次 DREAM 自动整理会再删一层 | 2026-12-25 |
| [BUG-1042](BUG-1042-memory-guard-crlf-bypass.md) | `edit` 的 MEMORY.md 200 行/25KB 守卫不归一化 CRLF——多行 `old_string` 匹配失败即放行超限写入 | 2026-12-25 |
| [BUG-1043](BUG-1043-citations-section-anchor-accepts-fenced-heading.md) | `checkCitations` 的 `#section=` 锚点校验不认围栏——代码块里的标题也能让引用通过（假绿） | 2026-12-25 |
| [BUG-1044](BUG-1044-routine-spec-change-leaves-duplicate-live-schedules.md) | 例程规格变更「建新删旧」时删旧失败——新旧两条 `[Routine]` 日程同时 active，例程被触发两次 | 2026-12-25 |
| [BUG-1045](BUG-1045-second-waiting-approval-does-not-wake-caller.md) | 同一派单第二次进入 `waiting_approval` 时不再唤醒调用者——`waitingNoticeSent` 在 resume 时未清 | 2026-12-25 |
| [BUG-1046](BUG-1046-sleep-escalation-greedy-cluster-order-dependent.md) | sleep 跨会话升级的贪心聚类先占用同会话样本——本可成立的跨会话规则永不触发（顺序依赖） | 2026-12-25 |
| [BUG-1047](BUG-1047-overdue-commitment-cancel-one-click-no-confirm.md) | 到期待复审区「作废」一键即取消，普通承诺同操作需二次点击 | 2026-12-25 |
| [BUG-1048](BUG-1048-expired-fail-open-exemption-silently-allowed.md) | 基线里已有额度的站点上，过期 `fail-open-ok` 被静默放行——TTL 失效 | 2026-12-25 |
| [BUG-1049](BUG-1049-wake-counter-reset-overwritten-by-inflight-flush.md) | `onHumanMessage` 的唤醒熔断重置被在途 `runFlushSettlements` 覆盖——人类新消息后的下一次回传被误熔断 | 2026-12-25 |
| [BUG-1050](BUG-1050-pin-memory-tilde-fence-not-stripped.md) | `pin-memory` 的代码块剥离只认三反引号，`~~~` / 4+ 围栏内容仍被钉进记忆 | 2026-12-25 |
| [BUG-1051](BUG-1051-reader-truncation-splits-surrogate-pair.md) | `readDeliverableFile` 的 262,144 字符截断按 UTF-16 码元切，切出孤立高代理 | 2026-12-25 |
| [BUG-1052](BUG-1052-markdown-safe-tilde-fence-rendered-as-prose.md) | 客户端 `MarkdownSafe` 只认三反引号围栏，`~~~` / 4+ 围栏内的代码被当正文渲染 | 2026-12-25 |
| [BUG-1053](BUG-1053-reader-facts-include-html-comment-text.md) | 客户端 reader 的事实抽取不剥 HTML 注释，宿主门禁剥——注释文字被当「事实」展示 | 2026-12-25 |
| [BUG-1054](BUG-1054-deliverable-bundle-primary-content-truncated-no-flag.md) | `DeliverableBundleView.primaryContent` 静默截断，且投影类型没有 `truncated` 字段 | 2026-12-25 |
| [BUG-1055](BUG-1055-project-economics-skill-requires-absent-cabinet-calc.md) | `project-economics` 技能在默认 `cabinet-general` 主理人可见，却要求调用该席没有的 `cabinet_calc` | 2026-12-25 |
| [BUG-1056](BUG-1056-knowledge-index-schema-rejects-host-fields.md) | knowledge-index JSON Schema 把宿主自写的 `index.yaml` 字段 `untrustedFiles` / `fileSources` 判为非法 | 2026-12-25 |
| [BUG-1057](BUG-1057-reader-retry-reloads-previous-primary-file.md) | Reader 子文件 404 后「重试」重载上一份 primaryFile，不是失败的子文件 | 2026-12-25 |
| [BUG-1058](BUG-1058-kb-search-stale-response-after-query-change.md) | KB 试搜的旧响应在查询已改后写回——输入框显示新词却展示旧词命中 | 2026-12-25 |
| [BUG-1059](BUG-1059-growth-card-drops-confidential-badge-when-both-risks.md) | 外源+涉密双风险成长提案在 Memory Hub 卡片只显示外源徽标 | 2026-12-25 |
| [BUG-1060](BUG-1060-inline-fenced-json-after-prose-regressed.md) | R7 共用 fence 解析器后，散文之后的「行内 JSON 围栏」不再被识别——HTTP-200 静默失败告警回归漏报 | 2026-12-25 |
| [BUG-1061](BUG-1061-growth-corrupt-ledger-silent-empty-state.md) | `growth-proposals.json` 损坏时 `/api/cabinet.state` 静默投影为 `growthProposals: []` 且无 error 标记 | 2026-12-25 |
| [BUG-1062](BUG-1062-eval-pin-staleness-ignores-working-tree.md) | eval pin 新鲜度只看 `git diff promptSha..HEAD`（已提交历史），工作区未提交的 prompt/技能改动不触发 pin 过期 | 2026-12-25 |
| [BUG-1063](BUG-1063-eval-watch-paths-miss-tool-descriptions.md) | `EVAL_PROMPT_WATCH_PATHS` 只有 5 条手写路径，漏掉真正模型可见的 tool description 与 `system-prompt/assemble` 过滤 | 2026-12-25 |
| [BUG-1064](BUG-1064-gen-fail-open-baseline-launders-expired-exemptions.md) | `gen-fail-open-baseline.ts` 把已过期的 `fail-open-ok` 豁免当历史债务写进基线——续 `_meta` 后跑一次生成器即洗白 | 2026-12-25 |
| [BUG-1065](BUG-1065-eval-dataset-sha-contract-not-implemented.md) | `docs/testing.md` 的 L4 契约要求 `eval_dataset_sha` 三重钉，但 `suite.yaml` 与 `checks/eval` 完全没有数据集哈希 | 2026-12-25 |
| [BUG-1066](BUG-1066-fail-open-ratchet-misses-type-asserted-empty-values.md) | fail-open 棘轮不识别 `[] as T` / `[] satisfies T` / `[]!` 等带类型断言的空值 | 2026-12-25 |
| [BUG-1067](BUG-1067-fail-open-ratchet-exempts-compound-not-absent-guards.md) | 复合条件 `kind !== 'ok' && kind !== 'absent'` 被整类豁免，空返回/undefined 分支不再被棘轮看见 | 2026-12-25 |
| [BUG-1068](BUG-1068-raw-fs-ratchet-misses-nonliteral-dynamic-imports.md) | raw-fs 棘轮漏掉非字面量说明符的动态 `import()`、`module.require` 与 `import = require` | 2026-12-25 |
| [BUG-1069](BUG-1069-raw-fs-ratchet-flags-type-only-imports.md) | raw-fs 棘轮把 `import type` / 内联 `type` 说明符当作真实 `node:fs` 导入（假红） | 2026-12-25 |
| [BUG-1070](BUG-1070-mistake-classes-audit-accepts-empty-classes.md) | `mistake:classes` 对水位线后 `classes: []` 的空声明不报问题（账本审计假绿） | 2026-12-25 |
| [BUG-1071](BUG-1071-eval-sdk-disabled-assertion-only-checks-id.md) | eval-sdk「剥离根平面工具」的守卫只查 `id: '<tool>'` 字符串，`disabled: true → false` 仍绿 | 2026-12-25 |
| [BUG-1072](BUG-1072-cpu-budget-wiring-assertion-source-substring.md) | CPU 预算接线断言是源码 `toContain('lowerProcessPriority()')`，删掉真实调用只留注释仍绿 | 2026-12-25 |
| [BUG-1073](BUG-1073-docs-claim-all-scenarios-have-workspace-expected.md) | docs 宣称 4 条 scenario 都含 `workspace.expected/` 世界核验，实际只有 2/4 有 | 2026-12-25 |
| [BUG-1074](BUG-1074-host-tool-inventory-regex-only-single-quote-name-first.md) | host-tool-contract-inventory 的「100% 登记」是只认单引号 + name-first 的源码正则，换写法的新工具不可见 | 2026-12-25 |
| [BUG-1075](BUG-1075-double-slash-commitments-bypasses-unkeyed-fence.md) | `shared//commitments.md` / `shared/./commitments.md` 未识别为本地路径，绕开未键名 MCP 写围栏 | 2026-12-25 |
| [BUG-1076](BUG-1076-gate10-require-tmpdir-regression.md) | Gate 10 AST 改写退化——`const o = require('node:os')` / 动态 import 的 `o.tmpdir()` 不再被拦 | 2026-12-25 |
| [BUG-1077](BUG-1077-gate01-variable-spec-dynamic-import-regression.md) | Gate 1 AST 改写退化——变量/模板动态 import 的 `@deepseek-ai/*` 不再被拦 | 2026-12-25 |
| [BUG-1078](BUG-1078-untrusted-memory-url-misses-single-label-host.md) | `hasUntrustedUrl` 漏单段主机名的协议相对 URL，污点记忆提案可写入裸内网 URL | 2026-12-25 |
| [BUG-1079](BUG-1079-kb-search-dedupe-ignores-collection-id.md) | KB 试搜去重键忽略 `collectionId`，跨集合同路径同行命中被吞 | 2026-12-25 |
| [BUG-1080](BUG-1080-english-search-title-drops-shortcut-hint.md) | 英文搜索按钮 title 丢掉快捷键提示 | 2026-12-25 |
| [BUG-1081](BUG-1081-multiline-inline-code-still-parsed-as-link.md) | 行内代码跨行时仍被当链接——合法文档被 `checkRelativeLinks` 误报断链 | 2026-12-25 |
| [BUG-1082](BUG-1082-container-fences-and-indented-code-not-modeled.md) | blockquote / 列表内围栏与 4 空格缩进代码未建模——代码示例被当链接，blockquote 引用定义又假绿 | 2026-12-25 |
| [BUG-1083](BUG-1083-body-status-void-not-recognized-regression.md) | 正文 `## 状态` 下的 `状态：已作废` 不再被判关档（BUG-982 收紧的回退） | 2026-12-25 |
| [BUG-1084](BUG-1084-omitted-cells-sentinel-exceeds-maxchars.md) | `omittedCells` 哨兵在 `maxChars` 用满后仍追加——输出超过声明上限 | 2026-12-25 |
| [BUG-1085](BUG-1085-j6-delegate-menu-closed-during-onboarding-inert.md) | J6 委派菜单在 onboarding 退出期被 inert 关闭，默认 nice 下 pnpm e2e 高频失败 | 2026-12-25 |
| [BUG-1086](BUG-1086-walk-dirty-composer-loses-text-onboarding-inert.md) | walk:dirty 冷启动点 composer 丢字（onboarding inert 未释放），6–7 项级联失败 | 2026-12-25 |
| [BUG-1087](BUG-1087-walk-dirty-session-reference-released.md) | walk:dirty 专席 1v1 后回主场失败（session reference is released），reader/geometry 级联失败 | 2026-12-25 |
| [BUG-1088](BUG-1088-matters-corrupt-state-silent-empty.md) | matters.json 损坏重启后状态 API 200 返回 matters: []，界面静默空账 | 2026-12-25 |
| [BUG-1089](BUG-1089-j12-double-click-single-flight-has-no-assertion.md) | J12 的「double-click single-flight」只记绿没有断言，元素缺失也照样 ok | 2026-12-25 |
| [BUG-1090](BUG-1090-checks-v2-gates-timeout-under-load.md) | 共享主机负载下 test:checks 的 v2-gates 一例 116s 超时，单文件重跑 65/65 通过 | 2026-12-25 |
| [BUG-1091](BUG-1091-shared-host-load-full-check-flakes.md) | 共享主机重负载下全量 check 每次 1–2 例不同测试 flake，单文件重跑均绿 | 2026-12-25 |
| [BUG-1092](BUG-1092-brain-hooks-read-safe-utf8-silently-empties-write-path.md) | `brain-hooks.ts` `readSafeUtf8` 在写路径上把读错/软链失败静默折叠为空串 | 2026-12-26 |
| [BUG-1093](BUG-1093-verification-receipts-and-ifc-audit-skip-entry-validation.md) | `loadReceiptsMap` 与 `readIfcAuditEntries` 磁盘边界缺少字段级校验（盲 cast / 撒谎守卫） | 2026-12-26 |
| [BUG-1094](BUG-1094-ledger-savers-quarantine-instead-of-aborting-on-escaped-or-unreadable.md) | `saveDispatchRecords` / `saveMemoryProposals` / `saveConflicts` 对 `escaped` / `unreadable` 未 fail-closed 抛错 | 2026-12-26 |
| [BUG-1097](BUG-1097-dispatch-note-tool-result-dead-code-and-misclassified-verify-failure.md) | `noteDispatchToolResult` 读取不存在的 `ToolResultMessage.name` 致运行态死代码且误判 `verify_deliverable` 失败态 | 2026-12-26 |
| [BUG-1095](BUG-1095-eval-exam-word-leak-and-coached-negative-control-prompts.md) | `checks/eval/` 考场词守卫分裂漏词、种子标题泄漏 `评测` 且多条负控/红线题面泄题 | 2026-12-26 |
| [BUG-1096](BUG-1096-asset-discipline-regex-misses-mid-name-round-slice-and-describe-bug-titles.md) | `asset-discipline` 正则漏检 10 个中间含轮次/切片名测试文件与 `describe('BUG-NNN')` | 2026-12-26 |
| [BUG-1100](BUG-1100-seat-snapshot-invalidation-misses-matter-threads.md) | refreshSeatSnapshot 只按 sessionSeatId/subagent 绑定清理，matter 与 primary-topic 会话解析到主理人但不在绑定里 | 2026-12-27 |
| [BUG-1106](BUG-1106-seat-draft-rebase-loses-concurrent-edit.md) | manifest.revision 变化只把 draft.baseRevision 改成新值并保留旧字段；保存用新 revision 通过 optimistic lock | 2026-12-27 |
| [BUG-1113](BUG-1113-seat-edit-wipes-routing-cannothandle-typicaloutputs.md) | 客户端只从草稿 whenToConsult 重建 routing（只含该字段），还总是发送 routing；host 按整块替换 parseRoutingContract，其它路由字段丢失且 UI 无字段可恢复 | 2026-12-27 |
| [BUG-1119](BUG-1119-seat-disable-allowed-while-busy.md) | toggle-disabled 分支无 isSeatBusy 校验（update 的安全边界改与 rotate 都有）；停用后已有任务照跑，UI 说「从调度中移除」 | 2026-12-27 |
| [BUG-1099](BUG-1099-matters-corrupt-startup-kills-cabinet-host.md) | readValueOrAbsent 在启动的 reloadMattersAndBindings 抛出；插件激活失败，上一轮加的 mattersError 提示不可达 | 2026-12-27 |
| [BUG-1101](BUG-1101-delete-routine-ignores-native-schedule-delete-failure.md) | deleteRoutine 先删 routines.json，随后 catch 忽略 schedule.edit(delete) 的 throw/deleted:false 并返回 true | 2026-12-27 |
| [BUG-1104](BUG-1104-reopen-swallows-unarchive-failure.md) | reopenMatterLocked catch 后继续提交非 archived 状态；state GET 的 reconcileActiveMatters 看到仍 archived 的 session 再归档回来 | 2026-12-27 |
| [BUG-1110](BUG-1110-native-archive-unarchive-race-rearchives-matter.md) | onWorkspaceArchiveDomainChanged 在读 prevArchivedSids 时提前推进；unarchive 在 consolidation 窗口内不会触发 reopen，pending close 之后仍写 archived | 2026-12-27 |
| [BUG-1098](BUG-1098-memhub-forget-after-edit-resurrects-old-line.md) | 行内 edit 生成 applied proposal 后，忘掉同名条走 proposal revert 恢复 beforeSnapshot（旧文本），不是删除当前条 | 2026-12-27 |
| [BUG-1102](BUG-1102-dream-supersede-optional-growth-not-persisted.md) | nextGp.length === existingGp.length 且无新发布时跳过 saveGrowthProposals，只改了 status 的 supersede 丢失 | 2026-12-27 |
| [BUG-1103](BUG-1103-dream-queued-force-dropped.md) | pendingRequest 不存 force；queued force 丢失，due 评估退化为 unchanged_since_last_run（manual bypass 仍会启动） | 2026-12-27 |
| [BUG-1107](BUG-1107-playbooks-stale-after-skill-approval.md) | skillsState 只在 idle 时加载；审批路径只在 lens==='playbooks' 时 loadSkills，切过去不刷新 | 2026-12-27 |
| [BUG-1116](BUG-1116-dream-details-stale-response-overwrites-newer.md) | refreshDetails 只看 aliveRef，而 effect 重跑时 aliveRef 又设 true；前一次在途 GET 晚到会把 running 状态回滚 | 2026-12-27 |
| [BUG-1108](BUG-1108-ambient-dock-action-error-sets-board-load-error.md) | AmbientDock.run 的 catch 调 store.setError；board/progress 的 state.error 被当数据加载失败展示，直到下一轮轮询 | 2026-12-27 |
| [BUG-1114](BUG-1114-default-reader-open-misattributes-readme-receipt-to-primary-file.md) | reqFile 未传时 activeFileName undefined，BUG-909 的文件名对账被绕过；bundle.primaryFile 是另一份 md 却显示 README 的 host-recomputed 行 | 2026-12-27 |
| [BUG-1115](BUG-1115-reader-reopen-resets-selected-subfile.md) | navigation.revision 变化时 loadDeliverable(tgt.dir,tgt) 不传当前文件；sameSnapshot 因 primaryFile 不同为 false → 清 sourceLines/activeFactId | 2026-12-27 |
| [BUG-1117](BUG-1117-reader-golden-double-click-cancels-mark.md) | reader-tab 的 toggleReaderGolden/表头按钮没接收 busy；服务端 toggle-golden 是真翻转，两次 POST 都成功 | 2026-12-27 |
| [BUG-1105](BUG-1105-bulk-confirm-all-409-when-every-answer-filled.md) | 循环逐项 answer 后无条件再发零项 bulk answer；宿主对 pendingItems 为 0 抛 409，成功动作以错误 toast 收场 | 2026-12-27 |
| [BUG-1109](BUG-1109-relocate-post-success-panel-guard-is-disposed.md) | then 里先 stopGuard?.() 再把它赋回 relocStopRef 并 setTimeout 调用；已退订的订阅不会重新生效 | 2026-12-27 |
| [BUG-1118](BUG-1118-header-awaiting-pill-always-shown-with-sidebar-expanded.md) | isPrimaryMain 分支无条件渲染 collapsedPill；无 sidebar-collapsed 门；与左栏「手头的事」计数重复 | 2026-12-27 |
| [BUG-1120](BUG-1120-desk-relocate-noop-reports-six-step-success.md) | deskOp 忽略 noop:true，仍把 relocate.state 设 done；cabinet-panel 渲染 6 步搬家完成提示与迁移详情 | 2026-12-27 |
| [BUG-1121](BUG-1121-heading-facts-evidence-collision.md) | 事实与依据 同时是 memo Facts 与证据节：计算步骤被当引用判 missing-local-file | 2026-12-29 |
| [BUG-1122](BUG-1122-fresh-restart-log-inode-race.md) | `pnpm start --fresh` 原地截断 `server.log`，旧 pnpm 包装器补写 ELIFECYCLE 留下 NUL 洞，BSD grep 判为 binary → URL 抓取 TypeError；改为 `rm -f "$log"` 换新 inode + 回归测试 | 2026-12-31 |
| [BUG-1123](BUG-1123-role-click-before-session-list-ready.md) | 幕僚角色行在 session/list 就绪前可点：`sessions.retain` 报 unknown session → 误报「原会话已归档或不存在」且不跳转；未就绪时角色行 disabled（`sessionSummaryReady`）+ client 回归 | 2027-01-01 |

| [BUG-671](BUG-671-tilde-expansion-parsegap-guard-bypass.md) | `~/` 路径未展开 → fence/WriteApprover 被绕过；全入口按 userHome 展开后再判 | 2026-12-20 |
| [BUG-672](BUG-672-double-slash-posix-path-mcp-guard-bypass.md) | 双斜杠 POSIX 路径绕过 unkeyed MCP 路径提取；`^/` 含 `//...` 同判 | 2026-12-20 |
| [BUG-673](BUG-673-external-unkeyed-mcp-newfile-write-bypass.md) | 外联档 unkeyed MCP 写新建文件绕过 5c 白名单；写操作一律受正向白名单 | 2026-12-20 |
| [BUG-674](BUG-674-ssrf-layer2-proxy-parsegap-and-mcp-gap.md) | Layer 2 SSRF DNS 与 dsh-http-proxy 语义分叉；逐 URL 镜像代理决策 | 2026-12-20 |
| [BUG-686](BUG-686-symlinked-authorized-dir-api-bypass-and-boot-brick.md) | seat API authorizedDirs 仅词法校验；改 canonical 校验（与 loader 一致） | 2026-12-20 |
| [BUG-692](BUG-692-assert-allowed-external-root-system-dir-bypass.md) | external root 系统目录仅等值匹配；改子树拒绝并补 `/private/etc` | 2026-12-20 |
| [BUG-693](BUG-693-readonly-authorized-dir-ignored-inside-desk-or-shared.md) | desk 内只读 authorizedDirs 被忽略；移除 inDeskOrOwn 例外 | 2026-12-20 |
| [BUG-694](BUG-694-symlink-traversal-in-fenced-deliverable-calc-and-safe-fs.md) | macOS 前缀下三入口软链逐段检查被跳过；canonical root 对齐的逐段 walk | 2026-12-20 |
| [BUG-713](BUG-713-migrate-desk-uncanonicalized-path-infinite-recursion.md) | migrateDeskContents 未 canonical 比较导致无限递归；canonical 化后 isInsideDir | 2026-12-20 |

| [BUG-676](BUG-676-multi-collection-index-yaml-untrusted-laundering.md) | 多集合 untrustedFiles 落点/基准错位；按 owning entry 相对 collection root 写读并合并 legacy | 2026-12-20 |
| [BUG-677](BUG-677-nested-knowledge-collection-confidential-leak.md) | 嵌套 confidential 集合从父集合泄漏；excludedRoots 隔离父集合枚举与匹配 | 2026-12-20 |
| [BUG-678](BUG-678-knowledge-scope-and-forbidden-dir-covers-bypass.md) | forbidden 根缺 covers 与 shared/seat 入口边界；补 covers + 显式 scope 边界 + 合并磁盘元数据 | 2026-12-20 |
| [BUG-688](BUG-688-ingest-unquoted-yaml-injection-and-failopen-discovery.md) | index.yaml 手拼 YAML + 损坏 fail-open；改 stringify 与 lockedDown 兜底 | 2026-12-20 |
| [BUG-689](BUG-689-multi-collection-filename-collision-escapes-subdir.md) | 子集合重名冲突逃出子目录 / README slug 碰撞；finalRel 保子目录 + README 带父段 | 2026-12-20 |
| [BUG-702](BUG-702-knowledge-index-destroys-foreign-sqlite-db.md) | 外部 SQLite 被当损坏库删除；ForeignKnowledgeIndexError 拒绝并停止重建 | 2026-12-20 |

| [BUG-675](BUG-675-session-reference-guard-sealed-and-taint-bypass.md) | @session 放行 sealed 子代理 / 冷会话 fail-open / 污点漏传；直系也判 sealed + fail-closed + markConfidential | 2026-12-20 |
| [BUG-679](BUG-679-ingest-knowledge-missing-source-taint-check.md) | ingest 源文件路径未分类；补 isConfidentialReadTarget / isUntrustedReadTarget（principalInitiated 保留背书） | 2026-12-20 |
| [BUG-680](BUG-680-remember-and-revise-memory-ignore-confidential-taint.md) | confidentialRead 记忆工具；remember 转 pending + confidentialContext，revise 拒绝 | 2026-12-20 |
| [BUG-681](BUG-681-dream-ingests-sealed-private-skills-into-shared-proposals.md) | DREAM 读入 sealed 私有技能；skills 输入过滤 bundled/shared/primary-owned | 2026-12-20 |
| [BUG-684](BUG-684-approved-external-subagent-dispatch-blocked-by-parent-confidential-taint.md) | 审批放行专席子代理继承父 confidentialRead；effectiveSessionTaint 对绑定专席隔离 | 2026-12-20 |
| [BUG-707](BUG-707-dispatch-error-wakeup-omits-untrusted-wrapping.md) | 派单 error 回复漏 untrusted 包；error 分支同样 wrap | 2026-12-20 |

| [BUG-682](BUG-682-verify-deliverable-forges-host-recomputed-receipt-for-unexecuted-script.md) | 无实算也签 host-recomputed 回执；recomputed===declared 才签 + warnings 提示 | 2026-12-20 |
| [BUG-683](BUG-683-document-reader-inflate-budget-uncharged-dos.md) | inflate 失败不扣预算 ZIP 炸弹重复；catch 扣至 remaining=0 | 2026-12-20 |
| [BUG-704](BUG-704-document-prints-number-sign-inversion-and-yi-rounding.md) | 负金额/负号被当正数、1 亿匹配 100000049；符号归一化 + 单位 1e-9 门槛 | 2026-12-20 |
| [BUG-705](BUG-705-ooxml-parser-turkish-i-desync-namespaced-xlsx-and-truncated-false.md) | XML tag lowercase 偏移/命名空间 xlsx 为空/startLine>1 截断不报；regex 原串匹配 + clipped | 2026-12-20 |

| [BUG-696](BUG-696-dream-recovery-tab-inverted-rollback-semantics.md) | DREAM 回滚按钮发正向重放 + confirmUntrusted 硬编码；新增 resolved_force_reverted 恢复 beforeSnapshot、二次确认 | 2026-12-20 |
| [BUG-697](BUG-697-dream-cancelled-staging-resurrection-and-lease-fencing.md) | DREAM 取消未清 staging/ABORTED 复活/租约围栏不全；清 staging、跳过 ABORTED、generation/expiresAt/activeRunId 校验 | 2026-12-20 |
| [BUG-698](BUG-698-inverse-line-patch-noop-on-autoclean-duplicate-undo.md) | 重复行 auto_clean 撤销 no-op；inverse 不再 existingSet 去重 + 真 noop 报错 | 2026-12-20 |
| [BUG-699](BUG-699-background-consolidation-silent-overwrite-and-heading-delete.md) | 巩固无 contradicts 静默 rewrite / 删 # 标题；冻结冲突 + bullet-only + source.kind 严格 user | 2026-12-20 |
| [BUG-700](BUG-700-memory-anti-injection-and-conflict-delete-bypass.md) | 软连字符与数字 IP URL 注入 + [delete] 误删；Cf 清洗 + URL 分支 + 只删 existingClaim | 2026-12-20 |
| [BUG-703](BUG-703-rule-proposal-revert-deletes-preexisting-standing-rule.md) | alreadyPresent 规则撤回误删原行；appliedNoop 标记 + revert 不删 | 2026-12-20 |
| [BUG-709](BUG-709-source-linked-reader-fails-open-to-green-on-undefined-trust.md) | SourceLinkedReader undefined trust 变绿；仅 host-recomputed 白名单 | 2026-12-20 |
| [BUG-710](BUG-710-inline-growth-card-and-routes-missing-risk-gate-and-validation.md) | 内联 Growth 卡片缺风险确认 / routes edits 校验与 allowedActions；二次确认 + parseGrowthEdits + 视图 | 2026-12-20 |

| [BUG-690](BUG-690-mcp-resource-tool-policy-ignores-deny-and-taint.md) | MCP 资源工具丢显式 deny 且硬编码 read/requiresCleanOrigin:false；显式规则先行 + merge 继承最严 risk/taint | 2026-12-20 |
| [BUG-691](BUG-691-classify-mcp-tool-name-verbs-and-camelcase-gap.md) | MCP 工具名不切 camelCase 且落盘动词误判只读；切词 + write 动词扩表 | 2026-12-20 |

| [BUG-685](BUG-685-blueprint-pack-bypasses-mount-and-authorized-dir-boundaries.md) | 蓝图包可带 authorizedDirs / scope mount；compilePackDirectory 硬拒二者 | 2026-12-20 |
| [BUG-687](BUG-687-import-seat-package-preserves-dispatch-and-retired-sessions.md) | seat package 导入保留 canDispatch/canConsult/retiredSessionIds；导入强制重置/剥离 | 2026-12-20 |

| [BUG-695](BUG-695-headless-guard-fail-open-and-custom-row-id-gaps.md) | headless guard 被 agent undefined 早退短路 + 按 row id 检测/缺 loader fail-open；前置判定 + 按包名 + fail-closed | 2026-12-20 |
| [BUG-708](BUG-708-undisabled-dsh-030-preset-chat-misclassified-as-primary-topic.md) | DSH 0.3.0 preset-chat 未禁 + 非 cabinet 预设回退成 primary-topic；禁 preset-chat + 未知预设 ephemeral | 2026-12-20 |

| [BUG-711](BUG-711-security-gates-false-green-loopholes.md) | Gate 3/4/8e/9 四道假绿：insert 未展平 / !!js disabled / 红线漏 6 条 / 变量名 DSH_HOME 读取；逐条结构化修复 | 2026-12-20 |
| [BUG-712](BUG-712-eval-grader-false-green-and-dag-cutoff.md) | grader isError 假绿、rawArgs 泄密盲区、N>=5 DAG 2N 截断；call/result 关联 + Kahn 拓扑 | 2026-12-20 |

| [BUG-701](BUG-701-skill-frontmatter-failopen-on-invalid-tiers-or-empty-seats.md) | 技能 metadata 非法 tiers/空 seats fail-open + 软链未拦；严格校验拒绝 + lstat 软链拒读 | 2026-12-20 |
| [BUG-706](BUG-706-bootstrap-corrupt-pack-lock-resurrects-on-second-boot.md) | 损坏 .pack-lock.json 先隔离后抛错导致下次复活；保留损坏锁并持续拒种 | 2026-12-20 |

## 冷史归档（L1 / L2）

更早已出树缺陷的区间索引与切分锚点见 [`../ledger.json`](../ledger.json)；按需读取原文请执行 `pnpm backlog:history BUG-<编号>`（或 `pnpm backlog:history -- --list`）。
| [BUG-883](BUG-883-growth-skill-yaml-frontmatter-injection.md) | composeSkillMarkdown 改用 yaml Document + Scalar 安全序列化并校验 targetSeats/targetTiers；HTTP save-skill 与 isGrowthProposalRecord 拒收非法/空串 seatId（`BUG-883`） | 2026-12-23 |
| [BUG-884](BUG-884-growth-prune-symlink-and-arbitrary-advisor-delete.md) | resolveContainedPath 改为逐段 lstatSync/realpathSync 拒软链并移除读侧 mkdirSync 副作用；导出 resolveContainedSkillFilePath 限定 SKILL.md 并复用至 proposeSkill(mode: patch)（`BUG-884`） | 2026-12-23 |
| [BUG-885](BUG-885-growth-lint-cf-and-scheme-bypass.md) | 统一复用 core/brain/proposals.ts 的 stripInvisibleMemoryChars（补 U+034F CGJ）、PROMPT_INJECTION_RE（补 </system> 与 rm -rf）与 UNTRUSTED_URL_RE（不误伤 data: 散文），落盘前剥离隐形字符（`BUG-885`） | 2026-12-23 |
| [BUG-886](BUG-886-ingest-knowledge-case-variant-index-yaml-overwrite.md) | ingestFileIntoKnowledgeDir 改为先 trim 再折小拦截保留名（index.yaml/index.yml/.pack-lock.json/cabinet.yaml 等）；同步修复 findSupersededKnowledgeFile 与 getKnowledgeGaps 大小写折小（`BUG-886`） | 2026-12-23 |
| [BUG-890](BUG-890-untrusted-wrapper-closing-tag-breakout.md) | wrapUntrustedExternalContent 中和载荷内大小写/空白变体的 <untrusted_external_data / </untrusted_external_data 标签并清洗 sourceLabel 的 \r\n\t 与 <>"（`BUG-890`） | 2026-12-23 |
| [BUG-891](BUG-891-kb-search-unframed-path-and-section-heading.md) | kb_search 将 untrusted 命中的 relativePath、sectionPath 与 snippet 整行纳入 wrapUntrustedExternalContent（`BUG-891`） | 2026-12-23 |
| [BUG-887](BUG-887-kb-search-cross-seat-confidential-mount-leak.md) | resolveSeatKnowledgeCollections 纳入 otherSeatsKnowledge（mount 与 shared 跨席地板与 excludedRoots），service.ts 与 pack.ts 同步传递；kb_search 按真实绝对路径复核机密/不可信污点与标签（`BUG-887`） | 2026-12-23 |
| [BUG-888](BUG-888-seat-knowledge-downgrades-pack-or-sibling-mount.md) | resolveSeatKnowledgeCollections 改为单出口顺序无关单调地板 pass（涵盖 discovered/pack/seat/otherSeats），禁止 seat.knowledge 降级或以同 id 覆写 pack 条目（`BUG-888`） | 2026-12-23 |
| [BUG-895](BUG-895-forbidden-authorized-dir-allows-other-advisor-and-audit.md) | isForbiddenAuthorizedDir 对 audit/ 与 advisors/ 补齐 insideOrEqual || covers；service.ts 与 verify-tool.ts 仅对 scope === 'mount' 过滤，保留 BUG-783 合同允许的 shared/knowledge 只读别名（`BUG-895`） | 2026-12-23 |
| [BUG-920](BUG-920-ingest-target-corrupt-index-fails-open.md) | resolveKnowledgeIngestTarget 对损坏 YAML、不可读文件、非对象根及空/全非法 collections[] 统一返回 invalidShape fail-closed（对齐 catalog.ts lockedDown）（`BUG-920`） | 2026-12-23 |
| [BUG-889](BUG-889-matter-specialist-child-cross-tier-reuse.md) | DispatchCoordinator 记录 specialistChildSignatures（覆盖 preset/clearance/capabilities/authorizedDirs/knowledge）并在复用前校验 live 子席签名与 agentPreset，淘汰旧引用并在 agent/disposed 时清理（`BUG-889`） | 2026-12-23 |
| [BUG-892](BUG-892-tool-policy-allows-disabling-untrusted-on-web-mcp.md) | tool-policy 在 clampToPhysicalCeiling 与 mergeMatchingEntries 双端对 browser/web-fetch 渠道及具名/通配匹配的具体 web 工具强制 producesUntrusted = true，ifc-hooks 亦双守（`BUG-892`） | 2026-12-23 |
| [BUG-893](BUG-893-mcp-unkeyed-relative-path-bypass.md) | looksLikeLocalPath 补齐裸相对敏感前缀/控制文件名与 CREDENTIAL_PATH_SEGMENTS 检测，并导出复用 isSensitiveEnvBasename（消除重复正则与 .env.example 误报）（`BUG-893`） | 2026-12-23 |
| [BUG-894](BUG-894-mcp-non-http-schemes-bypass-ssrf-and-confidential-gate.md) | guard/paths 统一扩充 gophers?/dict/ldaps? 硬拒、ws(s):/ftp(s)/sftp/协议相对 host SSRF 预检与 confidentialRead 外发阻断，收紧协议相对正则避免误伤 //TODO 注释，并对齐 read_mcp_resource（`BUG-894`） | 2026-12-23 |
| [BUG-896](BUG-896-taint-tracker-eviction-and-corrupt-fail-open.md) | TaintTracker 区分 ENOENT 与损坏/读错（EISDIR 等）进入 fail-closed 模式且不覆写损坏 sidecar，host 启动记录 error 告警；支持 protectedSessionIds 豁免活跃会话 LRU 驱逐并刷新内存 updatedAt（`BUG-896`） | 2026-12-23 |
| [BUG-897](BUG-897-ssrf-layer2-dns-error-fails-open.md) | Layer-2 SSRF DNS 预检仅针对网络解析协议（http/https/ws/wss/ftp/ftps/sftp/gopher/gophers/dict/ldap/ldaps）执行，解析异常 fail-closed 拒绝并落盘 audit + trace + warn；同步涵盖 MCP_RESOURCE_TOOLS（`BUG-897`） | 2026-12-23 |
| [BUG-898](BUG-898-recursive-search-misses-untrusted-reverse-containment.md) | host 新增 getUntrustedRootsForTaint 单一事实源（attachments、desk/inbox、external-untrusted authorizedDirs、不可信集合与可信集合内 untrustedFiles 精确路径），ifc-hooks 对递归 grep/glob 做对称反向包含标污（`BUG-898`） | 2026-12-23 |
| [BUG-899](BUG-899-turn-write-budget-parallel-bypass.md) | TurnWriteBudget 新增按 callId 跟踪的 inFlight 并发写预留，evaluatePreExecute 计入 current + reserved，preAuthorizedOverflow 亦预留，tools/result 与 recordCommittedWrite 释放，agent/disposed 清理（`BUG-899`） | 2026-12-23 |
| [BUG-900](BUG-900-session-ref-and-verify-taint-upward-gap.md) | read_document 补齐 expandTildePath；verify_deliverable 对目标文件自身与引用同时传播机密与不可信污点至自身及祖先；sessionReferenceResolver.prepare 补齐 taintAncestors（`BUG-900`） | 2026-12-23 |
| [BUG-901](BUG-901-headless-guard-accepts-disabled-system-prompt.md) | headless-guard 忽略 disabled: true 的 system-prompt 行，要求 activeSystemPromptCount === 1 且 personaMatches 为 true（无 config 时复位为 false）（`BUG-901`） | 2026-12-23 |
| [BUG-902](BUG-902-apply-patch-path-not-trimmed-and-run-code-unsafe-case.md) | scanApplyPatchPaths 仅 trimStart 后再匹配前缀并 trim 提取路径（防止纯空白补丁头跳过），guard 与 tool-policy 对 run_code_unsafe 大小写不敏感拦截（`BUG-902`） | 2026-12-23 |
| [BUG-909](BUG-909-deliverable-receipt-stamped-on-other-bundle-file.md) | readMatchingHostVerificationReceipt 校验 entry.fileName 与显式 activeFileName 一致；handleDeliverable 仅在显式 ?file= 视图传 reqFile，列表视图保持包级已核验状态（`BUG-909`） | 2026-12-23 |
| [BUG-914](BUG-914-citation-resolve-vs-check-parsegap.md) | citations.ts 导出 resolveCitationWorkspacePaths 返回全部合法候选；verify-tool.ts 的硬拒与污点循环遍历全部候选（消除 ParseGap）（`BUG-914`） | 2026-12-23 |
| [BUG-915](BUG-915-verification-trust-si-finance-suffix-spoof.md) | SI_FINANCE_SUFFIX_RE 扩展至大小写不敏感 `k/m/b/t/mn/bn/mm`，阻断 `$5k/$5m/$5b/$5T/$5bn/$5mn/$5MM` 误匹配裸 5 伪造 host-recomputed（`BUG-915`） | 2026-12-23 |
| [BUG-916](BUG-916-verification-trust-paren-unit-and-note-marker.md) | normalizeForNumberScan 排除注/表/图/附录/式/条/项/第/Note/Fig/Table 等前缀后的括号编号（含负号与链式 `注(1)至(2)`）并保留括号外万/亿/兆乘数（`BUG-916`） | 2026-12-23 |
| [BUG-917](BUG-917-verification-trust-ym-usdate-and-ratio-parse.md) | DOCUMENT_NUMBER_SCAN_RE 补齐 YYYY-MM（含可选时间后缀）与 MM/DD/YYYY，限定年份 1900..2199、月份 1..12、日期 1..31（`BUG-917`） | 2026-12-23 |
| [BUG-918](BUG-918-ooxml-extract-xml-elements-quadratic-dos.md) | extractXmlElements 遇 close === null 立即 break，根治未闭合 OOXML 标签 O(N²) 阻塞（`BUG-918`） | 2026-12-23 |
| [BUG-919](BUG-919-pdf-non-zlib-0x78-stream-poisons-inflate-budget.md) | extractPdfLines 扩大字典回看至 1024B/obj 边界并校验 RFC 1950 zlib 头，对探测性 zlib 传 `chargeOnDecodeError: false` 不毒死共享预算（保留 `ERR_BUFFER_TOO_LARGE` 与 ZIP `BUG-683` 防护）（`BUG-919`） | 2026-12-23 |
| [BUG-921](BUG-921-kb-index-unbounded-read-and-wal-unlink.md) | index-engine 与 freshness 改用 16 MB 有界分块流式 SHA-256 哈希；index-engine 首句设置 `PRAGMA busy_timeout = 5000`，识别数字 errcode 11/26（排除 5/6），仅在真实损坏时在 openDbInner/search 删库重建（`BUG-921`） | 2026-12-23 |
| [BUG-922](BUG-922-citations-from-record-drops-links-tables-h4.md) | citationsFromRecord 支持 H1–H4 证据段（H5 正确闭合）、matchAll 提取同条多链接与混合纯文本文件引用、并解析 Markdown 表格行（含 `%20`，排除 `Node.js`/`U.S.`/`example.com` 散文误报）（`BUG-922`） | 2026-12-23 |
| [BUG-923](BUG-923-memo-gate-early-break-hides-bare-placeholders.md) | checkDecisionMemo 按偏移排序收集全部占位匹配，按分句/下一占位边界独立判定回填（防止后置 `TBD:` 掩盖前置裸 `X%`，并保留合规 `TBD:` 说明内提及 `TODO` 清单的正常路径）（`BUG-923`） | 2026-12-23 |
| [BUG-924](BUG-924-export-seat-leaks-confidential-seat-knowledge.md) | exportSeatPackage 合并磁盘 index.yaml 与声明式 source.knowledge 密级，并仅逐集合复制安全发现根（绝不整树盲拷泄漏未索引机密兄弟目录）（`BUG-924`） | 2026-12-23 |
| [BUG-925](BUG-925-import-seat-symlink-memory-overwrite-and-routines-wipe.md) | importSeatPackage 对非 ok/非 absent 的 routines.json 全拒，校验 advisors/、targetDir/、skills/、knowledge/ 软链与既有 SOUL/MEMORY/seat.yaml 禁覆盖，并透传可选 boundaries（`BUG-925`） | 2026-12-23 |
| [BUG-926](BUG-926-routines-silent-strip-schedule-and-drop.md) | parseRoutineSpec 拒收非法 schedule（含不支持的 GMT 时区），loadRoutines 使用 lstatSync 区分 ENOENT/软链 escaped/unreadable 与单条损坏 corrupt（`BUG-926`） | 2026-12-23 |
| [BUG-927](BUG-927-matters-load-silently-drops-malformed-records.md) | loadMatters 使用 lstatSync 区分 ENOENT/软链 escaped/unreadable，遇单条非法条目或状态即返回 corrupt（禁止静默丢记录）（`BUG-927`） | 2026-12-23 |
| [BUG-928](BUG-928-growth-telemetry-corrupt-fail-open-wipe.md) | telemetry.ts 新增严格三态 readGrowthTelemetry（拒数组、软链、非 plain object 字段形状），saveGrowthTelemetry 与全部写辅助遇非 ok 拒绝覆写（`BUG-928`） | 2026-12-23 |
| [BUG-929](BUG-929-dream-schema-corrupt-wipes-suppressions-journal-snapshots.md) | addDreamSuppression 遇非 ok/非 absent 抛错拒覆写；appendDreamJournal 纯追加不重写不丢损坏行（readDreamJournal 有界返回 `DREAM_JOURNAL_LIMIT`）；pruneDreamRetention 遇任一未解析 apply 文件跳过快照删除（`BUG-929`） | 2026-12-23 |
| [BUG-930](BUG-930-dream-rebuild-state-advances-watermark-on-degraded.md) | rebuildDreamStateFromDisk 过滤 `r.result?.degraded === true` 并按 `completedAt ?? updatedAt` 倒序挑选 lastTerminal（`BUG-930`） | 2026-12-23 |
| [BUG-931](BUG-931-dream-lossless-clean-deletes-nested-bullets-and-misplaces-undo.md) | computeDeterministicLosslessClean 按 `(section, parentBulletPath, exact-case)` 去重且缩进散文不清空父级栈；applyInverseLinePatch 按 lastIndexOf 将重复行插回同级兄弟旁而非文末（`BUG-931`） | 2026-12-23 |
| [BUG-932](BUG-932-consolidate-delete-prose-bypass-and-append-no-conflict.md) | parseAndApplyConsolidation 仅删除首个匹配且为 bullet 的行（不误删正文/标题），并在 append 分支补齐 findConflictingLine 冲突冻结（`BUG-932`） | 2026-12-23 |
| [BUG-933](BUG-933-dream-validator-weak-evidence-and-ungrounded-contradicts.md) | validateDreamModelOutput 排除 dismissed/reverted 提案语料，要求实质证据（>=4 CJK 或 >=6 字母数字或双混合，拒标点/单字噪声），且显式 contradicts 必须在 targetFile 磁盘行集命中（`BUG-933`） | 2026-12-23 |
| [BUG-934](BUG-934-safe-boundary-fs-throws-enotdir-eacces.md) | SafeBoundaryFs.remove/list/resolveInside 对 lstatSync 包裹 try/catch 将 ENOTDIR/EACCES 转为类型化 unreadable ReadResult（`BUG-934`） | 2026-12-23 |
| [BUG-903](BUG-903-pin-memory-omits-confidential-context.md) | handlePinMemory 同步读取 sessionTaint.confidentialRead 与活跃/历史/子席绑定的 cabinet-sealed 身份，写入 confidentialContext: true（`BUG-903`） | 2026-12-23 |
| [BUG-904](BUG-904-resolve-proposal-allows-confidential-into-shared-kb.md) | resolveProposal 严禁将 confidentialContext: true 的知识提案降级为 public/internal（覆盖 shared 与全部非机密席位目标）（`BUG-904`） | 2026-12-23 |
| [BUG-905](BUG-905-ingest-inbox-missing-containment-and-mutex.md) | workflow-routes.ts 导出 resolveSafeInboxFile（lstatSync 拒软链 inbox 目录 + 双端 isInsideDir）与 inboxDispatchInFlight，growth-routes.ts ingest-inbox 复用并补齐 status !== 'new' 409 检查（`BUG-905`） | 2026-12-23 |
| [BUG-906](BUG-906-dispatch-circuit-broken-settlements-stranded.md) | DispatchCoordinator.onHumanMessage 重置 consecutiveWakes 后立即调用 flushSettlements(sessionId)（带 .catch warn 日志），不再搁浅熔断结果（`BUG-906`） | 2026-12-23 |
| [BUG-907](BUG-907-host-ledgers-corrupt-fail-open-overwrite.md) | brain-routes（handleMemoryProposal/handleMemoryItem/handlePinMemory）、brain-hooks（remember_preference/revise_memory/45s 巩固）、dream-coordinator、routine-coordinator（create/toggle/delete/commitRoutineFields）及 service（commitMatter/removeMatter）写前统一校验非 ok/非 absent 拒写；补齐 suppressions 写前预检消除半写（`BUG-907`） | 2026-12-23 |
| [BUG-908](BUG-908-noop-applied-proposal-revert-deletes-standing-memory.md) | handleMemoryProposal 与 remember_preference/revise_memory 在 changed: false / alreadyPresent 时不标 applied（返回 dismissed / already_present 并补齐渲染分支）；facade 存在且无 linkedApply 时 revert 拒删 409（`BUG-908`） | 2026-12-23 |
| [BUG-910](BUG-910-delete-routine-sync-race-orphan-schedule.md) | RoutineCoordinator.deleteRoutine 纳入 routineSyncInFlight 串行队列并先落盘删除再取消原生调度，防止与 syncRoutineSchedules 竞态留下孤儿任务（`BUG-910`） | 2026-12-23 |
| [BUG-911](BUG-911-legacy-async-dispatch-followup-throw-sticks-active.md) | 旧版根会话异步 cabinet_ask 的 targetAgent.followup(msg) 包裹 try/catch，异常时清理 asyncDispatchIds 并落盘 error 状态同步专事（`BUG-911`） | 2026-12-23 |
| [BUG-912](BUG-912-dream-coordinator-truncated-apply-history-window.md) | MemoryWriteFacade 新增 listAllApplies() 全量读取，DreamCoordinator 全部 3 处逻辑查询（revertRunApplies、needsAttentionCount、publishStagingPlan）消除 100/200 窗口截断（`BUG-912`） | 2026-12-23 |
| [BUG-913](BUG-913-matter-answer-pending-post-await-archived-race.md) | MatterCoordinator.answerMatterPendingItems 在 await resolveAgent 后复检 latest.status === 'archived' 并抛出 409 CONFLICT，杜绝并发归档后重开 30 天窗口（`BUG-913`） | 2026-12-23 |
| [BUG-935](BUG-935-dream-tab-optional-growth-drops-risk-warning.md) | dream-tab.tsx optionalGrowth 补齐 untrusted/confidential 标签并复用 MemoryHubRiskModal（双风险明确合并揭示）；growth-coordinator.ts resolveProposal 强制校验 confirmUntrusted/confirmConfidential（409 fail-closed），growth-routes.ts 严格按 === true 透传（`BUG-935`） | 2026-12-23 |
| [BUG-936](BUG-936-ambient-dock-untrusted-memory-truncated-32-chars.md) | ambient-dock.tsx 将 pending 外源不可信记忆提案对齐冲突/成长卡片口径：按钮文案改为「前往核对」，调用 requestMemoryFocus({ tab: 'remembered' }) 并跳转 MemoryHub 展示全文与 NRiskConfirm，移除 riskPropId 双击盲写（`BUG-936`） | 2026-12-23 |
| [BUG-937](BUG-937-chat-growth-card-bypasses-risk-confirm-modal.md) | growth-slots.tsx 对话内联 GrowthProposalCard 移除裸双击 riskArm，改为挂载 NRiskConfirm（含双风险合并文案）并向服务端透传 confirmUntrusted/confirmConfidential（`BUG-937`） | 2026-12-23 |
| [BUG-938](BUG-938-memory-hub-empty-draft-sha-disables-409.md) | memory-hub-panel.tsx 不再将空串写入 draftShas（改用 recordDraftSha/readExpectedSha 过滤空/空白值，并在 memoryDrafts 持久化 rawKey 与 draftShas），保存后等待 loadAll 返回最新快照再刷新 draftText/draftShas；brain-routes.ts handleFile/handleMemoryItem 对显式空/非字符串 expectedSha256 返回 400 invalid_expected_sha256（`BUG-938`） | 2026-12-23 |
| [BUG-939](BUG-939-persona-editor-overwrites-saved-sha-on-disk-update.md) | cabinet-panel.tsx 草稿缓存增存 baseSha 并维护 diskShaRef，磁盘变更为 v2 后保留 v1 草稿、保留 baseSha（确保 409）并显式置 fileConflict(true)，同步修正提示文案、保存成功清 fileConflict、删草稿回落 diskShaRef（`BUG-939`） | 2026-12-23 |
| [BUG-940](BUG-940-memory-hub-open-raw-editor-discards-dirty-draft.md) | memory-hub-panel.tsx openRawEditor 校验 isReady(key)、拦截 inlineDirty 防静默丢弃、在 sourceDirty 跨文件切换时保留当前文件并触发 discardTarget 确认，raw-back 与 onDiscard 同步收口（`BUG-940`） | 2026-12-23 |
| [BUG-941](BUG-941-dream-tab-conflict-queued-shows-false-success.md) | dream-tab.tsx 采纳 optionalMemory 时检查 res.conflictQueued === true，命中时弹警告 toast 并跳过绿色成功提示（`BUG-941`） | 2026-12-23 |
| [BUG-942](BUG-942-dream-tab-optional-actions-swallow-errors.md) | dream-tab.tsx 抽出 runDreamTask 统一包裹可选记忆/成长采纳、忽略与自动精简撤销，异常时刷新详情并弹警告 toast，untrustedArm 在 finally 复位（`BUG-942`） | 2026-12-23 |
| [BUG-943](BUG-943-reader-tab-keeps-stale-host-recomputed-on-error.md) | reader-tab.tsx loadDeliverable 失败分支不再展开 ...prev，立即递增 sourceReqRef 并清空旧 bundle/verification/script/source 仅保留 target 与 error（`BUG-943`） | 2026-12-23 |
| [BUG-944](BUG-944-reader-wide-view-hides-unverified-warning.md) | source-linked-reader.tsx 将未核验警告显示条件从 !wideView && !isHostVerified 改为 (!wideView || !hasVerHead) && !isHostVerified，宽屏无 verification.json 时仍显式提示未复算（`BUG-944`） | 2026-12-23 |
| [BUG-945](BUG-945-reader-guide-mark-golden-swallows-errors.md) | reader-tab.tsx createRightSidebarGuide 移除 toggle-golden 空 catch，改为 toastWarn(fmtErr(err, lang))；同步将 createReaderTabBody 的 toggleReaderGolden 失败路径统一为 toastWarn（`BUG-945`） | 2026-12-23 |
| [BUG-946](BUG-946-dream-tab-batch-run-id-mismatch.md) | dream-tab.tsx batchRunId 改为 optionalMemories[0]?.dreamRunId ?? optionalGrowth[0]?.dreamRunId ?? details?.status.lastRun?.runId，补 batchCanRevert 避免纯成长轮次误挂撤回按钮，runAction 按 dismissedCount/revertedCount 区分 0 命中警告与真实计数成功提示（`BUG-946`） | 2026-12-23 |
| [BUG-947](BUG-947-handoff-scan-skips-large-shipped-js-bundles.md) | checks/release/handoff-scan.ts 将 MAX_TEXT_BYTES 提至 16 MB、超限文本候选 fail-closed 报错、移除 TEXT_EXTENSIONS 内 NUL 字节跳过并补齐 .map/.svg/.xml/.patch/.npmrc 与 .env.* 候选（`BUG-947`） | 2026-12-23 |
| [BUG-948](BUG-948-e2e-world-runtime-e2e-symlink-bypass.md) | tools/dev/e2e-world.ts assertIsolatedE2ePath 先用 lstatSync 拒绝软链 runtime/e2e 根（含悬空软链），并将 canonicalRoot 钉死在 join(canonicalForContainment(runtimeBase), E2E_ZONE_NAME)；canonicalForContainment 改用 lstatSync + readlinkSync 追踪悬空子软链（`BUG-948`） | 2026-12-23 |
| [BUG-949](BUG-949-stage-isolated-credentials-follows-symlink.md) | tools/dev/lib/dev-credentials.ts stageIsolatedCredentials 先 resolve(targetDshHome) 去尾斜杠再以 lstatSync 拒软链目录与软链 .credentials.yaml，改用同目录独占临时文件（wx, 0600）+ chmod + renameSync 原子写入（`BUG-949`） | 2026-12-23 |
| [BUG-950](BUG-950-bootstrap-cleanup-legacy-path-traversal.md) | packages/dsh-smart-assistant/bootstrap.mjs 抽取共享 validateProfileTarget（PROFILE_NAME/RESERVED_PROFILES/isInsideOrEqual/lstatSync 拒软链）在 --cleanup-legacy 最前端与主流程共用，并抽取 writePatchAtomically 原子写（`BUG-950`） | 2026-12-23 |
| [BUG-951](BUG-951-bootstrap-windows-shell-true-command-injection.md) | packages/dsh-smart-assistant/bootstrap.mjs 新增并导出 buildWindowsSpawnSpec：直连 .js/.cjs/.mjs 走 shell:false + process.execPath；.cmd shim 严拒 [&|<>^%!"\r\n] 并双写尾部反斜杠防关闭引号逃逸（`BUG-951`） | 2026-12-23 |
| [BUG-952](BUG-952-sweep-collect-open-paths-fails-open.md) | tools/maintenance/sweep.ts collectOpenPaths 仅在 status===0 或（status===1 && signal==null && code==null && stderr===''）放行，其余异常（maxBuffer/signal/status>1/stderr/ENOENT）一律 fail-closed 抛错，支持注入 runLsof（`BUG-952`） | 2026-12-23 |
| [BUG-953](BUG-953-gate8-misses-headless-coding-rows.md) | 将 HEADLESS_CODING_ROWS 迁至零依赖纯核 core/ifc/tool-catalog.ts（Node 24 strip-only 兼容）并由 headless-guard.ts 复导出，checks/gates/composition.ts 直接消费单一事实源驱动 Gate 8（`BUG-953`） | 2026-12-23 |
| [BUG-954](BUG-954-env-sh-and-bootstrap-node-range-drift.md) | tools/dev/env.sh、package.json preinstall 与 packages/dsh-smart-assistant/bootstrap.mjs 统一完整 SemVer range 校验（锚定正则、拒空 || 分支与预发布、支持无 PATH node 候选自检并补齐 unset -f _assistant_node_satisfies）（`BUG-954`） | 2026-12-23 |
| [BUG-955](BUG-955-gate4-tier-forbidden-plugin-slugs-incomplete.md) | packages/dsh-smart-assistant/src/core/ifc/tool-catalog.ts 将 dsh-command-compact、dsh-tool-jobs、dsh-tool-workflow、dsh-tool-agent-team 与 dsh-plan-mode 补入三档 TIER_FORBIDDEN_PLUGIN_SLUGS（`BUG-955`） | 2026-12-23 |

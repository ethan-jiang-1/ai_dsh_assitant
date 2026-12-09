---
status: 已结
opened: 2026-12-07
---

# 收口卡：落地 DSH 0.2.2 QA 与端到端工具链二轮补漏（精准 5 件套）

> 立卡：2026-12-07 ｜ 结案：2026-12-07 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 4 切片全量落地并通过 pnpm check（573/573 + 17/17）、pnpm probe:gates（18/18）、pnpm cdp:journeys（12/12）、pnpm walk:dirty 与 pnpm eval replay/noop，vendor/dsh 绝对零改动 ｜ 可关闭：是 ｜ 授权来源：用户指令「你是Owner，你来判断需要拍板的事情，立案并 setup goal 自主落地」

## 外部结果三要素

- **触发**：一轮 DSH 0.2.2 QA 工具链升级（`684e279` + `eaa4b0e`）落地后，二三轮实机探索仍连爆 25 个真实缺陷（`BUG-464..488`，含 P0 `@session` 物理隔离击穿 `BUG-477`），且代码审计在现役工具链中实锤 6 处半落地/假绿/死代码盲洞（详见 [二轮补漏调研正文](../research/261207-dsh-022-qa-round2-gap-audit/261207-dsh-022-round2-escape-and-delta.md)）。
- **用户/维护者得到**（二轮精准补漏 5 件套）：
  1. **门禁止漏 + 4 条零误报静态守卫 + Vitest 进程卫生**（堵住 Gate 8 同义反复、Gate 2 漏 `.tsx`、私 mock 白名单缺口；并入 Cordis YAML `!!js` 语法/元数据守卫、发布包闭合检查、浏览器 `crypto.randomUUID()` & 顶层 `await` 守卫、门禁空语料自保与 Worker 崩退归因；`preload.mjs` 移植代理隔离与防误触官方 `/models`）；
  2. **上游表面闭集雷达**（`assembled-web-boot` 挂极薄只读探针查活 `slots`/`shortcuts`/`contextMenus`/`theme` + 全 8 国语言遍历 + `/dsh/` `baseURI` + `dispose()`；`cabinet-composition` 改用 `bundlePatchPaths` 闭集审计上游新服务防 P0 隔离漏网；CSS `--dsw-*` 令牌与 CSS-module 选择器对账）；
  3. **CDP 单核收口 + DSH 四大浏览器模式移植**（`frozen-journeys-core` 收编回 `cdp-driver` 补齐 `HTTP >= 400` `failedRequests` 绊线；`prefix-proxy.mjs` 真接入浏览器并修复探针根绝对路径；移植 3× WS 闪断恢复、`collectWindowSurface` 拖拽遮挡体检、并发双击单飞与请求预算、`en-US` + `dark` 走查 + 跨面板角标/空态核对 + `withPageStyle` 几何负控；修 `preflight` 404 假绿与 `probe-service` 优先 built `lib/bin.js`）；
  4. **宿主真栈路由/并发 RMW + 多轮不动点扩展**（真实 `WebServer` + `Connection` + `ScheduleService` + `WorkspaceRegistry` 联调与 `/api/cabinet.{file,seat,matter}` 并发 `409` RMW 竞争矩阵；`real-cabinet-harness` 默认 `baseGuards: true` + `.jsonl.zstd` 冷恢复；Rung-5 剧本从 1 条扩至 4 条归一化不动点）；
  5. **活态/离线排障与 Eval 收口**（`tab-diag` 补抓 `console`/WS/Remote mux 报错、`debug.overlay.yml` 冒烟 + `start.sh --debug` + `DSHInspector.getCordisTree`、`launchEnvironmentOf` + `formatSessionMarkdown`、合并重复 zstd 解码器、补全 `instance.mjs` 失效根；`observability.ts` 记录 `effort-override` 有限例外并落地 `plugin:cabinet/lifecycle` 真实发射；修复 `checks/eval/` 过滤 Bug `|| needle.length > 0`、补 `assertConsumed()` 与 opt-in `--judge-calibration` 建议出口）。
- **完成条件**：Slices 1–4 全部落地且经 Prove-it-Red 验收，`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm eval -- --mode replay`、`pnpm eval -- --mode noop` 实跑符合预期，现态文档同步，`vendor/dsh` 绝对零改动。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查 [`docs/testing.md`](../../../docs/testing.md) §五–§八、[`docs/policy.md`](../../../docs/policy.md) 与 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)。继续坚持不引入 Playwright、不加 per-file 100% 覆盖率 KPI、全层禁 retry、不接入外发 OTel 遥测、不将实验包写入生产 `cordis.patch.yml`、不照搬英文硬编码 `verify-client-ui-i18n.ts` 与源码态双轨 `TestClient`。
- **Owner 拍板落地口径**：
  1. Batch 1–3 全量纳入本卡分 4 个切片落地；
  2. `observability.ts` 保留 `plugin:cabinet/effort-override` 有限 fail-safe 例外并更新注释契约，同时在 `roster-bridge.ts` 席位轮转/搬家处真实发射 `plugin:cabinet/lifecycle`；
  3. `checks/eval/lib/judge-calibration.mjs` 作为 opt-in `--judge-calibration <json-path>` 离线建议能力接入 `checks/eval/run.mjs`（`suite.yaml` 保持 `judge.enabled: false`，绝不阻断 PR）。

## 验收标准

1. **Slice 1（Batch 1：门禁止漏 + 4 条静态守卫 + Vitest 隔离 + 上游表面闭集雷达）**：
   - `checks/verify/run.mjs` 修复 Gate 8 `headless.patch.yml` 同义反复与 Gate 2 漏 `.tsx`；`checks/gates/composition.mjs` 落地 Cordis YAML 元数据/`disabled: !!js` 语法守卫、`headless.patch.yml` 上游 ID 对账、`--dsw-*` CSS 变量存在性与 CSS-module `[class*="..."]` 禁令；`checks/gates/architecture-boundary.mjs` 落地浏览器 `crypto.randomUUID()` 禁令、模块顶层 `await` AST 守卫与收紧后的私 mock 禁令；`checks/gates/self-containment.mjs` 落地 `lib/**/*.js` 发布闭合检查；各扫描门禁具备空语料自保；
   - `checks/test/preload.mjs` 清理代理环境变量并拦截非 live 误触官方 `/models`；`checks/test/run.mjs` 输出 Vitest 子进程异常退出诊断；`tests/checks/` 对每条新增守卫均配先红后绿负控用例；
   - `tests/client/assembled-web-boot.{ts,spec.ts}` 挂载只读观测插件审计 `slots` / `shortcuts` / `contextMenus` / `theme` 闭集、遍历 DSH 0.2.2 全 8 国语言、验证 `/dsh/` `baseURI` 与 `dispose()` 清理；`tests/host/cabinet-composition.spec.ts` 用 `bundlePatchPaths` 做真实上游组合闭集审计。
2. **Slice 2（Batch 2：CDP 单核收口 + DSH 四大浏览器模式移植）**：
   - `probes/cdp/frozen-journeys-core.mjs` 收编回 `cdp-driver.mjs` 并启用 `Network.enable` / `failedRequests` 断言；`webui-preflight.mjs` 对 `/api/pluginInventory/list` 404 fail-loud；`probe-service.mjs` 优先 built `lib/bin.js`；
   - `probes/cdp/prefix-proxy.mjs` 真实接入 `webui-frozen-journeys.mjs` 并补 `dropWebSockets()` 完成 3× WS 闪断恢复与冷启/并发 RPC 预算验证；清理探针内根绝对 `fetch('/api/...')`；
   - `probes/cdp/geometry-invariants.mjs` 与 `webui-ux-walk.mjs` 移植 `collectWindowSurface` 拖拽遮挡体检、支持 `--lang en --scheme dark`（并在 `--dirty-seed` 覆盖英文/暗色走查与跨面板角标核对）、在 `tests/checks/` 配 `withPageStyle` 几何负控；实跑 `pnpm cdp:journeys` 与 `pnpm walk:dirty` 全绿。
3. **Slice 3（Batch 3：宿主真栈路由/并发 RMW + 多轮不动点扩展 + 排障/观测/Eval 收口）**：
   - 仅在根 `package.json` `devDependencies` 添加所需 DSH 测试/排障工作区包（`packages/dsh-smart-assistant/package.json` 零污染）；新增真 `WebServer` + `Connection` + `ScheduleService` + `WorkspaceRegistry` 路由与并发 `409` RMW 竞争矩阵测试，修复 `route-invariants-matrix.spec.ts` `schedule.list()` mock 漂移与 `cabinet-routes.spec.ts` `os.tmpdir()` 越界；
   - `real-cabinet-harness.ts` 默认 `baseGuards: true`，补充 `.jsonl.zstd` 持久化冷恢复用例；`tests/fixtures/scenarios/` 从 1 条扩至 4 条归一化不动点剧本（含 `DSH_SNAPSHOT=refresh` 两次零 diff 与 `UNKNOWN_TOOL` 守卫）；清理 `slot-runtime-integration.spec.ts` 无产物代码的孤立 mock 用例；
   - `tools/dev/dev-tab-diag/client.js` 补抓 `console.error/warn`、WS `/api/remote.mux` 错误/异常关闭与 RPC 失败；抽取共享多帧 zstd 解码助手消除 O(N²) 重复；`dev-probe-core.mjs` / `diagnostics-command.ts` 接入可选 `DSHInspector.getCordisTree` 与 `launchEnvironmentOf`；`diagnose-probe.mjs` 支持 `--markdown` 导出；`instance.mjs` 补齐失效根；`start.sh` 支持 `--debug` 且 `debug.overlay.yml` 配无密钥冒烟；`observability.ts` & `roster-bridge.ts` 收口 `effort-override` 文档并真实发射 `plugin:cabinet/lifecycle`；
   - `checks/eval/` 修复 `harness-adapter.mjs:597` 过滤 Bug 与 `assertConsumed()`，接入 `--judge-calibration` 并同步 `README.md` / `suite.yaml`。
4. **Slice 4（现态文档同步、全量验收与归档）**：
   - 同步 `docs/testing.md`、`docs/policy.md`、`probes/cdp/README.md`、`tools/dev/README.md`、`checks/eval/README.md`；
   - `pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty`、`pnpm eval -- --mode replay`、`pnpm eval -- --mode noop` 全数实跑且结论符合预期；`vendor/dsh` 零改动；本卡与研究目录同变更归档。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 | Batch 1：门禁止漏 + 4 条静态守卫 + Vitest 隔离 + 上游表面闭集雷达 | 已完成 | `pnpm typecheck` 0 err；`pnpm test:spec tests/client/assembled-web-boot.spec.ts` 11/11；`tests/host/cabinet-composition.spec.ts` 9/9；`pnpm test:checks` 16 files 124/124；`pnpm verify` 17/17 |
| Slice 2 | Batch 2：CDP 单核收口 + DSH 四大浏览器验证模式移植 | 已完成 | `pnpm typecheck` 0 err；`pnpm test:checks` 16 files 127/127；`pnpm cdp:journeys` 12/12（`/dsh/` prefix-proxy + 3× WS drop recovery + RPC budget，`consoleProblems=0, failedRequests=0, assistantCalls=7`）；`pnpm walk:dirty` green（cross-panel + dark + en-US chrome）；`pnpm verify:fast` 16/16 (1 skipped `--fast`) |
| Slice 3 | Batch 3：宿主真栈路由/并发 RMW + 多轮不动点扩展 + 排障/观测/Eval 收口 | 已完成 | `pnpm typecheck` 0 err；`pnpm test:checks` 16 files 133/133；`pnpm verify` 17/17；`pnpm eval -- --mode replay` 31/31 `pass^3=1.000`；`pnpm eval -- --mode noop` 0/31 pass（零假绿）；4 条 Rung-5 剧本两次 `DSH_SNAPSHOT=refresh` 零 diff |
| Slice 4 | 现态文档同步、全量验证地板与卡/调研双归档 | 已完成 | 同步 `docs/testing.md` / `docs/policy.md` / `probes/{cdp,diagnose}/README.md` / `tools/dev/README.md` / `checks/eval/suite.yaml`；实跑 `pnpm check`（573/573 across 68 files + 17/17 门禁）、`pnpm probe:gates`（18/18 符合预期）、`pnpm cdp:journeys`（12/12）、`pnpm walk:dirty`、`pnpm eval -- --mode replay`（31/31 `pass^3=1.000`）与 `pnpm eval -- --mode noop`（0/31 pass）全绿，零碰 `vendor/dsh` |

## 仍未取

- 无（已由 Owner 本轮拍板并全权授权推进）。

---
status: 已结
opened: 2026-12-22
---

# 收口：独立复核 GAP —— Headless guard 红项归零、真实组合证据与计数 SSOT

> 立卡：2026-12-22 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — fresh `diff-adversary` 初轮 3 P2 全部修复后复审 PASS；独立 `independent-auditor` 复评 **36/36**；`6511ff6` 的 `pnpm check:ci`（1218/1218、17/17、12/12 journeys、walk、pack-parity、release-smoke、upgrade-smoke）与 `pnpm e2e:release` 9/9 绿；CI run `50910671315` success；`vendor/dsh` 零改动 ｜ 结案：2026-12-22
> 授权：用户本轮点名（2026-12-22：「好的，你知道GAP了就弥补这些GAP吧，set up一个goal来修理发现的问题，直到所有的维度回到绿色……静默自主落地，遇到问题自行解决」）。

## 外部结果三要素

- **触发**：独立 subagent 复核把上一轮“全绿”打回 **31/36**：第 3 维红（正确应用 Headless overlay 后 `tool-subagent` 仍 active，被 guard 误判为缺 overlay，所有工具调用被拒）；第 7 维黄（“66 份 client.js”与实际 72 个启用插件不符、1998 表述歧义）；第 10/11 维黄（Headless 没有真实 Loader/ACTIVE/工具证据，`HEADLESS_PLANE` 合成子集漏掉 base 的 `tool-subagent`）。
- **用户得到**：Headless 正确 overlay 真正可用且 guard 能抓缺 overlay 的失败；真实 base+headless+assistant+overlay 组合回归；真实 Headless 工具调用证据；计数与 1998 歧义清零；12 维回到绿色。
- **完成条件**：验收标准全绿，四底线有独立当前 HEAD 证据，`vendor/dsh` 零改动，提交推送并归档本卡。

## 当前情况

上一轮独立复核曾把全绿打回 31/36（组 A 10/12、组 B 11/12、组 C 10/12，1 红 3 黄）；本轮修复后 fresh `independent-auditor` 复评 **36/36（组 A 12/12、组 B 12/12、组 C 12/12），U=0，N/A=0，开发就绪 A**。修复在 `fd4ee0c`，手册在 `6511ff6`；`origin/master` 与本地一致，`vendor/dsh` clean。`pnpm e2e:release` 9/9 绿。

## 已知与未决

- **ADR 三步已过**：已核对 `docs/contracts/{product,presets,security,data-model}.md`、`docs/testing.md`、`docs/policy.md`、`notes/rejected/` 与 `_backlog/triggers.md`。不新增散文数字正则门禁；不引入重框架；`vendor/dsh` 绝对只读。
- **既有语义**：`cabinet-general` 含 `tool-subagent`（spawn）且只禁用 `tool-subagent-fork`。本卡保留这一允许面，修 guard 对共享包名的误判，不通过新增禁用改变 Headless 产品能力。
- **独立对抗复核**：fresh `diff-adversary` 首轮 FAIL，抓到 3 条 P2（共享包缺/畸形 config fail-open、测试把生产清单当 oracle、真实组合断言可假绿）；已逐条修复并补红绿单测/真实缺 overlay 负控，复审 PASS。
- **未决**：无阻断。非阻断观察：最新 with-key live E2E 仍指向旧 sha `6f73c50`；0.5.0 未 tag/GH release，本轮不声称正式发版。

## 方案与取舍

1. **Guard 真假区分**：`HEADLESS_CODING_ROWS` 保持为 overlay 禁用集；共享包 `@deepseek-ai/dsh-tool-subagent` 不再按包名一律判 coding，只把 `provider: fork` 的实例（或 `tool-subagent-fork` 行）算 coding，显式非 fork provider 与自定义 `toolName` 的 spawn 实例允许，缺失/畸形 config fail-closed。其他包的包名检测保留 BUG-695 的改名防线。
2. **单一清单**：guard 导出禁用行清单，测试从该清单断言 `headless.patch.yml` 的 disabled 集，避免 guard/测试/overlay 三份手抄漂移；同步契约文案。
3. **真实组合回归**：新增真实 `base+headless+assistant+shipped overlay` 的 `boot()`（真实 Loader）测试，断言 `headlessStartup` 存在、`tool-subagent` active、`tool-subagent-fork` disabled、`read` 调用成功；用真实 vendor bundle patches，不再用 `HEADLESS_PLANE` 子集作为该结论的唯一依据。
4. **计数与文案**：删除“66 份 client.js”手写计数；把 1998 从活跃文档/注释中移除或注明为需求标识（当前实际 paraphrase 18 条、35 题）。生成物只从源码派生。
5. **验证与收口**：定向红→绿、typecheck、全量 check、release smoke、CI、push；刷新 `_dist` 并归档。

### 不做的事

- 不改 `vendor/dsh`，不调 pin，不改 `ui-sidebar` 或安全/IFC 约束；
- 不为绿而放宽 headless guard 的缺 overlay fail-closed；
- 不删除既有 `roundN-*` 测试资产；
- 不引入新三方依赖。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---:|---|---|---|---|---|---|
| 1 | 正确 Headless overlay 不再被 guard 误拒 | 运行态 | 真实 base+headless+assistant+headless.patch.yml | `composeEntries` 后 `tool-subagent` active、`tool-subagent-fork` disabled；guard undefined；`read` 成功 | 去掉 overlay 或缺 `tool-bash` 仍拒绝；改名 fork 仍识别 | 真实 Loader 测试 + guard 单测 |
| 2 | 缺 overlay 仍 fail-closed，共享包名不误杀 | 安全 | guard 单测与真实组合 | 未应用 overlay 时仍拒绝；`tool-subagent` spawn 允许；`tool-subagent-fork`/`provider: fork` 拒绝 | 改成只看 row id 或去掉全部包名检测 → 负控红 | `tests/host/headless-overlay-guard.spec.ts`、composition |
| 3 | Headless 有真实 Loader/ACTIVE/工具调用证据 | 证据 | 当前 HEAD CI/真实 boot | 真实 headless composition boot；ACTIVE；一次 `read` 工具 `isError=false`，记录 commit | 合成子集或 dump-only 不得充当该证据 | composition/测试台账 |
| 4 | 活跃文档不再写错误 66/含歧义 1998 | 文档 | `docs/testing.md`、client test 注释、eval README/注释 | 实际 client 插件数由组合计算；不再手写 66；1998 消失或明确是需求 ID | 搜索回退即可发现 | `rg` + gate 8/13/16 |
| 5 | 收口完整 | 治理 | `_dist`、归档、CI | 全量 `pnpm check:ci`、`pnpm e2e:release` 绿；`vendor/dsh` clean；`origin/master` 追平；卡片归档 | 任一红不关 | 最终门禁与 CI |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 立卡与复核定性 | 已完成 | 独立 subagent 31/36 记录 + 本卡 |
| S1 guard 修红、共享包名分流、单测红→绿 | 已完成 | `tests/host/headless-overlay-guard.spec.ts` 12/12：共享包仅 `provider: fork` 判 coding，显式 spawn/acp 与自定义 `toolName` 允许，缺失/畸形 config fail-closed；独立 `EXPECTED_HEADLESS_CODING_ROWS` 同时锁 guard 与 overlay |
| S2 真实 Headless 组合 boot + read 回归 | 已完成 | `cabinet-composition.spec.ts` 15/15：真实 `base+headless+assistant+overlay` boot，`cabinetHost` active、guard undefined、`tool-subagent` spawn 行存在、`read` 成功；缺 overlay 的同组合 `read` 被拒；`pnpm check:ci` 187 files / 1218 tests + 17/17 gates + 12/12 journeys + walk + pack-parity/release/upgrade-smoke 绿 |
| S3 文档计数/1998 清理与清单同源 | 已完成 | `rg -n '66 份|66份|66-module'` 与 `rg -n -w 1998` 活跃树 0 命中；真实组合实测 72 个启用 web client（71 上游 + 本仓）；docs/contracts 共享包语义与 guard 对齐 |
| S4 全量/发版/CI/push/归档 | 已完成 | `6511ff6`：`pnpm check:ci` 1218/1218、17/17、12/12 journeys、walk、pack-parity、release-smoke、upgrade-smoke；`pnpm e2e:release` 9/9；CI `50910671315` success；`origin/master` 追平；`_dist` 55 files、sha `7e58caf7…`、`dist-freshness` ok；本卡归档 |

## 关闭条件

验收标准 1–5 全部真跑；切片台账全绿；`审查：agent` 记录实际命令；工作树 clean、远端 SHA 可达、`vendor/dsh` 零改动。满足后翻 `可关闭：是` 并 `git mv` 进 `_backlog/_archive/settled_issues/`。

---
status: 待落地
opened: 2026-12-14
---

# 收口：把复盘找出的残留缺口与两族派生测试资产一次做完

> 立卡：2026-12-14 ｜ 状态：已结 ｜ 类型：未定 ｜ 毕业：做现在 ｜ 去向：none（判据落在 `docs/contracts/security.md`、`docs/contracts/data-model.md`、`docs/testing.md` 与各片测试资产）｜ 可关闭：是 ｜ 审查：agent — 六片全落地，四组负控各见红，`pnpm check` 786/786 + 17/17 门禁、`pnpm e2e` 12/12

## 外部结果三要素

- **触发**：复盘卡 [261214 围栏泄漏复盘](../settled_issues/261214-fence-leak-postmortem-and-adversarial-test-assets.md) 归出五类泄漏面与五个结构性成因；其中 BUG-663/664 已修，但同一批「半截围栏 / 静默降级 / 判据来自实现」形状仍有已知残留，且复盘点名的两族派生资产（状态派生、入口派生）尚未落地。
- **用户得到**：安全与信任接缝不再有一个「换入口/换拼写/换来源就漏」的已知缺口；测试资产里多出两族能自动变红的派生矩阵；每修一处都在 `pnpm check` + `pnpm e2e` 有据可查。
- **完成条件**：本卡「验收标准」全绿；`pnpm check`（含 17 门禁）与 `pnpm e2e` 通过；每片一个提交；不碰 `vendor/dsh`。

## 当前情况

- 已修并归档：[BUG-663](../fixed_bugs/BUG-663-mcp-path-fence-arg-key-blindspot.md)（MCP 路径围栏按键名 → 按值）、[BUG-664](../fixed_bugs/BUG-664-authorized-dirs-load-seam-no-boundaries.md)（`authorizedDirs` 加载接缝边界）。
- 本卡范围内已确认的残留（读码 + 探针，详见各片证据）：

| # | 残留 | 形状 | 影响 |
|---|---|---|---|
| 1 | `deriveIngestTrust` 只对 `sourceKind: 'deliverable'` 认作者档位；外联席位把外源内容写进 `<desk>/inbox/*.md` 后在**干净会话**入库即得 `curated` | 信任洗白（BUG-657/645 的邻居格） | 外源内容进入可信集合，读取不置 `untrustedInput` |
| 2 | `ingest_knowledge` 用 `sourcePath.includes('inbox/')` 判定来源种类 | 字符串启发式（BUG-653 同族） | `deliverables/inbox/x.md` 被当 inbox，信任判定走错分支 |
| 3 | `targetSeatId` 指向无权限/不存在的席位时**静默回落到调用席** | 静默降级（BUG-631/661 同族） | 模型以为归档到 A 席，实际写进自己库 |
| 4 | `resolveSeatKnowledgeCollections` 的 `boundaries` 仍由调用方各给一部分：`pack.ts` 只给 `{dataDir}`、`brain/snapshot.ts` 一个都不给 | 边界分裂（BUG-652 同族） | 校验/预览面接受一个运行期会被丢弃的 mount |
| 5 | `apply_patch` 在工具目录里没有 `write` 标签 | 枚举漏项（BUG-655 同族） | 一旦 `applyPatch: true`，只读席位可改盘 |
| 6 | 增长提案的动作集合由客户端各面板各写一份（`pendingOf` / 回执区） | 状态派生缺失（BUG-662 同族） | 服务端 FSM 一收紧就渲染出必 409 的按钮 |
| 7 | 知识入库的三条入口（工具 / `ingest-deliverable` / `ingest-inbox`）没有同判断言 | 入口派生缺失（BUG-661 同族） | 下次新增入口不会红 |

## 未决与判断（agent 已定，不再等人）

- **信任推导的收紧边界**：作者档位为 `cabinet-external` 时，**任何** `sourceKind` 都只能升不能降（`external-untrusted`）。理由：合同已承认「外联席位的会话天然网页可达」，`deliverable` 只是其中一个物化形态；`inbox`/`attachment` 由外席写入时同样不可担保。代价：外席入库的文档一律以「不可信」呈现，符合其能力边界。
- **入口同判的判据**：同一逻辑输入（同源文件、同 scope、同 confirm）经三条入口必须得到**同 trust / 同 classification / 同落点 / 同可见性**；唯一允许的差异是 `principalInitiated`（人类控制面）带来的「非主理人可写 shared」，并需断言为**仅此一项**差异。
- **状态派生**：新增纯核 `allowedGrowthActions(status, kind)` 单一真相，客户端与 `resolveProposal` 共用；测试遍历 status × kind 断言客户端可渲染集合 ⊆ 服务端合法迁移，且服务端非法动作必产生 409。
- **不新增车道**：全部落 `tests/core` / `tests/host`，遵守复盘结论。

## 方案与取舍

按「先修接缝缺口 → 再上派生资产 → 再扫新面」排序，每片独立提交：

- **S1 信任与来源接缝**：`deriveIngestTrust` 按作者档位单调收紧；`sourceKind` 改由 fenced resolver 的相对坐标判定；`targetSeatId` 无权限/不存在时 403 而非回落。测试：core 单测 + host 入口矩阵。
- **S2 边界单一来源**：`resolveSeatKnowledgeCollections` 在 pack 校验与 prompt 快照路径补全 `dshHome`/`userHome`；`pack.ts` 的 `boundaries` 由调用方显式给全；`apply_patch` 打 `write` 标签。测试：core 校验↔运行期一致 + catalog 标签闭集。
- **S3 状态派生资产**：纯核 `allowedGrowthActions` + 客户端改用 + 遍历矩阵测试。
- **S4 入口派生资产**：真实 Harness 三条入口同判矩阵（trust / classification / 落点 / `kb_search` 可见性）。
- **S5 对抗扫面第二轮**：verify/document、calc、capabilities、memory 四个面按五轴写探针，命中的当片修，不修则建卡。
- **S6 收口**：`docs/contracts/security.md` / `docs/data-model.md` 同步、本卡台账与归档、全地板。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 信任与来源接缝 | 已落地 | `deriveIngestTrust` 按作者档位（任意 sourceKind）→ `external-untrusted`；`classifyIngestSourceKind` 按 resolved 坐标；`targetSeatId` 未知 404 / 跨席未授权 403（零写入）。测试 `tests/host/ingest-trust-and-source-seams.spec.ts` 4/4；负控 3 红（回退推导、回退回落、回退洗白）；回归 `knowledge-ingest-seams` + `v6-slice2-growth-coordinator` + `knowledge-and-ifc` 25/25 |
| S2 边界单一来源 + 写标签 | 已落地（顺带发现并修 **BUG-666**） | `inspectCabinetWorkspace` / `buildPromptPreviewReport` 吃 `boundaries` 并由宿主诊断传全三边界；`brain/snapshot` 兜底补 `{dataDir}`；**新发现**：`isForbiddenAuthorizedDir` 原先只禁 `<dshHome>/sessions`，`<dshHome>/attachments`、`agents` 可整棵挂成知识集合（外席可读别会话附件）→ 改为「`<dshHome>` 下除 cabinet 数据目录外一律不是数据根」；`apply_patch` 补 `write` 标签。测试 `tests/core/validate-runtime-parity.spec.ts` 4/4 + `tool-catalog` 闭集更新；负控 4 红 |
| S3 状态派生资产 | 已落地（**BUG-667**） | 新增纯核 `allowedGrowthActions(status, kind)`；服务端 `resolveProposal` 的门直接用它（删掉两段手写状态判断 + kind 兜底），记忆面板的 `canRevertGrowth`/批准/忽略三处按钮全部由它派生。测试：`tests/host/growth-action-parity.spec.ts`（status×kind×decision 全矩阵，断言 409 当且仅当矩阵不含该动作且错误来自 FSM 门）+ `tests/client/growth-action-parity.spec.ts`（渲染出的按钮集合 == 矩阵）；负控：客户端恒真 → `applied/knowledge` 红。回归 18/18 |
| S4 入口派生资产 | 已落地 | `tests/host/ingest-entry-point-parity.spec.ts`：真实 `present` 工具产出交付坐标 → 真实 HTTP `handleGrowth`（`ingest-deliverable`）→ 真实模型工具 `ingest_knowledge`，断言 `targetScope` / `classification` / `writtenRelPath` / `collectionId` / `sourceKind` / `trust` 六项逐项相等（唯一差异 `principalInitiated` 不参与比较），并读盘确认落点存在。负控：HTTP 侧把 provenance 改成 inbox → 红；恢复后绿 |
| S5 对抗扫面第二轮 | 已落地（发现并修 **BUG-669**） | 扫了四面：① `cabinet_calc` 的 `checks[].script` / `files[]` 路径围栏（凭据与 `~/.ssh` 全 BLOCKED，机密库对 general/sealed 放行——符合合同）；② `verify_deliverable` 外部档仅 desk/授权目录（既有断言覆盖，无回归）；③ 工具目录 vs 真实可见面：**新发现** 5 个 agent-team 工具（`send_message`/`list_agents`/`wait_agent`/`interrupt_agent`/`list_subagent_models`）在三个预设里都由 `tool-subagent-control`/`tool-subagent` 无条件挂载，却声明 `baselineEffective: false` → 预览少报、技能门按「工具不可用」误过滤；改为 baseline-effective 并对齐 availability 文案；④ document reader 上限（既有 `validate-runtime-parity` 之外）无新发现。测试：`tests/host/surface-declaration-parity.spec.ts`（声明集覆盖真实可见面，单向不变量）；负控 2 红 |
| S6 收口与全地板 | 已落地 | 契约同步（`security.md` 信任/边界、`data-model.md` FSM）、`pnpm docs:atlas` 重生成（34,337 chars）、`cabinet:validate`/`cabinet:preview-prompt` 新增 `--dsh-home` 边界旗标（Gate 9 禁止继承环境变量，故只能显式给）；**全地板**：`pnpm check` 786/786 测试 + 17/17 门禁、`pnpm e2e` 12/12 CDP 旅程全绿 |

## 验收标准

1. `deriveIngestTrust` 对 `cabinet-external` 作者在 `deliverable`/`inbox`/`attachment` 三种来源下都返回 `external-untrusted`；洁净主理人入库仍为 `curated`。
2. `ingest_knowledge({ sourcePath: 'deliverables/inbox/x.md' })` 被判为 `deliverable` 而非 `inbox`；`inbox/x.md` 判为 `inbox`；两者都不依赖子串匹配。
3. 非跨席授权者传 `targetSeatId` → 403 且**零写入**；不存在的席位 → 403（不再回落）。
4. `validateSeatKnowledge` 接受的每个 mount 都能被运行期 `resolveSeatKnowledgeCollections`（带全三边界）解析出来；且宿主诊断面/`pnpm cabinet:validate --dsh-home <home>` 与运行期同判（默认不传 `--dsh-home` 时保持诚实：`<dshHome>` 边界不可判，其余边界照常生效）。
5. `TOOL_CATALOG` 中任何可改盘的原生工具必须在 `WRITE_TOOLS`（当前 `apply_patch` 修复后为真）；负控：临时删标签 → 测试红。
6. 增长提案：对每个 `(status, kind)`，客户端可渲染动作集合 ⊆ `allowedGrowthActions`，且该集合内动作经 `resolveProposal` 不产生 409；负控：临时放宽客户端集合 → 红。
7. 三条入库入口在「同源文件 / 同 scope / 同 confirm」下 trust、classification、`writtenRelPath`、`kb_search` 可见性一致；唯一差异点被显式断言为 `principalInitiated` 一项。
8. `pnpm check`（含 17 门禁）与 `pnpm e2e`（12/12）全绿；`vendor/dsh` 零改动；每片一个提交。

## 关闭条件

验收标准 1–8 全绿，本卡台账每片有真跑命令，卡翻 `已结` 归档。

---
status: 已结
opened: 2026-12-10
---

# 收口：面向 Flash Agent 的显性定制面补齐与认知/流程分界面落地

> 立卡：2026-12-10 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：none（已就地更新 owner note `notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` 与现态 docs） ｜ 可关闭：是 ｜ 审查：agent — 2026-12-11 全量复核 S1–S5：`pnpm check` 642/642 + 17/17 门禁、`pnpm probe:gates` 23/23、发包地板（`dist-freshness` / `pack-parity` 53 / `release-smoke` / `install-parity` / `bootstrap-guards-smoke`）与 `pnpm e2e` 12/12 全绿，`tests/fixtures/` 零 diff、`vendor/dsh` 洁净；user — 2026-12-11 指示验收通过并推进归档

**问题与期望结果：** [261210 单包合并与显性化收口卡](261210-package-seam-and-customization-surface.md) 已收回双包假想接缝并建起定制骨架，但面向“新 Flash Agent 一眼看懂角色/关系、智能体内容层与传统确定性流程层如何配合，并低成本安全定制/迭代”的目标，实证核验（[研究题](../research/261210-flash-agent-customization-and-cognitive-seam/README.md)）暴露 5 个真实 Gap：① 3 份 JSON Schema 漏必填项且嵌套子结构为空壳；② `disableNativeTools` 误查全局工具视图，与 DSH 0.2.2 原生支持 Preset 祖先层 `tools.restrict()` 错配，导致指南/validate/API 三方打架；③ 部分声明字段口径与代码实际消费未对齐，且少量宿主文案含默认角色名硬编码；④ 缺少零成本组装透视工具（`cabinet:preview-prompt`）与一页认知/流程因果地图；⑤ 多 Pack 打包、脚手架与幕僚面板 `activePack` 只读呈现仍断链。期望：按**100% 行为等价重构、全套金样逐字节零 diff、Matter 用户体验零改动**原则把这 5 处补齐，使新 Flash Agent 做到“看清 schema + 因果地图 → 一键预览最终 prompt/工具/技能 → 安全改配/建新编队 → `cabinet:validate` 闭环”。

**当前情况：** 一手源码与钉住 `vendor/dsh`（`dsh-v0.2.2-rc.5`）核验已完成，两份研究材料均已定性（[DSH 原生与 Gap 核验](../research/261210-flash-agent-customization-and-cognitive-seam/261210-dsh-native-and-customization-verification.md) · [认知与流程分层设计](../research/261210-flash-agent-customization-and-cognitive-seam/261210-cognitive-vs-procedural-seam-design.md)）。授权与口令边界：用户于 2026-12-10 明确要求**保持原有行为与 Matter 体验 100% 一致（纯重构、零金样 diff）**，沿着 DSH 显性化范式推进 S1–S5 自主落地。

**未决问题：** 无方向性未决；严格按“全切片零金样 diff、绝不执行 `DSH_SNAPSHOT=refresh`、Matter 交互体验零漂移”落地 S1–S5（`待落地` 按仓规覆盖整个实施期，状态不另设中间值）。

**下一步：** 已结案并归档（2026-12-11）。S1–S5 证据见 `## 切片台账`；`pnpm walk:dirty` 暴露的既有 `BUG-614` 回归仍由 [BUG-616](../../bugs/BUG-616-ux-walk-dirty-companion-view-footer-and-hidden-composer.md) 独立跟踪，不在本卡范围。

## 外部结果三要素

- **触发：** 用户评审 261210 落地成果后提出更高阶目标——围绕“让新 Coding/Flash Agent 一眼看透隐性知识”按 DSH 范式补齐显性化基础建设，同时明确约束**100% 维持原有行为与 Matter 体验（严格等价重构）**。
- **用户得到：**
  1. 完整、与运行时校验器 100% 同步的机器可读 JSON Schema（覆盖 `required`、`capabilities.*`、`routines[]`、`knowledge[]`、全 4 席 `$schema`）；
  2. `pnpm cabinet:preview-prompt <seatId>` 零成本组装透视器 + 一页《智能体内容 × 确定性流程因果地图》（如实标清每个字段是否进 prompt）；
  3. 真正踩在 DSH 0.2.2 原生 `tools.restrict()` 祖先层语义上的 `disableNativeTools`（含 `schedule_create`/`todo_write`/`web_search` 等 preset 层工具，零破坏 Gate 4 物理隔离）；
  4. 默认编队逐字节等价参数化与诚实文档标注（不改动默认 Matter 文案、不改 `snapshot.ts` 冻结头、不改 `dispatch-coordinator.ts` 文案）；
  5. 多 Pack 发布闭包、脚手架（`init-seat`/`init-pack`）、幕僚面板 `activePack` 只读可见与席位可选 `starters` 声明（无声明时 100% 回退原默认卡片）。
- **完成条件：** S1–S5 全部落锚点；全套金样（`tests/fixtures/prompt-snapshots/` 与 `tests/fixtures/scenarios/`）**逐字节零 diff**（`git diff tests/fixtures/` 为空，绝不执行 `DSH_SNAPSHOT=refresh`）；`pnpm check` + 发包地板 + `pnpm e2e`（12/12 真浏览器旅程）全绿；就地更新既有 owner note（`2026-12-05`）；用户验收后归档本卡与研究题。

## 已知与未决

- **历史 ADR 与否决边界核对（规则 3 三步法）**：
  - 已核对 `docs/contracts/{product,presets,security,data-model}.md`、`notes/implemented/architecture/2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md`、`notes/implemented/architecture/2026-12-10-single-package-directory-seam.md`、`notes/rejected/` 全部 5 篇与 `_backlog/triggers.md`。
  - **严格守住红线**：不碰 `vendor/dsh`；不动态生成每席 preset；不引入重型第三方包；不禁用原生 `ui-sidebar`；尊重 261210 裁决（不把 `activePack` 塞进 DSH 原生 Settings `volatile`；不引入 Creator）。
  - **纠偏既有 Note 认知（重大实证）**：`2026-12-05-explicit-cabinet-blueprint-and-native-scoping.md` L43 曾记录早期 DSH 的 `tools.restrict` 仅裁全局层；本次核验钉住 `dsh-v0.2.2-rc.5` 源码（`vendor/dsh/packages/core/tools/src/index.ts` L199–226、`tests/scoped.spec.ts` L218–236、`agent-preset-registry/src/index.ts` L282、`tool-schedule/src/index.ts` L359–366）证实 **DSH 0.2.2 已原生支持在 `agent.ctx` 裁剪 Preset 祖先层工具且自动隐藏对应 `systemPrompt.section`**。S2 落地时就地更新该 note。

## 方案与取舍

- **100% 行为等价重构（零金样 diff 硬红线）**：
  - 全部 S1–S4 切片对默认 `executive-cabinet` 编队的模型可见提示词、工具 schema、Matter 交互流程、步骤标签与空白引导卡**逐字节零改动**，全程由现有 Rung 5 金样（`DSH_SNAPSHOT=replay`）与 Rung 4 12 条 CDP E2E 旅程机械兜底。
  - **绝不触碰**：`src/core/brain/snapshot.ts`、`src/host/matter-coordinator.ts:871`、`src/host/dispatch-coordinator.ts:104` 与 `tests/fixtures/**`（严禁运行 `DSH_SNAPSHOT=refresh`）。
- **刻意排除项（留待独立推敲，不混入本重构批）**：
  - 将 `routing.cannotHandle` / 放宽后 `whenToConsult` 注入 `snapshot.ts`、或改写 `matter-coordinator.ts:871` / `dispatch-coordinator.ts:104` 模型/UI 话术（会改变默认模型行为与 Matter 体验，须另行独立评估）；
  - 非 `hub-and-spoke` 多跳编排 / 单专事内启用原生 `agent-team`（需先建模跨密级 Lite-IFC 边策略，避免破坏 `external`/`sealed` 隔离）；
  - 将 `matter-coordinator.ts:869` 的 `initialSeat` 改造成确定性直派（涉及多轮转录固定点与审批卡时序重设计）；
  - 261210 方案丙（`dirOwners` / 记忆三分支等 host 算法入核）。

## 切片台账

| 片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| S1 | 显性契约与透视底座（零金样 diff）：① 补全 `schema/{seat,pack,knowledge-index}.schema.json`（补齐 `required`、`capabilities.*`、`routines[]`、`knowledge[]` `$ref`、`authorizedDirs` 枚举），4 席 + 2 知识索引全部挂 `$schema`；② 强化 `tests/core/schema-sync.spec.ts`（覆盖所有嵌套白名单、必填项、全 4 席 round-trip 与负例）；③ 新增 `pnpm cabinet:preview-prompt <seatId>`（解析 `cordis.patch.yml` persona + `buildFrozenPromptSnapshot` + 生效工具/技能/知识/例程）；④ 新增一页《智能体内容 × 确定性流程因果地图》（`docs/reference/cognitive-procedural-map.md`）并挂入 `docs/README.md` 与 `cabinet-customization` 技能 | 已完成 | commit `c432fab`：`pnpm build` / `typecheck` / `lint` / `dup`（0 clones）全绿；`schema-sync.spec.ts` 6/6、`cabinet-preview-and-scaffold.spec.ts` 3/3、`prompt-and-schema-snapshot.spec.ts` 8/8 通过；`verify:fast` 16/16（1 skip）；`cabinet:validate` 与 `cabinet:preview-prompt chief/secretary/research/finance` 验证通过；`tests/fixtures/` 零 diff |
| S2 | DSH 0.2.2 原生 `disableNativeTools` 全继承层打通（零金样 diff）：① `core/roster/capabilities.ts` 导出按档位单一可裁剪继承工具源（全局 ∪ Preset 祖先层，排除宿主 `own` 层与 `run_code`）；② 修复 `host/verify-tool.ts` 与 `host/routes/state-and-seat.ts` 误读全局 `ctx.tools.schemas()` 的缺陷；③ 补 Rung 4 REAL composition 测试（验证 `schedule_create` 从 `tools.schemas(agent)` 消失、执行拒、提示段隐身、同档他席不受影响、HMR 复原）；④ 同步修正 `docs/guides/customization.md`、`docs/contracts/presets.md` 与 `2026-12-05` owner note | 已完成 | commit `ea1f8a2`：`pnpm build` / `typecheck` / `lint` / `dup`（0 clones）全绿；`cabinet-composition.spec.ts` 10/10、`cabinet-host-hmr-safety.spec.ts` 4/4、`cabinet-routes.spec.ts` 18/18、`prompt-and-schema-snapshot.spec.ts` 8/8 通过；`verify:fast` 16/16（1 skip）；`tests/fixtures/` 零 diff |
| S3 | 逐字节等价参数化与诚实文档口径（零金样 diff）：① `host/matter-coordinator.ts:949` 读取 `primary?.displayName ?? '私人主理人'`（默认编队逐字节不变，换包跟随）；② 修正 `docs/guides/customization.md` L71，诚实标明 `whenToConsult`（28 字进冻结头）与 `cannotHandle`/`typicalOutputs`（inspect/schema 元数据，不进 prompt）及 `modelHint`/`suggestedRhythm`/`groups` 的真实口径；③ 补单测锁定默认逐字节等价与自定义主理人名跟随；**严格不动 `snapshot.ts` 与原 Matter 话术** | 已完成 | commit `f1cbabe`：`pnpm build` / `typecheck` / `lint` / `dup`（0 clones）全绿；`matter-revision-continuity.spec.ts` 9/9、`prompt-and-schema-snapshot.spec.ts` 8/8、`scenario-transcript.spec.ts` 5/5（`open-matter-ask-sealed` 逐字节一致）通过；`verify:fast` 16/16（1 skip）；`tests/fixtures/` 零 diff |
| S4 | 多 Pack 闭环与可选 `starters` 声明（零金样 diff）：① `package.json` `files[]` 覆盖 `packs/` + Gate 8 遍历所有内建 packs；② `host/service.ts` + `resolveBlueprintPackLocation` 支持 `<dshHome>/packs/<id>` 并对缺失 `activePack` 显式告警；③ `core/roster/scaffold.ts` + `cabinet-cli.ts` 补 `init-seat` / `init-pack` 脚手架与闭环测试；④ 幕僚面板只读展示当前 `activePack`（`dsha-active-pack`）；⑤ `seat.yaml` 支持可选 `starters`（`client/conversation/sidebar-slots.tsx` 优先读声明，缺失 100% 回退默认） | 已完成 | commit `3b7231e`（28 files）：`pnpm build` / `typecheck` / `lint` / `dup`（0 clones / 186 files）全绿；`schema-sync` 6/6、`cabinet-preview-and-scaffold` 5/5、`customization-invariants` 5/5、`cabinet-ui-slots` 29/29、`cabinet-service-contracts` 6/6、`pnpm test:checks` 168/168（19 files）、`verify:fast` 16/16（1 skip）全过；`cabinet:init-pack`/`init-seat`→`validate`→`preview-prompt` 实测闭环；`tests/fixtures/` 零 diff |
| S5 | 全量收口：`pnpm check` + `pnpm probe:gates` + 发包地板（`export-dist` / `dist-freshness` / `pack-parity` / `release-smoke` / `install-parity` / `bootstrap-guards-smoke`）+ `pnpm e2e`（12/12）+ `git diff tests/fixtures/` 为空 + 记证据待人验收 | 已完成 | `pnpm check`（typecheck + lint + dup 0 clones + 642/642 测试 / 76 files + `verify` 17/17 门禁）全绿；`pnpm probe:gates` 23/23；发包 6 项地板（53 entries / `dsh-smart-assistant-0.3.1.tgz`）全绿；`pnpm e2e` 12/12 绿；`cabinet:validate`/`inspect`/`preview-prompt` 绿；`git diff d9c25c2^..HEAD -- tests/fixtures/` 0 行、`vendor/dsh` 洁净；注：`pnpm walk:dirty` 命中既有 `BUG-614`（`0a711b7`）隐藏输入框净空与粘性 `ViewFooter` 遮挡 6 项（`左栏 · 我的幕僚` 本轮改动面全绿），已单独登记 [BUG-616](../../bugs/BUG-616-ux-walk-dirty-companion-view-footer-and-hidden-composer.md)（commit `0b24b95`） |

## 仍未取

- **人验收（S5 后）**：S1–S5 落地并跑满地板后交由用户确认整体体验无漂移与显性化可读性达标，再同变更翻 `可关闭：是` 并归档本卡与研究目录。**2026-12-11 用户验收通过，已完成。**
- **延后独立卡（本重构批不做）**：将 `cannotHandle`/扩长 `whenToConsult` 注入 `snapshot.ts` 或改写默认 Matter/Dispatch 话术、非 `hub-and-spoke` 多跳编排 / 专事内原生 `agent-team`、`openMatter(initialSeat)` 确定性直派、261210 方案丙镜像净化。

## 验收标准

- **S1（契约与透视）**：`schema/{seat,pack,knowledge-index}.schema.json` 覆盖全部核心校验器嵌套键、必填项（含 `canDispatch`/`badge`/`color`）与枚举；`tests/core/schema-sync.spec.ts` 同步断言顶层 + 嵌套子对象 + 全 4 席 + 负例；`pnpm cabinet:preview-prompt chief`（及 `secretary`/`research`/`finance`、`--role matter`、`--json`）零报错产出完整组装视图；因果地图通过 Gate 13/14；金样逐字节零 diff。
- **S2（DSH 原生裁剪）**：Rung 4 REAL composition 测试证明在真实 `cabinet-general` preset 下配置 `disableNativeTools: ['schedule_create']` 时，该席位线缆 `tools.schemas(agent)` 不含 `schedule_create`、对应 `tool:schedule` 提示段隐身（当 `schedule_create` 与 `schedule_edit` 均禁时）、执行拒绝、同档其他席位不受影响且 HMR 卸载干净复原；HTTP `POST /api/cabinet.seat` 保存含 preset 继承工具的 `disableNativeTools` 返回 200（不再误报 400）；Gate 4 物理隔离 100% 不变；默认 4 席金样逐字节零 diff。
- **S3（等价参数化与诚实文档）**：`matter-coordinator.ts:949` 读主理人 `displayName`（默认与原 `'私人主理人'` 逐字节一致），自定义主理人名单测绿；`docs/guides/customization.md` 与 `docs/reference/cognitive-procedural-map.md` 口径 100% 诚实；`snapshot.ts`、`matter-coordinator.ts:871`、`dispatch-coordinator.ts:104` 零改动；金样逐字节零 diff。
- **S4（多 Pack 与 starters）**：`cabinet:init-pack` 生成的新 Pack 可直接通过 `cabinet:validate` 与 `cabinet:preview-prompt`；`resolveBlueprintPackLocation` 支持 `<dshHome>/packs/<id>` 并对无效 `activePack` 记录清晰警告而非静默吞错；可选 `starters` 有 schema 与渲染单测；`pack-parity` / `release-smoke` 全绿；默认 4 席金样与默认 UI 逐字节零 diff。
- **S5（收口地板）**：`pnpm check`（typecheck + lint + dup + test + verify 17 门禁）、`pnpm probe:gates`、发包地板与 `pnpm e2e`（12/12）全绿；`git diff tests/fixtures/` 为空；`vendor/dsh` 工作树与钉位零改动。

## 关闭条件

S1–S5 台账全部已完成且真证据落卡；全套金样零 diff；`pnpm check` + 发包地板 + `pnpm e2e` 绿；既有 owner note（`2026-12-05`）就地更新无漂移；语义自审与用户验收记录齐全；`可关闭：是` 与归档本卡及研究目录同变更。

---
status: 已结
opened: 2026-12-28
---

# 收口：左栏「幕僚角色」反馈一致性、交付物归属真源与收件箱诚实路由

> 立卡：2026-12-28 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — fresh-context subagent `7bdfe638`（Round-1 FAIL 3 P1 + 5 P2 → Round-2 FAIL 3 P2 → Round-3 PASS，0 未修缺陷）

> 授权来源：用户于 2026-12-28 明确要求将调研 [261228 幕僚角色反馈差异调研](../research/261228-role-click-feedback-divergence/README.md) promote 成 issue 并自主推进落地。

## 外部结果三要素

- **触发**：用户在左栏「幕僚角色」点击 3 个不同席位（机要秘书 / 调研与情报官 / 财务与数据官）时，因空白态隐藏 chrome、派单截断（`slice(-10)`）、正文正则误贴、`authorSeatId` 寄生于 SHA-256 核验回执、`tool/call` 早于写盘、`cabinet-general` 文案硬编码及 `inbox-finance-check` 默认劫持「交给主理人拆解」，导致右侧反馈严重分叉且出现串标/漏交付。
- **用户得到**：① 空白专席 Hero 诚实感知该席在办/已归档事项并提供紧凑直达与过程预览（不破坏 `heroProbe` 与窄视口 `heroClearance`）；② 右栏「成果速览」与「进展与成果」对齐呈现本席直产/核验与协作事项成果，已归档成果折叠置底，阅读器区分起草者与复核者；③ 宿主独占的 `shared/deliverable-provenance.json` 永久记录 1v1 / Topic / 子代理 / 核验归属，且与 SHA-256 核验绿标彻底解耦；④ 收件箱新装默认走 `chief` 分诊，若启用任意 `desk-inbox` 例行则按钮与提示诚实显示真实目标席位；⑤ 「我的幕僚」与各边界文案消除「主控席」误标与「按需唤醒/就绪」口径分裂。
- **完成条件**：S1–S4 全部落地，相关单测/集成测试、`pnpm check`、`pnpm check:ui`（含真浏览器 J1–J12 与 5 视口 `walk:dirty`）全绿，经 fresh-context 对抗审查无未修缺陷，文档契约同步，并归档本卡与源调研目录。

## 已知与未决

- 历史 ADR 与否决边界核对：已查 [docs/contracts/product.md](../../../docs/contracts/product.md)、[docs/contracts/data-model.md](../../../docs/contracts/data-model.md)、[docs/contracts/security.md](../../../docs/contracts/security.md)、[已否决：同屏双聊天框与自造 UI 壳](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) 与 [triggers.md](../../triggers.md)。保持左栏角色点击直进 1v1 根会话，不造双聊天抽屉、不改 `vendor/dsh/`（硬律 U1–U5 只读适配）。
- 调研输入：[261228-role-click-feedback-divergence.md](../research/261228-role-click-feedback-divergence/261228-role-click-feedback-divergence.md) · [261228-deep-audit-and-fix-blueprint.md](../research/261228-role-click-feedback-divergence/261228-deep-audit-and-fix-blueprint.md)。
- 既有 `runtime/harness-home` 历史数据不做手工删改，改为代码侧自动过滤「早于事项创建日且不在 `matter.deliverableDirs` 的误贴派单路径」。

## 方案与取舍

- **Q1（角色行点击落点）**：保持直进 1v1 根会话；让空白 Hero、右栏成果速览、进展与成果及「我的幕僚」统一消费 `buildRoleEngagements`。
- **Q2（收件箱路由）**：B + A 组合——`packs/executive-cabinet/advisors/finance/seat.yaml` 中 `inbox-finance-check` 默认改 `enabled: false`（新装走 `chief` 分诊，不静默污染 `finance` 空白态）；同时 `ambient-dock` 与 `session-views` 的收件箱按钮按当前已启用的 `desk-inbox` 例行动态显示目标席位并弹去向 Toast。
- **Q3（专席右栏成果分层）**：选项 A——活跃事项与 1v1 成果置顶（明确区分直产/核验与协作事项），仅属于已归档事项的成果折叠至底部「已归档事项成果 (N)」。
- **Q4（历史脏派单防毒）**：不手改 `runtime/harness-home/`；宿主与客户端共用纯规则忽略早于事项创建日且不在 `matter.deliverableDirs` 内的派单误贴路径。
- **去向选择 `none`**：现行行为契约直接落回 `docs/contracts/product.md` 与 `docs/contracts/data-model.md`，不另建重复说明 note。

## 验收标准

- [x] **宿主真源**：删除 `dispatch-coordinator.ts` 两处回复正文正则抠 `deliverableDir`；补齐 `tool/call → tool/result` 确认闭环（首次单文件 `write` 成功即记入，失败不记，`verify_deliverable` 从 `noteDeliverableArgs`/`commitObservedDeliverableDirs` 排除）；新增宿主独占 `<cabinetHome>/shared/deliverable-provenance.json`（fail-closed、防软链/目录/原型键/键名不一致、接入 `bundleCache` 签名，且受 `core/ifc/guard.ts` `shared/*.json` 围栏保护），与 SHA-256 核验绿标解耦。
- [x] **接口与路由**：`/api/cabinet.state` 不再对 `dispatches.json` 做 `.slice(-10)` 截断；`/api/cabinet.deliverable` 复用 `normalizeReceiptDir` 并按 `activeFileName = bundle.primaryFile` 返回权威 `attribution` 与 `receiptStale`；新装默认无启用 `desk-inbox` 例行（`inbox-finance-check` 默认 `enabled: false`），`inbox-memory-routes.spec.ts` 覆盖默认走主理人与显式启用例行并发两条路径。
- [x] **客户端一致性**：`scopeSpecialistDeliverables` 与 `canOpenDispatchDeliverable` 覆盖直产/核验/协作/已归档分层与 `isTopic` 直产并共用 `isReliableMatterDispatchDir`（含 `+86_400_000ms` UTC 容差）自动过滤历史早于事项的误贴路径；`renderDeliverableCard` 复用同一实现；`SourceLinkedReader` 接线 `verifierLabels`、`receiptStale === true` 与最新归属刷新 `localStorage` 缓存；`toggle-golden` 传递准确 `seatId`。
- [x] **Hero 与兄弟面**：空白专席 Hero 按 E1（零事项保 `BUG-130` 原文案与 4 个 `data-dsha-hero-starter`）/ E2（在办事项紧凑单行胶囊 + 直达/预览/`NMenu`，严格 3 个 `data-dsha-hero-starter` 且过窄视口 `heroClearance >= 0`）/ E3（仅归档）三分支渲染；`cabinet-general` 非派单专席文案在 Hero、`session-views`、`cabinet-panel` 三处一致准确；「我的幕僚」接入 `useNativeBoardContext` 并按 `waiting > running > activeEngs > ready/standby` 与左栏对齐；收件箱按钮与 Toast 诚实反映真实路由。
- [x] **门禁与审查**：`pnpm build`、`pnpm typecheck` 5/5、`pnpm lint` 0、`pnpm dup` 0（0.00%）、`pnpm verify` 17/17、9 份定向 spec 164/164、`host-fs-gateway.spec.ts` 6/6、`pnpm check:ui`（26/26 客户端 spec 254/254、`verify:fast` 17/17、`cdp:journeys` 12/12、`walk:dirty` green）与 `pnpm cabinet:validate` 全绿；`docs:atlas` 已同步；完成 fresh-context 三轮对抗审查（`7bdfe638` Round-1 FAIL 3 P1+5 P2 → Round-2 FAIL 3 P2 → Round-3 PASS）；`docs/contracts/{product,data-model}.md` 已同步。提交后紧随第二提交刷新 `checks/eval/suite.yaml` pins 并跑全量 `pnpm check`。

## 切片台账

| 片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 宿主真源收口（`deliverable-provenance.json`、`tool/call→tool/result`、排除 `verify_deliverable`、去正文正则、去 `-10` 截断、`handleDeliverable` 归属与 `receiptStale`、`inbox-finance-check` 默认关闭） | 已完 | `host-fs-gateway.spec.ts` 6/6、`dispatch-lifecycle-invariants.spec.ts`、`cabinet-routes.spec.ts` 25/25、`inbox-memory-routes.spec.ts` 6/6、`cabinet-host-and-roster.spec.ts` 19/19 |
| S2 | 客户端共享投影、成果分层、`canOpenDispatchDeliverable`、共享卡片与阅读器 `verifierLabels` / `receiptStale` 接线 | 已完 | `reader-and-markdown.spec.ts` 21/21、`action-board-and-native-ux.spec.ts`、`companion-and-provenance.spec.ts`（含挂载 `createReaderTabBody` 切文件测试） |
| S3 | 空白专席 Hero 三分支、三处 `cabinet-general` 专席文案、「我的幕僚」接入原生 `useNativeBoardContext` 优先级同步、动态收件箱按钮与 Toast | 已完 | `pnpm check:ui`（26/26 客户端 spec 254/254、`cdp:journeys` 12/12、`walk:dirty` 6 视口 0 violations） |
| S4 | 单元/集成测试、文档契约、`pnpm verify`、fresh-context 三轮对抗审查与收口归档 | 已完 | `build` + `typecheck` 5/5 + `lint` 0 + `dup` 0 + `verify` 17/17 + 裁剪 `as-never-casts.baseline.json` 2 条；审查 `7bdfe638` Round-3 PASS；`checks/eval/suite.yaml` pins 随第二提交刷新 |

## 关闭条件

- 所有 `## 验收标准` 与 `## 切片台账` 全部达标且有真实命令输出证据。
- 完成 fresh-context 对抗审查并记录 `审查：agent — …`。
- 本卡与源调研目录 `git mv` 入 `_archive/` 且 `pnpm verify` 全绿。

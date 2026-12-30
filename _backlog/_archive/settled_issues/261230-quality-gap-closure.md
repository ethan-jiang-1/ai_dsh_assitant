---
status: 已结
opened: 2026-12-30
---

# 收口：把门禁假绿与测试/评测缺口拉回全绿（审计复验）

> 立卡：2026-12-30 ｜ 结案：2026-12-30 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 两次 fresh-context 4-shot（quality-diff-review、host-seam-diff-review）抓出的 Low 缺陷均红→绿；全量门禁与 live 证据见 S6

## 外部结果三要素

- **触发**：只读审计确认 D10 门禁保真为红（`walk:dirty` 的 dirty-seed 专事步骤零断言、Gate 7b CSS Module key 检查可被解构/别名/动态访问绕过、eval `code_sha` 默认允许 100 commits 漂移），D11/D13/D15 为黄；用户要求静默自主修复，让质量回到全绿。
- **用户得到**：零断言步骤无法通过 CI；CSS Module 键名检查对解构、别名与动态访问 fail-closed；eval 的当前代码 pin 与 live 证据可复现；高风险 host spec 的真实控制器接缝有可度量收敛；M7/M9 复发流有结构不变量而不是再叠局部补丁；全量门禁与当前 HEAD live eval 有实跑证据。
- **完成条件**：S1–S5 全部完成并有红→绿证据；`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm verify`、`pnpm probe:gates` 与可用的浏览器/ live 车道通过；`vendor/dsh` 零改动；按 `backlog-closeout` 收口本卡。

## 验收标准

- [x] `walk:dirty` 的非可选步骤若 `checks.length === 0` 必须失败；dirty-seed 专事步骤要么真打开并断言，要么显式 optional；负例证明能抓旧零断言。
- [x] Gate 7b 对 CSS Module 的 `styles.foo`、`styles['foo']`、解构、别名与动态访问都有确定行为；绕过样例先红后绿。
- [x] eval 的 `code_sha` 漂移策略对 live/audit 收紧；当前 HEAD 的 live eval 或明确 BLOCKED 证据落盘，pins 不靠橡皮图章刷新。
- [x] 高风险 host spec 迁到真实 controller seam 的清单/计数单调下降；docs 与 ledger 不再声称所有 host spec 都只 mock 昂贵边界。
- [x] M7/M9 至少各有一条可重放的结构不变量或状态核回归，按类级棘轮记录；无新增局部补丁式测试。
- [x] 全量门禁与收口证据通过；不新增重型依赖、不碰 `vendor/dsh`。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | walk:dirty 零断言不变量 | 已完成 | `walkStepCoverageProblems` 在 `closeStep` 与最终报告双接线；dirty-seed 专事步骤显式 optional、board 断言替换；`pnpm tdd geometry-invariants` 10/10；`pnpm walk:dirty` green（含 4s restate readiness） |
| S2 | Gate 7b CSS Module 键名 fail-closed | 已完成 | 解构/别名/动态访问均报错；7 处动态 tone/state 访问改成 typed static map；`pnpm tdd v2-gates` 61/61；client typecheck 通过 |
| S3 | eval code_sha 漂移策略与当前 HEAD 证据 | 已完成 | 默认漂移 100→1，负例 0/1/2/370 通过；3ea75680 的 6 例 live 17/18 定位为 README 四段式正则漏 `输出物`（非模型失败），已扩为 `产出|输出|交付物` 并刷新 dataset_sha；c020c1d6 重跑 6 例 `18/18`、`pass^3=1.000`、`Mb=0`、minefields=0，已刷新 code_sha |
| S4 | 高风险 host spec 真实 controller seam 收敛 | 已完成 | `seat-routes` 与 `inbox-memory-routes` 从 fast harness 迁到 `bootRealWebStack`（真实 SessionController / SQLite sessionQuery / WorkspaceRegistry / ScheduleService）；48/69 fast-harness 文件；修正 `routeErrorResponse` 跨 bundle/HMR `instanceof` 口径（`isCabinetDomainError` / `isRevisionConflictError`）；docs/testing 与两份 ledger 已对齐 |
| S5 | M7/M9 结构不变量与类级记录 | 已完成（现有 L3 复核） | 未新增冗余局部补丁；既有 `coordinator-state-kernels` 10/10（BUG-1110 archive/unarchive、wake-counter、rollback 矩阵）与 `archive-ownership` BUG-1110 真队列回归；`mistake-classes` 仍把 M7/M9 记为 L3 观察类，本轮无新增回归 |
| S6 | 全量门禁、live 证据、文档账本与收口 | 已完成 | `pnpm check`：220 文件 1834/1834 + `verify` 17/17；`pnpm walk:dirty` green（含新 board 断言）；`pnpm probe:gates` 36/36；`pnpm eval --audit-only` ok；c020c1d6 6 例 live `18/18`、`pass^3=1.000`、`Mb=0`、minefields=0；`vendor/dsh` 零改动 |

## 方案与取舍

- 先关闭 D10 的确定性假绿（最高杠杆），再做 D11/D13 的结构性收敛，最后用当前 HEAD 的 live eval 关闭 D15；不先刷 pin 冒充 live。
- 不在 Gate 13–16 扩词法门禁；新增约束落在现有 Gate 7b、walk 跑器、测试与 eval pin 核。
- 真实 controller seam 只迁高风险 host spec，避免全量重写 harness；以计数单调下降而非“一口气清 50 个”验收。
- M7/M9 用现有三座纯状态核与 `coordinator-state-kernels` 矩阵，不重提 TLA+/Lean4。

## 仍未取

- 无。D13 的历史 M7/M9 复发类仍按 `_backlog/ledgers/mistake-classes.md` 记为 L3 观察（kill criterion R8–R10 未到期）；本轮无新增回归，未新增局部补丁。

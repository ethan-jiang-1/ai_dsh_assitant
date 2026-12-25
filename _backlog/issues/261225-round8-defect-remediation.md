---
status: 待落地
opened: 2026-12-25
---

# 收口：Round-8 71 项 P1/P2 缺陷系统性修复（BUG-1014–BUG-1084）

> 立卡：2026-12-25 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：否
> 授权来源：用户 2026-12-25 明确要求「先提交，然后思考一下如何修所有你发现的BUG，setup goal 最好一批一批修，有关联的在一起，静默自主推进，遇到困难自行克服，直到所有的bug修复」——授权覆盖全部 71 张缺陷，含门禁 / 文档合同 / 公开行为面改动。

## 外部结果三要素

- **触发**：Round-8 对抗审计登记 71 项缺陷（`BUG-1014`–`BUG-1084`；36 P1 + 35 P2），全部停在 `排查中`。
- **用户得到**：71 项按关联分批修复；每批有域内不变量测试（先红后绿）、受影响车道与 `pnpm check` 证据；缺陷卡全部走完 `修复就绪 → 修复落地 → 已修` 并归档。
- **完成条件**：`BUG-1014`–`BUG-1084` 71/71 `已修` 归档、`Next BUG ID = 1085` 保持单调；`pnpm check` 全绿；`vendor/dsh` 零改动；本卡归档。

## 验收标准

- [ ] 71 张缺陷卡全部 `已修` 并进 `_backlog/_archive/fixed_bugs/`，活跃缺陷清单归零。
- [ ] 每张卡补齐 `## 修好定义`（值域 / 表示 / 时序 / 相反证据 / 升维），`classes` 非空；M7/M9 的 `时序` 轴不写「不适用」；同错误类别达阈值时写 `- L1重构：…`。
- [ ] 每批修复配域内不变量测试（先红后绿），并跑受影响车道；收口跑 `pnpm check`。
- [ ] `vendor/dsh` 零改动；`_dist` 如因包内容变化需重导则重导。
- [ ] 本卡 `## 切片台账` 全绿，记 `审查：` 与 `去向` 后归档。

## 切片台账

| 片 | 缺陷 | 触及面 | 状态 | 证据 |
|---|---|---|---|---|
| S1 门禁 / 棘轮 / 测试元验证 | BUG-1014–1018、1036、1037、1048、1066–1074、1076、1077（19） | checks/gates、checks/test、checks/eval/lib、tools/maintenance、.github/workflows、tests/checks | 待办 | 待填 |
| S2 IFC / 安全 / 路径 / SSRF / taint | BUG-1023–1026、1038、1039、1060、1075、1078（9） | core/ifc、host/ifc-hooks、host-fs-gateway、core/safety/parse、core/brain/proposals | 待办 | 待填 |
| S3 brain / knowledge / dream / growth | BUG-1022、1041、1042、1046（4） | host/brain-hooks、core/dream、core/brain、core/growth | 待办 | 待填 |
| S4 host 协调器 / 路由 / service | BUG-1031、1032、1040、1044、1045、1049、1061（7） | host/dispatch-coordinator、routine-coordinator、routes/state-and-seat、growth-coordinator | 待办 | 待填 |
| S5 client 双投影 / reader / memory 视图 | BUG-1033–1035、1047、1052–1054、1057–1059、1079、1080（12） | client/panels、reader、contract、board、conversation | 待办 | 待填 |
| S6 verify / roster / markdown 纯核 | BUG-1019–1021、1028、1043、1081–1084（9） | core/verify、core/roster/deliverable-contract、host/roster-bridge、host/matter-coordinator | 待办 | 待填 |
| S7 toolchain / probes / eval / release / bootstrap | BUG-1027、1029、1030、1062–1065（7） | bootstrap.mjs、probes/diagnose、checks/eval、.github/workflows | 待办 | 待填 |
| S8 assets / schema / 跨层 | BUG-1050、1051、1055、1056（4） | host/routes/brain-routes、core/verify/reader、skills、schema | 待办 | 待填 |
| S9 收口验证与归档 | 全部 71 张 + 本卡 | `_backlog/`、全仓验证 | 待办 | 待填 |

## 方案与取舍

- **分批原则**：按共享文件 / 共享根因聚合，一批内一起改一起测；跨批避免改同一文件，保证可独立验证。
- **每批节奏**：补 `## 修好定义` → 实现 + 先红后绿不变量测试 → 跑受影响车道 → 卡翻 `修复落地`（记 `审查：agent — …` / `去向：none`）→ `pnpm backlog:close-bug` 归档 → 本卡台账记证据。
- **已知与未决**：本轮全部按现行合同修复，不新增第 18 道门禁；不触碰 `vendor/dsh`；如个别旧断言与新合同冲突，按合同赢原则对齐并写明依据。

## 关闭条件

71 张缺陷卡全部归档、`pnpm check` 全绿、本卡 `## 切片台账` 全绿并记审查/去向 → 置 `可关闭：是` 并归档到 `_backlog/_archive/settled_issues/`。

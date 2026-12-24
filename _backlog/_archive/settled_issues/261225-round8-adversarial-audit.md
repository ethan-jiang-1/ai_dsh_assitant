---
status: 已结
opened: 2026-12-25
---

# 收口：Round-8 对抗审计（R7 修复邻格 + 新门禁/棘轮 + 未覆盖纯核，目标 ≥30 张 P0/P1）

> 立卡：2026-12-25 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — 复核 11 支分队 findings、复跑关键探针、`pnpm verify:fast` 17/17 全绿
> 授权：用户 2026-12-25 明示「消化 RE-31 / RE-51 两套手册 → 看本仓测试策略与 Git 历史 → 计划新一轮 → 至少 30+ 个 P0/P1 → 直接报 bug 到 `_backlog/bugs`，暂时别修」。

**问题与期望结果：** Round-7 的 58 张缺陷（BUG-956–1013）已修完归档，活跃缺陷清单为空，Next BUG ID = 1014；此后 `0c6376e..HEAD` 又落了 180 个文件 / +14241 −1798 行的修复与新治理面（三条类级棘轮、commit-evidence、asset discipline、CPU budget、ready、real-controller seam、flake 治理）。期望：第三遍消化 RE-31（变异/差分蜕变/PBT/Fuzz/特征测试）与 RE-51（Tests-as-Data、双投影、三域保护、Runner 元验证），按 `docs/testing.md` 四平面测试宪法，做一轮以**新面回扫 + 差分/蜕变 + 属性/模糊 + 门禁元验证**为主的对抗审计，产出 **≥30 张有实跑证据的 P0/P1 缺陷卡**（`_backlog/bugs/BUG-NNN`，停 `排查中`，只报不修）。

**当前情况：** HEAD `5aac6c9`，工作树干净；全仓 137 个生产源文件（约 5.88 万行）。R7 后新面 = `git diff 0c6376e..HEAD`（180 files）；其中 19 个源文件没有任何测试引用（`index-engine`、`write-approver`、`tool-policy-store`、`tool-policy-hooks`、`arithmetic-gate`、`decision-memo`、`markdown-scan`、`deliverable-contract`、`data-workspace-ops`、`routine-coordinator`、`skill-provider`、`memory-guard`、`memory-remembered-view`、`memory-playbooks-view`、`memory-hub-helpers` 等，约 4600 行）。R7 逃逸率取证已确认：门禁对产品缺陷发现率 0%，修复面富集 1.4–1.6×，九类错误七轮全勤（M2/M4/M5/M6/M7/M8/M9/M10/M11）。本轮不重复已修根因，主攻四条新轴。

**未决问题：** 无阻件；审计只写 `_backlog/bugs/` 与 `_backlog/issues/`，不改产品源码（`runtime/tmp/scratch/round8/` 只放 scratch 证据）。

**下一步：** 审计已收口，结果见 `## 收口结果`；缺陷卡停 `排查中`，待后续修复轮。

## 已知与未决

- 已读：`docs/testing.md`（四平面 + 五条质量宪法）、`docs/architecture.md`、`docs/contracts/{product,presets,security,data-model}.md`、`_backlog/ledgers/mistake-classes.md`、`_backlog/ledgers/rule-enforcement.md`、逃逸率取证、R7 收口卡与 R7 全部 58 张卡标题。
- 已核对 `notes/rejected/`：重型 Eval 框架/覆盖率 KPI/VLM 门禁（2026-11-29）、test lane 拆分（2026-12-09）、重文档门禁（2026-11-30）等否决边界仍有效；本轮不重提，不新增第 18 道门禁（`docs/policy.md` 冻结 Gate 13–16 词法扩容）。
- 历史决定：三条类级棘轮只锁增量；commit-evidence 允许 `Card:` trailer；本轮只读审计，不改棘轮基线或 `vendor/dsh`。

## 方案与取舍

- **四条发现透镜（照 RE-31 / RE-51 选战术）**
  1. **新面回扫**：`0c6376e..HEAD` 的修复/新治理面（棘轮、commit-evidence、asset discipline、CPU budget、ready、flake 诊断、real-controller seam）的回归、邻格与不完整修复。
  2. **差分/蜕变**：同一语义的并行实现必须同判——client↔host 契约、UI↔磁盘↔JSONL 双投影、路径/URL/围栏/扫描器、表示变体（大小写、全半角、Unicode、编码、分隔符、时区、单位）、幂等与往返。
  3. **属性/模糊**：解析器、账本、状态机对空/超长/错类型/损坏输入/取消/重试/重启/并发二次进入不崩且 fail-closed。
  4. **元验证（Runner 自检）**：给门禁/判分器/棘轮/负例地板造变异，确认负例真红；查取样面、绕过面与假绿；RE-51 的双投影/侧信道/三域保护作为判据。
- **分队**：6–8 支只读实证分队按文件零重叠分片（门禁元验证 / IFC 安全 / brain-knowledge / host 协调器 / client 投影 / verify-roster-safety / toolchain-probes / 跨层差分），lead 只做复核、去重、定级与建卡。子代理不写产品源码、不写 BUG 卡。
- **分诊**：每条候选必须有实跑命令+真实输出或源码 `file:line` 对照；先查 R1–R7 已修卡避免重复；区分 P0/P1/P2，只报 P0/P1（P2 只作备选记录）。
- **编号**：`_backlog/bugs/README.md` 的 Next BUG ID 连续取号；每卡 frontmatter `status: 排查中`、`severity`、`opened`、`source`、`classes`，正文含抓法/现场证据/根因/复现/≥2 条候选修复；不写 `## 修好定义`。

## 验收标准

1. `_backlog/bugs/` 至少新增 30 张 `排查中` 的 **P0 或 P1** 缺陷卡，编号从 1014 连续取，活跃清单逐行补齐。
2. 每张卡具备：`## 抓法`（实跑命令/脚本或合同对照）、`## 现象与现场证据`（真实输出）、`## 根因（读码确认 / 假设）`、`## 复现`、`## 修复方案（候选，未选定）` ≥2 条；frontmatter 有 `classes`。
3. 至少一半发现来自 RE-31 的差分/蜕变/PBT/Fuzz/特征测试或 RE-51 的双投影/三域保护/Runner 元验证，不是纯读码猜测。
4. `node checks/verify/run.ts --fast` 通过（含本轮新卡与索引）；未修改产品源码（仅 `_backlog/` 与必要 scratch 证据）；`vendor/dsh` 零改动。

## 切片台账

| 片 | 状态 | 范围 | 证据 |
|---|---|---|---|
| S0 立卡 + 手册/测试策略/历史消化 + 基线 | 已完成 | 本卡；RE-31 / RE-51；`docs/testing.md`；逃逸率取证；`git diff 0c6376e..HEAD` | `pnpm verify:fast` → 17 checks passed（HEAD 5aac6c9，基线绿） |
| S1 新门禁/棘轮/元验证 | 已完成 | checks/gates、checks/test/lanes.ts、tools/maintenance、hooks | BUG-1014–1018、1036、1037、1048、1066–1074、1076、1077；`r8-gate-meta` / `r8-test-oracles` |
| S2 IFC / 安全 / 路径 / SSRF / taint | 已完成 | core/ifc、host/ifc-hooks、tool-policy-hooks、host-fs-gateway、memory-write-facade | BUG-1023–1026、1038、1039、1060、1075、1078；`r8-ifc-security` |
| S3 brain / knowledge / dream / growth | 已完成 | core/{brain,knowledge,dream,growth} 纯核与 index-engine | BUG-1022、1041、1042、1046；`r8-brain-knowledge` |
| S4 host 协调器 / 路由 / service / roster-bridge | 已完成 | dispatch / growth / dream / matter / routine coordinators、routes、service、seat-lifecycle | BUG-1031、1032、1040、1044、1045、1049、1061；`r8-host-runtime` |
| S5 client 双投影 / reader / memory 视图 | 已完成 | client/panels、reader、board、contract、conversation | BUG-1033、1034、1035、1047、1052、1053、1054、1057、1058、1059、1079、1080；`r8-client-projection` |
| S6 verify / roster / safety 未覆盖纯核 | 已完成 | arithmetic-gate、decision-memo、markdown-scan、deliverable-contract、atomic-write 等 | BUG-1019–1021、1028、1043、1081–1084；`r8-verify-roster` |
| S7 toolchain / probes / eval / release | 已完成 | tools/dev、tools/maintenance、probes、checks/eval、checks/release | BUG-1029、1030、1062–1065；`r8-toolchain-probes` |
| S8 跨层差分 / 表示变体 / 往返 | 已完成 | client↔host 契约、路径/URL/编码/时区/单位对拍 | BUG-1028、1043、1050–1054、1075、1078；`r8-cross-layer-diff` |
| S9 复核 / 去重 / 定级 / 建卡 / 索引 / verify | 已完成 | `_backlog/bugs/BUG-1014+` | 71 张卡（BUG-1014–1084）；`_backlog/bugs/README.md`；`pnpm verify:fast` 17/17 |

## 收口结果（2026-12-25）

- 产出 **71 张**缺陷卡（`BUG-1014`–`BUG-1084`）：**0 P0 + 36 P1 + 35 P2**（audit 36 / gate 24 / contract 11），全部 `status: 排查中`，未修改任何产品源码；`vendor/dsh` 零改动。
- 11 支只读实证分队 + lead 覆盖：新门禁/棘轮（gate-meta）、IFC/安全（ifc-security）、brain/knowledge/dream/growth、host 协调器/路由、client 双投影、verify/roster/safety、toolchain/probes/eval/release、跨层差分、assets/docs、test-oracles、R7 修复邻格。
- 最高价值：4 条 SSRF/路径围栏绕过（BUG-1023–1026）、markdown 注释围栏吞掉核验（BUG-1019）、deliverable 归属被任意工具参数污染（BUG-1021）、`revise_memory` 来源冒充（BUG-1022）、bootstrap --stop PID 复用（BUG-1027）、dispatch FIFO 错配（BUG-1031）、停用例程仍触发（BUG-1032）、席位/记忆 409 恢复死路（BUG-1033/1034）、门禁与负控假绿（BUG-1014–1018/1036/1037/1048）。
- 证据：`pnpm verify:fast` → `17 checks passed`；`git status` 只动 `_backlog/`（71 张新卡 + bugs README + issues README/本卡归档）；探针与输出在 `runtime/tmp/scratch/round8/`（scratch，未进库）。
- 审查：agent — 复核各分队 findings、复跑关键探针（retry.each / no-baseline / IFC final-probes / verify-roster probe-batch / test-oracles probes）并 `pnpm verify:fast` 17/17 全绿；去向：none。

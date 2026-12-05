---
status: 已修
severity: P1
opened: 2026-12-05
---

# BUG-437：工作台搬家宣称「6 步无损搬家」却一个桌面文件都没迁——10 份交付物/README 从界面消失，旧台被留在原路径且无入口

> 严重级别：P1（交付内容“看似丢失”：主人点一次「切换并搬家」后，10 份交付物、README、用户文档从所有界面消失；新工作台只有 `.cabinet-desk` 与 `inbox`。文件其实还在旧路径，但产品里没有任何旧台提示/链接/恢复入口，用户若清理旧目录就是真丢失）｜发现：2026-12-05（两路独立复现：tester H 的 H-destructive ×2 + coordinator 的 t67）｜状态：已修 ｜ 审查：agent — 根因证据、回归测试与全量 `pnpm check` 均通过 ｜ 去向：none

## 现象与现场证据

**环境**：`runtime/harness-home` 隔离副本，Chromium 1600×857；`startScene` 已把 `deskDir` 重写到场景内。

1. 搬前：「我的幕僚 → 交付物」有 10 份种子交付包（`state.deliverables.length = 10`，含 `deliverables/2026-12-03-rd-cost-roi` 等），旧工作台含 `README.md`、2 个用户文档、`deliverables/`（10 个目录）、`inbox/`，共 62 个文件。
2. 高级设置 → 在输入框填入场景内新目录（如 `.../home/desk2`）→ 点「切换并搬家」（`data-testid=dsha-desk-relocate`）。**无二次确认**。
3. 约 3.6s 后横幅显示 **「工作台已 6 步无损搬家，日程已保留。」**，6 步全部 ✓（校验目录 / 补齐骨架 / 新建会话 / 迁入日程 / 切换清单 / 归档旧台）。
4. 落盘实测（`fs.readdirSync`）：
   - 新工作台 `home/desk2`：`[".cabinet-desk", "inbox"]` —— **没有 README.md、没有 deliverables/**；
   - 旧工作台 `home/cabinet/desk`：`[".cabinet-desk","README.md","cabinet-memory-schedule-redesign-2026-11-30.md","cabinet-ux-defects-2026-11-30.md","deliverables","inbox"]`，10 个交付目录原封不动；
   - `GET /api/cabinet.state`：`deskDir` 已切到 `desk2`、`deliverables: []`；「交付物」tab 显示「工作台 deliverables/ 暂无正式交付包。」
5. 刷新后状态不变（`deskDir=desk2`、`deliverables=0`）；第二次再搬到 `desk3` 同样“成功”且同样空。
6. 读码：`runRelocateDeskDir`（[`seat-lifecycle.ts`](../../packages/dsh-smart-assistant/src/host/seat-lifecycle.ts) 第 469–585 行）只做 `mkdir + ensureDeskBoundaryMarker + executeDeskRelocation`（新建 workspace/session、迁日程、归档旧会话、保存 manifest），**没有任何复制/移动 desk 文件的步骤**；「补齐骨架」只补 `.cabinet-desk`/`inbox` 边界。

**证据文件**（scratch，不入库）：
- coordinator：`runtime/tmp/scratch/r2/evidence/t67/01-relocate.png` + 同次 state/fs 输出。
- tester H：`runtime/tmp/scratch/r2/evidence/H-destructive/05-h5-before-relocate.png`、`08-h8-steps-seen.png`、`09-h9-after-relocate.png`、`10-h10-deliverables-after.png`、`11-h11-after-reload.png`、`h01.log` / `h02.log`（两场景 `deliverables 10→0`、新台 readdir 仅 2 项）。
- 用户可见文案：`工作台已 6 步无损搬家，日程已保留。` / `✓ 6.归档旧台`。

## 根因（读码确认）

`relocateDeskDir` 的语义实际是「换一个干净的新工作台 + 迁走日程」，而不是「把当前工作台搬到新目录」；6 步里没有文件迁移，却在文案上写「无损搬家 / 补齐骨架 / 归档旧台」，且不展示旧台路径。`ensureDeskBoundaryMarker` 只在目标目录创建 `.cabinet-desk`，`inbox-watcher` 重建 `inbox/`，所以新台永远只有骨架。旧台未删除（数据未毁），但产品内无任何入口指向它；`deliverables` 全局列表按当前 `deskDir` 扫描，因此全部“消失”。

## 复现

1. 打开「我的幕僚」→ 展开「高级设置、原始档案与安全审计」。
2. 在「切换并搬家」的目录输入框填一个新路径（可在 `runtime/tmp` 下），点「切换并搬家」。
3. 等待横幅「工作台已 6 步无损搬家，日程已保留。」
4. 看「交付物」tab：变为「暂无正式交付包」；`/api/cabinet.state` 的 `deliverables` 为 0。
5. 对比新旧目录：旧目录仍有 `deliverables/` 与 `README.md`，新目录只有 `.cabinet-desk` + `inbox`。

## 修复方案（候选，未选定）

- 方案 A：搬家时把 desk 内容（`README.md`、用户文档、`deliverables/`、`inbox/`）复制/移动到新目录（保留旧台只读快照），再切换 `deskDir`；6 步里增加「迁移文件」并给出逐项数量。（代价：大目录耗时/冲突策略；需明确覆盖/保留规则。）
- 方案 B：保持“新干净工作台”语义，但把文案改成「已切换到新工作台；旧工作台文件仍保留在 `<path>`」，并在交付物 tab/高级设置里提供“打开旧工作台/迁移文件”的入口。（代价：不迁移，诚实披露；需新增旧台路径字段与 UI，最小可行。）
- 方案 C：搬家前强制确认弹窗，列出「将迁移：日程/会话；不会迁移：交付物/README」并让用户选择「只换台 / 连文件一起搬」。（代价：交互多一步，但把选择权和后果说清。）

## 修复方案（选定）

采用方案 A（真实迁移）但不删除旧台：

1. `runRelocateDeskDir` 在创建新 workspace/session 之前调用 `migrateDeskContents(oldDesk, newDesk)`：复制旧台顶层全部内容（排除 `.cabinet-desk`，保留 `README.md`、用户文档、`deliverables/`、`inbox/` 等），目标已存在的条目**不覆盖**并计入 `skippedConflicts`；符号链接不计入迁移。
2. 旧台原样保留为可恢复快照；成功后横幅显示「已迁入 N 个文件（M 项冲突保留原样）；旧工作台原样保留」。
3. 6 步文案第 2 步改为「迁移文件并补齐骨架」，路由回传 `migration` 计数，客户端 `DeskRelocateFeedback` 承接。
4. 回归测试：搬家后新台存在旧台文件，旧台文件仍在；目标冲突文件内容不被覆盖。

## 修好定义

1. 搬家前旧台存在 `README.md` 与 `deliverables/<pkg>/` 时，搬家后新台逐文件存在且内容一致；旧台文件仍原样存在（不丢、不删）。
2. 目标目录已有同名文件时，新台文件内容保持不变（不覆盖），`skippedConflicts` 计数 > 0，横幅如实提示冲突数。
3. 旧台顶层条目全部被遍历（含隐藏文件），仅 `.cabinet-desk` 不重复复制；符号链接不会被误当普通文件复制。
4. 回归测试覆盖「正常迁移」与「冲突不覆盖」两态并先红后绿；`pnpm test:spec` 相关文件全绿。

## 验收证据

- `pnpm test:spec -- cabinet-service-contracts`：新增「搬家后新台逐文件存在、旧台原样保留」「目标已有同名文件不被覆盖且 `skippedConflicts > 0`」两条回归。
- 路由回传 `migration` 计数；横幅如实显示「已迁入 N 个文件 / 冲突保留原样 / 旧工作台原样保留」。
- `pnpm check`：424 passed / 1 skipped（live 无 Key） / 17 门禁全绿；`pnpm cdp:journeys` 8/8；`pnpm walk:dirty` 4 视口全绿。

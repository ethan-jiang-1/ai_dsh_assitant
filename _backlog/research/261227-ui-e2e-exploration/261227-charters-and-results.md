---
topic: ui-e2e-story-charters-and-results
intent: 界面调整后的一轮 RE-61 Story Charter E2E 探索：先写合同预期，再在隔离 e2e home 里驱动真 UI/探针，结果逐条记，产出 BUG 卡
---

# Story Charter 与结果（2026-12-27 第一轮）

方法照 `_backlog/methods/story-charter-exploration.md` 与 `docs/testing.md` §五：
合同/错误类别先写预期 → 隔离 `runtime/e2e/` 世界跑 → 真异常才建 `BUG-NNN`（`source: e2e`，写最早可拦截层）→
不把手头观察直接当结论。本轮是**多手段**：真浏览器 CDP、真 host 启停 + 改盘故障注入、以及诚实的静态审计
（`source: audit`）；不是纯 UI 盲点。

环境：
- `pnpm e2e:ui`（`runtime/e2e/home`，隔离）与 `pnpm cdp:journeys --keep-tmp` 的富状态 run home
  `runtime/e2e/runs/cdp-journeys-20261226194407-vWNOen`；后者 4 条 session + 已归档 matter + deliverable + receipts。
- 浏览器：真 Chrome headless（`probes/cdp/cdp-driver.ts`），1600×1000；截图与 DOM 落 `runtime/tmp/scratch/e2e-explore/shots/`。
- 复位：`runtime/tmp/scratch/e2e-explore/lab.sh reset`（停服→cp 回 base→`pnpm e2e:ui`）。
- 此轮所有 BUG 卡在 `_backlog/bugs/`（索引里有 20 张 P1 + 1 张 P2）；2 张候选经复核为**非缺陷**撤回
  （`BUG-1111` / `BUG-1112` 已进 `_backlog/_archive/suspended_bugs/`，不计入）。

## SC-01 · 左栏已展开时，主理人顶栏不该重复报「等你拍板」

- 前置状态：主理人主页；左栏展开；`Q4预算复盘` 置 `pending_confirm` + 2 个 `pendingItems`（source `reply`）。
- 动作：① 读顶栏 `dsha-header-collapsed-alert` 的可见性；② 折叠左栏再看；③ 展开回看。
- 可见预期（合同 `product.md` P1「主页顶栏仅在左栏折叠时补显待拍板胶囊」）：左栏展开 → 顶栏无胶囊；
  折叠 → 补显；不能与左栏「等你拍板 · 1」重复。
- 领域真态：`matters.status=pending_confirm`、`pendingItems.length=2`；无状态变化。
- 对抗变体：2 项全部答完（`pendingItems=[]`）→ 胶囊与计数一起消失。
- derived_from_sut_code: false（依据：合同 P1 单点提醒降噪）。
- **结果：FAIL** → `BUG-1118`。实测 `pill="1 件等你拍板 待拍板"`, `collapsed:false`, `visible:true`。
- 同一现场顺带：逐项填完所有 answer 后点「全部按默认确认」→ 逐项成功但最后补发零项 bulk answer → 409「当前状态已发生变化，请刷新后再试。」→ `BUG-1105`（2 项都填的真实 UI 复现，state 最终 turned/pending 0）。
- PASS 的旁证：2 个 item 逐项填答/默认 bulk 清楚后 state 正确（`pendingItems=0`，状态 `turned`）。

## SC-02 · 记忆「改 → 忘」不该把改前的旧文复活

- 前置状态：`USER.md` 有「沟通偏好：…」条目，Memory Hub 已加载。
- 动作：① 点该条「改」→ 保存为「沟通偏好：改成更短的一句话（E2E-EDIT）」；② 在该条点「忘掉」；③ 读 `api/cabinet.file?key=USER.md` 与 `api/cabinet.state` 的 `recentMemoryApplies`。
- 可见预期：该条被删（行不在了），不是改前的旧文案回来；domain `USER.md` 不含该条；
  `recentMemoryApplies` 的该项应体现撤销/删除，不是 `reverted` 恢复旧文。
- 对抗变体：先「改」再「忘」；以及先「改」→ 点 toast 撤销 → 再点忘掉。
- derived_from_sut_code: false（依据：`product.md` P3「行内两步改/忘」+ 按钮文案「忘掉」）。
- **结果：FAIL** → `BUG-1098`。`USER.md` 保存后是 E2E-EDIT；点忘掉后又变回 `**沟通偏好**：先给结论…`（旧文案复活），`recentMemoryApplies` 的 manual_edit 由 committed → reverted。

## SC-03 · 最近变化的「多步独立撤销」互不吞掉彼此

- 前置状态：最近变化里有两条 committed 的 apply（先记一条，再记一条）。
- 动作：① 先 add「探索撤销：新条目 AAA」（出现第二条）；② 点**较早**那条的「撤销」；③ 看较新条目是否还在、state 是什么。
- 可见预期：独立撤销只回滚较早那一项；较新的一条仍在（或者 UI 明确 needs_attention）；不允许「因为不是最新就静默把两条一起改掉」。
- 领域真态：`recentMemoryApplies` 较早项 `reverted`，较新项 `committed`；`USER.md` 里新条目仍在。
- 对抗变体：撤销一个已被后续改过的条目 → 应 409 `needs_attention` 并给出「前往处理」。
- derived_from_sut_code: false（依据：`product.md` P3「持久多步独立撤销」）。
- **结果：PASS**（本场景）。较早 undo 成功（`op-02dd…` reverted），较新 `op-b290…` 仍 committed；较早那条对应的行删除而新条留在文件里。无卡。（未发现 bug。）

## SC-04 · 在「它记得的」批准 skill 提案后，「学会的打法与资料」应立刻见新打法

- 前置状态：`growth-proposals.json` 有一条 `kind:skill, status:pending, targetScope:shared` 的提案（skillSlug `e2e-skill-probe`）；先进入 playbooks 一边加载过 list（13 条）。
- 动作：① 先切到 playbooks 记下 13 条/无该 slug；② 回「它记得的」→ 点该提案「批准并生效」；③ 再切 playbooks。
- 可见预期：新打法出现（或列表被重新拉取）；domain `growthProposals` 已是 applied。
- 领域真态：`growthProposals[gp-e2e-skill].status=applied`；playbooks 列表应含 `e2e-skill-probe`。
- 对抗变体：从 AmbientDock / DREAM 批准同类 skill → 同应更新。
- derived_from_sut_code: false（依据：`product.md` P3 两个透镜「它记得的 | 学会的打法与资料」+ 能力增长）。
- **结果：FAIL** → `BUG-1107`。state 已 applied，但切回 playbooks 仍 13 条、无 `e2e-skill-probe`（未刷新）。

## SC-05 · 只改显示名保存席位，不应丢 routing 的另外两个声明字段；两窗编辑不应互相覆盖

- 前置状态：`finance` 席 `routing` 有 whenToConsult/cannotHandle/typicalOutputs；另一个标签页也在编辑同一席。
- 动作：① 任一席编辑只改显示名 → 保存；② 读 manifest/seat.yaml 的 routing；③ 第二场景：A 打开编辑草稿但未保存，B 经 API 改 roleSummary → A 等 polling 刷新后保存。
- 可见预期：① routing 三字段仍在（未被 UI 编辑的字段不得消失）；② A 保存不能无声覆盖 B 的修改（revision 冲突或重载）。
- 领域真态：`cabinet.yaml`/`seat.yaml` 的 routing 完整；B 的 roleSummary 在 A 保存后仍保留 / 或 A 被 409 拒绝。
- 对抗变体：只改颜色；把 whenToConsult 清空；两份标签页同时保存。
- derived_from_sut_code: false（依据：`data-model.md` 的 seat.routing 字段 + revision 乐观锁）。
- **结果：FAIL ×2** → `BUG-1113`（routing 的 cannotHandle/typicalOutputs 被整块覆盖丢掉）；
  `BUG-1106`（A 被「已载入最新基线」提示，字段仍旧值；保存用新 revision 覆盖 B，实跑 state 变 A-stale-draft）。

## SC-06 · 多文件交付的阅读器：默认打开不要盖错复算收据；同目标重开不丢子文件；双击设为范例不自我取消

- 前置状态：交付包 README.md 有宿主 receipt；另有非 README 的 primary（appendix-draft.md）。
- 动作：① 从进展与成果**默认**打开（不传 file）；② 选 `README.md` 文件后再次点同一交付卡（revision 重开）；③ 快速双击阅读器 `dsha-reader-golden-<dir>`。
- 可见预期：① 看 appendix 时不能显示 README 的 host-recomputed 行（`product.md` P3 仅对宿主复算通过者展示）；② 重开仍停在 README、选中来源不丢；③ 双击只 toggle 一次。
- 领域真态：`verification.trust === host-recomputed` 只与当前文件匹配；`growthTelemetry.goldenDeliverables` 的最终含/不含该 dir。
- 对抗变体：只有 README 的包；file 请求 `?file=appendix`（已有 spec）。
- derived_from_sut_code: false（依据：`product.md` P3 交付与「仅对宿主复算通过的记录」）。
- **结果：FAIL ×3**（静态+代码对照；未跑真浏览器 scene）→ `BUG-1114`（默认 open 绕过 fileName 对账）；
  `BUG-1115`（revision reload 不传当前 file → sameSnapshot false → 清选择）；`BUG-1117`（golden 无 busy，双击最终取消）。
  `tests/host/verify-receipts.spec.ts` 只测 `?file=appendix`，default open 是缺口。

## SC-07 · `matters.json` 损坏后重启：宿主应活着并显示错误，不该 404

- 前置状态：隔离 run home 的 `cabinet/shared/matters.json` 正常；停 host 后把它写成非法 JSON（`{"broken": [1,2,`）。
- 动作：① 重启 host（`startProbeService`）；② 看服务 stderr / 打开 URL / 请求 `api/cabinet.state`。
- 可见预期：状态接口 200 带 `mattersError:true`，或至少一个用户可读错误；不能整插件不激活。
- 领域真态：cabinet-host / cabinet-roster 仍 ACTIVE；`matters.json` 损坏字节不被覆盖。
- 对抗变体：`routines.json` / `growth-proposals.json` / `memory-proposals.json` / `conflicts.json` / `knowledge/index.yaml` 各自写坏（fault2，看 state 200 与否）。
- derived_from_sut_code: false（依据：前一轮 BUG-1088 修复的既定行为 + data-model）。
- **结果：FAIL** → `BUG-1099`。stderr `refusing to collapse the file is corrupt: matters.json: invalid JSON` / `2 entries did not activate` / cabinet-roster pending；API 404、页面只剩通用「看板数据加载失败」。上一轮只测了「运行中损坏」（写后再 GET），没测「损坏后重启」的构造期 throw。
- 顺带：fault2 的 growth-proposals / memory-proposals / conflicts 均 200 + 各自 error flag（未另立卡）；growth-telemetry 200；routines 静默 [] 有 fail-open-ok 豁免（曾开 `BUG-1111`，复核后撤）。

## SC-08 · 归档→恢复的两条路径：toast 撤销与归档列表点击都要能回到一致状态

- 前置状态：`Q4预算复盘` 为 `turned`（可归档）、左栏有它；一个 active、无 pending 的时刻。
- 动作：① 点归档（`dsha-board-archive-matter-*`）→ 点 toast 的「撤销」；② 再归档 → 在「已归档」点它 → 恢复。
- 可见预期：归档计数冲减、恢复后与一开一致；归档列表点恢复要有「已恢复办理」且不再自动归档。
- 领域真态：`matters.status` 与 workspace `archivedSessionIds` 一致；state GET 不把它又翻回去。
- 对抗变体：归档后立刻刷新；归档与撤销之间另一个 tab 的 state 轮询；把 `unarchiveSession` 注入失败。
- derived_from_sut_code: false（依据：data-model 六档 + P1 已归档保险箱）。
- **结果：** 真 UI 的归档→撤销→state=turned 正常（pass）；归档→列表点开→「已恢复办理」也正常（pass）。
  静态审计另见 `BUG-1104`（unarchive 失败被吞 + 下次 state 再归档）与 `BUG-1110`（原生归档→撤销的异步竞态）；
  后者只读码未跑竞态窗口。本轮 UI 主路径未发现计数错误。

## SC-09 · DREAM / 例程的失败与并发：删除/现在整理/排队这些“显式动作”不能被悄悄丢了

- 前置状态：有 `schedule` routine；有 DREAM 运行中（或安排假 active promise）；growth-proposals 里有一条旧 optional pending。
- 动作：① 删除一条已绑 schedule 的例程（模拟 schedule.edit delete 失败）；② DREAM 运行中点「现在整理」（force）让它在 active 期间排队；③ 无新 growth 的 DREAM publish。
- 可见预期：删除失败要报错并保留可重试；queued force 完成后真跑一轮；旧 optional 应被 supersede。
- 领域真态：`schedule.list()` 不留幽灵；`state.pendingRequest` 的 force 不丢；`growth-proposals` 的 status 不滞留。
- 对抗变体：连续点两次现在整理；schedule 删除返回 `deleted:false`；suppression 过滤掉所有新提案。
- derived_from_sut_code: false（依据：data-model 状态机 / `docs/testing.md` 时序轴）。
- **结果：FAIL ×3（代码审计）** → `BUG-1101`（deleteRoutine 吞 schedule delete 失败）、`BUG-1103`（queued force 丢）、`BUG-1102`（supersede 未落盘）。
  另有 `BUG-1100`（主理人 SOUL 修改不失效 matter/topic 快照）、`BUG-1108`（dock 动作失败写成全局 state.error → 假“加载失败”）、
  `BUG-1109`（relocate 后置守卫已成 dead）、`BUG-1116`（DREAM 详情旧 response 回滚）、
  `BUG-1119`（忙席可停用，缺少 isSeatBusy 门）、`BUG-1120`（desk relocate noop 仍出「6 步无损搬家」）。

## 产出汇总（21 张活跃卡：20 P1 + 1 P2）

- 真浏览器 E2E 复现：`BUG-1098`、`1105`、`1106`、`1107`、`1118`；`1099` 是 host 启停 + 404 的 E2E；`1100` 等是审计。
- 其余 `source: audit`：1099…1120 中除上列；“最早可拦截层”均写明应落在哪层（host spec / client happy-dom / boot）。
- **未完成（下一轮）**：把这些卡的「最早可拦截层」真正落成确定性测试（本轮只给了判据与 file:line，没有新增测试资产），
  以及把 1–2 个高价值修复落地（`BUG-1099`/`1113`/`1105` 是首选）。因此本调研仍 `调研中`、issue 仍 `待落地`。

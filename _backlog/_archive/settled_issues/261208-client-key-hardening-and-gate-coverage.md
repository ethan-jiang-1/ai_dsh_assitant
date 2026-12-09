---
status: 已结
opened: 2026-12-08
settled: 2026-12-08
---

# 收口：React key 归零、门禁负控补齐、镜像漂移守卫与产品面终验

> 立卡：2026-12-08 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 全链 `pnpm check` + `pnpm probe:gates` + `pnpm check:ui` 真跑 ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-08 要求「需要做的一定要都做完」，点名授权全量推进并静默自主执行。
> 去向说明：无新持久决定——key 修复属机械改动（[`notes/implemented/AGENTS.md`](../../../notes/implemented/AGENTS.md) 豁免）、镜像守卫只是把既有决定机械化、门禁与探针属 [`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md) 已拥有的决定。默认 `none`。

## 外部结果三要素

- **触发**：维护者要求把审计后仍欠的活全部做完。
- **用户与维护者得到**：一个**零 React key 告警**的客户端（当前 25 条，藏在全绿测试背后，落在可编辑列表上就是状态错配风险）；**16 道门全部有反向对照**（当前只有 9 道，另 7 道的失败路径从未被压过）；一道**契约镜像漂移守卫**，让「手写镜像」的唯一代价从「靠人记得核对」变成机械可验；以及**产品面终验**——`cdp:journeys` 与 `walk:dirty` 是这批工作唯一还没跑过的面。
- **完成条件**：`pnpm check && pnpm probe:gates && pnpm check:ui` 全绿；`grep -c 'unique "key" prop'` = 0；探针覆盖全部 16 道门或逐门写明不可覆盖的理由；`git -C vendor/dsh status --short` 为空。

## 当前情况（基线 `93fe26c` 实测）

1. **25 条 React key 告警 / 9 个组件**，见 [BUG-489](../fixed_bugs/BUG-489-react-key-warnings-after-tsx-migration.md)。不是本战役的回归（`2e4dcc2` 同形态），但 ts-02 的「修复 2 处」严重低估；`pnpm test` 589 用例全绿，只有 stderr 露头。静态扫描给出 **33 个候选点**，分布在 `panels/{memory-hub,cabinet,routines}-panel.tsx`、`conversation/{session-views,sidebar-slots,matter-cards,ambient-dock}.tsx`、`contract/{cards,primitives}.tsx`。
2. **探针只覆盖 9/16 道门**：`PROBES` 的 `gate:` 取值集中在 `1,2,8,10,11,13,14,15,16`；门 3/4/5/6/7/9/12 没有反向对照，其红路径从未被证明能红。
3. **契约镜像无机械守卫**：`contract/contracts.ts` 里 6 个与上游同名的接口靠人记得核对（[note](../../../notes/implemented/architecture/2026-12-08-client-contract-mirror-boundary.md) 已把这条义务写进 Consequences，但没有任何东西替人执行）。
4. **`pre-commit` 快路仍可静默放过告警**：`.oxlintrc.staged.json` 走 `typeAware: false`，而 `lint:staged` 没有 `--deny-warnings`；全量 `pnpm lint` 已收紧，快路没有。
5. **产品面自本轮改动后未验**：`cdp:journeys`（J1–J12）与 `walk:dirty`（5 视口 + 暗色 + en）自 `57d56fd` 起没跑过。Chrome 已确认可用。

## 已知与未决

- **ADR 三步核查**：已读 [`docs/policy.md`](../../../docs/policy.md)（Gate 6/7 口径）、[`docs/testing.md`](../../../docs/testing.md)（禁覆盖率 KPI、禁 retry、验真实执行数）、[`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)（新守卫折入既有门禁并接线）。`notes/rejected/` 与 [`_backlog/triggers.md`](../../triggers.md) 无相关禁区。
- **已拍板关键细节**：
  - **不替换为 `import type`**：两个上游包（`dsh-client-ui-sidebar-right`、`dsh-client-ui-commands`）未进 `peerDependencies`，且镜像本就是**有意子集**；替换会把依赖面成本和「不该读的字段」一起引进来。改为**机械化核对**而非替换。
  - 镜像守卫放 **Gate 2**（该门已承载客户端契约类检查），读取 `vendor/dsh/**/lib/types/**/*.d.ts`；`pnpm verify` 与 CI 都在 `prepare.sh` 之后运行，产物保证就位，缺失即报红（不 skip）。
  - 门 7（构建新鲜度）在探针克隆里**本来就红**（克隆缺 gitignored 的 `lib/`），注入缺陷无法与既有红因区分，因此**不为它造假探针**；其余 6 道门逐门补齐，门 7 的理由写进探针表注释。

## 详细实施步骤

### S1 · BUG-489：25 条 key 告警归零
1. 按「数组成员必须带 key」逐文件补：优先用天然稳定标识（`id` / `fileName` / `lineIndex` / `seq`），无则用语义常量（`'d'` / `'a'` / `'cancel'`）。
2. 走各 helper 现有 options 通道（`smBtn` 的 `extra.key`、`tid`/`mId`）；对不接受 options 的 helper（`nTag`、`muted`、`emptyRow`）按需扩一个 `key?`，或改由 `mId` 承载。
3. 迭代信号是计数：`grep -c 'unique "key" prop'` 必须从 25 单调降到 0；每批后复跑 `pnpm test`。
4. 完成后把 BUG-489 翻 `已修` 并归档到 `_archive/fixed_bugs/`，同步 `bugs/README.md` 清单与号段。

### S2 · 门禁负控补齐（门 3/4/5/6/9/12）
1. 每道门一条 `PROBES` 条目，按既有形状（`id` / `gate` / `expect: 'catch'` / `marker` / `expectPattern` / `inject`），锚点缺失即抛错。
2. 门 7 不造探针，理由写进 `PROBES` 上方注释与 `docs/reference/commands.md`。
3. `commands.md` 与 `tools/maintenance/README.md` 的覆盖声明同步到实测数字。

### S3 · 契约镜像漂移守卫
1. 在 `checks/gates/` 新增 `contractMirrorProblems({ mirrorText, upstreamDts })`：对 6 个同上游同名接口，逐成员核对「镜像声明的成员在上游存在」，且**可选性不得比上游更宽**（镜像 optional 而上游 required 即为错）。
2. 接入 Gate 2；`v2-gates.test.ts` 配正负控（把 `priority` 改回必填、或声明一个上游不存在的成员，必须红）。
3. `docs/policy.md` 的 Gate 2 行同步。

### S4 · `pre-commit` 快路收紧
`package.json` 的 `lint:staged` 加 `--deny-warnings`；负控同 S2 的做法（含无效 disable 的探针文件必须非零退出）。

### S5 · 产品面终验
`pnpm build && pnpm check:ui`（含 `verify:fast` + `cdp:journeys` J1–J12 + `walk:dirty` 5 视口 + 暗色 + en），记录真实结果；任何视觉/几何/纯净度回归按缺陷处理。

### S6 · 收口
全链验收、BUG-489 归档、双清单同步、本卡 `git mv` 归档。

## 方案与取舍

- **为什么不趁机把镜像换成 `import type`**：见上「已拍板关键细节」。机械化核对是同一目标的低成本达成路径，且不引入依赖面风险。
- **为什么门 7 不造假探针**：一个在克隆里「本来就红」的门，注入缺陷后无法区分「我的注入让它红」还是「它本来就红」。假绿与假红一样有害，宁可写明不可覆盖。
- **为什么 key 修复不建新 helper**：`key` 是 React 的列表身份，不是组件 API；为它统一封装会把「这里没有稳定标识」这个真实信号藏起来。

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | 客户端零 React key 告警 | Deterministic logic | `src/client/**/*.tsx` | `pnpm test` 输出 `grep -c 'unique "key" prop'` = **0**，`render method of` 集合为空 | 负控：修复前基线 25 条可复现；任一新数组漏 key 时计数回升 | `pnpm test` · `pnpm lint` | none |
| **AC2** | 取样层反向对照覆盖除「克隆里本来就红」外的全部门，其余逐门写明理由 | Deterministic logic | `tools/maintenance/probe-gates.ts` | `pnpm probe:gates` 全绿、**22/22**，取样层覆盖 12 道门（1/2/3/4/8/9/10/11/13–16） | 负控：每条探针移除注入后立即转 MISS（已实测 gate-05/06 两条因克隆缺 submodule 检出与 `lib/` 而无法区分，已移除并写明改由 core 级单测兜底） | `pnpm probe:gates` | none |
| **AC3** | 契约镜像与上游声明的偏差可机械拦截 | Deterministic logic | `checks/gates/`、`contracts.ts`、`vendor/dsh/**/lib/types` | 守卫接入 Gate 2 且真树 0 违例；负例（必填化 `priority` / 捏造成员）必红 | 负控：`v2-gates.test.ts` 两组红绿 | `pnpm verify` · `pnpm test:checks` | none |
| **AC4** | `pre-commit` 快路不再静默放过告警 | Deterministic logic | `package.json` `lint:staged` | 含无效 `oxlint-disable` 的探针文件在 `lint:staged` 下非零退出 | 负控：去掉 `--deny-warnings` 立即退出 0 | `pnpm lint:staged` | none |
| **AC5** | 产品面在真实浏览器里无回归 | Orchestration | 真实 Chrome + 隔离 dev profile | `pnpm check:ui` 全绿：`cdp:journeys` 12/12、`walk:dirty` 5 视口 + 暗色 + en，零几何/纯净度回归 | 任一遮挡/样式丢失/中文泄漏即红 | `pnpm check:ui` | 视觉抽检（如需） |
| **AC6** | 收口证据齐备且 `vendor/dsh` 零改动 | Orchestration | 全仓 | `pnpm check && pnpm probe:gates && pnpm check:ui` 全绿；`git -C vendor/dsh status` 空；BUG-489 已归档 | 未归档或 vendor 脏即红 | `pnpm check` · `git -C vendor/dsh status` | none |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · key 告警归零** | 9 个组件补 key，BUG-489 归档 | 已验收 | 全量 `pnpm test` 输出 `grep -c 'unique "key" prop'` = **0**（基线 25，9 组件归零），69 文件 589/589 通过；`pnpm lint` 0/0（`--deny-warnings`）、`pnpm verify` 17/17、`vendor/dsh` 洁净；BUG-489 已翻 `已修` 归档并挂修复记录 |
| **S2 · 门禁负控补齐** | 取样层加 3 条探针（门 3/4/9），门 5/6/7/12 写明不可覆盖理由 | 已验收 | `pnpm probe:gates` **22/22**（28s），取样层覆盖 12 道门；门 3/4/9 三条新探针均 CATCH。门 5/6 试做后实测不可区分（克隆只有 `vendor/dsh` gitlink、无 `lib/`，`pinProblems` 早退、Gate 6 另有红因），已移除并把理由写进 `PROBES` 注释与 `commands.md`；途中自伤一次——Gate 9 探针的夹具字面量让 `probe-gates.ts` 自身违规，已改为运行时拼接 |
| **S3 · 镜像漂移守卫** | `contractMirrorProblems` + Gate 2 接线 + 正负控 | 已验收 | 守卫接入 Gate 2，首次运行即抓到真问题：`SidebarRightTabActions.openTab` 镜像写成可选而上游必填（consumer 的 `typeof fn === "function"` 是死分支），已改必填并简化调用点；连带发现 4 个测试夹具只 stub 了 `close`，已补齐。3 条单测（忠实投影通过 / 捏造成员红 / 宽松可选性红 / 更窄允许 / 上游缺失或接口改名 fail-closed）通过；`pnpm check` 592/592、17 门全绿 |
| **S4 · pre-commit 收紧** | `lint:staged` 加 `--deny-warnings` + 负控 | 已验收 | `package.json` `lint:staged` 已带 `--deny-warnings`；负控实测：同一份含 `react-hooks/exhaustive-deps` 违规的 `.tsx` 探针，staged 配置下带 flag 退出 **1**、不带退出 **0** |
| **S5 · 产品面终验** | `pnpm check:ui` 真跑 | 已验收 | `pnpm check:ui` rc=0，**101s**：client spec 116/116、`verify:fast` 16/16、`cdp:journeys` **ALL 12 JOURNEYS GREEN**（UI + 磁盘 + 会话账本，`consoleProblems=0, exceptions=0, failedRequests=0`）、`walk:dirty` 5 桌面视口 + `390×844` 移动端几何全 `ok:true`、`violations:[]` |
| **S6 · 收口** | 全链验收、归档、双清单 | 已验收 | 终局（Node 24.23.0）：`pnpm check` rc=0 **592/592**（69 文件）+ 17 门 + 0 克隆；`pnpm probe:gates` rc=0 **22/22**；`pnpm check:ui` rc=0 **101s**（12/12 旅程 + 6 视口几何全绿）；`git -C vendor/dsh status --short` 为空 |

## 关闭条件

AC1–AC6 全部有真实命令证据、切片台账全行 `已验收`、BUG-489 已按缺陷通道归档后，翻 `可关闭：是` 与 `status: 已结` 并 `git mv` 迁入 `../_archive/settled_issues/`，同步两边清单。

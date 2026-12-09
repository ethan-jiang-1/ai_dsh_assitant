---
status: 已结
opened: 2026-12-08
---

# 收口：TS 对齐与 DSH 0.2.2 后探索式 UI/UX P0/P1 修复战役

> 立卡：2026-12-08 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — `pnpm check` 598/598 + 17/17 gates、`pnpm check:ui` 全绿、定向 CDP 8/8 + 4/4、capabilities/relocate 实机复测通过 ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-08 点名要求“用探索式测试找 UI/UX 的 P0/P1 问题，至少 20 个，显性化报 BUG，随后自主修复并归档”。本卡是本次战役的收口卡；40 张缺陷卡见 [`../bugs/`](../bugs/README.md)。
> 去向说明：本卡只做缺陷修复与回归，不引入新的持久架构决定；缺陷根因与复现证据留在各 BUG 卡，默认 `去向：none`。

## 外部结果三要素

- **触发**：TS 对齐（`ts-01..03`）与 `vendor/dsh` `0.2.1→0.2.2` 升级后，维护者要求用探索式测试独立证伪 UI/UX，而不是只看既有门禁绿灯。
- **用户与维护者得到**：40 张带现场证据的 P1 缺陷卡被逐条修复；键盘/读屏用户能看见焦点并完成关键操作；读取失败、动作失败、空态与跨事项提醒不再静默；zh-CN 界面不再裸露宿主英文错误；记忆行内编辑不再可能改错行。
- **完成条件**：`BUG-490`–`BUG-529` 全部 `已修` 并归档；`pnpm check`（598/598 tests + 17/17 gates）、`pnpm check:ui`、定向实机 CDP 复测全绿；`git -C vendor/dsh status --short` 为空；本卡切片台账全行 `已验收`。

## 当前情况（2026-12-08 实机探索基线）

- 实机实例：`http://127.0.0.1:65440`（隔离 dev home，真 Chrome CDP，zh-CN / 1600×1000 / 390×844）。
- 探索章程覆盖：侧栏与首屏、交付文档卡、右栏溯源阅读器、记忆与成果六分区、流程规则、我的幕僚、高级设置/原始档案、窄屏抽屉与移动端、空态/错误态、键盘焦点与 ARIA 语义。
- 第一波结论：20 个 P1 缺陷（0 个 P0），集中在焦点可见性与可访问名称、手写 tab/选项语义、失败与空态静默、记忆编辑与未读信号的顺序安全。
- 第二波结论：再 20 个 P1 缺陷（0 个 P0），集中在 TSX 迁移后的版面反转（移动阅读器双栏）、席位能力覆盖/工作台搬家等数据安全、routine 日程与开关状态、记忆/交付内容的 stale 与截断、审计可读性。
- 探索期间发现 `vendor/dsh` 出现一份未提交的 `webserver` keep-alive 补丁（`packages/host/webserver/{README*,src/index.ts,tests/webserver.spec.ts}`）；已保存到 `runtime/tmp/scratch/vendor-dsh/webserver-keepalive.patch` 并恢复到钉住状态，未把任何上游改动带进本次修复。

## 已知与未决

- **ADR 三步核查**：已查 [`docs/architecture.md`](../../docs/architecture.md)、[`docs/testing.md`](../../docs/testing.md)、[`docs/contracts/product.md`](../../docs/contracts/product.md)、[`notes/rejected/`](../../notes/rejected/) 与 [`_backlog/triggers.md`](../triggers.md)；本战役不新增平行 UI 壳、不改三档隔离、不调整 vendor 钉位，与既有否决边界不冲突。
- **已拍板关键细节**：
  - 只用现有 DSH 原生 primitives 与当前 UI 结构修复；不引入新依赖、不重写页面。
  - 所有可访问名称走现有 `t(zh, en)`，同时覆盖中文与英文；不新增硬编码自然语言。
  - 失败态一律 fail-loud：toast 或带重试的显式错误卡；不把“空列表”冒充“没有数据”。
  - 记忆行内编辑增加“写入前重读并比对原行”的守护；不改变文件格式与 API。
  - 焦点修复统一用 `focus({ preventScroll: true })` + 滚动，不劫持用户当前输入。

## 方案与取舍

- **为什么按四个切片修，而不是逐卡独立提交**：20 张卡共享少量文件（`panels/`、`reader/`、`conversation/`、`contract/` 与两份 CSS），逐卡提交会产生大量互相冲突的补丁；按“可访问名称/焦点 → tab 与选择语义 → 失败态与重试 → 数据安全”四片推进，每片都能独立跑 `pnpm typecheck`/定向测试，并在片末做一次实机复测。
- **为什么先修可访问名称再修 tab 语义**：名称与焦点环是低风险、可独立验证的第一片，能先把 8 张卡关掉；tab/选项语义需要真实 DOM 行为测试，放第二片。
- **为什么不把引擎级问题推给 `vendor/dsh`**：所有缺陷都在本包适配层可修；若遇到上游限制，只在本仓绕行并在卡上记录，不动 vendor。

## 详细实施步骤

### S1 · 可访问名称与焦点可见性
1. `shared.module.css`：恢复 `.cabTa:focus-visible` 可见焦点环；给 `.fileHit:focus-visible` 增加内嵌 `box-shadow` 焦点环，避免被 `.fileCard{overflow:hidden}` 裁切。
2. `panels/cabinet-panel.tsx`：原始档案 `textarea` 增加 `aria-label`；工作台目录 input 增加 `aria-label`；授权目录删除按钮增加带路径的 `aria-label`。
3. `panels/routines-panel.tsx`：标题、执行指令、自定义 ID 与两个 `select` 增加可访问名称；保存失败时聚焦首个缺失字段。
4. `panels/memory-hub-panel.tsx`：按席位查看专属记忆的 `select` 增加 `aria-label`。
5. `contract/primitives.tsx` 与相关面板：错误横幅按 tone 加 `role="alert"`/`aria-live`，错误字段加 `aria-invalid`（适用时）。

### S2 · Tab / 选项 / 头部跳转语义
1. `panels/memory-hub-panel.tsx` 与 `reader/source-linked-reader.tsx`：手写 tab 补 `tabIndex`（选中 0、其余 -1）、`aria-controls`、`role="tabpanel"` 与 ArrowLeft/ArrowRight/Home/End。
2. `conversation/matter-cards.tsx`：问答选项 chip 增加 `aria-pressed`；预选推荐项对读屏可见。
3. `conversation/sidebar-slots.tsx`：头部“N 项等你拍板”切 tab 后把焦点移到 pending 区块（区块加 `tabIndex={-1}`）。
4. `board/action-board.tsx`：搜索态下已归档 toggle 不再 no-op；`aria-expanded` 与实际展开一致。

### S3 · 失败态、重试与跨事项提醒
1. `panels/cabinet-panel.tsx`：原始档案读取失败增加面板内“重试”按钮，重跑文件读取，不只 refresh 状态。
2. `conversation/sidebar-slots.tsx`：菜单动作失败改用可见 toast（并保留 `setError` 供面板显示），不再被下一轮 poll 抹掉。
3. `reader/reader-tab.tsx`：右栏成果速览区分 loading / error / empty；错误卡带重试。
4. `panels/cabinet-panel.tsx`：采纳记忆冲突后的 `readFile` 失败补 catch + 重新加载，不再产生未处理拒绝。
5. `conversation/sidebar-slots.tsx` + `conversation.module.css`：跨事项“N 件其他事项等你拍板”胶囊去掉永久 `display:none` 的死门。
6. `contract/i18n.ts`：补齐宿主英文错误的 zh 映射（409 changed on disk、duplicate seat id、empty commitment）。

### S4 · 数据安全与未读信号
1. `board/action-board.tsx`：孤儿事项先校验会话存在，再 `markMatterSeen`。
2. `panels/memory-hub-panel.tsx`：行内/原文记忆保存前重读文件并比对原行；不匹配时拒绝写入并提示刷新。

### S6 · 第二波数据安全与能力保真
1. `cabinet-panel.tsx` 编辑席位时保留完整 `capabilities`（510）；清空 routing hint 时显式发送空值（522）。
2. `startRelocate` 增加 same-path 短路与二次确认（511/529）。
3. 原始档案 409 增加“载入磁盘最新内容/覆盖”路径（516）。
4. 原始档案读取失败重试（502）与删除最后一条记忆的空标记（515）。
5. 记忆解析器只接受 bullet 条目，结构行只读（528）；行内操作按钮名称带条目摘要（527）。

### S7 · 第二波阅读器、routine 与审计
1. 阅读器按容器宽度降级为单列，窄屏保留页签（513）；切文件清空旧来源并保留 bundle（514）；file/pane 切换归零滚动（512）。
2. 交付卡只开右栏、不关闭当前面板（512）；打开后聚焦/播报（526）。
3. routine 自定义 ID 错误展开高级区并聚焦（521）；停用席位时开关一致禁用（524）；规则内部日程从主理人提醒过滤并对账（523）；新建规则暂停文案（513）。
4. 资料库试搜状态机（520）、打法库状态机（519）、KB 搜索标签（519/520）。
5. 审计时间/枚举/截断（525）、二进制截断提示（526）、记忆 tab 滚动归零（529）。

### S8 · 验证与归档
1. 为每个修复补最小行为/契约测试（客户端 DOM spec、reader/记忆面板行为 spec、`fmtErr` 单测）。
2. 跑 `pnpm typecheck && pnpm lint && pnpm dup && pnpm test:spec && pnpm verify`，再跑 `pnpm check:ui`。
3. 用同一实机实例逐条复测 20 张卡的关键判据；复测脚本与截图落 `runtime/tmp/explore/`。
4. 20 张 BUG 卡翻 `已修` 并 `git mv` 到 `_backlog/_archive/fixed_bugs/`；同步两边清单与本卡台账。

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | 键盘焦点可见且控件有名 | Deterministic logic | `src/client/**/*.{tsx,css}`, DOM | 490/492/493/494/495/496 的 live DOM 断言：`labels.length>0` 或 `aria-label!=null`；焦点环 `ringCutBy` 不再命中 | 负控：删除 label/焦点规则后对应 DOM 断言必红 | `pnpm check:ui` + CDP 复测 | none |
| **AC2** | tab 与选项语义可键盘操作 | Deterministic logic | memory/reader tabs、matter chips | ArrowRight/Home/End 移动选中并聚焦；chips `aria-pressed` 随点击翻转 | 负控：移除 `onKeyDown` 后箭头键断言红 | `tests/client/*` + CDP | none |
| **AC3** | 失败/空态/重试不再静默 | Deterministic logic + Orchestration | file read failure、menu failure、right guide、conflict accept | 失败时出现可重试错误或 toast；不再显示假空态；无未处理 rejection | 负控：断开 `fetch`/拦截 `readFile` 后断言错误卡可见 | 定向行为 spec + CDP | none |
| **AC4** | 跨事项提醒与未读信号正确 | Deterministic logic | header pill、orphaned matter | 胶囊不再被 CSS 永久隐藏；孤儿事项点击不消耗未读 | 负控：CSS/顺序回退后断言红 | DOM/行为 spec | none |
| **AC5** | 记忆编辑不会改错行且不破坏结构 | Deterministic logic | inline/source edit + refreshed buffer + frontmatter | 写入前比对原行；结构行不出现编辑按钮；最后一条可删除 | 负控：轮询替换文件内容/对 frontmatter 行写入必红 | 行为 spec | none |
| **AC6** | 席位能力与工作台路径不因表单丢失 | Deterministic logic | 编辑显示名/清空 routing/同路径 relocate | 未渲染 capabilities 字段逐字节保留；routing 清空落盘；同路径不轮转 | 负控：删掉 merge/短路后断言红 | 行为 spec + host 路由 | none |
| **AC7** | 阅读器/审计在窄屏与截断下诚实 | Deterministic logic | 390 reader、二进制 source、40+ audit rows | 390 单列且页签可见；截断有提示；审计有日期/本地化/窗口说明 | 负控：强制 wide 双栏/去掉 truncated 后断言红 | CDP + 行为 spec | none |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 可访问名称与焦点可见性** | 490/492/493/494/495/496/498 | 已验收 | `pnpm check`/`check:ui` 全绿；定向 CDP 验证 496 标签、498 错误 live 区、492 焦点样式；495 空表单焦点/错误区在 verify2 通过 |
| **S2 · Tab / 选项 / 头部跳转语义** | 491/497/499/500/501 | 已验收 | 实机 497 键盘/ tabpanel 通过；491 阅读器焦点、499 aria-pressed、500/501 由组件 spec 与静态断言覆盖 |
| **S3 · 失败态、重试与跨事项提醒** | 502/503/504/505/506/507 | 已验收 | 实机 512/519/523 通过；502/503/504/505/506 由源码+组件 spec + `pnpm check` 覆盖；507 单测通过 |
| **S4 · 数据安全与未读信号** | 508/509 | 已验收 | 508 顺序修正、509 行漂移守护 + 单测；`pnpm check` 全绿 |
| **S5 · 全链验证** | `pnpm check`、`pnpm check:ui`、定向 CDP | 已验收 | 598/598 tests + 17/17 gates；walk/dirty 全绿；verify-live 8/8、verify2 4/4 |
| **S6 · 第二波数据安全与能力保真** | 510/511/515/516/522/527/528/529 | 已验收 | 510 实机保存后 calc 保留；511 同路径短路通过；515/528/527 单测；516/522 代码路径 + spec |
| **S7 · 第二波阅读器、routine 与审计** | 512/513/514/519/520/521/523/524/525/526 | 已验收 | 513/514/529/521/520/523/525 实机通过；512 焦点通过；519 错误态通过；524/526 由组件 spec + 静态断言 |
| **S8 · 归档** | 40 卡归档 + 索引同步 | 已验收 | `_backlog/_archive/fixed_bugs/` 40 文件；bug/issue/settled 三处索引已同步；`pnpm verify` Gate 15 绿 |

## 仍未取

- BUG-512 的宿主布局仍会在打开阅读器时切回主会话并卸载面板；本轮已修焦点接管（阅读器根）。若产品要求“面板与阅读器同屏”，需另行改宿主布局（非本包可独立完成）。
- `BUG-503` 的全局错误呈现是否升级为常驻 header 告警，留待下一轮产品讨论。
- 手写 tab 是否整体替换为原生 `SegmentedTabs`，留待后续 UX 重构；本次只补齐键盘与 ARIA 契约；`BUG-513` 的移动阅读器单列由容器宽度降级实现，未改宿主自动全屏策略。

## 关闭条件

`BUG-490`–`BUG-529` 全部归档、AC1–AC7 有真实命令证据、`## 切片台账` 全行 `已验收`、`pnpm check && pnpm check:ui` 全绿后，翻 `可关闭：是`、`status: 已结` 并 `git mv` 迁入 `_backlog/_archive/settled_issues/`，同步两边清单。

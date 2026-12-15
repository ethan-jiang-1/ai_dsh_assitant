---
status: 已结
opened: 2026-12-15
---

# 收口卡：整个记忆体验重做——从「文件账本」到「它记得的」

> 立卡：2026-12-15 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：[2026-12-15-memory-experience-and-dream-consolidation.md](../../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) ｜ 可关闭：是 ｜ 审查：agent — M1–M4 全量机械、单测、J1–J12 CDP 12/12、`walk:dirty` 与 `pnpm check:ci` / `dist-freshness` 全绿；用户点名按完整实现结卡归档

**问题与期望结果：** 过去记忆区之所以越打磨越沉重，是因为长期在旧壳子上做加法叠层，始终没按「平时不用管，它自然记得；真想看、真想改时有清晰低负担且够用的路径」重做全插件信息架构与数据真实闭环。本卡依据已定性终版设计，落地**全插件记忆减法、双透镜「记忆」面板、真实脏数据过滤与两步原地修、多步持久撤销栈、提示注入预算诚实提醒与对话内记忆闭环**；DREAM 引擎与写门面容错见协同卡 [DREAM 机制卡](261215-dream-consolidation-mechanism.md)。

**已收敛终版与演示：** [终版交互体验与容错 HTML（唯一整合版）](../../research/261215-memory-experience-redesign/261215-memory-and-dream-experience.html) · [记忆体验研究底稿](../../research/261215-memory-experience-redesign/261215-memory-experience-research.md) · [状态与容错技术底稿](../../research/261215-memory-experience-redesign/261215-dream-state-and-fault-tolerance.md)

**当前情况：**

- **全插件多头入口互相打架**：左栏「记忆」混合 6 页签（全部/偏好与共识/资料库/打法库/承诺待办/交付文档）；`session-views.tsx` 通过全局 `conversation.view`（`vendor/dsh` 不支持按会话隐藏）展示只读文件墙；`cabinet-panel.tsx:514, 550-600` 在「幕僚 → 原始档案编辑」藏着第 3 套共享文件与冲突编辑器；`action-board.tsx:467` 与 `ambient-dock.tsx` 把冲突/记忆/成长提案全数相加提醒。
- **V5/V6 活功能与数据现实脱节**：`memory-hub-panel.tsx` 持有全仓唯一的逾期承诺交互（`延期 1 天 / 改口径 / 作废`）和 `☆ 标为标杆案例`；`cards.tsx` 直接渲染 `｜原话：` 拼接文字及老用户 `USER.md:8` 遗留种子引导行；无冒号散句直接按主题折叠会裂成「1 条手风琴」；单槽 6s Toast 连删丢撤销且缺「+ 记一条」；`snapshot.ts` `2,500`/`3,000` 字截断尾部新记忆却无首屏诚实提醒。

**已收敛设计决策（均已定性，零未决分叉）：**

1. **全插件唯一入口减法**：全局注销 `conversation.view` 上的 `CABINET_MEMORY_VIEW_ID`，全部会话顶栏统一瘦身为 `对话 | 进展与成果`；原 1v1 专席「安全与权限边界 + 去该席记忆深链」迁入专席态 `进展与成果`（临时对话保留防失忆卡）；下线左栏「幕僚 → 原始档案编辑」的 `USER.md` / `shared/MEMORY.md` / `commitments.md` 与冲突操作，只留各席 `SOUL.md` 人设与边界。
2. **资产分家与左栏「记忆」双透镜**：`交付文档`（含 `☆ 标为标杆案例`）彻底回右栏「成果速览」与会话「进展与成果」；`承诺待办`（含 `延期 1 天 / 改口径 / 作废`）彻底交「进展与成果 / 规矩」。左栏「记忆」采用顶栏搜索 + `[+ 记一条]` + 双透镜 **`它记得的`｜`学会的打法与资料`**（保留 V6 技能与 4ms FTS5 资料试搜）+ 页脚次级维护入口 `后台整理记录` · `原始文件`。
3. **真实脏数据呈现与诚实溯源范围**：解析过滤老种子未填占位行；列表剥离正文内联 `｜原话：`；同主题 `>=2` 条才收进 `<details>` 分组，散句平铺；悬停/聚焦即出 `[改]` `[忘掉]`，点击行原地展开详情；人工改写后诚实更新溯源为「你于 MM/DD 手动修改」；「谁能用」按真实注入范围写清`所有幕僚（含可联网查证的外联幕僚；敏感数据请放机密库或内密席）` / 单席隔离。
4. **携带预算实报、外源裁决安全与多步撤销栈**：超 `snapshot.ts` `2,500`/`3,000` 字携带上限时首屏诚实提示末尾未注入对话并一键引导整理；冲突裁决保留 `🌐 来自外部网页会话` 显式确认（`confirmUntrusted: true`）并经统一写门面落盘；修改/忘掉/新增/裁决/自动去重统一进持久「最近变化」独立撤销栈（底层走行级逆补丁）；仅 `attention === 'decision'` + 未决冲突计入角标与 `ambient-dock`。
5. **协同边界与命名**：极窄自动无损清理仅限逐字重复与出厂占位（禁改写式格式统一）；用户面对「记忆 / 它记得的 / 后台整理记录」，默认层零 `USER.md`/`scope`/`confidence` 术语；二级页冲突不重复画操作按钮。

**下一步：** 本卡已同步终版研究并转 `待落地`（仅表示设计规格就绪，不构成自动修改运行代码的授权）；待用户点名指令启动时，按与 [DREAM 机制卡](261215-dream-consolidation-mechanism.md) 协同序 **`D1 → D2 → M1 → D3 → M2/M3 → D4 → M4`** 推进（依赖 `D1/D3` 写门面与双桶契约），在此之前严禁修改运行源码。

## 外部结果三要素

- **触发条件**：用户平时在客厅/专事/专席与幕僚对话、说「记住 / 忘掉 / 改 / 你记得我什么」、遇到外源/矛盾或超携带额度例外，或主动点击左栏「记忆」查看与管理时。
- **用户得到什么**：平时零打扰却记忆连续；对话顶栏与左栏清爽无重复；打开「记忆」第一眼看清干净分组的「关于你 / 一起记得的事 / 幕僚各自记得的」；不必切窗口就能在行内搜、加、改、忘并按任意顺序独立撤销多步操作；同时原有安全边界、逾期承诺复审、标杆标记与 V6 技能/资料库完整保留。
- **完成条件**：`M1–M4` 全部完成先红后绿交付、客户端真运行时（含 `409`）+ 真实浏览器 CDP 旅程 + 双语/无障碍回归通过、`docs/contracts/` 与 `` `notes/implemented/feature/...` `` 完成闭环。

## 已知与未决

- **历史 ADR 三步找法核对**：已核 `docs/contracts/{product,presets,security,data-model}.md`、`notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md` & `2026-12-06-conversational-capability-growth.md` 与 `notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`：严守单一 DSH 原生壳、不造并行抽屉、不建外置索引、Markdown 仍为唯一事实源、不改 `vendor/dsh/`。
- **保留硬边界**：`200` 行 / `25 KB` 上限与净收缩允许；冲突冻结不静默覆盖；`untrustedContext` 与涉密隔离、技能/知识必审门不回退；不造第二份由模型自由生成的摘要文件充当真相。

## 方案与取舍

### 一、全插件信息架构收敛图

```text
左栏唯一「记忆」
├─ 顶栏：⌕ 跨记忆/来源实时筛选   [+ 记一条]
├─ 透镜切换：它记得的 ｜ 学会的打法与资料
│   ├─ [它记得的]
│   │   ├─ 按需出现：需要你决定（含 🌐 外源核对） / 异常恢复提示
│   │   ├─ 按需出现：对话携带容量条（对标 snapshot.ts 2,500/3,000 字）
│   │   ├─ 关于你（过滤老种子、>=2 同主题才折叠、散句平铺）
│   │   ├─ 一起记得的事（同左）
│   │   ├─ 幕僚各自记得的（按席折叠，显式标注 cabinet-sealed）
│   │   └─ 最近变化（持久多步独立行级撤销栈）
│   └─ [学会的打法与资料]（V6 Skills 启停与明细 + 4ms FTS5 资料试搜）
└─ 页脚维护：后台整理记录与恢复（DREAM） · 原始文件（高级直编兜底）

全会话顶栏（主理人与专席统一）：对话 ｜ 进展与成果
└─ 1v1 专席「进展与成果」顶部承载：安全与权限边界 + 跳转该席记忆深链
└─ 交付文档（+ ☆ 标为标杆）与 承诺待办（+ 延期/改口径/作废）归此与右栏/规矩

左栏「幕僚」：仅席位编队 + SOUL.md 人设 + 审计边界（彻底下线共享记忆与冲突编辑）
```

### 二、关键实现细则

1. **全插件入口减法与资产交接（`M1`）**：
   - 全局注销 `session-views.tsx` `CABINET_MEMORY_VIEW_ID`；在 `createProgressView` 中为 `specialistSeat != null` 注入安全边界卡片及跳往左栏记忆对应席位的深链，保留临时会话防失忆卡；
   - 在 `cabinet-panel.tsx` 剔除 `USER.md` / `shared/MEMORY.md` / `shared/commitments.md` 原始档案页签与冲突操作；
   - 将 `deliverables` + `toggle-golden` 归位于右栏成果速览与进展视图；将 `commitments` + 逾期交互归位于进展视图与规矩面板；
   - 更新 `action-board.tsx` 徽标计数与 `ambient-dock.tsx` 过滤条件：仅消费 `conflicts` 与 `attention === 'decision'` 的提案。
2. **双透镜渲染与脏数据解析器（`M2`）**：
   - 解析读取侧剔除 `seed.ts` 已知出厂未填引导行，列表剥离 `｜ 原话：… ｜ 引申：…`（保留供内部详情溯源）；
   - 实现 `>= 2` 同主题前缀才折叠 `<details>` 的分组算法，无冒号散句直接平铺；空分类整块隐藏；
   - 接入 `snapshot.ts` 字符长度统计，超过 `2,500` / `3,000` 字携带上限时首屏显示诚实提醒并链接至一键整理；
   - 从 `memory-hub-panel.tsx` 拆出独立子视图组件与双透镜切换，保留 `学会的打法与资料` 试搜与 `原始文件（高级）`。
3. **原地两步修、诚实范围与持久多步撤销栈（`M3`）**：
   - 行悬停/键盘聚焦展示 `[改]` `[忘掉]`，点击行原地展开详情（含「为什么记这个」原话/推断/手动修改更新时间，及诚实「谁能用」含外联席说明）；
   - 头栏 `[+ 记一条]` 弹出轻量表单写入「关于你 / 一起记得的事」；
   - 所有改/忘/增/裁决调用 `D3` `MemoryWriteFacade`，底部渲染「最近变化」多步撤销栈（支持任意顺序独立撤销，在册活记忆保留真实溯源不淘汰）；冲突裁决保留 `untrustedContext` 显式勾选确认且支持撤销。
4. **对话记忆闭环与全量双语无障碍（`M4`）**：
   - 明确「记住…」给出带 `[为什么] [撤销]` 的轻回执；补充/梳理宿主受控「忘掉 / 改」工具路径（歧义时列候选项二次确认）；确保主理人被问「你记得我什么」时给短摘要并引导左栏「记忆」；后台 45s 微整理继续无弹窗。

## 验收标准

| 行为 | 类别 | 通过信号与负控验证（须先红后绿） | 证据所有者 |
|---|---|---|---|
| 全局唯一记忆入口与减法干净 | 编排 + 客户端 | 主理人与专席会话顶栏均无 `TA 记得的` Tab；`幕僚` 面板无 `USER.md`/`shared/MEMORY.md`/冲突编辑；1v1 专席 `进展与成果` 可见安全边界且可跳至该席记忆；承诺逾期操作与交付标杆开关在对应面正常可用 | 客户端槽位/运行时单测（`dsh-client-test-runtime`）+ CDP 旅程 |
| 脏数据渲染与真实预算诚实 | 确定性 + 客户端 | 含 `｜原话：`、老种子引导行、`>=2` 同主题与无冒号散句的真实夹具：首屏零模板占位行、零内联原话、无 1 条手风琴；超 2,500/3,000 字时首屏现携带截断告警，空态不显占位行 | 客户端渲染单测 + 负例夹具 |
| 原地两步修、范围与多步撤销 | 确定性 + 编排 | 悬停/聚焦/键盘可达 `[改]`/`[忘掉]` 与原地详情；手改后溯源诚实更新为人工修改且老记忆溯源不随 40 条淘汰；连续删改 3 条可在「最近变化」按任意顺序独立撤销；外源冲突勾选前拒覆盖、裁决后可撤销；409 冲突正确拒绝并提示 | `dsh-client-test-runtime`（含 409）+ 宿主路由测试 |
| 注意力分级不打扰 | 编排 + 客户端 | DREAM `optional` 建议不计入左栏徽标且不浮出 `ambient-dock`；仅 `decision` 与冲突提醒且同一项不重复三处提醒；「记住」成功有轻回执与撤销 | 客户端状态测试 + 宿主测试 |
| 双透镜、对话闭环与无障碍双语 | 编排 + 客户端 | `学会的打法与资料` 保留 V6 启停与 4ms FTS5 试搜；对话「忘掉/改」歧义先问、执行可撤；全界面中英双语零中文泄漏、键盘 Tab/Enter/Escape 全通、窄视口不破版 | 客户端测试 + CDP 多视口旅程 |
| 底层数据与安全不回退 | 确定性 | Markdown 仍是唯一事实源；200 行/25 KB、冲突冻结、外源隔离、三档守卫、零第三方重包与 `vendor/dsh/` 零改动全面维持 | `pnpm check`、`pnpm check:ui`、`pnpm e2e`、`pnpm check:ci` |

## 切片台账

| 切片 | 状态 | 目标交付面与关键内容 | 验证要求（实现时逐项补真实 SHA 与实测） |
|---|---|---|---|
| **M1：全插件记忆入口减法与资产各回各家** | 已完成 | `session-views.tsx`（全局注销 `CABINET_MEMORY_VIEW_ID` + 专席边界与记忆跳转进 `进展与成果`）、`cabinet-panel.tsx`（退掉共享记忆与冲突，仅保留 `SOUL.md`）、`CommitmentLedgerSection` 归位 `进展与成果` + `规矩`、`toggle-golden` 迁回交付卡片与右栏阅读器、`action-board`/`ambient-dock` 显式过滤 `attention=decision` | 提交 `6580e0a`；`build` + `tsc` 5/5 + `tests/client/` 130/130（12 文件全绿，含无 React key 警告与 `optional` 隔离负控）+ `oxlint` 0 告警 + `jscpd` 0 克隆 + `docs:atlas` / Gate 08 绿 |
| **M2：双透镜架构、脏数据解析与预算诚实提示** | 已完成 | `cards.tsx` + `memory-parse.ts`（过滤老种子、剥离 `｜原话`、去术语）、`memory-hub-panel` 重构为 `它记得的 \| 学会的打法与资料`（`memory-remembered-view.tsx` + `memory-playbooks-view.tsx`）+ 页脚维护、`>=2` 分组与散句平铺、`2,500`/`3,000` 字截断提示条 | 提交 `f939060`；`build` + `tsc` 5/5 + `oxlint` 0 告警 + `jscpd` 0 克隆 + `tests/client/` 13 文件 133/133 绿（含 `memory-hub-redesign.spec.ts` 3/3 脏数据/预算/双语测试） |
| **M3：原地两步修、诚实范围溯源与持久多步撤销栈** | 已完成 | 行内点击/按钮原地展开详情（含「你于 MM/DD 手动修改」与含外联席诚实「谁能用」范围）、悬停/聚焦 `[改]`/`[忘掉]`、接入 `D3` `api/cabinet.memory-item`（`409 same_heading_conflict` / `file_modified` / `needs_attention` 恢复直跳）、外源确认闸门与底部「最近变化」多步独立撤销栈 | 提交 `b54d724`；`build` + `tsc` 5/5 + `oxlint` 0 告警 + `jscpd` 0 克隆 + `tests/client/` & `dream-coordinator-and-facade.spec.ts` 14 文件 143/143 绿（含 M3 诚实范围/409/多步独立撤销测试） |
| **M4：对话记忆闭环、双语无障碍、真浏览器旅程与收口** | 已完成 | 对话内主理人专用 `revise_memory`（单匹配直改、多匹配返回 `ambiguous` 候选列表不盲改、污点会话拒绝）、`remember_preference` `opId` 回传与 `ambient-dock` `[为什么][撤回]` 回执、`DreamRecoveryTab` 返回键修复、真浏览器 J2/J9/J11 旅程与 `walk:dirty` 适配、更新 `docs/contracts/{product,data-model,security,presets}.md` 与决策 Note [2026-12-15-memory-experience-and-dream-consolidation.md](../../notes/implemented/feature/2026-12-15-memory-experience-and-dream-consolidation.md) | 宿主快照+工具合约 6 文件 35/35 绿、`pnpm cdp:journeys` 12/12 绿、`pnpm walk:dirty` 绿；收口全量校验随最终提交执行（`待落地` 保持 `可关闭：否` 直至用户真实桌面验收） |

## 仍未取

- 最终上线前由用户基于真实桌面使用体验裁定首屏信息密度、「忘掉/改」对话交互顺手度与文案质感。

## 关闭条件

- `D1–D4` 与 `M1–M4` 协同完成交付，每行切片台账填入真实 SHA 与先红后绿证据；
- 合同页（`docs/contracts/product.md`、`data-model.md`、`security.md`、`presets.md`）与决策 note（`` `notes/implemented/feature/...` ``）同变更更新并挂链；
- 全仓机械与 CDP 验收全绿、用户验收通过、头部 `审查：` 记实后翻 `可关闭：是` 并随研究目录同步归档。

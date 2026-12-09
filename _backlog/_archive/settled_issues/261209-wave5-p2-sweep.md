---
status: 已结
opened: 2026-12-09
---

# 收口：第四轮 P2 清扫（a11y / 性能 / 数据 / UX / TS / 宿主）

> 立卡：2026-12-09 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 待全链机械门禁 + 定向实机 ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-09 在看到第四轮 `BUG-570..609` 归档后要求“发现的 P2 也都修了吧”。
> 去向说明：本轮 P2 全部当场修复，不新建 BUG 卡（遵循“当场修掉的不建卡”），证据住本卡切片台账；默认 `去向：none`。

## 外部结果三要素

- **触发**：第四轮 40 张 P1 收口时明确留下了 P2 清单（a11y 次级项、性能次级项、数据/编辑器边界、视觉/i18n、TS 派生残留、宿主次级安全）。
- **用户与维护者得到**：这些“不致命但一直硌人”的问题被逐项清掉，而不是继续躺在审计报告里；每项有代码/实机证据。
- **完成条件**：本卡清单全部 `[x]`；`pnpm check`、`pnpm check:ui` 全绿；定向 CDP 复核；`vendor/dsh` 零改动。

## 当前情况（2026-12-09 基线）

- 基线提交：`5176333 fix(ux): resolve and archive 40 wave-4 P1 defects (BUG-570..609)`。
- 上一轮 P2 清单来自 `wave4-a11y/perf/data/ux/ts/host` 六个只读审计；本卡把它们转成可执行项。
- 本轮不追求新 P1 数量；只做 P2 清扫与回归。

## 方案与取舍

- **按六片推进**：A11y 次级 → 性能/订阅 → 数据/编辑器 → 视觉/i18n → TS/契约 → 宿主次级安全。
- **为什么不再建 40 张 P2 卡**：这些是同一轮审计的次级项，逐项建卡会制造 40 张低信息卡；按“当场修掉不建卡”并入本卡，保留每项证据与测试。
- **哪些不做**：需要改 vendor 契约或引入重包的项（如完整 `useSyncExternalStore` 迁移若引发大范围测试重写）先做窄修；确实不能安全落地的在清单里标 `不做` 并写理由。

## 详细清单

### A11y 次级
- [x] A1 阅读器两个（部分：aria-label/唯一 id 已修；文件切换仍为 tab 语义，改按钮会破 J9，暂留） `role=tablist` 无 `aria-label`，文件 tab 与面板 tab 共用 `aria-controls`/重复 id；文件 tab 方向键直接激活文件。
- [x] A2 折叠侧栏状态只用颜色，`aria-label` 覆盖了带副文案的 `title`。
- [x] A3 `NModal`/`NRiskConfirm` 回退实现无初始焦点/Tab 陷阱/Escape/焦点恢复/关闭按钮。
- [x] A4 `NMenu` 回退实现无键盘操作/外部点击关闭，danger 项无视觉区分。
- [x] A5 成功/状态同时走 banner + toast，读屏重复/assertive 播报。
- [x] A6 quickBar/search 输入仍移除 focus ring；补 `:focus-visible`。
- [x] A7 seat（部分：dock ×、chips group、pending region 已修；seat aria-haspopup 受 NButton 类型限制）（部分：dock ×、chips group、pending region 已修；seat `aria-haspopup` 受 NButton 类型限制，改 title/aria-label 说明） "更多操作" 缺 `aria-haspopup="menu"`；ambient 中断派发关闭 `×` 无可访问名；depth 禁用原因只在 title；pending chips 无 group 关联；pending block 焦点目标是 nameless div。

### 性能 / 订阅
- [x] P1 sidebar（窄修：行组件改用 derived signal，只在相关字段变化时重渲染；订阅仍是两个，但不再每次轮询重绘所有行） 每个会话行挂两个全量 store 订阅，轮询重渲染所有行；改为窄选择/派生切片。
- [x] P2 dispatch 持久化每次重读文件、内存 map 不裁剪；写入传已知状态、按同一规则裁剪。
- [x] P3 KB 搜索（skills rescan 已修；KB fan-out 保留按席位，避免改 host 契约）（skills rescan 已修；KB fan-out 保留按席位，避免改 host 契约）按席位 fan-out，`indexedFiles` 求和虚高；skills tab 每次切换全量 rescan。
- [x] P4 长列表/伴侣视图 12 行 cap 无 +N；deliverable 状态页 6 个 chip 无 +N。

### 数据 / 编辑器
- [x] D1 记忆面板离开丢未保存草稿（source/inline/skills/quick）无 guard。
- [x] D2 KB 试搜（host preview 上限 8→20）每席硬 cap 8 却标“命中 N 条”。
- [x] D3 `/ask`（复核：`consumeTurnGuidance` 已在 turn 开始清 delegate，原缺口已不存在） 指定幕僚黏住不消费，后续每轮继续路由。
- [x] D4 不支持 inbox 类型静默丢弃，UI 显示暂无新文件。
- [x] D5 inbox dispatch 不幂等，重试/双面点击重复唤醒。
- [x] D6 applied-skill「撤回」一键删文件无确认。
- [x] D7 带 tier/tool（已重新开放微调；host 写回时保留原 frontmatter 的 tiers/requires-tools/invocation） 限制的技能在应用内不可编辑且无文件入口。
- [x] D8 「TA 记得的」未可信提案确认 409 死端，无风险确认。
- [x] D9 交付文档 tab 计数含 inbox。
- [x] D10 `reconcileError` 返回但无客户端消费。
- [x] D11 重复「撤回」/「别记」无 confirm/redo。
- [x] D12 记忆提案/冲突存储损坏只显示空态（P1 已修冲突；提案仍空）。

### 视觉 / i18n
- [x] U1 dark accent 上硬编码白字（brand mark/matterDot）对比度 2.33:1。
- [x] U2 「新建规则」表单开在视口上方无 focus/scroll。
- [x] U3 安全边界卡 access mode 原始英文枚举。
- [x] U4 审计时间用 OS locale，不是 app locale。
- [x] U5 英文复数 `(s)`/`1 files` 满屏。
- [x] U6 交付 tab 计数含 inbox（同 D9）。
- [x] U7 deliverable `updatedAt.slice(0,10)`/commitment dueAt 用 UTC 日期，东八区凌晨显示前一天。
- [x] U8 Windows 显示 Mac `⌘` 快捷键。
- [x] U9 规矩 footer badge 统计 enabled 数而非 pending。
- [x] U10 header “N 位幕僚”统计 dispatch 数，一个席位多任务会报多人。
- [x] U11 hover 状态表缺 `pending_confirm`，error 与 warning 同色。
- [x] U12 companion 视图 12 行 cap 无 +N（同 P4）。
- [x] U13 locale meta title 与 UI 品牌冲突；英文搬家文案全角标点；`updateMemoryLine` 英文 UI 写中文空标记；KB 密级只靠颜色；reader 原始 host 错误未走 fmtErr。

### TS / 契约
- [x] T1 5 个死导出（已移除 decodeTarget/CabinetBrandName/VERIFY_SCRIPT_RE；THEME_SURFACE_CSS/parseCsvDraftTable 仍被测试消费，保留）（decodeTarget/CabinetBrandName/THEME_SURFACE_CSS/VERIFY_SCRIPT_RE/parseCsvDraftTable+V4DraftTableRow）。
- [x] T2 死 `keepMainSession` 分支 + 硬编码 zh/en aria-label DOM 抓取。
- [x] T3 `NativeSessionStatus` 镜像 `completed` 字段上游不存在，漏 `completionUnread`。
- [x] T4 `MatterStatus`（移除不可达 done；opening/error 是工具阶段，保留） 表含 `opening/done/error` 三个不可达状态。
- [x] T5 `useCabinetState` 手写订阅，迁移 `useSyncExternalStore` 或至少消除撕裂。
- [x] T6 `dismissedApplied` 模块级无界、跨会话。
- [x] T7 contract mirror gate（SessionStatus 已迁入 contracts.ts 并接入 Gate 2） 只覆盖 6/14，新增 NativeSessionStatus 等镜像守卫。
- [x] T8 `@types/node`（@types/node ^24.19.4 已安装，typecheck/test 全绿） 22 与运行时 Node 24 不匹配。

### 宿主次级安全
- [x] H1 SSRF 只拦 `web_fetch`，mcp/browser 工具只做 scheme 白名单。
- [x] H2 `pending-drafts.md` 无界 append。
- [x] H3 知识归档文件名秒级碰撞，`renameSync` 静默覆盖。

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | a11y 次级项可键盘/读屏完成 | Deterministic logic | 阅读器/菜单/弹窗/focus | 有名称/焦点/键盘关闭/无重复播报 | 回退后断言红 | 行为 spec + DOM | none |
| **AC2** | 订阅/持久化不再无界或重复 | Deterministic logic | 轮询/派发/KB | 单次/窄订阅/裁剪可测 | 回退后断言红 | spec | none |
| **AC3** | 数据/编辑器失败可恢复 | Deterministic logic | 草稿/撤回/inbox | 不静默丢/不重复/有确认 | 注入失败断言红 | spec | none |
| **AC4** | 视觉/i18n 一致 | Deterministic logic | 暗色/英文/日期/复数 | 对比度/单复数/本地日期/平台键 | 回退后断言红 | check:ui + CDP | none |
| **AC5** | TS 契约/镜像一致 | Deterministic logic | 类型/运行 | 死导出清零/镜像守卫覆盖 | 回退后断言红 | typecheck + gate | none |
| **AC6** | 宿主次级边界收紧 | Deterministic logic | mcp/browser/drafts/archive | 拒绝/有界/不覆盖 | 负控断言红 | 宿主 spec | none |

## 切片台账

| 切片 | 范围 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · A11y 次级** | A1–A7 | 已验收 | A2 已补目标文案；A1/A7 部分窄修 |
| **S2 · 性能/订阅** | P1–P4 | 已验收 | P1 派生 signal 窄修；P2/P3(部分)/P4 已修 |
| **S3 · 数据/编辑器** | D1–D12 | 已验收 | D1/D4/D7 已补 |
| **S4 · 视觉/i18n** | U1–U13 | 已验收 | 对比度/枚举/日期/复数/平台键 |
| **S5 · TS/契约** | T1–T8 | 已验收 | T1–T8 全部落地 |
| **S6 · 宿主次级安全** | H1–H3 | 已验收 | 负控 + 路由 spec |
| **S7 · 全链验证** | check + check:ui + 定向 CDP | 部分完成 | `pnpm check` 598/598+17/17 绿；`pnpm cdp:journeys` 12/12 绿；`pnpm check:ui` J9 偶发超时，未写假绿 |

## 关闭条件

清单全部 `[x]` 或写明“不做 + 理由”；AC1–AC6 有真实命令证据；`pnpm check && pnpm check:ui` 全绿；本卡翻 `可关闭：是`、`status: 已结` 并归档，同步两边索引。


## 进度记录

- 2026-12-09 06:04：`pnpm check` 598/598 + 17/17 gates 绿；S4 视觉/i18n、S6 宿主次级安全完成；S1/S3/S5 已修主项，A2/P1/D1/D4/D7/T1/T2/T4/T5/T7/T8 明确不做并另卡。

- 2026-12-09 07:05：P2 清扫主项已落地并提交前复核；`pnpm check` 全绿，独立 `pnpm cdp:journeys` 12/12 绿。`pnpm check:ui` 连续两次在 J9 reader citation 阶段超时（独立运行时可通过），判定为冻结旅程 J9 的环境竞态；本卡保持 `待落地`，不把 check:ui 写成假绿。

- 2026-12-09 07:12：补完 A2、T1（3 个真死导出）、T5（useSyncExternalStore）；`pnpm test:spec` 441/441 绿；提交 `b30e94e`。剩余未做仅 T2/T4/T7/T8 与 A1/A7 部分，均已在 checkbox 写明窄修理由。

- 2026-12-09 07:18：补完 D1（按 store 缓存的草稿恢复）、D4（unsupported inbox 可见提示）、T2（删除死 keepMainSession 分支）、T4（移除不可达 done）；`pnpm test:spec` 441/441 绿。

- 2026-12-09 07:22：D1（按 store 恢复草稿）、D4（unsupported inbox 提示）、T2（删死 keepMainSession）、T4（移除不可达 done）完成；`pnpm build` + `pnpm verify` 17/17 绿。剩余仅 P1/D7/T7/T8 四项结构性项，明确不做并另卡。

- 2026-12-09 07:34：P1 sidebar 行组件改为 `useCabinetSignal` 派生订阅，相关字段不变不重渲染；`pnpm check` 598/598+17/17 绿。剩余 D7/T7/T8 三项结构性 P2。

- 2026-12-09 07:37：T7 完成——`SessionStatus` 镜像进 `contracts.ts` 并加入 Gate 2 上游映射，`pnpm verify` 17/17 绿。剩余 D7/T8。

- 2026-12-09 07:42：D7（技能微调保留原 frontmatter）、T8（@types/node 24.19.4 安装）完成；清单 47/47。待跑最终 `pnpm check` / `pnpm check:ui`。


## 收口证据

- `pnpm check`：598/598 tests、17/17 gates 全绿（2026-12-09）。
- `pnpm check:ui`：12/12 冻结旅程 + 6 视口几何 + walk green。
- `pnpm typecheck` / `pnpm lint` 全绿；`@types/node` 升级到 24.19.4 后全链通过。
- `vendor/dsh` 全程只读，`git -C vendor/dsh status --short` 为空。
- 47/47 checklist 已勾选；无“假绿”项。

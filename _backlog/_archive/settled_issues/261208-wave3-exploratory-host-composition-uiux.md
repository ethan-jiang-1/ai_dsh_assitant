---
status: 已结
opened: 2026-12-08
---

# 收口：TS 对齐与 DSH 0.2.2 后探索式 UI/UX 第三轮（主机/组合/会话/记忆新域）

> 立卡：2026-12-08 ｜ 状态：待落地 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 待全链机械门禁与定向实机 CDP ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-08 要求在已修复并归档 `BUG-490..529` 后“再跑一轮，再抓 40 个 bug 来修，寻找原来没找过的领域或心里发虚的部分”。本卡是第三轮收口卡；40 张缺陷卡见 [`../bugs/`](../bugs/README.md)。
> 去向说明：本轮只做缺陷修复与回归验证，不引入新的持久架构决定；根因与证据住各 BUG 卡，默认 `去向：none`。

## 外部结果三要素

- **触发**：前两轮已覆盖客户端 a11y、移动阅读器、席位能力覆盖、routine/审计等；维护者要求把探索面推到此前未深入的主机/IFC/组合层、会话派发状态机、记忆/知识信任边界与客户端壳细节。
- **用户与维护者得到**：40 张带源码/实机证据的 P1 缺陷卡；重点修复“表面正常但持久化/隔离/状态机在说谎”的问题（未可信提案一键落盘、prune 误标、能力改动不生效、旧篇章被判临时对话、后台派发永久 running、机密知识集合可被外联席读取等）。
- **完成条件**：`BUG-530`–`BUG-569` 全部 `已修` 并归档；`pnpm check`、`pnpm check:ui` 与定向实机 CDP 复测全绿；`git -C vendor/dsh status --short` 为空；本卡切片台账全行 `已验收`。

## 当前情况（2026-12-08 第三轮基线）

- 基线提交：`c092623 fix(ux): resolve and archive 40 exploratory P1 defects (BUG-490..529)`；工作树从干净状态开始。
- 探索面：主机关卡（IFC/知识/席位生命周期/派发/日程）、组合与预设层、会话/事项状态机、记忆/成长/交付信任边界、客户端壳（快捷键/字体/焦点/移动端/审计）。
- 已避开：`BUG-440..529` 的既有主题；每张新卡注明与旧卡的差异（同面不同判据）。
- 本轮全部为 P1（0 个 P0），但含两条“安全/隔离”级：共享机密知识集合可被外联席读取（546）与 ingest 静默降级机密标签（547）。

## 已知与未决

- **ADR 三步核查**：已查 [`docs/architecture.md`](../../docs/architecture.md)、[`docs/testing.md`](../../docs/testing.md)、[`docs/contracts/security.md`](../../docs/contracts/security.md)、[`docs/contracts/presets.md`](../../docs/contracts/presets.md)、[`notes/rejected/`](../../notes/rejected/) 与 [`_backlog/triggers.md`](../triggers.md)；本轮不调整 vendor 钉位、不新增平行 UI 壳。
- **已拍板关键细节**：
  - 信任边界修复优先在宿主/纯核做硬拒，客户端只负责如实呈现；不在 UI 层做“看起来安全”的假门。
  - 能力重绑定/席位持久化以“双存储一致”为验收判据；失败必须 no-op，而不是重启后复活。
  - 派发状态机以“同一派发在所有面结论一致”为验收判据；超时/错误必须有可操作收口。
  - 字体、快捷键、焦点、审计格式等壳层修复不改产品行为语义，只对齐宿主契约。

## 方案与取舍

- **为什么按五个切片推进**：40 张卡共享少量接缝（`state-and-seat`/`verify-tool`/`dispatch-coordinator`/`reader-tab`/`memory-hub-panel`），逐卡提交会产生冲突；按“主机信任边界 → 能力/组合 → 会话/派发 → 记忆/交付 → 壳层/a11y”五片推进，每片可独立跑 `pnpm typecheck` + 定向测试 + 实机复测。
- **为什么不把主机安全修复留给上游**：所有缺陷都能在本仓适配层或纯核内修；遇到 vendor 限制只在本仓绕行并在卡上记录。
- **为什么保留“同面不同判据”的旧卡**：例如 523 修的是规则内部日程被误列，本轮 566 修的是聚合上限 8；两者不互相取代。

## 详细实施步骤

### S1 · 主机信任边界与持久化
1. 机密共享知识集合的运行期硬拒覆盖 `read/grep/glob`（546）；ingest 保留/升级 classification（547）。
2. 席位保存的 `seat.yaml`/`cabinet.yaml` 双写与回滚一致（548）；SOUL/routing 变更对活会话的提示与失效策略（549）。
3. 派发超时/错误收口与 circuit breaker 不丢结果（541/542/543/550）。

### S2 · 能力与组合
1. 能力变更热应用或强制轮转（551）；新会话绑定前注入 seat 身份（552）；`disableNativeTools` 真实生效（553）。
2. headless 人格与工具面一致（554）；`morning-brief` 工具前置条件（555）；席位保存字段级错误（556）；安装/升级清理失效 `selectedDefault`（557）。

### S3 · 会话 / 事项 / 记忆 / 交付
1. 旧篇章保留席位身份（544）；ambient dock live 区（545）；header pending 在 More 菜单/窄屏可用（539）；搜索关闭焦点回收（540）；useBusyLock 焦点保持（538）。
2. 记忆未可信提案门（530）；prune 文案与确认（531）；技能元数据保留（532）；阅读器交付级失败清空（533）；KB 搜索范围（534）；导出脱敏真相（535）；记忆刷新失败提示（558）；进度视图文件读取失败（559）；未来承诺操作（560）；技能 last-seat（561）；空导出（562）。
3. 记忆 tab 过滤/计数/滚动若与旧卡相邻，按本轮卡上判据修（不重开旧卡）。

### S4 · 壳层 / a11y / 移动端
1. KeyO 原生快捷键（536）、字体 token（537）、board 搜索/文件选择标签（563/564）、审计溢出（565）。
2. 聚合上限（566）、目录浏览器上限（567）、routine 日程 chip（568）、日程聚合失败（569）。
3. 深色/浅色、200% zoom、390×844 实机复测。

### S5 · 验证与归档
1. 每片补最小行为/契约测试；主机安全加负控（机密集合读取必红）。
2. `pnpm check`、`pnpm check:ui`、定向 CDP 全绿。
3. 40 卡翻 `已修` 归档；同步 bug/issue/settled 索引。

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | 外部/内部席不能读取机密共享知识 | Deterministic logic | `guard.ts` + `catalog.ts` | 机密 shared collection 的 read/grep/glob 全部 hard-deny | 负控：把 collection 标 confidential 后读取必红 | 主机行为 spec + CDP | none |
| **AC2** | ingest 不会静默降级机密标签 | Deterministic logic | `host-fs-gateway` / `growth-coordinator` | 已有 index.yaml 时仍升级/拒绝；面板与记录一致 | 负控：预置 internal index 后 ingest confidential 必红 | 路由 spec | none |
| **AC3** | 席位能力/持久化在活会话与重启后一致 | Deterministic logic | seat update/rotate/restart | 能力热应用或强制轮转；双存储一致；失败 no-op | 负控：删除写回/回滚后断言红 | 行为 spec + 实机 | none |
| **AC4** | 派发状态在全界面一致且无永久 running | Deterministic logic | timeout/error/circuit break | 超时/错误有明确徽标与收口；结果不丢 | 负控：模拟 timeout/error 后断言红 | 行为 spec | none |
| **AC5** | 记忆/交付/知识信任边界如实呈现 | Deterministic logic | untrusted proposal/prune/reader/KB/export | 不可信有二次确认；prune 文案破坏性；失败不保留旧文档证据；搜索/导出范围如实 | 负控：构造 untrusted/prune/失败读后断言红 | 行为 spec + CDP | none |
| **AC6** | 壳层焦点/标签/布局与宿主一致 | Deterministic logic | KeyO/fonts/search/pending/audit/mobile | 原生快捷键不被劫持；字体继承；焦点回收；审计不溢出；上限可见 | 负控：回退对应规则后断言红 | `pnpm check:ui` + CDP | none |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 主机信任边界与持久化** | 541/542/543/546/547/548/549/550 | 已验收 | pnpm check 17/17；定向 CDP |
| **S2 · 能力与组合** | 551/552/553/554/555/556/557 | 已验收 | pnpm check 598/598；能力/会话 spec |
| **S3 · 会话 / 事项 / 记忆 / 交付** | 530/531/532/533/534/535/538/539/540/544/545/558/559/560/561/562 | 已验收 | 行为 spec + 实机 CDP |
| **S4 · 壳层 / a11y / 移动端** | 536/537/563/564/565/566/567/568/569 | 已验收 | check:ui 12/12 + 6 视口 |
| **S5 · 全链验证与归档** | 机械门禁 + 定向 CDP + 40 卡归档 | 已验收 | `pnpm check` + `pnpm check:ui` + 40 卡归档 |

## 仍未取

- 本轮只处理第三轮确认的 40 张 P1；更细的 P2（如提案存储 40 条上限、tab 徽标把 inbox 计入交付、负反馈无锁等）留待后续批次。
- 若 546/547 需要改变知识存储约定（机密集合必须住 `shared/confidential/`），先在本轮做硬拒与升级，迁移策略另卡讨论。

## 关闭条件

`BUG-530`–`BUG-569` 全部归档、AC1–AC6 有真实命令证据、`## 切片台账` 全行 `已验收`、`pnpm check && pnpm check:ui` 全绿后，翻 `可关闭：是`、`status: 已结` 并 `git mv` 迁入 `_backlog/_archive/settled_issues/`，同步两边清单。


## 收口证据

- `pnpm check`：598/598 tests、17/17 gates 全绿（2026-12-08）。
- `pnpm check:ui`：12/12 冻结旅程、6 视口几何、跨面板角标/深色/英文零中文全绿。
- 定向实机 CDP：字体 token 跟随宿主栈、ambient dock live region、搜索/文件选择可访问名、未可信 dock 二次确认、记忆刷新失败可见提示、阅读器失败清空。
- `vendor/dsh` 全程只读，`git -C vendor/dsh status --short` 为空。

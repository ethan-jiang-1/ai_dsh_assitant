---
topic: UI 端到端逐页巡检
intent: 逐页看真实界面，找状态模型、页面衔接与底层支持的系统性薄弱面，供后续体系化决策
---

# UI 端到端逐页巡检（阶段 1）

> 巡检日期：2026-12-31 ｜ 代码基线：`1930786e`
> 环境：`pnpm e2e:ui --fresh`（隔离 home `runtime/e2e/home`，不碰 `runtime/harness-home`）
> 证据：本文 + 同目录 `assets/`；脚本与原始截图留在 `runtime/tmp/ui-audit/`（不入库）
> 当前阶段：已定性（2026-12-31）；巡检阶段先记发现与疑点，随后按 issue 落地，见 §7
> 二轮修复信心与 F3 定因：[261231-ui-e2e-fix-confidence.md](261231-ui-e2e-fix-confidence.md)

## 1. 这一轮先看到什么

第一轮不是只找“哪里报错”，而是把界面分成四类状态来验证：

1. **空态**：第一次进来，没有事项、交付、记忆、例行、日程时，页面是否讲清楚“这是没有，还是还没加载完”；
2. **有数据态**：dirty-seed 下的事项、待拍板、交付阅读器、移动端、暗色/英文；
3. **过渡态**：打开/关闭面板、切换页签、提交失败后取消、刷新后回哪一页；
4. **底层支持**：上述界面背后的异步加载、校验、会话选择、原生侧栏保留。

### 已经确认的三条

#### F1 · 记忆面板在文件读取完成前显示“还没有记住的个人偏好”，把加载中误报成空态

- **复现路径**：进入「记忆」面板；在文件读取尚未返回时，`关于你` 区直接渲染空态文案，而不是加载态。连续跑两遍 `webui-ux-walk`，第一遍读到 3 条用户记忆，第二遍同一 home、同一文件、同一构建却显示“还没有记住的个人偏好…”，并且 `[data-dsha-mem-prov]` 计数为 0。用自定义探针正常等待 2.5 秒后，同一文件返回 3 条、面板也恢复 3 条（`api/cabinet.file?key=USER.md` HTTP 200，内容正确）。
- **不是数据丢失**：同一时刻 `USER.md` 内容、mtime 与 `/api/cabinet.file` 响应都正确，刷新后仍在；只是面板把 `files` 的初始空值当成“已加载且为空”。
- **确定性复现**：在页内把 `api/cabinet.file` 的响应延后 2.5 秒，打开「记忆」后 350ms 看到“还没有记住的个人偏好…”，2.6 秒后同一面板出现 3 条；期间没有任何 loading/aria-busy 占位。这排除了“网络太快没看见”的解释。
- **机制位置**：`memory-hub-panel.tsx:99` 建了 `filesReq = useVersionedAsync()`，`:134` 用它加载 `USER.md`/`shared/MEMORY.md`，但面板从未消费 `filesReq.loading`；`memory-remembered-view.tsx:533` 对 `parsedUser.length === 0` 直接给空态文案。读取失败也只在 `ready[k] === false` 时提示，尚未加载完的 `ready` 为空时同样落入空态。
- **为什么值得当模式看**：这是“资源状态只有 loading/empty 两格、且空态先于 loading 判定”的典型。其它面板有各自的 loading 文案（看板 `dsha-board-loading`、例行 `正在加载例行事务…`、成果速览 `dsha-guide-loading`），说明不是一个孤立的文案遗漏，而是缺少共享的资源状态机/占位策略，谁先写谁就有不同语义。
- **证据**：[04-memory-loading-350ms.png](assets/04-memory-loading-350ms.png)（延迟 350ms 的假空态）、[01-memory-false-empty.png](assets/01-memory-false-empty.png)（walk 重跑自然撞上）；`walk-rerun/report.json` 的 `v55-memory-meta-hidden-by-default` 为 `checked:0`。

#### F2 · 新增席位校验失败后点「取消」，表单关了，但红色校验横幅仍留在「我的幕僚」页顶

- **复现路径**：我的幕僚 → 新增专席 → 展开高级安全设置 → 目录路径填 `relative/bad/path` → 保存（出现红色“授权目录须为绝对路径或 ~/ 开头。”）→ 取消。`dsha-seat-form` 消失，但 `dsha-cab-notice` 仍在页顶；只有点 × 才能消失。
- **机制位置**：`cabinet-panel.tsx:253` 的 `openDraft(next)` 在 `next == null` 时只 `setDraft(undefined)` 并 return，没有清 `notice`/`err`；`:290` 的 banner 仍从 `notice` 取；关闭表单不是清除这次表单的校验反馈的生命周期边界。
- **模式意义**：校验/提示被挂到面板级 state，而不是跟表单实例（或一次交互）同生共死。取消、关闭、切页签都会留下上一轮反馈；看起来像“页面还在报错，但已没有可改的字段”。这和 F1 同属“状态生命周期不跟界面实体走”。
- **证据**：[02-stale-validation-after-cancel.png](assets/02-stale-validation-after-cancel.png)；探针 `runtime/tmp/ui-audit/cabinet2-1.log` 里取消后 `formStill:false` 且 `notice` 仍有文案。

#### F3 · 空白专席刷新后被送回主理人，并出现 `lobby → specialist → lobby` 闪切；冷加载偶发原生侧栏 Session 引用错误

- **复现路径**：主理人 → 我的幕僚 → 机要秘书「直接对话」→ 刷新。surface 序列实测为 `lobby (100ms) → specialist (350ms) → lobby (450ms)`，最终停回「私人主理人」，用户刚打开的专席位置没有保持；中间态已用截图捕获（[05-reload-specialist-flash.png](assets/05-reload-specialist-flash.png)）。
- **底层症状**：在同一 E2E home 新建浏览器冷加载时，搜索任何内容之前（t≈1596ms）控制台就出现 `Sidebar Session opening failed: Error: Session reference "session-5f85…" is released`，调用栈落 `SidebarSessionView.dispose → ClientSessionReference.release`（原生 `ui-sidebar-right`）。不是搜索触发；重跑有时不复现，符合恢复时序竞态。
- **已定位根因（二轮实验）**：`maybeFocusPrimaryOnDay0` 初次调用时主会话尚未挂载，首次 `openSession(primary)` 抛错进入 450ms 重试；重试的 `shouldOpen()` 只看 `cur == null || sessions.byId[cur].blank === true`，不再看 `known`（座位/事项/分话题），于是把已绑定的空白专席判成“需要回主理人”。证据：`experiments/f3-owner-3.log` 的调用栈命中 `maybeFocusPrimaryOnDay0` 的 `if (shouldOpen()) ctx.uiWorkspace?.openSession(sid)`；`experiments/f3-session-1.log` 看到 `dsh.sessions.current` 从 `5f85…` 改为 `e0ca…` 发生在 DSH 恢复专席之后约 350ms；`experiments/f3-nonblank-1.log` 给专席发一条消息使 `blank=false` 后刷新，surface 停在 `specialist`、没有切换也没有 console error。
- **影响**：刷新时短暂闪屏并丢失用户所在位置（若产品期望“刷新保持当前位置”，这是衔接缺陷）；console error 是底层证据，不把它冒充成用户可见错误。修哪一层要先定产品意图。

### 正在验证的线索（先不写成结论）

- **L1 · 校验 toast 跨页残留**：例行事务空表单点「保存例行」后，页面同时出现内联错误与 toast；点「取消」后内联错误消失，但 toast 持续，并出现在随后打开的「自动化任务」页（截图 `routines-1/05-schedules.png`）。需要确认 toast 设计时长；这可能只是全局 toast 的正常行为，但会让新页面承担上一页的错误语义。
- **L2 · 侧栏会话引用的一次性控制台错误**：已升级为 F3 的底层症状；不是搜索触发，搜索前已出现。
- **L3 · 搜索“私人”没有结果**：已排除。搜索“机要”能得到 1 条「机要秘书」角色结果；`buildRoleBoardEntries` 有意只收非主理人专席。剩下的是“角色”一词是否会让用户以为也搜主理人的措辞问题，不足以当缺陷。
- **L4 · 远程连接页的“复制链接”与警告同屏**：设置 → 远程连接顶部明确写“当前地址无法用于跨设备登录”，下方“访问地址”仍给出 `127.0.0.1` 的带 token 链接和「复制链接」按钮。可能是正确的诊断提示 + 仍允许本机复制；也可能让用户复制一个已知不可用的地址。待确认产品意图。
- **L5 · 空白专席刷新后自动回主理人**：已升级为 F3；还要查 day0 合同是否允许“主动进入空白专席也被送回”。
- **L6 · 自动化任务的「新建」主按钮会把用户送回主理人**：点击后 toast 说“请直接向主理人交代定时要求，或在「自动化任务」下拉选「手动创建」”，页面也跳回主理人；真正的手动创建在同一个按钮右侧的下拉里。这是 `brand-and-home.tsx:213` 的显式拦截，是否算“引导”还是“主按钮名不副实”要产品判断。
- **L7 · 手动创建任务的 X/放弃不提示已输入内容**：填了名称与内容后点右上角 X，创建页直接关闭且草稿消失（`schedules3-1`）。「放弃」本身就是显式放弃，但 X 通常不等于放弃；需确认是否要有未保存提醒。已创建的巡检任务随后已从 UI 删除，未留测试数据。
- **L8 · 忘掉记忆后旧成功 toast 滞留**：快速记入后约 1 秒内点「忘掉」，条目已经消失、计数从 4 回到 3，但顶部仍是“已存入「关于你」 · 撤销”并带可点撤销；约 2–4 秒后才换成“已忘掉这条记忆”。`memory-forget-toast-1` 有逐时间点日志。需要确认 `loadAll()` 后的成功提示是否应覆盖旧操作提示，避免用户对着已删除条目点撤销。
- **L9 · 偶发看板错误横幅**：一次从搜索结果点击「机要秘书」角色后，左侧看板出现“看板数据加载失败，当前可能不是最新。”与重试按钮（`search-click-1/01-after-role-click.png`），同序列重跑不再出现；当次 console/exceptions/failedRequests 为空。可能是 `store.error` 被上一次刷新/切换残留，需继续复现后再定性。

## 2. 已走查页面矩阵（阶段）

| 面 | 状态 | 结果 / 证据 |
|---|---|---|
| 首屏 lobby | 干净态 | 视觉、欢迎区、composer、右侧开合均走通；截图 `clean-walk-1/01-lobby.png` |
| 左栏搜索 | 干净态 | 开/关、空结果、Esc 关闭；“机要”命中 1 个专席；`search2-1`。L3 已排除 |
| 右栏成果速览 | 空态 | 空态文案与“浏览工作区原始文件”入口可见；打开文件后切到原生文件页；`clean-walk-1/04-right-guide.png`、`05-right-files.png` |
| 我的幕僚 | 干净态 | 4 席位卡、角色设定、安全记录、新增表单、更多操作菜单均可达；F2 在此复现 |
| 记忆 | 干净态 | 三张默认 USER 记忆（正常等待时）可读；F1 在此复现；打法、席位记忆、原始文件、搜索均走通 |
| 例行事务 | 干净态 | 3 张默认例行卡、新建/编辑表单、空表单错误与取消；转自动化任务 |
| 自动化任务 | 空态 / 有数据 | 4 个筛选页签、推荐卡、新建分叉；手动创建、必填校验、创建、详情、操作菜单、删除确认均走通；测试任务已删 |
| 设置 | 3 个分页 | 通用设置、模型、远程连接全部截图；语言切英文再切回、主题切深色再跟随系统、字号步进均正常；见 L4 |
| 专席空白首屏 | 干净态 | 直接对话 → 机要秘书空白首屏可读；刷新回主场见 F3 |
| 进展与成果 | dirty-seed | `webui-ux-walk --dirty-seed` 通过：待拍板、交付卡、收件箱待拆解、角标一致 |
| 溯源阅读器 | dirty-seed | 通过：事实/边界/校验脚本/待确认项、右栏窄宽均可见 |
| 视口与主题 | dirty-seed | 1440/1280/1024/1024×560/720/390 六档 + 深色 + 英文全部通过 walk 断言 |
| 对话发送 | dirty-seed 回放 | 回放一轮后 `进展与成果` 出现、工具步骤与结果可读；未做真实模型质量评价 |
| 移动端 390 | 干净态 | 抽屉导航、记忆、例行、幕僚、设置、自动化任务、手动创建页无横向溢出；截图 `mobile-1` |
| 记忆·打法与资料 | 干净态 | 13 个内置打法、2 个资料库、筛选、空态均可读；“命中 0”是使用统计；导出标“未完全脱敏” |
| 记忆·席位记忆 / 原始文件 | 干净态 | 选机要秘书得空态；USER.md 原文可编辑区、取消/保存均出现；搜索“沟通”正确剩 1 条 |
| 自动化任务·手动创建 | 干净态 | 右侧创建页、必填校验前创建按钮禁用、填完启用；创建 1 条任务、列表出现、详情/更多菜单/删除确认均走通并清理 |

**没有通过但已排除的 walk 失败**：干净态 walk 第一次在右栏/设置处出现两次 CDP `Runtime.evaluate` 20s 超时，重跑不复现；干净态 walk 的 `lobby · 进展与成果: surface missing` 是空 home 没有对话 tab（不是产品缺页）；`v55-memory-meta-hidden-by-default checked:0` 是 F1 的加载竞态。上述不能当作独立缺陷上报。

### 验证层自己也出了假红 / 不稳定信号

- **T1 · 干净态 `webui-ux-walk` 的两个检查假设了有数据**：空 home 没有对话 tab，`lobby · 进展与成果` 仍走 `clickAndWait` 再断言 `tab-opens-at-top`，于是报 `surface missing`；`v55-memory-meta-hidden-by-default` 在打开「记忆」后立刻数 `[data-dsha-mem-prov]`，不等文件读取，于是 F1 的竞态直接变成 walk 红/绿随机。两遍同样的 URL walk，第一遍这条通过、第二遍 `checked:0`，可作证。
- **T2 · 首轮 walk 的 CDP 超时不稳**：同一次干净态 walk 在右栏与设置处出现两次 `Runtime.evaluate timed out after 20000ms`，重跑不再复现；同一轮后面还能继续操作，不能证明是页面死锁。把它记作基础设施噪音，而不是产品缺陷。
- **判断**：`--dirty-seed` 18 个步骤全绿说明主路径有覆盖，但干净态 walk 目前不能直接当“全绿/全红”的证据；修产品 F1 时，测试也要加“加载中”断言和稳定等待，否则会继续用 flaky 红掩盖真正的产品语义。
- **T3 · 冻结旅程对 F3 有盲区**：J8 只在“空白专席 → 发一轮 → hero 消失”后断言 `dshaSurface`，没有在空白专席刷新；J9 的真实 reload 断言只要求 surface ∈ `lobby|matter|specialist`，不要求留在刷新前的面。因此 F3 可以在 12 条 J 全绿时存在。

## 3. 系统性聚类（暂定）

- **C1 · 资源状态机**：F1。`useVersionedAsync` 的 loading 在记忆文件这一路没有接到 UI；同屏多个面板各自实现加载/空/错。危险不是这一句空态，而是任何新异步资源都可能默认“空”。
- **C2 · 反馈生命周期**：F2、L1、L7、L8。校验、提示、草稿挂在面板或全局，不跟“这次表单 / 这条操作”绑定；取消、关闭、切页不会自动清理，成功/失败提示会在数据变化后仍显示旧文案。需要 operation-scoped feedback 和未保存保护，而不是再加几个手动 `setNotice(undefined)`。
- **C3 · 原生↔插件衔接**：F3、L5、L6。DSH 的 session restore、侧栏 Session view、原生“新建”按钮的拦截与插件自己的 day0/home/seat 路由叠加；结果是刷新位置丢失、主按钮跳走、空专席闪切和 console 引用错误。需要一份显式的“页面/会话选择所有权”契约，区分 native restore 与 plugin redirect。
- **C4 · 验证层盲区**：T1–T3。空态、loading、reload 的位置断言缺位，walk 还有假红；即使 12 条 J 全绿，仍能藏 F3。体系化方案要把“状态 × 过渡 × 断点”做成矩阵，而不是只补单个检查。

## 4. 接下来还要挖的面

- 设置：字号步进与“更多字体设置”的边界；会话偏好、发送行为、导入会话的可用性；
- 记忆：快速记一条 → 忘掉 / 编辑原文 / 编辑行内的完整反馈链；席位记忆为空时的状态是否也有 loading 语义；
- 例行事务：立即试跑、删除确认；保存后 next-run 是否刷新；编辑时“原 Cron”是否被保留；
- 自动化任务：四筛选页签、搜索、推荐卡进入创建、修改已创建任务、暂停/恢复；
- 原生 DSH 面：右侧文件 tab 的打开/关闭/分栏/全屏、会话切换、刷新后恢复位置、错误后的重试；
- 真实模型 vs 回放：dirty-seed 已覆盖回放；本轮未评模型质量，不算缺陷；
- 系统性归因：C1–C4 是否覆盖多数发现，是否需要再拆。

## 5. 复现命令

```sh
pnpm e2e:ui --fresh
node probes/cdp/webui-ux-walk.ts '<url>' --out runtime/tmp/ui-audit/walk-rerun --json
node probes/cdp/webui-ux-walk.ts --dirty-seed --out runtime/tmp/ui-audit/walk-dirty-baseline --json
```

`<url>` 用启动输出里的 URL；不要把带 token 的 URL 写进报告。

## 6. 本轮已跑（截至阶段 1）

- `pnpm e2e:ui --fresh` → preflight 绿，隔离 URL（不落 token）；
- `webui-ux-walk` 干净态 → 见 T1/T2（两次同 URL，第一遍超时、第二遍内存检查红）；
- `webui-ux-walk --dirty-seed` → 18 个步骤全绿；
- `pnpm cdp:journeys` → 12 条 J 全绿（`consoleProblems=0, exceptions=0, failedRequests=0, approvalAsks=0`）；
- `pnpm verify` / `pnpm verify:fast` → 17 项门禁通过。

## 7. 落地结果（2026-12-31）

用户授权后按 [261231 UI 端到端逐页巡检](../../settled_issues/261231-ui-e2e-surface-audit.md) 的切片台账落地：

- **F1**：`memory-remembered-view.tsx` 在 card 分支新增 `cardLoading`（`fileReady[key] === undefined`），并让 `showUserCard` 在未加载时仍可见；`tests/client/memory-hub-redesign.spec.ts` 新增延迟 fetch 用例，先红（实际读到空态文案）后绿，10/10。
- **F2**：`cabinet-panel.tsx` 的 `openDraft` 入口清 form-scoped `notice`（不调 `clearErr`，不误清 `store.error`）；`tests/client/cabinet-ui-slots.spec.ts` 新增取消/重开用例，先红后绿，33/33。
- **F3**：`maybeFocusPrimaryOnDay0` 的初始守卫与 450ms 重试守卫共用 `isKnownSession`；新增 fake-timer 重试用例（已绑定空白专席不切、未绑定空白仍回主理人），先红后绿；J8 在空白专席发送前真实 `reload` 并断言仍是 `specialist`；`pnpm cdp:journeys` 12/12 全绿。
- **T1**：`webui-ux-walk.ts` 在 URL 模式开头归一化到主理人 lobby、只点可见的右栏关闭按钮，空 home 无对话 tab 时把该步标 optional 并记录 `progress-tab-absent-on-empty-lobby`，记忆检查等待 loading 消失（10s），CDP evaluate 预算提高到 60s（只放宽传输、不放宽断言）；干净 walk 全绿。
- **T3**：J8 的空白专席 reload 断言已加；冻结旅程全绿。
- **T2**：复核为宿主负载（`uptime` load average 18–24；调试日志显示多个 step 各耗 20–22s），不是页面死锁；60s 传输预算 + `--dirty-seed --settle 5000` 后干净 walk 与 dirty walk 均在负载下通过。
- **验证**：`pnpm check:quick` 绿；`pnpm verify` 17 项绿；两套改动单测 `pnpm tdd --from-source` 43 项绿；`pnpm cdp:journeys` 12/12 绿；`webui-ux-walk` 干净态 11 步全绿、dirty-seed 19 步全绿。`pnpm check` 在宿主 load 18–24 下跑 1h45，7 个无关 host/core 用例因 60s/30s/10s 超时失败；同时暴露 eval-harness 的 case 计数仍写 55（c7b53949 已新增到 56）。已把三处 55 改 56 并跑 `tests/checks/eval-harness.test.ts` 48/48 绿；受负载影响未再完整重跑 1h45 的 `pnpm check`，不把它写成已全绿。

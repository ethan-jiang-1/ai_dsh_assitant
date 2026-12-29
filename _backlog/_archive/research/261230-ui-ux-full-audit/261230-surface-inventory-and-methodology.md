---
topic: 全表面 UI/UX 交互清单、两轮覆盖矩阵与隔离扫描方法
intent: 记录 41 个客户端模块表面地图、两轮共 116 屏真实键鼠交互覆盖矩阵、pnpm walk:dirty 基线假绿原因与仍存的 2 项环境局限
---

# 全表面 UI/UX 清单与两轮隔离扫描方法

> 范围：`packages/dsh-smart-assistant/src/client/` 全部 41 个文件、`patches/cabinet-core.patch.yml`、`patches/executive-shell.patch.yml`，以及 `probes/cdp/{webui-ux-walk,webui-frozen-journeys,ux-walk-dirty-seed,explore-kit}.ts`。
> 隔离边界：两轮全部浏览器运行均经 `tools/dev/e2e-world.ts` 的 `createE2eRunHome()` 在 `runtime/e2e/runs/` 创建临时 home 并于 `finally` 拆除，未触碰 `runtime/harness-home`（dev PID `37153`）与 `~/.dsh`，未修改任何 `packages/` 源码。

## 一、基线 `pnpm walk:dirty` 实测（为何绿灯仍漏大量低级错误）

执行 `pnpm walk:dirty`：**退出码 `0`（`walk: green`，耗时 45s）**。结构性假绿机制：

1. **`专事 · 进展与成果与交接轨` 零子断言通过**：`dirty-seed` 模式跳过打开专事画布，步骤打印 `ok` 但内部 0 条检查。
2. **`左栏 · 我的幕僚` 未点开核心交互**：只断言 `dupDelivRemoved: true` 与表单默认折叠并点取消，未测 `...` 菜单、轮转/启停弹窗、目录错误校验、克隆、`SOUL.md` 人设页签或安全审计表。
3. **`dsha-classes-defined` 对 CSS Module 失明**：只扫 DOM classList 中 `dsha-*` 字面量，漏掉 CSS Module 不存在键名（`sharedStyles.cabBetween`、`sharedStyles.info`、`styles.mb6`）。
4. **英文模式检查极窄**：`en-us-dark-chrome-zero-cjk` 仅查 10 组选择器，未扫正文、斜杠菜单、右栏导览页签、弹窗按钮、错误提示与复数语法。
5. **响应式视口与暗色模式覆盖错位**：5 视口矩阵仅跑 Lobby + Reader，`390×844` 移动端仅跑 Memory，暗色仅截 Lobby（专席/Routines/Cabinet/Audit/Reader/Modal 漏检）。

### 静态 `data-testid` 覆盖率量化

| 指标 | 数量 | 占比 |
|---|---|---|
| 客户端静态字面量 `dsha-*` testid | `181` | `100%` |
| 被 `webui-ux-walk.ts` / `webui-frozen-journeys.ts` 引用 | `44` | `24.3%` |
| 未被两套自动化探针引用 | `137` | `75.7%` |

## 二、两轮隔离全表面交互扫描总览（116 屏）

| 轮次 / 套件 | 隔离模式与重点覆盖 | 屏数 | 耗时 |
|---|---|---|---|
| **Round 1 · Pass 1 (Day-0)** | 纯空态 `zh-CN` / `light` / `1440×900`（发现原生「预览版说明」+「开始使用」双弹窗） | 14 | ~40s |
| **Round 1 · Pass 2 & 3 (Rich/Dark/EN/VP)** | 脏态 + 22 条归档分页 + 批量归档撤销 + 搜索 + 角色菜单 + 委派/斜杠菜单 + 记忆/DREAM/原始文件 + 例行删除/试跑 + 席位菜单/创建空职责/搬家/人设/审计 + 暗色 + EN + `1024×768` / `720×450` / `390×844` | 51 | 97s |
| **Round 1 · Targeted (`T1`–`T10`)** | 席位 `...` 菜单、非法目录 `aria-invalid`、空职责创建保存、暗色记忆主视图/DREAM、EN 右栏导览页签 | 8 | 55s |
| **Round 2 · Suite A** | 真实 CDP 键鼠：主场发消息、专事与 `进展与成果`、`760px` 紧凑顶栏、宿主复算绿灯阅读器 vs 多文件附录误降级、引用行高亮、阅读器暗色与全屏双栏、空白专席 1v1 与已归档成果 | 14 | — |
| **Round 2 · Suite B** | 真实 `:hover` 交叉高亮、3 组折叠并 `reload()` 持久化、窄轨 `!wide`、AmbientDock 确认记忆提案与 `撤回`、`/ask` & `/routine` 弹层、原生设置全部 3 页签（亮/暗）、全局受保护快捷键 | 12 | ~2m |
| **Round 2 · Suite C** | 记忆预算/嵌套子项/同主题 409 覆盖/成长提案生效、打法导出/微调编辑器/KB 检索命中、`matters.json`/`conflicts.json`/`dream/state.json` 损坏与 `MEMORY.md` 不可读错误 UI | 9 | ~2m |
| **Round 2 · Suite D** | 例行新建/试跑/删除、真实 CDP 点击 `...` 菜单触发轮转/停用确认弹窗（亮+暗）、停用态卡片、安全克隆对照框、编辑态暗色高级设置、桌台校验、人设脏切换弹窗、EN 全深扫（审计/克隆/例行表单/DREAM） | 16 | ~2m |

## 三、交互覆盖矩阵（Round 1 + Round 2 实测状态）

| 界面域 | 已实测并截图核验的交互 / 状态 | 仍未实拍（说明原因） |
|---|---|---|
| **左栏行动看板** | 主理人锚点、搜索展开/空态/Esc/双 `×`、手头的事 3 桶、批量归档+撤销 Toast、已归档分页（22+ 条）、角色事项下拉菜单、真实 hover 交叉高亮、3 组折叠与刷新持久化、窄轨 `!wide`、`matters.json` 损坏报错卡 | 触屏端归档无入口（静态确认）；拖拽分栏 `dragstart` 未做真窗口拖放 |
| **对话与专事画布** | Lobby Hero 引导卡、主场发消息、流式/空闲 `tok/s` 与 `缓存命中 0%`、`/ask` 与 `/` 斜杠菜单、委派下拉、AmbientDock 冲突/记忆/成长条幅、`进展与成果`（亮/暗/760px）、专席 1v1 空白与窄屏超宽裁切、原生 `medium`/`high` 思考档泄漏、全局快捷键保护 Toast | `llm-replay` 脚本未命中 `cabinet_open_matter` 创建真实子会话，故暖纸 `ViewFooter` 撞色（`F-16`）与子代理只读预览条以源码确认（待修复后在 `webui-ux-walk.ts` 补实拍） |
| **右栏导览与溯源阅读器** | 成果速览（空态/多文件/1024px 挤压/已归档展开）、阅读器绿灯 `已系统复算` vs 多文件附录 `幕僚自报` 并排对照、宽屏全屏双栏、窄栏双页签、点击引用行跳转高亮 `L2`、暗色阅读器、`cabBetween` 导致 `☆ 设为范例` 掉行、算术表头错位 | 404 错误重试态与 262k 字符截断条未单独造样本实拍 |
| **记忆 / 打法 / DREAM** | 快速记一条 + 同主题 409 覆盖、嵌套子项禁用行内改/忘、悬停双编辑图标、行内编辑、不可信冲突 `NRiskConfirm`、单席私有记忆、成长提案生效与回执、打法导出/微调编辑器、KB FTS5 命中、DREAM 空闲（亮/暗/EN）、DREAM 索引损坏恢复卡、记忆读取失败冒号悬空、`原始文件`（亮/暗/EN/390px） | `needs_attention` 回滚对比卡与 `running`/`queued` 动态态未单独构造 |
| **例行事务** | 空态、空表单校验、新建例行（暂停态）、开关、试跑、删除确认弹窗、`lastStatus: 'error'` 卡片、已完成承诺仍挂按钮、390px 蓝色标签溢出、EN `Manual run (Manual run)`、原生设置跳转 | 真实定时 `schedule` 到期提醒详情页签未触发 |
| **我的幕僚（Cabinet）** | 4 席位画廊、Day-0 引导、`...` 菜单、**轮转/停用确认窗（`继续编辑`/`放弃修改` 实拍）**、停用卡片态、编辑高级设置（暗色/授权目录 `aria-invalid` 错位）、空职责新建保存 `(cabinet-general)`、安全克隆对照框（中/英）、桌台搬家折叠栏、人设 `SOUL.md`（含脏切换守卫）、安全审计表（1440px 亮/暗/EN 裁切）、390px 移动端破版 | 原生 `NSOpenPanel`「选择目录」按 `explore-kit.ts` 规则跳过（会阻塞无头 Chrome） |
| **原生设置 / 主题 / 语言** | `通用设置` / `模型`（亮+暗）/ `远程连接` 全部 3 页签；亮色/暗色双态；`zh` / `en` 实时切换与全页 CJK 扫描 | — |

> 全部临时脚本（`cdp-human.ts`、`run-audit.ts`、`run-targeted.ts`、`suite-{a,b,c,d}-*.ts`）及 116+ 张原始 PNG 与 JSON 遥测留存于 gitignore 的 `runtime/tmp/ui-ux-audit/`，未入库。

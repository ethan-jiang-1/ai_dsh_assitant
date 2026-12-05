---
topic: UI/UX 改动后缺陷集中爆发的 git 演进取证与结构性漏因
intent: 量化还原「UI/UX 变动 → 成批缺陷余震」的因果链，重点解释为何在 6-Slice 加固之后仍爆发 BUG-395..439（45 个缺陷）
---

# UI/UX 改动后缺陷集中爆发的根因取证（`BUG-075`–`BUG-439`）

> 基准：`HEAD 280c2d6` · `git log` 历史触及 `packages/dsh-smart-assistant/src/client/` 的 63 次提交 · 全仓已登记 `BUG-*` 共 343 张（`BUG-075`–`BUG-439` 周期）。

---

## 一、时间线实证：每一轮 UI/UX 改版都拖出一条长尾缺陷波次

梳理 `git log` 中所有前端功能演进与紧随其后的修复批次，可以看到高度稳定的「**改版 → 绿灯上线 → 成批余震**」四浪循环：

| 波次 | 触发的 UI/UX 改版提交 | 紧随爆发的缺陷批次 | 核心事实 |
|---|---|---|---|
| **Wave 0 · V2/V3 原型与首屏** (2026-11-28 ~ 11-29) | `632d28e`（原生槽位 + Cabinet 面板 + 阅读器）<br>`87eaabb`（<1000 LOC 原生 UI + AmbientDock） | `BUG-075..078` (`8c76515`) → `BUG-079..081` (`b9dd661`) → `BUG-082..085` (`2fd3891`) → `BUG-086..089` (`6cb6b3c`) → `BUG-090..093` (`c76c91d`) | **19 个缺陷**连续 5 批清扫，涵盖窄屏溢出、草稿丢失、全局 Escape 误关、Dock 浮条挤压与双点击竞态 |
| **Wave 1 · 原生 Primitives 对齐** (2026-12-01 ~ 12-03) | `02aaa37`（对齐 `@deepseek-ai/dsh-client-ui-primitives` 并重开 `ui-schedule`，`+872/-508`） | `BUG-109..114` (`dc82172`) → `BUG-126..131` (`a3a38eb`/`476913b`) → `BUG-151..153` (`684ee55`) → `BUG-169..175` (`43bbd45`/`9393f88`) → `BUG-196..206` (`f897a77`) | 控件对齐原生组件与伴随页签上线后，暴露出页签打开不在顶部、深度档与原生 `effort` 撕裂、受控输入丢按键、半透明浮条透字、未经风险确认直接采纳冲突等 **~25+ 个前端/UX 缺陷** |
| **Wave 2 · V5 DSH-Native UX 大改版** (2026-12-04 ~ 12-05 晨) | `c02dc43`（Hero 标题替换）<br>`0696533`（`sidebar.workspaces` `priority: -10` 行动看板、暖纸双境、单点告警、原生提问桥接，`+3,913/-190`） | `BUG-209..218` (`b547845`, 10 个) → `BUG-219..241` (`24b3a1c`, 23 个) → `BUG-242..364`（101 个全仓审计中 ~25 个客户端/UX）→ `BUG-367..394` (`4e6c7d9`, 28 个中 ~12 个客户端/接缝，含 `BUG-393` 主场内联提问 100% 不渲染) | 一次提交重写左栏、顶栏、快捷键、归档同步与提问桥接，直接触发 **~70 个客户端与接缝缺陷** |
| **Wave 3 · 加固后余震（最值得警惕）** (2026-12-05 午后) | `c811a5f..d119bb7` 完成 **6-Slice 系统加固**：拆出 4 协调器、展开 `theme-styles.ts`、建 `dsh-client-contract-harness.ts` 与 `SlotTestRuntime` 集成、升级 `cdp:journeys` 到 V5 J1–J8、上线 4 视口 `geometry-invariants.mjs` | **`BUG-395..424`** (`f881fda`/`31b1ccc`/`0c35e60`/`3e9f332`/`dc60bed`, 30 个)<br>**`a1044c6`**（深度档补修）<br>**`BUG-425..439`** (`86b2c3c`, 15 个) | **即便在 6-Slice 全绿落地之后数小时内**，仍集中冒出 **45 个缺陷（外加 `a1044c6`）**，其中约 **78%（35+ 个）直接落在 UI/UX 与客户端↔宿主接缝**！ |

> **核心结论**：问题**不是**「某次大改版忘了写几个单测」，而是即便仓库已经把单测做到 380–420+、Gate 做到 16–17 条、甚至刚把 `cdp:journeys` 升级到 V5 J1–J8 并加上 4 视口几何断言，**每一次 UI/UX 变动或深入走查依然会系统性漏出两位数的新 UX Bug**。

---

## 二、六大高频复发 UI/UX 缺陷家族（同一类表面反复坏 4–6 次）

按 `BUG-075`–`BUG-439` 的真实故障形态聚类，超过 80% 的 UI/UX 缺陷并非孤立偶发，而是反复落在以下六条家族上：

### 1. 响应式排版 / 窄屏 / 缩放 / 浮层遮挡 / 裁剪（20+ 个，跨 5+ 轮）
- **早期批次**：`BUG-077`（阅读器双栏冗余）、`BUG-082`（审计表 `nowrap` 横向溢出）、`BUG-085`（窄舞台 Hero 芯片溢出）、`BUG-088`（长串文本撑破 diff 与阅读器）、`BUG-093`（Dock 溢出挤压统计）、`BUG-130`（空白专席 4-into-3 网格破坏）、`BUG-131`（伴随页签底部被浮动输入框遮挡）、`BUG-175`（半透明告警胶囊透出滚动正文）、`BUG-206`（窄视口网格与记忆中心溢出）、`BUG-210`（顶栏标题被压成零宽并与右栏重叠）、`BUG-213`（角标遮挡 15×15 图标）、`BUG-221`（窄轨撞底栏）、`BUG-230`（窄屏告警胶囊丢提示）。
- **6-Slice 加固后依然爆发**：
  - `BUG-402`：Memory Hub 搜索清空按钮拉伸占半屏；
  - `BUG-403`：并发原生 `<Toast>` Portal 全定死在 `top: 40px; left: 50%` 互相盖死并挡住 Undo 按钮；
  - `BUG-404`：`[class*="titleCluster"]` 设 `overflow: hidden` 直接裁掉子代理顶栏操作按钮；
  - `BUG-405`：Hero 启动卡片硬编码 `repeat(3, 1fr)` 在窄视口被压扁；
  - `BUG-406`：Cabinet 面板页忽略 macOS frameless 窗口顶部安全边距；
  - `BUG-431`：200% 缩放下窄轨条目再次撞上底栏；
  - `BUG-433`：1024px 视口下右栏阅读器文件标签被裁剪且指针无法点到；
  - `BUG-438`：1024px 视口下审计表详情列塌陷——**实质上重演了 `BUG-082`**。

### 2. DSH 宿主阴影面 / 快捷键 / 深度档 / 导航接缝（15+ 个，跨 6 轮）
- **深度档独自连爆 6 轮**：`BUG-129` → `BUG-196` → `BUG-363` → `BUG-386` → `BUG-417` → `a1044c6`。每次改动几乎都围绕「本地 `turnIntent.depthMode`」与「DSH 原生 `modelDirectories` / session `effort` / `explicitDepth`」之间的双写撕裂与回退失灵。
- **阴影左栏与快捷键/导航接缝**：`BUG-211`、`BUG-212`、`BUG-218`、`BUG-220`、`BUG-224`、`BUG-225`、`BUG-320`、`BUG-387`（Hero 卸载抹除 `dshaSurface`），**加固后仍爆发**：
  - `BUG-395`：品牌按钮点击绕过 Home 守卫直接生成孤儿会话；
  - `BUG-396`：泄漏的原生工作区快捷键允许误归档主理人根会话导致锁死；
  - `BUG-397`：冷启动恢复竞态把用户滞留在空白分话题；
  - `BUG-415`：原生归档了专席会话后永久破坏 1v1 直连与对账。

### 3. 编辑表面脏草稿丢失 / 加载竞态 / 静默覆盖（11+ 个，跨 5 轮）
- 仓库客户端存在多个并行独立手写的编辑/确认表面（Cabinet 原文编辑、Memory Hub 原文编辑、Memory Hub 行内单条编辑、Overdue 承诺改口径、Routines 新建表单、Seat 目录与人设编辑）。
- **持续复发**：`BUG-080` → `BUG-087` → `BUG-151` → `BUG-200` → `BUG-226` → `BUG-251` → `BUG-260` → `BUG-309` → `BUG-383`，**加固后仍爆发**：
  - `BUG-416`：Memory Hub 静默覆盖与跨文件误删；
  - `BUG-429`：Memory Hub 行内编辑器切行时静默丢弃未保存草稿。

### 4. 客户端状态轮询 / 异步竞态 / 页面刷新（Reload）清盘（13+ 个，跨 4 轮）
- `BUG-171`、`BUG-195`、`BUG-197`、`BUG-240`、`BUG-262`、`BUG-364`（8-rAF 竞态与缓存过期），**加固后仍爆发**：
  - `BUG-398`：打开面板或专席聊天后后台轮询停止；
  - `BUG-399`：`CabinetClientStore.mutationEpoch` 丢弃重叠刷新；
  - `BUG-400`：归档事项双 RPC 闪烁与重开竞态；
  - `BUG-410`：浏览器刷新后右栏 `SourceLinkedReader` 清空交付物；
  - `BUG-411`：未访问过对应会话时点击打开交付物静默失败；
  - `BUG-413` & `BUG-432`：点引文始终滚不到目标高亮行（两连修）。

### 5. 双语 i18n、时区与文案泄漏（7+ 个，跨 4 轮）
- `BUG-129`、`BUG-215`、`BUG-233`、`BUG-263`，**加固后仍爆发**：
  - `BUG-407`：英文 locale 模式下继续泄漏硬编码中文与内部 slug；
  - `BUG-430`：例程上次运行时间直接显示无标注的 UTC 字符串。

### 6. 待拍板与交付物前端投影错配（`BUG-409/420/424/425..428/434..436/439`）
- 同一份事项/派单/待拍板数据在宿主存储、路由 DTO 与客户端看板/进展页/阅读器之间多次裁剪映射，引发部分回答抹除兄弟待定项（`BUG-425`）、重复 ID 镜像（`BUG-426`）、空 `pending_confirm` 占住「等你拍板」桶（`BUG-427`）、元信息行混入待定清单（`BUG-434`）、90 字硬截断（`BUG-435`）、派单交付物打开错误包与假标题（`BUG-428`）、跨事项交付物泄漏（`BUG-439`）。

---

## 三、关键追问：为什么 6-Slice 加固（`d119bb7`）之后仍漏出 45 个 Bug？

对 `HEAD (280c2d6)` 的真实代码、Gate、测试与 CI 配置做静态与结构取证后，定位到 **6 条确凿的结构性盲区**：

### 盲区 1 · Gate 7b 的「Goodhart 二次变异」：CSS 解压了，TypeScript 被水平压成「不可审天书」
- Slice 3（`47b7dd2`）把 CSS 拆进了 `theme-styles.ts`（当前 2,539 行，单行 `<= 320` 字符），但 Gate 7b（[`checks/gates/build-freshness.mjs`](../../../../checks/gates/build-freshness.mjs#L126-L204)）**仍然对非样式 `.ts` 文件执行 `<= 3,000` 物理非空非注释行硬帽**（并设 90% = 2,700 行预警）。
- 在 `BUG-395..424` 修复后，为了不被 Gate 7b 拦死，开发者被迫在 `4489980` 做「压行压缩」，结果把大量 React 组件与状态机压成超长单行。实测 `HEAD` 数据：
  - `src/client/` 逻辑行计数：`2,695 / 3,000`（表面合规）；
  - **超过 160 字符的超长 TS 行高达 728 行（去注释后 705 行）**；
  - 最长单行 **`1,645` 字符**（去注释 `1,563` 字符，[`routines-panel.ts:39`](../../../../packages/dsh-smart-assistant/src/client/routines-panel.ts#L39)）；
  - [`cabinet-panel.ts`](../../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 仅 271 行却塞进 **51,160 字节**（平均 188.8 字节/行），[`memory-hub-panel.ts`](../../../../packages/dsh-smart-assistant/src/client/memory-hub-panel.ts) 仅 193 行塞进 **34,955 字节**（平均 181.1 字节/行）；
  - 88 个 `useState` / `useRef` / `useEffect` 与多层 JSX `ce(...)` 调用挤在同一行用逗号串联。
- **直接后果**：
  1. `git diff` 无法逐行审阅交互守卫与条件分支，稍做 UI 改动就会遗漏相邻分支；
  2. 抽取清晰的多行共享 Hook 或防御守卫会被「行数预算」惩罚，而把逻辑塞进 1,000 字符一行反而受奖——这直接诱发了 `BUG-416`/`429` 等逻辑漏洞。

### 盲区 2 · `walk:dirty` 与几何不变量探针压根不在 CI 门禁与 `pre-push` 里
- 检查 [`.github/workflows/ci.yml`](../../../../.github/workflows/ci.yml#L41-L55)：CI 只运行 `pnpm check`（Vitest `happy-dom` + 16 条静态门）、`pnpm probe:gates`、`pnpm cdp:journeys`、`pnpm pack-parity`、`pnpm release-smoke`——**完全没有运行 `pnpm walk:dirty`**！
- 检查 [`tools/maintenance/install-hooks.mjs`](../../../../tools/maintenance/install-hooks.mjs#L55-L62)：`src/client/` 改动时 `pre-push` 仅提示 `pnpm cdp:journeys`，同样漏掉了 `pnpm walk:dirty` 与多视口几何检查。
- 而 `pnpm test` 里的 `tests/client/*.spec.ts` 全跑在 **`happy-dom`** 下：没有真实 CSS 排版引擎、没有 `@container` / `grid` / `overflow: hidden` 裁剪、没有原生 `<Toast>` Portal 定位、没有 macOS 顶栏安全区、也没有真实 `ui-workspace` 快捷键层。

### 盲区 3 · `geometry-invariants.mjs` 是「针对 4 个旧 Bug 的点状检查」，不是「通用排版物理学」
- 检查 [`probes/cdp/geometry-invariants.mjs`](../../../../probes/cdp/geometry-invariants.mjs#L202-L318) 与 [`probes/cdp/webui-ux-walk.mjs`](../../../../probes/cdp/webui-ux-walk.mjs#L769-L824)：
  1. **只测最后一个静态界面**：4 视口几何检查只在 walk 末尾（打开右栏之后）跑一次，**从未进入** Memory Hub（`BUG-402`）、我的幕僚 Audit 表格（`BUG-438`）、Routines 面板（`BUG-430`）、Blank Specialist Hero（`BUG-405`）、Subagent 顶栏（`BUG-404`）或并发 Toast 场景（`BUG-403`）；
  2. **只检 4 条旧规则**：只算 `headerTitles`、`headerControls`、`badgePairs`、`narrowRail`，没有「零意外水平溢出」「可点击按钮/标签页不被 `overflow:hidden` 裁掉且 `elementFromPoint` 命中自己」「表格列宽与图标按钮比例不塌陷/不拉伸」「`200%` 缩放等效视口（如 `720×450`）」等通用不变量；
  3. **依赖未覆盖表面**：[`theme-styles.ts`](../../../../packages/dsh-smart-assistant/src/client/chrome/theme-styles.ts) 中有 13 处 `overflow: hidden`、5 处硬编码 `grid-template-columns`、20 处 `!important`（已顶死 `20 / 20` 棘轮上限）及多处 `[class*="..."]` 宿主内部类选择器，在未经通用几何扫描的页面上一改就炸。

### 盲区 4 · 零 `en` 语种自动化扫面 + 零 `Page.reload()` 自动化扫面
- `cdp:journeys`（J1–J8）与 `walk:dirty` 全程只在默认 `zh` locale 下跑，且全程只在一个页面生命周期内点击，**从不在关键状态后执行真实 `Page.reload()`**：
  - 于是任何硬编码中文 / 未映射英文 / 裸 UTC 时间（`BUG-233`、`BUG-263`、`BUG-407`、`BUG-430`）在浏览器端 0 检出；
  - 任何冷启动恢复竞态、重载丢失右栏上下文、未访问会话加载失败（`BUG-397`、`BUG-410`、`BUG-411`）在浏览器端 0 检出。

### 盲区 5 · 缺乏跨表面共享状态原语与「参数化 UX 契约测试」
- 6 个编辑表面各自手写一套 `dirty` / `loadStatus` / `savingRef` / `undo`，因此 `BUG-087` 修了 `cabinet-panel` 后，`BUG-226`、`BUG-383`、`BUG-429` 照样在其他编辑表面/行内编辑器上发生。
- 现有 `tests/client/` 共约 418 KB，但大量测试是**针对单个已修 Bug 编号点对点编写的**（`it('BUG-xxx ...')`）。修好一个点能守住那个点，却不能让「新加的 UI 表面或改版后的新组件」自动继承整套编辑/轮询/i18n/重载契约。

### 盲区 6 · 既有守卫自身的盲洞（以 `cabinet-composition.spec.ts:350` 为实证）
- 核对 [`tests/host/cabinet-composition.spec.ts:350`](../../../../tests/host/cabinet-composition.spec.ts#L350)：Slice 4 专门加了一条静态守卫防止 `BUG-393`（点分服务 `remote.userQuestions` 漏注册）复发，但它用的正则却是：
  ```ts
  /readOptionalService(?:<[^>]*>)?\s*\([^,]+,\s*['"]([a-zA-Z0-9_]+)['"]\s*\)/g
  ```
  字符集 `[a-zA-Z0-9_]+` **漏掉了点号 `.`**，根本匹配不到 `'remote.userQuestions'`，靠 `'sessions'` 等不带点的服务才通过 `consumedOptional.size > 0` 断言！这是一个典型的「守卫本身没经过点分服务负例验证」的隐蔽盲洞。

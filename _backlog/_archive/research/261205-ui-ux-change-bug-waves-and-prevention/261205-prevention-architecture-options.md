---
topic: UI/UX 改动防漏的五层预防体系与高 ROI 演进方案
intent: 给出可落地的测试资产、高精度静态 Gate、客户端架构收口、浏览器通用物理探针与验证节拍方案，供拍板取舍
---

# UI/UX 改动系统性防漏方案：五层预防体系与 ROI 选项

> 设计约束（对齐 [`docs/testing.md`](../../../../docs/testing.md) 与已否决边界）：
> 1. **绝不碰 `vendor/dsh`**（Gate 5）；
> 2. **不引入重型外部 Eval 框架、行覆盖率 KPI、CI `retry` 或未校准 VLM 截屏审图 PR 门**（[`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)）；
> 3. **不新增文档/账本类元门禁**（[`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md)），每条新门禁必须直接消灭产品级缺陷类并配 `tests/checks/` 负控红测。

---

## 一、五层正交防漏体系（从治本到拦截）

### Layer 1 · 客户端架构与门禁度量治本（停掉「水平压缩造 Bug 机」）

| 措施 | 具体做法 | 消灭的缺陷家族 | 成本与权衡 |
|---|---|---|---|
| **1A · 重校准 Gate 7b 度量口径** | ① 取消诱发单行堆砌的 `<= 3,000` 物理行死帽，改为：**TS 单行长度硬上限（例如 `<= 180` 字符，逐步解压现有的 705+ 超长行）+ 逻辑复杂度/薄壳边界约束（字符/语句预算或禁止平行 UI 壳，继续严禁重造聊天框/设置壳/文件预览器）**；② 维持 `!important <= 20` 棘轮（只降不升），同时对 `[class*="..."]` 宿主内部类耦合数量加**只降不升棘轮** | 解除代码可审性崩塌与「为省行数删守卫」的逆向激励；抑制样式暗战（`BUG-404`/`406`/`431`） | 中（需要分模块 `prettier`/格式化解压 `src/client/` 一次，并同步改 `checks/gates/build-freshness.mjs` 与文档口径） |
| **1B · 抽出 3 个客户端共享状态原语** | ① **`useGuardedDraft`**：统一 6 个编辑表面的 `loadReady` 防覆盖、切行/切页 `dirty` 拦截、空内容拒绝、`busy` single-flight 互斥锁与 SHA-backed Undo；<br>② **`useNativeEffortSync`**：收口深度档为唯一单源状态机（绑定 `modelDirectories` 能力 + `explicitDepth` + 原生 session effort）；<br>③ **统一展示原子**：UI 展示时间禁止裸用 ISO 串，必须经 `fmtLocalDateTime`（带时区提示） | 一劳永逸封杀编辑丢草稿/竞态（`BUG-087/151/200/226/383/416/429`）与深度档 6 连爆（`BUG-129..417/a1044c6`） | 中（重构客户端约 6 处重复状态代码，同时配合 1A 解压行限后净降复杂度） |
| **1C · 宿主阴影面「接管契约表」** | 对 `sidebar.workspaces`（`priority: -10`）等所有遮蔽原生槽位的接管点，在代码与 `client-ui-contribution` 技能中强制列清：**快捷键白名单/拦截范围、主理人根会话不可归档护栏、冷启动恢复守卫、归档双向同步** | 消除左栏阴影面与原生 `ui-workspace` 暗打架（`BUG-211/212/224/395/396/397/415`） | 低（结构化清单 + 收口进 `sidebar-slots.ts` / `action-board.ts`） |

---

### Layer 2 · 零成本高精度静态 Gate（毫秒级防整类退化）

现有 Gate 2 已封杀 `dangerouslySetInnerHTML`、`.innerHTML`、`sessionId.slice(0, 8)` 和多文件写 `dshaSurface`。以下 3 项新增检查全部是确定性 AST/正则扫描，0 误报且各自对应多次复发的历史缺陷：

1. **2A · 客户端 i18n 与时间展示卫生门禁（Gate 2 / `tests/client/`）**
   - 扫描 `src/client/**/*.ts`（排除 `theme-styles.ts` 与 `chrome/i18n.ts`）：
     - 凡包含 CJK 字符的字符串/模板字面量，必须位于 `tr(zh, en, lang)` 的第一参数位置（或明确白名单如 `lang === 'zh'` 分支内的领域正则匹配），禁止在 UI 文案拼接里裸写中文（直接拦截 `BUG-233/263/407`）；
     - 禁止在客户端渲染层直接把 `.updatedAt` / `.lastRunAt` / `.detectedAt` 等时间戳直接拼进节点文本而不经过 `fmtLocalDateTime`（拦截 `BUG-430`）。
2. **2B · `cabinet-composition.spec.ts:350` 点分服务正则修复 + 双向静态接缝守卫**
   - 立即把 `readOptionalService` 扫描正则从 `([a-zA-Z0-9_]+)` 修为 `([a-zA-Z0-9_.]+)`，并在 `tests/host/cabinet-composition.spec.ts` 加负例/正例断言确保 `'remote.userQuestions'` 真正被扫描命中。
   - **双向 CSS 类名静态对账**：静态核对 `src/client/` 消费的 `.dsha-*` 类与 `theme-styles.ts` 定义的类集合，不等价仅靠 `walk:dirty` 到运行时才发现缺少样式规则（`BUG-127`）。
   - **CSS 布局高危模式警告/守卫**：在 `theme-styles.ts` 中禁止对 `header` / `title` / `tabs` / `actions` 容器裸加无滚动或无 `min-width: 0` 保护的 `overflow: hidden`（拦截 `BUG-404` / `BUG-433`），以及禁止无 `minmax(0, 1fr)` / `auto-fit` 的硬编码多列 `repeat(3, 1fr)`（拦截 `BUG-405`）。

---

### Layer 3 · 参数化「UX 不变量契约测试」（`tests/client/`，Rung 2–3 升级）

把目前分散在 3 个超大测试文件（`cabinet-ui-slots.spec.ts` 198 KB、`companion-and-provenance.spec.ts` 90 KB、`action-board-and-native-ux.spec.ts` 88 KB）里的点状 Bug 回归测，升级为 **4 套参数化契约矩阵**——今后**任何新面板、新编辑表面、新槽位只要加入注册表，就自动接受全套契约轰炸**：

1. **Editable Surface Contract（编辑表面通用契约矩阵）**
   - 注册表覆盖全部可编辑表面（Cabinet 原文、Memory Hub 原文、Memory Hub 行内单条、Overdue 承诺改口径、Routines 新建表单、Seat 人设/目录编辑）；
   - 统一断言 6 条不变量：① 加载失败/未就绪时禁用或拒写（禁静默覆写）；② `dirty` 状态下切换行/页签/面板必须弹确认且不丢草稿；③ 空串/纯空白保存被拦截；④ 连点提交 single-flight（只发 1 次 RPC）；⑤ API 失败回滚且保留草稿；⑥ Undo 在磁盘被第三方改动时不盲目覆盖。
2. **English Locale Purity Contract（英文全表面纯净度契约）**
   - 基于 `SlotTestRuntime` + `bindLocaleSource` 在 `lang = 'en'` 下挂载全部核心表面（Action Board、Matter Card、Memory Hub、Routines、Cabinet Panel、Reader Tab、AmbientDock）并注入典型脏数据（含禁用席位、冲突、交付物、例程、待定项）；
   - 机械断言渲染树 `textContent` **零 CJK 字符**（用户自定义标题/内容夹具除外）、零内部状态枚举/slug（如 `pending_confirm`、`seat-declared`）、零未格式化 ISO 时间 `T...Z`。
3. **ClientStore Concurrency, Polling & Reload Contract（状态同步与重载契约）**
   - 覆盖 `CabinetClientStore`：突变期间重叠 `refresh()` 不丢更新（`BUG-399`）、双次 `closeMatter` 防重（`BUG-400`）、切到面板/专席后轮询降频不停摆（`BUG-398`）、`SourceLinkedReader` 从 URL/storage/session 重建后仍恢复交付物（`BUG-410`）及未访问会话直开交付物（`BUG-411`）。
4. **Host-Seam Shortcut & Surface Parity Matrix（快捷键与深度档矩阵）**
   - 在 `SlotTestRuntime` + `createDshClientContractKit` 中矩阵验证：Brand 点击与 Home 守卫（`BUG-395`）、主理人会话上 `Alt+Meta+A` 拒绝归档（`BUG-396`）、弹窗打开时 `Alt+Meta+N` 放行、已归档席位重开自愈（`BUG-415`）、深度档 `[支持/不支持 effort] × [有/无 explicitDepth] × [模型切换]` 组合矩阵（`BUG-417` / `a1044c6`）。

---

### Layer 4 · 真机浏览器「通用排版物理学探针 + 刷新/缩放压测」（`probes/cdp/`，0 LLM / 0 VLM）

这是**性价比最高的一层**。不需要 VLM、不做脆弱的像素截图比对，只靠真实 Chromium 排版引擎的 `getBoundingClientRect()`、`scrollWidth`、`getComputedStyle()` 和 `elementFromPoint()`，就能一次封杀绝大多数响应式与遮挡 Bug：

#### 4A · 把 `geometry-invariants.mjs` 升级为「全页面通用布局物理学检查」
将检查从「仅在 Walk 末尾跑 4 条旧规则」升级为 **在 `walk:dirty` 访问的每一个表面**（Lobby、进展与成果、TA 记得的、记忆与成果、流程规则、我的幕僚含 Audit 表格、空白专席 Hero、右栏 Reader、以及模拟并发 Toast 态）都自动执行：

1. **零意外水平溢出**：面板/页面容器 `scrollWidth <= clientWidth + 2`（允许明确声明横滚的表格或 tab 容器内部滚动，但本身不能撑破页面外框）；
2. **可交互元素非零宽裁剪 + Hit-Test 防遮挡**：对可见的 `button / [role="tab"] / a / input` 验证 `rect.width >= 16 && rect.height >= 16`，且其中心点调用 `document.elementFromPoint(cx, cy)` 必须命中自身或其子孙/父级触发器（这一条**通用不变量**能直接抓住 `BUG-403` Toast 互相盖死、`BUG-404` 顶栏按钮被裁剪、`BUG-431` 窄轨撞底栏、`BUG-433` 标签页不可点、`BUG-131` 底部卡片被 Dock 遮挡）；
3. **表格与网格防塌陷 / 控件防异常拉伸**：
   - `table` 数据列 `th/td` 宽度 `>= 48px`（直接抓 `BUG-438` / `BUG-082` 审计表列塌陷）；
   - 含图标清除按钮/小工具按钮宽高比不过度畸变（或宽度不超过其父容器阈值，直接抓 `BUG-402` 清空按钮占半屏）；
   - Grid 卡片宽度 `>= 140px`（直接抓 `BUG-405` 窄视口 3 列卡片压扁）；
4. **macOS frameless 顶部安全区校验**：独立面板首屏 `h1` / 顶栏控件 `top >= 安全阈值`（抓 `BUG-406`）。
5. **扩展视口矩阵与缩放等价**：除 `1440×900`、`1280×800`、`1024×768`、`1024×560` 外，增加 **`720×450`（等效 1440×900 下 200% 缩放，直接抓 `BUG-431`）**；并在 `walk:dirty` 末尾增加一轮 **切换至 `en` locale 后扫全可见表面 `innerText` 的零 CJK/零裸 UTC 巡检**。

#### 4B · 扩充 `cdp:journeys`（新增 J9–J10，覆盖真接缝与 Reload）
- **J9 · 刷新保活与阅读器引文落地**：在右栏 Reader 打开多文件交付物并点击引文 → 验证滚动容器真实滚入高亮行（`BUG-413/432`）→ 执行 **`Page.reload()`** → 验证冷启动落回正确上下文（不滞留空话题 `BUG-397`）且 Reader 交付物状态恢复不清空（`BUG-410`）。
- **J10 · 阴影接缝护栏与面板保活**：点击 Brand 锚点（验证不生孤儿会话 `BUG-395`）→ 在主理人根会话按 `Alt+Meta+A`（验证不被归档锁死 `BUG-396`）→ 切至面板页并验证后台轮询依然激活（`BUG-398`）。

#### 4C · 把 `walk:dirty` 接入必跑闸门
- 将 `pnpm walk:dirty` 正式接入 [`.github/workflows/ci.yml`](../../../../.github/workflows/ci.yml) 作为阻断步骤（与 `pnpm cdp:journeys` 并列，均 0 LLM 费用，仅依赖已安装的 Chrome）；
- 更新 [`tools/maintenance/install-hooks.mjs`](../../../../tools/maintenance/install-hooks.mjs#L55-L62)，当推送触及 `packages/dsh-smart-assistant/src/client/` 时同时提示 `pnpm cdp:journeys && pnpm walk:dirty`；
- 在 [`package.json`](../../../../package.json) 提供聚合口令（如 `pnpm check:ui` = `pnpm build && pnpm test:spec && pnpm cdp:journeys && pnpm walk:dirty`），作为每次 UI/UX 改动的唯一最小验证地板。

---

### Layer 5 · 交付节拍与「建 / 破分离」证伪清单

再强的自动化也抓不住「完全没想到的新交互语义」，因此流程与节拍必须配合：

1. **单次 UI 切片粒度上限**：禁止再出现类似 `0696533`（+3,913 行）一次改完左栏、双境主题、快捷键、归档同步与提问桥接的巨型合入；每次 UI 改版拆分为「**单一可独立在 Chrome 里走通的垂直切面**」（例如：先改左栏桶位并跑通 `check:ui`，再改右栏阅读器，再接快捷键）。
2. **「建」与「破」上下文分离（10 分钟 UI Feature-Exit 6 刀走查）**：
   每次 UI/UX 切片自认为写完准备合入前，必须以**攻击者视角**（而非实现者视角）手走/跑通以下 6 刀，凡发现即当场修并固化进 Layer 2–4：
   - **第 1 刀（Reload）**：在每一个受影响页面按刷新，看状态丢不丢、会话跳不跳歪；
   - **第 2 刀（窄屏 + 200% 缩放）**：`1024×768` 开右栏 + `720×450` 缩放等效视口，看顶栏、标签页、表格、窄轨撞不撞；
   - **第 3 刀（切 `en`）**：把语言切到 English，扫一遍文案、按钮、时间格式与状态徽章；
   - **第 4 刀（快捷键与原生入口）**：在受影响表面连按 `Alt+Meta+N` / `A` / `K` / `Escape` 与点击 Brand 锚点，看是否漏进原生默认行为；
   - **第 5 刀（脏草稿 + 报错 + 连续双击）**：编辑改一半切走、接口返回 500/409、快速连点两次提交，看是否丢稿/吞错/双发；
   - **第 6 刀（并发反馈与磁盘终态）**：连发两个会弹 Toast 的动作，确认 Undo 不被盖死，并核对磁盘 JSON/MD 与 UI 100% 一致。

---

## 二、明确不采纳的方案（避免重踩已否决陷阱）

对照 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md)：
1. **不做像素级 Screenshot Diff PR 门**：抗锯齿、字体渲染与微调文案极易引发高误报，维护成本远高于纯几何不变量（`getBoundingClientRect` + `elementFromPoint`）。
2. **不做在线 Browser Agent / VLM 看图审图 PR 门**：成本高、一致性差，无法感知刷新后后端未落盘等真实缺陷。
3. **不设行覆盖率阈值或 CI `retry`**：`BUG-393`/`403`/`417`/`429` 证明行覆盖率与重跑只会掩盖接缝和竞态。
4. **不新增纯文档/账本类元门禁**：研发注意力与门禁预算只投向直接消灭产品 Bug 的结构与接缝守卫。

---

## 三、ROI 优先级与分期方案（供用户拍板选择）

| 档位 | 包含动作 | 预计改动面 | 预期效果（对照历史 UI/UX Bug） |
|---|---|---|---|
| **Option A · 最小高 ROI 止血包（P0）** | ① 修复 `cabinet-composition.spec.ts:350` 点分服务正则（2 行）；<br>② **Layer 4A + 4C**：升级 `geometry-invariants.mjs` 为全页面通用布局物理检查 + 新增 `200%` 等效视口 + `en` 文本扫描，并将 `pnpm walk:dirty` 接进 CI 与 `pre-push`；<br>③ **Layer 4B**：`cdp:journeys` 新增 J9–J10（Reload + 引文滚动 + 快捷键/Brand 护栏 + 面板轮询）；<br>④ **Layer 2A**：新增 i18n/裸 UTC 静态门禁 | `probes/cdp/`、`.github/workflows/ci.yml`、`tools/maintenance/install-hooks.mjs`、`checks/gates/`、`tests/` | **改动最轻（不重构业务源码）**，即可直接机械拦住 **~55–65%** 的历史 UI/UX 复发类（全部排版碰撞/裁剪/缩放、全部 `en`/UTC 泄漏、Reload 清盘、快捷键/Brand 越界与点分注入遗漏） |
| **Option B · 标准治本防线（P0 + P1，推荐）** | 在 Option A 基础上增加：<br>⑤ **Layer 1A**：重校准 Gate 7b（用 TS 单行长度上限 + `!important`/内部类棘轮 + 语义边界替代诱发压缩的 3,000 物理行死帽，并格式化解压 `src/client/`）；<br>⑥ **Layer 3**：在 `tests/client/` 建立 4 套参数化 UX 不变量契约套件（Editable Surface / English Purity / Store Reload / Shortcut Matrix） | Option A + `checks/gates/build-freshness.mjs`、`packages/dsh-smart-assistant/src/client/` 格式化、`tests/client/` | 在 Option A 基础上进一步系统封杀**编辑丢草稿、存储并发与未格式化造成的漏审**，整体拦截率提升至 **~80–85%** |
| **Option C · 深度架构收口（P0 + P1 + P2）** | 在 Option B 基础上增加：<br>⑦ **Layer 1B + 1C**：抽出 `useGuardedDraft`、`useNativeEffortSync` 共享 Hook，显式收口阴影左栏接管契约表，并做 CSS 双向类名门禁 | Option B + 重构 `src/client/` 6 处编辑面与深度档状态机 | 彻底根治跨表面状态撕裂与深度档 6 连爆，长期新增 UI 表面的边际缺陷率降到最低 |

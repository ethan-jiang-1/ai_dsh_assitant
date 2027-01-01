---
topic: 本仓自建客户端 UI 原语与 DSH 0.4 `ui-primitives` 的替换面评估
intent: 找出哪些自写 UI 代码可以借 DSH 0.4 原生原语减薄/删除，哪些因引用溯源、安全、依赖边界或测试装置必须保留
---

# 本仓自建客户端 UI 原语与 DSH 0.4 `ui-primitives` 的替换面评估

> 只读调研，未改源码、未建卡。对照基线为 `vendor/dsh` 的 `dsh-v0.3.0-rc.4` 与当前钉位 `dsh-v0.4.0-rc.2`；行号以当前工作树为准。

## 0. 结论先行

- **0.4 的 `ui-primitives` 不是一波新组件**：`git diff --stat` 显示 55 个文件变更，但真正新增的公共 UI 组件只有 `FailureNotice`（另有一组新图标）；`useRetryNotice`、`useRetryMenu` 是配套 hook，`RetryLabel` 与 `range-to-markdown.ts` 是内部实现。其余绝大多数是 0.3 已有组件的改进。
- **本仓 `primitives.tsx` 不是“重复造轮子”**：831 行里约 250 行是原生导出缺失时的 fallback 渲染体，5 个客户端测试文件故意把整个 `ui-primitives` mock 成 `undefined` 来驱动这些 fallback，删掉会把测试装置一起删掉。
- **当前最值得做的减薄很小**：`rdrBtn` 委托给已有的 `NButton`；DREAM 外改冲突的双 `<pre>` 可评估改用 `NDiffBlock`。`FailureNotice`、`code.viewer`、无 citation 的 `MarkdownText` 都是**新代码默认接口**，不是现在必须重写的存量。
- **必须保留**：`MarkdownSafe` 的 citation/安全通道与 `CodePre` 的逐行证据高亮；二者都直接服务右栏引用溯源，且被测试与 `data-*` 探针钉住。

## 1. 版本口径：哪些是 0.3 已有，哪些是 0.4 新增或改进

核对命令：

```sh
git -C vendor/dsh diff --stat dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- packages/client/ui-primitives/
git -C vendor/dsh diff dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- packages/client/ui-primitives/README.md
git -C vendor/dsh show dsh-v0.3.0-rc.4:packages/client/ui-primitives/README.md
git -C vendor/dsh diff --name-status dsh-v0.3.0-rc.4 dsh-v0.4.0-rc.2 -- packages/client/ui-primitives/src/client
```

| 项 | 0.3.0-rc.4 | 0.4.0-rc.2 |
|---|---|---|
| `FailureNotice` / `useRetryNotice` | 无 | **新增**（`src/client/index.ts:19`） |
| `useRetryMenu` / `MenuRetry` | 无 | **新增**（`src/client/index.ts:40`） |
| `MarkdownDelegateProvider.selectionRef` / `range-to-markdown.ts` | 无 | **新增**（`MarkdownDelegate.tsx:73`、`:94`） |
| `MarkdownText` 选区交互 | 无 | **改进**：链接/文件引用在多击、拖拽、已有选区时不触发打开；`useSelectionClickGuard` 在 `render.tsx:618`，`textInteractionSource` 链接拖拽抑制在 `render.tsx:691` |
| `CodeBlock` fence source 注册 | 无 | **改进**：`CodeBlock.tsx:15`、`:147`，用于选区回读 Markdown |
| `SettingsForm` | 已有 | 改进：`flushStart` 去掉首个直接子元素顶部内边距 |
| `DetailDocument` | 已有 | 改进：加载失败改用 `FailureNotice` |
| `UserTextRun` / `ReferenceChip` | 已有 | 改进：浏览器 Tab 引用悬停虚线、键盘焦点环、`renderIcon` |
| 新图标 | — | 新增 `IconPackageAdd*`、`IconGitBranch*`、`IconArrowBigUp*`、`IconEnableFill*`、`IconDisableOutline*`、`IconCube*` |
| `MarkdownText` 的 CJK 标点规则 | **已有**（0.3 README 第 125 行已写 `针对**“重连速度”**，` 与裸 URL 在非 ASCII 标点前结束） | 未改 |
| `omitHtml`、`openFile` 路径/行号、`CodeBlock.lineNumbers`、`CodeBlock.diff`、`renderCode`、`FenceCodeBlock` | **已有** | 未改（`CodeBlock` 0.4 只加选区回读所需注册） |

**关键纠偏**：CJK 标点、`omitHtml`、`openFile` 的 `#L24` / `:24` 行号、`CodeBlock` 行号与 diff、`renderCode` 都不是 0.4 新增，而是 0.3 已有。0.4 在 Markdown 上真正的新东西是“把选区读回 Markdown”的 `selectionRef`，以及配套的选区/拖拽点击保护。

包级口径也要分开：`ui-sidebar-right`、`ui-session-panel`、`ui-conversation` 在 0.3 就存在；0.4 新的是 `ui-code-viewer` 包与 `code.viewer` Component Factory。0.4 的 `ui-conversation` 还新增了 `conversation.hero.headline` hoc 槽（0.3 只有 `conversation.hero.frame`），以及 `conversation.hero.workspace.mark`。

## 2. `MarkdownSafe`、`markdown.module.css` 与 Reader 的替换可行性

### 2.1 现状与规模

- `contract/markdown-safe.tsx` 273 行；`contract/markdown.module.css` 66 行。唯一消费者是 `reader/source-linked-reader.tsx:4` 导入、`:199-213` 渲染 `reader.fallbackMarkdown`。
- `stripUnsafeHtml`（`:76-100`）只剥标签形状的 HTML，保留代码围栏/行内代码中的尖括号；`MarkdownSafe` 全部用 React 文本节点渲染，不写 `dangerouslySetInnerHTML`，外部链接只生成 `http(s)` 锚点（`:121-126`），本地 citation 才生成 `<button>`（`:127-138`、`:144-156`）。
- `renderInline` 只支持粗体、行内代码、链接；块级只支持标题 1–3、引用、列表、表格、围栏与缩进代码（`:175-272`）。它不渲染图片、数学、嵌套列表。
- 测试直接覆盖：`tests/client/reader-and-markdown.spec.ts` 592 行（15 处 `MarkdownSafe` 引用）、`tests/client/markdown-corpus.spec.ts` 39 行（4 处）；另有 `tests/client/cabinet-ui-slots.spec.ts:1240`、`tests/client/async-hooks-and-panel-concurrency.spec.ts:528` 直接查询 `button[data-dsha-md-cite]` 并断言 citation 点击触发 `readSource`。

### 2.2 citation 点击：原生 `MarkdownText` 不能原样承接

当前链路是：citation 按钮 → `onOpenCitation(rawCitation)` → `reader-tab.tsx:219-245` 的 `loadSource` → `store.readSource(citation, target.dir, signal)`。传给宿主的 `citation` 是**原始字符串**，包含 `:L2`、`#L2-L3`、`#p3`、`#page=2`、`#section=Summary`、空格和 `%20`；`reader-model.ts:49-75` 的 `validLocal` / `extractCitation` 还拒绝绝对路径、`..` 与危险 scheme。

| 链路环节 | 证据 | 必须保留的约束 |
|---|---|---|
| citation 识别/渲染 | `markdown-safe.tsx:102-165` 的 `LOCAL_RE` 与按钮分支 | 只允许 `LOCAL_RE` 且无 `..`/绝对路径；原始 token 进 `onOpenCitation` |
| Reader 回调 | `source-linked-reader.tsx:199-213` | 窄屏点 citation 后切证据页并重新聚焦根节点 |
| 读取 | `reader-tab.tsx:219-245` | `store.readSource(citation, target.dir, signal)` 接收原始 citation；缺失/错误写入 `sourceLines` |
| 校验/抽取 | `reader-model.ts:49-75` | `validLocal` 拒绝绝对路径/`..`/危险 scheme；`extractCitation` 保留扩展 locator |
| fallback 选择 | `reader-model.ts:270-274` | 无 facts/assumptions/recommendations 或存在 `extraMarkdown` 时走 `MarkdownSafe` |

原生能力边界：

- `MarkdownDelegateProvider.openFile(path, { line })` 接收的是**解码后的路径**，只解析 `#L24` / `:24` 这类行号；`#p3`、`#page=2`、`#section=` 这类 fragment 只会“打开文件但不选行”（0.4 README 的 `openFile` 段）。它无法把 `report.pdf#p3` 原样交给 `readSource`，也无法保留 `#page=2` 的语义。
- `fileMentions.resolve(value)` 能把**行内代码** token 原样交给 resolver，适合处理 `` `memo.md#L2-L3` `` 这类 citation；但普通 `[label](local)` 链接不走它，而走 `openFile`。
- `openFile` 是通用文件打开器，支持绝对路径、`../`、工作区相对路径；本仓 citation 只允许 `LOCAL_RE` 且拒绝 `..`/绝对路径。直接接上会把可点击范围放宽，必须保留一层 `validLocal` 前置校验。
- 原生 `MarkdownText` 会渲染绝对 HTTP(S) 图片并触发浏览器请求；`MarkdownSafe` 不解析图片语法，不会发起图片请求（最多把链接部分按普通链接/文本渲染）。若直接替换，读取一份含远程图片的交付物就可能产生外网请求，这是本仓隐私默认与 IFC 边界不能接受的副作用；`omitHtml` 并不会关闭 Markdown 图片。
- 原生对 `mailto:` 等可解析 scheme 保留锚点导航，本仓目前只把 `http(s)` 变成链接、其余变文本；直接替换会扩大可点击协议面。原生默认把原始 HTML 当字面文本，`omitHtml` 则整体丢弃，而 `stripUnsafeHtml` 是“剥标签保文字”，三者语义不同。

因此，**“原生 `MarkdownText` + 本仓 citation/信任适配器”只能算部分可行**：行内代码 citation 可借 `fileMentions`，但链接 citation 的原始 fragment、允许列表、探针属性与远程图片抑制都要另写前置/后置层，净删除量远小于 273+66 行。对当前 Reader fallback，判定是**保留自研**；对新增的、无 citation 的 Markdown 表面，才默认用 `MarkdownText`。

### 2.3 行号高亮：不在 `MarkdownSafe`，在 `CodePre`

- `MarkdownSafe` 不承担行号或高亮。右栏原文片段由 `reader-model.ts:187-196` 的 `buildSourceLines` 生成 `{ lineNo, text, highlight }`，`source-linked-reader.tsx:10-33` 的 `CodePre` 渲染 `L${lineNo}: ` 前缀，并用 `[data-dsha-src-hl="true"]` 标记高亮行；`:65-82` 用该属性 `scrollIntoView` 定位。
- 原生 `CodeBlock` 有 `lineNumbers` 与 `diff`，但没有“逐行高亮/滚动到某行”的公开 prop；它的行号是 gutter，复制时排除 gutter，不会产出 `L2: ` 前缀，也不产出 `data-dsha-src-hl`。现有测试断言 `dsha-reader-src-code` 的 `textContent` 含 `L2: net,1300`（`tests/client/cabinet-ui-slots.spec.ts:1248` 附近）以及高亮元素被 `scrollIntoView`（`tests/client/action-board-and-native-ux.spec.ts:1916`）。
- 0.4 新增的 `code.viewer` 有行号、查找、复制和 `revealLine` 行导航，理论上可承接“完整源文件阅读”；但它是懒加载 CodeMirror，且不产出本仓探针。当前 1–2 行证据摘录用它过重，判定保留 `CodePre`；未来新增全文件阅读面再用 `code.viewer`。

### 2.4 探针、长文性能与主题/字号

- 探针：根节点 `data-testid="assistant-markdown-safe"`，citation 按钮 `data-dsha-md-cite="1"`，行内代码 `data-dsha-md-code="1"`。测试直接断言后两者（`reader-and-markdown.spec.ts:250/271/285`）；原生 `MarkdownText` 不产出这些属性，根节点 testid 可以外包一层，但 citation 按钮的 `data-dsha-md-cite` 无法从 `fileMentions` 传入（其 `contextMenuProps` 类型只开放 `onContextMenu`/`onKeyDown`/`tabIndex`）。
- 长文：Reader 预览上限是 262,144 字符（`source-linked-reader.tsx:325-328` 的截断提示）。原生 `MarkdownText` 的 settled 渲染有按源偏移复用块、流式冻结、视口门控高亮等机制，但 Reader 是 settled 内容，享受不到流式缓存；同时它会引入 KaTeX/Shiki 的解析与高亮成本。自写 `MarkdownSafe` 是轻量行解析，无数学/高亮。替换前必须用 262k 字符样本做耗时与内存对照，当前没有基准，不能先验认定原生更快。
- 主题/字号：原生 `MarkdownText` 用 `--dsw-font-markdown-*`，正文默认 14px、24px 行高；`variant="compact"` 才是 13px 的紧凑排版。本仓 Reader 用 `--dsha-text-size`（映射到 `--dsh-content-font-size`，默认 13px）以及 12/13px 的局部字号与 5–10px 的紧边距。替换后排版会向聊天正文靠拢，需视觉确认；`MarkdownText` 还需要完整本地化的 `MarkdownLabels`，本仓要从 `useT` 映射一套标签。
- 测试资产：`stripUnsafeHtml` / `MarkdownSafe` 的语料测试覆盖 BUG-170、BUG-306、BUG-1052、BUG-384、BUG-412、BUG-413（XSS 标签剥离、代码围栏尖括号、扩展 locator、空格/`%20`/括号 citation、线性时间防回溯）。迁移到原生需要重写这些断言，且会失去本仓自己的安全回归锚点。`markdown-fence.ts` 还被 `reader-model.ts:4` 使用，不能随 `MarkdownSafe` 一起删。

## 3. `primitives.tsx`：原生优先 + fallback，不是重复实现

- 文件 831 行，入口是 `import * as DshPrimitives`，每个 `N*` 先 `primComp(...)` 找原生导出，找不到才走 fallback（`primitives.tsx:26-35`）。`ui-primitives` 是宿主模块表 external（`tsdown.config.ts:27` 的 `PLATFORM_MODULES`、Gate 7b 白名单），不是本包打进 bundle 的依赖；多用原生不会增加包体。
- 5 个客户端测试文件把 `@deepseek-ai/dsh-client-ui-primitives/client` 的所有导出 mock 成 `undefined`：`action-board-and-native-ux.spec.ts`、`archive-undo.spec.ts`、`cabinet-ui-slots.spec.ts`、`companion-and-provenance.spec.ts`、`ux-invariants-contracts.spec.ts`。其中 `ux-invariants-contracts.spec.ts:635-649` 直接断言 fallback 的 `[data-dsha-card-menu]`、`[data-dsha-modal-fb]`、`[data-dsha-toast-stack]`、`[data-dsha-toast-fallback]` 与 `data-window-drag-exclude`。这些 fallback 是**测试装置**，不是可删的重复实现。
- 估算：`NButton`/`NInput`/`NSwitch`/`NTag`/`NStateDot`/`NTextShimmer`/`NFileIcon`/`NInlineEditor`/`NDiffBlock` 的 fallback 体约 100 行；`FallbackMenu`（`:543-610`）68 行、`FallbackModal`（`:629-672`）44 行、`NRiskConfirm` fallback（`:693-713`）21 行、Toast fallback（`:790-822`）约 28 行，合计约 250 行。**不能以删这 250 行作为减薄。**

| 包装/辅助 | 原生候选 | 判定 | 依据 |
|---|---|---|---|
| `NIcon`（`:84-98`） | `icons/*` | 保留 | 原生缺失时用字符 fallback；0.4 新增图标不改变包装策略 |
| `NButton` + `smBtn`（`:100-142`） | `Button` | 保留 | 原生优先；fallback 被测试驱动 |
| `NInput`（`:328-363`） | `Input` | 保留 | 适配 `onChange(value)` 与 icon |
| `NSwitch`（`:365-391`） | `Switch` | 保留 | 原生不接受 `data-testid`，外层 span 承载探针 |
| `NTag` / `nTag`（`:393-420`） | `Tag` | 保留 | 原生不接受 `data-testid`；有 tone fallback |
| `NStateDot`（`:429-436`） | `StateDot` | 保留 | 2 行 fallback；`ongoing` 的原生 loader 更好 |
| `NTextShimmer`（`:438-444`） | `TextShimmer` | 保留 | 1 行 fallback |
| `NFileIcon`（`:446-454`） | `FileTypeIcon` | 保留 | 原生缺失时回退字符图标 |
| `NInlineEditor`（`:456-482`） | `InlineEditor` | 保留 | 原生优先；fallback textarea |
| `NDiffBlock`（`:484-518`） | `DiffBlock` | 保留 | 已映射 `diffs` 与本地化 labels |
| `NMenu`（`:522-610`） | `Menu` | 保留 | `FallbackMenu` 68 行是测试装置 |
| `NModal`（`:612-672`） | `Modal` | 保留 | `FallbackModal` 44 行是测试装置 |
| `NRiskConfirm`（`:674-714`） | `RiskConfirmation` | 保留 | fallback 组合 NModal；原生已有 |
| Toast 总线（`:716-831`） | `Toast` | 保留 | 原生单 portal 顺序渲染 + fallback；BUG-403 已在注释中 |
| `rdrBtn`（`:215-231`） | `Button` | **可简化** | 目前是自写 `<button>`；可改为委托 `NButton`，见下 |
| `cabTag`（`:206-213`） | `Tag` | 保留自研；新代码用 `NTag` | 自定义 tint/字号/深色对比，原生 Tag 的 tone 与 `nowrap` 不同 |

`rdrBtn` 与原生 `Button size="sm"` 的几何已接近：`readerBtn` 是 28px 最小高、12.5px 字号、0.5px 边框；原生 sm 是 28px 高、12px 字号、inset 边框。把 `rdrBtn` 的 17 行自写 `<button>` 分支改为约 9 行的 `<NButton variant={pri ? 'primary' : 'outline'} size="sm" ...>` 委托，净减约 8 行并统一焦点样式，代价是少量视觉变化。这是目前**最具体、最低风险**的减薄候选。

`primitives.tsx` 未包装的组件与判定：

| 组件 | 本仓现状 | 判定 |
|---|---|---|
| `Tooltip`、`HoverCard` | 未包装；多处仍用 `title=` | 仅未来新代码；新图标按钮/悬停预览可直接用原生，不新建包装 |
| `SettingsForm` | 未用；本仓是 `cabinet.yaml`/`routines.json` 自有状态与 `saveBarUi` | 仅未来新代码；staged-edit/settings scope 不是 drop-in |
| `DetailDocument` | 未用；Reader fallback 不是插件详情文档 | 仅未来新代码；Reader 的 citation/布局不同 |
| `UserTextRun`、`ReferenceChip` | 未用；fact 行是外层 `<button>`，citation chip 在内层 | 仅未来新代码；`ReferenceChip` 带 `onActivate` 会嵌套按钮 |
| `FailureNotice`（0.4 新增） | 未包装；Reader 错误条约 8 行 | 仅未来新代码；字符串 testid 需外包 |

## 4. 槽位与 0.4 扩展默认接口

- **已经用了**：`sidebar.right.pane.tab` / `.title` / `sidebar.right.tab.guide`（`reader-tab.tsx:532-537`）、`sidebarRight` / `sidebarRightTabs` 服务（`reader-tab.tsx:500`、`:362`、`:394`），以及 `conversation.view`、`conversation.input.left`、`conversation.input.dock`、`conversation.composer`、`conversation.chat.turnTail`、`conversation.chat.assistant-actions`、`conversation.session.header.actions`、`conversation.session.header.utilities`、`conversation.hero.options`、`conversation.hero.brand.mark`、`tool.call.toolview`、`deliverables.file.actions`、`shell.overlay` 等。右栏与 conversation 槽位都是 **0.3 已有接口**，本仓已经在用；不需要为 0.4 重接。
- **`ui-session-panel`**：0.3 已有，但本仓 `patches/executive-shell.patch.yml:81-83` 显式 `disabled: true`，当前未使用 `sessionPanelActivities`。这是“未来扩展”而非替换面；重新启用会把开发者活动面板带回默认驾驶舱，需单独的产品判断。
- **`code.viewer`**：0.4 新包 `ui-code-viewer` 提供根作用域 Component Factory；`tests/host/cabinet-composition.spec.ts:945` 已将 `ui-code-viewer` 列入 0.4 活跃行，说明默认组合可用。未来全文件/源码查看应通过 type-only 导入 + `renderFactorySlot('code.viewer', ...)` 消费，而不是直接 import 另一个插件的组件。当前 Reader 的 1–2 行证据摘录继续用 `CodePre`。
- **`conversation.hero.headline`**：0.4 新增 hoc 槽，可替换空白主页默认标题文本；本仓目前用 `theme-surface.css:76-78` 的 `span:has([data-testid="dsha-hero-brand-mark"]) + span { display:none }` 隐藏整个原生 titleGroup。新槽可作为后续切片替掉这条 CSS 的结构性隐藏，但预览徽标仍需处理，且这属于 conversation 槽而非 `ui-primitives`；本轮不建议动。
- **新错误/重试面**：`FailureNotice` + `useRetryNotice` 是 0.4 最值得作为默认接口的新组件；`useRetryMenu` 适合带重试页脚的菜单。当前 Reader 错误条（`source-linked-reader.tsx:317-324`）只有约 8 行，迁移收益小且要保留 `data-testid="dsha-reader-error"`（`FailureNotice` 的 `data-*` 类型只接受 `true`，不能直接传字符串 testid），因此只作为未来新代码/后续统一重试体验的候选。

## 5. 结论表

| 组件/渲染器 | 现状与规模 | 0.4 原生候选 | 判定 | 风险与最小验证动作 |
|---|---|---|---|---|
| `MarkdownSafe` + `markdown.module.css` | 273+66 行；仅 Reader fallback（`:199-213`）；citation + 安全剥离 | `MarkdownText` + `MarkdownDelegateProvider`（0.3 已有，0.4 加选区交互） | **保留自研**；无 citation 的新 Markdown 面用原生 | 链接 citation 原始 fragment、`validLocal` 白名单、远程图片外链、`data-dsha-md-cite`、`MarkdownLabels`、排版差异；若未来试点，先用 `#p3`/`#page=2`/`#section=`/`:L2`/`%20` 样本断言 `readSource` 收到原串，再跑 262k 字符基准与 `reader-and-markdown`/`markdown-corpus` |
| Reader `CodePre`（原文/脚本） | 24 行 + 约 21 行 CSS；`L2: ` 前缀、`data-dsha-src-hl`、`scrollIntoView` | `CodeBlock.lineNumbers`；`code.viewer`（0.4 新） | **保留自研**；全文件新面用 `code.viewer` | `CodeBlock` 无逐行高亮/滚动 API；`code.viewer` 无本仓探针且是懒加载 CodeMirror；保留 `L2: ` 文本与 `dsha-reader-src-code` 测试，未来用 `revealLine` 时另验复制/搜索/高亮 |
| `primitives.tsx` 的 `N*` 包装 | 831 行；约 250 行 fallback 体 | `Button`/`Input`/`Switch`/`Tag`/`Menu`/`Modal` 等（均 0.3 已有） | **保留**（fallback 是测试装置） | 5 个测试文件 mock 全部导出为 `undefined`；删 fallback 会让 BUG-487 与原生缺失降级测试失效；改动后跑这 5 个客户端 spec |
| `rdrBtn` | 17 行自写 `<button>`，Reader/Guide/Matter 多处使用 | `Button`（经 `NButton`） | **可简化**（委托 `NButton`） | 视觉 28px 高度、边框/焦点差异；保留 `dsha-reader-open-cabinet`、`dsha-guide-open-files` 等 testid；跑 reader 相关测试并做 100%/125% 截图 |
| `cabTag` | 8 行 + 自定义 pill 样式；多处使用 | `Tag` | **保留自研**；新代码用 `NTag` | 自定义深色对比、tone（`run`/`ok`/`warn`/`err`）与原生 8 tone 不完全对应；不做批量替换 |
| `FailureNotice` | 0.4 新增；本仓未用；Reader 错误条约 8 行 | `FailureNotice` + `useRetryNotice` | **仅未来新代码使用** | 字符串 testid 需外包一层；重试忙碌/失败 Toast 语义会改变；先用于新增错误面，Reader 错误条暂不动 |
| `SettingsForm` / `DetailDocument` / `UserTextRun` / `ReferenceChip` | 均 0.3 已有；本仓未用或语义不匹配 | 0.4 仅做 `flushStart`、失败改用 `FailureNotice`、hover 下划线/`renderIcon` 改进 | **仅未来新代码使用** | `SettingsForm` 的 staged-edit/settings scope 与本仓自有状态不同；`ReferenceChip` 嵌套按钮风险；`DetailDocument` 与 Reader 的 citation/布局不同；不做替换 |
| DREAM 外改冲突双 `<pre>` | `dream-tab.tsx:341-349` + `panels.module.css:515-540`，约 9 行 TSX + 26 行 CSS | `DiffBlock`（经 `NDiffBlock`） | **可部分替换**（可选） | 从并排全文快照变为 unified diff、可折叠/复制，语义有变化；`tests/client/dream-tab.spec.ts:476-477` 只断言旧/新文本，需补视觉与折叠行为验证 |
| `code.viewer` | 本仓未用；0.4 新包，默认组合已挂载 | `code.viewer` Factory | **仅未来新代码/全文件阅读** | 懒加载 CodeMirror、体积与快捷键作用域；不替代 1–2 行证据摘录；未来验证 type-only import、`renderFactorySlot` 与 `onLoadFailure` fallback |
| `conversation.hero.headline` | 0.4 新 hoc 槽；当前用 CSS 隐藏原生 titleGroup | 新槽替换标题文本 | **仅未来新代码/后续切片** | 仍需处理 preview badge；属 conversation 槽而非 `ui-primitives`；改前做视觉/无障碍回归 |

## 6. 建议的最小验证动作（研究建议，不是实施）

1. **`rdrBtn` → `NButton`**：先只改这一处，跑 `tests/client/reader-and-markdown.spec.ts`、`tests/client/cabinet-ui-slots.spec.ts`、`tests/client/async-hooks-and-panel-concurrency.spec.ts` 与相关 Reader 旅程；截图核对 28px 高度、主按钮颜色、焦点环。若视觉差异不可接受，保留 `rdrBtn`。
2. **MarkdownSafe 若未来试点原生**：先做只读原型，不落源码；用含 `#p3`、`#page=2`、`#section=Summary`、`:L2`、空格/`%20`、远程图片、`mailto:`、原始 HTML 的样本，断言 citation 仍把**原始字符串**送到 `readSource`、无外网请求、`data-dsha-md-cite` 探针不丢；再用 262k 字符样本对比耗时/内存，并跑语料测试。
3. **`code.viewer` 若未来接全文件**：在真实组合中验证 `ui-code-viewer` 活跃、`renderFactorySlot('code.viewer', ...)` 的 `revealLine`/复制/搜索/加载失败 fallback；保留 Reader 现有 `CodePre` 的 `data-dsha-src-hl` 与 `dsha-reader-src-code` 测试直到新面有等价锚点。
4. **`FailureNotice` 若未来用于错误面**：外包 `data-testid`，验证重试忙碌、重复失败 Toast、`role="alert"` 与现有文案/布局；不要批量改 10 余处 `smBtn('outline', '重试加载', ...)`。
5. **`conversation.hero.headline` 若未来试点**：只替换标题文本，验证预览徽标、窄屏与无障碍；再考虑删除 `theme-surface.css:76-78` 的 titleGroup 隐藏规则。

## 7. 结论

0.4 的 `ui-primitives` 增量是“小而偏交互”的：新组件只有 `FailureNotice`（外加新图标），最有分量的能力是 Markdown 选区回读与选区安全的链接点击；CJK 标点、`omitHtml`、行号与 `CodeBlock` diff 都是 0.3 已有。本仓真正还值得减薄的只有 `rdrBtn` 这类边缘自写按钮，以及 DREAM 冲突 diff 这类可交给 `DiffBlock` 的小块；`MarkdownSafe` 与 `CodePre` 虽然行数不多，却承担 citation 原始定位、允许列表、安全剥离、逐行证据高亮和探针测试，是本轮必须保留的核心。未来新代码应默认使用原生 `MarkdownText`（无 citation 场景）、`FailureNotice`、`code.viewer`、`Tooltip`/`HoverCard` 与 `Tag`/`Button`，而不是再长出一套包装与 fallback。

---
status: 已结
opened: 2026-12-03
毕业：做现在
去向：none
---

# 替换空白会话 Hero 区的原生「探索未至之境 · 预览版」为「私人幕僚台」（不动 `vendor/dsh`）

> 立卡：2026-12-03 ｜ 状态：已结 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 结案：2026-12-03 ｜ 审查：agent — SlotTestRuntime 挂载/HMR-safety + Vitest 双语/样式验证 + pnpm check + CDP 5 旅程/脏态走查/1600×1000 与 420×900 实机空白 Hero 核验全通过

**问题与期望结果：** 启动插件进入 Web UI 空白会话（或新建会话尚未发消息）的 Hero 区域时，左侧图标已由本包替换为 `CabinetHeroBrandMark`，但紧随其后的主标题与徽章仍显示 DSH 原生文案「探索未至之境」「预览版」（英文界面为 `Into the Unknown` / `Preview`）。期望在不修改 `vendor/dsh/` 任何文件的前提下，将其替换为与左栏品牌完全一致的「私人幕僚台」（英文 `Executive Cabinet`），并去掉「预览版 / Preview」角标。
**当前情况：** 已按用户拍板（选项 1 + 方案 A）完成客户端实现、单测与真实槽位集成测试，并通过 `pnpm check`、CDP 冻结旅程/脏态走查以及实机 `1600×1000` / `420×900` 空白会话页面 DOM 与截图核验，`vendor/dsh` 保持只读洁净。
**未决问题：** 无。
**下一步：** 已归档结案。

## 已知与未决

### 1. 原生渲染链路与现状事实（均经源码核实）

- **渲染位置**：[`EmptyHero.tsx`](../../../vendor/dsh/packages/client/ui-conversation/src/client/skeleton/EmptyHero.tsx#L132-L165) 中的 `HeroShell`，由 [`ConversationContent.tsx`](../../../vendor/dsh/packages/client/ui-conversation/src/client/skeleton/ConversationContent.tsx#L166) 在 `hero === true`（未选会话或空白会话）时渲染：
  - 图标槽位：`renderSlot('conversation.hero.brand.mark', { size: 34, className: css.fish }, { fallback: <HeroFish /> })`，**本包已在 [`brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts#L47) 占据为 `CabinetHeroBrandMark`（带 `data-testid="dsha-hero-brand-mark"`）**。
  - 标题与角标：紧挨 `.fishHitbox` 的 `<span className={css.titleGroup}>` 直接渲染 `<span>{t('hero.headline')}</span>` 与 `<span className={css.previewBadge}>{t('hero.preview')}</span>`，**未声明任何可覆写的 slot**。
- **文案来源**：[`ui-conversation/src/client/locales.ts`](../../../vendor/dsh/packages/client/ui-conversation/src/client/locales.ts#L77-L78)（及英文 `#L458-L459`）：
  - `zh`: `'hero.headline': '探索未至之境'`，`'hero.preview': '预览版'`
  - `en`: `'hero.headline': 'Into the Unknown'`，`'hero.preview': 'Preview'`
- **与 `ui-sidebar` 的机制差异**：[`SidebarRoot.tsx`](../../../vendor/dsh/packages/client/ui-sidebar/src/client/SidebarRoot.tsx#L279-L291) 同时声明了 `sidebar.brand.mark` 与 `sidebar.brand.name` 两个 `single` 槽位，因此本包禁用 `ui-brand-official` 后即可通过原生槽位替换左栏品牌名；而 `ui-conversation` 只开放了 `conversation.hero.brand.mark`，未开放 `conversation.hero.brand.name` / `conversation.hero.headline`。

### 2. 为什么不能走常规 Slot 或 `ctx.locale` 官方 API 直接覆写

1. **Slot 替身不可行**：
   - `conversation.content` 通过 `slots.registerFactory` 注册（[`ui-conversation/src/client/apply.ts`](../../../vendor/dsh/packages/client/ui-conversation/src/client/apply.ts#L342-L386)），而 [`SlotCore.registerFactory`](../../../vendor/dsh/packages/client/ui-slots/src/index.ts#L1032-L1035) 不支持 `priority` 遮蔽，重复定义直接抛错；
   - `main.conversation` 虽支持 `priority` 遮蔽，但仍调用共享工厂 `conversation.content`，无法绕开 `HeroShell`；
   - `conversation.composer`（`chain`）在 `sessionId === undefined` 时 `fallbackOnly: true` 不启用，且接管整个 `composerBar` 会丢失 `ui-conversation` 内部 `HeroWorkspaceRow` 与 `InputBar`。
2. **`ctx.locale` 官方注册不可行**：
   - [`LocaleRuntime.register`](../../../vendor/dsh/packages/client/locale/src/client/index.ts#L415-L418) 对同 `(ns, locale)` 严格禁止重复注册（`locale namespace "conversation" already has locale "zh"`），无论谁先激活都会导致另一个插件抛错；
   - `ctx.locale.addLanguage` 会向「设置 → 语言」注入第三门自定义语言并改写用户 `locale.preference`，污染语言选择且无法同时覆盖 `zh`/`en`。

## 方案与取舍

| 方案 | 做法 | 优点 | 缺点与风险 | 结论 |
|---|---|---|---|---|
| **方案 A（采用）：原生槽位借壳（`conversation.hero.brand.mark` + 隐藏兄弟 `titleGroup`）** | 在 [`brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 扩展已占用的 `CabinetHeroBrandMark`，返回「SVG 图标 + `dsha-hero-brand-name` 真 React 标题」（`tr('私人幕僚台', 'Executive Cabinet', useProductLang())`，无「预览版」角标）；同时在 [`theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 加规则：用 `[class*="headline"]:has([data-testid="dsha-hero-brand-mark"])>[class*="titleGroup"]{display:none}` 隐藏原生硬编码文案，并给 `[class*="fishHitbox"]:has([data-testid="dsha-hero-brand-mark"])` 放开 `flex:0 1 auto;flex-wrap:wrap;max-width:100%;gap:12px 10px` 保证窄屏换行 | **零 `vendor/dsh` 修改、零 `MutationObserver`、零 `ctx.locale` 私有字段 hack、零 React/DOM 冲突**；真实语义 DOM 与无障碍文本、完整支持中英文切换与响应式布局、彻底去掉角标不留空边框；卸载插件即自动恢复原生 | 用 CSS 属性子串选择器隐藏同级节点，但因有自身 `[data-testid="dsha-hero-brand-mark"]` 锚点，零哈希猜测（与现行 `theme.ts` `[class*="heroWorkspaceRow"]:has(.dsha-hero-wrap)` 同范式） | **已落地** |
| **方案 B（备选）：纯 CSS 伪元素视觉替换** | 仅在 [`theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 隐藏原生文本并用 `::before` 伪元素覆盖文字 | 不改 JSX/TS | 底层 DOM `textContent` 与无障碍树仍残留「探索未至之境」「预览版」，无法复制文字 | **未采用** |
| **方案 C（弃用）：运行时篡改 `ctx.locale` 私有字段** | 强改 `ctx.locale` 内部字典或包裹 `translate` | 不依赖 CSS 子串选择器 | 依赖未公开私有实现与插件激活时序，且置空 `hero.preview` 会残留空蓝药丸边框 | **弃用** |
| **长期上游建议（不阻塞本卡）** | 后续若升级 `vendor/dsh` 钉位，建议上游在 `EmptyHero.tsx` 对齐 `SidebarRoot.tsx` 开放 `conversation.hero.brand.name` `single` 槽位 | 原生架构最干净 | 违背当前「不动 `vendor/dsh`」约束 | **长期演进注记** |

## 切片台账

| ID | 范围与内容 | 状态 |
|---|---|---|
| `HH-S1` | 扩展 [`brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 的 `CabinetHeroBrandMark` 渲染「图标 + 私人幕僚台 / Executive Cabinet」真 DOM 标题（与 `CabinetBrandName` 共享 `productBrandTitle` 助手），并在 [`theme.ts`](../../../packages/dsh-smart-assistant/src/client/chrome/theme.ts) 补充结构锚点 CSS 隐藏原生 `titleGroup` 与窄屏换行规则 | 已落地 |
| `HH-S2` | 补齐 [`cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts)（zh/en 双语、无「预览版」角标、样式规则与卸载清理验证）与 [`slot-runtime-integration.spec.ts`](../../../tests/client/slot-runtime-integration.spec.ts)（真实 `SlotTestRuntime` 挂载 `conversation.hero.brand.mark` + 卸载 HMR 清理） | 已落地 |
| `HH-S3` | 跑全量 `pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty` 与 `pnpm start --fresh` + `webui-shots.mjs` 实机 `1600×1000` / `420×900` 空白 Hero 核验并归档 | 已落地 |

## 验收标准

| 行为 | 分类 | 前置状态 / 输入 | 通过/失败信号 | 负例 / 互补态 | 证据归属 | 人工判断 |
|---|---|---|---|---|---|---|
| 空白会话 Hero 标题替换与去角标 | Orchestration | 插件已启用，进入 `sessionId === undefined` 或空白会话 Hero 页（`zh` 与 `en` 两种语言） | Hero 图标旁渲染 `[data-testid="dsha-hero-brand-name"]`，中文显示 `私人幕僚台`、英文显示 `Executive Cabinet`；样式规则隐藏同级原生 `[class*="titleGroup"]`，页面可见区域无「探索未至之境」「预览版」及 `Into the Unknown` / `Preview`；图标与标题可在窄屏正常换行对齐 | 非空白已发消息会话（`active` 态，Hero 收起）正常渲染对话流；HMR 卸载插件后 `conversation.hero.brand.mark` 槽位清空、样式标签移除，原生 Hero 自动恢复 | [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts)、[slot-runtime-integration.spec.ts](../../../tests/client/slot-runtime-integration.spec.ts)、`pnpm cdp:journeys`、`pnpm walk:dirty`、`webui-shots.mjs` | 无（文案已由用户拍板选项 1） |
| `vendor/dsh` 只读洁净与双端构建/门禁 | Deterministic / Governance | 全仓构建、类型检查与机械门禁 | `git -C vendor/dsh status --porcelain` 为空；`pnpm check`（`typecheck` + `test` + `verify`）全绿，Gate 5 / Gate 7b（客户端 `<= 3,000` LOC & classic-script）全部通过 | 若恢复旧版仅输出 SVG 不带标题，上述客户端单测与实机检查必红 | `pnpm check`、`pnpm start --fresh` | 无 |

## 验收与实跑证据

- **客户端单测与真实槽位集成**：[`cabinet-ui-slots.spec.ts`](../../../tests/client/cabinet-ui-slots.spec.ts) 与 [`slot-runtime-integration.spec.ts`](../../../tests/client/slot-runtime-integration.spec.ts)（2 文件 25 用例全过：验证 `zh` 显示 `私人幕僚台`、`en` 显示 `Executive Cabinet`、无「探索未至之境 / 预览版」、`#dsha-theme-vars` 规则注入与卸载清理、`SlotTestRuntime` 真实注册与 HMR `dispose()` 清空）。
- **全量地板 `pnpm check`**：`typecheck`（0 错）+ `pnpm test`（334/334 通过，53 通过文件 + 1 无 Key 自跳 `live` 文件）+ `pnpm verify`（17/17 门禁全绿，含 Gate 5 与 Gate 7b）。
- **端到端浏览器实机核验**：
  - `pnpm cdp:journeys`：5/5 冻结旅程全绿（`consoleProblems=0, exceptions=0, assistantCalls=4, activeSessions=3`）；
  - `pnpm walk:dirty`：脏态全页交互走查 `walk: green`（全部视图 `dsha-classes-defined` 129 条零缺失、零截断、零控制台异常）；
  - `pnpm start --fresh`（preflight 绿）+ `probes/cdp/webui-shots.mjs` 实机新建空白会话核验：`1600×1000`（`HERO_OK`）与窄屏 `420×900`（`HERO_NARROW_OK`）均实测 `nameText="私人幕僚台"`、原生 `[class*="titleGroup"]` `getComputedStyle(...).display === "none"`、`hasNative=false`，且视觉截图确认图标与「私人幕僚台」居中对齐无溢出。
- **`vendor/dsh` 只读检查**：`git -C vendor/dsh status --porcelain` 为空。

## 关闭条件

- 满足所有验收条件并已随本次改动归档至 `_archive/settled_issues/`。

可关闭：是

---
status: 已修
severity: P2
opened: 2026-12-04
---

# BUG-215：多处界面残留旧品牌名「高管幕僚台」与内部工程术语（`SEALED`/`EXT`/`COORD`、`进入主对话`、`独立专席`/`客厅`、`幕僚与档案`、全大写英文 kicker）

> 严重级别：P2（品牌名打架与内部术语外泄，削弱非技术管理者的自然体验）｜发现：2026-12-04（exploratory CDP 测试）｜状态：已修（归档）｜审查：agent — 代码与语义自审 + `git grep` 面向用户字符串零残留 + `pnpm check` + `pnpm walk:dirty` + 实机 CDP｜去向：none
> 可关闭：是

## 现象与现场证据

实测各界面截图与文本扫描（`live-panel-team.png`、`04-light-team.png`、`live-04-matter-progress.png`、`10-after-alt-meta-n.png`、`11-specialist-1v1.png`、`seed-01-lobby-dark.png`）发现以下残留：

1. **旧品牌名与新品牌名同屏冲突**：空白主场 / 1v1 专席 Hero 上方标题为 `私人幕僚台`，紧贴下方 40px 处的工作区下拉框却显示 `高管幕僚台`（`10-after-alt-meta-n.png`、`11-specialist-1v1.png`）。
2. **「我的幕僚」面板泄露工程隔离代号与旧按钮词**：卡片角标直接显示 `COORD · 综合协调`、`EXT · 外联隔离`、`SEALED · 物理断网`，主入口按钮文字仍为 `进入主对话`（`live-panel-team.png`、`04-light-team.png`）。
3. **1v1 空白专席引导文案与英文全大写标签**：点击 `机要秘书 · 1v1 直连` 后（`11-specialist-1v1.png`），引导文案写着「`这里是 机要秘书 的独立专席会话：…… 私人主理人 在客厅可以把活派过来`」，返回按钮写 `← 返回私人主理人`（与专项顶栏 `← 私人主理人` 不一致），三张引导卡顶眉使用全大写英文 `DRAFT · MEMO` / `PLAN · SPLIT` / `REVIEW · RISK`（空白主场同样有 `MODE · DEEP` / `MATTER · MULTI` / `ROUTINE · RUN`）。
4. **专项「进展与成果」与空白「溯源阅读」残留旧术语**：交接轨标题与动作按钮仍写 `本专事幕僚交接轨`、`右栏透视专席`、`右栏溯源阅读`、`派生隔离专席子代理`、`复核完成并回流专事会话`（`live-04-matter-progress.png`）；空态溯源阅读器仍指向已改名的「`幕僚与档案`」；重定向面板写「`正在回到私人助理…`」「`立即进入主对话`」。

## 根因（读码确认）

以下源码文件中的字符串未在管理者 UX 改版中同步收口：
- [`packages/dsh-smart-assistant/src/host/roster-bridge.ts`](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) 第 1276、1594、1658、1748、1862、1928、2041 行硬编码工作区标题 `'高管幕僚台'`；
- [`packages/dsh-smart-assistant/src/client/cabinet-panel.ts`](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) 第 114、153 行；
- [`packages/dsh-smart-assistant/src/client/sidebar-slots.ts`](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) 第 28、60、111–131、194、201 行；
- [`packages/dsh-smart-assistant/src/client/session-views.ts`](../../../packages/dsh-smart-assistant/src/client/session-views.ts) 第 128、140、150 行；
- [`packages/dsh-smart-assistant/src/client/reader-tab.ts`](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts) 第 54–55 行；
- [`packages/dsh-smart-assistant/src/client/brand-and-home.ts`](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) 第 60–61 行。

## 复现

1. 打开左栏底部「幕僚」面板，查看三档角标（`COORD`/`EXT`/`SEALED`）与主入口按钮（`进入主对话`）。
2. 点击任意空白专席的 `1v1 直连`（如 `机要秘书`），查看工作区下拉（`高管幕僚台`）、引导文案（`独立专席会话`/`客厅`）与卡片英文顶眉（`DRAFT · MEMO` 等）。
3. 进入任意含交接记录的专项（如 `太太的 BBQ Party`）并切至「进展与成果」，查看交接轨标题与阶段标签。

## 修好定义

1. `roster-bridge.ts` 新建工作区标题改用 `'私人幕僚台'`，并在查找现有工作区时同时兼容 `'私人幕僚台'` 与历史 `'高管幕僚台'`；
2. 客户端 `cabinet-panel.ts`、`sidebar-slots.ts`、`session-views.ts`、`reader-tab.ts`、`brand-and-home.ts`、`composer-controls.ts` 消灭 `SEALED`/`EXT`/`COORD`、`进入主对话`、`客厅`、`独立专席`/`独立专事`、`幕僚与档案` 与英文全大写 kicker，统一自然中文；
3. 同步更新依赖旧字符串的宿主/客户端单测，并确认 `git grep` 面向用户字符串零残留。

## 验收证据

- [roster-bridge.ts](../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) · [cabinet-panel.ts](../../../packages/dsh-smart-assistant/src/client/cabinet-panel.ts) · [sidebar-slots.ts](../../../packages/dsh-smart-assistant/src/client/sidebar-slots.ts) · [session-views.ts](../../../packages/dsh-smart-assistant/src/client/session-views.ts) · [matter-cards.ts](../../../packages/dsh-smart-assistant/src/client/matter-cards.ts) · [reader-tab.ts](../../../packages/dsh-smart-assistant/src/client/reader-tab.ts) · [brand-and-home.ts](../../../packages/dsh-smart-assistant/src/client/brand-and-home.ts) · [composer-controls.ts](../../../packages/dsh-smart-assistant/src/client/composer-controls.ts) · [product.md](../../../docs/contracts/product.md)：新建工作区切至「私人幕僚台」并兼容旧名「高管幕僚台」，全客户端消灭工程代号与旧术语；
- [action-board-and-native-ux.spec.ts](../../../tests/client/action-board-and-native-ux.spec.ts) · [cabinet-ui-slots.spec.ts](../../../tests/client/cabinet-ui-slots.spec.ts) + 实机 CDP 1v1 页面文本核验通过。

## 修复方案（已选定）

- **方案 A（一次性全量中文自然文案收口 + 工作区名兼容迁移）**：统一上述 6 个文件的面向用户文案（去掉 `COORD`/`EXT`/`SEALED`、`主对话`、`客厅`、`独立专事/专席` 与英文 kicker，改为自然中文），`roster-bridge.ts` 新建工作区改用 `'私人幕僚台'` 并在查询既有工作区时同时匹配 `'私人幕僚台'` 与旧名 `'高管幕僚台'`。代价：需同步更新断言了旧文案（如 `SEALED · 物理断网`）的少量单测。
- **方案 B（仅改新旧品牌名与面向主流程页面，保留高级面板专业标签）**：只统一 `高管幕僚台`、`客厅`、`主对话` 与 `幕僚与档案` 等明显矛盾文案，在「我的幕僚」面板保留技术档位说明作为安全背书。代价：非技术管理者进入「我的幕僚」仍会看到英文隔离代号。

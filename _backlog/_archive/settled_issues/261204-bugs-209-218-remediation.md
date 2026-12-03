---
status: 已结
opened: 2026-12-04
---

# BUG-209–218 系统性收口：顶栏与侧栏协同、专项状态闭环、快捷键防护与品牌自然化

> 立卡：2026-12-04 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — 4 个垂直切片全部落地、`BUG-209`–`BUG-218` 全量归档、客户端保持 `2,995/3,000` LOC（Gate 7b 绿），`pnpm check` + `pnpm cdp:journeys` + `pnpm walk:dirty` + 实机多场景 CDP 全绿 ｜ 可关闭：是

> 来源：用户授权按 owner 推荐方案系统性修复 [`_backlog/bugs/`](../../bugs/README.md) 全部 10 张活跃缺陷卡（`BUG-209`–`BUG-218`），并严格遵循 Gate 7b（客户端 `<= 3,000` LOC）、`vendor/dsh` 只读铁律与 [docs/testing.md](../../../docs/testing.md) 五级测试台阶。

## 外部结果三要素

- **触发**：V5 DSH-Native 改版后，实机 CDP 探索发现 10 个 UX 与状态同步缺陷（4 个 P1 + 6 个 P2），且客户端源码已达 `2,949 / 3,000` LOC，必须先减法去重再补闭环。
- **用户得到**：
  1. 专项顶栏在 1440/1024/900 视口与右栏打开时不挤没标题、不叠字，且仅保留单点「✓ 办完归档」（带统一 Toast）；
  2. 左栏底部图标角标不遮挡图标，窄栏超过 6 件展示 `+N` 展开入口，专项收起侧栏时顶栏补显其余待拍板提醒；
  3. 专项内可通过顶栏可点击徽章直达「进展与成果」内嵌的 `pendingItems` 拍板区；纯文字定稿的 `delivered` 专项保级进「已交卷」；点击「已归档」专项同步 `reopen` `matters.json` 与解档 DSH 会话（缺失会话温和处理零抛错）；
  4. `Alt+Meta+N` / `Alt+Ctrl+N` 捕获拦截导向主场且零孤儿会话；进入 1v1 专席对话时左栏底部「幕僚」保持高亮定位；
  5. 界面与新建工作区全量收口为自然中文品牌「私人幕僚台」（向后兼容旧工作区名「高管幕僚台」）。
- **完成条件**：4 个垂直切片全部落地、新增与更新的五级台阶测试全绿、`pnpm check`、`pnpm cdp:journeys` 与 `pnpm walk:dirty` 全绿，且 `BUG-209`–`BUG-218` 全部核验归档。

## 方案与取舍

- **Slice 1 先减法腾预算（BUG-217 + BUG-210 + BUG-213 + BUG-214）**：删除专项「进展与成果」重复归档按钮 `dsha-view-close-matter`、移除专项顶栏重复 `我的幕僚` 按钮并抽共享 `archiveMatterWithToast` helper，把 `src/client/` 行数先降下来再做布局/角标/窄栏修复。
- **Slice 2 核心状态机闭环（BUG-216 + BUG-211 + BUG-209）**：
  - BUG-216：修改 `resolveDeliveredStatus` 为接受当前状态/合同（仅在原状态非显式 `delivered` 且无交付物时归 `turned`），保证纯文字已交付专项不被 `reconcileActiveMatters` 降级。
  - BUG-211：因 `vendor/dsh` `clearArchivedCurrent()` 会清屏 `archivedSessionIds`，采用「点击即同步完整解档」：新增 `/api/cabinet.matter` `action: 'reopen'` 把 `archived` 专项恢复活跃（按现有交付/待定情况重算状态），点击时先同步再打开并对缺失会话做优雅提示与异常兜底。
  - BUG-209：在专项「进展与成果」顶卡内嵌 `renderMatterPendingBlock`，并将顶栏 `待你拍板` 徽章升级为直跳当前专项「进展与成果」页签的可点击按钮，保持专项「对话」页零额外横幅。
- **Slice 3 导航安全与空间定位（BUG-212 + BUG-218）**：在客户端 effect 生命周期挂载 `window` capture `keydown` 监听拦截 `session.new` 快捷键并切回主场聚焦输入框（HMR/dispose 严格清理）；1v1 非主入口专席会话高亮底部「幕僚」按钮。
- **Slice 4 全仓品牌与自然语言收口（BUG-215）**：`roster-bridge.ts` 改用 `'私人幕僚台'` 并兼容查询 `'高管幕僚台'`；客户端全量替换 `SEALED/EXT/COORD`、`客厅`、`主对话`、`独立专席/专事`、`幕僚与档案` 与全大写英文 kicker 为自然中文；同步现行 [docs/contracts/product.md](../../../docs/contracts/product.md)。

## 验收标准

1. `BUG-209`–`BUG-218` 每张缺陷卡的 `## 修好定义` 全部满足，并具备先红后绿的对应测试（`tests/core/`、`tests/host/`、`tests/client/`、HMR-safety 与 `probes/cdp/`）。
2. `pnpm check`（`typecheck` + `build` + `test` + `verify` 全门禁，含 Gate 5 `vendor/dsh` 洁净与 Gate 7b `src/client/ <= 3,000` LOC）全绿。
3. `pnpm cdp:journeys`（5/5）与 `pnpm walk:dirty`（含多视口与脏态闭环）全绿。

## 切片台账

| 切片 | 范围 | 证据 | 状态 |
|---|---|---|---|
| Slice 1 · 顶栏与侧栏减重、排版及角标（BUG-217/210/213/214） | `sidebar-slots.ts`、`session-views.ts`、`action-board.ts`、`chrome/cards.ts`、`chrome/theme.ts`、`probes/cdp/webui-frozen-journeys.mjs`、`tests/client/` | `action-board-and-native-ux.spec.ts` + `cabinet-ui-slots.spec.ts` + `pnpm cdp:journeys`（J4/J5）+ 实机 1024px 几何检测 | 已完成 |
| Slice 2 · 状态机、归档恢复与专项拍板（BUG-216/211/209） | `packages/cabinet-core/src/roster/matters.ts`、`roster-bridge.ts`、`cabinet-routes.ts`、`client/api.ts`、`action-board.ts`、`sidebar-slots.ts`、`session-views.ts`、`tests/` | `bug-109-114-contracts.spec.ts` + `cabinet-routes.spec.ts` + `action-board-and-native-ux.spec.ts` + `pnpm walk:dirty` + 实机归档/恢复闭环（零控制台报错） | 已完成 |
| Slice 3 · 快捷键防孤儿与 1v1 专席高亮（BUG-212/218） | `brand-and-home.ts`、`action-board.ts`、`sidebar-slots.ts`、`tests/client/` | `action-board-and-native-ux.spec.ts` + `slot-runtime-integration.spec.ts`（Rung 3 HMR-safety）+ 实机 `Alt+Meta+N` 与 1v1 专席高亮验证 | 已完成 |
| Slice 4 · 品牌与自然文案全仓收口（BUG-215） | `roster-bridge.ts`、`cabinet-panel.ts`、`sidebar-slots.ts`、`session-views.ts`、`reader-tab.ts`、`brand-and-home.ts`、`composer-controls.ts`、`docs/contracts/product.md`、`tests/` | `action-board-and-native-ux.spec.ts` + `cabinet-ui-slots.spec.ts` + `git grep` 面向用户字符串零残留 + `pnpm walk:dirty` | 已完成 |

## 关闭条件

- 4 个切片状态均为 `已完成`；
- `BUG-209`–`BUG-218` 全部归档至 `_backlog/_archive/fixed_bugs/`；
- `pnpm check`、`pnpm cdp:journeys` 与 `pnpm walk:dirty` 全部通过；
- 完成 `审查：agent — …` 并归档至 `_backlog/_archive/settled_issues/`。

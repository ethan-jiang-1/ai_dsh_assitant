---
status: 已结
opened: 2026-12-05
---

# 推敲：UI/UX 改动防漏治理与测试/门禁升级

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在（Owner 本轮授权自主推进） ｜ 去向：[2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) ｜ 审查：agent ｜ 可关闭：是

## 外部结果三要素

- **触发**：Owner 复盘 `git log` 发现每次 UI/UX 变动后集中爆发大量回归，授权以维护者视角自主推进高 ROI 防护体系落地。
- **用户得到**：防反胃式水平压缩的 Gate 7b 口径、修复的 `readOptionalService` 点分服务守卫与裸 `.toISOString()` 阻断门、4 套参数化 UX 不变量契约测试、覆盖全页面+200%缩放+`en` 扫描的通用浏览器布局物理探针、包含 `Page.reload()`/Brand/快捷键/轮询的 J9–J10 CDP 旅程，以及 `walk:dirty` 晋升 CI 阻断门与 `pnpm check:ui` 一键地板。
- **完成条件**：5 个切片逐一实跑验证通过、`pnpm check && pnpm probe:gates && pnpm cdp:journeys && pnpm walk:dirty` 全绿、相关文档/技能/Architect Note 同步收口且本卡与研究目录归档。

**问题与期望结果：** 梳理 `git log` 与历史缺陷卡（`BUG-075`–`BUG-439`）表明，每逢 UI/UX 变动（甚至在 `c811a5f..d119bb7` 6-Slice 系统加固完成数小时后），仍集中爆发 15–45 个 UI/UX 与客户端↔宿主接缝缺陷（加固后又出 `BUG-395..439` 与 `a1044c6`，其中约 78% 落在 UI/UX 与客户端接缝）。期望形成一套**不违背 `vendor/dsh` 只读与反假绿宪法**、以最高 ROI 截断「改 UI 就爆一批 UX Bug」循环的测试资产、机械门禁与真机浏览器探针体系。
**当前情况：** 已完成专题取证与五层方案设计，见 [UI/UX 缺陷波次取证](../research/261205-ui-ux-change-bug-waves-and-prevention/261205-ui-ux-bug-waves-forensics.md) 与 [五层防漏体系与 ROI 方案](../research/261205-ui-ux-change-bug-waves-and-prevention/261205-prevention-architecture-options.md)，Owner 本轮授权自主落地 Option B+ 体系。
**未决问题：** 实施过程中按 Slice 1–5 依次验证并核销。
**下一步：** 推进 Slice 1（静态守卫、点分服务扫描修复与抗 Goodhart Gate 7b 重校准）。

## 已知与未决

- **历史 ADR 与否决边界核对**（已核对受影响域主干合同、活跃 note、`notes/rejected/` 与 [`_backlog/triggers.md`](../../triggers.md)）：
  - **薄宿主与真接缝转向正本**：[`notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md`](../../../notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 已确立 `theme-styles.ts`、`dshaSurface` 单主权、`SlotTestRuntime` contract kit、4 视口 `geometry-invariants.mjs` 及**冻结纯文档元门禁**原则。本轮调研发现该轮加固仍有 6 条残留盲区（TS 被 Gate 7b 水平压缩至 728 行 `>160` 字符、`walk:dirty` 未进 CI/hook、几何探针只查末尾单页 4 条旧规则、缺 `en`/`Reload`/`200%` 缩放扫描、`cabinet-composition.spec.ts:350` 正则漏匹配点号 `.`、缺跨面共享草稿原语）。
  - **测试宪法与已否决禁区**：[`docs/testing.md`](../../../docs/testing.md) 与 [`notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`](../../../notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md) 明确否决 VLM 截屏审图 PR 门、行覆盖率 KPI、CI `retry` 与外部重型 Eval 框架；本轮方案严格只采用确定性 DOM/几何/落盘探针与参数化契约测试，不触及上述禁区重启条件。
  - **薄客户端反平行壳底线**：[`notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) 禁止重造平行聊天框/拍板壳/设置壳；若重校准 Gate 7b（1A），必须保留对平行 UI 壳与 `!important` 债务的约束，绝不退回堆砌自定义壳。

## 方案与取舍

五层正交体系详案见 [261205-prevention-architecture-options.md](../research/261205-ui-ux-change-bug-waves-and-prevention/261205-prevention-architecture-options.md)：
- **Layer 1（架构与度量治本）**：重校准 Gate 7b 消除水平压缩诱因 + 抽出 `useGuardedDraft` / `useNativeEffortSync` 共享原语 + 阴影左栏接管契约表。
- **Layer 2（高精度静态门禁）**：i18n 裸中文与裸 ISO 时间门禁 + 修复 `cabinet-composition.spec.ts:350` 点分服务正则 + CSS `dsha-*` 双向对账与高危裁剪布局守卫。
- **Layer 3（参数化 UX 不变量契约套件）**：Editable Surface / English Purity / Store Reload & Concurrency / Shortcut & Effort Matrix 四套可复用契约矩阵。
- **Layer 4（真机通用排版物理学探针）**：升级 `geometry-invariants.mjs`（零水平溢出、`elementFromPoint` 防遮挡、表格列宽与控件拉伸阈值、`200%` 等效视口、`en` DOM 扫描）并在 `walk:dirty` 全路径面板执行；`cdp:journeys` 补 J9–J10（`Page.reload()` + 快捷键/Brand 护栏 + 面板轮询）；将 `pnpm walk:dirty` 晋升为 CI 阻断门与 `pnpm check:ui` 聚合检查。
- **Layer 5（节拍与独立证伪）**：控制单次 UI 切片粒度 + 10 分钟 6 刀 Feature-Exit 独立证伪走查。

## 切片台账

| 切片 | 内容 | 状态 | 证据 |
|---|---|---|---|
| Slice 1 | 点分服务正则修复 + 裸 `.toISOString()` Gate 2 + 抗 Goodhart Gate 7b 重校准 + 负例与 `probe:gates` | 已完成 | `pnpm typecheck && pnpm build && pnpm test:checks` (99/99)、`cabinet-composition.spec.ts` (7/7，实证命中 `remote.userQuestions`)、`pnpm verify` (17/17)、`pnpm probe:gates` (17/17) |
| Slice 2 | 4 套参数化 UX 不变量契约套件（英文纯净度 / 编辑脏态与并发 / Store 并发 / 快捷键与深度档） | 已完成 | `pnpm typecheck && pnpm build`、`tests/client` 7 套件 88/88 通过，`pnpm verify:fast` 16/16；同步捕获并修复 `routines-panel.ts` 缺 `busyRef` 导致双击并发新建 RPC 的真实缺陷 |
| Slice 3 | 通用浏览器排版物理学探针（全页面 + `200%` 缩放 + `en` 扫描）与 `cdp:journeys` J9–J10 | 已完成 | `pnpm typecheck && pnpm build`、`tests/client` 88/88、`pnpm test:checks` 100/100、`pnpm cdp:journeys` J1–J10 全绿（`consoleProblems=0, exceptions=0`）、`pnpm walk:dirty` 全部 10 屏 + 5 视口（含 `720×450`）全绿；同步定位并修复 `reader-tab.ts` `rAF` 挂起与跨面板陈旧 RightbarSeat 时序竞态 |
| Slice 4 | `walk:dirty` 晋升 CI 阻塞门、`pre-push` 提示更新与 `pnpm check:ui` 聚合脚本 | 已完成 | `.github/workflows/ci.yml` 新增阻塞 step、`install-hooks.mjs` 与 `install-hooks.test.mjs` 同步、`package.json` 新增 `check:ui`；`pnpm typecheck && pnpm test:checks && pnpm check:ui`（`88/88` client、`100/100` checks、`16/16` verify:fast、`cdp:journeys` 10/10、`walk:dirty` 5 视口）全绿 |
| Slice 5 | 技能/文档/Architect Note 同步、研究题与收口卡归档、全量验证地板提交 | 已完成 | `.agents/skills/client-ui-contribution/SKILL.md`、`docs/{policy,testing,reference/commands}.md` 与 `2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md` 同步完成；研究目录与本卡归档至 `_backlog/_archive/`，`pnpm check && pnpm probe:gates && pnpm cdp:journeys && pnpm walk:dirty` 全绿 |

## 验收标准

1. `cabinet-composition.spec.ts` 正确扫描点分服务（实证命中 `remote.userQuestions`）；Gate 2 机械拦截客户端裸 `.toISOString()`；Gate 7b 切换为不可堆行作弊的 `<= 340,000` 非空白字符预算、TS 超长行（`> 220` 字符 `<= 426` 行）棘轮、宿主内部选择器 `[class*=]`（`<= 23`）棘轮及静态 `.dsha-*` 类名对账，且每条新门禁在 `tests/checks/` 与 `pnpm probe:gates` 均见过红灯；
2. `tests/client/` 落地 4 套参数化 UX 不变量契约测试并全绿（同时零违反 Gate 2 私域 mock 禁令）；
3. `probes/cdp/geometry-invariants.mjs` 与 `webui-ux-walk.mjs` 升级为覆盖全部主要面板/表格/缩放等价视口（含 `720×450`）与 `en` 文本纯净度的通用布局物理探针，`cdp:journeys` 覆盖 J1–J10（含 `Page.reload()`、引文滚动、Brand 守卫、主理人 `Alt+Meta+A` 护栏与面板轮询），并在真实 Chrome 下全部跑绿；
4. `.github/workflows/ci.yml`、`tools/maintenance/install-hooks.mjs` 与 `package.json`（`pnpm check:ui`）接入 `walk:dirty`；
5. `.agents/skills/client-ui-contribution/SKILL.md`、`docs/policy.md`、`docs/testing.md`、`docs/reference/commands.md` 与 `notes/implemented/architecture/2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md` 同步完成，`pnpm check && pnpm probe:gates && pnpm cdp:journeys && pnpm walk:dirty` 全绿，`vendor/dsh` 100% 干净。

## 关闭条件

5 个切片全部标记 `已完成` 且全量验证地板绿灯后，更新研究题为 `已定性` 并与本卡同变更归档至 `_backlog/_archive/`。

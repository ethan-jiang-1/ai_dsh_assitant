---
status: 已修
severity: P2
opened: 2026-12-14
---

# BUG-665：`pnpm e2e` J9 引文源高亮在 BUG-615 选择器修复后仍间歇超时

> 严重级别：P2（CDP 冻结旅程间歇超时，底层为同目标刷新清空已选引文源；非产品安全/数据损坏）｜发现：2026-12-14（S6 后置 `pnpm e2e` 与 `pnpm check:ui` 复跑）｜状态：已修 ｜ 审查：agent — 组件级根因先红、修复回归转绿、内容变化负控与 BUG-197 stale-source 同文件通过；`pnpm check` 828/828、`pnpm verify` 17/17、3 轮 `pnpm e2e` 12/12、`pnpm check:ui` 绿、`_dist` 溯源闭合 ｜ 去向：none（缺陷 why 住本卡；回归测试锁行为，无需另立 Note）

## 现象与现场证据

- 2026-12-14 晚间把 `pnpm e2e` 与 `pnpm check:ui` 串在同一后台命令里连续复跑时，`probes/cdp/webui-frozen-journeys.ts` 在 J9 抛：
  `webui-frozen-journeys: FAIL — Error: CDP timeout waiting for "J9 citation source highlighted" after 30000ms`。
- 随后单独复跑 `pnpm e2e`：12/12 JOURNEYS GREEN（J9 通过）。因此不是稳定重现。
- 失败现场 DOM 摘要：Reader 已打开正确的 `q4-budget-audit` 交付物，存在 `dsha-source-linked-reader`、`dsha-reader-files`、`dsha-reader-tab-summary`、`dsha-reader-tab-evidence`，可见 `README.md` / `report.md` 文件切换；summary 呈现 `核验结论与事实` 与 `偏差率复核` 等核验信息。探测链认为已执行到 J9 的 `button[data-testid^="dsha-reader-fact-"]` 点击，但 `dsha-reader-src-code` 未出现（或在 30 秒窗口内未满足内容断言）。DOM diag 的 `text`/`testids` 本身有 1200 字符/30 项截断，不能单独据此判定源面板完全不存在。
- 本轮失败后保留的 probeHome 中，`cabinet/desk/inbox/q4-budget-ledger.csv` 仍在，`cabinet/desk/deliverables/q4-budget-audit/report.md` 的引文仍是 `inbox/q4-budget-ledger.csv:L2-L3`；未能据此确认“引文文件已被 DeskInboxWatcher 搬走”的旧假设。
- [BUG-615](BUG-615-e2e-j9-citation-highlight-flake.md) 已把 J9 选择器从裸 `[data-testid^="dsha-reader-fact-"]` 收窄为 `button[data-testid^="dsha-reader-fact-"]`，理由是旧失败命中了无引文的不可点 `<div>`。本轮仍使用该按钮选择器，所以旧根因不足以解释本轮复发。
- 同一次 `pnpm e2e` 中 J2 先用同一个 Reader 打开同一交付包并成功验证了 `cloud_infra,30000,31280,1280` 原文高亮；J9 是**同一 Reader 标签再次打开同一交付物**后的第二次引文点击。
- 读码观察（[`probes/cdp/webui-frozen-journeys.ts`](../../../probes/cdp/webui-frozen-journeys.ts)、[`reader-tab.tsx`](../../../packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx)）：
  - `openDeliverableInReader` 以 `preferNewPane: false` 复用已存在的 Reader 标签；再次打开同一交付物会推进 `tab.navigation.revision`。
  - `reader-tab.tsx` 的 `useEffect` 以 `[targetDir, tab.navigation.revision, latest]` 为依赖，修订号变化会重新 `loadDeliverable`；成功回调会清空 `sourceLines` / `activeFactId`，effect cleanup 还会递增 `sourceReqRef`，使更早的 `readSource` 响应被丢弃。
  - J9 在 Reader 外壳出现后立即查找并点击引文事实；若复用的 Reader 标签仍有上一次装载的内容，测试可能在新一轮 `loadDeliverable` 完成之前点击，随后装载成功清空源面板，形成竞态。

## 根因（读码确认 / 假设）

- **已确认**：J9 当前使用 `button[data-testid^="dsha-reader-fact-"]`，旧的“命中无引文 div”根因不适用于本轮；失败现场仍在正确的交付包与 Reader 上。
- **主假设（保留；2026-12-14 已确认其中“装载成功清空用户选择”这一段）**：J9 复用已有 Reader 标签 → `navigation.revision` 变化触发 `loadDeliverable` → 测试在装载完成前点击引文事实 → 装载成功清空 `sourceLines` / `activeFactId` 或使在途 `sourceReqRef` 响应失效，导致源面板/目标内容在 30 秒内未出现。
- **已确认（2026-12-14，组件级确定性复现）**：`reader-tab.tsx` 的 `loadDeliverable` 成功回调无条件重置 `sourceTitle` / `sourceTruncated` / `sourceLines` / `activeFactId`。在同一 `dir` 上因 `navigation.revision` 变更触发刷新、且新响应与旧 bundle 的 `primaryFile` / `primaryContent` / `readmeContent` 一致时，刷新完成仍会清掉测试刚加载的源内容。新增的 BUG-665 测试在 `tests/client/companion-and-provenance.spec.ts` 中复现：刷新完成前 `SAME_TARGET_SOURCE` 存在，完成同一内容刷新后消失。
- **次级测试缺口（已确认）**：J9 在 Reader 外壳出现后立即检查 `button[data-testid^="dsha-reader-fact-"]`；若按钮尚未渲染，当前逻辑会静默跳过引文检查，而不是显式等待 citing fact。它不解释本轮失败（本轮已看到 fact 按钮并发生点击），但会让同旅程存在假绿路径。
- **仍未单独证明**：`sourceReqRef` 在 cleanup 中递增使一个更早的 `readSource` 响应被丢弃，是否是本次 30 秒失败的必要路径。当前确定性测试只需“刷新完成清空选择”即可红；修复按不会破坏 BUG-197 的 stale-source 目标切换保护来选，不把未证明路径当根因。

## 复现

1. 运行完整 `node probes/cdp/webui-frozen-journeys.ts`（或 `pnpm e2e`），让 J2 先打开 `q4-budget-audit` 的 Reader，再让 J9 返回 Lobby 并从 Memory Hub 重新打开同一交付物。
2. 在复用的 Reader 标签完成新一轮 `loadDeliverable` 之前点击带引文的事实按钮（按钮选择器 `button[data-testid^="dsha-reader-fact-"]`）。
3. 观察是否出现 `dsha-reader-src-code` 或源面板被清空。当前不是稳定 1/1 复现；高负载/串跑时更易出现。
4. **确定性组件复现（新增回归）**：运行 `pnpm test:spec tests/client/companion-and-provenance.spec.ts`。测试在同一 `dir` 上推进 `navigation.revision`、保留旧内容时点击引文，再以相同内容 resolve 刷新；修复前代码会在刷新完成后清掉 `SAME_TARGET_SOURCE`（该测试即红）。同一测试的负控会在内容确实变化时要求旧源被清空。

## 修复方案（已选 B）

- **方案 A（测试同步，最小改动）**：为 Reader 暴露可等待的装载代次/loading 状态（例如 `data-dsha-reader-load-seq`/`data-dsha-reader-loading`），J9 在点击引文前等待本轮 `loadDeliverable` 真正完成。代价：给生产 UI 增加测试观测属性；只保证测试不再卡在竞态，用户点击仍可能在真实重载时被清掉。
- **方案 B（选定，产品行为）**：Reader 在重新载入同一目标且内容未变时保留已选事实与源片段；或在重载完成后按当前 active fact 重新请求源，而不是无条件清空。选定实现：`loadDeliverable` 成功时比较前一 bundle 与新 bundle 的 `primaryFile` / `primaryContent` / `readmeContent`，同一目标且内容未变才保留 `activeFactId` 与 `source*`；内容变化仍按原逻辑清空。J9 探针同时改为显式等待 citing fact、单次点击，去掉 250ms 后的二次补点与静默跳过。代价：多一处“内容等价”判定与探针等待，但能消除真实用户读取时选择丢失，同时保留 BUG-197 的 stale-source 保护。
- **方案 C（先取证再定论）**：仅在失败时采集 active file、active pane、`dsha-reader-src-code` 文本、相关请求与装载/点击顺序，不要先改断言或用 `delay`/重试刷绿。代价：不立即修复，但能为 A/B 提供根因证据。

不再采用“固定 `delay`、无条件重试或放宽内容断言”的处理方式。

## 修好定义

1. `loadDeliverable` 对同一目标、相同 `primaryFile`/`primaryContent`/`readmeContent` 的刷新完成后，用户已选的 `activeFactId` 与 `sourceLines` 得以保留；若内容确实变化，旧源仍被清空。新增的 `BUG-665` 组件测试先红后绿，负控内容变化清空保持绿，现有 BUG-197 目标切换 stale-source 测试保持绿。
2. J9 探针在 Reader 打开后显式等待 `button[data-testid^="dsha-reader-fact-"]`，不再因为按钮尚未渲染而静默跳过；点击后直接等待 `dsha-reader-src-code` 包含目标内容，不保留 250ms 后的二次补点/固定 delay 兜底。
3. `pnpm check` 全绿（含新增/更新测试）、`pnpm verify` 17/17；`pnpm e2e` 至少连续 3 轮 12/12 全绿且 J9 通过；不触碰 `vendor/dsh`。
4. 本卡修复落地后更新 `## 修复落地` 证据、`审查：agent` 与 `去向`；因改动 `packages/` 源码，按 Gate 11d 刷新并提交 `_dist/安装手册.md`。

## 修复落地（2026-12-14）

- **产品**：`packages/dsh-smart-assistant/src/client/reader/reader-tab.tsx` 的 `loadDeliverable` 成功回调比较前一 bundle 与新 bundle（同 `target.dir` 且 `bundle.dir` / `primaryFile` / `primaryContent` / `readmeContent` 未变）时保留 `activeFactId` 与 `source*`；目标变化或内容变化仍按原逻辑清空。
- **探针**：`probes/cdp/webui-frozen-journeys.ts` 的 J9 在 Reader 打开后显式等待 citing fact 按钮，再单次点击；删除静默跳过与 250ms 二次补点。
- **测试**：新增 `tests/client/companion-and-provenance.spec.ts` 的 BUG-665 回归（同目标刷新在前、引文点击在中、刷新完成在后）；修复前红，修复后目标文件 24/24；同测试含“内容变化仍清空”负控；BUG-197 目标切换 stale source 单测仍在同一文件通过。
- **生成物**：`pnpm docs:atlas` 刷新 `docs/reference/customization-atlas.generated.md`，仅有 `reader-tab.tsx` 注册点的行号漂移。
- **终局验证**：`pnpm check` 104 文件 828/828、5 tsconfigs、0 lint、0 clones、17/17 verify；`pnpm e2e` 连续 3 轮 12/12（J9 均通过）；`pnpm check:ui` 12 文件 130/130 + cdp 12/12 + walk green；`pnpm export-dist` 刷新 `_dist/安装手册.md`；`git diff vendor/dsh` 空。
- **提交锚点**：`5095e5e`（产品/探针/测试/图表） + `8d17df6`（Gate 11d 安装手册）。

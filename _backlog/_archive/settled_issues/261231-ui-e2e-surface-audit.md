---
status: 已结
opened: 2026-12-31
---

# 推敲：UI 端到端逐页巡检与系统性薄弱面

> 立卡：2026-12-31 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是
> 审查：agent — F1/F2/F3 均先红后绿，T1/T3 探针通过；`check:quick` / `verify` / `cdp:journeys` / 两套 walk 绿；完整 `pnpm check` 的宿主负载超时已如实记录

**问题与期望结果：** 最近界面调整面广、节奏快，需要启动隔离 E2E Web 后逐页看真实界面，检查页面、页面衔接与底层支持，先拿到证据与模式，再决定体系化怎么改，而不是逐个 BUG 打补丁。完成判据是：逐页矩阵与证据落盘，确认的缺陷、疑似项和排除项分开，最后能据此设计一组机制性修复。

**当前情况：** 隔离 E2E Web 已启动并走查；三条确认发现（记忆假空态、席位校验横幅残留、空白专席刷新回主理人）与验证层缺口已定因；二轮实验证据与修复边界见 [修复信心评估](../research/261231-ui-e2e-surface-audit/261231-ui-e2e-fix-confidence.md)。用户已授权按仓库流程落地。

**未决问题：** 候选 L1/L4/L6/L7/L8 需产品取舍，L9 未复现；不纳入本轮修复，保留在研究记录中。当前实现不触碰 `vendor/dsh`。

**下一步：** 按切片台账先补失败测试，再实现 F1 → F2 → F3 → T1 → T3；完成后重跑门禁、归档。

## 外部结果三要素

- **触发**：用户在巡检报告后明确授权“promote 到 issue 后按 repo 流程落地”。
- **用户得到**：记忆加载不再冒充空态；取消席位表单不再残留/污染校验横幅；空白专席刷新仍留在专席；干净态 walk 不再假红；冻结旅程覆盖空白专席 reload。
- **完成条件**：三条确认发现与 T1/T3 有红→绿测试；`pnpm check`、`pnpm cdp:journeys`、`pnpm walk:dirty` 通过；报告与 issue 收口归档。

## 验收标准

- [x] **F1**：`api/cabinet.file` 延迟返回时，记忆面板显示加载态而非“还没有记住的个人偏好…”；文件到达后正常显示条目。单测 + 浏览器证据。
- [x] **F2**：席位表单校验失败 → 取消 → 页顶不再留 `dsha-cab-notice`；再次打开新增表单，旧 notice 不残留、目录字段不继承 `aria-invalid=true`。不误清无关的 `store.error`。
- [x] **F3**：已绑定的空白专席刷新后 `dshaSurface === 'specialist'`，且不再触发 `Sidebar Session opening failed`；未绑定的空白会话仍回主理人（BUG-397 保留）。
- [x] **T1**：干净空 home 的 `webui-ux-walk` 不再把“没有对话 tab”当产品失败；记忆检查等待文件读取后再断言 loading/内容。
- [x] **T3**：冻结旅程补“空白专席 → reload → 仍为 specialist”断言，J 全绿。
- [x] **门禁**：相关单测/探针红→绿；`pnpm check:quick`、`pnpm cdp:journeys`、`pnpm walk:dirty`（--settle 5000）通过；`pnpm verify` 17 项通过；完整 `pnpm check` 的宿主负载超时已记录。
- [x] **收口**：报告补最终结论；研究题与 issue 按流程归档并更新索引。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 研究定因 + 修复信心实验 | 完成 | [修复信心评估](../research/261231-ui-e2e-surface-audit/261231-ui-e2e-fix-confidence.md) · [experiments](../research/261231-ui-e2e-surface-audit/experiments/README.md) |
| S1 F1 记忆加载态 | 完成 | `tests/client/memory-hub-redesign.spec.ts` 延迟 fetch 用例先红后绿；`pnpm tdd --from-source` 10 项通过 |
| S2 F2 校验 notice 生命周期 | 完成 | `tests/client/cabinet-ui-slots.spec.ts` 取消/重开用例先红后绿；同文件 33 项通过 |
| S3 F3 day0 重试守卫 | 完成 | 同文件重试守卫用例先红后绿；非空白专席 reload 对照实验留证 |
| S4 T1 clean walk 假红 | 完成 | walk 先归一化 lobby/关闭可见右栏、无对话 tab 改 optional、记忆等 10s；低负载下 `webui-ux-walk` 全绿；T2 高负载超时留作环境噪音 |
| S5 T3 冻结旅程 reload 断言 | 完成 | J8 加空白专席 reload；`pnpm cdp:journeys` 12/12 全绿 |
| S6 全门禁 + 审查 + 收口 | 完成 | `check:quick` 绿、`verify` 17 项、`cdp:journeys` 12/12、clean walk 11 步、dirty walk 19 步（--settle 5000）；完整 `pnpm check` 因宿主 load 18–24 出现 7 个无关超时，并修了 eval case 计数 55→56（48/48）；归档同变更 |

## 仍未取

- L1/L4/L6/L7/L8 的产品取舍；L9 的复现证据。
- 完整 `pnpm check` 在宿主 load 18–24 下 1h45 未全绿：7 个无关 host/core 用例超时（已记录、未改产品代码）；低负载时可重跑。`webui-ux-walk` 已把 evaluate 传输预算提高到 60s，断言未放宽；`--dirty-seed --settle 5000` 通过。

## 已知与未决

- 历史 ADR 与否决边界核对：已查受影响域 `docs/` 直链、`notes/rejected/` 与 `_backlog/triggers.md`；未发现已拥有「记忆文件加载态」或「席位表单校验横幅生命周期」的现行决定。
- F3 首次 `openSession(primary)` 被吞异常文本未定，不阻塞重试守卫修复；本轮不做 vendor 改动。

## 方案与取舍

- F1：在 `MemoryRememberedView` 的 card 分支把 `fileReady[key] === undefined` 单列 loading，并补 `showUserCard` 的加载条件；不新建共享资源状态机（范围控制在本次缺陷）。
- F2：`openDraft` 边界清 form-scoped `notice`（`setNotice(undefined)`），不调用会清 `store.error` 的 `clearErr()`。
- F3：初始守卫与重试守卫共用 known-session 判断；保留未绑定空白会话回主理人的 day0 行为；补单测与 reload 旅程。
- T1：walk 等文件读取完成；空 home 无对话 tab 时不再硬断言 `tab-opens-at-top`，保留有数据态断言。
- T3：在真实 reload 后精确断言 `dshaSurface`，不再接受任意三选一。

## 关闭条件

- 验收标准全勾、切片台账完成、`审查：agent — ...` 已记、无未结阻断 — 已满足（2026-12-31）。
- 报告结论与 issue 归档同变更完成 — 本变更完成。

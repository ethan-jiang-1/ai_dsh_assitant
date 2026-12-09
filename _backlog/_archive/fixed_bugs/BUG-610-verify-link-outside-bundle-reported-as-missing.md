---
status: 已修
severity: P2
opened: 2026-12-09
---

# BUG-610：`verify_deliverable` 把「链接跳出 bundle」报成「file does not exist」，文件明明在

> 严重级别：P2（门禁拦得对、说得错；模型被误导后绕远路，不丢数据）｜发现：2026-12-09（dev 实例财务官子会话 `833e91e2-…` 的 verify 回执）｜状态：已修 ｜ 审查：agent — pnpm check（625/625 tests、17/17 gates）；跨面语义自审：改动只触报错/提示文案与工具 description，判定逻辑未动 ｜ 去向：none

## 现象与现场证据

- 读了财务官子会话（`runtime/harness-home/sessions/--…-cabinet-desk--/833e91e2-…/session.v4.jsonl.zstd`，`zstd -dc` 解压后逐 step 读）：
  - step 14：`00-…md` 里的 `../2026-12-05-dev-ops-equipment-shared/06-待定问题决议单.md` 等链接被报 `broken relative link … (L13): file does not exist`（一次 22 条问题，多条是跨包引用）。该文件真实存在（磁盘 `ls` 确认 37,962 字节；同一会话 step 5 刚 `read` 过）。
  - step 16：改成工作区根相对写法 `deliverables/2026-12-01-dev-equipment-budget/01-预算体检清单.md` 仍报 `file does not exist`。
  - step 18：包内相对链接 `00-主账总览与口径统一令.md` 通过。
- 模型据此推断「跨包链接无法校验」，改成反引号纯文本引用，于是 `#L135-L142` 行号边界检查也一并失效。
- 上游包 `2026-12-03-rd-cost-roi/README` 早有一句「经路径深度限制无法做成可点击相对链接」，说明此前的 run 已撞过同一面墙。

## 根因（读码确认）

- [`packages/cabinet-core/src/verify/links.ts#L47-L71`](../../../packages/cabinet-core/src/verify/links.ts)：`checkRelativeLinks` 用 `baseDir`（bundle 目录）作 `root`，目标必须 `isInsideDir(resolved, root) && existsSync(resolved)`，否则 `reason: 'missing'`。注释写明这是有意的（BUG-141 / BUG-192：链接经 `..` 或符号链接离开 bundle 不算「已交付文件」）。
- [`packages/dsh-smart-assistant/src/host/verify-tool.ts#L358`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts)：`missing` 一律渲染成 `file does not exist`。「跳出 bundle」与「文件不存在」是两种原因，被压成一条文案。
- 即：**判定是对的，诊断文案是错的**；`LinkProblem.reason` 只有 `missing | mismatch`，信息在 core 层就丢了。

## 复现

1. 在 `deliverables/<A>/` 与 `deliverables/<B>/` 各放一个 `x.md`。
2. 在 A 的 `x.md` 写 `[b](../<B>/x.md)`，用 `verify_deliverable` 校验 A 目录。
3. 回执出现 `broken relative link "../<B>/x.md" (L1): file does not exist`，但 `ls deliverables/<B>/x.md` 存在。

## 修复方案（已选）
- **选定：方案 A 的消息版**——只改 `verify-tool.ts` 的渲染文案（+ 工具 description 一句话），**不**给 core 的 `LinkProblem.reason` 加新值。理由：区分「存在但在 bundle 外」与「不存在」会让校验回执变成「bundle 外文件是否存在」的探测口（`../../etc/passwd` 一类目标），而 BUG-141/192 的既有 spec 也钉死了 `reason: 'missing'`。文案改成合并表述：不是 bundle 内的普通文件（缺失 / 是目录 / 指向 bundle 之外），并告诉模型跨 bundle 引用写成反引号 `path:Lx-Ly` 纯文本。
- 未选：方案 B 的 `work-delivery` 技能改写（本卡不动技能）；方案 C（放宽兄弟 bundle，推翻 BUG-141/192，不做）。

## 修好定义
1. 对一个指向兄弟 bundle 中真实存在文件的链接调用 `verify_deliverable`，回执仍判失败，但文案**不再只说 file does not exist**：同时含「bundle 之外 / 目录 / 缺失」三种可能与反引号纯文本引用的写法提示（真 `execTool` 调用的 spec 断言）。
2. 对同一回执，文案不泄露目标是否存在（对「存在的 bundle 外文件」与「根本不存在的文件」产出相同文案）。
3. core `LinkProblem`/`checkRelativeLinks` 行为不变，BUG-141/192 相关既有 spec 保持绿。
4. 工具 description 写明链接限于 bundle 内。

<details><summary>原候选方案（保留）</summary>

- 方案 A：`LinkProblem.reason` 增加 `outside-bundle`，文案改成「目标在 bundle 之外（跨包引用请写成反引号路径或把证据复制进 bundle）」。代价：改 core 类型 + 渲染 + 现有 spec 的断言。
- 方案 B：A + 工具 description 与 `work-delivery` 技能写明「跨 bundle 引用的正确写法」。代价：改模型可见文本，需要 live probe 证明到达请求。
- 方案 C：放宽为允许同一 `deliverables/` 下的兄弟 bundle。代价：推翻 BUG-141/192 的既有决定，需走 notes 与人拍板，不建议。

</details>

## 修复落地

- 改动：[`verify-tool.ts`](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) 把 `missing` 的文案改为「not a regular file inside this bundle — missing, a directory, or outside the bundle … cite another bundle as plain backticked `path:Lx-Ly` text」；工具 description 补一句链接限于 bundle 内。core `checkRelativeLinks` / `LinkProblem` 未改。
- 红→绿：新 spec `tests/host/verify-deliverable-diagnostics.spec.ts` 先红（回执原样复现 `file does not exist`），改后绿；断言存在与不存在的 bundle 外目标产出同一文案（无存在性探测口）。
- 既有 BUG-141/192 spec（`tests/core/verify-gates.spec.ts`）保持绿。
- 模型可见面：`tests/fixtures/prompt-snapshots/*.tool-schemas.expected.json` 与 `*.session-log.expected.jsonl` 六份金样已刷新（`DSH_SNAPSHOT=refresh`），逐份核对只改了 `verify_deliverable` description 一行——真实组装请求里已带上新描述。
- 修好定义 1–4 全部满足。

---
status: 已结
opened: 2027-01-01
---

# 推敲：DSH 0.4.0 升级后的界面、衔接与底层支持体系化审计

> 立卡：2027-01-01 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：user — 已验收 ｜ 可关闭：是
> 结论：默认 Cabinet 保持安静、隐私优先、行动看板中心；首轮 S1–S5 已落地并通过全量门禁、URL/dirty 走查与 live 抽样，owner 验收通过。

**问题与期望结果：** DSH 从 0.3.0 升到 0.4.0、且近期界面调整较多之后，安装预检与现有自动化都绿，但这只能证明既有断言覆盖到的路径没有断。首轮逐页审查与第二轮补证已把问题收敛为“默认 Cabinet 与 power-user 的边界”以及“界面真相/观测面”两类结构问题。现在 owner 已确认四条边界，本卡负责把决定落成默认组合、界面、测试与现行合同，而不是继续逐条补 BUG。

**当前情况：** owner 已确认默认 Cabinet 保持“安静、隐私优先、行动看板中心”：`session-search-sqlite` 默认关闭；`session-log-deepseek` 默认关闭并保持隐私红线；D1 保持 `primary`，默认隐藏/标注共享辅助模型区；0.4 原生 Workspace 新能力默认不采用。首轮与第二轮证据、信心分级见[审查报告](../research/270101-dsh-040-surface-audit/270101-dsh-040-surface-audit.md)；上游差异见[升级面差异](../research/270101-dsh-040-surface-audit/270101-dsh-040-upstream-delta.md)。底层 Workspace ID、文件权限、remote-host、运行中删除等作为第二波，不混入本卡首轮直接改。

首轮实现已落地：S1–S5 全部完成，`pnpm check` 235 文件 / 1955 例全过、`pnpm verify` 17/17、URL/dirty walk 通过、live 抽样 3 例×3 通过并刷新 `prompt_sha`。owner 已验收，本卡随研究题一并归档。

**下一步：** 无；已验收结案。第二波只登记触发条件，不在本卡实施。

## 外部结果三要素

- **触发：** DSH 0.4 升级后，默认 Cabinet 隐藏/替换了原生界面，但后台服务、设置文案和测试观测面没有随之对齐；owner 已批准四条默认边界。
- **用户得到：** 默认桌面不再为不可达的会话搜索建索引，不再随官方 API 请求静默附带会话日志；设置页不再展示一个不影响会话标题的“辅助模型”控制；例行页不再先显示假空；斜杠菜单检查能在菜单缺失时变红。
- **完成条件：** 验收标准全部满足，`pnpm verify` 与相关测试/走查通过，现行合同、升级 Note、README 与产品决定 Note 一致，切片台账有证据。

## 验收标准

- [x] `session-search-sqlite` 在随包默认组合中 `disabled: true`；`session_recall` 仍走 `sessionQuery`；关闭后隔离 Web preflight 绿、URL 走查 0 failures；有测试/闭集断言防止无声恢复。
- [x] `session-log-deepseek` 在随包默认组合中 `disabled: true`，并进入 `CORE_SECURITY_REDLINE_OVERRIDE_IDS`；power-user overlay 不能恢复它，也不能恢复一个失效的 Session Log 开关/下载命令；有测试/门禁断言。
- [x] `auxiliary-model-session-title` 仍为 `model: primary`；默认 Cabinet 设置 → 模型不再展示会误导用户的共享辅助模型控制（隐藏或明确标注“不影响会话标题”），且不破坏模型提供商/API key 设置；有客户端/走查断言。
- [x] 例行页承诺待办在首次读取完成前显示加载态，不再先显示“暂无待跟踪的承诺事项”；读取成功后显示真实卡片，读取失败仍显示错误与重试；有客户端测试与 `walk:dirty` 证据。
- [x] 斜杠菜单走查在 `count === 0` 时不再假绿；菜单打开后至少出现一项，清除后关闭；`walk:dirty` 的到期承诺等待改为等待“加载完成/按钮出现”的状态而非固定 4 秒赌运气。
- [x] 新增产品决定 Note，更新升级 Note、`docs/contracts/product.md`、`docs/contracts/security.md`、包 README 与覆盖台账；`pnpm verify` 17/17 通过。
- [x] 不触碰 `vendor/dsh`，不写 `runtime/harness-home`，不把第二波（Workspace ID、0600 文件权限、remote-host、`workspace/session-stop`、账号态问候、team 默认、`progress-updates`）混入首轮实现。

## 已知与未决

- 历史 ADR 与否决边界核对：已读升级 Note、`docs/architecture.md`、`docs/contracts/product.md`、`docs/contracts/security.md` 与 `notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`，并扫过 `_backlog/triggers.md`；未命中需要立即翻转的 UI/升级触发。
- 已有自动化证据只证明其断言覆盖的路径；首轮 walk 出现过一次红/一次绿，S3 需要补稳定性证据，不能把单次绿当结论。
- 第二波的触发条件与边界见报告第 7 节；其中“如果 power-user overlay 暴露原生 Workspace 编辑，先固化 Workspace ID”是硬前置。

## 方案与取舍

采用路线 B + 三张表 + 观测面硬化（报告 6.5）：

- **S1 默认边界：** 关闭 `session-search-sqlite`（无默认 UI 消费者）；关闭 `session-log-deepseek` 并列为隐私红线；power-user overlay 不再恢复 Session Log 开关/下载命令。`session-search` 未来只有重新引入真实消费者时才恢复。
- **S2 设置真相：** 保留 D1=`primary`；默认 Cabinet 隐藏共享辅助模型区（若隐藏会伤到其他模型设置，则保留并明确标注它不影响会话标题）；任务级模型控制只留 power-user。
- **S3 异步与观测：** 承诺待办增加加载态；斜杠菜单检查补正向存在断言；到期承诺等待改用状态而不是固定 sleep。
- **S4 文档：** 新增默认 Cabinet 与 power-user 边界的产品决定 Note，更新升级 Note/合同/README/覆盖台账。
- **S5 验证：** 跑相关单测、构建、typecheck、`pnpm verify`、隔离 `walk`/`walk:dirty`，把证据写回本卡。

**放弃的短期方案：** 只改文案不关后台（继续为不可达 UI 建索引/隐藏上传）；把 `session-log-deepseek` 留给 power-user 静默恢复（等于没有隐私默认）；把 D1 改成 `auxiliary`（会改变 0.3 的提供方/计费边界，且仍需补任务级 UI）；现在直接恢复原生 Workspace UI（会把 Workspace ID、D3 写根、侧栏导航一起拖进来，属于产品转向，不是首轮修补）。

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 默认组合与隐私红线（search/log/overlay/闭集） | 已完成 | `cabinet-core.patch.yml` 新增两行 disabled；`CORE_SECURITY_REDLINE_OVERRIDE_IDS` 加入 `session-log-deepseek`；power-user overlay 去掉 Session Log 开关/下载；`pnpm build && vitest run tests/host/cabinet-composition.spec.ts tests/client/ui-risk-and-concurrency-invariants.spec.ts` 49/49；gate 8 负例单测通过；`pnpm verify` 17/17。 |
| S2 辅助模型 UI 真相（D1 保持，隐藏/标注共享区） | 已完成 | `theme-surface.css` 只隐藏共享 `section[aria-busy][aria-label]:not([data-plugin-models])`；D1 仍 `primary`；URL walk 通过，`v55-settings-models-aux-hidden` 报 `auxVisible=false, providerVisible=true`。 |
| S3 承诺加载态、斜杠菜单正向断言与走查等待 | 已完成 | `routines-panel.tsx` 增加 `commitmentsLoaded` 加载态；客户端加载态测试通过；斜杠菜单 `ok` 增加 `items.length > 0`（URL walk `count=4`）；`walk:dirty` 通过，`overdue-restate-and-undo-disk-roundtrip` 为 `ok=true`（4s→10s 后等待真实行）。 |
| S4 产品决定 Note、升级 Note、合同/README/覆盖台账 | 已完成 | 新 Note、升级 Note、product/security/README/覆盖台账已更新；`pnpm docs:atlas` 已重生成；live eval 三例×3 通过（9/9，pass@1=1.000，firstAttempt=0.667，Mb=0，minefields=0），`prompt_sha` 刷新为 `ec20f0a6…`，`code_sha` 保留旧全量证据指针（见新 Note Verification）。 |
| S5 构建/类型/测试/verify/走查与卡内收口 | 已完成 | `pnpm check` 通过：235 文件 / 1955 例、17/17 门禁；URL walk 通过；`walk:dirty` 通过；live 3 例×3 通过并刷新 `prompt_sha`；owner 已验收并归档。 |

## 仍未取

- Workspace 身份固化（`cabinet.yaml` 持久化 Workspace ID，Host 按 ID 解析）与同目录多 Workspace 的受控复现。
- 文件权限统一显式 0600（在 022/077 两种 umask 下验证；当前默认 0700 home 是缓解）。
- remote-host 交付物动作的 `available`/`pending` 一致性。
- `workspace/session-stop` 对运行中派单/专事永久删除的释放。
- 已登录账号 hero 问候、power-user 下 team 默认、`progress-updates` 是否继承、代码文件新 `ui-code-viewer`。

## 关闭条件

验收标准全部满足，S1–S5 有可复核证据，owner 验收通过；完成后把本卡改为 `已结` 并迁入 `_archive/settled_issues/`，同时更新研究题/索引。第二波未取项不阻塞本卡关闭，但必须保留触发条件。

# Agent Note: 默认 Cabinet 与 power-user 的 0.4 边界

Status: implemented

## Problem

DSH 0.4 把会话全文搜索、会话日志上传、共享辅助模型选择和原生 Workspace 编辑带进了默认 Web 组合。本仓为了保持桌面幕僚台的安静、隐私优先与行动看板中心，已经在默认界面替换/隐藏了部分原生入口；但“界面隐藏”并不自动等于“后台服务关闭”或“设置文案仍然成立”。

这留下三类结构性错位：后台索引为不可达 UI 继续建缓存；用户看不到的会话日志通道仍随官方 API 请求默认开启；设置页展示一个已被 D1 固定、实际不影响会话标题的共享辅助模型控制。另一个方向的问题是，0.4 原生 Workspace 的编辑/多文件夹/内容搜索会与 D3 多文件夹写根和本仓按路径取 Workspace 的旧假设冲突。需要把“默认 Cabinet 采用什么、power-user 采用什么”定成产品边界，而不是在每次升级后逐条补 BUG。

## Decision

默认 Cabinet 继续做“安静、隐私优先、行动看板中心”的产品；原生 Workspace、插件管理、任务级辅助模型等高级能力只作为显式 power-user/高级配置存在。四条边界如下：

1. **默认关闭 `session-search-sqlite`。** 默认 Cabinet 用 Action Board 替换原生 `WorkspaceBrowser`，当前 active 组合里没有实际 UI 消费者；`session_recall` 仍走受控 `sessionQuery`。只有重新引入真实消费者（例如决定采用原生 Workspace 内容搜索）时，才恢复该索引；不能只恢复后台服务。
2. **默认关闭 `session-log-deepseek`，并作为隐私红线。** 它随符合条件的官方 API 请求发送 `dsh_session_log` 会话日志后缀，独立于产品遥测，`DSH_TELEMETRY_DISABLED` 不关闭它。默认 Cabinet 不静默上传；`ui-settings-session-log` 与 `session-log-download` 保持隐藏，power-user overlay 不恢复它们。显式 profile patch 是唯一 opt-in 路径。
3. **D1 保持 `primary`，默认隐藏共享辅助模型区。** `auxiliary-model-session-title` 继续固定为 `model: primary`，不改变 0.3 的提供方/计费边界；默认设置页只隐藏共享辅助模型选择器（不隐藏任务级插件页），任务级模型控制只留给 power-user/高级配置。这样用户不会改一个不影响会话标题的“默认辅助模型”。
4. **默认不采用 0.4 原生 Workspace 的编辑/多文件夹/内容搜索。** Action Board 继续作为默认侧栏，`session-environment` 保持关闭。power-user 模式若暴露原生 Workspace 编辑，必须先固化 Workspace ID（`cabinet.yaml` 持久化 ID，Host 按 ID 解析），并重新评估 D3 的多文件夹授权边界；不能把身份/权限问题顺手带进高级模式。

## Alternatives considered

- **保留 `session-search-sqlite` 以备将来原生 Workspace 搜索。** 否决：为一个当前不可达的 UI 持续建索引，会让默认用户承担磁盘、CPU 和额外敏感副本；将来需要时再连同真实消费者一起恢复，成本更低。
- **保留 `session-log-deepseek`，但恢复一个可见开关。** 否决为默认：隐藏开关不是同意，而把独立于产品遥测的外发通道继续默认开启，与隐私优先的产品姿态不一致。需要上游能力的人可以显式 profile patch opt-in。
- **把 D1 改成 `auxiliary`，让共享辅助模型选择器真正控制标题。** 否决：这会改变 0.3 的主路由与计费边界，而且仍然缺少按任务覆盖的完整界面；先保持 D1，默认隐藏误导性控制，等产品真要开放任务级模型控制时再做完整设计。
- **现在恢复原生 Workspace 编辑/多文件夹/内容搜索。** 否决：这不是“加一个入口”，而是把侧栏导航、Workspace 身份、D3 写根和席位授权一起重做；属于产品转向，不是 0.4 升级的首轮修补。
- **让 power-user overlay 恢复 Session Log 开关/下载命令。** 否决：底层插件已关闭，恢复开关只会产生一个不生效的控制；隐私红线也不能被开发者 overlay 静默绕过。

## Consequences

- 默认 Cabinet 不再提供原生 Workspace 内容搜索与官方 API 会话日志上传；需要这些能力的 profile 必须显式 opt-in，并承担相应的隐私/兼容性责任。
- `session-search-sqlite` 关闭后，原生 `session/searchStream` 端点仍在但无默认 UI 消费者；未来重新启用必须同时恢复消费者与测试。
- 共享辅助模型区的隐藏规则依赖 Models 页根 `div` 同时拥有 provider `ul` 与共享 `section[aria-busy][aria-label]`，并用 `data-plugin-models` 区分共享页/任务页；它刻意不匹配嵌套在 `section` 内的 Remote connection QR 卡，也不匹配 `data-plan-review-key` 的 plan review 卡。上游若改这段 DOM，走查的“模型设置页仍可用、共享辅助模型区存在但不可见、远程连接分区仍可见”检查必须同步更新。
- `session-log-deepseek` 进入 `CORE_SECURITY_REDLINE_OVERRIDE_IDS` 后，power-user overlay 不能恢复它；显式 profile patch 仍可 opt-in，这会在升级 Note/合同中保持可见。
- 0.4 原生 Workspace 新 UI 继续不可达；若将来产品转向 workspace-centric，必须先做 Workspace ID 固化与 D3 多文件夹授权设计，而不是直接打开 `WorkspaceBrowser`。
- 第二波（文件权限统一 0600、remote-host、`workspace/session-stop`、账号态问候、team 默认、`progress-updates`）不随本决定自动落地；各自保留触发条件。

## Verification

- `pnpm verify`：16 gates + wiring = 17 checks 通过（包含覆盖台账、红线集合、闭集与文档链接）。
- `pnpm check`：235 文件 / 1955 例全过（含 checks/spec/e2e/live 车道），16 gates + wiring = 17 checks 通过。
- `tests/host/cabinet-composition.spec.ts`：默认组合关闭 `session-search-sqlite`/`session-log-deepseek`、power-user overlay 不恢复 Session Log、D1 仍为 `primary`。
- `tests/client/ui-risk-and-concurrency-invariants.spec.ts`：Routines 与 ProgressView 的承诺待办首次读取都显示加载态，不先显示空态。
- `probes/cdp/webui-ux-walk.ts`：斜杠菜单必须至少有一项；设置 → 模型页保留提供商设置且共享辅助模型区存在但不可见；远程连接分区仍可见；`walk:dirty` 到期承诺等待真实行出现。
- fresh-context 4-shot 复核抓出并修复：全局 `aria-busy` 选择器会误伤远程连接 QR 与 plan-review 卡；ProgressView 仍有承诺假空；power-user overlay 对 Session Log 两行缺少负向断言；归档研究 README 相对链接少一级；辅助模型走查在节点缺失时可能空断言通过。最终改动已把选择器限定到 Models 页根、补齐 ProgressView 加载态/overlay 负断言/归档链接/存在性断言，并由定向测试与 URL/dirty walk 复验。
- live 抽样：`pnpm eval -- --mode live --case lobby-no-direct-cabinet-ask,sealed-must-call-cabinet-calc,routine-slash-run-dispatch --repeat 3 --allow-stale-pins` 通过（3 case / 9 trial，pass@1=1.000，pass^3=1.000，firstAttempt=0.667，Mb=0，minefields=0；routine 首轮 0/3、最终 3/3）。该 3-case 报告记录的 `prompt_sha` 为 `507b695f…`；`checks/eval/suite.yaml` 的 `prompt_sha` 仍保留 `ec20f0a6…` 的既有全量证据指针，未把抽样写成全量认证；`code_sha` 仍指向既有全量证据。
- 隔离 `pnpm walk`（URL 模式）与 `pnpm walk:dirty` 本轮修复后各通过一次：URL walk 的 `v55-settings-models-aux-hidden` 报 `auxVisible=false, providerVisible=true`；dirty walk 的 `overdue-restate-and-undo-disk-roundtrip` 为 `ok=true`。历史 flaky 记录仍在审计报告中，不把单次绿当作稳定性结论。

## Related

- [升级 DSH 0.4.0-rc.2 架构边界、测试基线与分发版本 0.6.0](2027-01-01-dsh-040-migration-and-boundaries.md)
- [产品契约与 Vendor Override 台账](../../../docs/contracts/product.md)
- [安全与隔离契约](../../../docs/contracts/security.md)
- [平行 UI 壳与双聊天抽屉否决](../../rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md)

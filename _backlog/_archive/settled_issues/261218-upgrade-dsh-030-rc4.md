---
status: 已结
opened: 2026-12-18
---

# 推敲：把 `vendor/dsh` 从 `dsh-v0.3.0-rc.2` 升到 `dsh-v0.3.0-rc.4`

> 立卡：2026-12-18 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 授权：用户本轮点名（2026-12-18 对话：「这个repo里, vendor/dsh 这里需要升级到 0.3.0rc4, 你研究一下如何安全升级起来」） ｜ 审查：agent — `pnpm check` 116 文件 890/890 + 17/17 门禁、`pnpm e2e` 12/12、`pnpm check:ci` 全绿（walk:dirty、pack-parity、release-smoke、upgrade-smoke）、`_dist` 干净重导出、`vendor/dsh` 零手工改动 ｜ 结案：2026-12-18

**问题与期望结果：** `vendor/dsh` 现钉在 `dsh-v0.3.0-rc.2`；用户要求升到 `dsh-v0.3.0-rc.4`。必须走唯一合法通道（`pnpm sync-dsh -- --tag dsh-v0.3.0-rc.4 --confirm-human-sync`）升 pin，并让 typecheck / build / 全量测试 / 门禁与 e2e 在新 pin 上全绿；`vendor/dsh` 仍为只读 detached tag。

**当前情况：** 升级已落地并收口：`vendor/dsh` 钉 `dsh-v0.3.0-rc.4`（`22a53e17f6b4c38096bfa655da76c46f2f9887b3`），`engines.dsh=">=0.3.0-rc.4 <0.4.0-0"`、分发包版本仍 `0.4.0`；`pnpm sync-dsh` 的 typecheck 通过后写入 `release-verification.json` 的 `0.3.0-rc.4: verified`。无源码改动需求（typecheck 零漂移），`pnpm check` 116 文件 890/890 + 17/17 门禁、`pnpm e2e` 12/12、`pnpm check:ci` 全绿、`_dist` 干净重导出。上游 delta 与 trigger 复核结论见下。

**未决问题：** 无。

**下一步：** 已结案归档；后续新问题另立卡，不复活本卡。

## 已知与未决

### 上游 rc.2 → rc.4 delta（一手：scratch clone 对比 tag）

- **rc.3 release note**：Computer Use（CUA）默认启用并改引导/提醒；修 Chat 模式启用插件时带入非预期工具；修 macOS CUA 截图选中虚拟指针、Windows CUA 按键释放与 UWP 窗口等。
- **rc.4 release note**：Bash 工具执行时支持省略 `description` 直接运行命令。
- **新增升级指南**（`docs/upgrade-guide/v0.3.0-rc.2/`，rc.4 才出现）：`chat-tools`（内置 chat 预设只留 `web_search`/`web_fetch`，加 `working-directory-context` 且 `required:false`，省略工作目录行）、`computer-use-skill`（`offerSkill` 默认改 true，可覆盖同名 skill）、`cua-default-enabled`（`ui-cua.enabled` 默认改 true）。
- **CUA**：`cua/src/config.ts` 的 `enabled` 默认 false→true、`offerSkill` false→true、新增 `approvalTimeoutMs`；新增 `first-use.ts`、FirstUseNotice 等。本仓 `cabinet-core.patch.yml` 已 `disabled: true` 整行关闭 `cua-runtime` 与 `ui-cua`，红线不变。
- **user-questions**：`ask` 新增可选 `timeoutMs`（阻塞问题 deadline）；`AskUserQuestionRequestEvent` 变为 `wait` / `timeout` 联合类型；新增 `QuestionTimeoutId` / `QuestionTimeoutEvent`、`watchTimeout` / `holdTimeout` Remote；新增 `question-deadline.ts`；client `QuestionCardSnapshot.autoReject`。本仓无生产代码消费该请求事件（仅 `checks/eval/lib/harness-adapter.ts` 的 `user-questions/request` 监听读 `request.questions`，仍兼容）。
- **tool-bash**：`description` 由必填参数改为执行时可省（模型 schema 仍要求），改的是 terminal card 模型识别，不影响本仓组合。
- **working-directory-context**：新增可选 `Config.required`（默认 true），`apply(ctx, config?)`；**tool-registry-native**：新增可选 `Config.allow`（默认不限）；两者均向后兼容。
- **chat 预设**：`web-app` / `sdk-preset` 的 `presets/chat.patch.yml` 加 `optional-working-directory-context` 与 `tool-registry-native allow:[web_search, web_fetch]`。本仓不改 `preset-chat` 的配置（未纳入 cabinet 三档），升级后仍按上游默认。
- **不命中面**：无默认组合行变化、无删包/新增依赖；`ui-approval` 仅加 `rejectCountdown` 可选字段与文案；`ui-tool` 终端卡片模型适配；`liveshare` 加两条 owner-only endpoint；slot/api catalog 增 CUA/`QuestionTimeout` 项；`tsconfig.*` 与 lockfile 随版本更新。

### 历史 ADR 与否决边界核对

- 已查 `docs/README.md` → `docs/contracts/{product,presets,security,data-model}.md`、`notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md`、`notes/rejected/` 与 `_backlog/triggers.md`：现行合同锁定 `engines.dsh: ">=0.3.0-rc.2 <0.4.0-0"`、分发包 `0.4.0`；0.3.0 迁移 Note 的「断代不双版本兼容」「CUA 保持关闭」「vendor 只读」等裁决对本轮继续成立；无否决本轮升级的现行边界。
- **同线先例**：`3de93e5` 将 0.2.1-rc.2 → rc.5 时只把 `engines.dsh` 下界收紧到 `>=0.2.1-rc.5`，未改分发包版本；`7f6252b`/`4e144df` 跨 minor 才换包版本。
- **硬边界不变**：绝不碰 `vendor/dsh`（仅 `pnpm sync-dsh -- --confirm-human-sync`）；`engines.dsh` 不写 `workspace:`；`src/core` 零 `@deepseek-ai/*`；不引入第三方重包。

### 已拍板（用户授权本轮自主推进）

1. 本轮目标 pin：`dsh-v0.3.0-rc.4`（唯一合法入口 `pnpm sync-dsh -- --tag dsh-v0.3.0-rc.4 --confirm-human-sync`）。
2. 同线 RC 升级：分发包版本维持 `0.4.0`，`engines.dsh` 下界收紧到 `>=0.3.0-rc.4 <0.4.0-0`，并同步文档/README。
3. 现有 [0.3.0 迁移 Note](../../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md) 拥有本决定：就地更新 pin/engines 事实，不新开 Note（去向 `none`）。
4. CUA 红线不变：`cua-runtime` / `ui-cua` 维持 `disabled: true`，不随 rc.3 默认启用放开。

## 方案与取舍

1. **升 pin 只走唯一合法通道**：`pnpm sync-dsh -- --tag dsh-v0.3.0-rc.4 --confirm-human-sync`（fetch → checkout detached → 写 `vendor/UPSTREAM.md` → 对齐 pnpm → install → typecheck → 通过才写 `release-verification.json`）。不手改 submodule，不 `git read-tree`。
2. **同线 RC 升级不换分发包版本**：`engines.dsh` 收紧下界到 rc.4（沿用 `3de93e5` 先例），包 `version` 仍 `0.4.0`；旧宿主 rc.2/rc.3 由 `engines.dsh` 拒绝安装，不破坏 profile。
3. **按新增指南核对而非照抄**：本仓禁用 CUA 两行（不迁移 `offerSkill`/`enabled`）；`preset-chat` 不属于 cabinet 三档，不动其配置；`working-directory-context` / `tool-registry-native` 新字段可选，本仓无需新增配置。
4. **不做的清单**：不双版本兼容 rc.2；不改 `vendor/dsh` 任何文件；不为 CUA 新功能开门；不刷新任何未经人工过目的金样。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---|---|---|---|---|---|---|
| 1 | pin 升到 `dsh-v0.3.0-rc.4` | 编排 | `pnpm sync-dsh -- --tag dsh-v0.3.0-rc.4 --confirm-human-sync` | `vendor/UPSTREAM.md` 三行与 `git -C vendor/dsh describe` 一致；Gate 5 绿；submodule detached 且工作树洁净 | 无 `--confirm-human-sync` 时脚本拒绝；vendor 有改动时拒绝 | `tools/maintenance/sync-dsh.ts`；`pnpm verify` Gate 5 |
| 2 | `engines.dsh` 收紧到 `>=0.3.0-rc.4 <0.4.0-0` 且 pin 满足 | 编排 | 包 `package.json` | `semver.satisfies('0.3.0-rc.4', range)` true 且 `satisfies('0.3.0-rc.3')` false；Gate 6a 绿；文档/README 同步 | 下界留在 rc.2 → 文档口径与 pin 不一致 | `checks/gates/vendor-release.ts`；`tests/checks/v2-gates.test.ts` |
| 3 | 新 pin 下 typecheck 零漂移 | 确定性 | `pnpm typecheck`（5 个 program） | 通过；若上游 API 漂移则在本仓适配层修好 | typecheck 红 → 修复后再往下 | `tools/dev/check-vendor-ready.ts`、`pnpm typecheck` |
| 4 | vendor 产物重建、paths 同步 | 编排 | `pnpm --dir vendor/dsh run build:native-system && ... build:lib`、`pnpm gen-paths` | `bash tools/dev/prepare.sh` / vendor stamp 新鲜；`tsconfig.tsx.json` 与 vendor 一致 | 旧 lib 被测试静默加载 → 假绿 | `tools/dev/vendor-stamp.ts`、Gate 7 |
| 5 | 全量测试与金样仅审慎变化 | 确定性 | `pnpm build && pnpm test` | 全绿；任何金样 diff 逐行人工过目并说明原因；无未经审阅的刷新 | 金样漂移不解释 → 不翻绿 | `tests/**`、`DSH_SNAPSHOT` |
| 6 | 组合红线与闭集不退化 | 编排 | 全仓门禁 | Gate 8 闭集/红线绿：CUA 两行仍 disabled；无新增默认组合行；override 台账无漂移 | rc.3 CUA 默认开启未关 → Gate 8 红 | `tests/host/cabinet-composition.spec.ts`、Gate 8 |
| 7 | 文档/Note/账本同步 | 编排 | README、docs 合同、迁移 Note、`release-verification.json` | rc.2→rc.4 的现行口径一致；Note 就地更新；`release-verification.json` 有 `0.3.0-rc.4: verified`；trigger 复核记录在卡 | 残留旧 range/旧 pin → Gate 6a/文档核对红 | `docs/contracts/product.md`、`docs/architecture.md`、`packages/dsh-smart-assistant/README.md`、Note |
| 8 | 全地板与 e2e 绿 | 编排 | 全仓 | `pnpm check` 全绿、`pnpm e2e` 绿；必要时 `pnpm check:ci` 的发布面 | 任一红 → 不翻 `已结` | `pnpm check` / `pnpm e2e` / `pnpm check:ci` |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S0 静态研究 rc.2→rc.4 delta、升级指南与 trigger 复核 | 已完成 | 见「已知与未决」：725 文件、无组合行/依赖变化；3 篇新指南已读；3 条 trigger 复核结论已记。 |
| S1 建卡与 `pnpm sync-dsh` 升 pin | 已完成 | `pnpm sync-dsh -- --tag dsh-v0.3.0-rc.4 --confirm-human-sync` → `22a53e17f6b4c38096bfa655da76c46f2f9887b3`；首跑 typecheck 因新包 `cua-animations` 缺 lib 被环境缺口拦下（无 release claim），`bash tools/dev/prepare.sh` 后二跑 typecheck 5/5 通过并写 `release-verification.json["0.3.0-rc.4"]="verified"`；`vendor/UPSTREAM.md` 三行一致；Gate 5 绿；提交 `21c8c9e`。 |
| S2 重建 vendor 产物、`pnpm gen-paths`、typecheck | 已完成 | `prepare.sh` 重建 native/lib/web（1791 declared entries）；`pnpm gen-paths` 461 aliases 零 diff；`pnpm typecheck` 5 个 program 全过；无源码适配（rc.3/rc.4 变化均向后兼容且 CUA 行已 disabled）。 |
| S3 版本/文档/Note/账本同步 | 已完成 | `engines.dsh` 收紧到 `>=0.3.0-rc.4 <0.4.0-0`；README/docs/architecture/product/package README/triggers/sync-dsh+compat-matrix 注释同步；0.3.0 迁移 Note 就地更新（pin/engines/rc.4 边界）；`release-verification.json` 加 `0.3.0-rc.4`；`_dist` 干净树重导并提交 `8776009`。 |
| S4 全量门禁 + 测试 + e2e + 收口 | 已完成 | `pnpm check` 116 文件 890/890 + 17/17 门禁；`pnpm e2e` 12/12；`pnpm check:ci` 全绿（prepare/vendor-artifacts/check/setup/cdp:journeys/walk:dirty/pack-parity/release-smoke/upgrade-smoke）；`_dist` provenance 绿；归档。 |

## 关闭条件

验收标准 1–8 全绿；S0–S4 每片有真跑命令与证据；`审查：agent` 已记；`_dist/安装手册.md` 由干净树重导；卡翻 `已结` 并 `git mv` 进 `_archive/settled_issues/`；`vendor/dsh` 零手工改动。

## 去向

`none` — 现有 [升级 DSH 0.3.0 架构边界、测试基线与分发版本 0.4.0](../../../notes/implemented/architecture/2026-12-15-dsh-030-migration-and-boundaries.md) 拥有本决定，就地更新其 pin / engines 事实；不新开 Note。

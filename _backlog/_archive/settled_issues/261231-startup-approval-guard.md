---
status: 已结
opened: 2026-12-31
---

# 推敲：启动路径零授权——禁止用 plugin_manager 巡检，恢复 dev-startup 的模型可见性

> 立卡：2026-12-31 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 审查：agent — 新测试 2/2（负例见红）、`pnpm check:quick` 全绿、`pnpm test:checks` 52 文件 501/501、`pnpm verify` 17/17

**问题与期望结果：** 用户说「重新启动一下这个插件」后，维护会话在 `pnpm start` 之前调用 `plugin_manager list_plugins` 找插件，DSH 对 `plugin_manager` 的每个 action（含只读列举）都先走 danger-full-access 提权，连弹 3 张原生授权卡（本会话 JSONL seq 41/56/63）。启动脚本本身零审批。期望：重启请求只走 `pnpm start`；维护侧只读巡检也走不触发审批的路径（preflight 的 `pluginInventory` 行、`cordis_inspect`、profile 文件）；这条引导在模型可见面上常驻，被改回隐藏时由测试拦住。

**当前情况：**

- 本会话 JSONL 三条 `approval/asked` 全是 `plugin_manager {"action":"list_plugins"}`，reason 为 `escalate sandbox to danger-full-access`；没有 bash / start 审批。
- `.agents/skills/dev-startup/SKILL.md` 在 `1ac81773` 被标 `disable-model-invocation: true`，本会话 available skills 不含它；`AGENTS.md` 也没有入口链。用户说「启动一下这个插件」时模型看不到启动技能。
- `0cc66c11` 曾把「研发与评审先点名可能触发审批的动作并给变通方案」写进 `AGENTS.md` 第 12 条；`bdae696e` 重写时丢了这句。
- DSH 侧 `plugin_manager` 的 danger-full-access 门槛是有意设计（不是本仓可改的 bug）；`vendor/dsh` 只读。

**未决问题：** 无。

**最终情况：** `dev-startup` 回到模型可见技能目录（本会话的技能目录已出现），`AGENTS.md` 命令块与硬规则 12 挂上零审批指针，`run-ops.md` 故障表与 quiet-runtime note 同步；`tests/checks/startup-approval-guidance.test.ts` 2/2（hidden 文本负例见红），`pnpm check:quick`、`pnpm test:checks` 501/501、`pnpm verify` 17/17 全绿。

**下一步：** 已收口。

## 已知与未决

- 已核对 `docs/contracts/product.md` P0、`notes/implemented/feature/2026-12-17-quiet-runtime-no-self-inflicted-approval.md`、`notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md` 与 `.agents/skills/dev-startup/SKILL.md`；无否决项冲突。
- 根因不是启动脚本，也不是插件运行态代码：是维护会话在启动前多用了一个审批门工具，且启动技能被隐藏、入口无指针。
- 历史条款 `0cc66c11` 在 `bdae696e` 的 `AGENTS.md` 重写中被删，说明只靠一句话会再次丢失。

## 方案与取舍

- 不碰 `vendor/dsh`，不改 profile 的权限/沙箱，不做通用自动放行。
- 把启动/巡检的「零自找授权」补回维护侧常驻规则：启动只走 `pnpm start`；不得用 `plugin_manager` 巡检（含 `list_plugins`）；挂载状态看 preflight 的 `pluginInventory` 行、`cordis_inspect` 或 profile manifest。
- 移除 dev-startup 的 `disable-model-invocation`，恢复「启动一下这个插件」→ 技能可被模型加载的指针；`AGENTS.md` 命令表挂上入口。
- 新增可见性回归测试：该技能必须 model-invocable 且写明 `plugin_manager` 的审批陷阱；入口规则必须链接它。
- 更新 owner note（quiet-runtime）与 `docs/guides/run-ops.md` 的故障表。

## 验收标准

1. `dev-startup` 回到模型可见技能目录（frontmatter 不再 `disable-model-invocation`），`AGENTS.md` 有入口。
2. dev-startup 写明：`plugin_manager` 每个 action（含 `list_plugins`）都是 danger-full-access 提权 → 原生授权卡；挂载验证用 preflight 的 `pluginInventory` 行、`cordis_inspect` 或 profile 文件。
3. 回归测试在旧文本（hidden / 缺警告）上见红，新文本转绿。
4. `pnpm verify` 与定向测试绿；不改 vendor、不改 profile 权限。
5. 收口时归档卡并同步索引与 owner note。

## 切片台账

| 切片 | 状态 | 证据 |
|---|---|---|
| S1 立卡与根因证据 | 完成 | 本卡；本会话 JSONL seq 41/56/63 的 `approval/asked` |
| S2 文档/技能/测试落地 | 完成 | `dev-startup` 去 `disable-model-invocation` 并加审批警告；`AGENTS.md` 入口 + 第 12 条；`docs/guides/run-ops.md` 故障表；quiet-runtime note 维护侧段；`tests/checks/startup-approval-guidance.test.ts` |
| S3 验证与收口 | 完成 | 新测试 2/2；`pnpm check:quick` 全绿；`pnpm test:checks` 52 文件 501/501；`pnpm verify` 17/17；本卡归档并同步双索引 |

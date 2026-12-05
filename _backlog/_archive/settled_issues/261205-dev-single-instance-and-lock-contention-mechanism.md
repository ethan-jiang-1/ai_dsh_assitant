---
status: 已结
opened: 2026-12-05
---

# 推敲：修复本仓双实例争抢 `session.lock` 与「当前会话已被占用」现场机制

> 立卡：2026-12-05 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 可关闭：是 ｜ 审查：agent — `pnpm typecheck`、`pnpm test`（427/427）、`pnpm verify`（17/17）、`pnpm start -- --fresh`（实机清理幽灵 `85389` 与旧 `8869`）、`pnpm diagnose --live` 与复用路径 `pnpm start` 全绿
> 授权来源：用户于 2026-12-05 明确批准按本仓研发流程陆续落地本卡与关联通用工具卡。

**问题与期望结果：** 2026-12-05 实测发生用户刚通过 `pnpm start` 打开新标签页「私人主理人（`session-05ca59d4-bda2-4000-a663-0e6a703f732e`）」即弹出 `error.sessionInUse`（「当前会话已被占用…」）且用户消息 0 字节未落盘的事故。需要修复引起该事故的本地启停单实例机制漏洞，并排查本仓产品/适配层对会话锁冲突与多实例残留的防御/提示机制，确保类似「幽灵旧进程暗中持锁导致新 Tab 一说话就报错」不再发生，或发生时能立即被识别与自愈。
**当前情况：** 已完成全部三切片修复与实机闭环验证：
1. [`tools/dev/instance.mjs`](../../../tools/dev/instance.mjs) 复用 [`dev-probe-core.mjs`](../../../tools/dev/dev-probe-core.mjs) 的 `verifyPidIsDshInstance`（`ps` 正常时校验命令行；受限沙箱报 `EPERM` 时回退 `lsof` 句柄/端口校验，不破 `BUG-266` 防误杀），并在 `--record` 补充 `repoRoot`/`pluginName`/`port`，新增 `--stop-home-holders`（仅限当前隔离 `dshHome`，严守 Gate 9）；
2. [`tools/dev/start.sh`](../../../tools/dev/start.sh) 新起实例前先执行 `instance --stop-home-holders`，已实测自动扫出并清理脱离账本的幽灵实例 PID `85389`（port `56997`，1 lock），新实例 `13425`（port `59251`）独占主理人会话 `session-05ca59d4` 无争抢；
3. [`tests/checks/dev-instance-cli.test.mjs`](../../../tests/checks/dev-instance-cli.test.mjs) 已在 `finally` 同步清理测试生成的 `instance-dev-*.json`，并清除了遗留的 46 个过期测试账本文件；
4. 确认 `vendor/dsh` 原生 `session/writer-held` 与 `InputBar.tsx` Toast 机制维持只读不动，前端弹窗可见性已由 `@dsh-dev/tab-diag` 黑匣子经 `role="alert"` 捕获补齐。
**未决问题：** 无。
**下一步：** 结卡归档。

## 已知与未决

- **历史 ADR 与否决边界核对**（三步找法）：
  - 已查 [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)、[`docs/policy.md`](../../../docs/policy.md)、[2026-12-03 runtime 布局 Note](../../../notes/implemented/process/2026-12-03-runtime-layout-and-sweep-governance.md)、[`notes/rejected/`](../../../notes/rejected/AGENTS.md) 与 [`_backlog/triggers.md`](../../triggers.md)。
  - 既定红线：① **`vendor/dsh` 绝对只读**（Gate 5），不能通过修改 `vendor/dsh` 里的 `InputBar.tsx` 或 `ApiSessionAgentController` 来改原生 `error.sessionInUse` 弹窗逻辑；② 严禁绕过双 home 铁律（Gate 9）去探测或杀伤 `~/.dsh`（如用户日常使用的 `:3080` PID `53296`）或其它并行插件仓的进程；③ 保留 `BUG-156`（按 `(profile, home)` 分槽）与 `BUG-266`（严防 PID 复用误杀无关进程）守卫，绝不能因为 `/bin/ps` 失败就退化为「见 `kill(0)` 活着就乱杀」。
- **依赖关系**：建议在 [261205-generic-dev-tab-incident-probe](261205-generic-dev-tab-incident-probe.md) 的通用探测机制落地时同步复用其沙箱安全进程/锁校验实现，再用新工具实地复验本起现场。

## 方案与取舍

1. **机制层修复 A · 沙箱安全单实例判活与同 Home 幽灵清理（`tools/dev/instance.mjs` + `tools/dev/start.sh`）**：
   - `pidAlive(pid, context)` 保留 `BUG-266` 防误杀语义：先 `process.kill(pid, 0)`；调 `ps -p <pid> -o command=` 若成功则按原正则核验；**仅当 `ps` 因沙箱权限（`EPERM`）报错而非 `ESRCH` 时**，回退到等价强校验——验证 `entry.url` 本地 HTTP 可达（或用 `lsof -p <pid>` 确认该进程确实打开了当前 `dshHome` / `vendor/dsh` 路径），两项都不成立才判为非本实例。
   - `start.sh` 在走向新起路径（或复用判定失败）时，除检查当前账本 PID 外，增加对 `<repo>/runtime/harness-home/sessions/**/session.lock` 的 `lsof` 兜底扫描：若发现仍有属于**当前仓库 `dshHome`** 的活进程持锁未退，按实例安全校验后先清理再启动（或明确提示阻塞原因与 PID），防止像 `85389` 那样脱离账本成为长期幽灵。
   - 修复 `tests/checks/dev-instance-cli.test.mjs` 的 `finally` 清理它创建的 `runtime/state/start/instance-dev-*.json`。
2. **机制层修复 B · 本仓适配层对锁冲突的可诊断/可预期性评估**：
   - 评估 `cabinet-roster` / `cabinet-routes.ts`（如 `/api/cabinet.seat-direct`、`/api/cabinet.state`）是否需要只读暴露会话锁/健康状态，或当 dev/产品内检测到当前主理人会话写锁被异源持有时如何在不侵扰正常用户的条件下给出清晰诊断线索（与 `dev-tab-probe` 联动）。
   - 若确认原生 `InputBar.tsx` / `session-controller` 报错缺少持锁线索与服务端 `WARN` 日志是上游共性问题，形成一份明确的上游改进建议（仅作上游反馈记录，绝不改动 `vendor/dsh/`）。
3. **取舍**：
   - 否决「直接把 `pidAlive()` 放宽成只看 `process.kill(pid, 0)`」：会破坏 `BUG-266` 防 PID 复用误杀其它进程的安全边界。
   - 否决「为改弹窗文案去 patch `vendor/dsh`」：违反最高宪章 Gate 5。

## 验收标准

| 行为（Behavior） | 分类 | 前置条件与输入 | 通过/失败信号（Pass/Fail） | 异常/恢复路径（Negative/Recovery） | 证据归属（Evidence Owner） | 人工裁决 |
|---|---|---|---|---|---|---|
| 沙箱受限环境（`/bin/ps` `EPERM`）下单实例判活不失效 | Deterministic logic | 模拟或真实 `/bin/ps` 抛 `EPERM`，进程存活且对应 `entry.url` / `dshHome` 句柄有效 | `instance.mjs --check` 与 `--print-pid` 正确识别为活实例，不再误判为死 | 当 PID 为无关进程（如 `process.pid`）或指向另一 `home`/`profile` 时，`BUG-156`/`BUG-266` 守卫仍拒绝通过（exit 非 0） | `tests/host/dev-instance-registry.spec.ts` + `tests/checks/dev-instance-cli.test.mjs` | 无 |
| `start.sh` 新起实例前不留下同 home 幽灵持锁进程 | Orchestration | 存在一个脱离账本但仍占着隔离 temp home `session.lock` 的 `dsh` 进程，执行启动流程 | 启动前识别并收掉旧持锁进程，新起实例打开主理人会话不再撞 `session/writer-held` | 绝不碰 `~/.dsh` 或非当前 `dshHome` 的进程（Gate 9） | 隔离 temp home 端到端启停验证 + `pnpm verify` | 无 |
| 测试不污染 `runtime/state/start/` | Deterministic logic | 运行 `tests/checks/dev-instance-cli.test.mjs` | 测试前后 `runtime/state/start/` 不新增残留 `instance-dev-*.json` 文件 | 即使断言失败，`finally` 仍清理临时 home 与对应账本文件 | `pnpm test:checks` | 无 |
| 当前现场复现与清场验证 | Orchestration | 使用通用定位工具检查本仓当前现场，清理双实例并重新 `pnpm start` 后在主理人会话发消息 | 定位工具准确报出旧现场（或新现场零锁冲突），主理人会话成功写入并落盘用户消息 | 若人为并行起第二个同 home 实例触发 `writer-held`，定位工具与黑匣子可立即捕获并给出持锁 PID | `dev-tab-probe` / `pnpm diagnose --live` + `pnpm start` | 确认右 Tab 正常对话无弹窗 |

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | 修复 `tools/dev/instance.mjs` 沙箱 `EPERM` 回退校验、`--stop-home-holders` 与账本通用字段 | 已完成 | `tests/host/dev-instance-registry.spec.ts` + `tests/checks/dev-instance-cli.test.mjs` + `tests/checks/dev-tab-probe.test.mjs` 全绿 |
| S2 | 修复 `tools/dev/start.sh` 同 home `session.lock` 幽灵进程清理与 `tests/checks/dev-instance-cli.test.mjs` 残留清理 | 已完成 | 清理 46 个过期测试账本；`pnpm test:checks` 跑完不新增残留账本 |
| S3 | 清理当前双实例现场（`85389`/`8869`），用通用探针验证并跑通 `pnpm check` | 已完成 | `pnpm start -- --fresh` 自动清掉 `8869` 与 `85389`；`pnpm diagnose --live` 确认单实例 `13425` 独占锁且复用 `pnpm start` 3.1s 绿 |

## 关闭条件

- 完成根因修复、锁/提示机制定性及测试验证，清理当前现场遗留双实例并确认 `pnpm start` 正常对话无弹窗后，记 `审查：` 与 `去向：`（按 [`notes/AGENTS.md`](../../notes/AGENTS.md) 判断是否补充负知识或默认 `none`）并归档。

---
topic: e2e-tooling-assessment
intent: 对启动、模拟、留痕、日志、截屏、还原场景六类 E2E 支持做 DSH-First 盘点，判断是否还需工具投资
---

# E2E 支持盘点：DSH 原生够不够，还要不要投资工具

结论先行：**本轮不需要新框架/新门禁/重包投资；原生组合已经够跑出真 Bug。** 唯一值得做的小投资，是把本轮反复手写的「停服务 → 改 disk → 起服务 → 等 URL → 开 CDP」实验室胶水固化成一条薄命令（不是新门禁）。

## 逐项盘点（2026-12-27 实跑）

| 需求 | 本轮实际用的 DSH 原生件 | 够用？ | 结论 / 缺口 |
|---|---|---|---|
| **启动** | `pnpm e2e:ui`（dev 同管线：prepare → setup → preflight；`--port 0` + token；instance 复用）；探针用 `startProbeService`（直接走 vendor built CLI，`--profile dev --patch …`） | 是 | `pnpm e2e:ui` 只认 `runtime/e2e/home`，无法把现有 run home 直接起给别人看。本轮以 `startProbeService(home, patch)` + 写 `url.txt` 的临时脚本解决。可做一个 `probes/cdp/explore-home.ts` 薄封装（启动、打印 URL、停）。 |
| **模拟 / 造态** | `probes/cdp/ux-walk-dirty-seed.ts`（dirty seed）、`webui-frozen-journeys.ts --keep-tmp`（保留整条冻结旅程后的真状态 home：4 个 session + matters + deliverable + receipts）、`createRealCabinetHarness`、client 侧假 store | 够用于主路径 | 直接改 `cabinet/shared/*.json` 后**必须重启服务**（host 内存缓存）；`reconcileActiveMatters` 会把假造 pendingItems 清掉（source=deliverable 会被滤掉，用 `reply` 才留下）。本轮最方便的姿势：`pnpm cdp:journeys --keep-tmp` 拿现成富状态，再停服、改 JSON、重启。 |
| **留痕 / 证据** | `cdp-driver` 的 consoleProblems / exceptions / failedRequests；`webui-shots` DOM 输出；`log` 的 server.log；`pnpm diagnose --cabinet`；session JSONL | 是 | cdp-driver 自动记录 console/exception/network；服务端 stderr 里能看到插件激活失败（`dsh: warning: 2 entries did not activate`）。本轮 BUG-1099 就是 stderr + 404 抓到的。够。 |
| **日志** | `runtime/state/start/server.log`；`startProbeService` 的 `*-service.log`；cabinet-host.log；`dev:probe`（tab-diag）；`diagnose` | 是 | `startProbeService` 的日志在 home 兄弟路径（`<run>-service.log`），便于失败后留证。无缺口。 |
| **截屏** | `webui-shots.ts` 的 PNG + DOM 摘要；`cdp-driver.captureScreenshot()`；`probes/cdp/geometry-invariants.ts` 的视口几何；`walk:dirty` 5 视口 | 是 | 支持 `--size`、`--dom`、`--lang`、`--scheme`、`--eval`。本轮截图全落 `runtime/tmp/scratch/e2e-explore/shots/`。够。 |
| **还原场景** | `--keep-tmp` 保留 run home；`createE2eRunHome`；`pnpm e2e:clean`；`cp -R` home 快照 | 基本够 | **没有一条正式的 snapshot/restore 命令**；本轮用 `runtime/tmp/scratch/e2e-explore/lab.sh`（stop → cp 回 base → e2e:ui）做手工复位，代价约 8–10s/次。建议薄封装：`explore-home snapshot|restore`，只是搬运 + 起停，不新增门。 |

## 其它（不投资）

- **不引入 Playwright/重型 Eval**：`cdp-driver` + 真 Chrome + `webui-frozen-journeys` 已能跑；引 Playwright 会加一整套依赖并重复现有驱动。
- **不引入 LLM/VLM 进 CI**：Story Charter 属低频探索（`docs/testing.md` 已写），本轮全部是 headless CDP + 静态审计，0 LLM。
- **不新增 Gate**：发现一律走 `_backlog/bugs`；`pnpm verify:fast` 17 检查已足够做格式/索引门。
- **不自己造 trace 基建**：session JSONL + `diagnose` + cdp 的 console/requests 已是原始 transcript；本轮无需另建。
- **值得的“减负”**：把「停服改盘 → 起服拿 URL → CDP eval」做成 1 个 50 行薄入口，并让 `url.txt` 永远写 `URL: ` 原样可解析——本轮因 url.txt 带了 `URL: ` 前缀让几次脚本打到 about:blank，属手工胶水的坑。

## 本轮用过的关键现场（不在版本库，可复现）

- `runtime/tmp/scratch/e2e-explore/lab.sh`：`reset` 复位 e2e home 并重起、`snapshot <name>`。
- `runtime/e2e/runs/cdp-journeys-20261226194407-vWNOen`：`--keep-tmp` 留下的富状态 home（含 4 session / 已归档 matter / deliverable / receipts）。
- `runtime/tmp/scratch/e2e-explore/*.ts`：本轮一次性 CDP 探针（`mem6` 复现 BUG-1098；`pending1` 复现 1105；`c2b` 复现 1106；`c3` 复现 1107；`pill1` 复现 1118；fault1/fault2 复现 1099）。

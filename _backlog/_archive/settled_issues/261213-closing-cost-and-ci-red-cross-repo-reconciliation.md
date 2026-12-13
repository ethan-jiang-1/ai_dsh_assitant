---
status: 已结
opened: 2026-12-13
---

# 推敲：收尾成本与 CI 假红对账——外部经验照进本仓

> 立卡：2026-12-13 ｜ 状态：已结 ｜ 毕业：做现在 ｜ 去向：[2026-12-13 CI 环境前置断言、钉位缓存与收尾去重](../../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md) ｜ 类型：Task ｜ 可关闭：是 ｜ 审查：agent — 本地 `pnpm check` 全绿，Ubuntu CI run `49059694994` attempt 1/2 全绿

## 外部结果三要素

- **触发**：人类要求对标外部仓 2026-12-13 六张收尾成本与 CI 假红治理卡，作为 Owner 长期把对、消除影子契约与隐性 Linux/缓存缺陷并落地真收益。
- **用户得到**：`E2E (with-key)` 脱离无密钥每次提交假红；干净环境/缓存命中具备完整 `vendor/dsh` 产物与 `.d.ts` 单源前置断言；CI 缓存按钉位内容寻址且覆盖完整树与跨 workflow 复用；`pnpm typecheck`/`check`/`check:ci` 去除冗余串行税；决定、触发器与负知识固化进 `notes/`、`docs/` 与 `_backlog/triggers.md`。
- **完成条件**：S1–S5 本地机械门禁与测试全绿（Node 24、`vendor/dsh` 零改动），S6（Ubuntu Actions 实跑与两次连续缓存命中数字）留作推送后收口。

**问题与期望结果：** 另一仓（`ai_dsh_bsimulation`）在 2026-12-13 交出六张卡，主题是「研发流程尾巴处理不好」：冻结归档重扫、门禁串行、基线耦合、CI 环境假红、CI 前导重复、pre-push 档位过宽、端口/Windows flake。用户要求对照检查本仓是否有同类问题，有则立项治理，并由 Owner 把长期受益的事做对。

**当前情况：** 已完成对账并转入 `待落地`（授权来源：用户本轮明确授权作为 Owner 长期治理落地）。首轮修复暴露出 5 处必须同轮堵死的 Linux/缓存隐患与影子契约（`vendor-artifacts.ts` 未按 `--host-addon-only` 过滤 `static-musl`、`types` 与多条件导出缺失、`prepare.sh` 与 `launch-mode.ts` 依赖脆弱 `UPSTREAM.md` mtime、`ci.yml` 缓存漏 `vendor/dsh/vendor/*/lib` 且 `e2e.yml` 未共用缓存、`check-vendor-ready.ts` 仍硬编码 2 个文件）以及 3 处可实测落地的收尾成本税（串行 5 进程 `tsc --noEmit`、`pnpm check` 重建两次、`pnpm check:ci` 重跑 `probe:gates`）。

## 切片台账

| 切片 | 范围 | 状态 | 证据 |
|---|---|---|---|
| S1 | [BUG-617](../fixed_bugs/BUG-617-e2e-with-key-workflow-permanently-red.md)：`e2e.yml` 触发面降级为 `schedule` + `workflow_dispatch`，保留 preflight fail-loud 与守卫 | 已落地 | `tests/checks/ci-trigger-surfaces.test.ts`（已过红→绿负控） |
| S2 | [BUG-618](../fixed_bugs/BUG-618-ci-has-no-environment-precondition-assertion.md)：单源环境前置断言硬化（`--host-addon-only`、`types`/多条件 exports/`web-dist`/`deps`/`--stage`）+ `check-vendor-ready.ts` 消影子契约 | 已落地 | `checks/release/vendor-artifacts.ts`（本地 `1456` / Ubuntu `1454` ok）+ `tools/dev/check-vendor-ready.ts` + `tests/checks/vendor-artifacts.test.ts` |
| S3 | [BUG-619](../fixed_bugs/BUG-619-ci-rebuilds-vendor-artifacts-every-run.md)：`vendor-stamp.ts` 内容寻址印记 + `prepare.sh` / `launch-mode.ts` 去 mtime 依赖 + `ci.yml`/`e2e.yml` 完整缓存闭环 | 已落地 | `tools/dev/vendor-stamp.ts` + `prepare.sh` 暖态 `889ms` + `tests/checks/vendor-artifact-cache.test.ts`（`vendor/dsh/vendor/*/lib` 红→绿负控） |
| S4 | 实测收尾成本去税：`checks/verify/typecheck.ts` 并行 `--noEmit` + `check` 去重 `build` + `check:ci` 去重 `probe:gates` | 已落地 | `checks/verify/typecheck.ts`（`17.87s`/`19.11s -> 8.41s`，real `8.825s`）+ `tests/checks/vendor-stamp-and-typecheck.test.ts` |
| S5 | 长期治理收口：`_backlog/triggers.md` 串行门禁触发器、`notes/implemented/process/` 决策 Note、文档/README/卡片实测数字同步 | 已落地 | `_backlog/triggers.md` + `notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md` + `docs/` 同步 |
| S6 | 远端 CI 实证：`e2e.yml` 停止 per-commit 红、Ubuntu `vendor-artifacts` 与两次连续 `ci.yml` 缓存命中降幅实测 | 已落地 | `ecaa663`：`E2E` 0 触发；`CI` run `49059694994` attempt 1（冷跑 `11m16s`，`prepare` `5m17s`，Ubuntu `1454` ok）→ attempt 2（暖缓存命中 `4m53s`，`Restore 1s` + `Prepare 10s`，较基线 `10m58s` 降 `6m05s`） |

## 对账表

| 外部卡 | 外部症状 | 本仓实测 | 判定 |
|---|---|---|---|
| `closing-cost-root-cause` 根因 1 · 冻结归档重扫 | 559 个 archive 目录每次 verify 遍历 4 遍 | `_backlog/_archive` **683 文件**、`notes/archived` 3 文件；`pnpm verify` 全量 **6.2s**（17 门禁），`verify:fast` 6.5s；gate 15/16 只 `readdirSync` 归档目录名取最大 BUG 号（`checks/gates/docs-collab.ts:215-220`），不读正文 | **不成立**（量级差两个数量级；且 gate 内无全文重扫） |
| 根因 2 · 门禁同步串行、零增量 | 29 gate 全 `spawnSync`，`gatesMs === durationMs` | 本仓 16 gate 同样串行（`checks/verify/run-gates.ts:35` 顺序 `for`），但总时长 6.2s，最慢的是 gate 12（`nodeNextTypes` 跑 tsc）与 gate 07（构建新鲜度） | **暂不成立**（串行是事实，成本不是问题；并行化属优化不属治理） |
| 根因 3 · 基线与发布物把摘要当门禁输入 | 259 次改 `artifact-manifest.json`、87 次改基线 | 本仓基线文件改动次数：`unknown-casts.baseline.json` 3 次、`deprecated-suppressions.baseline.json` 1 次、`gates.baseline.json` 1 次、`gate-probes.baseline.json` 1 次 | **不成立**（无 re-cut 仪式，无发布物摘要耦合） |
| 根因 4 · CI 从未把「环境正确性」建模 | 60 run 93% 红，环境缺件伪装成覆盖率 7% | 归档卡 [`261212-ci-red-on-clean-clone`](261212-ci-red-on-clean-clone.md) 已实证同型故障：干净 clone 上 `Cannot find module 'zod'` / `lib/index.js` 被报成 TS2307。**前置断言至今只有两个文件的探测**（`tools/dev/check-vendor-ready.ts`） | **成立** → [BUG-618](../fixed_bugs/BUG-618-ci-has-no-environment-precondition-assertion.md) |
| `ci-vendor-artifact-precheck` · 手写缓存清单漂移 | 缓存命中恢复缺件树 | 本仓**没有产物缓存**，因此不会「恢复出缺件树」，但代价是每次全量重建（见下行） | **变形成立**（不是漂移，是「根本没缓存」） |
| `ci-shared-preamble` · 三个 job 各自重装重构建 | 前导 ~190s × 3 | 本仓单 job，但 `prepare.sh` 每次 run 从零构建 vendor 产物 **4m43s / 10m58s 墙钟 = 43%**；`e2e.yml` 再重复一遍同样的前导 | **成立** → [BUG-619](../fixed_bugs/BUG-619-ci-rebuilds-vendor-artifacts-every-run.md) |
| `ci-shared-preamble` · 无 concurrency / 无缓存 key 漏输入 | 同 sha 重复 run | 两个 workflow **都已有** `concurrency` + `cancel-in-progress: true`（`ci.yml:8-10`、`e2e.yml:14-16`）；但 `setup-node` 的 `cache: pnpm` key 只含**根** lockfile，`vendor/dsh/pnpm-lock.yaml` 不参与 | **部分成立**（并发已对；vendor lockfile 不进 key 是真缺口，随 BUG-619 一起治） |
| `ci-flake-ports-and-windows-path` · `freePort` TOCTOU / pid 取端口 / Windows 归一 | `EADDRINUSE` + 60/60 零信号 canary | 本仓端口一律 `listen(0)`（`tests/checks/dev-tab-probe.test.ts:260` 等）、启动一律 `--port 0`（`tools/dev/start.sh:162`、`checks/release/*.ts`）；**没有 Windows job、没有 canary** | **不成立** |
| `prepush-lane-scope` · 打扫动作触发全矩阵 | full 档 53% 命中 | 本仓 pre-push 固定跑 `pnpm typecheck && pnpm verify:fast`（`tools/maintenance/install-hooks.ts:213-215`），实测 **17.9s + 6.5s ≈ 24s**，且与改动路径无关；补充检查默认只**建议**、需 `CABINET_HOOK_STRICT=1` 才执行 | **不成立**（本仓无档位、无矩阵；固定成本 24s 可接受） |
| （外部未提）· 零信号红 | `windows` job 60/60 红且 `continue-on-error` | 本仓 `E2E (with-key)` **28/28 全红**，失败步骤恒为 preflight（缺 `DEEPSEEK_API_KEY`），`schedule` 每日再红一次；`gh secret list` 为空 | **成立** → [BUG-617](../fixed_bugs/BUG-617-e2e-with-key-workflow-permanently-red.md) |

## 未决问题

1. ~~**BUG-617 的处置方向**~~ — **已拍板（2026-12-13）**：选方案 C（降级为 `schedule` + `workflow_dispatch`，保留 preflight 的 fail-loud）。已落地并归档，见 [BUG-617](../fixed_bugs/BUG-617-e2e-with-key-workflow-permanently-red.md)。
2. ~~**BUG-618 与 BUG-619 的落地顺序**~~ — **已按硬依赖落地**：先 618（自检），再 619（缓存，无 `restore-keys`）。两张卡均经 Ubuntu CI 实测并归档。
3. ~~**门禁串行**要不要立项~~ — **已落地触发器（见 `_backlog/triggers.md`）**：当前 16 gate 约 `6.2s` 不立项，设重启触发器为 `pnpm verify` 墙钟连续 3 次 `>= 30s`。
4. 外部仓的「冻结区出厂」（把 archive 移出工作树）在本仓**不值得做**：683 文件、无全文重扫。

## 下一步

已结案归档：三张缺陷卡（`BUG-617`、`BUG-618`、`BUG-619`）与本收口卡全部完成本地与远端 Ubuntu CI 实证，随 `chore(backlog)` 提交移入 `_backlog/_archive/`。

## 已知与未决

- 历史 ADR 与否决边界核对：已读 `notes/rejected/`（architecture/feature/process/testing 四类共 7 篇）、`_backlog/triggers.md`（5 行）、归档卡 `261212-ci-red-on-clean-clone`。
  - `notes/rejected/testing/2026-11-29-heavy-eval-frameworks-coverage-kpis-and-vlm-pr-gates.md`：否决行覆盖 KPI 与外部 Eval 框架——**与本卡无冲突**（本卡不做覆盖率门禁，只做环境前置断言）。
  - `notes/rejected/testing/2026-12-09-test-lane-split-for-probe-harness.md`：否决为缩短墙钟拆车道，重启条件是「连续 3 次暖跑中位数 ≥50% 且 ≥15s」——**未满足**，故本卡不碰车道拆分。
  - `notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md`：否决全仓逐文档词数门禁——**与本卡无冲突**。
  - `_backlog/triggers.md` 现有 5 行均与本卡主题无重叠。
- `vendor/dsh` 铁律：三条缺陷卡的方案均只改 `.github/workflows/`、`checks/`、`tools/dev/`（本仓自有面），**不动 vendor 树**；BUG-619 的缓存只缓存 `prepare.sh` 产出的产物，不改 vendor 源码。

## 方案与取舍

- **不照搬外部的六卡结构**：外部的 A–F 六张子卡里有四张（冻结区缓存、门禁并发、基线契约、pre-push 档位）在本仓**实测不成立**。照搬会把治理预算花在不存在的问题上。
- **成立的三条各自建缺陷卡，不合并**：根因不同（缺密钥 / 缺断言 / 缺缓存），合并会掩盖「哪一条修好了」的验收。
- **本卡不承载实施**：`change_count: 0`，落地由三张缺陷卡各自走 `排查中 → 修复就绪 → 修复落地 → 已修`。
- **未修的边界**：不碰 `vendor/dsh`、不新增仓根目录（缓存落点若需要，用已 gitignore 的 `runtime/`）。

## 验收标准

- AC1: 外部六张卡逐条有本仓实测结论与代码坐标，成立的落成缺陷卡，不成立的写明不成立的量级依据 — **已达成**（见 §对账表）
- AC2: 三张缺陷卡的证据全部来自实跑命令（`gh run list/view/api`、`pnpm verify`、`git log`、`read`），不含推算 — **已达成**
- AC3: 禁区核对（`notes/rejected/` 7 篇 + `triggers.md` + `vendor` 只读）逐条记录 — **已达成**
- AC4: `pnpm verify:fast` 在本卡与三张缺陷卡入库后仍绿（Gate 15 索引一致） — **已达成**（Node 24.23.0 下 `16 checks passed (1 skipped in --fast)`）

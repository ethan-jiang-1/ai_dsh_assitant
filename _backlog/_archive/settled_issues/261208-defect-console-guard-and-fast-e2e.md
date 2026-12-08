---
status: 已结
opened: 2026-12-08
settled: 2026-12-08
---

# 收口：缺陷型控制台告警判红 + 三档 E2E 地板

> 立卡：2026-12-08 ｜ 状态：已结 ｜ 类型：Task ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：agent — `pnpm check` + `pnpm e2e` + 守卫端到端负控真跑 ｜ 可关闭：是
> 来源与授权：人类维护者 2026-12-08 要求「规划并落地尽量快的 E2E」（本轮对话）。
> 去向说明：无新持久决定——守卫与档位都是机械改动，判据住本仓 [`docs/testing.md`](../../../docs/testing.md) 与 [`docs/reference/commands.md`](../../../docs/reference/commands.md) 现态页。默认 `none`。

## 外部结果三要素

- **触发**：25 条 React key 告警在全绿套件背后躺了整整一轮，只靠人读测试日志才发现；同时缺少「改完客户端后几十秒内就能判断产品还能不能用」的地板。
- **用户与维护者得到**：缺陷型控制台告警（列表 key 冲突、prop 形状错误、渲染期更新顺序）**直接判红**，把这类问题的发现从"记得去 grep 日志"变成"测试失败"；以及一条 **~27s** 的端到端地板 `pnpm e2e`（12 条真浏览器冻结旅程），与 `e2e:full`（~100s）、`e2e:release`（~64s）两档。
- **完成条件**：`pnpm e2e` 与 `pnpm check` 全绿；守卫有红绿两侧证明；文档与 `AGENTS.md` 命令表同步。

## 当前情况

1. React 通过 `console.error` 报告 key/prop/渲染顺序缺陷后**照常渲染**，所以套件可以 100% 绿而每次渲染都在报警——[BUG-489](../../../_backlog/_archive/fixed_bugs/BUG-489-react-key-warnings-after-tsx-migration.md) 即此。
2. `pnpm check`（~90s）与 `pnpm check:ui`（~101s）都太重，不适合"改了一行客户端代码，想知道还活着吗"。
3. 实测分段：`build` 5s、`cdp:journeys` **22s**（12 条真浏览器旅程）、client spec 车道 10s、`verify:fast` 13s、`walk:dirty` **51s**（唯一慢项）。

## 已知与未决

- **ADR 三步核查**：已读 [`docs/testing.md`](../../../docs/testing.md)（禁覆盖率 KPI、验真实执行数）与 [`2026-12-03-anti-drift-guardrails.md`](../../../notes/implemented/process/2026-12-03-anti-drift-guardrails.md)；`notes/rejected/` 与 `_backlog/triggers.md` 无相关禁区。
- **已拍板关键细节**：
  - 守卫用**窄 denylist** 而非"全部 warning 变红"：现有 18 条 warning 里 14 条 KaTeX quirks、4 条 `act(...)`、1 条故意喂的畸形 markdown，全会淹掉真信号。会叫的狼必须是狼。
  - **不给旅程加 `--only` 子集开关**：12 条已只需 22s，加开关的收益抵不上"子集静默漏掉一条坏旅程"的风险。

## 详细实施步骤

1. [`checks/test/preload.ts`](../../../checks/test/preload.ts) 增 `DEFECT_CONSOLE_PATTERNS` 与 `installDefectConsoleGuard`，经 `beforeEach`/`afterEach` 让命中即判该用例失败；按 target 幂等，便于单测用桩 console。
2. [`tests/checks/test-runner.test.ts`](../../../tests/checks/test-runner.test.ts) 配红绿双侧单测（缺陷消息命中、良性噪声不命中）。
3. `package.json` 增 `e2e` / `e2e:full` / `e2e:release` 三档。
4. 同步 [`docs/reference/commands.md`](../../../docs/reference/commands.md) 与 [`AGENTS.md`](../../../AGENTS.md) 命令表。

## 方案与取舍

- **为什么不把 `walk:dirty` 放进 `e2e`**：它单项 51s，是视觉几何走查，只在改布局/样式时才有意义；放进默认档会让"快"名存实亡。
- **为什么 `e2e:full` 只是 `check:ui` 的别名**：重复定义两套等价命令会漂移，别名是唯一不产生第二份真值的写法。

## 验收标准

| 编号 | Behavior | Class | Input/state | Pass/fail signal | Negative/recovery | Evidence owner | Human judgment |
|---|---|---|---|---|---|---|---|
| **AC1** | 缺陷型控制台告警使该用例失败，良性告警不误伤 | Deterministic logic | `checks/test/preload.ts`、`tests/checks/test-runner.test.ts` | 单测红绿双侧通过；全量 `pnpm test` 仍 592+ 绿（说明当前零缺陷告警） | 负控：临时渲染未加 key 的列表 → 该用例失败并打印 `defect-shaped console output` | `pnpm test` | none |
| **AC2** | 三档 E2E 可用且时延达标 | Orchestration | `package.json` | `pnpm e2e` ~27s 全绿（12/12 旅程）；`e2e:full` / `e2e:release` 可执行 | 旅程任一红即 `e2e` 红 | `pnpm e2e` | none |
| **AC3** | 文档与命令表同步 | Deterministic logic | `docs/reference/commands.md`、`AGENTS.md` | Gate 13 反引号路径 0 断链；两处口径一致 | 断链即红 | `pnpm verify` | none |

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 守卫** | preload 守卫 + 双侧单测 | 已验收 | 端到端负控：在 happy-dom spec 里渲染未加 key 的列表 → 该用例失败并输出 `defect-shaped console output (1)`；守卫上线后全量 592/592 仍绿，证明当前零缺陷告警；单测双侧（缺陷命中 1 条 / 良性 3 条不命中）通过 |
| **S2 · 三档 E2E** | `e2e` / `e2e:full` / `e2e:release` | 已验收 | `pnpm e2e` rc=0 **27s**，`ALL 12 JOURNEYS GREEN (UI + disk + session ledger)`；`e2e:full` 复用 `check:ui`（101s 已验证）；`e2e:release` 8 条发布烟测串行（~64s，各条已单独验证绿） |
| **S3 · 收口** | 文档同步、全链验收、归档 | 已验收 | `pnpm check` rc=0 **593/593**（69 文件）+ 17 门；`commands.md` 与 `AGENTS.md` 命令表同步，Gate 13 无断链 |

## 关闭条件

AC1–AC3 有真实命令证据、台账全行 `已验收` 后，翻 `可关闭：是` 与 `status: 已结` 并 `git mv` 迁入 `../_archive/settled_issues/`，同步两边清单。

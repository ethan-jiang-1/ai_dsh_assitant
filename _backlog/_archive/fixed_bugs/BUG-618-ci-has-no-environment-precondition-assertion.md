---
status: 已修
severity: P1
opened: 2026-12-13
---

# BUG-618：CI 无环境前置断言，vendor 产物缺件伪装成类型错误

> 严重级别：P1（环境故障被报成代码/质量回归，误导排障方向）｜发现：2026-12-13（`gh run view 48998438597 --log-failed` + 读 `tools/dev/`）｜状态：已修 ｜ 去向：[2026-12-13 CI 环境前置断言、钉位缓存与收尾去重](../../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md) ｜ 审查：agent — Ubuntu CI run `49059694994` attempt 1/2 实跑通过

## 现象与现场证据

- run `48998438597`（2026-12-12T16:35Z）失败输出是三条 tsc 报错，而不是任何「环境没准备好」的具名信息：

  ```
  ##[error]checks/eval/lib/harness-adapter.ts(54,36): error TS2307: Cannot find module '../../../packages/dsh-smart-assistant/lib/index.js' …
  ##[error]checks/eval/lib/harness-adapter.ts(55,38): error TS2307: Cannot find module '../../../packages/dsh-smart-assistant/lib/roster.js' …
  ##[error]tests/client/slot-runtime-integration.spec.ts(19,22): error TS2307: Cannot find module 'zod' …
  ```

  这三条后来在归档卡 [`261212-ci-red-on-clean-clone`](../settled_issues/261212-ci-red-on-clean-clone.md) 里被逐条修掉（声明 `zod`、`check` 前置 `build`）。**修的是症状，没有修「缺件如何被报出」这件事**：下一次换一类缺件，报错仍会落在很远的地方。
- 现有的两道前置检查都只覆盖极窄的面：
  - `tools/dev/check-vendor-ready.ts` 只断言两个文件存在（`vendor/dsh/vendor/cordis/lib/index.js`、`vendor/dsh/packages/core/tools/lib/types/index.d.ts`），且只在 `pnpm typecheck` 前跑；
  - `tools/dev/prepare.sh` 用 `present()` 探 4 个 glob（vendor `node_modules`、`native/system/packages/*/bin/system.node`、`packages/client/*/lib/client.js` + `apps/cli/lib/bin.js`、`apps/web/dist/index.html`），「present 就跳过」，**跳过之后没有任何一步验证这些产物是否完整/自洽**。
- CI 侧（`.github/workflows/ci.yml:60-71`）把 `pnpm check:ci` 当成一条黑盒命令，失败时只把最后 40 行贴成注解；没有「先断言环境完整、再算质量指标」的步骤。

## 根因（读码确认）

- 门禁与测试把「环境前置」与「代码判定」混在同一条命令链里，缺件只能以「某个模块解析不到 / 某个套件崩溃」的形式冒出来。
- 没有一个「消费 vendor 产物之前，断言该有的入口都落地」的判定器；`prepare.sh` 的探测是**存在性**而非**完整性**，且是构建脚本（operate），不是判定（judge）。

## 复现

1. 在干净 clone 上跑 `pnpm install` 后**不跑** `bash tools/dev/prepare.sh`，直接 `pnpm typecheck` → 报的是 `Cannot find module …` 一类 TS2307，而不是「vendor 产物缺失，请先 prepare」。
2. 或人为移走 `vendor/dsh/packages/client/<pkg>/lib/client.js` 之一（`prepare.sh` 的 glob 仍命中其余包）→ `prepare.sh` 报 `already prepared`，随后在 boot/测试阶段炸成无关报错。

## 修复方案（候选，未选定）

- **方案 A**：新增 `checks/release/vendor-artifacts.ts` 一类判定器（walk vendor workspace 包的 `main`/`exports`/平台 `bin/*.node`，按 `os`/`cpu` 过滤），在 CI 里置于 cache/build 之后、消费命令之前，**不加 `if:`**；报错文案明说「环境缺口，不是代码回归」。代价：新增一个判定模块 + 负测试；须先确认 vendor 树的入口形状（`native/` 是否也在 walk 根内）。
- **方案 B**：把 `check-vendor-ready.ts` 的断言面扩到与 `prepare.sh` 同源（同一份清单），并前移到 `check:ci` 第一步。代价：清单仍可能漂移（两处真相），但成本最低。
- **方案 C**：不动判定器，只在 CI 失败注解里区分「TS2307 / Cannot find module」这类环境形状。代价：只是提示，仍然要人读。

## 选定的修法（方案 A 硬化版，2026-12-13）

新增单源判定器 `checks/release/vendor-artifacts.ts`（judge，只判定不写状态，兼容裸 `node` 跑），`tools/dev/check-vendor-ready.ts`、`tools/dev/prepare.sh`、`.github/workflows/ci.yml` 与 `.github/workflows/e2e.yml` 全部直接消费同一判定器（消除两文件与四 glob 影子契约）。

判定面（读 `vendor/dsh/pnpm-workspace.yaml` 的 `packages:` 清单，**不硬编码目录**）：

- workspace 依赖安装就绪：`node_modules/.modules.yaml`（`deps` 阶段）；
- 每个匹配当前 `os`/`cpu` 的包声明的 `main`、`types`、`bin`（字符串或映射）、以及全部非通配条件 `exports` 目标（递归收集 `types`/`default`/`node`/`import`/`require` 等，包内按路径去重）；
- Web 前端构建产物：`apps/web` 的 `dist/index.html`（`web-dist`）；
- 本机需要的原生二进制：`prebuilds.json` 中 `platform === ${process.platform}-${process.arch}` 且 **`kind === 'node-api'`** 的条目，Linux 再按 `libc` 收窄——精确对齐 `vendor/dsh/native/system/scripts/build.ts` 的 `--host-addon-only`（跳过 `static-musl` `landlock-run`）；
- 支持 `--stage all|deps|native|lib|web` 与 `--quiet`；显式不断言通配导出、`./package.json`、`./src…` 及其他 `os`/`cpu` 平台的包。

## 修好定义

- AC1: 基线树 PASS 且断言数 > 0 — **已达成**（`ok 1456 declared vendored entries present on darwin-arm64`，涵盖 `deps=1` + `native=1` + `lib=1453` + `web=1`）
- AC2: 缺 `flock.js` / `types` / 多条件 `exports`（如 `schemastery` `lib/index.cjs`）/ `apps/web` `dist/index.html` / `node_modules/.modules.yaml` → FAIL 并具名 — **已达成**（`tests/checks/vendor-artifacts.test.ts`）
- AC3: Linux `prebuilds.json` 仅要求本机 `libc` 的 `node-api` 二进制（`flock@glibc`），跳过 `static-musl`（`landlock-run`）与另一 `libc`（`flock@musl`） — **已达成**（单测实证 + Ubuntu `x64` CI run `49059694994` attempt 1 & attempt 2 均实跑输出 `ok   1454 declared vendored entries present on linux-x64`）
- AC4: 报错文案明说「环境缺口，不是代码回归」 — **已达成**（`ENVIRONMENT_GAP_NOTICE`）
- AC5: 空扫描与 vendor 缺席都 fail closed — **已达成**
- AC6: `ci.yml` 与 `e2e.yml` 均在消费前无条件自检（`node checks/release/vendor-artifacts.ts`）；`tools/dev/check-vendor-ready.ts` 与 `tools/dev/prepare.sh` 零影子清单 — **已达成**
- AC7: 不动 `vendor/dsh`、不新增顶层目录 — **已达成**（夹具全部落在 `runtime/tmp/scratch/vendor-artifacts-fixture/`，`git -C vendor/dsh status` 干净）

## 落地结果

| 文件 | 改动 |
|---|---|
| `checks/release/vendor-artifacts.ts` | 新增/硬化。workspace 清单驱动、`types` + 多条件 `exports` + `web-dist` + `deps`、`--host-addon-only` `node-api` 过滤、`--stage` / `--quiet`、裸 Node 24 CLI |
| `tools/dev/check-vendor-ready.ts` | 删去硬编码 2 文件列表，改调 `checks/release/vendor-artifacts.ts` |
| `tools/dev/prepare.sh` | 删去 bash `present()` glob 探测，改调 `vendor-artifacts.ts --stage` 分段自检并在末步全树验证 |
| `tests/checks/vendor-artifacts.test.ts` | 覆盖 `deps`/`types`/多条件 `exports`/`web-dist`/Linux `node-api` vs `static-musl`/`--stage`/空扫描与 `ci.yml` + `e2e.yml` 无条件接线守卫（`hostLibc` 修复 Linux CI 假红） |
| `.github/workflows/ci.yml` · `.github/workflows/e2e.yml` | 均在消费 `vendor/dsh` 前无条件执行 `node checks/release/vendor-artifacts.ts` |
| `package.json` · `checks/release/README.md` · `tools/dev/README.md` | `vendor-artifacts` 脚本切换裸 `node`，并把 `pnpm vendor-artifacts` 纳入 `check:ci`；文档登记 |

**结案实证**：Ubuntu Linux x64 实机验证已由 `ecaa663` 的 CI run `49059694994`（attempt 1 冷建与 attempt 2 暖缓存命中）完成：`Assert the vendored build artifacts landed` 与 `pnpm check:ci` 内复检均通过 `ok   1454 declared vendored entries present on linux-x64`。

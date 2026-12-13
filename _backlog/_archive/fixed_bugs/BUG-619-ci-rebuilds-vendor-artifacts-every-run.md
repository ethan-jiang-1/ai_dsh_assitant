---
status: 已修
severity: P2
opened: 2026-12-13
---

# BUG-619：CI 每次 run 从零重建 vendor 产物，占单次墙钟 43%

> 严重级别：P2（纯成本，无正确性影响；但每次 run 都付）｜发现：2026-12-13（`gh run view 49018896207 --log` 逐段时间戳）｜状态：已修 ｜ 去向：[2026-12-13 CI 环境前置断言、钉位缓存与收尾去重](../../../notes/implemented/process/2026-12-13-ci-environment-precondition-and-pin-addressed-cache.md) ｜ 审查：agent — Ubuntu CI run `49059694994` attempt 1→2 缓存命中实测通过

## 现象与现场证据

绿 run `49018896207`（2026-12-12T19:53:40Z → 20:04:38Z，墙钟 **10m58s**）的阶段时间戳：

| 阶段 | 起 | 止 | 耗时 |
|---|---|---|---|
| checkout + pnpm/node setup + 根 install | 19:53:40 | 19:54:33 | ~53s |
| setup-chrome | 19:55:39 | 19:55:48 | ~9s |
| **`bash tools/dev/prepare.sh`** | 19:55:49 | 20:00:32 | **4m43s** |
| ├ vendor deps install | 19:55:49 | 19:56:01 | ~12s |
| ├ native addon build | 19:56:02 | 19:56:03 | ~1s |
| ├ `build:lib`（host + client） | 19:56:03 | 20:00:24 | **~4m21s** |
| └ web dist（vite build） | 20:00:24 | 20:00:32 | ~8s |
| `pnpm check`（build/typecheck/lint/dup/test/verify） | 20:00:32 | 20:02:36 | 2m04s |
| probe:gates + setup + journeys + walk + 三个 smoke | 20:02:37 | 20:04:33 | 1m56s |

- 日志原文：`▸ native addon: missing — building` / `▸ host/client libs (build:lib): missing or older than vendor/UPSTREAM.md — building` / `▸ web dist (Web UI): missing — building`——**每次 run 三项全缺**，因为 `.github/workflows/ci.yml` 没有任何 vendor 产物缓存（唯一命中的是 `Cache hit for: node-cache-Linux-x64-pnpm-…`，即 `setup-node` 的 pnpm store 缓存）。
- 该 store 缓存的 key 由 `actions/setup-node` 依**根** `pnpm-lock.yaml` 计算；`vendor/dsh` 有自己的 `pnpm-lock.yaml` 与自己的 `pnpm --dir vendor/dsh install`（走同一 store，所以本次 `reused 1426, downloaded 0`），但 vendor lockfile 的变化既不参与 key、也不会让缓存失效。
- `.github/workflows/e2e.yml:41-61` 重复同一套前导（checkout + submodule + install + `prepare.sh` + `pnpm build`），即第二个 workflow 每次再付一遍同样的 4m43s（该 workflow 当前因 BUG-617 永远红，看不到真实成本）。

## 根因（读码确认）

- `tools/dev/prepare.sh` 的设计是「幂等、已在位就跳过」，但 CI 每次都是全新 runner，没有东西让产物「在位」——脚本于是每次都做满全部构建。
- 缺一层 vendor 产物缓存（内容寻址：vendor 钉位 + vendor lockfile + `runner.arch` + Node 版本），也缺「缓存恢复后断言产物完整」这一步（见 [BUG-618](BUG-618-ci-has-no-environment-precondition-assertion.md)）——**在补上 BUG-618 的自检之前，引入产物缓存会把「缺件」变成更难查的偶发故障**。

## 复现

1. `gh run view 49018896207 --log | grep -n "▸"` → 三行 `missing — building`。
2. 对照时间戳算 prepare.sh 区间（19:55:49 → 20:00:32）。
3. 读 `.github/workflows/ci.yml` 全文：除 `setup-node` 的 `cache: pnpm` 外无 `actions/cache`。

## 修复方案（候选，未选定）

- **方案 A**：加 vendor 产物 `actions/cache`，key 含 vendor 钉位 SHA、`vendor/dsh/pnpm-lock.yaml`、`runner.arch`、Node 版本；**不设 `restore-keys`**（旧 key 恢复出缺件树正是要防的）；且必须与 BUG-618 的恢复后自检同一次落地。代价：缓存失效路径与负测试要自己养。
- **方案 B**：不缓存产物，只把 `build:lib` 拆成 host/client 并行，或确认 vendor 侧是否已有更快的增量构建开关。代价：收益上限未知，需先量 vendor 构建内部瓶颈。
- **方案 C**：维持现状，把这 4m43s 当作「干净环境证明」的一部分。代价：每次 push 付 43% 的墙钟，且改一行文档也要付。

## 选定的修法（方案 A 完整闭环版，2026-12-13，BUG-618 已先落地）

在 `.github/workflows/ci.yml` 与 `.github/workflows/e2e.yml` 加一层**按钉位内容寻址**的 vendor 产物缓存，**不设 `restore-keys`**，并用 `runtime/state/vendor-artifacts.stamp.json` 彻底消除对 `vendor/UPSTREAM.md` mtime 的脆依赖：

```yaml
# setup-node pnpm store 缓存：同时追踪根 lockfile 与 vendor lockfile
cache-dependency-path: |
  pnpm-lock.yaml
  vendor/dsh/pnpm-lock.yaml

# vendor 产物缓存（ci.yml 与 e2e.yml 共用同一 key 与 path，无 restore-keys）
key: vendor-build-v1-${{ runner.os }}-${{ runner.arch }}-node24-${{ steps.vendor.outputs.sha }}-${{ hashFiles('vendor/dsh/pnpm-lock.yaml') }}
path: vendor/dsh/vendor/*/lib · packages/*/*/lib · apps/*/lib · apps/web/dist · native/system/packages/*/lib · native/system/packages/*/bin · vendor/dsh/*.tsbuildinfo · runtime/state/vendor-artifacts.stamp.json
```

关键约束（每一条都配独立守卫）：

- **补全 `vendor/dsh/vendor/*/lib` 与印记路径**：`vendor/cordis/lib`、`vendor/cosmokit/lib`、`vendor/schemastery/lib` 等是 `build:lib` 与 `check-vendor-ready.ts` 的必消费产物，遗漏会导致缓存命中后仍缺件；`runtime/state/vendor-artifacts.stamp.json` 随缓存一起恢复，确保 `prepare.sh` 与 `launch-mode.ts` 不因 `actions/checkout` 更新了 `vendor/UPSTREAM.md` mtime 而作废整棵缓存。
- **内容寻址印记替代 mtime 脆弱判断**：`tools/dev/vendor-stamp.ts` 绑定 `vendorSha`、`vendorLockSha256`、`platform`、`arch`、`nodeMajor`；`prepare.sh` 仅在缺少印记时做一次性旧 mtime 迁移兜底，全树 `vendor-artifacts.ts` 通过后才 `--write`；`tools/dev/launch-mode.ts`（`dsh.ts` + `probe-service.ts`）优先信任 `stampSha === headSha`。
- **双 workflow 一致性**：`e2e.yml` 共用同一份 `setup-node` 双 lockfile 缓存与 `vendor-build-v1-*` 缓存 + 无条件 `vendor-artifacts.ts` + 末尾 `vendor/dsh` 只读检查，不再在 `e2e.yml` 上重复 4m43s 构建。
- **无 `restore-keys`**：部分命中会恢复出另一个钉位建出的产物树——那正是 BUG-618 要防的形状。

## 修好定义

- AC1: 缓存 key 含钉位 SHA、vendor lockfile、OS、arch、Node 版本；`setup-node` `cache-dependency-path` 含根与 vendor 两个 lockfile — **已达成**
- AC2: 无 `restore-keys`，且缓存 path 涵盖 `vendor/dsh/vendor/*/lib` 与 `runtime/state/vendor-artifacts.stamp.json` — **已达成**
- AC3: `ci.yml` 与 `e2e.yml` 均遵守 `restore → prepare.sh → 无条件 vendor-artifacts.ts → 消费方` 顺序 — **已达成**
- AC4: 守卫测试覆盖退化负控（缺 `vendor/*/lib` / 缺 stamp / 缺 vendor lockfile / 加 `restore-keys` / key 去 arch / 自检加 `if:`）与 `vendor-stamp` / `launch-mode` 行为 — **已达成**
- AC5: 不动 `vendor/dsh`，`git -C vendor/dsh status --porcelain` 为 0 行 — **已达成**
- AC6: 单次 run 的 `prepare.sh` 墙钟在缓存命中时有实测降幅 — **已达成**：
  - 本地暖态复跑 `prepare.sh` 为 **889ms**；
  - 远端 Ubuntu CI run `49059694994` 实测（`ecaa663`）：
    - Attempt 1（冷跑建缓存）：`Prepare vendor/dsh artifacts` `5m17s`（总作业 `11m16s`，保存 `vendor-build-v1-*` 约 **43 MB / 44,707,119 B**）；
    - Attempt 2（暖缓存命中）：`Restore the vendored build artifacts` **1s**，`Prepare vendor/dsh artifacts` **10s**（`native` / `build:lib` / `build:web` 全跳过并通过 `ok 1454 declared vendored entries present on linux-x64`），`Run the CI floor` `2m58s`（`typecheck: 5 project(s) passed in 12.17s`、`675/675` 用例 + `17` 门禁），总作业 **4m53s**——较基线 run `49018896207`（`prepare.sh` `4m43s`，总墙钟 `10m58s`）净降 **6m05s（-55.5%）**。
- AC7: `pnpm check` 在 Node 24 下全绿 — **已达成**（`v24.23.0` 本地 `676/676` + `17` 门禁全绿；远端 Ubuntu CI run `49059694994` attempt 1/2 均绿）

## 落地结果

| 文件 | 改动 |
|---|---|
| `tools/dev/vendor-stamp.ts` | 新增。在 `runtime/state/vendor-artifacts.stamp.json` 读写/校验 5 维内容寻址印记 |
| `tools/dev/prepare.sh` | 改用 `vendor-artifacts.ts --stage` + `vendor-stamp.ts --check` / `--check-lock`，支持旧树一次性迁移并在全树自检通过后落印记 |
| `tools/dev/launch-mode.ts` · `tools/dev/dsh.ts` · `probes/cdp/probe-service.ts` | 优先比对 `stampSha === headSha`，消除 `actions/checkout` mtime 倒挂触发的源码回落 |
| `.github/workflows/ci.yml` · `.github/workflows/e2e.yml` | 补齐 `setup-node` 双 lockfile `cache-dependency-path`、`vendor/dsh/vendor/*/lib` 与 stamp 缓存路径、`e2e.yml` 缓存复用与末尾只读断言 |
| `tests/checks/vendor-artifact-cache.test.ts` · `tests/checks/vendor-stamp-and-typecheck.test.ts` | 覆盖双 workflow 缓存契约、`vendor-stamp` 解析/比对与 `launch-mode` `stampSha` 单测 |

## 实测补充（2026-12-13 归档前记录）

- **远端收益与缓存体积已实测**：`vendor-build-v1-*` 单条压缩体积约 **43 MB**（`44,707,119 B`，远小于 10 GB 上限），`node-cache`（含双 lockfile store）约 **664 MB**；Attempt 2 恢复耗时仅 **1s**，`Prepare vendor/dsh artifacts` 由基线 `4m43s`（冷建 `5m17s`）降至 **10s**，整次 CI 作业由 `10m58s` 降至 **4m53s**。

# `checks/release/` — 只读发布与安装验收检查

分层定位：
- **CI 必跑门（`.github/workflows/ci.yml`）**：`pack-parity`、`release-smoke`
- **发版验收地板（见 [`docs/testing.md`](../../docs/testing.md)）**：在 CI 门之上加跑 `export-dist`（内含 `handoff-scan`）、`dist-freshness` 与 `install-parity`
- **按需扩展矩阵 / 专题冒烟**：`upgrade-smoke`、`standalone-smoke`、`web-install-smoke`、`install-resilience-smoke`、`bootstrap-guards-smoke`、`pnpm-matrix`、`compat-matrix`

| 文件 | 层级 | 用途 |
|---|---|---|
| `bootstrap-guards-smoke.ts` | 按需专题 | `bootstrap.mjs` 路径穿越、保留名与缺前置拒绝守卫测试 |
| `compat-matrix.ts` | 按需矩阵 | 指定版本 `dsh` CLI 的安装接受/拒绝兼容矩阵测试 |
| `dist-freshness.ts` | 发版地板 / 纯核+CLI | 重算 `_dist` tarball 侧车的 `sourceHash` 与 `sha256`；旧包或随包输入已变即红，无本地 tarball 显式 skip |
| `handoff-core.ts` | 纯核模块 | 交付/迁移扫描与压缩忽略规则纯核 |
| `handoff-scan.ts` | 发版地板（随 `export-dist`） | 对 packed tarball 执行隐私与残留扫描的入口 |
| `install-parity.ts` | 发版地板 | 开发环 tarball 安装快速校验（pack → 干净 web profile → `plugin add` → dump） |
| `install-resilience-smoke.ts` | 按需专题 | 并发安装加锁串行化与损坏包重试恢复测试 |
| `npm-pack-guard.ts` | 包内 `prepack` 硬闸 | 只在 npm 调用且未显式设置 `DSH_ALLOW_NPM_PACK=1` 时拒绝含 `workspace:` 范围的清单；`pack-parity` 是唯一显式 bypass |
| `pack-parity.ts` | CI 必跑门 | `pnpm pack` 与 `npm pack` 产物文件集合、非 manifest 字节与规范化清单一致性校验 |
| `pnpm-matrix.ts` | 按需矩阵 | pnpm 版本下界（10.6+）安装与低版本拒绝矩阵测试 |
| `publish-shape.ts` | 纯核模块 | 发布清单、元数据、locale、README/手册骨架、零幻影 `cabinet-core` 说明符与 sourcemap 校验纯核 |
| `release-smoke.ts` | CI 必跑门 / 发版地板 | 完整发布验收：tarball 装包与自闭性、`engines` 拒绝、headless/web V2 组合、真实 Web 起服与 `/api/cabinet.state` 探活（零 LLM 回合） |
| `standalone-smoke.ts` | 按需专题 | 无 `.git` 提取包独立安装启动与恢复校验 |
| `upgrade-smoke.ts` | 按需专题 | 旧包→新包升级（含淘汰 V1 默认预设自动清理）与卸载边界测试 |
| `vendor-artifacts.ts` | CI 与本地环境前置（`pnpm vendor-artifacts`） | 读 `vendor/dsh/pnpm-workspace.yaml` 枚举 workspace 包，断言 `deps` / `main` / `types` / `bin` / 全部非通配条件 `exports` / `apps/web` `dist` 与本机 `node-api` 二进制全部落地（支持 `--stage`）；缺件具名报「环境缺口，不是代码回归」，空扫描判失败 |
| `web-install-smoke.ts` | 按需专题 | 标准 Web profile 安装、真浏览器 client boot、V2 预设与运行中升级 |

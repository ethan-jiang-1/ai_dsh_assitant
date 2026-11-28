# 全仓命令参考（V2）

| 命令 | 用途 |
|---|---|
| `pnpm start` | 一键准备、构建自证、启动隔离 dev Web 并跑 preflight |
| `pnpm dsh <args>` | 在隔离 `runtime/harness-home` 下运行钉住的 DSH CLI |
| `pnpm gen-paths` | 从 `vendor/dsh` 重新生成运行期 `tsconfig.tsx.json` |
| `pnpm typecheck` | 纯 `--noEmit` 类型检查（`cabinet-core` + `dsh-smart-assistant` + `tests` + `scripts`） |
| `pnpm build` | 双端 `tsdown` 构建（Node ESM+DTS 内联 `cabinet-core` + Browser classic-script IIFE） |
| `pnpm clean` | 清除 `packages/dsh-smart-assistant/lib` |
| `pnpm test` | `pnpm build` + Vitest 全量运行 |
| `pnpm test:spec` | 仅跑 `spec` lane（纯核、客户端与组合单测） |
| `pnpm test:checks` | 仅跑 `checks` lane（16 条门禁负例 + bootstrap/release 纯逻辑） |
| `pnpm verify` | 跑全量 16 条 V2 精兵门禁 |
| `pnpm verify:fast` | 跳过慢速子模块/重建门禁的快速校验 |
| `pnpm check` | 收尾地板：`typecheck` → `test` → `verify` |
| `pnpm preflight <url>` | 对运行中 Web 实例做 token、combo classic-script 与 boot graph 预检 |
| `pnpm export-dist` | `pnpm pack` 导出 `_dist/` tarball、校验和、独立 `bootstrap.mjs` 与《安装手册》 |
| `pnpm release-smoke` | 干净临时 home 打包与 headless/web 安装组合冒烟 |
| `pnpm install-parity` | tarball 形状与干净 web profile 零 patch 组合对等验证 |
| `pnpm upgrade-smoke` | 升级、卸载与 `--cleanup-legacy` 数据边界冒烟 |
| `pnpm standalone-smoke` | 独立目录 `bootstrap.mjs` 起停与搬家修复冒烟 |
| `pnpm bootstrap-guards-smoke` | `bootstrap.mjs` 非法参数、保留 profile 与 pnpm 版本下限守卫冒烟 |
| `pnpm pack-parity` | 验证 `pnpm pack` 与 `npm pack` 产物内容一致 |
| `pnpm sync-dsh -- --tag <tag>` | 升级只读 `vendor/dsh` submodule 钉位并同步簿记 |
| `pnpm sweep` | 巡检/清理 `runtime/tmp/`（加 `--apply` 执行删除） |
| `pnpm repair-vendor` | 修复损坏或缺失的 `vendor/dsh` 本地构建产物 |

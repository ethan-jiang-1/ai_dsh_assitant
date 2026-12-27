# tools/dev/ —— 开发期启动与装配组

> 面：operate ｜ 合同见 [`docs/policy.md`](../../docs/policy.md)
> **双 home 硬边界**：`DSH_HOME` 永远指向 `runtime/harness-home`（显式出口 `ASSISTANT_DSH_HOME`），绝不碰日用 `~/.dsh`（详见 [`docs/guides/bootstrap.md`](../../docs/guides/bootstrap.md)）。测试世界另有专用 `runtime/e2e/`，由 [`e2e-world.ts`](e2e-world.ts) 独占管理，不进入 dev home。

| 条目 | 用途 |
|---|---|
| `env.sh` | shell 环境双 home 兜底与默认 `NODE_COMPILE_CACHE` 注入 |
| `compile-cache.ts` | 项目级 `NODE_COMPILE_CACHE` 统一解析与透传（不预建目录、尊重显式覆写与 `""` 停用） |
| `dsh.ts` | 唯一 CLI 启动器（注入 `runtime/harness-home`、`runtime/tmp/host/`、proxy 与 overlay `--patch`） |
| `start.sh` | `pnpm start` 一键 Web 启动（健康实例复用、产物自证、preflight 交接；`--debug` 挂载 `overlays/debug.overlay.yml`） |
| `prepare.sh` | 构建/补齐 `vendor/dsh` 产物，消费 `vendor-artifacts.ts --stage` 判定阶段完整性并用 `vendor-stamp.ts` 管理钉位内容寻址印记 |
| `vendor-stamp.ts` | 在 `runtime/state/vendor-artifacts.stamp.json` 读写/校验 `vendor/dsh` 钉位、锁文件摘要与平台/Node 内容寻址印记 |
| `check-vendor-ready.ts` | `pnpm typecheck` 前调用单一正本 `checks/release/vendor-artifacts.ts` 校验 `vendor/dsh` 全树就绪 |
| `ready.ts` | `pnpm ready`：只读检查 `vendor/dsh` 产物与本包 `lib/` 是否在盘；缺件立刻失败并打印下一步。不碰 `~/.dsh` |
| `setup.sh` | 在目标 `DSH_HOME` 建立 `dev` / `dev-task` profile、清理淘汰 V1 默认预设并挂载 `--patch` overlay |
| `ensure-build.ts` | 启动前复核包构建新鲜度并按需补 build |
| `home.ts` | 解析隔离 dev home 路径（`runtime/harness-home`） |
| `e2e-world.ts` | 测试世界唯一入口（`runtime/e2e/` 的路径/启动/清理；`pnpm e2e:ui` / `e2e:dsh` / `e2e:clean`，凭据只读 stage、越界 fail-closed） |
| `instance.ts` | `pnpm start` 实例账本（`runtime/state/start/`）、沙箱安全判活、同 home 幽灵锁清理与 `ARTIFACT_ROOTS`（`lib` / `patches` / `packs` / `dev-tab-diag`）失效判据 |
| `dev-probe-core.ts` | 跨 DSH 插件仓通用的活态实例/锁/黑匣子及可选 `DSHInspector.getCordisTree` 树形探测核（无业务耦合） |
| `dev-tab-probe.ts` | 通用活态探测独立 CLI（`pnpm dev:probe`） |
| `dev-probe-adapter.ts` | 本仓可选语义适配钩子（为 `sessionId` 附加席位/专事标签） |
| `dev-tab-diag/` | 跨仓可复用 dev-only 黑匣子插件 `@dsh-dev/tab-diag`（除 UI alert 与 fetch 错误外同步采集 `console.error`/`console.warn` 及 `/api/remote.mux` WS/RPC 故障；仅经 `setup.sh` + `profile-patch-dev.yml` 挂入 Web dev） |
| `launch-mode.ts` | vendor CLI 预编译 vs 源码启动判据（优先比对 `vendor-stamp.ts` 印记，缺印记时回退 mtime） |
| `plugin-link.ts` | plugin symlink / 依赖指纹对比辅助 |
| `tmp.ts` | `runtime/tmp/<用途>` 与 `scratch/<topic>` 仓内临时路径单一入口 |
| `overlays/` | 仅通过 `--patch` 注入的开发期 overlay YAML（`profile-patch-dev.yml`、`debug.overlay.yml`；`dev-task` 直接消费随包唯一正本 `packages/dsh-smart-assistant/headless.patch.yml`） |
| `lib/` | `dev-credentials.ts` 隔离凭证读取、`zstd-frames.ts` 线性 RFC 8878 多帧 zstd 解码器等辅助 |

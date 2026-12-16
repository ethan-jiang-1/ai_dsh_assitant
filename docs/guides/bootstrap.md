# 隔离启动与部署引导（V2）

## 一、双 Home 隔离模型

`pnpm dsh`（[`tools/dev/dsh.ts`](../../tools/dev/dsh.ts)）**永远强制** `DSH_HOME=<repo>/runtime/harness-home`、`DSH_AGENTS_HOME=<DSH_HOME>/agents-home` 与 `TMPDIR=<repo>/runtime/tmp/host/`，**绝不碰日用 `~/.dsh`**。唯一显式覆盖出口为 `ASSISTANT_DSH_HOME`。

测试世界是另一份隔离 home：`<repo>/runtime/e2e/`（`home/` 交互测试、`runs/` 自动化现场）只由 `pnpm e2e:ui` / `pnpm e2e:dsh` / E2E probes 使用，与用户 `pnpm start` 的 dev home 物理分家；`pnpm e2e:clean` 只清测试区。边界与清理见 [`run-ops.md`](run-ops.md) §四。

## 二、首次克隆准备

```sh
git submodule update --init   # 拉起只读 vendor/dsh
pnpm install                  # 安装根 + packages/* 工作区依赖
bash tools/dev/prepare.sh     # 补齐 vendor/dsh 类型声明、native addon、client lib 与 web dist（typecheck 与启动前必跑）
bash tools/dev/setup.sh       # 建 dev (web) + dev-task (headless) profile 并链接本包
```

或直接运行一条命令 `pnpm start`，脚本按序幂等执行上述准备、构建自证、起 Web 与 `preflight`。

## 三、发行部署路径

- **Plugins 页 / CLI（推荐）**：基于 `web` 模板创建 dedicated `assistant` profile（`dsh --profile assistant --from-default-profile web --dump-config`），装入 `pnpm export-dist` 产出的 tarball 后重启 profile；
- **独立安装器（可选）**：使用发布目录里的独立安装器 `bootstrap.mjs`（`pnpm export-dist` 一并导出，不在 tarball 内）；从 V1 升级时自动剥离已退役的 `selectedDefault: assistant`，卸载时用 `--cleanup-legacy` 清理 `assistant` 与 `cabinet-*` 预设选择。

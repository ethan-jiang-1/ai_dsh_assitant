# `vendor/` · 钉住的外部源码（只读）

本目录仅保留一个钉住的上游只读子模块：

| 子项 | 形态 | 我们消费 | 簿记（唯一权威） |
|---|---|---|---|
| `dsh/` | git submodule | 平台源码（tsconfig 解析、运行面事实与预建产物） | [UPSTREAM.md](UPSTREAM.md) |

## 硬规则（最高宪章 · 铁律底线）

- **绝不碰 `vendor/dsh/` 里的任何文件与 git 状态**：`vendor/dsh/` 始终以 detached HEAD 钉死在上游特定发行 tag 上（见 [UPSTREAM.md](UPSTREAM.md)）。任何情况下严禁修改、新增、删除、打补丁改动其中任何 tracked 或 untracked 文件，严禁切出本地分支或私动子模块 `HEAD`；仅 `bash tools/dev/prepare.sh` / `pnpm repair-vendor` 生成的 `.gitignore`d 本地构建产物属于预期环境准备。
- **唯一调整前提与唯一调整手段**：遇到上游缺陷或能力边界只能在本仓适配层绕行或登记 `等人拍板`；**任何对 `vendor/dsh/` 钉位的调整，必须先由人类维护者明确、确定性、显性化提出要求，且唯一允许的手段是执行 `pnpm sync-dsh -- --tag <tag> --confirm-human-sync` 与上游同步**（`sync-dsh` 缺少人类确认或树脏即拒；Gate 5 在 `pnpm verify` 与 `pnpm verify:fast` 中均机械阻断非 detached tag 态与任何改动）。
- 核心 4 支柱零第三方外部底座包，仅钉住上游只读子模块 `vendor/dsh/`。

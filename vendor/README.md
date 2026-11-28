# `vendor/` · 钉住的外部源码（只读）

本目录仅保留一个钉住的上游只读子模块：

| 子项 | 形态 | 我们消费 | 簿记（唯一权威） |
|---|---|---|---|
| `dsh/` | git submodule | 平台源码（tsconfig 解析、运行面事实与预建产物） | [UPSTREAM.md](UPSTREAM.md) |

## 硬规则（铁律底线）

- **绝不碰 `vendor/dsh/` 里的任何文件**：严禁修改、新增、删除或打补丁改动其中任何 tracked 或 untracked 文件，也严禁私动子模块 `HEAD`；仅 `bash tools/dev/prepare.sh` / `pnpm repair-vendor` 生成的 `.gitignore`d 本地构建产物属于预期环境准备。
- 遇到上游缺陷或能力边界只能在本仓适配层绕行或登记反馈；唯一允许推进钉位的途径是经明确批准后执行 `pnpm sync-dsh -- --tag <tag>`（Gate 5 在 `pnpm verify` 与 `pnpm verify:fast` 中均机械阻断）。
- 核心 4 支柱零第三方外部底座包，仅钉住上游只读子模块 `vendor/dsh/`。

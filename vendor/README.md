# `vendor/` · 钉住的外部源码（只读）

本目录仅保留一个钉住的上游只读子模块：

| 子项 | 形态 | 我们消费 | 簿记（唯一权威） |
|---|---|---|---|
| `dsh/` | git submodule | 平台源码（tsconfig 解析、运行面事实与预建产物） | [UPSTREAM.md](UPSTREAM.md) |

## 硬规则

- **永不修改 `vendor/dsh/` 里的任何文件**；升级唯一入口：`pnpm sync-dsh -- --tag <tag>`。
- 核心 4 支柱零第三方外部底座包，仅钉住上游只读子模块 `vendor/dsh/`。

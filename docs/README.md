# `docs/` 文档总路由地图（V2）

> 单向依赖铁律：`docs/`（现态合同）只读自身与 `notes/`，**严禁回链 `_backlog/`**（由 Gate 14 机械强制）。

## 一、主干入口

| 文档 | 拥有什么 |
|---|---|
| [architecture.md](architecture.md) | V2 `Option 5 + 3` 物理分层、组合树、构建与运行面边界 |
| [policy.md](policy.md) | V2 精兵机械门禁清单与 DSH 流程对齐表（每条门禁计数与预算的唯一真源） |
| [testing.md](testing.md) | 测试、Harness 与 Agent 评测宪法（五条铁律、四平面分工、测试车道与最小可信证据地图、插件测试五级台阶与按类型选级、跳过/负控语义、与 DSH 的有意分歧登记） |
| [AGENTS.md](AGENTS.md) | `docs/` 写作规范、目录边界、「一层一个家」表与 slop 清单 |

> **决策理由、备选与负知识不住 `docs/`**：它们只在 [`notes/`](../notes/README.md)（Agent Note）。本目录写「现在是什么」，需要理由时链过去。

## 二、4 份薄合同（`contracts/`）

| 合同 | 权威边界 |
|---|---|
| [contracts/product.md](contracts/product.md) | 产品目标（P1–P3 / O1–O6）、Q1–Q3 结构定案与 **vendor override 覆盖台账** |
| [contracts/presets.md](contracts/presets.md) | 三档能力预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与可选外挂边界 |
| [contracts/security.md](contracts/security.md) | 致命三要素拆散、Lite-IFC 同步守卫、5 条 DSH 跨版本护栏与反注入规则 |
| [contracts/data-model.md](contracts/data-model.md) | `<cabinetHome>/` 与 `<deskDir>/` 文件脑布局、`cabinet.yaml` 名册、安全克隆与 6 步轮转协议 |

## 三、指南与参考（`guides/` · `reference/`）

| 文档 | 内容 |
|---|---|
| [guides/bootstrap.md](guides/bootstrap.md) | 双 home 隔离模型、首次克隆准备与干净部署路径 |
| [guides/dev-loop.md](guides/dev-loop.md) | 日常构建（双端 `tsdown` + `--noEmit`）、dev overlay 与入库边界 |
| [guides/run-ops.md](guides/run-ops.md) | 日常运行排障与释放实例说明 |
| [reference/commands.md](reference/commands.md) | 全仓 `pnpm` 命令完整参考表 |

# `docs/` 文档总路由地图（V2）

> 单向依赖铁律：`docs/`（现态合同）只读自身与 `notes/`，**严禁回链 `_backlog/`**（由 Gate 14 机械强制）。

## 一、主干入口

| 文档 | 拥有什么 |
|---|---|
| [architecture.md](architecture.md) | V2 `Option 5 + 3` 物理分层、组合树、构建与运行面边界 |
| [policy.md](policy.md) | V2 精兵机械门禁清单与 DSH 流程对齐表（每条门禁计数与预算的唯一真源） |
| [testing.md](testing.md) | 测试、Harness 与 Agent 评测宪法（五条铁律、四平面分工、测试车道与最小可信证据地图、插件测试五级台阶与按类型选级、跳过/负控语义、与 DSH 的有意分歧登记） |
| [AGENTS.md](AGENTS.md) | `docs/` 写作规范、目录边界、「一层一个家」表与 slop 清单 |

> **纯二层 ADR 找法（零 `decisions.md`，三步标准找法）**：决策理由、备选与负知识只在 [`notes/`](../notes/README.md)。改方案或查「为什么」时按三步走：
> 1. **先读受影响域的现行合同 / 主干 / 指南页**——每页原地以短链接直链本域核心 `notes/implemented/` 与全部适用 `notes/rejected/`（免猜关键词）；
> 2. **扫 [`notes/rejected/`](../notes/rejected/AGENTS.md) 与 `_backlog/triggers.md`**——快速核对全局已否决禁区与重启条件；
> 3. **默认范围检索活跃 [`notes/`](../notes/README.md)**——仓根 `.rgignore` 自动排除 `notes/archived/` 与 `_backlog/_archive/`，历史考古再显式指定归档路径。

## 二、5 份薄合同（`contracts/`）

| 合同 | 权威边界 |
|---|---|
| [contracts/product.md](contracts/product.md) | 产品目标（P0–P3 / V5）、Q1–Q3 结构定案与 **vendor override 覆盖台账** |
| [contracts/presets.md](contracts/presets.md) | 三档能力预设（`cabinet-general` / `cabinet-external` / `cabinet-sealed`）与可选外挂边界 |
| [contracts/security.md](contracts/security.md) | 致命三要素拆散、Lite-IFC 同步守卫、5 条 DSH 跨版本护栏与反注入规则 |
| [contracts/data-model.md](contracts/data-model.md) | `<cabinetHome>/` 与 `<deskDir>/` 文件脑布局、`cabinet.yaml` 名册、安全克隆与 6 步轮转协议 |
| [contracts/agent-behavior.md](contracts/agent-behavior.md) | Agent 行为 What：深度分层、反问卷、专事路由、记忆、阅读/计算/核验、安全与能力边界（条款 `AB-n`，被 eval 用例 `clause` 引用） |

## 三、指南与参考（`guides/` · `reference/`）

| 文档 | 内容 |
|---|---|
| [guides/bootstrap.md](guides/bootstrap.md) | 双 home 隔离模型、首次克隆准备与干净部署路径 |
| [guides/customization.md](guides/customization.md) | 幕僚显性化蓝图包（`packs/`）、30 秒增改幕僚、路由契约与 `cabinet:validate` / `inspect` 定制手册 |
| [guides/companion-extension-cookbook.md](guides/companion-extension-cookbook.md) | L0–L4 五阶定制阶梯、`power-user.overlay.yml` 安全边界与伴生 Cordis 插件指北 |
| [guides/dev-loop.md](guides/dev-loop.md) | 日常构建（双端 `tsdown` + `--noEmit`）、dev overlay 与入库边界 |
| [guides/run-ops.md](guides/run-ops.md) | 日常运行排障与释放实例说明 |
| [reference/commands.md](reference/commands.md) | 全仓 `pnpm` 命令完整参考表 |
| [reference/cognitive-procedural-map.md](reference/cognitive-procedural-map.md) | 智能体内容层 × 确定性流程层因果地图（8 个模型可见面与字段消费口径） |
| [reference/customization-atlas.generated.md](reference/customization-atlas.generated.md) | 源码自动派生《定制全景图谱》（工具×三档矩阵、Schema 口径、Patch 拆层、`SlotMap` 与 `--dsw-*` Token） |

## 四、代际标签对照（读文档前先对上）

| 标签 | 指什么 | 正本 |
|---|---|---|
| **V2** | 当前发行纪元：单包目录接缝（`src/core` 纯核 + 极薄 DSH 宿主壳）与声明式席位 | [architecture.md](architecture.md) |
| **V3** | 动态 Lite-IFC、来源分轨活记忆与双防线硬拒（安全面） | [contracts/security.md](contracts/security.md) |
| **V5** | 多事项隔离专事 + DSH 原生隔离子代理 + 桌面驾驶舱 UI | [architecture.md](architecture.md) |
| **V5.5** | Zero-confusion UX：收起开发者/冲突原生面，保留原生 `ui-sidebar` | [contracts/product.md](contracts/product.md) |
| **V6** | 能力成长指令层：`skill`/`knowledge` 提案、宿主遥测与睡眠巩固 | [contracts/data-model.md](contracts/data-model.md) |

> 标签按子系统代际各自演进，不是发行版本号；发行版本只看 `package.json` 的 `version` 与 `engines.dsh`。

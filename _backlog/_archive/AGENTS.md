# AGENTS.md —— `_backlog/_archive/` 归档与三层代谢宪章

> 本文件拥有 `_backlog/_archive/` 的**只读冻结纪律、五子池刻度、禁令、L0/L1/L2 查档与代谢操作规程**；上级入口见 [`../AGENTS.md`](../AGENTS.md) 与 [`../README.md`](../README.md)。
> 子池地图在 [`README.md`](README.md)；架构理由与被否决备选见 [Backlog 归档三层代谢](../../notes/implemented/process/2026-12-13-backlog-archive-metabolism.md)。

## 定位与三层模型（L0 / L1 / L2）

`_backlog/_archive/` 存放已离开活跃区的工单、缺陷与调研快照（**非权威过程记录**；代码、测试与 `docs/`/`notes/` 才是现态权威）。全区按 **L0 / L1 / L2** 三层物理代谢保持工作树有界、日常校验零深历史依赖：

| 层 | 载体 | 职责与边界 |
|---|---|---|
| **L0** | 本目录下在盘子池 | 默认阅读与索引面：只保留热窗与活引用置顶卡；各子池 `README.md` 仅列当前在盘条目 |
| **L1** | [`ledger.json`](ledger.json) | 单一机读冷账本：记录 `watermark.maxPrunedBugId`、已出树区间/slug 与切分 `epochs[].parentSha`（浅克隆可用） |
| **L2** | Git 历史对象库 | 已出树旧卡的原文冷库；不占 `HEAD` 工作树，按需经 `pnpm backlog:history <id>` 从 `parentSha` 精确还原 |

### 五子池分治刻度

| 子池 | 热窗策略 | 活引用置顶 | 是否参与 GC |
|---|---|---|---|
| `fixed_bugs/` | 按 BUG 数字倒序留最新 **60** 张 | 自动保留（如 `_backlog/triggers.md` 引用） | 是 |
| `settled_issues/` | 按文件名倒序留最新 **30** 张 | 自动保留（如 `issues/README.md` 引用） | 是 |
| `research/` | 归档日后 **30** 天内 | 自动保留 | 仅显式传 `--include-research` 时 |
| `suspended_bugs/` · `suspended_issues/` | 全部留盘 | — | **永久豁免** |

## 绝对禁令

1. **严禁手工 `rm` / `git rm` 归档卡或研究目录**：所有出树必须经 `pnpm backlog:gc -- --apply` 执行，以保证 `ledger.json` 水位线、区间与子池 `README.md` 同步更新。
2. **严禁手改、回退或删减 `ledger.json`**：`ledger.json` 只允许由 `backlog:gc` 原子追加 `epoch`；`watermark.maxPrunedBugId` 只增不减。
3. **严禁在 `_backlog/_archive/` 存在未提交改动时跑 GC**：必须先提交归档移动/新增，再运行 `pnpm backlog:gc -- --apply`，确保 `parentSha` 指向已封存全部原文的提交（工具对脏区 fail-closed 拒跑）。
4. **严禁修改冻结卡片正文，严禁将 `notes/` 纳入代谢**：除修复归档位移导致的相对断链外不改动冻结正文；[`notes/`](../../notes/README.md) 与 `notes/archived/` 属持久 ADR 记忆层，永不进入 backlog GC。

## 日常操作：查档与代谢

### 1. 查已出树冷归档（不需手翻 `git log`）

```sh
pnpm backlog:history -- --list                  # 仅读 L1 ledger.json：看 watermark、epoch 与冷研究摘要（浅克隆可用）
pnpm backlog:history BUG-075                    # 优先查 L0 在盘卡；未在盘时按 parentSha 自动还原 L2 原文
pnpm backlog:history <slug> [--file <rel.md>]   # 还原已出树结案卡或研究专题指定材料（可加 --path-only 只看位置）
```

### 2. 触发与执行 GC

当 `pnpm backlog:gc` 提示超过软阈值（总归档 `> 250` 文件或 `fixed_bugs > 120` 张）或阶段收口时执行：

1. 确认 `_backlog/_archive/` 在 Git 工作树中洁净（无未提交的新增/移动/修改）；
2. 先跑 `pnpm backlog:gc`（默认 `--dry-run`），核对出树区间与活引用置顶原因；
3. 执行 `pnpm backlog:gc -- --apply`（若要出树超 30 天的 `research/`，先逐题确认常青结论已晋升至 `docs/` 或 `notes/`，再加 `--include-research`）；
4. 跑 `pnpm verify` 确认 Gate 15 全绿后提交变更。

## 门禁拒绝什么（Gate 15）

`checks/gates/docs-collab.ts` 与 `checks/gates/backlog-ledger.ts` 机械拦截以下违约：

- `ledger.json` 非法 JSON、未登记字段、版本号错误、未归一化区间、跨 `epoch` 重复或 `prunedIds` 与 `epochs` 并集不一致；
- 已出树 BUG / 结案卡 / 研究目录重新出现在磁盘（盘上与 `ledger.json` 互斥）；
- `_backlog/bugs/README.md` 的 `已分配到 BUG-N` / `Next BUG ID` 低于 `max(盘上最大号, ledger.watermark.maxPrunedBugId)`；
- `_backlog/triggers.md` 存在断链，或归档子池 `README.md` 存在指向已不存在弟兄文件的链接。

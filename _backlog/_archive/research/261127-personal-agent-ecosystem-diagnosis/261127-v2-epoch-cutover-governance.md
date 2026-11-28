---
topic: v2-epoch-cutover-governance
intent: 量化盘点当前仓库 13.6 万行中的历史噪声与门禁耦合面，确立路线 B（同仓打 Tag 封存 V1 → 一次性硬清场与门禁瘦身 → 无菌 HEAD 重立 V2 骨架）的资产留拆清单与执行纪律
---

# 仓库治理与消噪定案：路线 B（同仓打 Tag 封存 V1 × 一次性硬切代）

> **定案对齐（2026-11-27）**：本文件与 [261127-option-5-3-cabinet-blueprint.md](261127-option-5-3-cabinet-blueprint.md)、[261127-lightweight-plugins-borrow-catalog.md](261127-lightweight-plugins-borrow-catalog.md) 共同构成研究题 [README.md](README.md)（`status: 已定性`）的三份**最终定案规格**，并已转入大手术总计划卡 [261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)。
> 决策结论：鉴于本仓尚未对外发行、无外部下游分支，**不另起新仓、也不搞新旧并存的渐进改造**；留在当前仓库，借助 Git 坚定执行 **路线 B（同仓硬切代 / Hard Epoch Cutover）**——先打历史锚点 Tag 永久封存 V1，再用一次干净集中的拆迁与门禁瘦身将 HEAD 噪声压至接近归零，随后在无菌工作面上重立 `Option 5 + 3`（V2）骨架。

---

## 一、为什么必须做“一次性物理消噪”？（2026-11-27 全仓只读实测账面）

在 AI 辅助维护的代码仓库里，每个新开的维护会话都会直接读 `AGENTS.md`、`docs/`、`notes/` 并运行 `git grep`。只要 HEAD 里还躺着 V1 围绕 `openviking` 与 `dsh-superagent` 演化出的历史文件与旧门禁，未来每一轮研发都会被迫支付两笔重税：**上下文串味税**（搜出两套相互矛盾的架构概念）与**旧门禁摩擦税**（每删一处旧代码撞红十条旧门禁）。

实测当前仓库规模（不含 `vendor/` 与 `runtime/`，共约 **13.6 万行 / 近 1,000 个跟踪文件**）：

| 仓库表面 | 当前规模 | V1 噪声波及面（`git grep` 实测） | 对 V2 演进的干扰评估 |
|---|---|---|---|
| `packages/dsh-smart-assistant/src/` | 200 文件 / 35,404 行 | 16 文件含 `openviking/viki`，27 文件含 `superagent/tickets/ledger`，5 大文件为自绘定制外壳 | **核心重灾区**：`src/client/`（13,630 行）与 `src/domain/`（12,546 行）混杂旧工单、旧四室、旧外壳 |
| `packages/dsh-smart-assistant/presets/` | 16 文件 / 858 行 | 含 `preset-assistant` 与 `assistant-worker` 旧行及部分旧四室话术 | **高复用价值**：16 项高管专业技能经清洗后保留 |
| `tests/` | 237 文件 / 31,548 行 | 36+ 用例直接绑死 `viki` / `tickets` / `mission-capsule` / `supervision-matrix` | 旧架构测试必须随代码同步物理删除 |
| `checks/`（77 条门禁） | 57 文件 / 10,400 行 | `vendor-release` / `identity-composition` / `home-doc-contract` / `surface` / `notes-governance` / `corpus-links` / `suite-census` 强绑 V1 形状 | **最大隐形治理成本**：不先瘦身门禁，新代码寸步难行 |
| `probes/` + `snapshots/` | 90 文件 / 12,507 行 | 含 `viki-panel-connected`、`personal-home-live` 等旧壳探针与快照期望 | 旧壳探针与旧快照整体清空，仅留通用 CDP/会话探针骨架 |
| `tools/` | 38 文件 / 4,175 行 | 14 文件零星引用 `openviking` / `superagent`（如 `dsh.mjs` / `prepare.sh` / `export-dist.mjs`） | **高复用基建**：保留隔离双 home 启动与发布骨架，清理旧第三方分支 |
| `docs/` | 22 文件 / 2,117 行 | 10 篇含 `openviking`，16 篇含 `superagent/tickets` | V1 现态合同已过时，需重写为 V2 极简现态合同 |
| `notes/` | 139 篇 / 8,550 行（`implemented/` 81 + `archived/` 55 + `rejected/` 3） | 81 篇 `implemented/` 绝大多数是 V1 演进过程记录 | **高串味风险**：Git Tag 已存史，HEAD 只需留浓缩复盘，不应再挂 81 篇旧实施笔记 |
| `_backlog/_archive/` | 291 篇 / 28,562 行 | 109+ 篇历史工单/旧 bug/旧调研全在 HEAD 工作树内 | 占全仓近 21% 行数且是最大 `git grep` 噪声源，应靠 V1 Tag 封存而非滞留 HEAD |

---

## 二、为什么拍定路线 B（同仓硬切代），而不是“渐进共存”或“另开新仓”？

| 方案 | 最终 HEAD 噪声 | 治理工时 | 历史与资产连续性 | 裁决 |
|---|---:|---|---|---|
| **渐进共存改造**（边留旧架构边塞新模块） | 高（长期双轨串味） | 最高（持续内耗数周） | 混乱（新旧门禁互相掣肘） | **否决** |
| **路线 A：另开新仓挑金块搬家** | 0% | 最低（1–2 天） | 割断仓库 URL 与连续 Git 历史 | 备选（输掉） |
| **路线 B：同仓打 Tag 封存 V1 + 一次性硬切代** | **<5%（近零）** | 中等集中结清（一次性解决） | **最佳**：保留同一仓库、`vendor/dsh` submodule 与完整 Git 历史；`archive/v1-pre-cabinet-pivot` Tag 随时可考古 | **最终拍板** |

**路线 B 成功的铁律**：
> 必须把“**打 Tag 封存 → 抢救金块 → 物理清场与门禁瘦身**”当成独立、彻底的前置阶段一次性做完并拿到全绿锚点提交；**绝不允许 V1 的 `tickets`/`viki`/`product-sidebar` 和 V2 的 `cabinet-core`/幕僚骨架在主干里并存运行**。

---

## 三、全仓资产「留 / 迁 / 拆 / 压」精准边界表（实测真实路径）

### 1. 坚决保留并直接复用的真金块（Keep & Salvage）
- **平台与隔离启动底座**：`vendor/dsh/`（`dsh-v0.2.1-rc.5` submodule）、`pnpm-workspace.yaml`、`tools/dev/dsh.mjs`、`tools/dev/prepare.sh`、`tools/dev/setup.sh`、`tools/dev/start.sh`、`tools/dev/instance.mjs`、`tools/dev/tmp.mjs`、`tools/build/gen-paths.mjs`、`tools/maintenance/sync-dsh.mjs`、`tools/maintenance/repair-vendor-artifacts.mjs`、`tools/release/export-dist.mjs`。
- **核心领域王牌（提取迁入纯核 `cabinet-core/`，并剥离 V1 `WorkerPack` 等死引用）**：
  - 确定性交付核验与安全读取：`packages/dsh-smart-assistant/src/domain/delivery/reader.ts`（内联常量脱钩 `executor.ts`）、`packages/dsh-smart-assistant/src/domain/packs/arithmetic-gate.ts`、`packages/dsh-smart-assistant/src/domain/packs/citations.ts`、`packages/dsh-smart-assistant/src/domain/packs/memo-gate.ts`、`packages/dsh-smart-assistant/src/domain/packs/decision-memo.ts`、`packages/dsh-smart-assistant/src/domain/packs/research-synthesis.ts`、`packages/dsh-smart-assistant/src/domain/packs/data-workspace-ops.ts`；
  - 安全边界与原子工具：`packages/dsh-smart-assistant/src/domain/safety/fs.ts`、`packages/dsh-smart-assistant/src/domain/safety/paths.ts`、`packages/dsh-smart-assistant/src/domain/safety/parse.ts`、`packages/dsh-smart-assistant/src/domain/safety/result.ts`；
- **客户端王牌（保留于极薄 DSH 适配层，Phase 1.2 同提交剥离 `supervision`/`roles`/`team-strip` 死依赖并补齐底层被依赖模块与最小过渡入口桩）**：
  - 行号溯源阅读器、安全 Markdown 与底层辅助：`packages/dsh-smart-assistant/src/client/home/source-linked-reader.ts`、`packages/dsh-smart-assistant/src/client/home/reader-model.ts`、`packages/dsh-smart-assistant/src/client/hub/markdown-safe.ts`、`src/client/chrome/runtime.ts`、`src/client/chrome/i18n.ts`（剥离旧四席硬编码）、`src/client/chrome/theme.ts`（`--dsha-*` 亮暗语义 token）与精简后的 `src/client/home/types.ts`（仅留 `V4SourceLinkedReader` 纯展示类型）；并保留 Phase 1 极简合法入口桩 `src/index.ts` 与 `src/client/index.ts` 保证清场后编译即绿；
- **高管专业技能库（清理旧四室/工单话术后保留）**：`packages/dsh-smart-assistant/presets/assistant/skills/` 下高管通用方法论技能（`action-plan` / `decision-routing` / `finance-compliance` / `management-breakdown` / `market-sizing` / `morning-brief` / `project-economics` / `work-delivery` 等，淘汰绑定旧四室工具的旧技能）；
- **核心研发宪法**：根 `AGENTS.md` 的九条硬规则（双 home、探索路由、窄证据、临时文件落 `runtime/tmp/`、生态只借思路不装包等）。

### 2. 一次性物理清除出 HEAD 的 V1 遗留（Cut — 靠 V1 Tag 永久保存）
- 外部错配底座：`vendor/thirdparty/dsh-superagent`、`vendor/thirdparty/openviking`（含 `.gitmodules` 清理、`package.json` 删 `dsh-superagent` / `ov-trial-rt` / `product-smoke` 等死脚本并改 `typecheck` 接入 `cabinet-core`、删 `tsconfig.superagent.json`）；
- 旧工具脚本与发布验包同步清理：`tools/dev/openviking-up.sh`、`tools/dev/overlays/profile-patch-ov.yml`、`tools/experiments/openviking/`、`tools/maintenance/viki-cleanup.mjs`；同步改造 **`checks/release/*`**（适配 `publish-shape.mjs`、`handoff-scan.mjs`、`release-smoke.mjs`，移除旧 `product-smoke.mjs`/`product-native-smoke.mjs`）、`tools/dev/setup.sh` 与 `packages/dsh-smart-assistant/bootstrap.mjs`（自动剥离旧 profile 的 `selectedDefault: assistant`，`--cleanup-legacy` 覆盖 `assistant` 与 `cabinet-{general,external,sealed}`）以及 `tools/dev/overlays/profile-patch-headless.yml`（显式禁用 Web 专有行 `cabinet-roster`）；
- 旧运行时与定制外壳：`packages/dsh-smart-assistant/src/domain/tickets/`、`packages/dsh-smart-assistant/src/domain/viki/`、`packages/dsh-smart-assistant/src/domain/operating/`、`packages/dsh-smart-assistant/src/domain/supervision/`、`packages/dsh-smart-assistant/src/domain/product/`、`packages/dsh-smart-assistant/src/host/ticket-engine/`、`packages/dsh-smart-assistant/src/host/ticket-desk-remote/`、`packages/dsh-smart-assistant/src/host/supervision-remote/`、`packages/dsh-smart-assistant/src/host/operating-ledger/`、`packages/dsh-smart-assistant/src/host/viki/`、`packages/dsh-smart-assistant/src/host/product/`（退役 V1 单目录锁屏门，并同步更新 `packages/dsh-smart-assistant/bootstrap.mjs` 与 `tools/release/export-dist.mjs` 校验行名）、`packages/dsh-smart-assistant/src/agent/ov-shield/`、旧四室 6 工具以及禁用原生 `ui-sidebar` 的自绘外壳（`packages/dsh-smart-assistant/src/client/chrome/product-sidebar.ts`、`packages/dsh-smart-assistant/src/client/home/container.ts`、`packages/dsh-smart-assistant/src/client/chat/ambient-team-chrome.ts`、`packages/dsh-smart-assistant/src/client/chat/outbox-chat-node.ts`、`packages/dsh-smart-assistant/src/client/overlay/mission-capsule.ts`、`packages/dsh-smart-assistant/src/client/product/`）；
- 绑定上述旧模块的旧 `tests/`、旧 `snapshots/`（含 `viki-panel-connected`）与旧 `probes/`（含 `personal-home-live`）。

### 3. 浓缩降噪的历史记忆区（Compress — 留负知识，不留 3.7 万行过程噪音）
- **`notes/`**：V1 的 81 篇 `notes/implemented/` + 55 篇 `notes/archived/` 在打完 `archive/v1-pre-cabinet-pivot` Tag 后**整体退出 HEAD**，只保留并新写 **1 份浓缩的 V1 复盘文档**（落位 `notes/rejected/<2026-11-27-v1-pivot>.md`，~200 行，把 `openviking` + `dsh-superagent` 两大教训及输掉的 Option 1/2/4 浓缩钉死防复犯），并在 `notes/README.md` 标明 V1 全量历史位于 `archive/v1-pre-cabinet-pivot` Tag。
- **`_backlog/_archive/`**：291 篇（28,562 行）V1 历史结案卡在打完 Tag 后**整体退出 HEAD**，在 `_backlog/_archive/README.md` 保留一行 `git show archive/v1-pre-cabinet-pivot:...` 考古入口，彻底净化未来 `git grep`；本轮 261127 研究专题随 V2 重构结案后按正常流程归档。
- **`docs/`**：重写为 V2 极简现态主干（`docs/architecture.md`、`docs/decisions.md` 重开 V2 纪元并把 V1 D1–D37 折为 1 张历史溯源表，以及 4 份薄合同）。

### 4. 门禁系统大瘦身（`checks/` 从 77 条 10,400 行裁回 ~16 条高价值铁门）

| 门禁组 | V2 保留/新建的核心硬门（总代码目标 <2,000 行） |
|---|---|
| **架构边界门（V2 新增核心）** | ① **`cabinet-core` 零 `@deepseek-ai/*` 依赖 + 零席位名硬编码门禁**（静态扫 imports 与 `package.json`，并扫运行时核心代码严禁硬编码示范席位 ID，示范编成仅住 `seeds/default-showcase/`）；② **4 条跨版本护栏 + 防拆会话门禁**（禁调 `agents.roots()`、`agents.resume()`、`settings.register()`、禁写自定义会话 JSONL 事件、检查 v4 `MessageSourceMap` 交叉 `& ContextFormed` 声明）；③ **严禁禁用 `ui-sidebar` 门禁**（防止滑回自造外壳）；④ **三档能力预设物理隔离断言**（全局禁 `tool-working-directory`、`external` 无 `bash`/无 `tool-session-query`/纯同步硬拒读 `<dshHome>/sessions/` 与 `file://`、`sealed` 无 `web`/无浏览器/默认无通用 `bash`、`cabinet_ask` 仅按 `canDispatch: true` 声明挂载、三档 `tool-subagent` 禁选外部预设）。 |
| **宿主与构建一致门** | ⑤ `vendor/dsh` submodule 钉位与干净校验（版本 Tag 门禁仅校 semver 发布 Tag，显式豁免 `archive/*`）；⑥ `tsconfig` / `@deepseek-ai/*` peer 依赖校验（不进 `dependencies`，`typecheck` 改 `--noEmit` 不覆盖 `lib/` 并接入 `cabinet-core`）；⑦ `checks/gates/build-freshness.mjs` 升级为 **Node `tsdown@^0.22.2`（`deps.alwaysBundle` 内联 `cabinet-core`）与 Browser `tsdown` 双端向 `runtime/tmp/` scratch 重建并与 `lib/` 逐字节比对**（淘汰 `tsc -b --dry`）+ classic-script 浏览器安全校验；⑧ YAML 组合解析与 preset/工具名一致性（严禁核心行硬编码非闭包实验包、重复挂目录选择器或将 `office-to-pdf` 写进预设 `plugins:`；校验 Headless `dev-task` 禁用 Web 专有 `cabinet-roster`）。 |
| **安全与隔离门** | ⑨ 双 home 铁律（维护脚本永不继承日用 `~/.dsh`）；⑩ 临时文件只落 `runtime/tmp/`；⑪ commit 安全与无本机绝对路径校验；⑫ 发布包自闭性升级（既扫 `src/` 越界，也扫 `lib/**/*.{js,d.ts}` 严禁残留任何 `cabinet-core` 导入/导出说明符）。 |
| **文档与协作轻量门** | ⑬ 现行 `docs/` 相对链接与反引号路径存在性；⑭ `docs/` 禁回链 `_backlog/`；⑮ `_backlog/` 活跃卡与研究题形状一致；⑯ `notes/` 生命周期与技能 frontmatter/英文校验。 |

---

## 四、落地衔接

本治理定案与架构蓝图、轻插件借力全录已合流至可执行分阶段手术总计划卡：[261127-v2-cabinet-epoch-cutover-plan.md](../../settled_issues/261127-v2-cabinet-epoch-cutover-plan.md)（Q1–Q3 已由用户拍板，下一步先跑 Phase 0 仓内 + 干净 tarball 双轨隔离验真，全绿再立 `notes/proposed/` 正式提案进入 Phase 1）。

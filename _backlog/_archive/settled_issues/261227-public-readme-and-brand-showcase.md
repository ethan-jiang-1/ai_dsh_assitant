---
status: 已结
opened: 2026-12-27
---

# 推敲：对外发布级根部 README、品牌识别统一与开源门面重塑

> 立卡：2026-12-27 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：none ｜ 审查：user — 2026-12-28 视觉与方案认可并指令 commit/tag

**问题与期望结果：** 当前仓根 [README.md](../../../README.md) 实质是仓内维护者的隔离开发便签，与公开对外介绍本 DSH 插件发行版的标准差距较大。期望基于五类外部风格样板确立最适合本仓的格式与内容方案，统一品牌与视觉标识，并把根部 README 及配套开源门面打磨成型。
**当前情况：** 2026-12-28 人类维护者拍板授权：「仅中文版 `README.md`（不设 `README.en.md`），品牌与 Logo 统一、顶层 `assets/` 登记与真实安装口径由 owner 拍板落定并直接实施。」本卡已转为 `待落地` 并进入 S1–S4 执行；对应 research 题已翻为 `已定性`。
**未决问题：** 实施后仍待人类维护者做最终视觉与文案走查，并在授权提交后于干净工作树执行 `pnpm export-dist` 刷新 `_dist/安装手册.md`（见文末「仍未取」）。
**下一步：** 按下方 `## 切片台账` 完成 S1–S4 并通过 `pnpm check`。

## 外部结果三要素

- **触发**：仓库准备以开源 DSH 插件发行版形态对外展示，原根部 `README.md` 停留在维护者内部启动便签阶段，且品牌名与 Logo 已发生分裂。
- **用户得到**：一份纯中文、达到 DSH 生态标杆水准的对外根部 `README.md`（含明暗双态 Hero 横幅、真实脱敏界面截图、6 维差异化对比表、4 席 × 3 档隔离矩阵、可执行安装与上手示例、诚实已知边界、折叠源码开发指南）、统一的「私人幕僚台 / Executive Cabinet」蓝色简约文书徽标 `icon.svg`，以及仓根 MIT `LICENSE`。
- **完成条件**：品牌与视觉标识单一真源、视觉资产单文件 `< 1 MiB` 且 `assets/` 已登记进 `ROOT_DIRECTORY_OWNERS`、`README.md` 9 段骨架完备且零死链、`pnpm check` 全绿，经人类视觉走查并在提交后刷新 `_dist/安装手册.md`（守 Gate 11d）。

## 候选风格库（比选依据）

| 入口 | 定位与特点 |
|---|---|
| [总览与 DSH 共性规范](../research/261227-dsh-plugin-readme-and-brand-showcase/261227-00-overview-and-dsh-conventions.md) | 五类风格横向对比表 + 不挑风格的 DSH 生态 7 条共性底线 + 跨仓 5 分钟选型树 |
| [风格 A：开源桌面产品 / DSH 发行版门面型](../research/261227-dsh-plugin-readme-and-brand-showcase/261227-style-a-distribution-product-landing.md) | `oh-my-dsh` / `cherry-studio` / `lobe-chat` — 宽幅 Hero + 首屏 UI 全景 + 安全专节 + 开发命令后置 |
| [风格 B：DSH 工作台 / 能力增强插件直给型](../research/261227-dsh-plugin-readme-and-brand-showcase/261227-style-b-workbench-plugin-direct.md) | `DSH-better-sidebar` / `dsh-vision-toolkit` / `dsh-bottom-info-bar` / `dsh-market` — 兼容门槛与一行安装前置 + 实拍对比图 |
| [风格 C：概念隐喻 + `Why` 叙事转化漏斗型](../research/261227-dsh-plugin-readme-and-brand-showcase/261227-style-c-concept-metaphor-funnel.md) | `dsh-engram` — 概念头图 + `Why` 对比表 + 流转图 + 带标注截图 + CLI/Agent 双安装 + 诚实局限 |
| [风格 D：轻消费 / 伴生应用痛点故事型](../research/261227-dsh-plugin-readme-and-brand-showcase/261227-style-d-consumer-companion-story.md) | `dsh-pocket` / `dsh-mobile`（*Whaleness*）— 独立品牌名与 Slogan + 痛点开场 + 4 步极简上手 |
| [风格 E：极简硬核工程 / 方法论极客型](../research/261227-dsh-plugin-readme-and-brand-showcase/261227-style-e-minimalist-engineering-harness.md) | `deepseek-harness` / `oh-my-opencode` / `superpowers` / `opencode` — 纯文字/架构图/目录树/矩阵表 |

## 已知与未决

- **历史 ADR 与否决边界核对**：
  - 一层一个家（[docs/AGENTS.md](../../../docs/AGENTS.md)）：仓根 `AGENTS.md` 已承担全仓维护者常驻规则，根部 `README.md` 回归对外产品门面与 `AGENTS.md` 边界更清晰、不重复。
  - 已否决文档字数硬门禁（[2026-11-30-note-existence-number-and-doc-wordcount-gates.md](../../../notes/rejected/process/2026-11-30-note-existence-number-and-doc-wordcount-gates.md)）：后续不给 README 新增字数预算门禁。
  - `vendor/dsh` 绝对只读铁律：可对齐上游预览图与市场索引规范，但绝不改动 `vendor/dsh/`。
  - 已查 [triggers.md](../../triggers.md) 与 [product.md](../../../docs/contracts/product.md)，无冲突或已触发重启项。
- **仓内现有机械门禁约束（改造时必守）**：
  - Gate 11a（[commit-safety.ts](../../../checks/gates/commit-safety.ts)）：入库单文件上限 `1 MiB`，所有截图 / GIF / Banner 需控制体积。
  - Gate 11c（[commit-safety.ts](../../../checks/gates/commit-safety.ts)）：仓根目录是闭集 `ROOT_DIRECTORY_OWNERS`；新增顶层 `assets/` 需同步登记到 `ROOT_DIRECTORY_OWNERS` 与 [AGENTS.md](../../../AGENTS.md)。
  - Gate 13（[docs-collab.ts](../../../checks/gates/docs-collab.ts)）：校验根 `README.md` 及文档相对链接有效性。
  - Gate 14 与 `docShapeProblems`（[docs-collab.ts](../../../checks/gates/docs-collab.ts)、[publish-shape.ts](../../../checks/release/publish-shape.ts)）：包内 [packages/dsh-smart-assistant/README.md](../../../packages/dsh-smart-assistant/README.md) 必须自闭（禁外链包根、禁提 `_backlog/` 或 `notes/`）且保留 7 个契约章节；改动包内文件后须在干净提交上遵循 Gate 11d 刷新 [\_dist/安装手册.md](../../../_dist/安装手册.md)。
- **本仓现状盘点（改造前已实查的 6 个事实）**：
  1. **读者错位**：原根部 `README.md` 通篇是 `Option 5 + 3`、`tsdown`、`.nvmrc`、`Gate 6`、`pnpm check:ci`，无外部用户视角的产品介绍与安装路径。
  2. **命名与 Logo 分裂**：仓名 `ai_dsh_assitant`（少一个 `s`）、包名 `dsh-smart-assistant`、原根 README 标题 `dsh-smart-assistant（V2 · 桌面个人幕僚团）`、客户端 UI `私人幕僚台` / `Executive Cabinet`（[brand-and-home.tsx](../../../packages/dsh-smart-assistant/src/client/board/brand-and-home.tsx)）、插件 locale `私人幕僚台` / `Smart Assistant Cabinet`（[zh.json](../../../packages/dsh-smart-assistant/locale/zh.json) / [en.json](../../../packages/dsh-smart-assistant/locale/en.json)）；且原 [icon.svg](../../../packages/dsh-smart-assistant/icon.svg) 为青底白章鱼，与客户端里的简约文书徽标不一致。
  3. **零视觉资产**：没有统一 Logo/Hero Banner，也没有客厅主场、右栏确定性复算/溯源阅读器、幕僚工作室、记忆双透镜或明暗双态主题的界面图。
  4. **核心差异化被内部术语遮蔽**：「非编程桌面幕僚团（Overlay, not a fork）」「三档物理隔离拆散致命三要素」「多事项并行 + 静默运行不乱弹授权」「本地文件脑 + 30 秒声明式改席位」尚未翻译成访客 30 秒可读的产品表达。
  5. **开源门面标配缺失**：缺仓根 `LICENSE`（原仅包内有 [packages/dsh-smart-assistant/LICENSE](../../../packages/dsh-smart-assistant/LICENSE)）、缺非官方社区声明与 DSH 兼容徽章。
  6. **分发路径尚未公开化**：当前只有本地 `pnpm export-dist` 产出的 `_dist/*.tgz`，尚无公开 npm 包或 GitHub Release 资产供外部用户一行安装；本轮安装口径严格按真实可用的 tarball / 源码打包撰写，不写空头支票。

## 方案与取舍（Owner 定案 · 2026-12-28 已授权执行）

### 1. 风格选型：风格 A 为骨 + 风格 C 为魂 + 风格 B 补安装防坑

- 单选 **风格 B** 会把完整桌面发行版压扁成普通功能清单；单选 **风格 D** 会削弱物理隔离与确定性核验的严肃信任感；单选 **风格 E** 会藏起投入最重的桌面工作台 UI。
- 本仓选用 **A 为骨**（产品门面与首屏全景视觉 + 源码开发折叠后置）+ **C 为魂**（`Why` 六维对比表 + 隔离协作流转图 + 诚实 `Known Limitations`）+ **B 补安装防坑**（版本门槛前置 + 重启与 `Cmd/Ctrl + Shift + R` 硬刷新提醒）。

### 2. 品牌命名与视觉识别统一（三层解耦 + 单一母题）

- **对外产品名**：中文 **「私人幕僚台」** / 英文副标 **「Executive Cabinet」**（修正 [en.json](../../../packages/dsh-smart-assistant/locale/en.json) 的 `Smart Assistant Cabinet`）；
- **npm 包名**：保持 **`dsh-smart-assistant`** 不变（零破坏性变更）；
- **仓库 slug**：`ai_dsh_assitant` 拼写修正列为可选独立运维动作，不阻塞本卡；
- **Logo 与色系单一真源**：淘汰青色章鱼 [icon.svg](../../../packages/dsh-smart-assistant/icon.svg)，统一到客户端现有**蓝色简约文书/圆角徽标母题**（主色对齐 [theme-surface.css](../../../packages/dsh-smart-assistant/src/client/contract/theme-surface.css) 的 `--dsha-accent` `#4176e6` / `#2563eb`，点缀四席特征色 `#2563eb` 首 / `#7c3aed` 秘 / `#059669` 研 / `#d97706` 财）；同步派生 `icon.svg`（`64×64` 纯几何 SVG）与明暗双态 Hero Banner（`assets/hero-light.svg`、`assets/hero-dark.svg`）。

### 3. 语言策略：纯中文单语 `README.md`

- 按 2026-12-28 人类拍板，本仓仅维护中文版 [README.md](../../../README.md)，**不设 `README.en.md`**，也不在首屏挂中英切换按钮，降低双份维护漂移成本。

### 4. 根部 `README.md` 9 段内容架构

1. **居中 Hero 首屏**：明暗自适应宽幅 SVG Banner + 一句话定位 + 4 枚高信号徽章（DSH 兼容范围 / 版本 `0.5.0` / CI 工作流 [ci.yml](../../../.github/workflows/ci.yml) / MIT [LICENSE](../../../LICENSE)）+ 锚点导航 + 非官方社区声明；
2. **界面预览（30 秒看懂）**：明暗自适应主界面全景图（`preview-lobby.png` / `preview-lobby-dark.png`）+ 3 张核心场景实拍图（右栏系统复算与溯源阅读器 `preview-verify.png` / 幕僚工作室与默认 4 席 `preview-cabinet.png` / 本地文件脑双透镜记忆 `preview-memory.png`）；
3. **为什么是它？（6 维对比表）**：对比「普通云端 AI 聊天 vs 默认编程向 DSH vs 私人幕僚台」；
4. **默认 4 席编队与三档物理隔离**：紧凑 Mermaid 流转图 + `4 席 × 3 档` 物理权限矩阵表；
5. **核心体验亮点（4 块，去内部术语）**：客厅前台与一事一卷宗 / 严肃交付与系统复算 / 透明可撤回的本地文件脑 / 规矩硬守与席位可配可复制；
6. **快速安装与上手（终端用户优先）**：前置要求 → CLI 专用 `assistant` profile / 应用内 Plugins 页 / 源码导出 `.tgz` 三路径 → 验证命令 → 首次打开试这 3 句话 → Headless / 升级 / 卸载外链；
7. **30 秒声明式定制你的幕僚团**：精简 `seat.yaml` 样例 + `pnpm cabinet:validate`，外链 [customization.md](../../../docs/guides/customization.md) 与 [companion-extension-cookbook.md](../../../docs/guides/companion-extension-cookbook.md)；
8. **安全、隐私与已知边界**：本地目录与卸载保数据、静默运行铁律与诚实边界清单；
9. **源码开发、文档地图、致谢与 MIT License**：`<details>` 折叠原仓内隔离开发四步与验证命令，文档地图链接 [AGENTS.md](../../../AGENTS.md)、[docs/README.md](../../../docs/README.md)、[architecture.md](../../../docs/architecture.md)、[notes/README.md](../../../notes/README.md)，致谢 DeepSeek Harness 并链接仓根 `LICENSE`。

### 5. 三份对外文档分工与视觉资产落点

- **仓根 `README.md`**：对外品牌门面、视觉展示、差异化与快速上手；
- **[packages/dsh-smart-assistant/README.md](../../../packages/dsh-smart-assistant/README.md)**：随 tarball / npm 分发的自闭装包与运维契约（严格守 Gate 14 与 7 节 `docShapeProblems`）；
- **[\_dist/安装手册.md](../../../_dist/安装手册.md)**：由 `pnpm export-dist` 在干净工作树上生成的带 SHA256 与源码 commit 溯源的安装手册；
- **顶层 `assets/`**：登记进 [commit-safety.ts](../../../checks/gates/commit-safety.ts) 的 `ROOT_DIRECTORY_OWNERS` 与 [AGENTS.md](../../../AGENTS.md)，只存对外品牌横幅与脱敏截图（目标 PNG `≤ 300 KiB`、单文件硬限 `< 1 MiB`），不污染 `docs/` 三分区也不塞进发布 tarball。

## 切片台账

| 片 | 目标 | 状态 | 证据 |
|---|---|---|---|
| S1 | 品牌、Logo、根 `LICENSE` 与 `assets/` 门禁基座 | 已验收 | `icon.svg` 已替换为蓝色简约文书标（`< 1 KiB`）；`locale/en.json` 已统一为 `Executive Cabinet`；仓根已补齐 MIT `LICENSE`；`assets/` 已登记进 `ROOT_DIRECTORY_OWNERS` 与 `AGENTS.md` |
| S2 | 视觉资产产出与真机截图目检 | 已验收 | `assets/hero-light.svg` / `hero-dark.svg` + 5 张隔离 `runtime/e2e/runs/` 脱敏实拍 PNG 全部逐张 `read_file` 目检通过（单张 `113–250 KiB`，均 `< 300 KiB`）；临时脚本目录已清理 |
| S3 | 重写纯中文根部 `README.md` | 已验收 | 9 段骨架落地，开发便签折叠后置，零 `README.en.md` 副页；`preview-verify.png` 文案如实标注「幕僚自报（未经系统复算）」 |
| S4 | 全量本地门禁收口（`pnpm check`） | 已验收 | `pnpm check` 全绿：双端 build、typecheck 5/5、oxlint 零告警、jscpd 0 重复、Vitest 216 文件 1739/1739 通过、`pnpm verify` 17/17 通过 |

## 验收标准

- 品牌名与图形母题单一真源：`README.md`、`packages/dsh-smart-assistant/icon.svg`、`locale/{zh,en}.json`、`src/client/board/brand-and-home.tsx` 统一为「私人幕僚台 / Executive Cabinet」与蓝色简约文书徽标，无残余青色章鱼或 `Smart Assistant Cabinet`。
- 根部纯中文 `README.md` 完整落地 9 段骨架，无 `README.en.md` 死链，无虚构能力或未发布的空头安装命令。
- `assets/` 已按 Gate 11c 登记（含 `AGENTS.md` 布局表同步），明暗 Hero Banner 与 5 张脱敏真实界面图均 `< 1 MiB`（目标 `≤ 300 KiB`）且经 `read_file` 人工视觉自检无遮挡/裁切/测试脏串。
- 仓根补齐 MIT `LICENSE`（与包内一致），包含非官方社区声明、DSH 兼容声明与诚实 `Known Limitations`。
- `pnpm check` 全绿，包内 README 7 节契约不破。

## 仍未取

无（全部切片已完成，提交后随干净树 `pnpm export-dist` 刷新安装手册并打 tag）。

## 关闭条件

S1–S4 完成且 `pnpm check` 全绿 → 人类视觉与文案走查通过 → 提交改动并在干净工作树运行 `pnpm export-dist` 刷新 `_dist/安装手册.md` → 判定去向（默认 `none`）并归档至 `_backlog/_archive/settled_issues/`（同期研究题无其他活消费者时整目录随迁 `_backlog/_archive/research/`）。

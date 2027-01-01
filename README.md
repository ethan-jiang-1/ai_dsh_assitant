<div align="center">

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="assets/hero-light.svg">
    <img src="assets/hero-light.svg" alt="私人幕僚台 · Executive Cabinet" width="100%">
  </picture>

  <p><strong>把 DeepSeek Harness 变成你的桌面个人幕僚团——三档物理隔离、一事一卷宗、本地文件脑、零代码可配（Overlay, not a fork）。</strong></p>

  <p>
    <a href="packages/dsh-smart-assistant/package.json"><img src="https://img.shields.io/badge/DSH-%3E%3D0.4.0--rc.2%20%3C0.5.0-2563eb?style=flat-square" alt="DSH Compatibility"></a>
    <a href="packages/dsh-smart-assistant/package.json"><img src="https://img.shields.io/badge/version-0.6.0-059669?style=flat-square" alt="Version 0.6.0"></a>
    <a href=".github/workflows/ci.yml"><img src="https://img.shields.io/badge/CI-GitHub%20Actions-334155?style=flat-square&logo=github" alt="CI Workflow"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-d97706?style=flat-square" alt="License: MIT"></a>
  </p>

  <p>
    <a href="#界面预览"><b>界面预览</b></a> ·
    <a href="#为什么是它"><b>为什么是它</b></a> ·
    <a href="#默认-4-席编队与三档物理隔离"><b>幕僚与隔离</b></a> ·
    <a href="#核心体验亮点"><b>核心亮点</b></a> ·
    <a href="#快速安装与上手"><b>快速安装</b></a> ·
    <a href="#30-秒声明式定制"><b>30 秒定制</b></a> ·
    <a href="#安全隐私与已知边界"><b>安全与边界</b></a> ·
    <a href="#源码开发与文档地图"><b>源码开发</b></a>
  </p>

</div>

> **社区独立发行版声明**：`dsh-smart-assistant`（产品名：**私人幕僚台 / Executive Cabinet**）基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 以标准 DSH Bundle Overlay 形式构建，不 fork 上游内核；本项目由社区独立维护，与 DeepSeek 官方无从属或背书关系。

---

## 界面预览

主界面在亮色与暗色主题下自适应切换，完整保留 DSH 原生侧栏与工作区体验，把「手头的事 / 幕僚角色 / 记忆 / 例行 / 幕僚工作室」收纳进一个清爽的桌面驾驶舱：

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/preview-lobby-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="assets/preview-lobby.png">
    <img src="assets/preview-lobby.png" alt="私人幕僚台主界面预览（随 GitHub 明暗主题自动切换）" width="100%">
  </picture>
</p>

| 核心工作面 | 实拍截图 |
|---|---|
| **进展与成果 + 右栏溯源阅读器**<br>左栏看板同步「等你拍板 / 办理中 / 已交卷」；右栏点击 `inbox/q4-budget.csv:L2` 可回溯原文行号。无宿主复算回执的文件会如实标记「幕僚自报（未经系统复算）」，经 `verify_deliverable` 宿主复算通过后才显示绿色系统复算表。 | ![进展与成果与右栏溯源阅读器](assets/preview-verify.png) |
| **幕僚工作室（默认 4 席）**<br>一目了然查看每位幕僚的隔离档位（综合协调 / 外联隔离 / 断网核算）、知识库数量与授权目录；支持直接对话、安全克隆与零代码新增专席。 | ![幕僚工作室与默认 4 席](assets/preview-cabinet.png) |
| **本地文件脑（双透镜记忆）**<br>「它记得的 \| 学会的打法与资料」分栏呈现，支持快速记一条、行内改忘、「为什么记这个」溯源与多步独立撤销；底部二级入口收纳后台整理记录与原始文件。 | ![本地文件脑双透镜记忆面板](assets/preview-memory.png) |

---

## 为什么是它？

| 维度 | 普通云端 AI 聊天 | 默认编程向 DSH | **私人幕僚台（本项目）** |
|---|---|---|---|
| **适用人群与场景** | 通用问答与临时头脑风暴 | 面向代码仓库的终端/IDE 研发助手 | **面向管理者与知识工作者的长期个人幕僚团** |
| **安全隔离方式** | 单对话混放私密资料与外网内容 | 默认聚焦本地工程工具与编程预设 | **三档物理工具裁剪**（拆散私密数据 + 外源输入 + 外发/Shell 致命三要素） |
| **数值与引用核验** | 依赖模型心算与自述，难溯源 | 靠开发者自己跑脚本复查 | **断网 `cabinet_calc` + `verify_deliverable` 宿主复算**，严格区分系统复算与幕僚自报 |
| **多事务并行处理** | 所有话题挤在一条长流或手动开窗口 | 需要人工管理多会话与上下文 | **一事一卷宗 + 原生隔离子代理真并行**，互不串台、可一键归档 |
| **记忆与数据归属** | 平台云端黑盒 | 偏会话日志，无面向日常的记忆面板 | **纯本地 Markdown/JSON 文件脑**，预算透明、可改可忘可回滚 |
| **编排与定制门槛** | 靠粘贴长系统提示词 | 改代码或手写插件组合 | **零代码 YAML 蓝图包**（`packs/`），`pnpm cabinet:validate` 校验即生效 |

---

## 默认 4 席编队与三档物理隔离

默认编队仅作为声明式起步蓝图放在 [`packs/executive-cabinet/`](packages/dsh-smart-assistant/packs/executive-cabinet/pack.yaml)（**核心运行时零示范席位硬编码**），可以零代码改名、克隆、裁剪或扩充：

```mermaid
flowchart LR
  User["用户交代"] --> Lobby["私人主理人（客厅前台）"]
  Lobby --> Matter["专事卷宗（一事一线程）"]
  Matter --> Gate["Lite-IFC 动态门控"]
  Gate --> Sec["机要秘书（综合协调）"]
  Gate --> Res["调研与情报官（外联隔离）"]
  Gate --> Fin["财务与数据官（断网核算）"]
  Sec --> Verify["宿主确定性核验"]
  Res --> Verify
  Fin --> Verify
  Verify --> Out["右栏溯源交付 / 本地文件脑"]
```

| 席位 | 预设档位 | 公网检索 | 通用 Shell | 跨会话检索 | 离线确定性算术 | 核心职责 |
|---|---|:---:|:---:|:---:|:---:|---|
| **首 · 私人主理人** | `cabinet-general` | 无 | 无 | 受控 `session_recall` | 按需 | 默认唯一前台：接住日常对话、记忆、日程与单跳委派 |
| **秘 · 机要秘书** | `cabinet-general` | 无 | 无 | 受控 `session_recall` | 按需 | 承诺与待办追踪、晨报与晚间收口、会前准备与档案维护 |
| **研 · 调研与情报官** | `cabinet-external` | **有** | **物理无** | **物理无** | **物理无** | 公网竞品/政策调研与带页码/行号证据包（读围栏硬拒机密目录） |
| **财 · 财务与数据官** | `cabinet-sealed` | **物理无** | **默认物理无** | **物理无** | **有（`cabinet_calc`）** | 利润/现金流/预算/ROI 建模与本地报表确定性核验 |

> 完整能力矩阵与外挂边界见 [docs/contracts/presets.md](docs/contracts/presets.md)；动态 Lite-IFC、SSRF 双层防护与 MCP 四面围堵规则见 [docs/contracts/security.md](docs/contracts/security.md)。

---

## 核心体验亮点

- **清爽客厅前台 + 一事一卷宗**：左栏「手头的事 / 分话题 / 幕僚角色」三视角平级折叠并持久化，顶置「私人主理人」唯一入口；一次交办多件无关事务时静默分事成独立卷宗，主画布以暖纸双境区分日常对话与重事项交付，归档时同步清理关联子代理。
- **严肃交付与宿主确定性复算**：数字与表格先走断网 `cabinet_calc` 与 `verify_deliverable` 校验——`figures`/`totals` 只接受可求值算式或真实随包脚本文件，声明数字必须回溯至交付正文。无宿主复算回执的自写 `verification.json` 一律标示「幕僚自报（未经系统复算）」，绝不冒充已核验。
- **透明可撤回的本地文件脑**：日常记忆统一收纳在左栏「记忆」双透镜面板，显式披露 `USER.md`（`2,500` 字符）/ `shared/MEMORY.md`（`3,000` 字符）注入预算及外联席位知情边界；支持行内两步改忘、外源冲突冻结待人二选一、多步独立撤销与 DREAM 可恢复后台整理。
- **规矩硬守、席位可配可复制**：所有敏感根硬拒、外源污点隔离与只读裁剪由纯核与宿主双防线守住；席位、知识库、例程与工作台路径均由声明式配置驱动，跨升级保留用户目录 `<dshHome>/cabinet/`，永不覆盖。

---

## 快速安装与上手

### 前置要求

| 依赖 | 版本要求 |
|---|---|
| DeepSeek Harness（`dsh`） | `>=0.4.0-rc.2 <0.5.0-0`（在 `engines.dsh` 显式声明，不兼容宿主自动拒绝并保持 profile 不变） |
| Node.js | `^24.22.3 \|\| >=26.13.1`（不支持 Node 22） |
| pnpm | `>=10.6.0` |

> 本项目当前以预构建 tarball（`dsh-smart-assistant-0.6.0.tgz`）分发，**尚未发布至公共 npm registry**。除唯一运行时依赖 `yaml` 外零第三方 npm 依赖，领域纯核已自闭打包进 `lib/`。

### 获取安装包（从源码导出）

若你手边尚未拿到 `dsh-smart-assistant-0.6.0.tgz`，可先在仓内导出（内部走 `pnpm pack` 改写 `workspace:*` peer 范围，切勿用普通 `npm pack`）：

```sh
git submodule update --init
pnpm install
bash tools/dev/prepare.sh
pnpm export-dist   # 产出 _dist/dsh-smart-assistant-0.6.0.tgz 与带 SHA256 溯源的 _dist/安装手册.md
```

### 方式 A：CLI 安装到专用 `assistant` profile（推荐）

```sh
dsh --profile assistant --from-default-profile web --dump-config
dsh plugin --profile assistant add /path/to/dsh-smart-assistant-0.6.0.tgz
dsh --profile assistant --port 0
```

> **提示**：`--from-default-profile` 为建档命令，仅用于新建 profile 且务必携带 `--dump-config`。安装或升级后请**重启 `dsh` 进程**并在浏览器执行硬刷新（`Cmd/Ctrl + Shift + R`）。

### 方式 B：在 DSH 应用内安装

打开目标 profile 的 Web / Desktop 侧栏 **Plugins → Add plugin → Install a third-party plugin**，填入 `dsh-smart-assistant-0.6.0.tgz` 绝对路径，启用后重启 profile 并硬刷新页面。

### 验证安装

```sh
dsh --profile assistant --dump-config
```

输出中应同时包含 `cabinet-host`、`cabinet-roster`、`preset-cabinet-general`、`preset-cabinet-external`、`preset-cabinet-sealed` 以及 `default: cabinet-general`。

### 首次打开，试试这 3 句话

1. **排期与晨报**：「帮我记一条：每周一 08:30 汇总上周在办事项和到期承诺。」
2. **多事并行分流**：「同时帮我推进两件事：一是梳理华东竞品近期公开调价动态，二是核对本地 Q4 预算毛利。」
3. **离线报表核验**：把 CSV / XLSX 放进 `<cabinetHome>/desk/inbox/`，交给财务与数据官执行确定性汇总与行号溯源核对。

> **Headless / 升级 / 卸载**：请阅读随包自闭文档 [packages/dsh-smart-assistant/README.md](packages/dsh-smart-assistant/README.md) 与发布目录说明 [\_dist/README.md](_dist/README.md)（按需运行 `pnpm export-dist` 生成中文安装手册；Headless profile 必须显式合入随包 `./headless.patch.yml`，否则宿主按 fail-closed 拒绝工具调用；卸载命令仅移除包，完整保留 `<dshHome>/cabinet/` 用户数据）。

---

## 30 秒声明式定制

新增或调整幕僚无需改任何 TypeScript 代码。在 `<cabinetHome>/advisors/<id>/seat.yaml` 声明一个受限只读专席示例：

```yaml
$schema: ../../../../schema/seat.schema.json
id: risk-reviewer
displayName: 合规与风控官
roleSummary: 审阅合同草案与关键条款，标出风险条款与修订建议，不做任何外发或修改。
preset: cabinet-sealed
clearance: confidential
canDispatch: false
canConsult: []
capabilities:
  tools:
    fsMode: read-only
    calc: true
badge: 审
color: '#0f766e'
```

运行 `pnpm cabinet:validate` 闭环校验通过后即可生效；完整定制手册与 L0–L4 伴生插件扩展见 [docs/guides/customization.md](docs/guides/customization.md) 与 [docs/guides/companion-extension-cookbook.md](docs/guides/companion-extension-cookbook.md)。

---

## 安全、隐私与已知边界

- **本地目录与数据留存**：默认数据目录 `<dshHome>/cabinet/`、干净工作台 `<cabinetHome>/desk/`、派生检索缓存 `<dshHome>/cache/cabinet/`；卸载插件不删除用户文件。API Key 仅由 DSH 凭据服务或环境变量提供，不写入 patch；分享 `dsh web` 启动 URL 前请先脱敏一次性登录 token。
- **静默运行（零自找授权）**：插件自身发起的读写与运行落在受管根内，不把原生授权弹窗变成常规流程步骤，也绝不通过 `danger-full-access` 放宽沙箱。
- **已知边界（诚实声明）**：
  - `cabinet-sealed` 的「零网络」由工具面结构隔离保证（不挂载 `web_*` 与外部 MCP，默认不挂通用 Shell），整机级内核断网依赖 DSH 原生 sandbox 能力；
  - 本包仅针对 DSH `>=0.4.0-rc.2 <0.5.0-0` 验证，跨主次版本升级须先对齐 `vendor/dsh` 钉位与上游覆盖台账；升级到 0.6.0 前先把宿主升级到 0.4 线，并备份 `<DSH_HOME>/storages/{workspace,schedule}.json`（或对应存储）与 Session 日志（0.4 的 v3 存储与部分新事件旧版不能读）；
  - 0.4 兼容默认：自动标题固定跟随会话主模型，Web 产品遥测两行与 `session-environment` 在随包补丁中关闭；用户可用 profile patch 自行选择，但多文件夹 Workspace 自动写根需先按逐席授权合同评估。原生编辑若改掉「私人幕僚台」Workspace 的主目录，本包下次会另建同名 Workspace 以保住新会话落在 desk；旧会话与文件不丢；
  - Headless / 自动化 profile 缺少 `web-app` 服务，必须合入随包 `./headless.patch.yml`（且注意 DSH `- id:` patch 为**整块替换** `config`，已有自定义配置的 profile 须逐键保留）；
  - 自动化测试证据能证明什么、不能证明什么（脚本化回放 vs 真模型选择、`happy-dom` vs 真浏览器冻结旅程），详见 [packages/dsh-smart-assistant/README.md](packages/dsh-smart-assistant/README.md#known-limitations-and-deferred-work) 与 [docs/testing.md](docs/testing.md)。

---

## 源码开发与文档地图

<details>
<summary><b>从源码开发、隔离启动与验证命令（维护者 / 贡献者展开）</b></summary>

仓内开发强制使用隔离的 `runtime/harness-home`（不碰日用 `~/.dsh`），测试与探针数据隔离在 `runtime/e2e/`。首次克隆需切到 Node 24（`.nvmrc`）：

```sh
nvm use         # 切到 Node 24（非交互 shell 由 tools/dev/env.sh 自动挑选）
git submodule update --init
pnpm install
pnpm start      # 自动 prepare → setup → build → 启动隔离 dev Web → preflight 绿灯交 URL
```

常用命令（完整清单见 [docs/reference/commands.md](docs/reference/commands.md)，首次克隆环境与 `prepare.sh` 细节见 [docs/guides/bootstrap.md](docs/guides/bootstrap.md)）：

```sh
pnpm build        # 双端 tsdown（Node ESM+DTS 自闭打包 src/core + Browser classic-script）
pnpm typecheck    # 纯 --noEmit（干净 clone 需先 prepare.sh + pnpm build）
pnpm test         # build + 全量 Vitest（checks + spec + e2e + live，缺 Key 显式自跳）
pnpm verify       # V2 精兵机械门禁（清单见 docs/policy.md）
pnpm e2e          # build + 12 条真浏览器冻结旅程
pnpm check:quick  # 便宜预检：build → typecheck → lint → dup → verify:fast → 车道语法
pnpm check        # 本地收尾地板：build → typecheck → lint → dup → 车道语法 → test → verify
pnpm check:ci     # CI 阻塞地板（与 .github/workflows/ci.yml 同一份清单）
```

> Agent 隔离视觉验收与 headless 探针走 `pnpm e2e:ui` / `pnpm e2e:dsh`，清理测试区走 `pnpm e2e:clean`。CDP 预检与冻结旅程需本机安装 Chrome 或 Edge（非默认路径传 `DSH_PROBE_CHROME=/path/to/chrome`）。

</details>

- 维护者常驻规则与入口：[AGENTS.md](AGENTS.md)
- 文档总路由地图：[docs/README.md](docs/README.md)
- V2 架构总览：[docs/architecture.md](docs/architecture.md)
- 决策理由、备选与负知识：[notes/README.md](notes/README.md) · [已否决路线](notes/rejected/AGENTS.md) · [V1 切代复盘](notes/rejected/architecture/2026-11-27-v1-pivot.md)
- 随包发行说明与导出目录：[packages/dsh-smart-assistant/README.md](packages/dsh-smart-assistant/README.md) · [\_dist/README.md](_dist/README.md)（安装手册由 `pnpm export-dist` 按需生成）

---

## 致谢与许可证

基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 构建（仓内只读钉位见 [vendor/UPSTREAM.md](vendor/UPSTREAM.md)）。本项目按 [MIT License](LICENSE) 开源。

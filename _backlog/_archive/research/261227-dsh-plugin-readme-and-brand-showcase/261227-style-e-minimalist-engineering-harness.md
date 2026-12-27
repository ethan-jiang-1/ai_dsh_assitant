---
topic: README 风格 E：极简硬核工程 / 方法论极客型
intent: 拆解 deepseek-harness 上游、oh-my-opencode、superpowers 与 opencode 的克制工程化写法，提供可直接仿写的根部 README 骨架。
---

# 风格 E：极简硬核工程 / 方法论极客型（Minimalist Engineering & Spec）

## 一、风格画像与一句话气质

**「零多余修饰、零视觉废话，用最克制的文字、最直接的命令、最清晰的架构/目录结构赢得工程师尊重。」**

这是开源基础设施、CLI、框架与方法论仓库的正统古典写法。它靠的是**信息纯度、锋利主张与坦诚的边界声明**——绝不硬凑没必要的截图或花哨 Banner，让开发者扫一眼就觉得「这作者懂行、不忽悠」。

## 二、外部真实标杆拆解

- **`deepseek-ai/deepseek-harness`**（DSH 上游自身）— 克制官方范本：
  - 首行 `English | 中文` 简洁互切，无夸张大图，开篇直接给出架构定位（*everything-is-a-plugin*）与论文/文档链接；
  - 醒目的 `Developer preview` 警告（坦率说明快速迭代、会有破坏性变更）+ `SAFETY.md` 提醒；
  - `Run` 节只有两段极简命令（`npx @deepseek-ai/dsh web` 与 `From source`）；
  - 清楚列出社区渠道、`dsh-plugin` Topic、开发文档、BibTeX 引用与 MIT License。
- **`code-yeongyu/oh-my-opencode`** — 高密度硬核编排工具代表：
  - 几乎不依赖 UI 截图，用紧凑徽章、锋利主张、用户真实短评与**多代理编排流图**（Intent Gate / Orchestrator / Subagents）代替视觉装饰；
  - 配置直接展示真实 JSON Schema 片段，贴给开发者即可用。
- **`obra/superpowers`** — 技能与方法论框架代表：
  - 零多余徽章、零凑数截图，极短定位句讲清「这是一套可组合的技能框架与软件开发方法论」；
  - 核心版面直接给**目录树分解**（`skills/`、`docs/`）与不同 Agent 的接入指南。
- **`anomalyco/opencode`** — 终端工具极速入口代表：
  - 多语言切换横条 + 多种包管理器一行安装矩阵 + 内建模式对比表 + 环境变量配置表，极其适合高频查阅。

## 三、视觉、品牌与结构配方

- **Logo / Hero**：纯文字 H1（或极克制的纯几何小徽标），不铺占满首屏的大 Banner。
- **徽章**：极简（0–3 枚，如 License、CI、版本），甚至只留纯文本状态行。
- **双语**：首行 `English | 中文`（或多语言横条）。
- **视觉元素**：不硬凑 GUI 截图；用 **ASCII / Mermaid 架构图**、**目录树**、**模式/命令矩阵表**来承载信息密度。
- **安装与开发**：通常合并或紧邻（面向的本身就是开发者），优先给最快一条运行命令，其次源码构建、配置示例与文档路由。
- **学术/工程尾注**：可选 `Status / Safety Notice`、`Contributing`、`Citation (BibTeX)`、`License`。

## 四、可直接仿写的根部 README 结构骨架（Blueprint）

````markdown
# project-name

English | [中文](README.zh.md)

A short, exact one-sentence technical definition (what it is, what runtime it plugs into, and what invariant it guarantees).

Documentation: `<link>`

## Status / Notice

Explicit maturity statement (e.g., developer preview / compatibility range / safety notice link).

## Run / Install

### Quick install
```sh
dsh plugin --profile <name> add <package>
```

### From source
```sh
git clone https://github.com/<owner>/<repo>.git
cd <repo>
pnpm install && pnpm build
```

## Architecture

```text
user / host
  ├── core/          # pure, zero-framework rules
  ├── host/          # thin runtime adapter & policy gates
  └── client/        # UI slots over native shell
```

## Modes / Capabilities Matrix

| Mode / Preset | Read / Write | Network | Shell | Purpose |
|---|---|---|---|---|
| `preset-a` | ... | ... | ... | ... |
| `preset-b` | ... | ... | ... | ... |

## Configuration

Show a minimal, real config snippet (YAML / JSON) — no toy pseudocode.

## Documentation & Community

- Architecture: `docs/architecture.md`
- Contracts / Specs: `docs/contracts/...`
- Contributing: `CONTRIBUTING.md` (or `AGENTS.md`)
- Topic: `dsh-plugin`

## License

[MIT](LICENSE)
````

## 五、适用场景 vs 不适用场景

- **最适合**：
  - 底层 harness、SDK、CLI、纯后端/协议插件、方法论或技能包集合；
  - 受众 100% 是工程师与 AI Agent 维护者，根本不需要图形界面视觉说服；
  - 团队追求极低文档维护摩擦、最高信噪比。
- **不适合**：
  - 花了大量心血打磨视觉体验、桌面工作台 UI 与非技术用户体验的产品——如果用风格 E，外部访客会完全感受不到它和普通命令行/编程插件有什么区别，等于把最大的卖点藏起来了。

## 六、落地成本、维护开销与避坑提醒

- **落地成本**：最低。几乎零美工依赖，全靠准确的技术写作和结构抽象。
- **维护开销**：最低。没有截图腐烂问题，只要架构/命令/矩阵变更时同步更新文字即可。
- **常见坑**：
  1. **误把「内部开发便签」当成「极简工程风」**：真正的风格 E 是高度提炼、读者零背景也能看懂架构边界和运行方法；而堆满仓库私有术语（未解释的代号、内部 CI 编号、本地目录规矩）只是没整理的草稿；
  2. **缺乏「一眼吸引点」**：对外部路人而言，纯文字的停留率天然低于带图门面，如果仓库面向广泛大众，要接受传播面更窄的现实。

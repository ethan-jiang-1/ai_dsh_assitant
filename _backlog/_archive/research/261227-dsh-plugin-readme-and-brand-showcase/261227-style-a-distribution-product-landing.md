---
topic: README 风格 A：开源桌面产品 / DSH 发行版门面型
intent: 拆解 oh-my-dsh、Cherry Studio 与 LobeChat 的产品级门面写法，提供可直接仿写的根部 README 骨架与落地避坑清单。
---

# 风格 A：开源桌面产品 / DSH 发行版门面型（Product Landing / Distribution）

## 一、风格画像与一句话气质

**「打开仓库像打开一款成熟开源软件的官网首页，30 秒看清产品气质、真实界面、安全立场与上手路径。」**

它把仓库根目录当成**产品着陆页**而非源码说明书：先让人感受到「这是一套认真打磨过的完整发行版/桌面工作台」，再用清晰的界面图、能力分区和安全边界建立信任，最后才把开发者编译与仓内工程命令收到页面下半部或折叠区。

## 二、外部真实标杆拆解

- **`amplifthq/oh-my-dsh`（及 `LaplaceYoung/oh-my-dsh`）** — 形态最贴近 DSH 发行版 / Overlay：
  - 顶部置入宽幅 `assets/hero.svg` 横幅，紧接一句极锋利的定位（*"A curated distribution of DeepSeek Harness. Overlay, not a fork."*），一秒交代和上游的关系；
  - 徽章精简克制（npm 版本、MIT License、技术栈等），紧贴 `English | 中文` 语言切换；
  - 显式放一条非官方社区免责声明（独立维护，非 DeepSeek 官方背书）；
  - 将**权限 / 安全边界与 fail-closed 行为**提升为一等章节单列，而不是埋在 FAQ 里。
- **`CherryHQ/cherry-studio`** — 桌面 AI 工作台开源门面标杆：
  - 居中高质感 Logo + 副标题（*"Your AI workspace for models, agents, and productivity"*）+ 快捷下载/上手锚点；
  - 中上首屏位置直接上**按功能分类的高清真实 UI 截图**（对话、智能体、模型服务、知识库等），让访客在决定安装前先体验视觉品质；
  - 功能介绍用清晰的分组列表，而不是大段无排版散文。
- **`lobehub/lobe-chat`** — 生态与工程感兼顾的旗舰门面：
  - 醒目的品牌主视觉 + 一句话价值主张 + 紧凑的功能/构建/社区徽章行 + 多语言与 CHANGELOG 快捷导航；
  - 先讲用户视角的核心卖点与本地/隐私可控，再提供快捷安装部署，**源码开发与贡献者指南严格后置**。

## 三、视觉、品牌与结构配方

- **Logo / Hero**：居中 `<div align="center">` 区块；优先使用宽幅 `hero.svg` 或 `<picture>` 明暗主题双图，确保 GitHub 亮/暗底色都不糊边、不隐身。
- **徽章**：控制在 4–5 枚高信号徽章（DSH 兼容范围、版本/Release、CI 状态、License、社区或语言入口）。
- **双语**：推荐成对独立文件（`README.md` + `README.zh.md` 或 `README.en.md`），顶部用一行锚链接互切，保持首屏干净。
- **截图 / 图示**：首屏 1 张主界面全景图（或轻量压缩动图）+ 2–3 张核心场景分屏图（明暗双态更好）；严控单图体积与隐私脱敏。
- **安装与开发者入口**：主流程只讲面向终端用户的安装（前置条件 → 推荐 profile 安装 → 应用内安装 → 验证与重启刷新）；仓内 `git clone` / `pnpm start` / 测试门禁全部沉底或收进 `<details>`。
- **安全与边界**：单列「安全、隐私与已知边界」，明确本地数据落点、权限模型与 fail-closed 行为。

## 四、可直接仿写的根部 README 结构骨架（Blueprint）

````markdown
<div align="center">

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="path/to/hero-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="path/to/hero-light.svg">
    <img alt="Product Name" src="path/to/hero-light.svg" width="100%">
  </picture>

  <h1>Product Name</h1>
  <p><strong>一句话产品定位：基于 DeepSeek Harness 的 XXX 桌面发行版（Overlay, not a fork）。</strong></p>

  <p>
    <img src="https://img.shields.io/badge/DSH-%3E%3D0.3.0--rc.4-0f766e?style=flat-square" alt="DSH Compatibility">
    <img src="https://img.shields.io/badge/version-0.5.0-blue?style=flat-square" alt="Version">
    <img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License">
    <a href="README.zh.md"><img src="https://img.shields.io/badge/docs-中文-orange?style=flat-square" alt="中文文档"></a>
  </p>

  <p>
    <a href="#preview"><b>Preview</b></a> ·
    <a href="#features"><b>Features</b></a> ·
    <a href="#quick-start"><b>Quick Start</b></a> ·
    <a href="#security"><b>Security</b></a> ·
    <a href="#development"><b>Development</b></a>
  </p>

</div>

> **Unofficial community project**: independently maintained as a composable DSH overlay — not reviewed, endorsed, or supported by DeepSeek.

---

## Preview

<p align="center">
  <img src="path/to/overview.png" alt="Main Workspace Preview" width="100%">
</p>

| 场景 A（核心主场） | 场景 B（特色工作面） |
|---|---|
| ![Scene A](path/to/scene-a.png) | ![Scene B](path/to/scene-b.png) |

## Features

- **能力组 1**：用用户收益描述，避免内部代号或实现黑话。
- **能力组 2**：……
- **能力组 3**：……

## Quick Start

### Prerequisites
- DeepSeek Harness `>=X.Y.Z <A.B.C`
- Node.js `...` · pnpm `...`

### Install into a dedicated DSH profile (recommended)
```sh
dsh --profile my-app --from-default-profile web --dump-config
dsh plugin --profile my-app add <package-or-tarball>
dsh --profile my-app --port 0
```

### Verify
```sh
dsh --profile my-app --dump-config
```

## Security & Privacy

- **本地数据目录**：写清落在哪、如何备份/卸载不丢数据。
- **权限与隔离边界**：用清晰表格列出哪些能力可用、哪些物理禁用、如何 fail-closed。
- **已知边界**：诚实说明目前不做什么、证明不了什么。

## Customization

给一段 10–15 行最小配置/扩展样例，长教程外链到 `docs/`。

## Development & Docs

<details>
<summary>从源码开发与验证（维护者 / 贡献者）</summary>

放 `git clone`、`pnpm install`、`pnpm start`、`pnpm check` 与仓内文档地图链接。

</details>

## Acknowledgements & License

Built on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Released under the [MIT License](LICENSE).
````

## 五、适用场景 vs 不适用场景

- **最适合**：
  - 改变了 DSH 主交互体验、侧栏、主题或新增多视图工作面的**发行版 / Bundle 套装**；
  - 希望吸引外部试用者、潜在贡献者或非编程知识工作者的产品型仓库；
  - 有足够值得展示的高辨识度真实 UI 界面与明确安全主张的项目。
- **不适合**：
  - 只有几十行代码的单工具脚本、无 UI 的小插件（头图 + 大篇幅会显得头重脚轻）；
  - 尚无稳定界面、截图每周都会彻底大改的早期实验原型。

## 六、落地成本、维护开销与避坑提醒

- **落地成本**：中高。需要统一 Logo/Hero 母题、至少 3–4 张脱敏且构图干净的界面图、双语校对与根仓 `LICENSE`。
- **维护开销**：中。大改 UI 后需要同步重拍截图；建议配合自动化 E2E/CDP 截屏脚本降低维护成本。
- **常见坑**：
  1. **只堆空话形容词**：避免满屏 *"next-gen / blazing-fast / revolutionary"*，每条特性都要能对上一张图、一张表或一个真实行为；
  2. **截图塞爆仓体积**：单图尽量压到数百 KiB 内，避免动辄数 MiB 的未压缩 GIF 拖慢页面（且需守住仓库单文件体积上限）；
  3. **暗色模式隐身**：透明底深色 Logo 在 GitHub Dark Theme 下会消失，务必做 `<picture>` 切换或带实体底色徽标；
  4. **把开发命令写在最前面**：普通访客看到 `nvm`、submodule、`prepare.sh` 往往直接关页面。

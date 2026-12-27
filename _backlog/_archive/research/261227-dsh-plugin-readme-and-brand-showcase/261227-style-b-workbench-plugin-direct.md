---
topic: README 风格 B：DSH 工作台 / 能力增强插件直给型
intent: 拆解 DSH-better-sidebar、dsh-vision-toolkit、dsh-bottom-info-bar 与 dsh-market 等高星插件的务实直给写法，提供可直接仿写的根部 README 骨架。
---

# 风格 B：DSH 工作台 / 能力增强插件直给型（Pragmatic Plugin Direct）

## 一、风格画像与一句话气质

**「不绕弯子、不讲宏大愿景：先告诉你兼容哪个 DSH、一行怎么装、装完立刻多出什么好东西，配几张实打实的界面截图。」**

这是 DSH 插件生态里**星标最集中、转化效率最高**的务实派写法——读者默认已经知道 DSH 是什么，带着明确需求进来，只需要在半分钟内确认三件事：**能不能装在我这个版本？长什么样？怎么配/怎么排障？**

## 二、外部真实标杆拆解

- **`omdsh-dev/DSH-better-sidebar`**（~3.9k ⭐）— 深度改造侧栏与工作台的代表：
  - 兼容门槛极度靠前（直接写明需要 DSH `0.3.0-rc.1+`），紧接着一行 `dsh plugin --profile web add dsh-better-sidebar@latest`；
  - 贴心写上 **硬刷新提醒**（`Cmd/Ctrl + Shift + R`），消掉插件生态最高频的「装了没变化」issue；
  - 功能清单严格按**用户能感知的工作区模块**分类（文件树与可编辑预览、终端、Git 图、嵌入式沙箱浏览器、分栏标签），并列出第三方扩展 API 供其他插件对接；
  - 徽章干净：npm 版本、下载量、CI 状态、MIT License。
- **`Anionex/dsh-vision-toolkit`**（~900 ⭐）— 工具能力增强代表：
  - 开场一句话锁死核心体验（「贴图即问」），双语文档结构清晰；
  - 紧跟实时运行截图与前端还原对比效果，直观证明能力上限；
  - 透明列出工具清单、外部凭据配置步骤与限制项。
- **`songoao25/dsh-bottom-info-bar`**（~68 ⭐）— 极简局部 UI 增强代表：
  - 紧贴效果截图展示输入框下方单行替换条长什么样；
  - 直接给出设置入口路径（`Settings → Plugins → bottom-info-bar`）和自动保存行为说明，读者照着点就能用。
- **`dsh-market`**（~4.7k ⭐）— 安装双入口标杆：
  - 同时给出 **CLI 命令安装**与 **DSH 应用内 Plugins / 实验性市场订阅安装**两条路径，并明确说明校验与信任机制（`cordis.patch.yml` / `package.json` / commit SHA）。

## 三、视觉、品牌与结构配方

- **Logo / Hero**：可选（往往只需标题 + 一枚小图标，或直接文字开场），重心不在品牌排场而在信息密度。
- **徽章**：紧凑单行放在标题正下方（npm/Release 版本、下载量或 CI、DSH 兼容版本、License）。
- **双语**：标题下直接放 `English | 中文` 链接跳到另一份 README。
- **截图 / 图示**：1 张总览图或**改造前后（Before / After）对照图**，再加 1–2 张关键局部特写（如设置面板、替换后的底栏、分栏效果）。
- **安装与开发者入口**：**Install 放在最前排（前 25% 屏内）**，覆盖 CLI 与应用内 Plugins 页双路径 + 重启/硬刷新提醒；紧跟 Features 与 Configuration 速查表；排查/FAQ 与源码构建收尾。
- **生态互操作**：若有扩展槽位、服务 API 或与其他热门插件配合关系，单列一小节说明。

## 四、可直接仿写的根部 README 结构骨架（Blueprint）

````markdown
# dsh-your-plugin

> **一句话说清装完立刻得到什么**（例如：把 DSH 默认侧栏升级为支持分栏预览、编辑与终端的双面板工作台）。

[![DSH](https://img.shields.io/badge/DSH-%3E%3D0.3.0--rc.1-0f766e?style=flat-square)](...)
[![Version](https://img.shields.io/badge/version-x.y.z-blue?style=flat-square)](...)
[![License](https://img.shields.io/badge/license-MIT-green?style=flat-square)](LICENSE)

English | [中文](README.zh.md)

![Main UI Screenshot](path/to/main-screenshot.png)

## Supported Versions

- DeepSeek Harness: `>=0.3.0-rc.1 <0.4.0-0`
- Node.js: `>=24.x`

## Install

### CLI
```sh
dsh plugin --profile web add <package-or-tarball>
```
Restart `dsh` and hard-refresh your browser (`Cmd/Ctrl + Shift + R`).

### In-app Plugins page
Open **Settings → Plugins → Add plugin** and select the package/tarball.

### Verify
```sh
dsh --profile web --dump-config
```

## Features

- **模块 A（用户一眼看懂）**：简短说明能做什么 + 关键快捷键。
- **模块 B**：……
- **模块 C**：……

| Before | After |
|---|---|
| ![Before](path/to/before.png) | ![After](path/to/after.png) |

## Configuration

| Key / Path | Default | What it does |
|---|---|---|
| `plugin-id.optionA` | `...` | ... |

In the UI: **Settings → Plugins → your-plugin**.

## Troubleshooting & FAQ

- **装完界面没变化？** 重启 `dsh` 并执行硬刷新。
- **与其他插件冲突？** 说明回退机制或禁用开关。

## Ecosystem / Extensibility（可选）

简短说明暴露的槽位、API 或与同类插件的配合方式。

## Development

```sh
pnpm install && pnpm build && pnpm test
```

## License

[MIT](LICENSE) · Unofficial community plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).
````

## 五、适用场景 vs 不适用场景

- **最适合**：
  - 针对**已经在使用 DSH 的用户**、价值一眼就能说明白的功能增强插件；
  - 改造范围聚焦（如侧栏、底栏、视觉工具、搜索、市场面板）；
  - 追求最低阅读摩擦、最快完成安装转化。
- **不适合**：
  - 定位差异很大、需要解释「为什么我不是默认编程助手」的整套发行版；
  - 概念全新、不先讲清楚背景和心智模型用户就看不懂为什么要装的系统。

## 六、落地成本、维护开销与避坑提醒

- **落地成本**：低到中。不需要专门设计复杂宽幅 Hero，核心精力放在 1–3 张清晰的实拍图、准确的版本表和一行能跑通的安装命令。
- **维护开销**：低。功能迭代时只用更新 Features 条目、配置表和对应局部截图。
- **常见坑**：
  1. **漏掉硬刷新/重启提示**：DSH 插件装完不重启进程或不硬刷新浏览器，新手会直接以为装坏了；
  2. **缺少配置默认表**：只写「支持自定义」却不给默认字段和设置路径，用户还得翻源码；
  3. **过度简陋导致缺乏辨识度**：如果仓库体量其实很大（不只是小插件），纯直给型容易把深厚的产品壁垒压扁成一张普通功能清单。

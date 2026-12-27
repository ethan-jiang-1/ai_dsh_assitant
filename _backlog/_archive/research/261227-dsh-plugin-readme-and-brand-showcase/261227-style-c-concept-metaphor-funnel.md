---
topic: README 风格 C：概念隐喻 + Why 叙事转化漏斗型
intent: 拆解 kenz1117/dsh-engram 的「概念隐喻 + Why 对比表 + 流转图 + 诚实局限」叙事转化漏斗写法，提供可直接仿写的根部 README 骨架。
---

# 风格 C：概念隐喻 + `Why` 叙事转化漏斗型（Metaphor & Evidence Funnel）

## 一、风格画像与一句话气质

**「用一个好记的隐喻把抽象能力具象化，再用对比表、流转图、带标注截图和毫不遮掩的局限清单，一步步赢下专业读者的信任。」**

它的强项不是炫技排版，而是**严密的说服逻辑**——特别擅长推销那些「听起来有点像、但底层做法完全不一样」的硬核插件。读者顺着漏斗读下来，心里从「又一个类似插件？」变成「哦，它真的和别家不是一回事，而且连自己的短板都写清楚了」。

## 二、外部真实标杆拆解

- **`kenz1117/dsh-engram`**（~89 ⭐，本地长期记忆插件）— 本风格的教科书范本：
  - **品牌隐喻**：整篇围绕 *Memory Palace（记忆宫殿）* 组织（甚至连章节名都呼应：「目录即房间，路径即路线」），并配专属仓库 OpenGraph 主题头图，抽象的 SQLite + FTS5 + 向量检索立刻有了画面感；
  - **双语成对**：完整维护 `README.md` / `README.zh.md` 并在顶部互链，徽章覆盖 License、提交活跃度、npm 版本/下载、Issues 等；
  - **黄金转化顺序**：
    1. `Quick Start`（**双路径亮点**：除了标准 CLI `dsh plugin --profile web add ...`，还给了一段**「直接复制发给你的 DSH Agent 让它帮你装」的自然语言 Prompt**，以及装完如何调用 `engram_stats` 自检）；
    2. `Why this one`（**差异化对比表**：把「外置服务型方案」「扁平文件型方案」「本方案」逐项对比，一眼立住零外部服务、零 API Key、本地 SQLite 的护城河）；
    3. `How a memory flows`（机制流转图，先讲清数据怎么走再展开细节）；
    4. `Screenshots`（真实 Web 管理面板截图，且**突出界面元素语义**如作用域胶囊、待复审徽章、中英切换）；
    5. 目录结构 / 功能 / 工具清单 / 配置 / 工作原理（层层下钻，满足爱较真的技术读者）；
    6. `Known Limitations & Roadmap`（诚实交代做不到什么和后续计划，极大提升专业可信度）。

## 三、视觉、品牌与结构配方

- **Logo / Hero**：围绕一个统一隐喻定制简洁头图/Banner（如记忆宫殿、幕僚议事桌、保险柜等），标题下放精简功能徽章与中英切换。
- **核心叙事抓手（本风格灵魂）**：
  - **`Why this one` 对比表**：3–4 列（同类方案 A / 同类方案 B / 本项目），5–7 行真实可核验的技术与体验差异；
  - **数据/协作流转图**：用简洁 Mermaid 或 ASCII 图画出一条请求或一份数据怎么经过关键边界（如隔离门控、确定性复算、记忆沉淀）。
- **双安装路径**：标准 CLI 命令 +（若适用）一段直接贴给 DSH Agent 的安装 Prompt + 一句装完即验命令。
- **带标注截图**：截图下方用极短列表点名图中 3–4 个关键区域，不让读者自己猜界面上的胶囊、徽章是什么意思。
- **诚实收尾**：单设 `Known Limitations`（或「什么场景别用它 / 目前证明不了什么」），反而最容易让工程师群体产生信任感。

## 四、可直接仿写的根部 README 结构骨架（Blueprint）

````markdown
<div align="center">
  <img src="path/to/metaphor-banner.png" alt="Project Concept Banner" width="100%">
  <h1>Project Name</h1>
  <p><strong>核心隐喻一句话：像 XXX 一样工作的 YYY（零 XXX 依赖 / 原生集成 DSH）。</strong></p>
  <p>
    <!-- 4-5 枚精简高信号徽章 -->
  </p>
  <p><a href="README.md">English</a> | <a href="README.zh.md">中文</a></p>
</div>

## Quick Start

**Option 1 — CLI**
```sh
dsh plugin --profile web add <package-or-tarball>
```

**Option 2 — Let your DSH agent install it**
> Please install `<package>` into my `web` profile with `dsh plugin --profile web add <package>`, then remind me to restart and verify.

**Verify**
1. Restart DSH and check that **<Panel Entry>** appears in the sidebar.
2. Run `<check-command-or-tool>` to confirm everything is active.

## Why this one?

| 维度 | 常见做法 A（如外置服务/纯提示词） | 常见做法 B（如默认内置） | **本项目** |
|---|---|---|---|
| 部署与依赖 | 需要…… | …… | **纯本地，零外部服务** |
| 关键边界保证 | 仅靠 Prompt 约束 | 无隔离 | **结构级物理隔离 / 确定性校验** |
| 数据归属 | 云端黑盒 | 散落日志 | **可读本地文件 / 随时备份迁移** |
| 迁移与定制 | 改代码 | 难扩展 | **声明式配置** |

## How it works (Flow)

```mermaid
flowchart LR
  User["用户交代"] --> Front["统一入口"]
  Front --> Guard["边界门控 / 路由"]
  Guard --> Worker["隔离执行单元"]
  Worker --> Verify["确定性核验"]
  Verify --> Out["可溯源交付"]
```

## Screenshots

![Panel Screenshot](path/to/panel.png)

- **① 左上区域**：说明它解决什么问题。
- **② 中央区域**：……
- **③ 右侧区域**：……

## Core Concepts / Structure

用一张简短目录树或分层表解释核心隐喻如何映射到真实磁盘/概念（如「目录即房间，路径即路线」）。

## Features, Tools & Configuration

| 工具 / 配置项 | 默认 | 作用与边界 |
|---|---|---|
| `...` | `...` | `...` |

## Known Limitations

诚实列出 3–5 条当前真实边界（非运行时硬断网、哪些行为仍依赖模型能力、哪些尚未支持等）。

## Roadmap & License

- [x] 已具备核心闭环
- [ ] 下一步规划

[MIT](LICENSE)
````

## 五、适用场景 vs 不适用场景

- **最适合**：
  - 底层理念与常见竞品截然不同（如「物理隔离而非嘴上约束」「文件脑而非云向量库」「确定性复算而非模型自述」）；
  - 目标读者偏理性、爱挑刺（架构师、安全敏感团队、资深 DSH 玩家），需要证据链而不是口号；
  - 仓库本身沉淀了非常诚实的边界认知（写 `Known Limitations` 有真货可写）。
- **不适合**：
  - 极其简单的小工具插件（没必要画流转图和竞品对比表）；
  - 完全不想碰概念抽象、只想让小白用户 10 秒扫码就用起来的轻量伴生应用（见风格 D）。

## 六、落地成本、维护开销与避坑提醒

- **落地成本**：中。文字思考密度最高（要把差异化表和流转图提炼得极其锋利），美术投入反而适中。
- **维护开销**：低到中。对比表与架构流转图比 UI 截图更耐老化，只有核心机制变化才需修订。
- **常见坑**：
  1. **隐喻用力过猛**：生造一堆中二名词反而增加阅读门槛，好隐喻必须一秒自明；
  2. **对比表失真或拉踩**：不要编造对手短板，只写可客观核验的架构取舍差异；
  3. **先吹牛后打脸**：正文承诺「绝对安全/零幻觉」，结果 `Known Limitations` 里自己又否掉，必须前后口径一致。

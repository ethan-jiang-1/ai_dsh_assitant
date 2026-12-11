---
topic: 幕僚台开发态只借用开发者工具：对照官方插件页与本仓现状
intent: 让打开这个目录的人先看懂目标。检查器的机制与行号仍住同目录另两份材料
---

# 我们到底要干什么

## 0. 一句人话

开发幕僚台的时候，借用 DSH 已经随安装带上、默认关着的开发者工具来排障；发出去的幕僚台里，这个开关继续不存在。

| 事 | 它是什么 | 现在 | 这题的落点 |
|---|---|---|---|
| 开发者工具 | 看会话原始记录、每一步耗时、用 Chrome DevTools 看后端 | 已经挂在 `pnpm start -- --debug`，普通启动不挂，发行包里没有 | 把用法写进排障手册；让门禁真的拒绝检查器这三件进入发行 patch |
| 同一页上的其余实验插件 | 语音、自动审查、会话搜索、持久终端、LiveShare 等 | 幕僚台把整页藏了，一个都没挂 | 没有单独点名之前，不进开发 overlay，也不进发行包 |

同目录另两份是证据：[真身与接缝](261211-dev-only-experimental-plugins.md)、[源码机制](261211-experimental-vs-homegrown.md)。那两份从包名写起，先读这一份。

## 1. 为什么上一份看不出目标

它从包名和贴补丁写起，没有先说开发者工具已经挂在 `--debug`。幕僚台里也没有那一页「实验性插件」：产品把左栏「插件」和设置里的插件清单都关了（[`docs/contracts/product.md`](../../../docs/contracts/product.md) 对 `ui-plugin-manager`、`ui-settings-plugins`、`ui-settings-plugin-inventory` 的覆盖）。那一页是原装 DSH 的插件页。

检查器类实验包不进核心 patch、只进 dev overlay，是 [2026-11-29 的运行态留痕决定](../../../notes/implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md) 已经写明的。[`tools/dev/overlays/debug.overlay.yml`](../../../tools/dev/overlays/debug.overlay.yml) 里就是这三行。

## 2. 我们原来的情况

幕僚台是给管理者用的桌面代理，不是给人开发 DSH 插件的工作台。发行组合只用 DSH 正式发行闭包里的包，自己加上两行：`cabinet-host`（宿主 + 浏览器半场）和 `cabinet-roster`（名册与根会话），再加三档能力预设 `cabinet-general` / `cabinet-external` / `cabinet-sealed`。原生 `ui-sidebar` 与 `ui-workspace` 保留。出处：[`packages/dsh-smart-assistant/cordis.patch.yml`](../../../packages/dsh-smart-assistant/cordis.patch.yml) 文件头，台账在 [`docs/contracts/product.md`](../../../docs/contracts/product.md)。

面向高管的那一层，开发者开关是收起来的，不是没做到：

| 收起来的 | 为什么 |
|---|---|
| 插件页、插件清单、「更多工具」 | 高管桌面不放开发管理入口。命令行和 profile patch 仍然能管插件 |
| 四个编程预设（含 PTC）和预设下拉 | 避免桌面用户误选编程预设。默认档是 `cabinet-general` |
| 轨迹、人用侧栏终端、权限弹窗、`/export` 原始日志 | 把画布留给事项、交付和拍板。这个终端是 Web 组合默认就有的，和实验包「持久终端」不是同一个 |

原装 Web 组合已经默认挂着人用侧栏终端、日程、Agent 团队看板、Office 预览和计划模式。幕僚台留下日程和 Office 预览，关掉终端入口、团队开关和计划模式。

排障已经有自己的三档，写在 [`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md)：

| 档 | 谁 | 什么时候在 |
|---|---|---|
| 浏览器黑匣子 `@dsh-dev/tab-diag` | 每次 `pnpm start`，[`profile-patch-dev.yml`](../../../tools/dev/overlays/profile-patch-dev.yml) | 只有开发 home |
| `/cabinet-diagnostics` 与宿主日志 | 产品自己的命令，`diagnosticsCommand` 默认关，`--debug` 才开 | 产品里就有命令，开关在开发 overlay |
| 开发者工具三行 + 原生轨迹 `ui-trajectory` | 只有 `pnpm start -- --debug` | 只有开发 home |
| `pnpm diagnose` 离线复盘 | [`probes/diagnose/`](../../../probes/diagnose) | 不挂任何插件 |

这三档已经把「开发者能看」和「用户装了」分开。开发者工具不是缺的一块产品，是这条链上已经占着的一档。

手册里第二档的启动命令还是旧的 `pnpm start -- --fresh --patch …`（[`docs/guides/run-ops.md`](../../../docs/guides/run-ops.md) 第二节）。脚本现在把 `pnpm start -- --debug` 映到这份 overlay。这是文档没跟上，不是缺一个插件。

## 3. DSH 的插件是三层，不是一个市场

钉在 `dsh-v0.2.2-rc.5`（[`vendor/UPSTREAM.md`](../../../vendor/UPSTREAM.md)）。上游自己的分法写在 [`vendor/dsh/packages/experimental/README.md`](../../../vendor/dsh/packages/experimental/README.md)：**实验**指能力还可以改、可以撤，不是产品承诺；**可选**指要人显式打开；**官方**指项目在插件页上维护它。三个词互不决定。

| 层 | 是什么 | 幕僚台怎么对待 |
|---|---|---|
| 随 Web 装上的底座 `dsh-base` + `dsh-web-app` | 会话、工具、侧栏、设置。插件页不列它们 | 接过来用，再按产品台账关掉不该给高管看的入口 |
| 官方可选组合，`OPTIONAL_BUNDLES` 十六个 | 安装时已经下载，默认关。插件页上打开就是插一段 patch | 发行组合不写这些行。开发态只借用已经点名的那一档 |
| 按需另装，`ON_DEMAND_BUNDLES` | Claude Code 子智能体、Codex 子智能体。不在安装包的 dependencies 里，插件页「更多」的末尾能看见，但不打「实验性」徽章 | 不在这题里 |

名单正本：[`vendor/dsh/packages/util/official-bundles/src/bundles.ts`](../../../vendor/dsh/packages/util/official-bundles/src/bundles.ts)。插件页怎么排：[`vendor/dsh/packages/util/official-bundles/src/plugin-manager.ts`](../../../vendor/dsh/packages/util/official-bundles/src/plugin-manager.ts)。中文界面把这一区叫「实验性插件」（`ui-plugin-manager` 的 `extensionsTitle`）。

打开原装插件页时，主列表默认只有四张：语音输入、自定义插件索引、自动授权审查、变更请求与工作树。**开发者工具在「更多」里，不在主列表。** 持久终端和单独的 Git 工作树工具没有页面开关；持久终端也不打实验徽章。LiveShare、会话搜索、Ralph 默认连「更多」都不进，要用包名去添加。Codex 与 Claude Code 在「更多」末尾，没有实验徽章。

已经退役、启动时会从 profile 里拿掉的：`dsh-experimental-schedule-bundle`（日程已经进正式 Web 组合）、`dsh-experimental-agent-team-profile`。幕僚台另外关掉了输入栏上的 Agent Team 开关，因为它和「事项 + 隔离专席」撞车。

## 4. 这一页上每一项是干什么的

文案取各包 `locale/zh.json` 的标题与 `locale/en.json` 的说明，归类取上一节两个清单。「幕僚台」列是今天的事实，不是新决定。

| 界面上的名字 | 它让人能做什么 | 在哪 | 幕僚台 |
|---|---|---|---|
| 语音输入 | 本机 SenseVoice 把说话写进输入框 | 主列表 | 不挂。门禁已经点名禁止这个包进入核心 patch |
| 自定义插件索引 | 插件页多一个 Discover，从自己加的索引装插件 | 主列表 | 不挂。插件页本身已经藏了 |
| 自动授权审查 | 每次调工具前，另一次模型判断放行还是拦下 | 主列表 | 不挂。产品用三档物理隔离，并且关掉了原生权限弹窗 |
| 变更请求与工作树 | 会话旁边看 GitHub PR、本地改动和工作树 | 主列表 | 不挂。席位不改产品仓库 |
| 个性化推荐 | 回答下面出卡，提议做一个可保留的小页面或小工具 | 更多 | 不挂 |
| 开发者工具 | 会话日志、逐步统计、Chrome DevTools 看后端 | 更多 | **只在 `--debug`** |
| 思考过程机器翻译 | 把展开的 Think 翻成界面语言 | 更多 | 不挂 |
| 会话搜索 | 让模型搜同一工作区里更早的会话 | 默认不列出 | 不挂。产品用的是受控的 `session_recall`，门禁另外禁止把模型向的会话查询工具写进核心 patch |
| 随对话更新的标题 | 标题跟着整段对话改，不只看第一句 | 更多 | 不挂 |
| DSH 徽章技能 | 让交付物带上 powered by dsh | 更多 | 不挂 |
| Ralph 循环 | 另起一个新代理一轮轮做，直到目标达成或碰到上限 | 默认不列出 | 不挂。幕僚台的多轮是事项里的隔离专席 |
| DeepSeek 会话导入 | 把网站导出的聊天 ZIP 变成工作区会话 | 更多 | 不挂 |
| LiveShare 会话分享 | 把当前会话分给同事，对方可以在浏览器里看或改 | 默认不列出 | 不挂 |
| 持久终端 | 给模型一个可旁观、可接管、跨工具调用还活着的终端 | 插件页不列出，也没有实验徽章 | 不挂。产品另外藏起的是 Web 默认的人用侧栏终端，不是这一包 |
| Git 工作树 | 让模型建一个工作树再继续，当前检出不动 | 插件页不列出 | 不挂 |
| Claude Code / Codex 子智能体 | 把一件事交给外部编程代理，用它们自己的登录 | 更多的末尾；无实验徽章；不在安装包里，要另装 | 不挂。专席走幕僚台自己的隔离子代理 |

浏览器操作（Playwright / Chrome DevTools MCP / Stagehand）不在这一页的开关里。上游把它们留在页外，因为要额外的运行时或外部可执行文件。门禁已经点名禁止把浏览器工具和 Playwright 那一条写进核心 patch。同一目录里还有 hooks、webhook、OAR 外部子智能体、Python PTC、回答下方的操作卡，以及在浏览器里跑整棵 harness 的包。它们都不是这一页的开关，这题不收。名单在 [`vendor/dsh/packages/experimental/README.md`](../../../vendor/dsh/packages/experimental/README.md)。

## 5. 两件已经在做的事，还差什么

**开发者工具已经是开发态第二档。** 普通 `pnpm start` 只多一个浏览器黑匣子。加 `--debug` 才挂会话检查、逐步统计、抓网络的检查器，并把原生轨迹解禁。`captureFetch` 会抓请求内容，所以它留在这一档，不进每次启动。这个选择仍然成立，不用再讨论要不要「默认打开开发者工具」。

**发行包今天确实没有这些包。** 核心 patch 和 headless patch 都没写检查器。缺的是一道检查：名单在 [`checks/gates/composition.ts`](../../../checks/gates/composition.ts) 的 `FORBIDDEN_CORE_PACKAGES`，守的是另一组：会话查询工具、浏览器、语音输入、目录选择、办公套件。检查器三件不在里面，而且这道检查只扫核心 `cordis.patch.yml`。有人把它们写进发行 patch，`pnpm verify` 不会响。

所以这一行若要落地，就是两件小事，都还没做，也还没立卡：

1. 排障手册改成现在的 `pnpm start -- --debug`，并写明这一档看什么、普通启动看什么。
2. 把检查器三件的包名写进核心 patch 的禁止名单，扫描面包上 headless patch。

## 6. 这一轮没改什么

没改 overlay，没改门禁，没改核心 patch，没改 `vendor/dsh`，没有立实施卡。浏览器里的侧栏仍然没有点开确认。本机已装 CLI 的版本字符串也是 `0.2.2-rc.5`，没有拿它和钉住的 git SHA 做字节对照。

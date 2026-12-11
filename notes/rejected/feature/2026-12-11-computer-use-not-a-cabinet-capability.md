# Agent Note: Computer Use 不是幕僚台能力，也不进开发 overlay

Status: rejected — Computer Use 让席位操作整台 Mac，穿破工作台路径围栏，且只挂在已禁用的 PTC 上，不是幕僚台的能力，也不进开发 overlay

## Problem

DSH 插件页「更多」里有一项 Computer Use：给已有和新建的 PTC 会话加上操作这台 Mac 的能力，要求切到 PTC，并授予辅助功能与屏幕录制。它和「开发者工具」排在同一区。维护幕僚台的人看到开发 overlay 已经挂了检查器，很容易把官方那三行一起贴进 `tools/dev/overlays/debug.overlay.yml`，当成排障加强。

幕僚台做的是工作台目录里的事项、文件、日程和隔离专席。席位能看到的路径由围栏限定，全局切换工作目录是关掉的，编程预设 PTC 也是关掉的。现行契约见 [`docs/contracts/product.md`](../../../docs/contracts/product.md)。

## Proposal

（被否决的方案原样保留。）把官方 Computer Use 三行放进开发 overlay，让开发态的席位能操作这台 Mac：

1. 原样贴上官方行，`agentPreset: ptc`，并在同一份 overlay 里重新打开 `preset-ptc` 和预设切换；
2. 不打开 PTC，把 `agentPreset` 设成 `false`，工具直接挂到宿主，`cabinet-general` 也看得到。

## 否决理由

1. **它不是排障面。** 开发者工具只读会话记录、耗时和 Cordis 运行时。Computer Use 改的是模型能对这台电脑做什么：看屏幕、点按钮、操作窗口。幕僚台的交办发生在工作台目录里，不需要点这台 Mac 的界面。
2. **它穿过路径围栏。** 产品禁用全局 `tool-working-directory`，就是不让席位换个工作目录走出围栏。辅助功能加屏幕录制让席位以登录用户的身份看到并点击屏幕上的其他应用，包括围栏外的窗口和屏幕上的凭据。三档物理隔离拆开的「私密数据 / 不可信外部输入 / 外发与 Shell」会叠成一条：席位等于当前登录用户。
3. **官方接法在现行组合上不成立，让它成立的两条路都和产品反着。** 工具只注册给当前预设为 `ptc` 的会话；`agentPreset: false` 则不看预设、直接挂到宿主。幕僚台把 `preset-ptc` 和预设切换都关了，就是不让桌面用户进编程预设。为了让这个工具出现而重新打开 PTC，或者让每个席位（含外联档与封存档）都能操作整台电脑，都是在开产品明确关掉的口子。

开发者工具仍只在 `pnpm start -- --debug` 挂上。那一档的决定见 [运行态留痕与多席现场还原诊断](../../implemented/feature/2026-11-29-native-runtime-observability-and-diagnostics.md)。

## Alternatives considered

- **原样贴官方三行，保持 PTC 禁用**——否决。组合能解析，席位上不出现工具，用户也切不到 PTC。贴上去只占一个开关的位置，不产生能力。
- **开发态重新打开 PTC，专门给 Computer Use 用**——否决。编程预设是面向桌面用户关掉的，不因为一个幕僚台用不上的能力在开发 home 里放回来。
- **`agentPreset: false`，让现行席位直接操作这台 Mac**——否决。这是把整屏控制挂到默认档，和路径围栏、三档隔离相反。
- **当作发行功能，写进核心 patch**——否决。插件页本身已经藏起来，高管桌面没有这个开关；实验包也不进发行闭包。

## 重启条件

1. 产品契约改成某一席的职责就是操作工作台目录以外的本机应用，并且该席的清关按整屏辅助功能与屏幕录制单独设计，而不是路径围栏。
2. 上游把 Computer Use 改成只绑定用户点名的一个窗口，并且工具注册不再要求当前预设为 `ptc`。

在这两条出现之前，把官方三行贴进开发 overlay、在开发态重新打开 PTC、或把 `agentPreset` 设成 `false`，都还是这条被否决的路。

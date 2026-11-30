---
topic: 本仓 notes/ 的三类腐化（现态漂移、入口堆积、废弃噪声）的成因与防线
intent: 给「把 notes 做成高信噪比决策记忆」这轮改造一个共同前提：三怕各自的机制、可复核的证据，以及选定的教义
---

# notes 的三类腐化：机制、证据与教义

## 问题

`notes/` 已按上游 `vendor/dsh/.agents/notes/` 的整体形状重建（生命周期 × class、强制备选、冻结封条、门禁 16）。三个月后它会不会退化成一个越积越多的博客？具体怕三件事：

1. note 与真正上线的东西（代码 + 提示词）不一致，同步不起来；
2. 入口是 issue/bug 卡，写卡的是不同的 Coding Agent，良莠不齐；「什么进 note」没有可比判据，于是简单累加；
3. 迭代久了有大量已废弃的内容留在活跃区，信噪比下降。

## 结论先说

三件事是同一个根因的三个切面：**上游移植过来的是容器（形状），不是执行者（判断）**。容器上的红灯照常亮，判断那一半没有执行者，于是三件事同时发生。修补的教义只有一句：

> **note 只拥有两样东西：不可核验的理由，和可核验的锚。** 凡描述「现在是什么」的句子，要么带上锚，要么不许存在。

「保持同步」是不可执行的义务；「引用一个存在的东西」是可机械检查的引用。前者靠人记得，后者靠门禁。

## 一、上线物没有单一身份

要判断 note 能锚在哪，先要认准 DSH 插件的形态：

- 插件不是一个文件树，是一个 `name` / `inject` / `apply` 的函数，由 loader 推进运行时；
- **组合是运行时算出来的，不存在「最终 cordis.yml」**：`cordis.patch.yml` 只是 patch，某档席位究竟有什么能力，唯一真相是 `--dump-config` 的输出；
- 三个不变量（组合确定性、所有权边界、状态一次性）说明能力边界在**进树前**就算完了，文档不参与。

所以本仓「上线的智能体」是四层叠加，其中三层是提示词：

| 层 | 载体 | 形态 |
|---|---|---|
| 组合 | `cordis.patch.yml` 的 plugin id / preset id | 代码 |
| 人格 | preset 的 `persona.prefix`、`packages/dsh-smart-assistant/seeds/default-showcase/advisors/` | 提示词 |
| 技能 | `packages/dsh-smart-assistant/presets/assistant/skills/*/SKILL.md` | 提示词 |
| 工具 | `cabinet_ask` / `cabinet_calc` / `cabinet_open_matter` 及 description | 提示词 + 代码 |

改一行 persona、删一个 skill 目录、改一句 tool description，都不会碰 note 引用的任何路径，但会让 note 的断言失效。**note 无法锚在「上线物」上，只能锚在可核验面**：composition id、preset id、skill 名、tool 名、owner 契约文件。

## 二、五种漂移面，只有一种是可机械判的

在本仓 11 篇 implemented note 上实测：

| 漂移面 | 形态 | 实测 | 能否机械判 |
|---|---|---|---|
| 路径与链接 | note 引用的仓内路径已不存在 | 6 条死引用，分布在 4 篇（含当天新写的采纳 note） | 能 |
| 门禁号→内容 | 「门禁 7 守住 2,500 行」；号不变、内容变 | 27 处门禁号引用，分布在 9 篇 | 部分（号存在，内容不可判） |
| 数字 | 「N 行 / N 篇 / N 条」随重跑失效 | 30+ 处；采纳 note 自己记了行数增量 | 不能（正则逼近中文散文会同时误报与漏报） |
| 组合面 | preset / tool / skill 改名或语义变化 | note 引 `cabinet_ask`、`tool-schedule`，不参与门禁 4/8 | 不能 |
| 决定本身 | 决定被推翻但旧 note 未取代 | 靠人 | 不能 |

路径这一层此前**完全无人检查**：门禁 13 的 `markdownFiles` 只含 4 个 notes 规则文件与 `docs/**`（`checks/verify/run.mjs` 的门禁 13），note 正文既不在链接扫描里，也不在反引号路径扫描里。证据是同一时刻的两个事实：6 条死引用存在，而 `node checks/verify/run.mjs --fast` 输出 16/16 全绿。

复现（修复前）：

```sh
grep -rhoE '`(packages|docs|notes|_backlog|vendor|tests|checks|tools|probes|\.agents)[A-Za-z0-9_./-]*`' notes/implemented | tr -d '`' | sort -u
# 逐个 test -e，6 个不存在
```

## 三、上游制度成立的两个前提，本仓都不完全具备

上游的洞察是准的：**形状硬、判断软**。位置 / 骨架 / 封印有红灯；写不写、写得对不对、何时忘，靠校准过的判据加人读。它自己承认没有存在性门禁、也没有质量门禁，用「明文豁免 + 事后归档」控成本。这套闭环需要两个前提：

- **有周期性执行者。** 归档四分法再准，也得有人按它走。本仓的触发只有一条：写新 note 时做取代巡检（`notes/AGENTS.md`）。不写新 note，语料永不体检。
- **入口不是 bug 驱动的。** 上游 `implemented/` 296 篇里 `bug-fix` 只有 11 篇（3.7%）。本仓的入口恰好是 issue/bug 卡。

于是「准入门槛」被降级成「关闭卡时选哪个去向」：`_backlog/AGENTS.md` 的 `去向` 五个值里三个指向 notes，而关闭卡之前的动作里**没有一步叫「这条决定是否已被某篇 note 拥有」**。异构 agent 的判断不可比，两种口径都合法，且没有任何记录能事后分辨——这才是「良莠不齐」的机制，不是 agent 本身。

## 四、噪声的形态是「旧指针还在指」

不是旧文件没删，而是指向它的句子还活着。实测：`_backlog/triggers.md` 有一行仍在生效的裁决「notes 扁平结构 · 维持扁平 · 触发条件 ~15 篇 · 家 = `notes/README.md` §二」，而 `notes/README.md` **没有 §二**，全仓也没有任何地方记过这条决定与理由。一条决定，家是空的，指针还在。

归档机制买的是「冻结不可篡改」，代价是归档后的事实再也修不了；更便宜的「删除」路径（`notes/README.md`「先判删除，再判归档」）没有触发条件——没人会为判断一篇是不是「纯机械」去重读三个月前的 note。上游有个反直觉的洞察：**冻结层越硬，活跃区越敢删**；本仓的冻结层是硬的，但活跃区没有删除的触发器，所以「敢删」用不上。

## 五、教义落成四片

| 片 | 动作 | 卡 |
|---|---|---|
| M1 现态引用 | `implemented/` 正文的仓内路径与相对链接必须解析；不得指向 `_backlog/`、`proposed/`、`archived/{class}/`（折进门禁 16） | 已落地，见 [`261130-notes-live-reference-gate.md`](../../_archive/settled_issues/261130-notes-live-reference-gate.md) |
| M2 准入 | 去向默认 `none`；写 note 前必答「现有 note 是否已拥有该决定」；bug 卡默认不写 note | [`261130-note-intake-owner-first.md`](../../issues/261130-note-intake-owner-first.md) |
| M3 存量 | 11 篇按纪元切分的 note 按「一条决定」重切：合并、拆分或删除 | [`261130-notes-signal-to-noise-remediation.md`](../../issues/261130-notes-signal-to-noise-remediation.md) |
| M4 遗忘 | 给四分法一个执行者：阶段收口的体检、触发器有真家、删除有触发条件（已落地） | [`261130-notes-forgetting-cadence.md`](../../_archive/settled_issues/261130-notes-forgetting-cadence.md) |

## 被否决的路线

- **靠门禁禁止 note 里的数字。** 判据对，但正则逼近中文散文同时误报（`Day-0 行为` 读成「0 行」）与漏报（`1,000 行以内` 漏掉），且同句任意一个路径就能静默通过；只会训练出「加个路径让它闭嘴」。留在判据侧。
- **加第四层目录分桶。** 上游已论证：放弃第四层换来「分类只有一套且有校验收口」；browse 在小规模是两条路，在当前规模已退化成 grep。真要放开，先开 `proposed/architecture` 记裁决与重开条件，不在改造中顺手做。
- **要求每次改动都带 note（存在性门禁）。** 会把成本推给归档纪律，形成昂贵的循环；上游用「明文豁免 + 事后归档」替代它，我们沿用，但补上事后那一步的执行者。

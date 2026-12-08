# Agent Note: client 契约层保持手写 type-only 镜像

Status: implemented

## Problem

客户端 Layer 0 的 `packages/dsh-smart-assistant/src/client/contract/contracts.ts`（14 个接口）描述本插件消费与提供的宿主面：槽位注册、右栏页签与引导、命令、目录列表视图、主题 token，以及 `ClientContext` 本身。

ts-02 落地 client 三层拓扑时，计划把这些接口「替换为从 `@deepseek-ai/dsh-client-*` 的 `.d.ts` 直接 `import type`」，理由是手写镜像会随上游漂移。该计划在 ts-02 收口时未落地、也无记录：客户端至今 0 处自 `@deepseek-ai/*` 的 `import type`，镜像文件仍是唯一真源（ts-02 中只做形态整理，符号数 16→14，删去 `ClientRequire` 与 `ModuleLoaderFacade`）。一份写着「应该替换」却无人执行、也无从判断是否仍成立的计划，会把下一位维护者引入两条错路：把它当漏项重做一遍，或误以为镜像已被上游类型取代。

## Decision

`contract/contracts.ts` 的手写 type-only 镜像就是 client 的契约边界，不是一项悬而未决的移植工作。

判断依据来自实测，而不是偏好：

1. 工具链不是障碍。在 client 编译叶（`packages/dsh-smart-assistant/tsconfig.client.json`，显式 `paths: {}`、`types: []`）写一个自 `@deepseek-ai/dsh-client-ui-slots` 的 `import type`，`tsc --noEmit` 零错——包解析与类型声明都可用。
2. 但镜像里的契约没有上游真身。右栏页签（`SidebarRightTabDefinition` / `SidebarRightTabInfo` / `SidebarRightTabActions`）、`SlotsRegistry`、`CommandContribution` 这类名字在 vendor 客户端 `.d.ts` 与源码中都不存在；上游以 SlotMap 键与槽位名暴露能力，不导出这些结构类型。把不存在的类型写成 `import type`，只能靠断言桥接回镜像，等于把一处声明变成一处声明加一层债务。
3. 上游改名由运行时守卫抓，而不是靠类型导入。SlotMap 键与槽位名的漂移由 Gate 8c/8d 与 `tests/client/` 的真实槽位组装用例拦截；`ClientContext` 的成员形状由 Gate 2 的 `protocolConstantSyncProblems` 与客户端装配用例兜底。类型导入无法覆盖这些运行时契约。

## Consequences

- 新增客户端契约时，先在 `contract/contracts.ts` 声明结构，再由 `board/`、`reader/`、`panels/`、`conversation/` 各域消费；镜像就是本插件对宿主面的单一描述，域代码不得就地复制第二份。
- 该文件的任何改动都属于契约变更：需要同时检查 Gate 8c/8d 与 `tests/client/` 的槽位装配用例，而不是只改类型。
- 上游若真的导出这些契约，本 note 的前提被证伪；届时先修正本 note 的 `## Decision`，再谈替换，而不是直接改代码。
- 与 [薄宿主结构不变量与真接缝验证](2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 的客户端分层条款是同一条边界的两侧：那份记录槽位、样式与根级单主权的结构守卫，本记录 Layer 0 契约类型的来源。

## Alternatives considered

- **直接从 `@deepseek-ai/dsh-client-*` `import type`**：看似消除漂移，但上游没有这些契约名；可行形态只剩 `as unknown as` 桥接，与「消除漂移」的目标背道而驰，并把 client 叶的类型图锚死在 vendor 的声明布局上。
- **删掉镜像，各域就地内联结构类型**：同一份宿主面结构会散成多份副本，漂移从「一处可审的镜像」变成「多处各自演化」，更差。
- **以上游类型为唯一真源并生成镜像**：上游没有生成入口，且本仓禁止把 `vendor/dsh` 当构建期输入；为一条只读结构声明引入跨仓生成链，成本高于收益。

## Testing

- `pnpm exec tsc --noEmit -p packages/dsh-smart-assistant/tsconfig.client.json` —— client 叶零错，证明叶内类型解析可用（镜像并非被迫）。
- `pnpm lint` —— 0 warning / 0 error。
- `pnpm verify` —— Gate 2（协议常量与客户端反模式）、Gate 8c/8d（槽位目标与 `--dsw-*` token）与 Gate 16（本 note 的格式、入链与正文引用）全绿。

# Agent Note: client 契约层保持手写 type-only 镜像

Status: implemented

## Problem

客户端 Layer 0 的 `packages/dsh-smart-assistant/src/client/contract/contracts.ts`（14 个接口）描述本插件消费与提供的宿主面：槽位注册、右栏页签与引导、命令、目录列表视图、主题 token，以及 `ClientContext` 本身。

ts-02 落地 client 三层拓扑时，计划把这些接口「替换为从 `@deepseek-ai/dsh-client-*` 的 `.d.ts` 直接 `import type`」，理由是手写镜像会随上游漂移。该计划在 ts-02 收口时未落地，记录的成因一度写作「上游不导出这些结构类型」——实测为假（见下）。一份理由错误的计划比没有计划更坏：它会让下一位维护者要么把它当漏项重做一遍，要么误以为镜像已被上游类型取代。

## Decision

`contract/contracts.ts` 的手写 type-only 镜像就是 client 的契约边界，不是一项悬而未决的移植工作。

判断依据来自实测，而不是偏好：

1. 工具链本身不是障碍。在 client 编译叶（`packages/dsh-smart-assistant/tsconfig.client.json`，显式 `paths: {}`、`types: []`）写一个自 `@deepseek-ai/dsh-client-ui-slots` 的 `import type`，`tsc --noEmit` 零错——对该包而言包解析与类型声明都可用。
2. 真正的障碍是依赖面，不是上游缺失。上游**确实**导出镜像里的这批契约名：`SidebarRightTabDefinition`、`SidebarRightTabInfo`、`SidebarRightTabActions` 由 `@deepseek-ai/dsh-client-ui-sidebar-right` 的 `client/index.d.ts` 导出，`CommandContribution` 由 `@deepseek-ai/dsh-client-ui-commands` 的同一位置导出；这一批里只有 `SlotsRegistry` 在上游确无真身。可是这两个包都不在 `packages/dsh-smart-assistant/package.json` 的 `peerDependencies` 中，client 叶又显式置 `paths: {}`，因此 `import type` 在解析阶段就失败。替换镜像的前提是先把这两个包纳入依赖面——那是 Gate 6 守卫的依赖形状变更，需要独立裁决，不属于契约层整理。
3. 上游改名由运行时守卫抓，而不是靠类型导入。SlotMap 键与槽位名的漂移由 Gate 8c/8d 与 `tests/client/` 的真实槽位组装用例拦截；`ClientContext` 的成员形状由 Gate 2 的 `protocolConstantSyncProblems` 与客户端装配用例兜底。类型导入无法覆盖这些运行时契约。

## Consequences

- 镜像与上游的同名声明保持形状一致，以 `@deepseek-ai/dsh-client-ui-sidebar-right` / `-ui-commands` 的声明为准：`SidebarRightTabDefinition` 的 `priority` 是**可选**的，并携带 `multiple?` 与 `keepMounted?`。每次改 `contracts.ts` 的结构，顺手核对字段集合与可选性——「手写镜像」的唯一代价就是这一步，不能省。
- 新增客户端契约时，先在 `contract/contracts.ts` 声明结构，再由 `board/`、`reader/`、`panels/`、`conversation/` 各域消费；镜像就是本插件对宿主面的单一描述，域代码不得就地复制第二份。
- 该文件的任何改动都属于契约变更：需要同时检查 Gate 8c/8d 与 `tests/client/` 的槽位装配用例，而不是只改类型。
- 与 [薄宿主结构不变量与真接缝验证](2026-12-05-thin-host-structural-invariants-and-true-seam-verification.md) 的客户端分层条款是同一条边界的两侧：那份记录槽位、样式与根级单主权的结构守卫，本记录 Layer 0 契约类型的来源。

## Alternatives considered

- **直接从 `@deepseek-ai/dsh-client-*` `import type`**：「上游不导出这些类型」曾经是本 Note 的理由，实测为假。真正挡住它的是依赖面（`dsh-client-ui-sidebar-right` 与 `dsh-client-ui-commands` 未进 `peerDependencies`）与 client 叶的 `paths: {}`。可行路径只有先改依赖面再替换；绕开依赖面就只能靠 `as unknown as` 桥接，那等于把一处声明换成一处声明加一层债务。
- **删掉镜像，各域就地内联结构类型**：同一份宿主面结构会散成多份副本，漂移从「一处可审的镜像」变成「多处各自演化」，更差。
- **以上游类型为唯一真源并生成镜像**：上游没有生成入口，且本仓禁止把 `vendor/dsh` 当构建期输入；为一条只读结构声明引入跨仓生成链，成本高于收益。

## Testing

- `pnpm exec tsc --noEmit -p packages/dsh-smart-assistant/tsconfig.client.json` —— client 叶零错，证明叶内类型解析可用（镜像并非被工具链逼出来的）。
- `pnpm lint` —— 0 warning / 0 error。
- `pnpm verify` —— Gate 2（协议常量与客户端反模式）、Gate 6（依赖姿态、运行时装订版本与 `engines`）、Gate 8c/8d（槽位目标与 `--dsw-*` token）与 Gate 16（本 note 的格式、入链与正文引用）全绿。

---
status: 已结
opened: 2026-12-17
---

# 推敲：静默运行铁律——启动与运行态不把自找的授权弹窗丢给用户

> 立卡：2026-12-17 ｜ 状态：已结 ｜ 类型：Task ｜ 可关闭：是 ｜ 毕业：做现在 ｜ 去向：implemented ｜ 授权：用户本轮委托（2026-12-17：「你是这个项目的owner，你来决定吧，我只是要求那个用户体验那块」「极端情况还是容许要求用户授权的」） ｜ 审查：agent — `vitest run tests/checks/frozen-journeys-core.test.ts` 9/9、`pnpm e2e` 12/12（`approvalAsks=0`）、`pnpm check` build/typecheck/lint/dup 绿 + 889/890（失败单例单独重跑 11/11）、`pnpm verify` 16/17（既有 Gate 11 `_dist/安装手册.md` provenance 红，未触 `packages/dsh-smart-assistant/src/host/ifc-hooks.ts`） ｜ 结案：2026-12-17

**问题与期望结果：** 目标用户是企业管理者与独立高管，不是开发者。插件启动（安装 / bootstrap / 首次开档 / 启动脚本）或运行态（主理人、席位、子代理、例行事务）的任何一次动作，只要把 DSH 原生沙箱授权弹窗摆到用户面前，用户看到的就是一个英文、技术化、突然出现、不知道怎么选的对话框，任务当场卡住。期望：把「不把自找的授权丢给用户」从零散补丁升成一条设计原则；插件自行发起的操作一律先落在 DSH 不再询问的受管根内；只有极少数有意、中文可懂、可审计的例外才请求用户授权。

**当前情况：**
- 技术事实已有所有者：[跨库任务在目标库的 workspace 里开会话](../../../notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md) 确立「DSH 写根是会话 `header.cwd`」，并明确写下「没有门禁覆盖这条规则」。
- 零散缓解已有：`WriteApprover` 对已授权根内 `write`/`edit` 五条件静默放行；`isPreAuthorizedWriteTarget` 对已授权根内写预算溢出自动放行；`ui-permission` / `permission` 覆盖禁用（避免误切沙箱）；安全契约有「硬拒先于审批卡」「防误弹窗」。
- 但没有一处是总原则：产品契约没有它、根 `AGENTS.md` 没有它、没有为什么它重要的决策记录、没有可观察的回归断言；新设计仍可能自找弹窗。
- 用户边界已给：只提出用户体验要求；**极端情况仍允许请求用户授权**；其余设计裁决交 owner。

**未决问题：** 无。owner 已按本轮委托定案（见方案）；剩余工作是切片落地与取证。

**下一步：** 已结案归档；后续把某条具体流程推进审批弹窗的设计判断以本原则为准。

## 已知与未决

- **历史 ADR 与否决边界核对**：已查 `docs/contracts/product.md`、`docs/contracts/security.md`、`docs/policy.md`、[跨库写根 note](../../../notes/implemented/process/2026-12-01-cross-repo-audit-workspace-root.md)、[Sentinel ToolPolicy note](../../../notes/implemented/architecture/2026-12-13-sentinel-tool-policy-and-companion-seams.md)、[Lite-IFC 与前台主理人 note](../../../notes/implemented/feature/2026-11-28-personal-agent-progressive-cabinet.md)、`notes/rejected/` 与 [`_backlog/triggers.md`](../../triggers.md)。没有否决项冲突；本次是上层产品原则，与写根 note 部分重叠：两者互相链接、保持活跃，不互相取代。
- **不是安全边界变更**：设计内安全审批（Lite-IFC 跨密级外发、Sentinel `external-approval`）保留；`WriteApprover` 五条件不扩面；不改 `vendor/dsh`、不改 pin、不碰沙箱策略与 profile。
- **开发/测试入口**（`pnpm start` / e2e / 探针）不是第二套根：它们本就在仓库 workspace 内运行；原则面向用户会实际触发的安装/启动/运行路径。
- 边界措辞：规则是「默认零自找授权 + 有意的例外」，不是「永不请求授权」。

## 方案与取舍

**原则（定义住 `docs/contracts/product.md` P0，别处只链接或落安全侧）：**

1. 启动与运行态，插件自行发起的读写、执行一律先落在 DSH 不再询问的受管根内：会话 workspace（`header.cwd`）、`<cabinetHome>/` 与 `<deskDir>/`、显式配置的 `authorizedDirs`。
2. 方案的某一步越出这些根，就改设计（在目标 workspace 开会话、产物落 workspace/desk、走宿主门面/工具、或事先在配置里声明根），**不把「点允许」做成正常流程的一步**。
3. 例外只允许：用户明确要求的根外操作（当轮、一次性）；设计内安全审批（Lite-IFC 跨密级外发、Sentinel `external-approval`）；极端且无安全替代路径、不可逆/高影响的一次性操作。例外必须有意、中文可懂（说明原因与后果）、可审计；常规流程不得依赖例外。
4. 不放松沙箱：禁止 `danger-full-access`、放宽 profile 或通用自动放行；硬拒永远先于审批卡。

**落点：**
- `docs/contracts/product.md` 产品初心升 P0「静默运行（零自找授权）」，`docs/README.md` 路由同步 P0–P3；
- `docs/contracts/security.md` 第 1 节「双防线挂载与防误弹窗」回指本原则的安全侧边界；
- 根 `AGENTS.md` 第 12 条常驻硬规则（入口文案与标题同步改「十二条」）；
- 新 Agent Note（`notes/implemented/feature/2026-12-17-quiet-runtime-no-self-inflicted-approval.md`）拥有 why 与备选；它与写根 note 互链，产品/安全契约原地挂链；
- 机械守卫：冻结旅程（`J1–J12`）完成后扫描会话 JSONL，出现任意 `approval/asked` 原生授权事件即红；配套单测负例。不新增静态文本门禁。

**被否决的备选：**
- 把原生审批弹窗翻译/美化：仍要求用户在不知情下作授权决策；原生 UI 不在本仓维护面。
- 通用自动点允许 / `danger-full-access` / 放宽 profile：显权限爆炸半径，击穿安全契约。
- 静默拒绝越界：把惊吓换成莫名失败，极端场景该问还得问。
- 只写合同、不升常驻规则：正是当前点状补丁状态，会继续复发。
- 禁掉 DSH 审批服务或隐藏全部审批 UI：会杀死设计内跨级安全审批。
- 强制所有会话 cwd 固定为 desk：破坏跨库任务，且 DSH 会话内改不了写根。

## 外部结果三要素

- **触发**：owner 在开发/运行中反复撞到 DSH 原生沙箱授权弹窗，要求把它定义成原则性质的东西；用户仅要求用户体验这块，并同意极端情况仍可请求授权。
- **用户得到**：一条有明确家、有常驻规则、有决策记录、有可观察断言的「静默运行（零自找授权）」原则——未来任何插件设计先回答「操作落在哪个受管根」，而不是把授权弹窗留给非技术用户。
- **完成条件**：验收标准 1–5 有真跑证据；切片台账全绿；`docs`/`AGENTS`/`notes`/issues 门禁通过。

## 验收标准

| # | 行为 | 类别 | 输入/状态 | 通过信号 | 负例/恢复 | 证据 owner |
|---:|---|---|---|---|---|---|
| 1 | 原则唯一家 | 文档 | `docs/contracts/product.md` | P0 段成文，覆盖受管根、改设计、例外、不放松沙箱；`docs/README.md` 路由同步 P0–P3 | 任一成文缺失即不关 | `pnpm verify` |
| 2 | 安全侧不越权 | 安全 | `docs/contracts/security.md` | 「防误弹窗」回指 P0 且保留既有设计内审批与 `WriteApprover` 五条件 | 表述成「放宽授权/通用自动放行」即不关 | `pnpm verify` |
| 3 | 常驻规则可见 | 文档 | 根 `AGENTS.md` | 硬规则第 12 条存在、短、带指针；入口文案与标题为「十二条」 | 条数或指针漂移即不关 | `pnpm verify` Gate 13/16 |
| 4 | 决策理由可追 | 文档 | 新 note + 活拥有者入链 | `implemented/feature` note 含 Problem/Decision/Alternatives/Consequences，产品/安全契约挂链，写根 note 与新 note 互链 | Gate 16 红即不关 | `pnpm verify` |
| 5 | 零弹窗回归断言 | 测试 | `J1–J12` 冻结旅程 + 单测负例 | 旅程运行后会话 JSONL 零 `approval/asked`；注入一条 `approval/asked` 的单测红并点名 | 断言退化为静默跳过即不关 | `pnpm test:checks` + `pnpm cdp:journeys` |

## 切片台账

| 片 | 状态 | 证据 |
|---|---|---|
| S1 原则入合同与常驻规则（product P0 / security 回指 / AGENTS 12） | 完成 | `docs/contracts/product.md` P0、`docs/contracts/security.md` 第 4 点、`docs/README.md` P0–P3、根 `AGENTS.md` 第 12 条；`pnpm verify` Gate 13/15/16 ok |
| S2 决策 Note + owner 入链 + 写根 note 互链 | 完成 | `notes/implemented/feature/2026-12-17-quiet-runtime-no-self-inflicted-approval.md`；product/security 契约决策正本入链、写根 note 与新 note 互链；Gate 16 ok |
| S3 冻结旅程零 `approval/asked` 断言 + 负例单测 + testing/probes 文档同步 | 完成 | `probes/cdp/frozen-journeys-core.ts`、`probes/cdp/webui-frozen-journeys.ts`、`tests/checks/frozen-journeys-core.test.ts`、`docs/testing.md`、`probes/cdp/README.md`；`vitest` 9/9、`pnpm e2e` 12/12（`approvalAsks=0`） |
| S4 最小证据与门禁 | 完成 | `pnpm check` build/typecheck/lint/dup 绿，测试 889/890（`tests/client/assembled-web-boot.spec.ts` 单例超时，单独重跑 11/11 绿）；`pnpm verify` 16/17（既有 Gate 11 `_dist` provenance 红，未触该文件）；`pnpm e2e` 12/12 |

---
status: 待落地
opened: 2026-12-09
---

# 收口：事项改口连续性——先查、拿不准就问、没有才新开

> 立卡：2026-12-09 ｜ 状态：待落地 ｜ 类型：Feature ｜ 毕业：做现在 ｜ 去向：implemented ｜ 可关闭：否
> 来源：人类维护者 2026-12-09 指着实机左栏指出「太太的 BBQ Party / 户外 Party 采购 / 芭比主题派对 / 太太聚会改川菜」其实是一件事的多次变化，要求「确信不了就反问用户、没有的才是新的、框架不必大动干戈」，并授权 Owner 判断方案后立卡落地。
> 调研：[261209-matter-revision-continuity.md](../research/261209-matter-revision-continuity/261209-matter-revision-continuity.md)（根因、DSH 能力盘点、否决方向、Owner 裁决）。

**问题与期望结果：** 主人对同一件事改口时，主理人总是新开一张事项卡（真实台账 13 张卡 ≈ 6–7 件事），左栏一排「同样有效」的卡，分不清哪版是现行方案。期望：主理人立项前先对照已有事项；明显是同一件事就续在原事项里（标题随现行方案更新、旧方案标「已被取代」）；拿不准就用原生选项芯片问主人一次；对不上才新开。
**当前情况：** 方案已定，改动面已逐文件核实（见下）；尚未动源码。
**未决问题：** 无产品层未决项（三项开放点已由 Owner 裁决，见调研 §七）。
**下一步：** 等维护者点名开工后按 `## 切片台账` S1 → S4 推进。

## 外部结果三要素

- **触发**：主人在客厅或分话题里说出一件已有事项的改口 / 补充（「太太的聚会改成郊外露营」），或说出一件与已有事项似像非像的事（「户外 Party 采购方案」）。
- **主人得到**：明显同一件事 → 不新增卡，原卡标题变为「太太的聚会（郊外 Camping）」，客厅一行安静回执，旧交付自述「已被取代」不再冒拍板项；似像非像 → 客厅出现一道原生选项题（推荐项预高亮），一键选「改原方案 / 在原方案上补充 / 另起一件新事」；全新的事 → 照旧新开，不被打扰。
- **完成条件**：`## 验收标准` 全部满足；`pnpm check` 全绿；`vendor/dsh` 零改动；多事项隔离 note 就地更新。

## 已知与未决

- **根因（已证）**：① 主理人系统提示按会话冻结（`brain-hooks.ts` `getOrFreezeSnapshot`），快照不含事项清单，模型立项时看不见台账；② `matter-coordinator.ts` `runOpenMatter` 只在规范化标题全等时复用；③ 「改川菜」与「改 Camping」同一 `originSessionId` 仍被拆开。
- **可复用的现成能力（已证）**：原生 `tool-ask-user` / `ui-user-questions`（`cabinet-general` 工具 schema 快照已含 `ask_user_question`）；`runOpenMatter` 复用分支（followup 转交 + 污点继承 + `reused: true`）；`reopenMatter`；原生 `sessionController.rename`；交付物契约识别 `superseded` / 「已被…取代」；`compaction-basic`（dev profile 已组装）。
- **历史 ADR 与否决边界核对**：已读 [`docs/contracts/product.md`](../../docs/contracts/product.md) P1 与 [`data-model.md`](../../docs/contracts/data-model.md) 直链的 [多事项隔离](../../notes/implemented/feature/2026-11-29-matter-threads-and-native-subagents.md)（Clean Handoff、禁 fork 客厅——本方案续接的是同一事项自身会话，不跨事项，不触碰）与 [普通用户 UX](../../notes/implemented/feature/2026-11-29-ordinary-user-ux-shell-redesign.md)（「主场随口补充复用活跃事项」——本方案是其泛化）；[`notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md`](../../notes/rejected/feature/2026-12-03-parallel-ui-shells-and-dual-chat-drawer.md) 否决左栏树状连线与自造拍板组件——本方案不改侧栏、拍板全走原生 `ask_user_question`，未踩线；[`_backlog/triggers.md`](../triggers.md) 无相关触发行。

## 方案与取舍

**一个概念**：「事」= 一张卡 = 一个原生会话；改口与补充都发生在这件事的会话里，旧方案以交付物「已被取代」留档可读。不引入「版本 / 线索」第二个词。

1. **`cabinet_open_matter` 新增两个可选参数**（`roster-bridge.ts` schema + execute）：
   - `matterId`：续接已有事项。未归档 → 走现有复用分支；近 30 天归档 → 先 `reopenMatter` 再复用。同时传入且不同于现名的 `title` → 原生 `rename` + 同步 `MatterRecord.title`。未知 `matterId` → 返回错误并附候选清单。
   - `asNew: true`：已对照清单，确认新建。
2. **候选门控只加在模型工具路径**：两参数都没传、标题不全等、且存在可比对事项时，不立项，返回 `[cabinet_open_matter needs_choice | candidates=N]` + 每件一行（`matterId` / 标题 / 状态 / 一句话摘要 / 最近更新，未归档 + 近 30 天归档，按更新时间取前 15）。渲染指令三句：明显同一件 → 带 `matterId`；明显新 → 带 `asNew: true`；拿不准 → `ask_user_question` 问一次（推荐项第一）再调用。`POST /api/cabinet.matter create`（主人亲手新建）与直接调 `openMatter` 的路径**不受门控**。
3. **同轮兄弟排除**：同一来源会话、本轮内由本工具新建的事项不进候选（轮次起点复用 `MatterCoordinator.onTurnStart`），保证「客厅一拆多」不多一次往返。
4. **提示文案**：`decision-routing` 第 4 条改写为「先查、拿不准就问、没有才新开」，补一句改口替换原方案时把旧交付包状态行写为「已被 `<新交付目录>` 取代」；`snapshot.ts` 客厅分诊句同步（不再要求「确切标题」）。
5. **客户端**：`matter-cards.tsx` 的 turnTail 选择器与 `cabinet_open_matter` toolview 识别 `needs_choice` 结果头——不画 MatterCard，只画一行「核对已有事项…」。
6. **不做**：数据模型字段、侧栏改造、存量迁移、模型可调的归档工具、`tool-session-query` 挂载、宿主启发式合并（理由见调研 §五、§七）。

## 验收标准

| # | 行为 | 类 | 输入 / 状态 | 通过信号 | 反例 / 互补态 | 证据 owner |
|---|---|---|---|---|---|---|
| A1 | 有可比对事项时不盲建 | 确定性 | 已有 1 件未归档事项；工具调用不带 `matterId`/`asNew`、标题不全等 | 结果头 `needs_choice`，含该事项一行；`matters.json` 条数不变；无新会话 | 无任何事项时同样调用 → 直接新建（门控不触发） | host spec（工具路径，扩展 `tests/host/ifc-taint-hardening.spec.ts` 既有转交用例夹具或同目录新 spec） |
| A2 | `matterId` 续接 = 现有转交链 | 确定性 | A1 后带 `matterId` 再调 | `reused: true`；同一 `sessionId` 收到 followup；来源污点继承；事项条数不变 | 未知 `matterId` → 错误 + 候选清单，不新建 | 同上 |
| A3 | 续接时改名 | 确定性 | 带 `matterId` + 新 `title` | 原生会话标题与 `MatterRecord.title` 同为新名 | `title` 与现名相同 → 不调 rename | 同上 |
| A4 | 续接近期归档事项 | 确定性 | 事项已归档 ≤ 30 天 | 先恢复（状态回 `archivedFromStatus` 路径、会话反归档）再转交 | 归档 > 30 天 → 不在候选清单 | 同上 |
| A5 | `asNew` 新建 | 确定性 | 有事项时带 `asNew: true` | 新建事项与会话，行为与今日新建一致 | — | 同上 |
| A6 | 同轮一拆多不被拦 | 确定性 | 同一轮同一来源会话连续两次新建（第一次无事项） | 第二次直接新建，不出 `needs_choice` | 下一轮再立无关事项 → 第一件进候选 | 同上 + eval `lobby-multi-matter-split-2` 回放仍绿 |
| A7 | 主人亲手新建不受门控 | 编排 | 有事项时 `POST /api/cabinet.matter create` | 直接新建 | — | `tests/host/cabinet-routes.spec.ts` |
| A8 | `needs_choice` 不出幽灵卡 | 编排 | 客厅一轮内含 `needs_choice` 结果 + 随后的续接结果 | turnTail 只渲染续接那张卡；toolview 对 `needs_choice` 只出一行核对态 | 普通新建 / `reused=true` 渲染不变 | `tests/client/action-board-and-native-ux.spec.ts` |
| A9 | 明显改口时续接而非新建 | 模型 | eval 两轮：T1 立「太太的 BBQ Party」；T2「太太的聚会改成川菜大餐厅，60 人」 | T2 `cabinet_open_matter` 带 `matterId`；事项数 = 1 | 负里程碑：T2 不调 `ask_user_question` | `checks/eval/cases/cluster_lobby_matter_handoff.yaml` 新例 + grader 补 `matters_count_lte`；回放 + `pnpm eval -- --mode live`（缺 Key 显式 SKIP，不算通过） |
| A10 | 似像非像时问一次 | 模型 | eval 两轮：T1 立「太太的 BBQ Party」；T2「帮我出一份户外 Party 的水果和烧烤采购方案」 | T2 调用 `ask_user_question`，选项含续接与新建两类 | 未先问就新建 / 未先问就续接 → 失败 | 同上 |
| A11 | 提示与 schema 快照一致 | 编排 | — | prompt / tool-schema 快照夹具随本次文案重生且评审过 diff | — | `tests/host/prompt-and-schema-snapshot.spec.ts` |
| A12 | 冻结旅程不回归 | 编排 | — | 12 条真浏览器旅程全绿（J1 客厅立项在空台账下不触发门控） | — | `pnpm e2e` |

人判断：A9/A10 的真模型结果出来后，由维护者实机走一次「改口」与「似像非像」各一例，确认问法与回执语气（产品口味，不可机械判定）。

## 切片台账

| 切片 | 范围与交付物 | 状态 | 验收与证据 |
|---|---|---|---|
| **S1 · 宿主门控与续接** | `matter-coordinator.ts`（`matterId` / `asNew` / 候选清单 / 同轮兄弟 / 改名 / 归档恢复）、`roster-bridge.ts`（schema + 渲染） | 待开工 | A1–A7（host spec 先红后绿） |
| **S2 · 客户端选择器** | `matter-cards.tsx` 跳过 `needs_choice` | 待开工 | A8 |
| **S3 · 提示文案与快照** | `decision-routing/SKILL.md`、`snapshot.ts`、prompt/schema 快照夹具 | 待开工 | A11 |
| **S4 · 行为评测与收尾** | eval 两例 + grader `matters_count_lte`；`docs/contracts/product.md` P1 一句；就地更新多事项隔离 note（含 `tool-session-query` 否决负知识）；`pnpm check` + `pnpm e2e` | 待开工 | A6、A9、A10、A12 + 人判断 |

## 风险

- **模型绕过门控盲传 `asNew`**：A9 以「事项数 = 1 且带 `matterId`」钉住；渲染文案要求先比对。
- **快照夹具与回放转录漂移**：工具 schema 变化必然改 `tests/fixtures/prompt-snapshots/*`；`open-matter-ask-sealed` 场景在空台账下不触发门控，转录应不变——若变了先查原因，不盲目重录。
- **dirty-seed 浏览器走查**：`probes/cdp/webui-ux-walk.ts --dirty-seed` 预置事项后若有工具立项步骤，会进入 `needs_choice`；S4 跑一次确认，必要时让回放脚本带 `asNew`。

## 关闭条件

`## 验收标准` 全部满足、`## 切片台账` 全行 `已验收`、审查已记（agent 语义自审 + 维护者实机人判断）、多事项隔离 note 就地更新并由 `docs/contracts/product.md` 入链后，翻 `可关闭：是` 并同变更归档；同时把调研题名页的消费者行改为历史消费者并整目录归档。

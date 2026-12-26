---
topic: 运行时派活回执 Schema、断链确定性杠杆与散文去重
intent: 审计运行时多席委派、交付状态识别、核验杠杆与提示词四层重复散文，确定最小可落地的结构契约与删减清单
---

# M2 · 运行时派活/回执 Schema、断链杠杆与散文去重

> 对照来源：`pstack/_for_coding_agents/05-shape-data-and-evals/{input-data-and-schema,delegation-and-state-schema}.md`
> 约束红线：保持 Rung 5 提示词/场景金样可控演进；任何模型可见文本改动须过 [`docs/testing.md`](../../../../docs/testing.md) 对应证据（Rung 5 + `pnpm eval -- --mode replay`）。

## 一、已有强资产（不重造）

1. **底座人设已极度精炼**：[`personas/general.md`](../../../../packages/dsh-smart-assistant/personas/general.md) 仅 7 行且经 `pnpm gen-personas` 单源生成；4 席 `SOUL.md` 各 8–10 行；[`buildFrozenPromptSnapshot`](../../../../packages/dsh-smart-assistant/src/core/brain/snapshot.ts) 冻结 14,000 字热头保 Prompt Cache。
2. **宿主侧硬核验与溢写指针已就位**：`cabinet_calc`（离线 `node:vm`）、`verify_deliverable`（纯核重算 + 正文数字交叉比对 + 站外 `contentSha256` 收据）、`spillOversizedDispatchReply`（>4,000 字自动落 `.cabinet-dispatches/<id>.md` 并传路径指针）。
3. **单跳隔离与污点传导**：专席物理无 `canDispatch`，Lite-IFC 污点在 `settle`/`error`/`timeout`/`abort` 全路径单调传导，且复用专席子会话前校验能力签名（`targetChildSig`）。

## 二、全仓源码实证缺口

### 1. 运行时派活与回执仍是“散文进、散文出”

- **派活入参缺二元验收与证据契约**：
  - `cabinet_ask`（[`dispatch-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `:867-876`）仅有 `{ to, title?, brief, contextFiles?, wait? }`；`cabinet_open_matter`（[`roster-bridge.ts`](../../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) `:849-861`）与 `routines[].prompt` 同样是纯自由文本。
  - `contextFiles` 仅拼成 `- ${f}` 文本塞入消息（`:897-899`），派发前未校验文件存在性或绑定内容哈希。
- **专席回执无 Schema 校验、无缺证据重派/`gap` 语义**：
  - [`dispatch-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `:660-687` 只要 `stopReason === 'completed'` 即置 `status: 'done'`，未校验回执是否满足派发要求（如是否真的跑了 `cabinet_calc` / `verify_deliverable` 或交付物是否落盘）。
  - [`routine-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/routine-coordinator.ts) `:190-204` 同样仅凭 `endReason === 'completed'` 记 `lastStatus: 'ok'`。
  - [`DispatchRecord`](../../../../packages/dsh-smart-assistant/src/core/roster/dispatches.ts) 未记录 `verificationReceiptSha256`，仅挂易变路径 `deliverableDir` 与文本截断 `replyPreview`。
- **下游被迫用脆正则从散文里反刮结构**：
  - [`deliverable-contract.ts`](../../../../packages/dsh-smart-assistant/src/core/roster/deliverable-contract.ts) `:16-140` 用 ~160 行中英否定/横幅正则猜 `draft / review / confirmed / closed`，已连续 5 次逃逸（BUG-109 / 452 / 815 / 982 / 1083）。
  - [`dispatch-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `:496-497, 670` 与 [`matter-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/matter-coordinator.ts) `:461, 521` 通过正则从工具文本与回复正文里刮 `figures=(\d+)`、`citations=(\d+)` 与 `deliverables/<slug>`。

### 2. 三条断链或缺失的运行态确定性杠杆

1. **脏源指纹断链（最典型）**：`verify_deliverable` 定义了 `source_fingerprints: [{ path, mtimeMs, sha256 }]`（[`verify-tool.ts`](../../../../packages/dsh-smart-assistant/src/host/verify-tool.ts) `:1020-1031`），[`freshness.ts`](../../../../packages/dsh-smart-assistant/src/core/verify/freshness.ts) `:81` 也写好了 `snapshotSourceFiles()`，但全 `src/` **0 调用方**，且 `read_document`（`verify-tool.ts:835-845`）既不返回 `mtimeMs` 也不返回 `sha256`——无 Shell 的 `cabinet-sealed`/`cabinet-external` 根本填不出该参数，B15 脏源核验在运行态形同虚设。
2. **`cabinet_calc` 与 `verify_deliverable` 未同会话串联**：`finance` 经 `cabinet_calc` 算出结果后，想拿 `host-recomputed` 收据仍须手工把每个数字重抄成标量表达式塞进 `verify_deliverable.figures[].script`。
3. **承诺与交付状态缺结构写工具**：11 个宿主工具里没有 `set_deliverable_status` 或 `record_commitment`，迫使模型用特定中文排版（`【待办事项 / 原话依据 / 截止时间】`、`状态：草稿`）去迎合正则解析器。

### 3. 四层重复的“How”编排散文

- **多事项分流 + 防 ID 泄漏**被重复写在 4 处：[`snapshot-defaults.ts`](../../../../packages/dsh-smart-assistant/src/core/brain/snapshot-defaults.ts) `:14-15`（~850 字过程段落）、[`decision-routing/SKILL.md`](../../../../packages/dsh-smart-assistant/presets/assistant/skills/decision-routing/SKILL.md) `:56-102`（46 行分步流程）、[`roster-bridge.ts`](../../../../packages/dsh-smart-assistant/src/host/roster-bridge.ts) `:848, 898-909`（工具描述 + 每次返回 `render()` 注入固定中文话术）、[`dispatch-coordinator.ts`](../../../../packages/dsh-smart-assistant/src/host/dispatch-coordinator.ts) `:866, 976, 1087` 与 [`dispatch-settlement.ts`](../../../../packages/dsh-smart-assistant/src/host/dispatch-settlement.ts) `:132`。
- **反问卷与 L0 零空目录**在 `general.md`、`SOUL.md`、技能与例程 prompt 里各重复 5 遍。
- **用 37 行技能散文绕行工具边界缺陷**：[`workspace-discovery/SKILL.md`](../../../../packages/dsh-smart-assistant/presets/assistant/skills/workspace-discovery/SKILL.md) 与 `general.md:7` 教模型躲开上游 `glob` 的 `path + 含 '/' pattern` 静默返空陷阱，而不是在 `tools/pre-execute` 钩子里直接检测并给出纠错提示（不改 `vendor/dsh`，纯宿主适配层可拦截）。

## 三、两套互斥设计形状比对

| 维度 | 方案 A：宿主被动取证 + 极薄显式协议（推荐） | 方案 B：强结构化 JSON 派活/回执信封 |
|---|---|---|
| **派活与回执** | 保持 `cabinet_ask` 轻输入，仅增 1–2 个可选硬字段（`doneCheck?: string`、`requiredProof?: 'none' \| 'calc' \| 'verify_deliverable'`）；**证据不靠模型手抄回执**，而是由宿主从子会话真实 `tool/result` 自动归集 `receipt`（`calcCount`、`verifyReceiptSha256`、`deliverableDir`、`verdict: 'ok' \| 'missing_proof' \| 'error'`），缺必交证明时在结算信封里显式标 `gap`（至多轻重派 1 次或明确提醒主理人） | 强制子席每次最终回复必须输出严格 JSON 回执块（`verdict / evidence / dropped`），解析失败即丢弃重跑 |
| **交付状态与脏源** | 优先读取交付物 YAML frontmatter 显式 `status: draft \| review \| confirmed \| superseded`（或可选轻量元文件），老自由稿才走现有正则回退；`read_document` 自动在会话内缓存 `{ path -> { mtimeMs, sha256 } }`，调 `verify_deliverable` 时宿主自动补全 `source_fingerprints` | 强制新增 `set_deliverable_status` + `record_commitment` 等多个新工具并全量改写技能 |
| **散文去重** | 保留**单一真源**：`personas/general.md` + 冻结头只留硬边界/身份；过程步骤只留对应 `SKILL.md`；砍掉工具 `render()` 里的重复中文话术引导与 `snapshot-defaults.ts` 冗余段落；给 `glob(path + '/')` 加宿主薄钩子提示 | 维持 4 处冗余散文不动 |
| **取舍评估** | **契合“不信模型自报、信宿主真观测”**：零增加模型格式拒答风险，不膨胀工具总数（省 token），直接接通 B15 脏源核验，且完全兼容老交付物 | 强制 JSON 回执会让自由对话类请托出现高格式失败率与额外重试延迟，新增过多写工具还会推高工具 schema 预算 |

## 四、做减法清单 & Promote 判据

- **可净删的中间 `How`**：
  - `dispatch-coordinator.ts:496-497` 从 `verify_deliverable` 渲染文本正则刮 `figures=`/`citations=` → 改读结构化 `output` / `verification-receipts.json`；
  - `roster-bridge.ts:898-909` 与 `snapshot-defaults.ts` 中与 `decision-routing/SKILL.md` 重复的过程性话术；
  - `deliverable-contract.ts` 新交付物不再依赖扩展中英否定正则表（仅保留历史回退分支）。
- **Promote 建议**：
  1. **先行切片（零 Prompt 变更、纯宿主杠杆）**：接通 `read_document` 会话级源指纹缓存 → `verify_deliverable` 自动注入 `source_fingerprints` + `DispatchRecord` 绑定宿主核验收据 `contentSha256` + `glob(path + '/')` 宿主薄纠偏提示；
  2. **二期切片（带 Rung 5 + `eval --mode live` 对照）**：`cabinet_ask` 增 `requiredProof` + 宿主观测回执 `gap` 标记 + 四层重复散文净减（须证明减散文后 `eval` 不退化）。
- **止损判据**：不在不经 `live` 实测前强行要求子席输出 JSON 回执；不新增 `record_commitment` 等低频写工具除非真实使用中反复出现承诺漏记。

## 五、实现级深研与排雷记录（2026-12-26）

1. **意外实锤 1 条在线死代码缺陷（已修归档 [BUG-1097](../../fixed_bugs/BUG-1097-dispatch-note-tool-result-dead-code-and-misclassified-verify-failure.md)）**：`dispatch-coordinator.ts:378-408` `noteDispatchToolResult` 查 `payload.name !== 'verify_deliverable'`，但上游 `ToolResultMessage` 无 `name` 属性致永远早退，且用 `payload.isError` 误判 `verify_deliverable` 的 `{ ok: false }` 失败结果。
2. **自动脏源指纹的两处实施陷阱**：
   - **BUG-139 工作区围栏**：`freshness.ts:73-77` 对工作区外路径（如 `authorizedDirs` / 知识库）返回 `missing` → 失败；自动合入的缓存指纹必须先过滤 `isInsideDir(canonical, baseWorkspace)`。
   - **读后编辑自误报**：模型按 `tool:edit` 规矩编辑交付物前会先 `read`；自动指纹必须与 `citationsFromRecord(markdown)` 解析出的本地引文路径求交（并排除目标交付物自身），且调用方显式 `source_fingerprints` 优先。
   - **三条读路径须全覆盖**：`ifc-hooks.ts` `tools/post-execute` 挂原生 `read` + `read_document`，`verify-tool.ts:555` 同步记录 `cabinet_calc` 的 `res.filesRead`，在 `agent/disposed` 清理会话缓存。
3. **Rung 5 金样与客户端耦合精确切分（GO 拆分决策：M2-A 立即具备落地条件，M2-B 延后至 Eval 升级后单开 PR）**：
   - **M2-A（零快照扰动，0 prompt-snapshot diff、0 scenario diff）**：自动源指纹 + 结构化核验回调修 BUG-1097 并为 `DispatchRecord` 绑定 `verificationReceiptSha256` + `ifc-hooks.ts` 15 行 `glob(path + '/')` 恢复提示 + `deliverable-contract.ts` 领先 YAML frontmatter `status:` 解析（`superseded` 映射为 `isDeliverableClosedOrVoid = true` / `'confirmed'`）。
   - **M2-B（高金样/行为扰动，延后至 M3 Eval 净室升级后再做）**：`cabinet_ask` 参数扩展 + 4 层分流散文去重会触碰最多 6 份 `prompt-snapshots`、1 份 `open-matter-ask-sealed/session.v4.jsonl` 与 Gate 8f `customization-atlas.generated.md`（且 `src/client/conversation/matter-cards.tsx:110,137` 依赖 `cabinet_open_matter` `render()` 前缀），必须等 M3 升级后的 `--mode live` 评测护航再动。

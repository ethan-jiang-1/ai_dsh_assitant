---
status: 已修
severity: P2
opened: 2026-12-01
---

# BUG-117：决策备忘结构门只认英文小标题、把「待补」判成占位违规——中文交付一次挂 17 条，席位只能把门关掉

> 严重级别：P2（可解释性与信任级）｜发现：2026-12-01（00:21:43–00:22:04 财务席实录 + 读码）｜状态：已修（审查：agent — 读码复核 + 全量 `node checks/test/run.mjs --all` 与 `pnpm verify` ｜ 去向：none）

`check_memo_structure` 是中文产品里唯一的结构门，但它只认英文五节小标题；同时把中文交付里合法的「待补」判成占位符违规。中文交付打开这扇门就是必挂——财务席当场一次吃了 17 条问题，13 秒后第二次调用干脆不再传这个开关，门就这么被绕过去了。

## 现象与现场证据

1. **00:21:43 财务席实录**（会话 `566c5f91-0094-405e-b8d9-8bf28d087892`）对 `deliverables/2026-12-01-sales-team-party/01-三档预算方案与申请单.md` 调 `verify_deliverable`，显式 `check_memo_structure: true`，一次返回 17 条：
   - `missing or empty memo section: Facts`
   - `missing or empty memo section: Assumptions`
   - `missing or empty memo section: Options`
   - `missing or empty memo section: Recommendation`
   - `missing or empty memo section: Open questions`
   - `standing placeholder at L110 / L125 / L140 / L141 / L142: "待补"`
   - …（其余为链接/序号类问题）
2. **00:22:04 同席第二次调用**：参数里只剩 `figures`/`totals`，`check_memo_structure` 被拿掉了——门禁的实际教学效果是「别开这扇门」。同一天 `session-336621e0`（17:21:17）也出现过 `check_memo_structure: false` 的手动关闭。
3. **同一产品两套口径**：[cabinet-routes.ts:89](../../../packages/dsh-smart-assistant/src/host/cabinet-routes.ts#L89) 提取事实条目时是 `h.includes('事实') || h.includes('fact')`（双语）；结构门却只认英文。
4. **「待补」是产品自己的词汇**：`_backlog/bugs/` 里 [BUG-110](BUG-110-pending-decisions-invisible-in-lobby.md) 把「待回填/待主人拍板项」当一等公民，[BUG-109](BUG-109-matter-status-delivery-contract.md) 的修复方案新增 `pending_confirm` 状态，席位 SOUL 与记忆里也写「缺失数据处标注"待补"」；而结构门把 `待补|待定|待填` 一律判违规。

## 根因（读码确认）

1. [memo-gate.ts:10](../../../packages/cabinet-core/src/verify/memo-gate.ts#L10)：`MEMO_SECTIONS = ['Facts','Assumptions','Options','Recommendation','Open questions']`——纯英文常量，没有任何别名表。
2. [memo-gate.ts:39](../../../packages/cabinet-core/src/verify/memo-gate.ts#L39)：`new RegExp(\`^#{1,3}\\s+(?:\\d+\\.\\s+)?${section}:?\\s*$\`, 'iu')`——`i` 只管大小写，`^…$` 全锚定，因此「## 事实」「## 一、事实」「## Facts & Assumptions」一律不匹配。
3. [memo-gate.ts:25-32](../../../packages/cabinet-core/src/verify/memo-gate.ts#L25-L32)：`PLACEHOLDER_PATTERNS` 把 `待补/待定/待填` 与 `TBD/TODO` 同级处理，且**不区分**「裸占位」与「带说明的待回填项（缺什么、谁补、影响哪个结论）」。
4. [verify-tool.ts:229-241](../../../packages/dsh-smart-assistant/src/host/verify-tool.ts#L229-L241)：结构门是 opt-in（默认 `false`），逐节比对与占位符报错直接铺成 `issues`，无分级、无提示「这是英文标题门」。评委席要在 `## 修好定义` 里交出中文备忘时，唯一的通过路径是写英文小标题——对中文主人不可读。

## 复现

1. 写一份中文决策备忘，五节用「## 事实 / ## 假设 / ## 备选方案 / ## 建议 / ## 未决问题」，正文里对缺数处按产品口径写「待补：缺 2025 年工资薪金总额，需财务补」；
2. 调 `verify_deliverable`，`check_memo_structure: true`；
3. 实际：5 条 `missing or empty memo section`＋每条「待补」各 1 条 `standing placeholder`，`ok:false`；
4. 把五节标题改成英文 `## Facts …` 后重跑 → 结构门通过，「待补」仍红。

## 修复方案（已选：双语标题 + 占位分级）

1. `cabinet-core/verify/memo-gate.ts`：每节配 `MEMO_SECTION_ALIASES` 双语别名表（事实/假设/备选方案/建议/未决问题 …），标题匹配支持 `## 1. 事实`、`## 一、事实`、`## 事实：`、`## Facts:` 与 `## Facts & Assumptions` 复合标题。
2. 占位分级：**裸占位**（`TBD`/`待补`/`待定` 后无内容）仍红；**带说明的待回填项**（`待补：缺 2025 年工资薪金总额，需财务补`）放行并单列为 `backfills`（可回流 `pending_confirm`），不再一句 `placeholder` 打死。
3. 可解释：`missing or empty memo section` 文案里点明接受的双语标题与本次识别到的标题串。
4. `decision-memo.ts` criterion 声明双语等价；测试：中文备忘 5 节全过 0 placeholder、裸 `待补` 仍红、英文行为不变。

## 修好定义（判据，非计划）

- **双语标题**：五节同时接受 `事实 / 假设 / 备选（方案）/ 建议 / 未决问题` 与 `Facts / Assumptions / Options / Recommendation / Open questions`，并允许 `## 1. 事实`、`## 一、事实`、`## Facts:` 这类编号与冒号变体；判定不依赖语言。
- **占位分级**：「裸占位」（`TBD`、`待补` 后面没有内容）仍红；带可执行说明的待回填项（缺什么 + 谁补 + 影响哪个结论）放行，或转成 `pending_confirm` 结构化回流，不由门禁一句 `placeholder` 打死。
- **可解释**：任一条 `missing section` 都要在文案里点明「接受中英标题」与已识别的标题串，避免席位反复试标题。
- **回归**：中文备忘 → 5 节全过、0 placeholder；裸 `TBD` / 空 `待补` → 仍红；英文备忘行为不变。

## 关联

- 兄弟卡：[BUG-110](BUG-110-pending-decisions-invisible-in-lobby.md)（待回填项可见性）、[BUG-109](BUG-109-matter-status-delivery-contract.md)（`pending_confirm` 契约）——本卡是它们的前置：待回填项连写作都被判违规，后面的可见性与状态机就无从谈起。
- 判据文案：[decision-memo.ts:9-23](../../../packages/cabinet-core/src/verify/decision-memo.ts#L9-L23)（英文 criterion 也需声明双语标题等价）。
- 修复路径已拍板（用户 2026-12-01 选择保守路线），见 `## 修复方案（已选）`。

## 修复落地（证据）

- `cabinet-core/verify/memo-gate.ts`：新增 `MEMO_SECTION_ALIASES` 双语别名表与标题归一（支持 `## 1. 事实`、`## 一、事实`、`## 事实：`、`## Facts:`、`## Facts & Assumptions` 复合标题）；`MemoVerdict` 增 `headings`（识别到的标题串）与 `backfills`（带说明的待回填项）；占位分级——裸占位仍红，`待补：缺 X，需 Y 补` 这类可执行回填放行；新增 `memoSectionLabel()` / `missingMemoSectionMessage()`。
- `host/verify-tool.ts`：缺失小节改报 `missing or empty memo section: Facts（事实）— 接受这些标题：… ；本次识别到的标题：…`；裸占位文案点明写法；`backfills` 以 warning 单列（可回流 `pending_confirm`）。
- `cabinet-core/verify/decision-memo.ts`：criterion 声明中英标题等价。
- 证据：`tests/core/verify-gates.spec.ts`（中文五节全过、复合标题、裸 `待补` 仍红、带说明放行、报文含接受标题与实见标题）。
- 回归：英文备忘与既有 memo 用例行为不变（`TBD`/`X%`/`[fill` 仍红）。
